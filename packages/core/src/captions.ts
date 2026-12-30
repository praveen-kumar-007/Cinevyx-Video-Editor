import type { Project, TextClip } from './model';
import { add } from './time';
import { clipEnd } from './timeline';
import { toSeconds } from './time';

/** A recognised word with its time on the timeline, in seconds (as speech recognition reports it). */
export interface SpokenWord {
  text: string;
  start: number;
  end: number;
}

/** One caption as shown on screen and written to a subtitle file. Times in seconds. */
export interface Cue {
  start: number;
  end: number;
  text: string;
  words?: SpokenWord[];
}

export interface GroupOptions {
  /** Longest caption in characters. Short lines read well on a phone. */
  maxChars: number;
  maxWords: number;
  /** A pause this long (seconds) starts a new caption. */
  maxGap: number;
  /** Longest time one caption may stay up. */
  maxDuration: number;
}

export const DEFAULT_GROUPING: GroupOptions = { maxChars: 30, maxWords: 6, maxGap: 0.6, maxDuration: 4 };

const ENDS_SENTENCE = /[.!?।॥]$/;

/** Splits a stream of words into captions: at pauses, at sentence ends, and before a line gets too long. */
export function groupWords(words: readonly SpokenWord[], o: GroupOptions = DEFAULT_GROUPING): Cue[] {
  const cues: Cue[] = [];
  let cur: SpokenWord[] = [];
  const flush = () => {
    if (cur.length === 0) return;
    cues.push({ start: cur[0]!.start, end: cur[cur.length - 1]!.end, text: cur.map((w) => w.text).join(' '), words: cur });
    cur = [];
  };
  for (const raw of words) {
    const text = raw.text.trim();
    if (!text) continue;
    const w = { text, start: raw.start, end: Math.max(raw.end, raw.start + 0.02) };
    const last = cur[cur.length - 1];
    if (last) {
      const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + text.length;
      if (w.start - last.end > o.maxGap || cur.length >= o.maxWords || chars > o.maxChars || w.end - cur[0]!.start > o.maxDuration || ENDS_SENTENCE.test(last.text)) flush();
    }
    cur.push(w);
  }
  flush();
  // A caption never runs into the next one, and stays up briefly after its last word.
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    cues[i]!.end = next ? Math.min(cues[i]!.end + 0.25, next.start) : cues[i]!.end + 0.25;
  }
  return cues;
}

/** Every caption clip in the project, in time order. */
export function captionCues(p: Project): Cue[] {
  const clips = p.tracks.flatMap((t) => (t.kind === 'text' && !t.hidden ? t.clips.filter((c): c is TextClip => c.kind === 'text' && c.caption) : []));
  return clips
    .map((c) => ({ start: toSeconds(c.start), end: toSeconds(clipEnd(c)), text: c.text.content }))
    .sort((a, b) => a.start - b.start);
}

function stamp(sec: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
}

export function toSrt(cues: readonly Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');
}

export function toVtt(cues: readonly Cue[]): string {
  return `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`;
}

const ASS_HEADER = `[Script Info]
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,2,0,2,20,20,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

export function toAss(cues: readonly Cue[]): string {
  const t = (sec: number) => {
    const cs = Math.max(0, Math.round(sec * 100));
    const p = (n: number) => String(n).padStart(2, '0');
    return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`;
  };
  return ASS_HEADER + cues.map((c) => `Dialogue: 0,${t(c.start)},${t(c.end)},Default,,0,0,0,,${c.text.replace(/\n/g, '\\N')}`).join('\n') + '\n';
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
function parseStamp(s: string): number | null {
  const m = TIME.exec(s);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000;
}

/** Reads SRT, WebVTT or ASS subtitles. Formatting tags are dropped. Returns an empty list if nothing was recognised. */
export function parseSubtitles(source: string): Cue[] {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues: Cue[] = [];
  if (/^\[Script Info\]|^Dialogue:/m.test(text)) {
    for (const line of text.split('\n')) {
      const m = /^Dialogue:\s*[^,]*,([^,]+),([^,]+),(?:[^,]*,){6}(.*)$/.exec(line);
      if (!m) continue;
      const start = parseStamp(m[1]!.trim().replace(/\.(\d\d)$/, '.$10'));
      const end = parseStamp(m[2]!.trim().replace(/\.(\d\d)$/, '.$10'));
      if (start !== null && end !== null) cues.push({ start, end, text: m[3]!.replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').trim() });
    }
  } else {
    for (const block of text.split(/\n{2,}/)) {
      const lines = block.split('\n');
      const at = lines.findIndex((l) => l.includes('-->'));
      if (at < 0) continue;
      const [a, b] = lines[at]!.split('-->');
      const start = parseStamp(a!);
      const end = parseStamp(b!);
      const body = lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, '').trim();
      if (start !== null && end !== null && body) cues.push({ start, end, text: body });
    }
  }
  return cues.filter((c) => c.end > c.start).sort((x, y) => x.start - y.start);
}

/** A word of the transcript with its place on the timeline, in seconds. */
export interface TranscriptWord extends SpokenWord {
  clipId: string;
}

/** The project's transcript: every caption word that has timing, in time order. */
export function transcriptWords(p: Project): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const t of p.tracks) {
    if (t.kind !== 'text') continue;
    for (const c of t.clips) {
      if (c.kind !== 'text' || !c.words) continue;
      for (const w of c.words) out.push({ clipId: c.id, text: w.text, start: toSeconds(add(c.start, w.t0)), end: toSeconds(add(c.start, w.t1)) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export interface SilenceOptions {
  /** Sound below this level (dB relative to full scale) counts as silence. */
  thresholdDb: number;
  /** Only silences at least this long (seconds) are removed. */
  minSilence: number;
  /** Quiet kept on each side of speech (seconds), so words are not clipped. */
  padding: number;
}

export const DEFAULT_SILENCE: SilenceOptions = { thresholdDb: -40, minSilence: 0.5, padding: 0.12 };

/**
 * Finds the silent spans in a loudness curve. `levels` holds one RMS value (0 to 1) per window
 * of `windowSec` seconds. Returns [start, end] pairs in seconds, already shrunk by the padding.
 */
export function findSilences(levels: ArrayLike<number>, windowSec: number, o: SilenceOptions = DEFAULT_SILENCE): [number, number][] {
  const limit = 10 ** (o.thresholdDb / 20);
  const out: [number, number][] = [];
  let from = -1;
  const close = (to: number) => {
    if (from < 0) return;
    // No padding against the very start or end of the timeline: there is no speech there to protect.
    const start = from * windowSec + (from === 0 ? 0 : o.padding);
    const end = to * windowSec - (to === levels.length ? 0 : o.padding);
    if (end - start >= o.minSilence - 2 * o.padding && end - start > 0 && to * windowSec - from * windowSec >= o.minSilence) out.push([start, end]);
    from = -1;
  };
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! < limit) {
      if (from < 0) from = i;
    } else close(i);
  }
  close(levels.length);
  return out;
}

/** Sounds people make while thinking. Kept short on purpose: real words are never removed automatically. */
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'er', 'erm', 'ah', 'hmm', 'hm', 'mm', 'mmm', 'अं', 'अँ', 'उम', 'उम्म', 'आं', 'हम्म', 'ह्म्म', 'एं']);

export function isFiller(word: string): boolean {
  return FILLERS.has(word.toLowerCase().replace(/[.,!?।…"']/g, '').trim());
}
