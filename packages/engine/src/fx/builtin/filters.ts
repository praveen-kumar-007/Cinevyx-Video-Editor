import type { FxDef } from '../lang';
import { type Category, c, f } from './helpers';

/**
 * Filters are looks built on one colour-grading shader. Each has its own starting values, and
 * every value stays adjustable after the filter is applied. Names and recipes are original.
 */
const GRADE = `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let orig: vec3f = unpremul(m);
  var rgb: vec3f = orig * pow(2.0, $exposure);
  // White balance: warm/cool on the red-blue axis, tint on the green-magenta axis.
  rgb = rgb * vec3f(1.0 + $temp * 0.3 + $tintgm * 0.08, 1.0 - $tintgm * 0.2, 1.0 - $temp * 0.3 + $tintgm * 0.08);
  let l0: f32 = sat(luma(rgb));
  rgb = rgb + vec3f($shadows * 0.3 * pow(1.0 - l0, 3.0) + $highlights * 0.3 * pow(l0, 3.0));
  rgb = (rgb - vec3f(0.5)) * (1.0 + $contrast) + vec3f(0.5);
  let l1: f32 = luma(rgb);
  let chroma: f32 = max(rgb.r, max(rgb.g, rgb.b)) - min(rgb.r, min(rgb.g, rgb.b));
  // Vibrance lifts dull colours more than vivid ones.
  rgb = mix(vec3f(l1), rgb, max(0.0, 1.0 + $saturation + $vibrance * (1.0 - sat(chroma))));
  rgb = mix(rgb, vec3f(luma(rgb)), $mono);
  let l2: f32 = sat(luma(rgb));
  rgb = rgb + (($shade - vec3f(0.502)) * (1.0 - l2) + ($glowc - vec3f(0.502)) * l2) * $toning;
  rgb = rgb * (1.0 - $fade * 0.25) + vec3f($fade * 0.16);
  let d: f32 = length((uv - vec2f(0.5)) * vec2f(min($aspect, 1.6), 1.0));
  rgb = rgb * (1.0 - sstep(0.35, 0.95, d) * $vignette);
  rgb = rgb + vec3f(hash21(uv * $res * 0.7 + vec2f(floor($time * 24.0) * 5.0)) - 0.5) * $grain * 0.25;
  return premul(mix(orig, rgb, $strength), m.a);
}`;

interface Look {
  exposure?: number; contrast?: number; saturation?: number; vibrance?: number; temp?: number; tintgm?: number;
  shadows?: number; highlights?: number; mono?: number; toning?: number; shade?: string; glowc?: string;
  fade?: number; vignette?: number; grain?: number;
}

function filter(id: string, category: Category, en: string, hi: string, v: Look): FxDef {
  return {
    id: `look-${id}`,
    kind: 'filter',
    category,
    name: { en, hi },
    params: [
      f('strength', 'Strength', 'असर', 1, 0, 1),
      f('exposure', 'Exposure', 'एक्सपोज़र', v.exposure ?? 0, -2, 2),
      f('contrast', 'Contrast', 'कंट्रास्ट', v.contrast ?? 0, -1, 1),
      f('saturation', 'Saturation', 'रंग की गहराई', v.saturation ?? 0, -1, 1),
      f('vibrance', 'Vibrance', 'जीवंतता', v.vibrance ?? 0, -1, 1),
      f('temp', 'Warmth', 'गर्माहट', v.temp ?? 0, -1, 1),
      f('tintgm', 'Tint', 'टिंट', v.tintgm ?? 0, -1, 1),
      f('shadows', 'Shadows', 'छाया', v.shadows ?? 0, -1, 1),
      f('highlights', 'Highlights', 'उजाले', v.highlights ?? 0, -1, 1),
      f('mono', 'Black and white', 'श्वेत-श्याम', v.mono ?? 0, 0, 1),
      f('toning', 'Toning', 'टोनिंग', v.toning ?? 0, 0, 1),
      c('shade', 'Shadow colour', 'छाया का रंग', v.shade ?? '#808080'),
      c('glowc', 'Highlight colour', 'उजाले का रंग', v.glowc ?? '#808080'),
      f('fade', 'Fade', 'फीकापन', v.fade ?? 0, 0, 1),
      f('vignette', 'Vignette', 'विनेट', v.vignette ?? 0, 0, 1),
      f('grain', 'Grain', 'ग्रेन', v.grain ?? 0, 0, 1),
    ],
    code: GRADE,
  };
}

export const FILTERS: FxDef[] = [
  // Natural: gentle corrections that keep skin tones honest.
  filter('adjust', 'filter-natural', 'Adjust (neutral)', 'समायोजन (सादा)', {}),
  filter('clear-day', 'filter-natural', 'Clear day', 'साफ़ दिन', { contrast: 0.12, vibrance: 0.25, highlights: -0.1, shadows: 0.1 }),
  filter('soft-skin', 'filter-natural', 'Soft light', 'कोमल रोशनी', { contrast: -0.1, temp: 0.08, shadows: 0.2, fade: 0.12, vibrance: 0.1 }),
  filter('morning', 'filter-natural', 'Morning', 'सुबह', { exposure: 0.12, temp: -0.08, vibrance: 0.2, fade: 0.08, toning: 0.12, glowc: '#fff2d6', shade: '#7a8696' }),
  filter('golden-hour', 'filter-natural', 'Golden hour', 'सुनहरी शाम', { temp: 0.35, contrast: 0.08, vibrance: 0.2, toning: 0.2, glowc: '#ffc27a', shade: '#70607a', vignette: 0.15 }),
  filter('shade-cool', 'filter-natural', 'Cool shade', 'ठंडी छाँव', { temp: -0.28, contrast: 0.06, saturation: -0.05, toning: 0.1, shade: '#607a96' }),
  filter('garden', 'filter-natural', 'Garden', 'बगीचा', { vibrance: 0.4, tintgm: 0.12, contrast: 0.08, shadows: 0.1 }),
  filter('food', 'filter-natural', 'Fresh plate', 'ताज़ा थाली', { vibrance: 0.45, temp: 0.12, contrast: 0.15, highlights: 0.1 }),
  filter('monsoon', 'filter-natural', 'Monsoon', 'मानसून', { temp: -0.12, tintgm: 0.1, saturation: -0.12, contrast: 0.1, fade: 0.1, toning: 0.15, shade: '#5c7a80' }),

  // Film: looks in the spirit of printed film, built from first principles.
  filter('print-warm', 'filter-film', 'Warm print', 'गर्म प्रिंट', { contrast: 0.15, temp: 0.15, saturation: -0.08, fade: 0.14, toning: 0.22, shade: '#5a7088', glowc: '#ffd9a8', grain: 0.2 }),
  filter('print-cool', 'filter-film', 'Cool print', 'ठंडा प्रिंट', { contrast: 0.18, temp: -0.12, saturation: -0.1, fade: 0.1, toning: 0.2, shade: '#4f6f96', glowc: '#f2f0e0', grain: 0.2 }),
  filter('teal-amber', 'filter-film', 'Teal and amber', 'नीला-अंबर', { contrast: 0.2, vibrance: 0.15, toning: 0.45, shade: '#2f8a94', glowc: '#ffb066' }),
  filter('faded-roll', 'filter-film', 'Faded roll', 'फीकी रील', { contrast: -0.12, saturation: -0.2, fade: 0.4, temp: 0.08, grain: 0.3, vignette: 0.15 }),
  filter('bleach', 'filter-film', 'Silver retain', 'चाँदी असर', { contrast: 0.4, saturation: -0.55, highlights: 0.1, grain: 0.25 }),
  filter('cross', 'filter-film', 'Cross process', 'क्रॉस प्रोसेस', { contrast: 0.25, tintgm: 0.25, vibrance: 0.3, toning: 0.35, shade: '#3a4fa0', glowc: '#e8ff9a' }),
  filter('matinee', 'filter-film', 'Matinee', 'मैटिनी', { contrast: 0.1, temp: 0.2, saturation: 0.1, fade: 0.2, toning: 0.25, shade: '#8a5a50', glowc: '#ffe2a0', grain: 0.25, vignette: 0.25 }),
  filter('reel-70', 'filter-film', 'Seventies reel', 'सत्तर की रील', { temp: 0.3, saturation: 0.12, contrast: -0.05, fade: 0.28, toning: 0.3, shade: '#7a6a3a', glowc: '#ffd27a', grain: 0.35, vignette: 0.3 }),
  filter('noir-colour', 'filter-film', 'Night street', 'रात की सड़क', { exposure: -0.15, contrast: 0.3, saturation: -0.25, toning: 0.4, shade: '#28407a', glowc: '#ffb070', vignette: 0.4 }),

  // Mood: stronger colour stories.
  filter('dusk', 'filter-mood', 'Dusk', 'गोधूलि', { exposure: -0.1, temp: -0.05, tintgm: -0.15, toning: 0.4, shade: '#4a3f8a', glowc: '#ff9a7a', contrast: 0.1 }),
  filter('rose', 'filter-mood', 'Rose', 'गुलाबी', { temp: 0.1, tintgm: -0.25, fade: 0.15, toning: 0.3, shade: '#8a5a7a', glowc: '#ffd0d8', contrast: -0.05 }),
  filter('forest', 'filter-mood', 'Deep forest', 'घना जंगल', { tintgm: 0.2, saturation: -0.1, contrast: 0.18, toning: 0.35, shade: '#2f5a4a', glowc: '#e0d8a0', vignette: 0.3 }),
  filter('ocean', 'filter-mood', 'Ocean', 'सागर', { temp: -0.35, vibrance: 0.3, contrast: 0.1, toning: 0.25, shade: '#205a8a', glowc: '#d8f4ff' }),
  filter('desert', 'filter-mood', 'Desert', 'रेगिस्तान', { temp: 0.4, saturation: -0.1, contrast: 0.15, highlights: 0.1, toning: 0.3, shade: '#8a5a3a', glowc: '#ffdca0' }),
  filter('winter', 'filter-mood', 'Winter', 'सर्दी', { temp: -0.3, saturation: -0.3, exposure: 0.1, fade: 0.2, toning: 0.2, shade: '#6a80a0', glowc: '#f0f6ff' }),
  filter('festival', 'filter-mood', 'Festival', 'उत्सव', { vibrance: 0.6, saturation: 0.15, contrast: 0.15, temp: 0.12, highlights: 0.1 }),
  filter('dream-haze', 'filter-mood', 'Haze', 'धुंध', { contrast: -0.25, fade: 0.45, saturation: -0.1, temp: 0.1, toning: 0.2, glowc: '#ffe8d0', shade: '#807a90' }),
  filter('moody', 'filter-mood', 'Moody', 'गंभीर', { exposure: -0.2, contrast: 0.3, saturation: -0.3, shadows: -0.2, toning: 0.3, shade: '#30506a', glowc: '#d8c8a8', vignette: 0.45 }),
  filter('neon-night', 'filter-mood', 'Neon night', 'नियॉन रात', { contrast: 0.25, vibrance: 0.5, toning: 0.5, shade: '#5a20a0', glowc: '#30e0e8', exposure: -0.05 }),

  // Mono: black and white with different characters.
  filter('mono-clean', 'filter-mono', 'Clean mono', 'साफ़ श्वेत-श्याम', { mono: 1, contrast: 0.1 }),
  filter('mono-hard', 'filter-mono', 'Hard mono', 'तीखा श्वेत-श्याम', { mono: 1, contrast: 0.55, shadows: -0.2, highlights: 0.15, grain: 0.2 }),
  filter('mono-soft', 'filter-mono', 'Soft mono', 'कोमल श्वेत-श्याम', { mono: 1, contrast: -0.15, fade: 0.3, shadows: 0.15 }),
  filter('sepia', 'filter-mono', 'Sepia', 'सीपिया', { mono: 1, contrast: 0.05, toning: 0.7, shade: '#70502a', glowc: '#ffe6b8', fade: 0.12 }),
  filter('cyanotype', 'filter-mono', 'Blueprint', 'नीला छापा', { mono: 1, contrast: 0.15, toning: 0.8, shade: '#103a70', glowc: '#d8ecff' }),
  filter('selenium', 'filter-mono', 'Cool silver', 'ठंडी चाँदी', { mono: 1, contrast: 0.2, toning: 0.35, shade: '#4a4a70', glowc: '#f0f0e8', grain: 0.15 }),
  filter('newsprint', 'filter-mono', 'Newsprint', 'अख़बार', { mono: 1, contrast: 0.35, fade: 0.25, toning: 0.3, shade: '#504a40', glowc: '#f0e8d8', grain: 0.45 }),

  // Bold: for thumbnails, sports and music videos.
  filter('punch', 'filter-bold', 'Punch', 'दमदार', { contrast: 0.35, vibrance: 0.4, saturation: 0.1, shadows: -0.1 }),
  filter('pop', 'filter-bold', 'Pop', 'चटक', { saturation: 0.45, contrast: 0.2, exposure: 0.08 }),
  filter('crisp', 'filter-bold', 'Crisp', 'करारा', { contrast: 0.28, highlights: 0.15, shadows: -0.12, vibrance: 0.15, temp: -0.05 }),
  filter('sport', 'filter-bold', 'Stadium', 'स्टेडियम', { contrast: 0.3, vibrance: 0.35, temp: -0.1, toning: 0.15, shade: '#204a8a', vignette: 0.2 }),
  filter('candy', 'filter-bold', 'Candy', 'कैंडी', { saturation: 0.35, tintgm: -0.15, exposure: 0.1, fade: 0.1, toning: 0.25, shade: '#8a50a0', glowc: '#ffe0f0' }),
  filter('blockbuster', 'filter-bold', 'Big screen', 'बड़ा पर्दा', { contrast: 0.32, saturation: 0.05, toning: 0.5, shade: '#1f7f8f', glowc: '#ffa860', vignette: 0.3 }),
  filter('drama', 'filter-bold', 'Drama', 'नाटकीय', { contrast: 0.5, saturation: -0.15, shadows: -0.3, highlights: 0.2, vignette: 0.5 }),
  filter('sunburn', 'filter-bold', 'Sunburn', 'धूप', { exposure: 0.15, temp: 0.3, saturation: 0.2, contrast: 0.2, highlights: 0.2, toning: 0.2, glowc: '#ffb060' }),

  // More looks.
  filter('portrait', 'filter-natural', 'Portrait', 'पोर्ट्रेट', { exposure: 0.08, contrast: 0.05, temp: 0.06, vibrance: 0.15, shadows: 0.12, vignette: 0.2 }),
  filter('wedding', 'filter-natural', 'Celebration', 'समारोह', { exposure: 0.12, temp: 0.14, vibrance: 0.3, fade: 0.08, highlights: -0.08, toning: 0.12, glowc: '#ffe4c4' }),
  filter('travel', 'filter-natural', 'Travel', 'यात्रा', { contrast: 0.18, vibrance: 0.45, temp: 0.05, shadows: 0.08, toning: 0.15, shade: '#2f6a8a', glowc: '#ffd9a0' }),
  filter('news', 'filter-natural', 'Newsroom', 'समाचार कक्ष', { contrast: 0.12, saturation: -0.05, temp: -0.06, highlights: -0.1, shadows: 0.1 }),
  filter('kodak-gold', 'filter-film', 'Sunny print', 'धूप प्रिंट', { temp: 0.22, contrast: 0.12, saturation: 0.12, fade: 0.1, toning: 0.2, shade: '#70704a', glowc: '#ffd38a', grain: 0.2 }),
  filter('expired', 'filter-film', 'Expired roll', 'पुरानी रील', { tintgm: -0.2, temp: 0.1, contrast: -0.08, fade: 0.3, saturation: -0.1, toning: 0.35, shade: '#7a3f7a', glowc: '#e8ffb0', grain: 0.4, vignette: 0.25 }),
  filter('thriller', 'filter-mood', 'Thriller', 'रोमांच', { exposure: -0.25, contrast: 0.35, saturation: -0.35, tintgm: 0.12, toning: 0.4, shade: '#1f4a40', glowc: '#c8d0b0', vignette: 0.5 }),
  filter('romance', 'filter-mood', 'Romance', 'रोमांस', { exposure: 0.1, temp: 0.2, tintgm: -0.12, contrast: -0.08, fade: 0.2, toning: 0.3, shade: '#8a4a5a', glowc: '#ffe0d0', vignette: 0.2 }),
  filter('cyber', 'filter-bold', 'Cyber', 'साइबर', { contrast: 0.3, saturation: 0.2, toning: 0.6, shade: '#3a0f8a', glowc: '#00f0c8', vignette: 0.3 }),
  filter('gold-black', 'filter-bold', 'Gold and black', 'सुनहरा-काला', { mono: 1, contrast: 0.4, toning: 0.75, shade: '#1a1206', glowc: '#ffd060', vignette: 0.35 }),
];

