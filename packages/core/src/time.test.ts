import { describe, expect, it } from 'vitest';
import { FPS, ZERO, add, cmp, div, eq, frameAt, frameTime, fromSeconds, mul, nearestFrame, rat, snapToFrame, sub, toMicros, toTimecode } from './time';

describe('rational time', () => {
  it('normalises', () => {
    expect(rat(2, 4)).toEqual({ n: 1, d: 2 });
    expect(rat(1, -2)).toEqual({ n: -1, d: 2 });
    expect(rat(0, 5)).toEqual(ZERO);
    expect(() => rat(1, 0)).toThrow();
    expect(() => rat(0.5)).toThrow();
  });

  it('adds, subtracts, multiplies and divides exactly', () => {
    expect(add(rat(1, 3), rat(1, 6))).toEqual(rat(1, 2));
    expect(sub(rat(1, 2), rat(1, 2))).toEqual(ZERO);
    expect(mul(rat(2, 3), rat(3, 4))).toEqual(rat(1, 2));
    expect(div(rat(1, 2), rat(1, 4))).toEqual(rat(2));
    expect(cmp(rat(1, 3), rat(1, 2))).toBe(-1);
  });

  it('never drifts over an hour of NTSC frames', () => {
    const dur = frameTime(1, FPS.ntsc30);
    let t = ZERO;
    for (let i = 0; i < 107892; i++) t = add(t, dur);
    expect(eq(t, frameTime(107892, FPS.ntsc30))).toBe(true);
    expect(frameAt(t, FPS.ntsc30)).toBe(107892);
  });

  it('maps times to frames', () => {
    expect(frameAt(rat(1, 2), FPS.f30)).toBe(15);
    expect(frameAt(rat(999, 30000), FPS.f30)).toBe(0);
    expect(nearestFrame(rat(49, 3000), FPS.f30)).toBe(0);
    expect(nearestFrame(rat(51, 3000), FPS.f30)).toBe(1);
    expect(snapToFrame(rat(51, 3000), FPS.f30)).toEqual(rat(1, 30));
  });

  it('converts at the edges', () => {
    expect(fromSeconds(1.5)).toEqual(rat(3, 2));
    expect(toMicros(rat(1, 30))).toBe(33333);
    expect(toTimecode(rat(3661), FPS.f30)).toBe('01:01:01:00');
    expect(toTimecode(rat(31, 30), FPS.f30)).toBe('00:00:01:01');
  });

  it('throws on overflow instead of losing precision', () => {
    expect(() => mul(rat(Number.MAX_SAFE_INTEGER), rat(2))).toThrow();
  });
});
