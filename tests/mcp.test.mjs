// End-to-end test of the MCP server: a real MCP client starts it over stdio and edits a video.
// Run with: pnpm test:mcp   (needs "pnpm build" and "pnpm media:gen" first)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '../apps/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../apps/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import { FFPROBE } from '../scripts/tools.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'test-results', 'artifacts');
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'cinevyx-mcp-'));

const client = new Client({ name: 'cinevyx-test', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'apps/mcp/src/server.ts')], env: { ...process.env, CINEVYX_MCP_PROFILE: profile }, stderr: 'inherit' }));

const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 180_000 });
  return r;
};
const json = async (name, args) => {
  const r = await call(name, args);
  assert.ok(!r.isError, `${name} failed: ${r.content[0]?.text}`);
  return JSON.parse(r.content.find((c) => c.type === 'text').text);
};
const step = (label) => console.log('  ok', label);

try {
  const tools = (await client.listTools()).tools.map((t) => t.name);
  for (const t of ['create_project', 'import_media', 'add_to_timeline', 'get_timeline', 'edit', 'add_text', 'list_effects', 'apply_effect', 'set_transition', 'preview_frame', 'export_video', 'undo']) assert.ok(tools.includes(t), `tool ${t} missing`);
  step(`${tools.length} tools offered`);

  const status = await json('editor_status');
  assert.ok(status.library.effects >= 60 && status.library.filters >= 40 && status.library.transitions >= 40);
  assert.ok(['webgpu', 'webgl2'].includes(status.renderer));
  step(`editor running on ${status.renderer} with ${status.library.effects} effects`);

  const created = await json('create_project', { name: 'Made by an assistant', width: 1280, height: 720 });
  assert.equal(created.project.canvas.width, 1280);

  const [asset] = await json('import_media', { sources: [join(root, 'test-media', 'landscape-720p30.mp4')] });
  assert.equal(asset.kind, 'video');
  assert.equal(asset.duration, 5.0133);
  await json('add_to_timeline', { assetId: asset.id });
  const second = await json('add_to_timeline', { assetId: asset.id });
  step('imported a file by path and placed it twice');

  // A relative path and a missing file are refused with a useful message.
  const bad = await call('import_media', { sources: ['clip.mp4'] });
  assert.ok(bad.isError && /absolute path/.test(bad.content[0].text));
  const missing = await call('import_media', { sources: [join(root, 'nope.mp4')] });
  assert.ok(missing.isError && /File not found/.test(missing.content[0].text));

  let tl = second.timeline;
  const video = tl.tracks.find((t) => t.kind === 'video');
  assert.deepEqual(video.clips.map((c) => [c.start, c.end]), [[0, 5], [5, 10]]);

  // Cut seconds 1 to 2 out of the first clip, speed the second clip up, in one undo step.
  tl = await json('edit', { commands: [{ type: 'splitClips', clipIds: tl.tracks.flatMap((t) => t.clips.filter((c) => c.start === 0).map((c) => c.id)), at: 1 }] });
  tl = await json('edit', { commands: [{ type: 'splitClips', clipIds: tl.tracks.flatMap((t) => t.clips.filter((c) => c.start === 1).map((c) => c.id)), at: 2 }] });
  const middle = tl.tracks.flatMap((t) => t.clips.filter((c) => c.start === 1).map((c) => c.id));
  tl = await json('edit', { commands: [{ type: 'deleteClips', clipIds: middle, ripple: true }] });
  assert.equal(tl.project.duration, 9);
  const lastIds = tl.tracks.flatMap((t) => t.clips.filter((c) => c.start === 4).map((c) => c.id));
  tl = await json('edit', { commands: lastIds.map((clipId) => ({ type: 'setSpeed', clipId, speed: 2 })) });
  assert.equal(tl.project.duration, 6.5);
  step('split, ripple delete and speed change through the edit tool');

  // An invalid edit changes nothing and says why.
  const refused = await call('edit', { commands: [{ type: 'deleteClips', clipIds: [lastIds[0]], ripple: false }, { type: 'trimClip', clipId: 'no-such-clip', edge: 'end', to: 3, mode: 'normal' }] });
  assert.ok(refused.isError && /not found/.test(refused.content[0].text));
  assert.equal((await json('get_timeline')).project.duration, 6.5);

  const fx = await json('list_effects', { kind: 'filter', details: true });
  assert.ok(fx.some((f) => f.id === 'look-teal-amber' && f.settings.some((s) => s.id === 'contrast')));
  const v2 = (await json('get_timeline')).tracks.find((t) => t.kind === 'video').clips;
  await json('apply_effect', { clipId: v2[0].id, effectId: 'look-teal-amber', values: { strength: 0.8 } });
  await json('apply_effect', { clipId: v2[0].id, effectId: 'vignette' });
  const noSetting = await call('apply_effect', { clipId: v2[0].id, effectId: 'vignette', values: { nonsense: 1 } });
  assert.ok(noSetting.isError && /no setting/.test(noSetting.content[0].text));
  await json('set_transition', { clipId: v2[1].id, transitionId: 'dissolve', duration: 0.5 });
  const title = await json('add_text', { content: 'नमस्ते दुनिया\nMade with Cinevyx', start: 0.5, duration: 2, font: 'Mukta', size: 0.1, color: '#ffe14a', y: 0.3 });
  const textClip = title.timeline.tracks.find((t) => t.kind === 'text').clips[0];
  assert.deepEqual([textClip.start, textClip.end, textClip.text.color, textClip.transform.y], [0.5, 2.5, '#ffe14a', 0.3]);
  step('filter, effect, transition and Hindi title applied');

  const frame = await call('preview_frame', { time: 1, width: 480 });
  const image = frame.content.find((c) => c.type === 'image');
  assert.equal(image.mimeType, 'image/png');
  const png = Buffer.from(image.data, 'base64');
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.ok(png.length > 5000);
  step(`preview frame returned (${png.length} bytes of PNG)`);

  const mp4 = join(out, 'mcp-export.mp4');
  rmSync(mp4, { force: true });
  const exported = await json('export_video', { outputPath: mp4, shortSide: 720 });
  assert.equal(exported.frames, 195);
  assert.equal(statSync(mp4).size, exported.bytes);
  const probe = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', mp4], { encoding: 'utf8' }));
  const vs = probe.streams.find((s) => s.codec_type === 'video');
  assert.deepEqual([vs.codec_name, vs.width, vs.height, Number(vs.nb_read_frames)], ['h264', 1280, 720, 195]);
  assert.ok(probe.streams.some((s) => s.codec_type === 'audio'));
  step(`exported ${exported.frames} frames to ${mp4}; ffprobe accepts it`);

  const file = join(out, 'mcp-project.cinevyx');
  await json('save_project_file', { outputPath: file });
  assert.ok(existsSync(file) && readFileSync(file).subarray(0, 2).toString() === 'PK');

  const before = (await json('get_timeline')).tracks.find((t) => t.kind === 'text').clips.length;
  const undone = await json('undo');
  assert.ok(JSON.stringify(undone) !== JSON.stringify(await json('redo')));
  assert.equal((await json('get_timeline')).tracks.find((t) => t.kind === 'text').clips.length, before);
  const listed = await json('list_projects');
  assert.ok(listed.some((p) => p.name === 'Made by an assistant'));
  step('project file saved, undo and redo work, project is listed');
  console.log('MCP test passed');
} finally {
  await client.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
