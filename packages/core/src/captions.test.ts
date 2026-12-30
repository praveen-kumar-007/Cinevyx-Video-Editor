import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands';
import { findSilences, groupWords, isFiller, parseSubtitles, toAss, toSrt, toVtt, transcriptWords } from './captions';
import { type Clip, makeMediaClip, makeTextClip } from './model';
import { createProject, createTrack } from './project-io';
import { projectDuration } from './timeline';
import { rat, toSeconds } from './time';

const w = (text: string, start: number, end: number) => ({ text, start, end });

describe('captions', () => {
  it('groups words at pauses, sentence ends and length limits', () => {
    const cues = groupWords([
      w(' Hello', 0, 0.4), w(' everyone.', 0.4, 0.9), w(' Today', 1.0, 1.3), w(' we', 1.3, 1.4), w(' edit', 1.4, 1.7), w(' a', 1.7, 1.8), w(' video', 1.8, 2.2),
      w(' together', 2.2, 2.8), w(' now', 2.8, 3.0), w('', 3, 3), w(' Later', 5.0, 5.4),
    ]);
    expect(cues.map((c) => c.text)).toEqual(['Hello everyone.', 'Today we edit a video together', 'now', 'Later']);
    // No caption overlaps the next; the last word stays up briefly.
    expect(cues[0]!.end).toBeCloseTo(1.0, 5);
    expect(cues[2]!.end).toBeCloseTo(3.25, 5);
    expect(cues[1]!.words).toHaveLength(6);
  });

  it('breaks Hindi at the danda and keeps Devanagari intact', () => {
    const cues = groupWords([w('नमस्ते', 0, 0.5), w('दोस्तों।', 0.5, 1.1), w('आज', 1.2, 1.5), w('हम', 1.5, 1.7)]);
    expect(cues.map((c) => c.text)).toEqual(['नमस्ते दोस्तों।', 'आज हम']);
  });

  it('writes SRT, VTT and ASS and reads each back', () => {
    const cues = [{ start: 1.5, end: 3.25, text: 'नमस्ते दुनिया' }, { start: 3661.001, end: 3662, text: 'Two\nlines' }];
    const srt = toSrt(cues);
    expect(srt).toContain('1\n00:00:01,500 --> 00:00:03,250\nनमस्ते दुनिया');
    expect(srt).toContain('01:01:01,001 --> 01:01:02,000');
    expect(toVtt(cues).startsWith('WEBVTT\n\n00:00:01.500 --> 00:00:03.250')).toBe(true);
    for (const text of [srt, toVtt(cues), toAss(cues)]) {
      const back = parseSubtitles(text);
      expect(back.map((c) => c.text)).toEqual(['नमस्ते दुनिया', 'Two\nlines']);
      expect(back[0]!.start).toBeCloseTo(1.5, 2);
      expect(back[1]!.end).toBeCloseTo(3662, 2);
    }
  });

  it('tolerates Windows line endings, a BOM, tags and VTT without hours', () => {
    const cues = parseSubtitles('\uFEFFWEBVTT\r\n\r\ncue-1\r\n00:01.000 --> 00:02.500 align:center\r\n<b>Hi</b> <c.yellow>there</c>\r\n\r\nNOTE ignored\r\n');
    expect(cues).toEqual([{ start: 1, end: 2.5, text: 'Hi there' }]);
    expect(parseSubtitles('just some text')).toEqual([]);
  });

  it('finds silences, keeps a little quiet around speech and ignores short pauses', () => {
    // 20 ms windows: speech 0-1 s, silence 1-3 s, speech 3-3.5 s, short pause 3.5-3.8 s, speech 3.8-5 s, silence 5-6 s (to the end).
    const levels = Array.from({ length: 300 }, (_, i) => {
      const t = i * 0.02;
      return (t >= 1 && t < 3) || (t >= 3.5 && t < 3.8) || t >= 5 ? 0.001 : 0.2;
    });
    const s = findSilences(levels, 0.02);
    expect(s.map(([a, b]) => [Number(a.toFixed(2)), Number(b.toFixed(2))])).toEqual([[1.12, 2.88], [5.12, 6]]);
    expect(findSilences(levels, 0.02, { thresholdDb: -80, minSilence: 0.5, padding: 0.1 })).toEqual([]);
  });

  it('recognises filler sounds in English and Hindi, and never real words', () => {
    expect(['Um,', 'uh', 'Hmm.', 'अं', 'उम्म']. every(isFiller)).toBe(true);
    expect(['umbrella', 'like', 'so', 'मतलब', 'हम']. some(isFiller)).toBe(false);
  });

  it('cutting a span of time removes it from every track and drops the caption words inside it', () => {
    const S = (n: number, d = 1) => rat(n, d);
    let p = createProject('cut');
    const [v, a] = [p.tracks[0]!.id, p.tracks[1]!.id];
    const cc = createTrack('text', 'CC1');
    const asset = { id: 'A', name: 'a.mp4', kind: 'video' as const, duration: S(20), sizeBytes: 1, video: { width: 1920, height: 1080, frameRate: S(30), rotation: 0 as const, codec: 'avc' }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' } };
    const caption: Clip = {
      ...makeTextClip({ id: 'cap', start: S(2), duration: S(4), content: 'one two three four' }),
      caption: true,
      words: [{ text: 'one', t0: S(0), t1: S(1) }, { text: 'two', t0: S(1), t1: S(2) }, { text: 'three', t0: S(2), t1: S(3) }, { text: 'four', t0: S(3), t1: S(4) }],
    };
    p = applyCommand(p, { type: 'batch', commands: [
      { type: 'addAsset', asset },
      { type: 'addTrack', track: cc },
      { type: 'insertClips', mode: 'overwrite', items: [
        { trackId: v, clip: makeMediaClip({ id: 'v1', assetId: 'A', start: S(0), duration: S(10), sourceIn: S(0), linkId: 'L' }) },
        { trackId: a, clip: makeMediaClip({ id: 'a1', assetId: 'A', start: S(0), duration: S(10), sourceIn: S(0), linkId: 'L' }) },
        { trackId: cc.id, clip: caption },
        { trackId: cc.id, clip: { ...makeTextClip({ id: 'later', start: S(7), duration: S(2), content: 'later' }), caption: true, words: [{ text: 'later', t0: S(0), t1: S(2) }] } },
      ] },
      { type: 'addMarker', marker: { id: 'm1', time: S(4), label: '', color: '#fff' } },
      { type: 'addMarker', marker: { id: 'm2', time: S(8), label: '', color: '#fff' } },
    ] });
    // Remove 3 s to 5 s: the words "two" and "three".
    const q = applyCommand(p, { type: 'rippleDeleteRange', start: S(3), end: S(5) });
    expect(toSeconds(projectDuration(q))).toBe(8);
    const shape = (i: number) => q.tracks[i]!.clips.map((c) => [toSeconds(c.start), toSeconds(c.duration), c.kind === 'media' ? toSeconds(c.sourceIn) : c.kind === 'text' ? c.text.content : null]);
    expect(shape(0)).toEqual([[0, 3, 0], [3, 5, 5]]);
    expect(shape(1)).toEqual([[0, 3, 0], [3, 5, 5]]);
    expect(shape(2)).toEqual([[2, 1, 'one'], [3, 1, 'four'], [5, 2, 'later']]);
    expect(transcriptWords(q).map((w) => [w.text, w.start, w.end])).toEqual([['one', 2, 3], ['four', 3, 4], ['later', 5, 7]]);
    expect(q.markers.map((m) => [m.id, toSeconds(m.time)])).toEqual([['m2', 6]]);
    // A caption that lies wholly inside the span disappears; a locked track is left alone.
    const gone = applyCommand(p, { type: 'rippleDeleteRange', start: S(1), end: S(6.5 * 2, 2) });
    expect(gone.tracks[2]!.clips.map((c) => c.id)).toEqual(['later']);
    const locked = applyCommand(applyCommand(p, { type: 'setTrack', trackId: a, locked: true }), { type: 'rippleDeleteRange', start: S(3), end: S(5) });
    expect(toSeconds(locked.tracks[1]!.clips[0]!.duration)).toBe(10);
    expect(() => applyCommand(p, { type: 'rippleDeleteRange', start: S(5), end: S(5) })).toThrow(/empty/);
  });
});

