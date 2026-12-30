import { describe, expect, it } from 'vitest';
import { groupWords, parseSubtitles, toAss, toSrt, toVtt } from './captions';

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
});
