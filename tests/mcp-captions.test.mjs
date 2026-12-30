// Captions through the MCP server, on the production build. Downloads a speech model: slow.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '../apps/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../apps/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cinevyx-mcp-cc-'));
const client = new Client({ name: 'cinevyx-captions-test', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'apps/mcp/src/server.ts')], env: { ...process.env, CINEVYX_MCP_PROFILE: profile }, stderr: 'inherit' }));
const json = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 900_000 });
  assert.ok(!r.isError, `${name} failed: ${r.content[0]?.text}`);
  return JSON.parse(r.content.find((c) => c.type === 'text').text);
};
try {
  await json('create_project', { name: 'Captions by an assistant' });
  const [asset] = await json('import_media', { sources: [join(root, 'test-media', 'speech-en.wav')] });
  await json('add_to_timeline', { assetId: asset.id });
  const made = await json('generate_captions', { language: 'en', model: 'tiny' });
  const all = made.captions.map((c) => c.text).join(' ').toLowerCase();
  console.log('  heard:', all);
  assert.ok(made.captions.length >= 3);
  assert.ok(['hello', 'video', 'quick', 'brown', 'fox', 'lazy', 'dog'].filter((w) => all.includes(w)).length >= 6);
  const srt = join(root, 'test-results', 'artifacts', 'mcp-captions.srt');
  const saved = await json('export_subtitles', { outputPath: srt, format: 'srt' });
  assert.equal(readFileSync(srt, 'utf8'), saved.subtitles);
  assert.equal(saved.subtitles.split('-->').length - 1, made.captions.length);
  const again = await json('import_subtitles', { path: srt });
  assert.equal(again.added, made.captions.length);
  console.log('MCP captions test passed');
} finally {
  await client.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
