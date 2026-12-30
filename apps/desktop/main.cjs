// Cinevyx for Windows: wraps the same web build and adds native helpers (FFmpeg, file reveal).
const { app, BrowserWindow, protocol, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { Readable } = require('node:stream');

const WEB_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web', 'dist');
const FF_DIR = app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg') : path.join(__dirname, 'ffmpeg-bin');
const ff = (name) => path.join(FF_DIR, `${name}.exe`);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.webmanifest': 'application/manifest+json',
};

// A standard, secure scheme so OPFS, workers, WebCodecs and cross-origin isolation all work.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

// Laptops with two GPUs: use the fast one for rendering and encoding.
app.commandLine.appendSwitch('force_high_performance_gpu');

function serve(request) {
  const url = new URL(request.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(WEB_ROOT, rel));
  if (!file.startsWith(WEB_ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), {
    headers: {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(fs.statSync(file).size),
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}

function run(file, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr?.trim().split('\n').pop() || err.message));
      else resolve(stdout);
    });
  });
}

async function probe(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !fs.existsSync(filePath)) throw new Error('File not found');
  const version = (await run(ff('ffprobe'), ['-version'])).split(/\s+/)[2] ?? '';
  const json = JSON.parse(await run(ff('ffprobe'), ['-v', 'error', '-count_packets', '-show_format', '-show_streams', '-of', 'json', filePath]));
  return {
    tool: `FFprobe ${version}`,
    format: json.format.format_name,
    durationSec: Number(json.format.duration),
    sizeBytes: Number(json.format.size),
    streams: json.streams
      .filter((s) => s.codec_type === 'video' || s.codec_type === 'audio')
      .map((s) => ({
        type: s.codec_type, codec: s.codec_name, width: s.width, height: s.height, frameRate: s.r_frame_rate,
        frames: s.nb_read_packets ? Number(s.nb_read_packets) : undefined,
        sampleRate: s.sample_rate ? Number(s.sample_rate) : undefined, channels: s.channels,
        durationSec: s.duration ? Number(s.duration) : undefined,
      })),
  };
}

let encoderCache = null;
/** Hardware encoders that really work on this PC, found by a tiny trial encode of each. */
function encoders() {
  encoderCache ??= (async () => {
    const candidates = ['h264_nvenc', 'hevc_nvenc', 'av1_nvenc', 'h264_qsv', 'hevc_qsv', 'av1_qsv', 'h264_amf', 'hevc_amf', 'av1_amf', 'h264_mf', 'hevc_mf'];
    const results = await Promise.all(
      candidates.map((c) =>
        run(ff('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=size=640x360:rate=30:duration=0.2', '-pix_fmt', c.endsWith('_qsv') ? 'nv12' : 'yuv420p', '-c:v', c, '-f', 'null', '-'], 20000)
          .then(() => c, () => null),
      ),
    );
    return results.filter(Boolean);
  })();
  return encoderCache;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: '#0d0f14', autoHideMenuBar: true, title: 'Cinevyx Video Editor',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://cinevyx/') && !(process.env.CINEVYX_DEV_URL && url.startsWith(process.env.CINEVYX_DEV_URL))) e.preventDefault();
  });
  void win.loadURL(process.env.CINEVYX_DEV_URL || 'app://cinevyx/index.html');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    protocol.handle('app', serve);
    ipcMain.handle('cinevyx:probe', (_e, p) => probe(p));
    ipcMain.handle('cinevyx:encoders', () => encoders());
    ipcMain.handle('cinevyx:reveal', (_e, p) => {
      if (typeof p === 'string' && fs.existsSync(p)) shell.showItemInFolder(p);
    });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
