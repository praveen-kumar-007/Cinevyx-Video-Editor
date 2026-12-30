#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { EditorSession } from './session.ts';

const session = new EditorSession();

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
const text = (value: unknown): { content: Content[] } => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });

/** Runs a tool body; a failure becomes an error result the assistant can read and act on. */
async function run(fn: () => Promise<{ content: Content[] }>): Promise<{ content: Content[]; isError?: boolean }> {
  try {
    return await fn();
  } catch (err) {
    return { content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }], isError: true };
  }
}

const COMMANDS = `Each command is an object with a "type". Times are seconds (numbers). Clip and track ids come from get_timeline.
- {type:"splitClips", clipIds:[id], at}
- {type:"deleteClips", clipIds:[id], ripple:true|false}   (ripple closes the gap)
- {type:"rippleDeleteRange", start, end}   (cuts that span of time out of every track and closes the gap; captions lose the words in it)
- {type:"moveClips", moves:[{clipId, trackId, start}], onOverlap:"reject"|"overwrite"}
- {type:"trimClip", clipId, edge:"start"|"end", to, mode:"normal"|"ripple"|"roll"}
- {type:"slipClip", clipId, delta}   {type:"slideClip", clipId, delta}
- {type:"setSpeed", clipId, speed, reverse?}   (speed 0.1 to 100; later clips on the track move)
- {type:"setProp", clipId, prop:"x"|"y"|"scale"|"rotation"|"opacity"|"volume", value, at, key?:true}   (key:true writes a keyframe at "at")
- {type:"moveKeys", clipId, from, to}   {type:"removeKeysAt", clipId, at}   {type:"setKeysEase", clipId, at, ease}   (act on every keyframe the clip has at that time; ease may be "linear", "hold" or [x1,y1,x2,y2], e.g. [0.34,1.56,0.64,1] overshoots)
- {type:"toggleKey", clipId, prop, at}   {type:"setEase", clipId, prop, at, ease:"linear"|"hold"|[x1,y1,x2,y2]}
- {type:"setText", clipId, text:{content?, font?, weight?, size?, color?, align?, strokeWidth?, strokeColor?, shadowBlur?, shadowOffset?, shadowColor?, background?}}
- {type:"setAudio", clipId, audio:{fadeIn?, fadeOut? (seconds), eqLow?, eqMid?, eqHigh? (dB, -12..12), compressor?, compThreshold? (dB), compRatio?, gate?, gateThreshold? (dB)}}
- {type:"setBlend", clipId, blend:"normal"|"multiply"|"screen"|"overlay"|"soft-light"|"add"|"darken"|"lighten"|"difference"}
- {type:"removeEffect", clipId, effectId}   {type:"moveEffect", clipId, effectId, toIndex}   {type:"setEffect", clipId, effectId, enabled?, colors?}
- {type:"setEffectValue", clipId, effectId, param, value, at, key?:true}
- {type:"setTransition", clipId, transition:{type, duration}|null}
- {type:"setTrack", trackId, muted?, hidden?, locked?, name?}   {type:"removeTrack", trackId}
- {type:"addMarker", marker:{id, time, label, color}}   {type:"removeMarker", markerId}
- {type:"setProject", name?, canvas?:{width,height}}
x and y are fractions of the canvas from its centre (x 0.25 = a quarter of the width to the right; y positive is down). scale 1 = fitted to the canvas. opacity 0..1. volume 1 = unchanged.`;

function buildServer(): McpServer {
  const server = new McpServer(
    { name: 'cinevyx', version: '0.0.1' },
    {
      instructions:
        'Cinevyx is a video editor. Typical flow: create_project, import_media (absolute file paths on the computer running this server), add_to_timeline, then edit with the editing tools, check your work with preview_frame, and finish with export_video. ' +
        'Everything is undoable with undo. Times are in seconds. Call get_timeline whenever you need clip ids or positions. ' +
        'Files the user attached to the chat are not visible to this server: ask for the path of the file on their computer, or a direct download URL.',
    },
  );

  server.registerTool('editor_status', { title: 'Editor status', description: 'What this Cinevyx installation can do: renderer, export formats, how many effects, and which project is open.', inputSchema: {} }, () =>
    run(async () => text(await session.call('status'))),
  );

  server.registerTool('list_projects', { title: 'List projects', description: 'Projects saved in Cinevyx on this computer.', inputSchema: {} }, () => run(async () => text(await session.call('listProjects'))));

  server.registerTool(
    'create_project',
    {
      title: 'Create project',
      description: 'Creates a new project and opens it. Common canvases: 1920x1080 (YouTube), 1080x1920 (Reels, Shorts), 1080x1080 (square), 1080x1350 (4:5).',
      inputSchema: { name: z.string().min(1).max(80), width: z.number().int().min(16).max(7680).default(1920), height: z.number().int().min(16).max(7680).default(1080) },
    },
    ({ name, width, height }) => run(async () => text(await session.call('createProject', name, width, height))),
  );

  server.registerTool('open_project', { title: 'Open project', description: 'Opens a saved project by id (from list_projects).', inputSchema: { id: z.string() } }, ({ id }) =>
    run(async () => text(await session.call('openProject', id))),
  );

  server.registerTool(
    'import_media',
    {
      title: 'Import media',
      description: 'Adds video, audio or image files to the open project. Give absolute paths of files on this computer, or http(s) URLs that download the file directly. Returns each new asset with its id; then call add_to_timeline.',
      inputSchema: { sources: z.array(z.string()).min(1).max(20) },
    },
    ({ sources }) =>
      run(async () => {
        const out: unknown[] = [];
        for (const src of sources) {
          if (/^https?:\/\//i.test(src)) {
            out.push(await session.call('importUrl', src, decodeURIComponent(new URL(src).pathname.split('/').pop() || 'download')));
          } else {
            await session.ready();
            const shared = session.share(session.checkPath(src, true));
            out.push(await session.call('importUrl', shared.url, shared.name));
          }
        }
        return text(out);
      }),
  );

  server.registerTool(
    'add_to_timeline',
    { title: 'Add to timeline', description: 'Places an imported asset at the end of the timeline (picture on the first video track, its sound linked on the first audio track). Returns the new clip ids and the timeline.', inputSchema: { assetId: z.string() } },
    ({ assetId }) => run(async () => text(await session.call('addToTimeline', assetId))),
  );

  server.registerTool('get_timeline', { title: 'Get timeline', description: 'The whole project: canvas, assets, tracks, every clip with its times, transform, effects and transition. Times are seconds.', inputSchema: {} }, () =>
    run(async () => text(await session.call('timeline'))),
  );

  server.registerTool(
    'edit',
    {
      title: 'Edit timeline',
      description: `Applies one or more editing commands as a single undo step. If any command is invalid nothing changes and the reason is returned.\n${COMMANDS}`,
      inputSchema: { commands: z.array(z.record(z.string(), z.unknown())).min(1).max(500) },
    },
    ({ commands }) => run(async () => text(await session.call('edit', commands))),
  );

  server.registerTool(
    'add_text',
    {
      title: 'Add text',
      description:
        'Adds a title or caption. Hindi and mixed Hindi-English are shaped correctly. Fonts: Mukta, Noto Sans Devanagari, Hind, Poppins, Baloo 2, Tiro Devanagari Hindi, Yatra One, Rozha One, Kalam. ' +
        'size is the text height as a fraction of the canvas height (0.08 is a normal title). y positive moves down (0.35 is a lower third).',
      inputSchema: {
        content: z.string().min(1),
        start: z.number().min(0),
        duration: z.number().positive(),
        font: z.string().optional(),
        size: z.number().min(0.01).max(0.6).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        bold: z.boolean().optional(),
        align: z.enum(['left', 'center', 'right']).optional(),
        outlineColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        outlineWidth: z.number().min(0).max(0.3).optional(),
        background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Colour of a box behind the text'),
        x: z.number().min(-1).max(1).optional(),
        y: z.number().min(-1).max(1).optional(),
      },
    },
    (a) =>
      run(async () => {
        const style: Record<string, unknown> = {};
        if (a.font) style['font'] = a.font;
        if (a.size) style['size'] = a.size;
        if (a.color) style['color'] = a.color;
        if (a.bold !== undefined) style['weight'] = a.bold ? 700 : 400;
        if (a.align) style['align'] = a.align;
        if (a.outlineColor) style['strokeColor'] = a.outlineColor;
        if (a.outlineWidth !== undefined) style['strokeWidth'] = a.outlineWidth;
        if (a.background) style['background'] = a.background;
        return text(await session.call('addText', a.content, a.start, a.duration, style, { x: a.x, y: a.y }));
      }),
  );

  server.registerTool(
    'list_effects',
    {
      title: 'List effects, filters and transitions',
      description: 'The library. kind: "effect" (blur, glitch, light, masks, green screen...), "filter" (colour looks) or "transition". Set details true to get each setting with its range.',
      inputSchema: { kind: z.enum(['effect', 'filter', 'transition']).optional(), category: z.string().optional(), details: z.boolean().default(false) },
    },
    ({ kind, category, details }) => run(async () => text(await session.call('listEffects', kind ?? null, category ?? null, details))),
  );

  server.registerTool(
    'apply_effect',
    {
      title: 'Apply effect or filter',
      description: 'Adds an effect or filter to a clip (video, image, text or adjustment clip). Effects stack in the order added. values and colors override the defaults listed by list_effects.',
      inputSchema: { clipId: z.string(), effectId: z.string(), values: z.record(z.string(), z.number()).optional(), colors: z.record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional() },
    },
    ({ clipId, effectId, values, colors }) => run(async () => text(await session.call('applyEffect', clipId, effectId, values ?? {}, colors ?? {}))),
  );

  server.registerTool(
    'set_transition',
    {
      title: 'Set transition',
      description: 'Sets how a clip arrives from the clip directly before it on the same track. Pass transitionId null to remove it.',
      inputSchema: { clipId: z.string(), transitionId: z.string().nullable(), duration: z.number().positive().max(10).default(1) },
    },
    ({ clipId, transitionId, duration }) => run(async () => text(await session.call('setTransition', clipId, transitionId, duration))),
  );

  server.registerTool(
    'preview_frame',
    { title: 'Preview frame', description: 'Renders the timeline at a time and returns the picture, so you can see the result of your edits.', inputSchema: { time: z.number().min(0), width: z.number().int().min(64).max(1920).default(640) } },
    ({ time, width }) =>
      run(async () => {
        const f = await session.call<{ width: number; height: number; png: string }>('frame', time, width);
        return { content: [{ type: 'image', data: f.png, mimeType: 'image/png' }, { type: 'text', text: `Frame at ${time} s, ${f.width}x${f.height}` }] };
      }),
  );

  server.registerTool(
    'export_video',
    {
      title: 'Export video',
      description: 'Renders the whole timeline to a video file at an absolute path on this computer. format mp4 (H.264 + AAC), webm (VP9 + Opus), or sound only as m4a or wav. shortSide is the output size, e.g. 1080 for 1080p, 2160 for 4K, 4320 for 8K, 8640 for 16K; omit to use the canvas size. H.264 goes up to 4K on most computers; 8K needs webm or an AV1 format, and 16K needs AV1, is very slow and needs a lot of memory.',
      inputSchema: { outputPath: z.string(), format: z.enum(['mp4', 'webm', 'mp4-av1', 'webm-av1', 'm4a', 'wav']).default('mp4'), shortSide: z.number().int().min(144).max(8640).optional(), quality: z.enum(['standard', 'high']).default('standard') },
    },
    ({ outputPath, format, shortSide, quality }) =>
      run(async () => {
        const path = session.checkPath(outputPath, false);
        const r = await session.call<{ bytes: number }>('exportVideo', { mp4: 'mp4-avc', webm: 'webm-vp9', 'mp4-av1': 'mp4-av1', 'webm-av1': 'webm-av1', m4a: 'm4a-aac', wav: 'wav-pcm' }[format], shortSide ?? null, quality === 'high' ? 1.6 : 1);
        await session.saveProduced(path, r.bytes);
        return text({ saved: path, ...r });
      }),
  );

  server.registerTool(
    'save_project_file',
    { title: 'Save project file', description: 'Saves the open project with its media as one .cinevyx file that opens in Cinevyx on the web, Windows and Android.', inputSchema: { outputPath: z.string() } },
    ({ outputPath }) =>
      run(async () => {
        const path = session.checkPath(outputPath, false);
        const r = await session.call<{ bytes: number }>('saveProjectFile');
        await session.saveProduced(path, r.bytes);
        return text({ saved: path, ...r });
      }),
  );

  server.registerTool(
    'generate_captions',
    {
      title: 'Generate captions from speech',
      description:
        'Listens to the timeline on this computer and adds captions with word-by-word highlighting. language is a code such as "hi" (Hindi), "en", "bn", "ta", "te", "mr"; omit to detect it. ' +
        'model: "tiny" or "base" are fast, "small" is the usual choice for Hindi, "turbo" is the most accurate and needs a strong PC. The first use of a model downloads it, which can take several minutes.',
      inputSchema: { language: z.string().min(2).max(5).optional(), model: z.enum(['tiny', 'base', 'small', 'turbo']).default('small') },
    },
    ({ language, model }) => run(async () => text(await session.call('generateCaptions', language ?? null, model))),
  );

  server.registerTool(
    'normalize_loudness',
    {
      title: 'Normalize loudness',
      description: 'Measures a sound clip\'s loudness (LUFS, ITU-R BS.1770) and sets its volume to reach the target. -14 suits YouTube, Instagram and most platforms.',
      inputSchema: { clipId: z.string(), targetLufs: z.number().min(-30).max(-6).default(-14) },
    },
    ({ clipId, targetLufs }) => run(async () => text(await session.call('normalise', clipId, targetLufs))),
  );

  server.registerTool(
    'remove_silences',
    {
      title: 'Remove silences',
      description: 'Finds quiet stretches in the timeline\'s sound and cuts them out of every track (picture, sound and captions), closing the gaps. One undo step.',
      inputSchema: { thresholdDb: z.number().min(-70).max(-10).default(-40).describe('Sound below this level counts as silence'), minSilence: z.number().min(0.2).max(10).default(0.5).describe('Only silences at least this long, in seconds') },
    },
    ({ thresholdDb, minSilence }) => run(async () => text(await session.call('removeSilences', thresholdDb, minSilence))),
  );

  server.registerTool(
    'get_transcript',
    {
      title: 'Get transcript',
      description: 'Every spoken word with its start and end time in seconds (available after generate_captions). To cut words out of the video, use the edit tool with {type:"rippleDeleteRange", start, end} covering their times.',
      inputSchema: {},
    },
    () => run(async () => text(await session.call('transcript'))),
  );

  server.registerTool(
    'export_subtitles',
    { title: 'Export subtitles', description: 'Writes the project\'s captions to a subtitle file (srt, vtt or ass) at an absolute path, and returns the text.', inputSchema: { outputPath: z.string(), format: z.enum(['srt', 'vtt', 'ass']).default('srt') } },
    ({ outputPath, format }) =>
      run(async () => {
        const path = session.checkPath(outputPath, false);
        const body = await session.call<string>('subtitles', format);
        if (!body.includes('-->') && !body.includes('Dialogue:')) throw new Error('This project has no captions yet. Use generate_captions or import_subtitles first.');
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, body, 'utf8');
        return text({ saved: path, subtitles: body });
      }),
  );

  server.registerTool(
    'import_subtitles',
    { title: 'Import subtitles', description: 'Adds captions from an SRT, VTT or ASS file at an absolute path.', inputSchema: { path: z.string() } },
    ({ path }) => run(async () => text(await session.call('importSubtitles', readFileSync(session.checkPath(path, true), 'utf8')))),
  );

  server.registerTool('undo', { title: 'Undo', description: 'Undoes the last edit.', inputSchema: {} }, () => run(async () => text(await session.call('undo'))));
  server.registerTool('redo', { title: 'Redo', description: 'Redoes the edit that was last undone.', inputSchema: {} }, () => run(async () => text(await session.call('redo'))));

  return server;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const httpAt = args.indexOf('--http');
  if (httpAt < 0) {
    // stdio: the client (Claude Desktop, Claude Code, Gemini CLI...) starts this process itself.
    await buildServer().connect(new StdioServerTransport());
    return;
  }
  const port = Number(args[httpAt + 1] ?? 8787);
  const host = args.includes('--host') ? String(args[args.indexOf('--host') + 1]) : '127.0.0.1';
  const token = process.env['CINEVYX_MCP_TOKEN'] ?? randomBytes(24).toString('hex');
  const http = createServer(async (req, res) => {
    try {
      if (new URL(req.url ?? '/', 'http://x').pathname !== '/mcp') return void res.writeHead(404).end('Not found');
      if (req.headers.authorization !== `Bearer ${token}`) return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end('Unauthorized');
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
      // Stateless: each request gets its own protocol server; they all drive the one editor.
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => void transport.close());
      await buildServer().connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: String(err) }, id: null }));
    }
  });
  http.listen(port, host, () => {
    // stderr, so it never mixes with protocol output.
    console.error(`Cinevyx MCP server: http://${host}:${port}/mcp`);
    console.error(`Send the header  Authorization: Bearer ${token}`);
  });
}

const stop = () => void session.close().finally(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.stdin.on('close', stop);

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
