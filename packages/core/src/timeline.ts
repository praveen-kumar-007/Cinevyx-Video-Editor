import type { Clip, Id, MediaClip, Project, Track } from './model';
import { type Rational, ZERO, add, div, gt, gte, lt, lte, max, min, mul, sub } from './time';

/** Read-only helpers over a project. None of these change anything. */

export const clipEnd = (c: Clip): Rational => add(c.start, c.duration);

export function findClip(p: Project, clipId: Id): { track: Track; trackIndex: number; clip: Clip; clipIndex: number } | null {
  for (let t = 0; t < p.tracks.length; t++) {
    const track = p.tracks[t]!;
    const i = track.clips.findIndex((c) => c.id === clipId);
    if (i >= 0) return { track, trackIndex: t, clip: track.clips[i]!, clipIndex: i };
  }
  return null;
}

export function projectDuration(p: Project): Rational {
  let end = ZERO;
  for (const t of p.tracks) {
    const last = t.clips[t.clips.length - 1];
    if (last) end = max(end, clipEnd(last));
  }
  return end;
}

/** The clip on a track that covers time `t` (start inclusive, end exclusive). Binary search. */
export function clipAt(track: Track, t: Rational): Clip | null {
  let lo = 0;
  let hi = track.clips.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = track.clips[mid]!;
    if (lt(t, c.start)) hi = mid - 1;
    else if (gte(t, clipEnd(c))) lo = mid + 1;
    else return c;
  }
  return null;
}

/** Length of source a clip covers: its timeline length times its speed. A freeze covers nothing. */
export function sourceSpan(clip: MediaClip): Rational {
  return clip.freeze ? ZERO : mul(clip.duration, clip.speed);
}

/**
 * Source time shown by `clip` at timeline time `t`, allowing for speed, reverse and freeze.
 * For a reversed clip the value at its very start is the end of its source range (exclusive);
 * the engine holds on the last frame there.
 */
export function sourceTime(clip: MediaClip, t: Rational): Rational {
  if (clip.freeze) return clip.sourceIn;
  const run = mul(sub(t, clip.start), clip.speed);
  return clip.reverse ? sub(add(clip.sourceIn, sourceSpan(clip)), run) : add(clip.sourceIn, run);
}

/** The source file that limits a clip's length, or null for text, images, freezes and adjustment clips. */
function limitingDuration(p: Project, clip: Clip): Rational | null {
  if (clip.kind !== 'media' || clip.freeze) return null;
  const asset = p.assets[clip.assetId];
  return asset && asset.kind !== 'image' ? asset.duration : null;
}

/** Timeline time by which a clip's start could still be pulled earlier before its source runs out. Null: no limit. */
export function headRoom(p: Project, clip: Clip): Rational | null {
  const total = limitingDuration(p, clip);
  if (!total || clip.kind !== 'media') return null;
  const unused = clip.reverse ? sub(total, add(clip.sourceIn, sourceSpan(clip))) : clip.sourceIn;
  return max(ZERO, div(unused, clip.speed));
}

/** Timeline time by which a clip's end could still be pushed later before its source runs out. Null: no limit. */
export function tailRoom(p: Project, clip: Clip): Rational | null {
  const total = limitingDuration(p, clip);
  if (!total || clip.kind !== 'media') return null;
  const unused = clip.reverse ? clip.sourceIn : sub(total, add(clip.sourceIn, sourceSpan(clip)));
  return max(ZERO, div(unused, clip.speed));
}

/** True if [start, start+duration) is free on the track, ignoring the given clips. */
export function isFree(track: Track, start: Rational, duration: Rational, ignore: ReadonlySet<Id> = new Set()): boolean {
  const end = add(start, duration);
  return !track.clips.some((c) => !ignore.has(c.id) && lt(c.start, end) && gt(clipEnd(c), start));
}

/** Every clip that shares a link with any of the given clips (including themselves). */
export function withLinked(p: Project, clipIds: readonly Id[]): Id[] {
  const ids = new Set(clipIds);
  const links = new Set<Id>();
  for (const id of clipIds) {
    const link = findClip(p, id)?.clip.linkId;
    if (link) links.add(link);
  }
  if (links.size) for (const t of p.tracks) for (const c of t.clips) if (c.linkId && links.has(c.linkId)) ids.add(c.id);
  return [...ids];
}

/**
 * Magnetic snapping. Returns the candidate time moved onto the nearest snap point when one lies
 * within `threshold`, otherwise the candidate unchanged.
 */
export function snap(candidate: Rational, points: readonly Rational[], threshold: Rational): { time: Rational; snapped: boolean } {
  let best: Rational | null = null;
  let bestDist: Rational | null = null;
  for (const pt of points) {
    const d = gte(pt, candidate) ? sub(pt, candidate) : sub(candidate, pt);
    if (lte(d, threshold) && (bestDist === null || lt(d, bestDist))) {
      best = pt;
      bestDist = d;
    }
  }
  return best ? { time: best, snapped: true } : { time: candidate, snapped: false };
}

/** Clip edges, markers, the playhead and time zero: everything an edit can snap to. */
export function snapPoints(p: Project, playhead: Rational | null, ignore: ReadonlySet<Id> = new Set()): Rational[] {
  const pts: Rational[] = [ZERO];
  if (playhead) pts.push(playhead);
  for (const m of p.markers) pts.push(m.time);
  for (const t of p.tracks) for (const c of t.clips) if (!ignore.has(c.id)) pts.push(c.start, clipEnd(c));
  return pts;
}

/** How far a clip's edges can move, given its source media and its neighbours. */
export function trimLimits(p: Project, clipId: Id): { minStart: Rational; maxEnd: Rational } | null {
  const hit = findClip(p, clipId);
  if (!hit) return null;
  const { track, clip, clipIndex } = hit;
  const prev = track.clips[clipIndex - 1];
  const next = track.clips[clipIndex + 1];
  const head = headRoom(p, clip);
  const tail = tailRoom(p, clip);
  let minStart = head ? max(ZERO, sub(clip.start, head)) : ZERO;
  if (prev) minStart = max(minStart, clipEnd(prev));
  let maxEnd: Rational | null = tail ? add(clipEnd(clip), tail) : null;
  if (next) maxEnd = maxEnd ? min(maxEnd, next.start) : next.start;
  return { minStart, maxEnd: maxEnd ?? add(clipEnd(clip), { n: 86400, d: 1 }) };
}
