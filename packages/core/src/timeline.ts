import type { Clip, Id, MediaClip, Project, Track } from './model';
import { type Rational, ZERO, add, gt, gte, lt, lte, max, min, sub } from './time';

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

/** Source time shown by `clip` at timeline time `t`. */
export function sourceTime(clip: MediaClip, t: Rational): Rational {
  return add(clip.sourceIn, sub(t, clip.start));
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
  const asset = clip.kind === 'media' ? p.assets[clip.assetId] : undefined;
  const prev = track.clips[clipIndex - 1];
  const next = track.clips[clipIndex + 1];
  // Start can move left until the source runs out or the previous clip is reached.
  let minStart = clip.kind === 'media' ? max(ZERO, sub(clip.start, clip.sourceIn)) : ZERO;
  if (prev) minStart = max(minStart, clipEnd(prev));
  // End can move right until the source ends (images have no limit) or the next clip begins.
  let maxEnd: Rational | null = clip.kind === 'media' && asset && asset.kind !== 'image' ? add(clip.start, sub(asset.duration, clip.sourceIn)) : null;
  if (next) maxEnd = maxEnd ? min(maxEnd, next.start) : next.start;
  return { minStart, maxEnd: maxEnd ?? add(clipEnd(clip), { n: 86400, d: 1 }) };
}
