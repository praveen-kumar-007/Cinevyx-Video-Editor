// Installs the debug .apk on the phone connected by USB and starts it.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS } from './tools.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const adb = join(process.env.ANDROID_HOME ?? join(TOOLS, 'android-sdk'), 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const apk = join(root, 'apps/android/android/app/build/outputs/apk/debug/app-debug.apk');
if (!existsSync(apk)) {
  console.error('No .apk found. Run "pnpm build:apk" first.');
  process.exit(1);
}
const devices = execFileSync(adb, ['devices'], { encoding: 'utf8' }).split('\n').slice(1).filter((l) => /\tdevice/.test(l));
if (devices.length === 0) {
  console.error('No phone found. Connect it by USB, turn on Developer options > USB debugging, and accept the prompt on the phone.');
  process.exit(1);
}
execFileSync(adb, ['install', '-r', apk], { stdio: 'inherit' });
execFileSync(adb, ['shell', 'am', 'start', '-n', 'com.cinevyx.editor/.MainActivity'], { stdio: 'inherit' });
console.log('Cinevyx is installed and running on the phone.');
