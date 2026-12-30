// Runs the Android Gradle wrapper with the toolchain from the tools folder (see CLAUDE.md).
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tools = process.env.CINEVYX_TOOLS ?? 'C:/Users/impra/cinevyx-tools';
const android = join(dirname(fileURLToPath(import.meta.url)), '..', 'android');
const sdk = process.env.ANDROID_HOME ?? join(tools, 'android-sdk');
const jdk = existsSync(join(tools, 'jdk21')) ? join(tools, 'jdk21') : process.env.JAVA_HOME;
if (!jdk || !existsSync(sdk)) {
  console.error('JDK 21 or Android SDK not found. See CLAUDE.md, "Toolchain".');
  process.exit(1);
}
writeFileSync(join(android, 'local.properties'), `sdk.dir=${sdk.replaceAll('\\', '/')}\n`);
const wrapper = process.platform === 'win32' ? `"${join(android, 'gradlew.bat')}"` : './gradlew';
const r = spawnSync(wrapper, [...process.argv.slice(2), '--console=plain'], {
  cwd: android,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, JAVA_HOME: jdk, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk },
});
process.exit(r.status ?? 1);
