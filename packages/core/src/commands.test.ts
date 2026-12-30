import { describe, expect, it } from 'vitest';
import { type Command, EditError, applyCommand } from './commands';
import { canRedo, canUndo, createHistory, execute, redo, undo } from './history';
import { type Asset, type Clip, type Project, makeAdjustClip, makeMediaClip, makeTextClip } from './model';
import { EASES, clipKeyTimes, easeAt, evalAnim } from './anim';
import { createTrack } from './project-io';
import { createProject, parseProject, serializeProject } from './project-io';
import { clipAt, clipEnd, findClip, projectDuration, snap, snapPoints, sourceTime, withLinked } from './timeline';
import { type Rational, rat, sub, toSeconds } from './time';

const asset = (id: string, seconds: number, kind: Asset['kind'] = 'video'): Asset => ({
  id,
  name: `${id}.mp4`,
  kind,
  duration: rat(seconds),
  sizeBytes: 1,
  video: kind === 'audio' ? null : { width: 1920, height: 1080, frameRate: rat(30), rotation: 0, codec: 'avc' },
  audio: kind === 'image' ? null : { sampleRate: 48000, channels: 2, codec: 'aac' },
});

const clip = (id: string, assetId: string, start: number, duration: number, sourceIn = 0, linkId: string | null = null): Clip =>
  makeMediaClip({ id, assetId, start: rat(start), duration: rat(duration), sourceIn: rat(sourceIn), linkId });

/** V1: a[0..4) b[4..10) c[12..15)   A1: a's audio [0..4) linked */
function fixture(): { p: Project; v: string; a: string } {
  let p = createProject('test');
  const v = p.tracks[0]!.id;
  const a = p.tracks[1]!.id;
  p = applyCommand(p, { type: 'batch', commands: [
    { type: 'addAsset', asset: asset('A', 10) },
    { type: 'addAsset', asset: asset('B', 20) },
    { type: 'addAsset', asset: asset('IMG', 5, 'image') },
    { type: 'insertClips', mode: 'overwrite', items: [
      { trackId: v, clip: clip('a', 'A', 0, 4, 2, 'L1') },
      { trackId: a, clip: clip('aa', 'A', 0, 4, 2, 'L1') },
      { trackId: v, clip: clip('b', 'B', 4, 6, 5) },
      { trackId: v, clip: clip('c', 'B', 12, 3, 0) },
    ] },
  ] });
  return { p, v, a };
}

const layout = (p: Project, trackIndex = 0) => p.tracks[trackIndex]!.clips.map((c) => `${c.id.length > 3 ? '*' : c.id}:${toSeconds(c.start)}-${toSeconds(clipEnd(c))}@${c.kind === 'media' ? toSeconds(c.sourceIn) : 'text'}`).join(' ');
const run = (p: Project, cmd: Command) => applyCommand(p, cmd);
const S = (n: number, d = 1): Rational => rat(n, d);

describe('timeline queries', () => {
  it('finds clips, durations and source times', () => {
    const { p } = fixture();
    expect(toSeconds(projectDuration(p))).toBe(15);
    expect(clipAt(p.tracks[0]!, S(4))?.id).toBe('b');
    expect(clipAt(p.tracks[0]!, S(11))).toBeNull();
    expect(clipAt(p.tracks[0]!, S(15))).toBeNull();
    const b = findClip(p, 'b')!.clip;
    expect(b.kind === 'media' && toSeconds(sourceTime(b, S(6)))).toBe(7);
    expect(withLinked(p, ['a']).sort()).toEqual(['a', 'aa']);
  });

  it('snaps to the nearest edge within the threshold only', () => {
    const { p } = fixture();
    const pts = snapPoints(p, S(7), new Set(['c']));
    expect(snap(S(41, 10), pts, S(1, 5))).toEqual({ time: S(4), snapped: true });
    expect(snap(S(69, 10), pts, S(1, 5))).toEqual({ time: S(7), snapped: true });
    expect(snap(S(12), pts, S(1, 5)).snapped).toBe(false);
  });
});

describe('insert', () => {
  it('overwrite trims, splits and removes what is underneath', () => {
    const { p, v } = fixture();
    const q = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: v, clip: clip('n', 'B', 2, 4) }] });
    expect(layout(q)).toBe('a:0-2@2 n:2-6@0 b:6-10@7 c:12-15@0');
    const r = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: v, clip: clip('n', 'B', 5, 1) }] });
    expect(layout(r)).toBe('a:0-4@2 b:4-5@5 n:5-6@0 *:6-10@7 c:12-15@0');
    const s = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: v, clip: clip('n', 'B', 3, 10) }] });
    expect(layout(s)).toBe('a:0-3@2 n:3-13@0 c:13-15@1');
  });

  it('ripple pushes later clips right and splits a clip under the insert point', () => {
    const { p, v } = fixture();
    const q = run(p, { type: 'insertClips', mode: 'ripple', items: [{ trackId: v, clip: clip('n', 'B', 4, 2) }] });
    expect(layout(q)).toBe('a:0-4@2 n:4-6@0 b:6-12@5 c:14-17@0');
    const r = run(p, { type: 'insertClips', mode: 'ripple', items: [{ trackId: v, clip: clip('n', 'B', 6, 2) }] });
    expect(layout(r)).toBe('a:0-4@2 b:4-6@5 n:6-8@0 *:8-12@7 c:14-17@0');
  });

  it('rejects media on the wrong kind of track and locked tracks', () => {
    const { p, v, a } = fixture();
    expect(() => run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: a, clip: clip('n', 'IMG', 20, 2) }] })).toThrow(EditError);
    const locked = run(p, { type: 'setTrack', trackId: v, locked: true });
    expect(() => run(locked, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: v, clip: clip('n', 'B', 20, 2) }] })).toThrow(/locked/);
  });
});

describe('move', () => {
  it('moves into free space, swaps as a group, and rejects overlap', () => {
    const { p, v } = fixture();
    expect(layout(run(p, { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: 'c', trackId: v, start: S(10) }] }))).toBe('a:0-4@2 b:4-10@5 c:10-13@0');
    expect(() => run(p, { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: 'c', trackId: v, start: S(9) }] })).toThrow(/overlap/);
    expect(layout(run(p, { type: 'moveClips', onOverlap: 'overwrite', moves: [{ clipId: 'c', trackId: v, start: S(9) }] }))).toBe('a:0-4@2 b:4-9@5 c:9-12@0');
    const swapped = run(p, { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: 'a', trackId: v, start: S(6) }, { clipId: 'b', trackId: v, start: S(0) }] });
    expect(layout(swapped)).toBe('b:0-6@5 a:6-10@2 c:12-15@0');
  });

  it('refuses to move video onto an audio track', () => {
    const { p, a } = fixture();
    expect(() => run(p, { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: 'c', trackId: a, start: S(20) }] })).toThrow(/same kind/);
  });
});

describe('trim', () => {
  it('normal trim stops at neighbours, at the source limits and at one frame', () => {
    const { p } = fixture();
    expect(layout(run(p, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(6), mode: 'normal' }))).toBe('a:0-4@2 b:6-10@7 c:12-15@0');
    expect(layout(run(p, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(1), mode: 'normal' }))).toBe('a:0-4@2 b:4-10@5 c:12-15@0');
    expect(layout(run(p, { type: 'trimClip', clipId: 'b', edge: 'end', to: S(20), mode: 'normal' }))).toBe('a:0-4@2 b:4-12@5 c:12-15@0');
    expect(layout(run(p, { type: 'trimClip', clipId: 'c', edge: 'start', to: S(10), mode: 'normal' }))).toBe('a:0-4@2 b:4-10@5 c:12-15@0');
    const tiny = run(p, { type: 'trimClip', clipId: 'c', edge: 'end', to: S(0), mode: 'normal' });
    expect(findClip(tiny, 'c')!.clip.duration).toEqual(S(1, 30));
    // Source of A is 10 s and clip a starts 2 s in: at most 8 s long.
    const { p: p2 } = fixture();
    const alone = run(p2, { type: 'deleteClips', clipIds: ['b', 'c'], ripple: false });
    expect(layout(run(alone, { type: 'trimClip', clipId: 'a', edge: 'end', to: S(99), mode: 'normal' }))).toBe('a:0-8@2');
  });

  it('ripple trim moves everything after the clip', () => {
    const { p } = fixture();
    expect(layout(run(p, { type: 'trimClip', clipId: 'a', edge: 'end', to: S(3), mode: 'ripple' }))).toBe('a:0-3@2 b:3-9@5 c:11-14@0');
    expect(layout(run(p, { type: 'trimClip', clipId: 'a', edge: 'end', to: S(6), mode: 'ripple' }))).toBe('a:0-6@2 b:6-12@5 c:14-17@0');
    expect(layout(run(p, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(5), mode: 'ripple' }))).toBe('a:0-4@2 b:4-9@6 c:11-14@0');
  });

  it('roll moves the cut without changing total length', () => {
    const { p } = fixture();
    const q = run(p, { type: 'trimClip', clipId: 'a', edge: 'end', to: S(5), mode: 'roll' });
    expect(layout(q)).toBe('a:0-5@2 b:5-10@6 c:12-15@0');
    expect(layout(run(p, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(3), mode: 'roll' }))).toBe('a:0-3@2 b:3-10@4 c:12-15@0');
    // b has only 5 s of source before its in-point... and a has 4 s after its out-point.
    expect(layout(run(p, { type: 'trimClip', clipId: 'a', edge: 'end', to: S(9), mode: 'roll' }))).toBe('a:0-8@2 b:8-10@9 c:12-15@0');
    expect(toSeconds(projectDuration(q))).toBe(15);
  });
});

describe('slip and slide', () => {
  it('slip changes only the source in-point, within the source', () => {
    const { p } = fixture();
    expect(layout(run(p, { type: 'slipClip', clipId: 'b', delta: S(3) }))).toBe('a:0-4@2 b:4-10@8 c:12-15@0');
    expect(layout(run(p, { type: 'slipClip', clipId: 'b', delta: S(100) }))).toBe('a:0-4@2 b:4-10@14 c:12-15@0');
    expect(layout(run(p, { type: 'slipClip', clipId: 'b', delta: S(-100) }))).toBe('a:0-4@2 b:4-10@0 c:12-15@0');
  });

  it('slide moves a clip between its neighbours, which give or take the difference', () => {
    let { p, v } = fixture();
    p = run(p, { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: 'c', trackId: v, start: S(10) }] });
    expect(layout(run(p, { type: 'slideClip', clipId: 'b', delta: S(1) }))).toBe('a:0-5@2 b:5-11@5 c:11-13@1');
    // Left is blocked: clip c starts at the very beginning of its source, so it has nothing earlier to reveal.
    expect(run(p, { type: 'slideClip', clipId: 'b', delta: S(-1) })).toBe(p);
    // Give c one second of earlier source and the slide goes through.
    const roomy = run(p, { type: 'slipClip', clipId: 'c', delta: S(2) });
    expect(layout(run(roomy, { type: 'slideClip', clipId: 'b', delta: S(-1) }))).toBe('a:0-3@2 b:3-9@5 c:9-13@1');
    // Right is limited by clip a's remaining source (4 s) and by c keeping one frame.
    const far = run(p, { type: 'slideClip', clipId: 'b', delta: S(50) });
    expect(toSeconds(findClip(far, 'b')!.clip.start)).toBeCloseTo(4 + 3 - 1 / 30, 6);
  });
});

describe('split and delete', () => {
  it('splits linked picture and sound together and keeps the halves linked separately', () => {
    const { p } = fixture();
    const q = run(p, { type: 'splitClips', clipIds: withLinked(p, ['a']), at: S(1) });
    expect(layout(q)).toBe('a:0-1@2 *:1-4@3 b:4-10@5 c:12-15@0');
    expect(layout(q, 1)).toBe('aa:0-1@2 *:1-4@3');
    const rightV = q.tracks[0]!.clips[1]!;
    const rightA = q.tracks[1]!.clips[1]!;
    expect(rightV.linkId).toBe(rightA.linkId);
    expect(rightV.linkId).not.toBe('L1');
    // Splitting at an edge or outside does nothing.
    expect(run(p, { type: 'splitClips', clipIds: ['a'], at: S(4) })).toEqual(p);
  });

  it('delete leaves a gap; ripple delete closes it', () => {
    const { p } = fixture();
    expect(layout(run(p, { type: 'deleteClips', clipIds: ['b'], ripple: false }))).toBe('a:0-4@2 c:12-15@0');
    expect(layout(run(p, { type: 'deleteClips', clipIds: ['b'], ripple: true }))).toBe('a:0-4@2 c:6-9@0');
    expect(layout(run(p, { type: 'deleteClips', clipIds: ['a', 'b'], ripple: true }))).toBe('c:2-5@0');
  });

  it('removing an asset removes its clips', () => {
    const { p } = fixture();
    const q = run(p, { type: 'removeAsset', assetId: 'B' });
    expect(layout(q)).toBe('a:0-4@2');
    expect(q.assets['B']).toBeUndefined();
  });
});

describe('keyframes and text', () => {
  const opacityAt = (p: Project, id: string, n: number, d = 1) => {
    const c = findClip(p, id)!.clip;
    return evalAnim(c.transform.opacity, sub(S(n, d), c.start));
  };

  it('a property without keys is a constant; keys animate it with easing', () => {
    let { p } = fixture();
    p = run(p, { type: 'setProp', clipId: 'b', prop: 'opacity', value: 0.5, at: S(4) });
    expect(opacityAt(p, 'b', 4)).toBe(0.5);
    expect(opacityAt(p, 'b', 9)).toBe(0.5);
    // Key at 4 s (value 0.5), then a second key at 6 s set to 1: a two-second fade.
    p = run(p, { type: 'toggleKey', clipId: 'b', prop: 'opacity', at: S(4) });
    p = run(p, { type: 'setProp', clipId: 'b', prop: 'opacity', value: 1, at: S(6) });
    expect(findClip(p, 'b')!.clip.transform.opacity.keys).toHaveLength(2);
    expect(opacityAt(p, 'b', 4)).toBe(0.5);
    expect(opacityAt(p, 'b', 5)).toBeCloseTo(0.75, 10);
    expect(opacityAt(p, 'b', 6)).toBe(1);
    expect(opacityAt(p, 'b', 9)).toBe(1);
    // Ease-in: slower at first, so below the straight line at the midpoint.
    const eased = run(p, { type: 'setEase', clipId: 'b', prop: 'opacity', at: S(4), ease: [0.42, 0, 1, 1] });
    expect(opacityAt(eased, 'b', 5)).toBeLessThan(0.7);
    const held = run(p, { type: 'setEase', clipId: 'b', prop: 'opacity', at: S(4), ease: 'hold' });
    expect(opacityAt(held, 'b', 59, 10)).toBe(0.5);
    // Removing both keys returns a constant.
    let q = run(p, { type: 'toggleKey', clipId: 'b', prop: 'opacity', at: S(4) });
    q = run(q, { type: 'toggleKey', clipId: 'b', prop: 'opacity', at: S(6) });
    expect(findClip(q, 'b')!.clip.transform.opacity).toEqual({ v: 1 });
  });

  it('splitting and trimming keep the animation on the same pictures', () => {
    let { p } = fixture();
    p = run(p, { type: 'setProp', clipId: 'b', prop: 'opacity', value: 0, at: S(4), key: true });
    p = run(p, { type: 'setProp', clipId: 'b', prop: 'opacity', value: 1, at: S(8), key: true });
    p = run(p, { type: 'setEase', clipId: 'b', prop: 'opacity', at: S(4), ease: [0.42, 0, 0.58, 1] });
    const whole = [opacityAt(p, 'b', 5), opacityAt(p, 'b', 6), opacityAt(p, 'b', 7), opacityAt(p, 'b', 15, 2)];
    const split = run(p, { type: 'splitClips', clipIds: ['b'], at: S(6) });
    const right = split.tracks[0]!.clips[2]!.id;
    expect(opacityAt(split, 'b', 5)).toBeCloseTo(whole[0]!, 12);
    expect([opacityAt(split, right, 6), opacityAt(split, right, 7), opacityAt(split, right, 15, 2)]).toEqual([whole[1], whole[2], whole[3]]);
    const trimmed = run(p, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(5), mode: 'normal' });
    expect(opacityAt(trimmed, 'b', 6)).toBeCloseTo(whole[1]!, 12);
    // Ripple trim moves the clip's content earlier on the timeline by one second.
    const rippled = run(p, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(5), mode: 'ripple' });
    expect(opacityAt(rippled, 'b', 5)).toBeCloseTo(whole[1]!, 12);
  });

  it('text clips live on text tracks, trim freely and take style changes', () => {
    let { p } = fixture();
    const track = createTrack('text', 'T1');
    p = run(p, { type: 'addTrack', track });
    const title = makeTextClip({ id: 't', start: S(2), duration: S(3), content: 'नमस्ते दुनिया' });
    p = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: track.id, clip: title }] });
    expect(() => run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: p.tracks[0]!.id, clip: { ...title, id: 't2' } }] })).toThrow(/does not fit/);
    expect(() => run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: track.id, clip: clip('m', 'A', 9, 1) }] })).toThrow(/does not fit/);
    p = run(p, { type: 'trimClip', clipId: 't', edge: 'end', to: S(60), mode: 'normal' });
    p = run(p, { type: 'trimClip', clipId: 't', edge: 'start', to: S(0), mode: 'normal' });
    expect(layout(p, 2)).toBe('t:0-60@text');
    p = run(p, { type: 'setText', clipId: 't', text: { color: '#ffcc00', size: 0.1 } });
    p = run(p, { type: 'splitClips', clipIds: ['t'], at: S(30) });
    const pieces = p.tracks[2]!.clips;
    expect(pieces).toHaveLength(2);
    expect(pieces.every((c) => c.kind === 'text' && c.text.content === 'नमस्ते दुनिया' && c.text.color === '#ffcc00')).toBe(true);
    // Word timing of a caption follows the words through a split.
    const cap: Clip = { ...makeTextClip({ id: 'cap', start: S(70), duration: S(4), content: 'एक दो' }), caption: true, words: [{ text: 'एक', t0: S(0), t1: S(1) }, { text: 'दो', t0: S(3), t1: S(4) }] };
    p = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: track.id, clip: cap }] });
    p = run(p, { type: 'splitClips', clipIds: ['cap'], at: S(72) });
    const right = p.tracks[2]!.clips[p.tracks[2]!.clips.length - 1]!;
    expect(right.kind === 'text' && right.words!.map((w) => [toSeconds(w.t0), toSeconds(w.t1)])).toEqual([[-2, -1], [1, 2]]);
  });

  it('keyframes at one time move, change easing and are removed together', () => {
    let { p } = fixture();
    for (const prop of ['opacity', 'scale'] as const) {
      p = run(p, { type: 'setProp', clipId: 'b', prop, value: 0.2, at: S(5), key: true });
      p = run(p, { type: 'setProp', clipId: 'b', prop, value: 1, at: S(8), key: true });
    }
    p = run(p, { type: 'addEffect', clipId: 'b', effect: { id: 'e1', type: 'blur', enabled: true, values: {}, colors: {} } });
    p = run(p, { type: 'setEffectValue', clipId: 'b', effectId: 'e1', param: 'amount', value: 0.5, at: S(5), key: true });
    const times = (q: Project) => clipKeyTimes(findClip(q, 'b')!.clip).map(toSeconds);
    expect(times(p)).toEqual([5, 8]);
    // Drag the first keyframe one second later: all three properties follow.
    p = run(p, { type: 'moveKeys', clipId: 'b', from: S(5), to: S(6) });
    expect(times(p)).toEqual([6, 8]);
    const c = findClip(p, 'b')!.clip;
    expect([c.transform.opacity.keys![0]!.v, c.transform.scale.keys![0]!.v, c.effects[0]!.values['amount']!.keys![0]!.v]).toEqual([0.2, 0.2, 0.5]);
    // One easing for the whole keyframe, read back as a single value.
    p = run(p, { type: 'setKeysEase', clipId: 'b', at: S(6), ease: EASES.overshoot });
    expect(easeAt(findClip(p, 'b')!.clip, S(2))).toEqual(EASES.overshoot);
    // Overshoot goes past the target before settling.
    const scaleAt = (n: number, d = 1) => evalAnim(findClip(p, 'b')!.clip.transform.scale, sub(S(n, d), S(4)));
    expect(Math.max(scaleAt(15, 2), scaleAt(31, 4))).toBeGreaterThan(1);
    expect(scaleAt(8)).toBe(1);
    // Moving onto another keyframe replaces it; removing clears every property at that time.
    const merged = run(p, { type: 'moveKeys', clipId: 'b', from: S(6), to: S(8) });
    expect(times(merged)).toEqual([8]);
    p = run(p, { type: 'removeKeysAt', clipId: 'b', at: S(6) });
    expect(times(p)).toEqual([8]);
    expect(easeAt(findClip(p, 'b')!.clip, S(2))).toBeNull();
  });

  it('volume belongs to media clips only', () => {
    const { p } = fixture();
    const q = run(p, { type: 'setProp', clipId: 'aa', prop: 'volume', value: 0.25, at: S(0) });
    const c = findClip(q, 'aa')!.clip;
    expect(c.kind === 'media' && c.volume.v).toBe(0.25);
  });
});

describe('effects and transitions', () => {
  const fx = (id: string, type = 'blur') => ({ id, type, enabled: true, values: {}, colors: {} });

  it('stacks, reorders, switches and removes effects', () => {
    let { p } = fixture();
    p = run(p, { type: 'addEffect', clipId: 'b', effect: fx('e1') });
    p = run(p, { type: 'addEffect', clipId: 'b', effect: fx('e2', 'glow') });
    p = run(p, { type: 'addEffect', clipId: 'b', effect: fx('e3', 'grain'), index: 0 });
    const order = (q: Project) => findClip(q, 'b')!.clip.effects.map((e) => e.id).join(',');
    expect(order(p)).toBe('e3,e1,e2');
    p = run(p, { type: 'moveEffect', clipId: 'b', effectId: 'e3', toIndex: 2 });
    expect(order(p)).toBe('e1,e2,e3');
    p = run(p, { type: 'setEffect', clipId: 'b', effectId: 'e2', enabled: false, colors: { tint: '#ff0000' } });
    expect(findClip(p, 'b')!.clip.effects[1]).toMatchObject({ enabled: false, colors: { tint: '#ff0000' } });
    p = run(p, { type: 'removeEffect', clipId: 'b', effectId: 'e1' });
    expect(order(p)).toBe('e2,e3');
  });

  it('effect settings animate and follow the clip through split and trim', () => {
    let { p } = fixture();
    p = run(p, { type: 'addEffect', clipId: 'b', effect: fx('e1') });
    const amount = (q: Project, clipId: string, t: number) => {
      const c = findClip(q, clipId)!.clip;
      return evalAnim(c.effects[0]!.values['amount'] ?? { v: -1 }, sub(S(t), c.start));
    };
    p = run(p, { type: 'setEffectValue', clipId: 'b', effectId: 'e1', param: 'amount', value: 0.3, at: S(4) });
    expect(amount(p, 'b', 7)).toBe(0.3);
    p = run(p, { type: 'toggleEffectKey', clipId: 'b', effectId: 'e1', param: 'amount', at: S(4), fallback: 0.5 });
    p = run(p, { type: 'setEffectValue', clipId: 'b', effectId: 'e1', param: 'amount', value: 0.9, at: S(8) });
    expect(amount(p, 'b', 6)).toBeCloseTo(0.6, 10);
    const split = run(p, { type: 'splitClips', clipIds: ['b'], at: S(6) });
    const right = split.tracks[0]!.clips[2]!;
    expect(amount(split, right.id, 7)).toBeCloseTo(0.75, 10);
    expect(right.effects[0]!.id).not.toBe('e1');
    // A setting never touched is keyed at the plug-in default handed in by the caller.
    const q = run(p, { type: 'toggleEffectKey', clipId: 'b', effectId: 'e1', param: 'radius', at: S(5), fallback: 12 });
    expect(findClip(q, 'b')!.clip.effects[0]!.values['radius']!.keys![0]!.v).toBe(12);
  });

  it('a transition belongs to the incoming clip and is not copied to the right half of a split', () => {
    let { p } = fixture();
    p = run(p, { type: 'setTransition', clipId: 'b', transition: { type: 'dissolve', duration: S(1) } });
    expect(findClip(p, 'b')!.clip.transitionIn).toEqual({ type: 'dissolve', duration: S(1) });
    const split = run(p, { type: 'splitClips', clipIds: ['b'], at: S(6) });
    expect(split.tracks[0]!.clips.map((c) => c.transitionIn?.type ?? '-')).toEqual(['-', 'dissolve', '-', '-']);
    expect(() => run(p, { type: 'setTransition', clipId: 'b', transition: { type: 'dissolve', duration: S(0) } })).toThrow(/length/);
    expect(findClip(run(p, { type: 'setTransition', clipId: 'b', transition: null }), 'b')!.clip.transitionIn).toBeNull();
  });
});

describe('speed, reverse and freeze', () => {
  const src = (p: Project, id: string, n: number, d = 1) => {
    const c = findClip(p, id)!.clip;
    return c.kind === 'media' ? toSeconds(sourceTime(c, S(n, d))) : NaN;
  };

  it('twice the speed halves the clip, keeps its source, and pulls later clips along', () => {
    const { p } = fixture(); // b: 4..10 from source 5; c starts at 12
    const q = run(p, { type: 'setSpeed', clipId: 'b', speed: S(2) });
    expect(layout(q)).toBe('a:0-4@2 b:4-7@5 c:9-12@0');
    expect([src(q, 'b', 4), src(q, 'b', 5), src(q, 'b', 13, 2)]).toEqual([5, 7, 10]);
    // Half speed doubles it; the source (20 s long) has room.
    const slow = run(p, { type: 'setSpeed', clipId: 'b', speed: S(1, 2) });
    expect(layout(slow)).toBe('a:0-4@2 b:4-16@5 c:18-21@0');
    expect(src(slow, 'b', 6)).toBe(6);
    expect(() => run(p, { type: 'setSpeed', clipId: 'b', speed: S(1, 20) })).toThrow(/between/);
    expect(() => run(p, { type: 'setSpeed', clipId: 'b', speed: S(101) })).toThrow(/between/);
  });

  it('keyframes stay on the same pictures when the speed changes', () => {
    let { p } = fixture();
    p = run(p, { type: 'setProp', clipId: 'b', prop: 'opacity', value: 0, at: S(4), key: true });
    p = run(p, { type: 'setProp', clipId: 'b', prop: 'opacity', value: 1, at: S(10), key: true });
    const q = run(p, { type: 'setSpeed', clipId: 'b', speed: S(2) });
    const c = findClip(q, 'b')!.clip;
    expect(c.transform.opacity.keys!.map((k) => toSeconds(k.t))).toEqual([0, 3]);
  });

  it('a reversed clip plays its source backwards and trims from the correct end', () => {
    const { p } = fixture();
    const r = run(p, { type: 'setSpeed', clipId: 'b', speed: S(1), reverse: true });
    expect([src(r, 'b', 4), src(r, 'b', 5), src(r, 'b', 10)]).toEqual([11, 10, 5]);
    // Trimming one second off the start drops the last second of source: 5..10 remains.
    const head = run(r, { type: 'trimClip', clipId: 'b', edge: 'start', to: S(5), mode: 'normal' });
    expect([src(head, 'b', 5), src(head, 'b', 10)]).toEqual([10, 5]);
    // Trimming one second off the end drops the first second of source: 6..11 remains.
    const tail = run(r, { type: 'trimClip', clipId: 'b', edge: 'end', to: S(9), mode: 'normal' });
    expect([src(tail, 'b', 4), src(tail, 'b', 9)]).toEqual([11, 6]);
    // Splitting gives two pieces that together play exactly what the whole did.
    const sp = run(r, { type: 'splitClips', clipIds: ['b'], at: S(7) });
    const right = sp.tracks[0]!.clips[2]!.id;
    expect([src(sp, 'b', 4), src(sp, 'b', 6), src(sp, right, 7), src(sp, right, 10)]).toEqual([11, 9, 8, 5]);
    // The end can be extended only while earlier source exists: 5 s of it, so to 15 at most (c is moved away first).
    const free = run(r, { type: 'deleteClips', clipIds: ['c'], ripple: false });
    expect(layout(run(free, { type: 'trimClip', clipId: 'b', edge: 'end', to: S(99), mode: 'normal' }))).toBe('a:0-4@2 b:4-15@0');
  });

  it('a fast clip can be extended only as far as its source lasts', () => {
    let { p } = fixture();
    p = run(p, { type: 'deleteClips', clipIds: ['c'], ripple: false });
    p = run(p, { type: 'setSpeed', clipId: 'b', speed: S(4) }); // covers source 5..11 in 1.5 s
    const longer = run(p, { type: 'trimClip', clipId: 'b', edge: 'end', to: S(99), mode: 'normal' });
    // 9 more seconds of source at 4x is 2.25 more seconds of timeline.
    expect(layout(longer)).toBe('a:0-4@2 b:4-7.75@5');
  });

  it('a freeze holds one frame, has no length limit, and adjustment clips live on fx tracks', () => {
    let { p } = fixture();
    const v = p.tracks[0]!.id;
    const still: Clip = { ...makeMediaClip({ id: 'f', assetId: 'B', start: S(20), duration: S(2), sourceIn: S(7) }), freeze: true };
    p = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: v, clip: still }] });
    expect([src(p, 'f', 20), src(p, 'f', 21)]).toEqual([7, 7]);
    p = run(p, { type: 'trimClip', clipId: 'f', edge: 'end', to: S(500), mode: 'normal' });
    expect(toSeconds(findClip(p, 'f')!.clip.duration)).toBe(480);
    const fxTrack = createTrack('fx', 'FX1');
    p = run(p, { type: 'addTrack', track: fxTrack });
    const adj = makeAdjustClip({ id: 'adj', start: S(0), duration: S(5) });
    p = run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: fxTrack.id, clip: adj }] });
    expect(() => run(p, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: v, clip: { ...adj, id: 'x' } }] })).toThrow(/does not fit/);
    p = run(p, { type: 'setBlend', clipId: 'b', blend: 'screen' });
    expect(findClip(p, 'b')!.clip.blend).toBe('screen');
  });
});

describe('sound settings', () => {
  it('sets fades, equaliser and dynamics; fades never overlap or exceed the clip', () => {
    let { p } = fixture(); // aa is 4 s long
    p = run(p, { type: 'setAudio', clipId: 'aa', audio: { fadeIn: S(1), eqLow: 4, compressor: true } });
    let c = findClip(p, 'aa')!.clip;
    expect(c.kind === 'media' && [toSeconds(c.audio.fadeIn), c.audio.eqLow, c.audio.compressor, c.audio.gate]).toEqual([1, 4, true, false]);
    p = run(p, { type: 'setAudio', clipId: 'aa', audio: { fadeOut: S(99) } });
    c = findClip(p, 'aa')!.clip;
    expect(c.kind === 'media' && toSeconds(c.audio.fadeIn) + toSeconds(c.audio.fadeOut)).toBeLessThanOrEqual(4);
    expect(() => run(p, { type: 'setAudio', clipId: 'aa', audio: { fadeIn: S(-1) } })).toThrow(/negative/);
  });
});

describe('history', () => {
  it('undoes and redoes, and a batch is one step', () => {
    const { p } = fixture();
    let h = createHistory(p);
    expect(canUndo(h)).toBe(false);
    h = execute(h, { type: 'batch', commands: [
      { type: 'splitClips', clipIds: ['b'], at: S(6) },
      { type: 'deleteClips', clipIds: ['a'], ripple: true },
      { type: 'addMarker', marker: { id: 'm', time: S(1), label: 'x', color: '#fff' } },
    ] }, 'Chat edit');
    expect(h.present.tracks[0]!.clips.length).toBe(3);
    h = execute(h, { type: 'deleteClips', clipIds: ['c'], ripple: false }, 'Delete');
    h = undo(h);
    expect(h.label).toBe('Chat edit');
    h = undo(h);
    expect(h.present).toBe(p);
    expect(canRedo(h)).toBe(true);
    h = redo(redo(h));
    expect(h.present.tracks[0]!.clips.length).toBe(2);
    expect(h.label).toBe('Delete');
    // A new edit clears redo.
    h = execute(undo(h), { type: 'setProject', name: 'renamed' }, 'Rename');
    expect(canRedo(h)).toBe(false);
  });

  it('a failed command leaves history untouched', () => {
    const { p, v } = fixture();
    const h = createHistory(p);
    expect(() => execute(h, { type: 'batch', commands: [
      { type: 'deleteClips', clipIds: ['a'], ripple: false },
      { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: 'c', trackId: v, start: S(5) }] },
    ] }, 'bad')).toThrow(EditError);
    expect(h.present).toBe(p);
  });
});

describe('project file', () => {
  it('upgrades a version 1 project: level becomes opacity on video and volume on audio', () => {
    const v1 = {
      formatVersion: 1, id: 'p', name: 'old', canvas: { width: 1920, height: 1080 }, frameRate: { n: 30, d: 1 }, assets: {}, markers: [],
      tracks: [
        { id: 'v', kind: 'video', name: 'V1', muted: false, locked: false, hidden: false, clips: [{ id: 'c1', assetId: 'A', start: { n: 0, d: 1 }, duration: { n: 2, d: 1 }, sourceIn: { n: 0, d: 1 }, linkId: null, level: 0.5 }] },
        { id: 'a', kind: 'audio', name: 'A1', muted: false, locked: false, hidden: false, clips: [{ id: 'c2', assetId: 'A', start: { n: 0, d: 1 }, duration: { n: 2, d: 1 }, sourceIn: { n: 0, d: 1 }, linkId: null, level: 1.5 }] },
      ],
    };
    const p = parseProject(JSON.stringify(v1));
    expect(p.formatVersion).toBe(6);
    expect(p.tracks[0]!.clips[0]!.kind === 'media' && p.tracks[0]!.clips[0]!.audio.eqMid).toBe(0);
    expect(p.tracks[0]!.clips[0]).toMatchObject({ blend: 'normal', speed: { n: 1, d: 1 }, reverse: false, freeze: false });
    expect(p.tracks[0]!.clips[0]!.effects).toEqual([]);
    expect(p.tracks[0]!.clips[0]!.transitionIn).toBeNull();
    const [c1, c2] = [p.tracks[0]!.clips[0]!, p.tracks[1]!.clips[0]!];
    expect(c1.kind === 'media' && [c1.transform.opacity.v, c1.volume.v]).toEqual([0.5, 1]);
    expect(c2.kind === 'media' && [c2.transform.opacity.v, c2.volume.v]).toEqual([1, 1.5]);
    expect('level' in c1).toBe(false);
  });

  it('round-trips exactly and rejects foreign or newer files', () => {
    const { p } = fixture();
    expect(parseProject(serializeProject(p))).toEqual(p);
    expect(() => parseProject('{"hello":1}')).toThrow(/not a Cinevyx project/);
    expect(() => parseProject('nope')).toThrow(/not a Cinevyx project/);
    expect(() => parseProject(JSON.stringify({ ...p, formatVersion: 999 }))).toThrow(/newer version/);
  });

  it('stays fast with 500 clips', () => {
    let p = createProject('big');
    const v = p.tracks[0]!.id;
    p = run(p, { type: 'addAsset', asset: asset('A', 5000) });
    p = run(p, { type: 'insertClips', mode: 'overwrite', items: Array.from({ length: 500 }, (_, i) => ({ trackId: v, clip: clip(`k${i}`, 'A', i * 2, 2, i) })) });
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) {
      p = run(p, { type: 'trimClip', clipId: 'k0', edge: 'end', to: S(1 + (i % 2)), mode: 'ripple' });
      clipAt(p.tracks[0]!, S(700));
    }
    expect(performance.now() - t0).toBeLessThan(500);
    expect(p.tracks[0]!.clips.length).toBe(500);
  });
});
