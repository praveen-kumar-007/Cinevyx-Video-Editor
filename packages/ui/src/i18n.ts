import { useStore } from './store';

export type Lang = 'en' | 'hi';

const en = {
  'app.tagline': 'Video editor',
  'app.milestone': 'Milestone 0: stack proof',
  'lang.switch': 'हिन्दी',
  'empty.title': 'Open a video to begin',
  'empty.body': 'Your video stays on this device. Nothing is uploaded.',
  'empty.cta': 'Open video',
  'empty.drop': 'or drop a file here',
  'open.another': 'Open another',
  'loading.media': 'Reading the file…',
  'loading.start': 'Checking what this device can do…',
  'transport.play': 'Play',
  'transport.pause': 'Pause',
  'transport.prev': 'Previous frame',
  'transport.next': 'Next frame',
  'info.title': 'Clip',
  'info.duration': 'Duration',
  'info.video': 'Video',
  'info.audio': 'Audio',
  'info.noAudio': 'No audio',
  'info.size': 'File size',
  'device.title': 'This device',
  'device.renderer': 'Renderer',
  'device.gpu': 'Graphics',
  'device.codecs': 'Can export',
  'device.storage': 'Project database',
  'device.dbDisk': 'SQLite {v}, saved on device',
  'device.dbMemory': 'SQLite {v}, memory only (not saved)',
  'device.cores': '{n} CPU threads',
  'device.native': 'Native export helpers',
  'device.yes': 'Available',
  'device.no': 'Not in this build',
  'device.exports': 'Exports recorded: {n}',
  'export.title': 'Export',
  'export.size': 'Size',
  'export.source': 'Original',
  'export.format': 'Format',
  'export.start': 'Export video',
  'export.cancel': 'Cancel',
  'export.progress': 'Frame {a} of {b}',
  'export.done': 'Export finished',
  'export.stats': '{frames} frames, {size}, {time} s ({speed}x real time)',
  'export.saved': 'Saved to the file you chose.',
  'export.download': 'Save to device',
  'export.share': 'Save and share',
  'export.delivered': 'Done.',
  'export.cancelled': 'Export cancelled. The partial file was removed.',
  'export.probe': 'Checked with {tool}',
  'export.none': 'No export format works on this device.',
  'problem.no-webcodecs': 'This browser has no WebCodecs, so video cannot be decoded here. Use a current version of Chrome or Edge, or the Cinevyx Windows or Android app.',
  'problem.no-gpu': 'Neither WebGPU nor WebGL2 is available, so frames cannot be drawn. Turn on hardware acceleration in the browser settings or update the graphics driver.',
  'problem.no-offscreen': 'This browser cannot draw from a background thread. Use a current version of Chrome or Edge.',
  'problem.no-opfs': 'Private on-device storage is unavailable (often in private windows). Projects will not be saved; exports still work through downloads.',
  'problem.no-h264-encode': 'This device has no H.264 encoder for the browser. Export uses WebM instead.',
  'problem.not-isolated': 'The page is not cross-origin isolated, so multi-threaded AI features will run slower.',
  'error.unsupported-format': 'Cinevyx cannot read this file type yet. MP4, MOV, WebM and MKV files work.',
  'error.cannot-decode': 'This device cannot decode the video codec in this file. Convert it to H.264 MP4 and try again.',
  'error.no-video': 'This file has no video or audio that can be played.',
  'error.cannot-encode': 'This device cannot encode with these settings. Pick a smaller size or another format.',
  'error.generic': 'Something went wrong: {msg}',
  'error.dismiss': 'Dismiss',
} as const;

export type MessageKey = keyof typeof en;

const hi: Record<MessageKey, string> = {
  'app.tagline': 'वीडियो एडिटर',
  'app.milestone': 'चरण 0: तकनीकी जाँच',
  'lang.switch': 'English',
  'empty.title': 'शुरू करने के लिए वीडियो खोलें',
  'empty.body': 'आपका वीडियो इसी डिवाइस पर रहता है। कुछ भी अपलोड नहीं होता।',
  'empty.cta': 'वीडियो खोलें',
  'empty.drop': 'या फ़ाइल यहाँ छोड़ें',
  'open.another': 'दूसरा खोलें',
  'loading.media': 'फ़ाइल पढ़ी जा रही है…',
  'loading.start': 'डिवाइस की क्षमता जाँची जा रही है…',
  'transport.play': 'चलाएँ',
  'transport.pause': 'रोकें',
  'transport.prev': 'पिछला फ़्रेम',
  'transport.next': 'अगला फ़्रेम',
  'info.title': 'क्लिप',
  'info.duration': 'अवधि',
  'info.video': 'वीडियो',
  'info.audio': 'ऑडियो',
  'info.noAudio': 'ऑडियो नहीं है',
  'info.size': 'फ़ाइल का आकार',
  'device.title': 'यह डिवाइस',
  'device.renderer': 'रेंडरर',
  'device.gpu': 'ग्राफ़िक्स',
  'device.codecs': 'एक्सपोर्ट फ़ॉर्मैट',
  'device.storage': 'प्रोजेक्ट डेटाबेस',
  'device.dbDisk': 'SQLite {v}, डिवाइस पर सुरक्षित',
  'device.dbMemory': 'SQLite {v}, केवल मेमोरी में (सेव नहीं होगा)',
  'device.cores': '{n} CPU थ्रेड',
  'device.native': 'नेटिव एक्सपोर्ट',
  'device.yes': 'उपलब्ध',
  'device.no': 'इस संस्करण में नहीं',
  'device.exports': 'दर्ज एक्सपोर्ट: {n}',
  'export.title': 'एक्सपोर्ट',
  'export.size': 'आकार',
  'export.source': 'मूल',
  'export.format': 'फ़ॉर्मैट',
  'export.start': 'वीडियो एक्सपोर्ट करें',
  'export.cancel': 'रद्द करें',
  'export.progress': 'फ़्रेम {a} / {b}',
  'export.done': 'एक्सपोर्ट पूरा हुआ',
  'export.stats': '{frames} फ़्रेम, {size}, {time} सेकंड (वास्तविक समय से {speed} गुना)',
  'export.saved': 'आपकी चुनी हुई फ़ाइल में सेव हो गया।',
  'export.download': 'डिवाइस में सेव करें',
  'export.share': 'सेव करें और शेयर करें',
  'export.delivered': 'हो गया।',
  'export.cancelled': 'एक्सपोर्ट रद्द किया गया। अधूरी फ़ाइल हटा दी गई।',
  'export.probe': '{tool} से जाँचा गया',
  'export.none': 'इस डिवाइस पर कोई एक्सपोर्ट फ़ॉर्मैट काम नहीं करता।',
  'problem.no-webcodecs': 'इस ब्राउज़र में WebCodecs नहीं है, इसलिए वीडियो यहाँ नहीं चल सकता। नया Chrome या Edge इस्तेमाल करें, या Cinevyx का Windows या Android ऐप।',
  'problem.no-gpu': 'WebGPU और WebGL2 दोनों उपलब्ध नहीं हैं, इसलिए फ़्रेम नहीं दिख सकते। ब्राउज़र सेटिंग में हार्डवेयर एक्सेलरेशन चालू करें या ग्राफ़िक्स ड्राइवर अपडेट करें।',
  'problem.no-offscreen': 'यह ब्राउज़र बैकग्राउंड थ्रेड से ड्रॉ नहीं कर सकता। नया Chrome या Edge इस्तेमाल करें।',
  'problem.no-opfs': 'डिवाइस का निजी स्टोरेज उपलब्ध नहीं है (अक्सर प्राइवेट विंडो में)। प्रोजेक्ट सेव नहीं होंगे; एक्सपोर्ट डाउनलोड से चलेगा।',
  'problem.no-h264-encode': 'इस डिवाइस के ब्राउज़र में H.264 एन्कोडर नहीं है। एक्सपोर्ट WebM में होगा।',
  'problem.not-isolated': 'पेज क्रॉस-ओरिजिन आइसोलेटेड नहीं है, इसलिए AI फ़ीचर धीमे चलेंगे।',
  'error.unsupported-format': 'Cinevyx अभी इस तरह की फ़ाइल नहीं पढ़ सकता। MP4, MOV, WebM और MKV फ़ाइलें चलती हैं।',
  'error.cannot-decode': 'यह डिवाइस इस फ़ाइल का वीडियो कोडेक नहीं चला सकता। इसे H.264 MP4 में बदलकर फिर कोशिश करें।',
  'error.no-video': 'इस फ़ाइल में चलाने लायक वीडियो या ऑडियो नहीं है।',
  'error.cannot-encode': 'यह डिवाइस इन सेटिंग पर एन्कोड नहीं कर सकता। छोटा आकार या दूसरा फ़ॉर्मैट चुनें।',
  'error.generic': 'कुछ गड़बड़ हुई: {msg}',
  'error.dismiss': 'हटाएँ',
};

const tables: Record<Lang, Record<MessageKey, string>> = { en, hi };

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  let s: string = tables[lang][key] ?? en[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function isMessageKey(key: string): key is MessageKey {
  return key in en;
}

/** Hook: returns a translate function bound to the current language. */
export function useT(): (key: MessageKey, vars?: Record<string, string | number>) => string {
  const lang = useStore((s) => s.lang);
  return (key, vars) => translate(lang, key, vars);
}
