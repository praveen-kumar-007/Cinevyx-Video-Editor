import type { TextProps } from '@cinevyx/core';

/** Fonts shipped with Cinevyx. All are under the SIL Open Font License; see THIRD_PARTY.md. */
export interface FontInfo {
  family: string;
  /** Script coverage, shown in the font menu. */
  scripts: 'hindi+latin' | 'latin';
  files: { weight: string; url: string }[];
}

const font = (file: string) => new URL(`../../assets/fonts/${file}`, import.meta.url).href;

export const FONTS: readonly FontInfo[] = [
  { family: 'Mukta', scripts: 'hindi+latin', files: [{ weight: '400', url: font('Mukta-Regular.ttf') }, { weight: '700', url: font('Mukta-Bold.ttf') }] },
  { family: 'Noto Sans Devanagari', scripts: 'hindi+latin', files: [{ weight: '100 900', url: font('NotoSansDevanagari-Variable.ttf') }] },
  { family: 'Hind', scripts: 'hindi+latin', files: [{ weight: '400', url: font('Hind-Regular.ttf') }, { weight: '700', url: font('Hind-Bold.ttf') }] },
  { family: 'Poppins', scripts: 'hindi+latin', files: [{ weight: '400', url: font('Poppins-Regular.ttf') }, { weight: '700', url: font('Poppins-Bold.ttf') }] },
  { family: 'Baloo 2', scripts: 'hindi+latin', files: [{ weight: '400 800', url: font('Baloo2-Variable.ttf') }] },
  { family: 'Tiro Devanagari Hindi', scripts: 'hindi+latin', files: [{ weight: '400', url: font('TiroDevanagariHindi-Regular.ttf') }] },
  { family: 'Yatra One', scripts: 'hindi+latin', files: [{ weight: '400', url: font('YatraOne-Regular.ttf') }] },
  { family: 'Rozha One', scripts: 'hindi+latin', files: [{ weight: '400', url: font('RozhaOne-Regular.ttf') }] },
  { family: 'Kalam', scripts: 'hindi+latin', files: [{ weight: '400', url: font('Kalam-Regular.ttf') }, { weight: '700', url: font('Kalam-Bold.ttf') }] },
];

const FALLBACK = 'Noto Sans Devanagari';
const loading = new Map<string, Promise<void>>();

/** Loads a bundled font family into this worker (once). Unknown names fall back to the default. */
export function ensureFont(family: string): Promise<void> {
  const info = FONTS.find((f) => f.family === family) ?? FONTS.find((f) => f.family === FALLBACK)!;
  let p = loading.get(info.family);
  if (!p) {
    p = Promise.all(
      info.files.map(async (f) => {
        const face = new FontFace(info.family, `url("${f.url}")`, { weight: f.weight });
        await face.load();
        (self as unknown as { fonts: FontFaceSet }).fonts.add(face);
      }),
    ).then(() => undefined);
    // A failed load must not poison the cache: try again next time.
    p.catch(() => loading.delete(info.family));
    loading.set(info.family, p);
  }
  return p;
}

const cache = new Map<string, OffscreenCanvas>();
const CACHE_LIMIT = 48;

/**
 * Draws styled text to a transparent canvas. The browser's own text engine does the shaping
 * (HarfBuzz inside Chromium), so Devanagari conjuncts, matras and mixed Hindi-English lines come
 * out right, and identically in preview and export because both run this code.
 * `px` is the text size in output pixels. Fonts must already be loaded with `ensureFont`.
 * `activeWord` is the index (counting words separated by spaces, across lines) of the word to
 * draw in the highlight colour, or -1 for none.
 */
export function rasterizeText(text: TextProps, px: number, activeWord = -1): OffscreenCanvas {
  const size = Math.max(4, Math.round(px));
  const key = `${size}|${activeWord}|${JSON.stringify(text)}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const fontCss = `${text.weight} ${size}px "${text.font}", "${FALLBACK}", sans-serif`;
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  probe.font = fontCss;
  const lines = text.content.split('\n');
  const widths = lines.map((l) => probe.measureText(l).width);
  const metrics = probe.measureText('Mgकि');
  const ascent = metrics.fontBoundingBoxAscent || size * 0.9;
  const descent = metrics.fontBoundingBoxDescent || size * 0.3;
  const lineH = size * text.lineHeight;
  const stroke = text.strokeWidth * size;
  const blur = text.shadowBlur * size;
  const offset = text.shadowOffset * size;
  const boxPad = text.background ? size * 0.28 : 0;
  const pad = Math.ceil(stroke + blur * 2 + Math.abs(offset) + boxPad + 2);
  const textW = Math.max(1, ...widths);
  const textH = ascent + descent + lineH * (lines.length - 1);
  const canvas = new OffscreenCanvas(Math.ceil(textW + pad * 2), Math.ceil(textH + pad * 2));
  const c = canvas.getContext('2d')!;
  if (text.background) {
    c.fillStyle = text.background;
    c.beginPath();
    c.roundRect(pad - boxPad, pad - boxPad, textW + boxPad * 2, textH + boxPad * 2, size * 0.18);
    c.fill();
  }
  c.font = fontCss;
  c.textBaseline = 'alphabetic';
  c.lineJoin = 'round';
  c.miterLimit = 2;
  const draw = (fn: (line: string, x: number, y: number) => void) => {
    lines.forEach((line, i) => {
      const x = text.align === 'left' ? pad : text.align === 'right' ? pad + textW - widths[i]! : pad + (textW - widths[i]!) / 2;
      fn(line, x, pad + ascent + i * lineH);
    });
  };
  if (blur > 0 || offset !== 0) {
    c.shadowColor = text.shadowColor;
    c.shadowBlur = blur;
    c.shadowOffsetX = offset;
    c.shadowOffsetY = offset;
  }
  if (stroke > 0) {
    // Twice the width, drawn under the fill, leaves an outline of `stroke` outside the letters.
    c.strokeStyle = text.strokeColor;
    c.lineWidth = stroke * 2;
    draw((line, x, y) => c.strokeText(line, x, y));
    c.shadowColor = 'transparent';
  }
  c.fillStyle = text.color;
  draw((line, x, y) => c.fillText(line, x, y));
  if (activeWord >= 0 && text.highlight) {
    // Redraw just the spoken word over the line. Words are separated by spaces, and shaping never
    // crosses a space in Devanagari or Latin, so the word lands exactly on its plain copy.
    c.shadowColor = 'transparent';
    c.fillStyle = text.highlight;
    let index = 0;
    draw((line, x, y) => {
      const parts = line.split(/(\s+)/);
      let prefix = '';
      for (const part of parts) {
        if (part.trim()) {
          if (index === activeWord) c.fillText(part, x + c.measureText(prefix).width, y);
          index++;
        }
        prefix += part;
      }
    });
  }
  cache.set(key, canvas);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return canvas;
}
