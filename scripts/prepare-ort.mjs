// Copies the neural-network runtime (ONNX Runtime Web) into packages/ai/assets/ort so the app
// ships it itself instead of fetching it from a CDN. Run automatically by "pnpm dev" and "pnpm build".
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The package does not export its files, so locate it through the folder pnpm links it into.
const dist = join(root, 'packages/ai/node_modules/onnxruntime-web/dist');
const out = join(root, 'packages/ai/assets/ort');
mkdirSync(out, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  const src = join(dist, f);
  const dest = join(out, f);
  if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) copyFileSync(src, dest);
}
