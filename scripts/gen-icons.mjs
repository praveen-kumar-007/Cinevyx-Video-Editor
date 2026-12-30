// Makes every icon and splash image from the brand logo (branding/logo.png, supplied by the owner).
// The small icons use only the mark (the film-strip "C"); the splash screens use the mark with the name.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = 1254; // the logo is 1254 px square
const data = `data:image/png;base64,${readFileSync(join(root, 'branding/logo.png')).toString('base64')}`;
// Squares of the logo, as centre x, centre y and side, in logo pixels.
const MARK = { cx: 620, cy: 478, side: 640 };
const FULL = { cx: 630, cy: 590, side: 960 };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ deviceScaleFactor: 1 });

// The logo's own background colour, so the surround matches it exactly.
await page.setContent(`<img id="i" src="${data}">`);
const bg = await page.evaluate(async () => {
  const img = document.getElementById('i');
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d');
  g.drawImage(img, 600, 120, 8, 8, 0, 0, 8, 8);
  const [r, gr, b] = g.getImageData(4, 4, 1, 1).data;
  return `rgb(${r},${gr},${b})`;
});
console.log('background', bg);

/**
 * One image: `w` x `h`, with the chosen square of the logo drawn `fill` times the short side wide.
 * `shape`: 'square' fills the image, 'rounded' and 'circle' leave transparent corners.
 */
async function render(file, w, h, part, fill, shape = 'square') {
  const s = Math.min(w, h) * fill;
  const k = s / part.side;
  const radius = shape === 'circle' ? '50%' : shape === 'rounded' ? '22%' : '0';
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>html,body{margin:0;background:transparent}
    .o{width:${w}px;height:${h}px;background:${bg};border-radius:${radius};display:flex;align-items:center;justify-content:center;overflow:hidden}
    .i{width:${s}px;height:${s}px;background:url(${data}) no-repeat;background-size:${SRC * k}px ${SRC * k}px;background-position:${-(part.cx - part.side / 2) * k}px ${-(part.cy - part.side / 2) * k}px;
      /* fade the edge of the cut-out into the surround */
      -webkit-mask-image:radial-gradient(closest-side,#000 86%,transparent 100%);mask-image:radial-gradient(closest-side,#000 86%,transparent 100%)}
    </style><div class="o"><div class="i"></div></div>`);
  await page.waitForFunction(() => document.fonts.ready.then(() => true));
  const out = join(root, file);
  mkdirSync(dirname(out), { recursive: true });
  const png = await page.screenshot({ omitBackground: true });
  writeFileSync(out, png);
  return png;
}

await render('apps/desktop/build/icon.png', 512, 512, MARK, 0.9, 'rounded');
await render('apps/web/public/icon-192.png', 192, 192, MARK, 0.78);
await render('apps/web/public/icon-512.png', 512, 512, MARK, 0.78); // also the maskable icon: the mark stays inside the safe circle
await render('packages/ui/src/assets/logo.png', 160, 160, MARK, 0.94);
const small = await render('apps/web/public/favicon.png', 64, 64, MARK, 0.96, 'rounded');
// The browser tab icon: the same picture inside an SVG, so existing references keep working.
writeFileSync(join(root, 'apps/web/public/icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${small.toString('base64')}"/></svg>\n`);

// Android launcher icons and splash screens, at the sizes the project already has.
const res = join(root, 'apps/android/android/app/src/main/res');
const size = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
for (const dir of readdirSync(res)) {
  for (const name of readdirSync(join(res, dir))) {
    if (!name.endsWith('.png')) continue;
    const rel = `apps/android/android/app/src/main/res/${dir}/${name}`;
    const [w, h] = size(join(res, dir, name));
    if (name === 'splash.png') await render(rel, w, h, FULL, 0.62);
    else if (name === 'ic_launcher_foreground.png') await render(rel, w, h, MARK, 0.56); // inside the adaptive icon's safe zone
    else if (name === 'ic_launcher_round.png') await render(rel, w, h, MARK, 0.76, 'circle');
    else if (name === 'ic_launcher.png') await render(rel, w, h, MARK, 0.86, 'rounded');
  }
}
const hex = '#' + bg.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
writeFileSync(join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${hex}</color>\n</resources>\n`);
console.log('done', hex);
await browser.close();
