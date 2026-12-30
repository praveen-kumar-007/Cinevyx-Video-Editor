// Checks the HTTP transport of the MCP server: token required, tools listed, a tool call answered.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '../apps/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StreamableHTTPClientTransport } from '../apps/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cinevyx-mcp-http-'));
const port = 8791;
const token = 'test-token-123';
const child = spawn(process.execPath, [join(root, 'apps/mcp/src/server.ts'), '--http', String(port)], { env: { ...process.env, CINEVYX_MCP_TOKEN: token, CINEVYX_MCP_PROFILE: profile }, stdio: ['pipe', 'ignore', 'pipe'] });
await new Promise((ready) => child.stderr.on('data', (d) => String(d).includes('/mcp') && ready()));
try {
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  const denied = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 401);
  const client = new Client({ name: 'http-test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const tools = (await client.listTools()).tools;
  assert.ok(tools.length >= 17);
  const r = await client.callTool({ name: 'editor_status', arguments: {} }, undefined, { timeout: 120_000 });
  const status = JSON.parse(r.content[0].text);
  assert.ok(status.library.effects >= 60);
  await client.close();
  console.log(`MCP HTTP test passed: 401 without token, ${tools.length} tools, editor on ${status.renderer}`);
} finally {
  child.stdin.end();
  child.kill();
  setTimeout(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }), 1500);
}
