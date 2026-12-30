import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Locations of the toolchain installed outside the repo (see CLAUDE.md). */
export const TOOLS = process.env.CINEVYX_TOOLS ?? 'C:/Users/impra/cinevyx-tools';
const exe = process.platform === 'win32' ? '.exe' : '';
const inTools = (name) => join(TOOLS, 'ffmpeg', 'bin', name + exe);
export const FFMPEG = existsSync(inTools('ffmpeg')) ? inTools('ffmpeg') : 'ffmpeg';
export const FFPROBE = existsSync(inTools('ffprobe')) ? inTools('ffprobe') : 'ffprobe';
