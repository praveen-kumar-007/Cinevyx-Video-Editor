import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { type Server, createServer } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, type Page, chromium } from 'playwright-core';
import { installPageApi } from './inpage.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.map': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};

const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' };

/**
 * One running Cinevyx editor: the built web app served on a local port and opened in a
 * headless Chrome. The real engine does the work, so whatever the app can do, the tools can.
 */
export class EditorSession {
  private server: Server | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private port = 0;
  private starting: Promise<Page> | null = null;
  /** Local files the page may fetch, by token. Only files a tool call named are ever served. */
  private readonly shared = new Map<string, string>();
  private readonly webRoot: string;
  private readonly profileDir: string;
  /** If set (CINEVYX_MCP_ROOTS, separated by the OS path separator), files outside these folders are refused. */
  private readonly allowedRoots: string[];

  constructor() {
    const here = dirname(fileURLToPath(import.meta.url));
    this.webRoot = process.env['CINEVYX_WEB_DIST'] ?? resolve(here, '..', '..', 'web', 'dist');
    this.profileDir = process.env['CINEVYX_MCP_PROFILE'] ?? join(homedir(), '.cinevyx', 'mcp-profile');
    this.allowedRoots = (process.env['CINEVYX_MCP_ROOTS'] ?? '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean).map((r) => resolve(r));
  }

  /** Checks a path a tool was given. Throws with a message meant for the assistant. */
  checkPath(path: string, mustExist: boolean): string {
    if (!isAbsolute(path)) throw new Error(`"${path}" is not an absolute path. Give the full path, for example C:\\Users\\name\\Videos\\clip.mp4.`);
    const full = normalize(path);
    if (this.allowedRoots.length && !this.allowedRoots.some((r) => full === r || full.startsWith(r + sep))) {
      throw new Error(`"${full}" is outside the folders this server may use (${this.allowedRoots.join(', ')}).`);
    }
    if (mustExist && (!existsSync(full) || !statSync(full).isFile())) throw new Error(`File not found: ${full}`);
    return full;
  }

  private startServer(): Promise<void> {
    return new Promise((done, fail) => {
      this.server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        let file: string | undefined;
        if (url.pathname.startsWith('/__local/')) {
          file = this.shared.get(url.pathname.slice('/__local/'.length));
        } else {
          const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
          const candidate = normalize(join(this.webRoot, rel));
          if (candidate.startsWith(this.webRoot + sep)) file = candidate;
        }
        if (!file || !existsSync(file) || !statSync(file).isFile()) {
          res.writeHead(404, ISOLATION).end('Not found');
          return;
        }
        res.writeHead(200, { ...ISOLATION, 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': statSync(file).size, 'Cache-Control': 'no-store' });
        createReadStream(file).pipe(res);
      });
      this.server.on('error', fail);
      // Loopback only: nothing on the network can reach the editor or the shared files.
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        done();
      });
    });
  }

  /** The editor page, started on first use. */
  ready(): Promise<Page> {
    this.starting ??= (async () => {
      if (!existsSync(join(this.webRoot, 'index.html'))) throw new Error(`Cinevyx is not built: ${this.webRoot} has no index.html. Run "pnpm build" in the Cinevyx folder.`);
      await this.startServer();
      mkdirSync(this.profileDir, { recursive: true });
      const options = {
        headless: process.env['CINEVYX_MCP_SHOW'] !== '1',
        viewport: { width: 1440, height: 900 },
        // The offline cache would keep serving an old build from this long-lived profile.
        serviceWorkers: 'block' as const,
        args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'],
      };
      try {
        this.context = await chromium.launchPersistentContext(this.profileDir, { ...options, channel: 'chrome' });
      } catch {
        this.context = await chromium.launchPersistentContext(this.profileDir, { ...options, channel: 'msedge' });
      }
      const page = this.context.pages()[0] ?? (await this.context.newPage());
      await page.goto(`http://127.0.0.1:${this.port}/`);
      await page.waitForFunction(() => !!(globalThis as { __cinevyx?: unknown }).__cinevyx && !document.querySelector('[role="status"]'), undefined, { timeout: 60_000 });
      await page.evaluate(installPageApi);
      this.page = page;
      return page;
    })();
    this.starting.catch(() => (this.starting = null));
    return this.starting;
  }

  /** Calls a method of the in-page API and returns its result. Errors carry the page's own message. */
  async call<T>(method: string, ...args: unknown[]): Promise<T> {
    const page = await this.ready();
    try {
      return (await page.evaluate(([m, a]) => (globalThis as any).__mcp[m as string](...(a as unknown[])), [method, args] as const)) as T;
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      throw new Error(text.replace(/^page\.evaluate: /, '').replace(/^Error: /, '').split('\n    at ')[0]!);
    }
  }

  /** Makes a local file fetchable by the page and returns its URL and name. */
  share(path: string): { url: string; name: string } {
    const token = `${this.shared.size}-${Math.random().toString(36).slice(2)}`;
    this.shared.set(token, path);
    return { url: `http://127.0.0.1:${this.port}/__local/${token}`, name: basename(path) };
  }

  /** Copies the file the page last produced (an export or a project file) to disk, piece by piece. */
  async saveProduced(outputPath: string, bytes: number): Promise<void> {
    mkdirSync(dirname(outputPath), { recursive: true });
    const out = await open(outputPath, 'w');
    try {
      const CHUNK = 3 * 1024 * 1024;
      for (let offset = 0; offset < bytes; offset += CHUNK) {
        await out.write(Buffer.from(await this.call<string>('fileChunk', offset, CHUNK), 'base64'));
      }
    } catch (err) {
      await out.close();
      await rm(outputPath, { force: true });
      throw err;
    }
    await out.close();
  }

  async close(): Promise<void> {
    await this.context?.close().catch(() => undefined);
    this.server?.close();
  }
}
