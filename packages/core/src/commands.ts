import { removeKey, setEase, setValue, shiftKeys, evalAnim, keyAt } from './anim';
import { type Anim, type AnimProp, type Asset, type Clip, type Ease, type EffectInstance, type Id, type Marker, type Project, type TextProps, type Track, newId } from './model';
import { clipEnd, findClip } from './timeline';
import { type Rational, ZERO, add, clamp, cmp, div, eq, gt, gte, lt, lte, max, min, rat, sub } from './time';

/**
 * Every edit to a project is one of these plain-data commands. `applyCommand` is pure: it
 * returns a new project and never changes its input, so undo is simply "go back to the
 * previous project" (see history.ts), and a batch is undone in one step.
 */
export type Command =
  | { type: 'setProject'; name?: string; canvas?: { width: number; height: number }; frameRate?: Rational }
  | { type: 'addAsset'; asset: Asset }
  | { type: 'removeAsset'; assetId: Id }
  | { type: 'addTrack'; track: Track; index?: number }
  | { type: 'removeTrack'; trackId: Id }
  | { type: 'setTrack'; trackId: Id; name?: string; muted?: boolean; locked?: boolean; hidden?: boolean }
  | { type: 'moveTrack'; trackId: Id; toIndex: number }
  | { type: 'insertClips'; items: { trackId: Id; clip: Clip }[]; mode: 'overwrite' | 'ripple' }
  | { type: 'moveClips'; moves: { clipId: Id; trackId: Id; start: Rational }[]; onOverlap: 'reject' | 'overwrite' }
  | { type: 'trimClip'; clipId: Id; edge: 'start' | 'end'; to: Rational; mode: 'normal' | 'ripple' | 'roll' }
  | { type: 'slipClip'; clipId: Id; delta: Rational }
  | { type: 'slideClip'; clipId: Id; delta: Rational }
  | { type: 'splitClips'; clipIds: Id[]; at: Rational }
  | { type: 'deleteClips'; clipIds: Id[]; ripple: boolean }
  | { type: 'setLink'; clipId: Id; linkId: Id | null }
  /** Sets an animatable property. If it has keyframes (or `key` is true) the value is written as a key at `at`. */
  | { type: 'setProp'; clipId: Id; prop: AnimProp; value: number; at: Rational; key?: boolean }
  /** Adds a keyframe at `at` holding the current value, or removes the one that is there. */
  | { type: 'toggleKey'; clipId: Id; prop: AnimProp; at: Rational }
  | { type: 'setEase'; clipId: Id; prop: AnimProp; at: Rational; ease: Ease }
  | { type: 'setText'; clipId: Id; text: Partial<TextProps> }
  | { type: 'addEffect'; clipId: Id; effect: EffectInstance; index?: number }
  | { type: 'removeEffect'; clipId: Id; effectId: Id }
  | { type: 'moveEffect'; clipId: Id; effectId: Id; toIndex: number }
  | { type: 'setEffect'; clipId: Id; effectId: Id; enabled?: boolean; colors?: Record<string, string> }
  /** Sets a number setting of an effect; written as a keyframe at `at` when it has keys or `key` is true. */
  | { type: 'setEffectValue'; clipId: Id; effectId: Id; param: string; value: number; at: Rational; key?: boolean }
  /** `fallback` is the value to key when the setting has never been changed (the plug-in default). */
  | { type: 'toggleEffectKey'; clipId: Id; effectId: Id; param: string; at: Rational; fallback: number }
  | { type: 'setTransition'; clipId: Id; transition: { type: string; duration: Rational } | null }
  | { type: 'addMarker'; marker: Marker }
  | { type: 'updateMarker'; markerId: Id; time?: Rational; label?: string; color?: string }
  | { type: 'removeMarker'; markerId: Id }
  | { type: 'batch'; commands: Command[] };

export class EditError extends Error {
  constructor(readonly code: 'not-found' | 'overlap' | 'locked' | 'wrong-track-kind' | 'invalid', message: string) {
    super(message);
    this.name = 'EditError';
  }
}

/** Shortest clip allowed: one project frame. */
export const minClipDuration = (p: Project): Rational => div(rat(1), p.frameRate);

const byStart = (a: Clip, b: Clip) => cmp(a.start, b.start);

function mapTrack(p: Project, trackId: Id, fn: (t: Track) => Track): Project {
  let found = false;
  const tracks = p.tracks.map((t) => {
    if (t.id !== trackId) return t;
    found = true;
    return fn(t);
  });
  if (!found) throw new EditError('not-found', `Track ${trackId} not found`);
  return { ...p, tracks };
}

function requireClip(p: Project, clipId: Id) {
  const hit = findClip(p, clipId);
  if (!hit) throw new EditError('not-found', `Clip ${clipId} not found`);
  if (hit.track.locked) throw new EditError('locked', `Track "${hit.track.name}" is locked`);
  return hit;
}

function clipFits(p: Project, clip: Clip, track: Track): boolean {
  if (clip.kind === 'text') return track.kind === 'text';
  const asset: Asset | undefined = p.assets[clip.assetId];
  if (!asset || track.kind === 'text') return false;
  return track.kind === 'audio' ? asset.audio !== null : asset.kind !== 'audio';
}

function getAnim(clip: Clip, prop: AnimProp): Anim | null {
  if (prop === 'volume') return clip.kind === 'media' ? clip.volume : null;
  return clip.transform[prop];
}

function withAnim(clip: Clip, prop: AnimProp, anim: Anim): Clip {
  if (prop === 'volume') return clip.kind === 'media' ? { ...clip, volume: anim } : clip;
  return { ...clip, transform: { ...clip.transform, [prop]: anim } };
}

function mapAnims(clip: Clip, fn: (a: Anim) => Anim): Clip {
  const tr = clip.transform;
  const transform = { x: fn(tr.x), y: fn(tr.y), scale: fn(tr.scale), rotation: fn(tr.rotation), opacity: fn(tr.opacity) };
  const effects = clip.effects.map((e) => ({ ...e, values: Object.fromEntries(Object.entries(e.values).map(([k, a]) => [k, fn(a)])) }));
  return clip.kind === 'media' ? { ...clip, transform, effects, volume: fn(clip.volume) } : { ...clip, transform, effects };
}

/**
 * Removes `d` from the front of a clip (or restores it when negative): it starts later, is
 * shorter, reads later in its source, and its keyframes stay on the same pictures.
 */
function cutHead(clip: Clip, d: Rational): Clip {
  const moved = mapAnims({ ...clip, start: add(clip.start, d), duration: sub(clip.duration, d) }, (a) => shiftKeys(a, d));
  return moved.kind === 'media' ? { ...moved, sourceIn: add(moved.sourceIn, d) } : moved;
}

const sourceInOf = (clip: Clip): Rational => (clip.kind === 'media' ? clip.sourceIn : ZERO);

/** Removes everything in [start, end) from a list of clips: trims, splits or drops what overlaps. */
function carve(clips: readonly Clip[], start: Rational, end: Rational): Clip[] {
  const out: Clip[] = [];
  for (const c of clips) {
    const cEnd = clipEnd(c);
    if (lte(cEnd, start) || gte(c.start, end)) {
      out.push(c);
      continue;
    }
    if (lt(c.start, start)) out.push({ ...c, duration: sub(start, c.start) });
    if (gt(cEnd, end)) {
      // If both sides survive, the right side is a new clip.
      const keepsHead = !lt(c.start, start);
      out.push({ ...cutHead(c, sub(end, c.start)), id: keepsHead ? c.id : newId('c'), transitionIn: null });
    }
  }
  return out;
}

function shiftFrom(clips: readonly Clip[], from: Rational, delta: Rational): Clip[] {
  return clips.map((c) => (gte(c.start, from) ? { ...c, start: add(c.start, delta) } : c));
}

function assertNoOverlap(track: Track): void {
  for (let i = 1; i < track.clips.length; i++) {
    if (gt(clipEnd(track.clips[i - 1]!), track.clips[i]!.start)) throw new EditError('overlap', `Clips overlap on track "${track.name}"`);
  }
}

function insertClips(p: Project, items: { trackId: Id; clip: Clip }[], mode: 'overwrite' | 'ripple'): Project {
  for (const { trackId, clip } of items) {
    const track = p.tracks.find((t) => t.id === trackId);
    if (!track) throw new EditError('not-found', `Track ${trackId} not found`);
    if (track.locked) throw new EditError('locked', `Track "${track.name}" is locked`);
    if (!clipFits(p, clip, track)) throw new EditError('wrong-track-kind', 'That clip does not fit on this kind of track');
    if (lt(clip.start, ZERO) || lte(clip.duration, ZERO) || lt(sourceInOf(clip), ZERO)) throw new EditError('invalid', 'Clip has an invalid position or length');
    p = mapTrack(p, trackId, (t) => {
      let clips: Clip[];
      if (mode === 'ripple') {
        // A zero-width carve splits whatever sits under the insert point; then everything after moves right.
        clips = shiftFrom(carve(t.clips, clip.start, clip.start), clip.start, clip.duration);
      } else {
        clips = carve(t.clips, clip.start, clipEnd(clip));
      }
      const next = { ...t, clips: [...clips, clip].sort(byStart) };
      assertNoOverlap(next);
      return next;
    });
  }
  return p;
}

function moveClips(p: Project, moves: { clipId: Id; trackId: Id; start: Rational }[], onOverlap: 'reject' | 'overwrite'): Project {
  const moving = moves.map((m) => ({ ...m, hit: requireClip(p, m.clipId) }));
  const ids = new Set(moves.map((m) => m.clipId));
  // Lift every moving clip first so they can swap places or move as a group.
  let next: Project = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !ids.has(c.id)) })) };
  for (const m of moving) {
    if (lt(m.start, ZERO)) throw new EditError('invalid', 'A clip cannot start before zero');
    const moved: Clip = { ...m.hit.clip, start: m.start };
    next = mapTrack(next, m.trackId, (t) => {
      if (t.locked) throw new EditError('locked', `Track "${t.name}" is locked`);
      if (t.kind !== m.hit.track.kind) throw new EditError('wrong-track-kind', 'A clip can only move to a track of the same kind');
      const base = onOverlap === 'overwrite' ? carve(t.clips, moved.start, clipEnd(moved)) : t.clips;
      const out = { ...t, clips: [...base, moved].sort(byStart) };
      assertNoOverlap(out);
      return out;
    });
  }
  return next;
}

function trimClip(p: Project, clipId: Id, edge: 'start' | 'end', to: Rational, mode: 'normal' | 'ripple' | 'roll'): Project {
  const { track, clip, clipIndex } = requireClip(p, clipId);
  const asset = clip.kind === 'media' ? p.assets[clip.assetId] : undefined;
  const minDur = minClipDuration(p);
  const prev = track.clips[clipIndex - 1];
  const next = track.clips[clipIndex + 1];
  const end = clipEnd(clip);
  // How far the source allows each edge to go (text and images are unlimited).
  const limited = clip.kind === 'media' && !!asset && asset.kind !== 'image';
  const sourceMinStart = limited ? max(ZERO, sub(clip.start, clip.sourceIn)) : ZERO;
  const sourceMaxEnd = limited ? add(clip.start, sub(asset!.duration, sourceInOf(clip))) : null;
  const replace = (clips: Clip[]) => mapTrack(p, track.id, (t) => ({ ...t, clips: clips.sort(byStart) }));
  const others = track.clips.filter((c) => c.id !== clip.id);

  if (edge === 'end') {
    let hi = sourceMaxEnd;
    if (mode === 'roll' && next && eq(next.start, end)) {
      // Roll: the cut between this clip and the next moves; total length stays the same.
      const nextAsset = next.kind === 'media' ? p.assets[next.assetId] : undefined;
      const nextLimitLeft = next.kind === 'media' && nextAsset?.kind !== 'image' ? sub(next.start, next.sourceIn) : ZERO;
      const lo = max(add(clip.start, minDur), nextLimitLeft);
      const rollHi = sub(clipEnd(next), minDur);
      const newEnd = clamp(to, lo, hi ? min(hi, rollHi) : rollHi);
      const d = sub(newEnd, end);
      return replace([
        ...others.filter((c) => c.id !== next.id),
        { ...clip, duration: sub(newEnd, clip.start) },
        cutHead(next, d),
      ]);
    }
    if (mode !== 'ripple' && next) hi = hi ? min(hi, next.start) : next.start;
    const lo = add(clip.start, minDur);
    const newEnd = hi ? clamp(to, lo, max(lo, hi)) : max(to, lo);
    const trimmed = { ...clip, duration: sub(newEnd, clip.start) };
    if (mode === 'ripple') return replace([...shiftFrom(others, end, sub(newEnd, end)), trimmed]);
    return replace([...others, trimmed]);
  }

  // edge === 'start'
  if (mode === 'roll' && prev && eq(clipEnd(prev), clip.start)) {
    return trimClip(p, prev.id, 'end', to, 'roll');
  }
  if (mode === 'ripple') {
    // The clip stays where it is; its head is cut or restored and everything after closes up.
    const lowest = limited ? sub(ZERO, sourceInOf(clip)) : sub(ZERO, clip.start);
    const d = clamp(sub(to, clip.start), lowest, sub(clip.duration, minDur));
    // cutHead moves the start; ripple keeps the clip in place, so move it back.
    const trimmed = { ...cutHead(clip, d), start: clip.start };
    return replace([...shiftFrom(others, end, sub(ZERO, d)), trimmed]);
  }
  const lo = prev ? max(sourceMinStart, clipEnd(prev)) : sourceMinStart;
  const hi = sub(end, minDur);
  const newStart = clamp(to, min(lo, hi), hi);
  const d = sub(newStart, clip.start);
  return replace([...others, cutHead(clip, d)]);
}

function slipClip(p: Project, clipId: Id, delta: Rational): Project {
  const { track, clip } = requireClip(p, clipId);
  if (clip.kind !== 'media') return p;
  const asset = p.assets[clip.assetId];
  if (!asset || asset.kind === 'image') return p;
  const sourceIn = clamp(add(clip.sourceIn, delta), ZERO, max(ZERO, sub(asset.duration, clip.duration)));
  return mapTrack(p, track.id, (t) => ({ ...t, clips: t.clips.map((c) => (c.id === clipId ? { ...c, sourceIn } : c)) }));
}

function slideClip(p: Project, clipId: Id, delta: Rational): Project {
  const { track, clip, clipIndex } = requireClip(p, clipId);
  const minDur = minClipDuration(p);
  const end = clipEnd(clip);
  const prev = track.clips[clipIndex - 1];
  const next = track.clips[clipIndex + 1];
  const prevTouches = !!prev && eq(clipEnd(prev), clip.start);
  const nextTouches = !!next && eq(next.start, end);
  const remaining = (c: Clip): Rational | null => {
    const a = c.kind === 'media' ? p.assets[c.assetId] : undefined;
    return c.kind === 'media' && a && a.kind !== 'image' ? sub(a.duration, add(c.sourceIn, c.duration)) : null;
  };
  const headroom = (c: Clip): Rational | null => {
    const a = c.kind === 'media' ? p.assets[c.assetId] : undefined;
    return c.kind === 'media' && a && a.kind !== 'image' ? c.sourceIn : null;
  };
  // Furthest right: the next clip must keep one frame, and a touching previous clip needs source to extend.
  let maxRight = next ? (nextTouches ? sub(next.duration, minDur) : sub(next.start, end)) : null;
  if (prevTouches) {
    const r = remaining(prev!);
    if (r) maxRight = maxRight ? min(maxRight, r) : r;
  }
  // Furthest left: mirror image.
  let maxLeft = prev ? (prevTouches ? sub(prev.duration, minDur) : sub(clip.start, clipEnd(prev))) : clip.start;
  if (nextTouches) {
    const room = headroom(next!);
    if (room) maxLeft = min(maxLeft, room);
  }
  const d = clamp(delta, sub(ZERO, maxLeft), maxRight ?? delta);
  if (eq(d, ZERO)) return p;
  const clips = track.clips.map((c) => {
    if (c.id === clip.id) return { ...c, start: add(c.start, d) };
    if (prevTouches && c.id === prev!.id) return { ...c, duration: add(c.duration, d) };
    if (nextTouches && c.id === next!.id) return cutHead(c, d);
    return c;
  });
  return mapTrack(p, track.id, (t) => {
    const out = { ...t, clips: clips.sort(byStart) };
    assertNoOverlap(out);
    return out;
  });
}

function splitClips(p: Project, clipIds: Id[], at: Rational): Project {
  // Right-hand pieces of linked clips stay linked to each other under a new link id.
  const newLinks = new Map<Id, Id>();
  for (const id of clipIds) {
    const hit = findClip(p, id);
    if (!hit || hit.track.locked) continue;
    const { track, clip } = hit;
    if (lte(at, clip.start) || gte(at, clipEnd(clip))) continue;
    const cut = sub(at, clip.start);
    let linkId = clip.linkId;
    if (linkId) {
      if (!newLinks.has(linkId)) newLinks.set(linkId, newId('l'));
      linkId = newLinks.get(linkId)!;
    }
    const right: Clip = { ...cutHead(clip, cut), id: newId('c'), linkId, transitionIn: null, effects: cutHead(clip, cut).effects.map((e) => ({ ...e, id: newId('e') })) };
    p = mapTrack(p, track.id, (t) => ({
      ...t,
      clips: [...t.clips.map((c) => (c.id === clip.id ? { ...c, duration: cut } : c)), right].sort(byStart),
    }));
  }
  return p;
}

function deleteClips(p: Project, clipIds: Id[], ripple: boolean): Project {
  const ids = new Set(clipIds);
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      if (t.locked || !t.clips.some((c) => ids.has(c.id))) return t;
      if (!ripple) return { ...t, clips: t.clips.filter((c) => !ids.has(c.id)) };
      let removed = ZERO;
      const clips: Clip[] = [];
      for (const c of t.clips) {
        if (ids.has(c.id)) removed = add(removed, c.duration);
        else clips.push(eq(removed, ZERO) ? c : { ...c, start: sub(c.start, removed) });
      }
      return { ...t, clips };
    }),
  };
}

function updateClip(p: Project, clipId: Id, fn: (c: Clip) => Clip): Project {
  const { track } = requireClip(p, clipId);
  return mapTrack(p, track.id, (t) => ({ ...t, clips: t.clips.map((c) => (c.id === clipId ? fn(c) : c)) }));
}

function updateEffect(p: Project, clipId: Id, effectId: Id, fn: (e: EffectInstance, c: Clip) => EffectInstance): Project {
  return updateClip(p, clipId, (c) => ({ ...c, effects: c.effects.map((e) => (e.id === effectId ? fn(e, c) : e)) }));
}

export function applyCommand(p: Project, cmd: Command): Project {
  switch (cmd.type) {
    case 'batch':
      return cmd.commands.reduce(applyCommand, p);
    case 'setProject':
      return { ...p, name: cmd.name ?? p.name, canvas: cmd.canvas ?? p.canvas, frameRate: cmd.frameRate ?? p.frameRate };
    case 'addAsset':
      return { ...p, assets: { ...p.assets, [cmd.asset.id]: cmd.asset } };
    case 'removeAsset': {
      const { [cmd.assetId]: _gone, ...assets } = p.assets;
      return { ...p, assets, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.kind !== 'media' || c.assetId !== cmd.assetId) })) };
    }
    case 'addTrack': {
      const tracks = [...p.tracks];
      tracks.splice(cmd.index ?? tracks.length, 0, cmd.track);
      return { ...p, tracks };
    }
    case 'removeTrack':
      return { ...p, tracks: p.tracks.filter((t) => t.id !== cmd.trackId) };
    case 'setTrack':
      return mapTrack(p, cmd.trackId, (t) => ({
        ...t,
        name: cmd.name ?? t.name,
        muted: cmd.muted ?? t.muted,
        locked: cmd.locked ?? t.locked,
        hidden: cmd.hidden ?? t.hidden,
      }));
    case 'moveTrack': {
      const from = p.tracks.findIndex((t) => t.id === cmd.trackId);
      if (from < 0) throw new EditError('not-found', `Track ${cmd.trackId} not found`);
      const tracks = [...p.tracks];
      const [t] = tracks.splice(from, 1);
      tracks.splice(Math.max(0, Math.min(tracks.length, cmd.toIndex)), 0, t!);
      return { ...p, tracks };
    }
    case 'insertClips':
      return insertClips(p, cmd.items, cmd.mode);
    case 'moveClips':
      return moveClips(p, cmd.moves, cmd.onOverlap);
    case 'trimClip':
      return trimClip(p, cmd.clipId, cmd.edge, cmd.to, cmd.mode);
    case 'slipClip':
      return slipClip(p, cmd.clipId, cmd.delta);
    case 'slideClip':
      return slideClip(p, cmd.clipId, cmd.delta);
    case 'splitClips':
      return splitClips(p, cmd.clipIds, cmd.at);
    case 'deleteClips':
      return deleteClips(p, cmd.clipIds, cmd.ripple);
    case 'setLink':
      return updateClip(p, cmd.clipId, (c) => ({ ...c, linkId: cmd.linkId }));
    case 'setProp':
      return updateClip(p, cmd.clipId, (c) => {
        const a = getAnim(c, cmd.prop);
        return a ? withAnim(c, cmd.prop, setValue(a, cmd.value, sub(cmd.at, c.start), cmd.key)) : c;
      });
    case 'toggleKey':
      return updateClip(p, cmd.clipId, (c) => {
        const a = getAnim(c, cmd.prop);
        if (!a) return c;
        const rel = sub(cmd.at, c.start);
        return withAnim(c, cmd.prop, keyAt(a, rel) ? removeKey(a, rel) : setValue(a, evalAnim(a, rel), rel, true));
      });
    case 'setEase':
      return updateClip(p, cmd.clipId, (c) => {
        const a = getAnim(c, cmd.prop);
        return a ? withAnim(c, cmd.prop, setEase(a, sub(cmd.at, c.start), cmd.ease)) : c;
      });
    case 'setText':
      return updateClip(p, cmd.clipId, (c) => (c.kind === 'text' ? { ...c, text: { ...c.text, ...cmd.text } } : c));
    case 'addEffect':
      return updateClip(p, cmd.clipId, (c) => {
        const effects = [...c.effects];
        effects.splice(cmd.index ?? effects.length, 0, cmd.effect);
        return { ...c, effects };
      });
    case 'removeEffect':
      return updateClip(p, cmd.clipId, (c) => ({ ...c, effects: c.effects.filter((e) => e.id !== cmd.effectId) }));
    case 'moveEffect':
      return updateClip(p, cmd.clipId, (c) => {
        const from = c.effects.findIndex((e) => e.id === cmd.effectId);
        if (from < 0) return c;
        const effects = [...c.effects];
        const [e] = effects.splice(from, 1);
        effects.splice(Math.max(0, Math.min(effects.length, cmd.toIndex)), 0, e!);
        return { ...c, effects };
      });
    case 'setEffect':
      return updateEffect(p, cmd.clipId, cmd.effectId, (e) => ({ ...e, enabled: cmd.enabled ?? e.enabled, colors: cmd.colors ? { ...e.colors, ...cmd.colors } : e.colors }));
    case 'setEffectValue':
      return updateEffect(p, cmd.clipId, cmd.effectId, (e, c) => ({
        ...e,
        values: { ...e.values, [cmd.param]: setValue(e.values[cmd.param] ?? { v: cmd.value }, cmd.value, sub(cmd.at, c.start), cmd.key) },
      }));
    case 'toggleEffectKey':
      return updateEffect(p, cmd.clipId, cmd.effectId, (e, c) => {
        const a = e.values[cmd.param] ?? { v: cmd.fallback };
        const rel = sub(cmd.at, c.start);
        return { ...e, values: { ...e.values, [cmd.param]: keyAt(a, rel) ? removeKey(a, rel) : setValue(a, evalAnim(a, rel), rel, true) } };
      });
    case 'setTransition': {
      if (cmd.transition && lte(cmd.transition.duration, ZERO)) throw new EditError('invalid', 'A transition needs a length');
      return updateClip(p, cmd.clipId, (c) => ({ ...c, transitionIn: cmd.transition }));
    }
    case 'addMarker':
      return { ...p, markers: [...p.markers, cmd.marker].sort((a, b) => cmp(a.time, b.time)) };
    case 'updateMarker':
      return {
        ...p,
        markers: p.markers
          .map((m) => (m.id === cmd.markerId ? { ...m, time: cmd.time ?? m.time, label: cmd.label ?? m.label, color: cmd.color ?? m.color } : m))
          .sort((a, b) => cmp(a.time, b.time)),
      };
    case 'removeMarker':
      return { ...p, markers: p.markers.filter((m) => m.id !== cmd.markerId) };
  }
}
