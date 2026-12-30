import { describe, expect, it } from 'vitest';
import { type Command, EditError, applyCommand } from './commands';
import { canRedo, canUndo, createHistory, execute, redo, undo } from './history';
import type { Asset, Clip, Project } from './model';
import { createProject, parseProject, serializeProject } from './project-io';
import { clipAt, clipEnd, findClip, projectDuration, snap, snapPoints, sourceTime, withLinked } from './timeline';
import { type Rational, rat, toSeconds } from './time';

const asset = (id: string, seconds: number, kind: Asset['kind'] = 'video'): Asset => ({
  id,
  name: `${id}.mp4`,
  kind,
  duration: rat(seconds),
  sizeBytes: 1,
  video: kind === 'audio' ? null : { width: 1920, height: 1080, frameRate: rat(30), rotation: 0, codec: 'avc' },
  audio: kind === 'image' ? null : { sampleRate: 48000, channels: 2, codec: 'aac' },
});

const clip = (id: string, assetId: string, start: number, duration: number, sourceIn = 0, linkId: string | null = null): Clip => ({
  id, assetId, start: rat(start), duration: rat(duration), sourceIn: rat(sourceIn), linkId, level: 1,
});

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

const layout = (p: Project, trackIndex = 0) => p.tracks[trackIndex]!.clips.map((c) => `${c.id.length > 3 ? '*' : c.id}:${toSeconds(c.start)}-${toSeconds(clipEnd(c))}@${toSeconds(c.sourceIn)}`).join(' ');
const run = (p: Project, cmd: Command) => applyCommand(p, cmd);
const S = (n: number, d = 1): Rational => rat(n, d);

describe('timeline queries', () => {
  it('finds clips, durations and source times', () => {
    const { p } = fixture();
    expect(toSeconds(projectDuration(p))).toBe(15);
    expect(clipAt(p.tracks[0]!, S(4))?.id).toBe('b');
    expect(clipAt(p.tracks[0]!, S(11))).toBeNull();
    expect(clipAt(p.tracks[0]!, S(15))).toBeNull();
    expect(toSeconds(sourceTime(findClip(p, 'b')!.clip, S(6)))).toBe(7);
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
