// Copies the LGPL shared-library FFmpeg build into ffmpeg-bin/ so electron-builder can bundle it.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tools = process.env.CINEVYX_TOOLS ?? 'C:/Users/impra/cinevyx-tools';
const src = join(tools, 'ffmpeg-shared');
const dest = join(dirname(fileURLToPath(import.meta.url)), '..', 'ffmpeg-bin');
if (!existsSync(join(src, 'bin', 'ffmpeg.exe'))) {
  console.error(`FFmpeg not found at ${src}. See CLAUDE.md, "Toolchain".`);
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const f of readdirSync(join(src, 'bin'))) {
  if (f === 'ffplay.exe') continue;
  cpSync(join(src, 'bin', f), join(dest, f));
}
for (const f of readdirSync(src)) if (/^licen[cs]e/i.test(f)) cpSync(join(src, f), join(dest, 'FFMPEG-' + f));
console.log('FFmpeg (LGPL, shared) copied to', dest);
