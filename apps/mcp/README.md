# Cinevyx MCP server

Lets an AI assistant edit video with Cinevyx: import files, cut, add Hindi titles, apply any of
the effects, filters and transitions, look at frames, and export. It drives the real Cinevyx
engine in a hidden Chrome window, so the assistant gets the same results the app gives you.

Tested here with a real MCP client over both transports (`pnpm test:mcp`, `node tests/mcp-http.test.mjs`,
`node tests/mcp-captions.test.mjs`).
Not yet tried inside Claude Desktop, Gemini CLI or ChatGPT themselves.

## Before you start

```
pnpm install
pnpm build        # the server uses apps/web/dist
```

Google Chrome (or Microsoft Edge) must be installed. Node 22.18 or newer.

## Connect an assistant on this computer (stdio)

The assistant starts the server itself. Use the full path to `apps/mcp/src/server.ts`.

**Claude Code**

```
claude mcp add cinevyx -- node "C:\Users\impra\Desktop\Cinevyx Video Editor\apps\mcp\src\server.ts"
```

**Claude Desktop** (Settings, Developer, Edit Config) and **Gemini CLI** (`~/.gemini/settings.json`) use the same shape:

```json
{
  "mcpServers": {
    "cinevyx": {
      "command": "node",
      "args": ["C:\\Users\\impra\\Desktop\\Cinevyx Video Editor\\apps\\mcp\\src\\server.ts"]
    }
  }
}
```

Then ask, for example: "Use Cinevyx to open C:\Users\me\Videos\trip.mp4, cut out the first three
seconds, add the title 'मेरी यात्रा', apply a warm film look and export it to my Desktop."

## Connect a remote assistant (HTTP)

Some assistants, ChatGPT among them, only connect to MCP servers over an HTTPS address.

```
pnpm --filter @cinevyx/mcp start:http        # http://127.0.0.1:8787/mcp
```

It prints an access token; every request must send `Authorization: Bearer <token>` (set your own
with `CINEVYX_MCP_TOKEN`). The server listens on this computer only. To let a cloud assistant
reach it you must put an HTTPS tunnel or reverse proxy in front of it yourself; anyone who has
the address and the token can then read and write the files this server is allowed to touch, so
set `CINEVYX_MCP_ROOTS` first.

## About files

- The server reads and writes files on the computer it runs on. Give it full paths
  (`C:\Users\me\Videos\clip.mp4`) or direct download links.
- A video you attach to a chat in claude.ai, ChatGPT or Gemini stays with that service; this
  server cannot see it. Tell the assistant where the file is on your computer instead.
- `CINEVYX_MCP_ROOTS` limits the folders it may use, for example
  `CINEVYX_MCP_ROOTS=C:\Users\me\Videos;C:\Users\me\Desktop`. Without it, any path the assistant
  is given is allowed.
- Projects made through the server are kept in `~/.cinevyx/mcp-profile` and appear in
  `list_projects`. `save_project_file` writes a `.cinevyx` file you can open in the app.
- Set `CINEVYX_MCP_SHOW=1` to watch the editor window while the assistant works.

## Tools

| Tool | What it does |
|---|---|
| `editor_status` | Renderer, export formats, size of the effects library, open project |
| `list_projects`, `create_project`, `open_project` | Project handling |
| `import_media` | Add video, audio or images by path or URL |
| `add_to_timeline` | Place an asset at the end of the timeline |
| `get_timeline` | Everything in the project, with ids and times in seconds |
| `edit` | Any editing commands as one undo step: split, delete, move, trim, slip, slide, speed, reverse, keyframes, blend modes, effect settings, transitions, tracks, markers |
| `add_text` | Title or caption, Hindi included |
| `list_effects`, `apply_effect`, `set_transition` | The effects, filters and transitions library |
| `generate_captions`, `export_subtitles`, `import_subtitles` | Captions from speech on this computer with word highlighting; SRT, VTT and ASS files |
| `normalize_loudness` | Measure a clip's loudness and set it to the level platforms play at |
| `remove_silences`, `get_transcript` | Cut quiet stretches automatically; read the word-by-word transcript to cut by what was said |
| `preview_frame` | The rendered picture at a time, so the assistant can check its work |
| `export_video` | MP4 (H.264) or WebM (VP9) to a path |
| `save_project_file` | Portable `.cinevyx` file |
| `undo`, `redo` | History |

Not available through the server yet: audio-only export, and anything
else the app itself does not have yet (see FEATURES.md).
