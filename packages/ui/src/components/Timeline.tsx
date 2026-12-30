import {
  type Clip, type Command, clipKeyTimes, type Id, type Project, type Rational, type Track, ZERO, add, clipEnd, findClip, fromSeconds, lt, max, projectDuration,
  snap, snapPoints, snapToFrame, sub, toSeconds, withLinked,
} from '@cinevyx/core';
import { type PointerEvent as ReactPointerEvent, type RefObject, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, type T, useT } from '../i18n';
import { type AssetUi, useProject, useStore } from '../store';
import { IconButton } from './Icon';

const HEADER_W = 130;
const RULER_H = 26;
const LANE_H: Record<Track['kind'], number> = { video: 58, audio: 44, text: 34, fx: 30 };
const SNAP_PX = 8;
const MIN_ZOOM = 4;
const MAX_ZOOM = 400;

const TICK_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

function formatTick(sec: number, step: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return step < 1 ? `${m}:${s.toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.round(s)).padStart(2, '0')}`;
}

interface ViewWindow {
  left: number;
  width: number;
}

/** Draws the visible part of a clip: filmstrip for picture, waveform for sound. */
function drawClip(canvas: HTMLCanvasElement, clip: Clip, ui: AssetUi | undefined, kind: Track['kind'], zoom: number, from: number, width: number, height: number): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, width, height);
  if (clip.kind !== 'media') return;
  const gain = clip.volume.v;
  const rate = toSeconds(clip.speed);
  const span = toSeconds(clip.duration) * rate;
  // Source second shown at pixel x of the clip, allowing for speed, reverse and freeze.
  const srcAt = (x: number): number => (clip.freeze ? toSeconds(clip.sourceIn) : clip.reverse ? toSeconds(clip.sourceIn) + span - (x / zoom) * rate : toSeconds(clip.sourceIn) + (x / zoom) * rate);
  if (kind === 'video' && ui?.sprite) {
    const tw = (ui.spriteTileW * height) / ui.spriteTileH;
    for (let x = Math.floor(from / tw) * tw; x < from + width; x += tw) {
      const sec = srcAt(x + tw / 2);
      const i = Math.max(0, Math.min(ui.spriteCount - 1, Math.floor(sec / ui.spriteStepSec)));
      c.drawImage(ui.sprite, i * ui.spriteTileW, 0, ui.spriteTileW, ui.spriteTileH, x - from, 0, tw, height);
    }
    c.fillStyle = 'rgba(13,15,20,0.28)';
    c.fillRect(0, 0, width, height);
  } else if (kind === 'audio' && ui?.peaks) {
    const mid = height / 2;
    c.fillStyle = 'rgba(79,209,176,0.85)';
    const perPx = (ui.peaksPerSecond / zoom) * rate;
    for (let x = 0; x < width && !clip.reverse && !clip.freeze; x++) {
      const b0 = Math.floor(srcAt(from + x) * ui.peaksPerSecond);
      const b1 = Math.max(b0 + 1, Math.floor(b0 + perPx));
      let peak = 0;
      for (let b = b0; b < b1 && b < ui.peaks.length; b++) if (b >= 0 && ui.peaks[b]! > peak) peak = ui.peaks[b]!;
      const h = Math.max(1, Math.min(1, peak * gain) * (height - 6));
      c.fillRect(x, mid - h / 2, 1, h);
    }
    // Fades are drawn as darkened wedges at the ends of the clip.
    const clipW = toSeconds(clip.duration) * zoom;
    const fin = toSeconds(clip.audio.fadeIn) * zoom;
    const fout = toSeconds(clip.audio.fadeOut) * zoom;
    c.fillStyle = 'rgba(13,15,20,0.7)';
    if (fin > 1) {
      c.beginPath();
      c.moveTo(-from, 0);
      c.lineTo(fin - from, 0);
      c.lineTo(-from, height);
      c.fill();
    }
    if (fout > 1) {
      c.beginPath();
      c.moveTo(clipW - from, 0);
      c.lineTo(clipW - fout - from, 0);
      c.lineTo(clipW - from, height);
      c.fill();
    }
  }
}

/**
 * One keyframe on a selected clip. Click to jump to it, drag to retime it (every setting keyed
 * at that moment moves together), double-click to remove it.
 */
function KeyDot({ clip, at, zoom, width, locked }: { clip: Clip; at: Rational; zoom: number; width: number; locked: boolean }) {
  const x = toSeconds(sub(at, clip.start)) * zoom;
  const here = useStore((s) => s.time.n === at.n && s.time.d === at.d);
  if (x < -1 || x > width + 1) return null;
  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const base = controller.project;
    if (!base || locked) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    let last: Command | null = null;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!last && Math.abs(dx) < 3) return;
      const s = useStore.getState();
      let to = add(at, fromSeconds(dx / s.zoom));
      // Snap to the playhead, then to whole frames; stay inside the clip.
      if (s.snapping) to = snap(to, [s.time], fromSeconds(SNAP_PX / s.zoom)).time;
      to = snapToFrame(max(clip.start, to), base.frameRate);
      if (lt(clipEnd(clip), to)) to = clipEnd(clip);
      last = { type: 'moveKeys', clipId: clip.id, from: at, to };
      controller.setDraft(last);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (last) controller.commitDraft(last, 'history.key-move');
      else controller.seek(at);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <span
      data-testid="key-dot"
      className={`cx-key-dot ${here ? 'cx-key-dot-on' : ''}`}
      style={{ left: x }}
      onPointerDown={down}
      onDoubleClick={(e) => {
        e.stopPropagation();
        controller.edit({ type: 'removeKeysAt', clipId: clip.id, at }, 'history.key-delete');
      }}
    />
  );
}

interface ClipViewProps {
  clip: Clip;
  trackKind: Track['kind'];
  name: string;
  ui: AssetUi | undefined;
  zoom: number;
  view: ViewWindow;
  selected: boolean;
  invalid: boolean;
  locked: boolean;
  onPointerDown: (e: ReactPointerEvent, clip: Clip, mode: DragMode) => void;
}

const ClipView = memo(function ClipView({ clip, trackKind, name, ui, zoom, view, selected, invalid, locked, onPointerDown }: ClipViewProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const left = toSeconds(clip.start) * zoom;
  const width = Math.max(2, toSeconds(clip.duration) * zoom);
  const height = LANE_H[trackKind] - 8;
  // Only the part inside the scrolled window (plus a margin) gets a canvas.
  const from = Math.max(0, Math.floor(view.left - left - 200));
  const to = Math.min(width, Math.ceil(view.left + view.width - left + 200));
  const drawW = Math.max(0, to - from);

  useEffect(() => {
    if (canvas.current && drawW > 0) drawClip(canvas.current, clip, ui, trackKind, zoom, from, drawW, height);
  }, [clip, ui, trackKind, zoom, from, drawW, height]);

  return (
    <div
      data-testid="clip"
      data-clip-id={clip.id}
      className={`cx-clip ${trackKind === 'video' ? 'cx-clip-video' : trackKind === 'audio' ? 'cx-clip-audio' : trackKind === 'fx' ? 'cx-clip-fx' : 'cx-clip-text'} ${selected ? 'cx-clip-selected' : ''} ${invalid ? 'cx-clip-invalid' : ''} ${ui?.status === 'offline' ? 'cx-clip-offline' : ''}`}
      style={{ left, width, height, top: 4 }}
      onPointerDown={(e) => onPointerDown(e, clip, 'move')}
    >
      {drawW > 0 && <canvas ref={canvas} className="pointer-events-none absolute top-0 h-full" style={{ left: from, width: drawW }} />}
      {clip.transitionIn && <span data-testid="transition-mark" className="cx-transition-mark" style={{ width: Math.max(10, (toSeconds(clip.transitionIn.duration) * zoom) / 2) }} />}
      {width > 36 && <span className="cx-clip-label">{clip.effects.length > 0 ? `✦ ${name}` : name}</span>}
      {selected && clipKeyTimes(clip).map((at, i) => <KeyDot key={i} clip={clip} at={at} zoom={zoom} width={width} locked={locked} />)}
      {!locked && width > 14 && (
        <>
          <span className="cx-clip-handle left-0" data-testid="trim-start" onPointerDown={(e) => onPointerDown(e, clip, 'trim-start')} />
          <span className="cx-clip-handle right-0" data-testid="trim-end" onPointerDown={(e) => onPointerDown(e, clip, 'trim-end')} />
        </>
      )}
    </div>
  );
});

type DragMode = 'move' | 'trim-start' | 'trim-end';

/** Label shown on a clip: its text, its file name with any speed or direction, or "Adjustment". */
function clipName(clip: Clip, project: Project, adjust: string): string {
  if (clip.kind === 'text') return clip.text.content.split('\n')[0]!;
  if (clip.kind === 'adjust') return adjust;
  const name = project.assets[clip.assetId]?.name ?? '';
  const rate = toSeconds(clip.speed);
  const tags = [clip.freeze ? '❄' : '', rate !== 1 ? `${Number(rate.toFixed(2))}x` : '', clip.reverse ? '◀' : ''].filter(Boolean).join(' ');
  return tags ? `${tags} ${name}` : name;
}

/** Builds the command for the drag in progress, with snapping. Pure: always starts from `base`. */
function buildDragCommand(
  base: Project, clipId: Id, mode: DragMode, deltaSec: number, zoom: number, opts: { snapping: boolean; ripple: boolean; roll: boolean; playhead: Rational; targetTrackId: Id | null },
): { cmd: Command; label: MessageKey; snapLine: Rational | null } | null {
  const hit = findClip(base, clipId);
  if (!hit) return null;
  const { clip, track } = hit;
  const rate = base.frameRate;
  const threshold = fromSeconds(SNAP_PX / zoom);
  const delta = fromSeconds(deltaSec);

  if (mode === 'move') {
    const selection = useStore.getState().selection;
    const ids = withLinked(base, selection.includes(clipId) ? selection : [clipId]);
    const moving = ids.map((id) => findClip(base, id)).filter((h): h is NonNullable<typeof h> => !!h && !h.track.locked);
    const points = opts.snapping ? snapPoints(base, opts.playhead, new Set(ids)) : [];
    let start = add(clip.start, delta);
    let snapLine: Rational | null = null;
    const s1 = snap(start, points, threshold);
    const s2 = snap(add(start, clip.duration), points, threshold);
    if (s1.snapped) {
      start = s1.time;
      snapLine = s1.time;
    } else if (s2.snapped) {
      start = sub(s2.time, clip.duration);
      snapLine = s2.time;
    }
    start = snapToFrame(start, rate);
    let shift = sub(start, clip.start);
    // The earliest moving clip may not go before zero.
    const earliest = moving.reduce((m, h) => (lt(h.clip.start, m) ? h.clip.start : m), clip.start);
    if (lt(add(earliest, shift), ZERO)) shift = sub(ZERO, earliest);
    const target = opts.targetTrackId ? base.tracks.find((t) => t.id === opts.targetTrackId) : null;
    const moves = moving.map((h) => ({
      clipId: h.clip.id,
      trackId: h.clip.id === clipId && target && target.kind === track.kind && !target.locked ? target.id : h.track.id,
      start: add(h.clip.start, shift),
    }));
    return { cmd: { type: 'moveClips', moves, onOverlap: 'reject' }, label: 'history.move', snapLine };
  }

  const edge = mode === 'trim-start' ? 'start' : 'end';
  const edgeTime = edge === 'start' ? clip.start : clipEnd(clip);
  let to = add(edgeTime, delta);
  let snapLine: Rational | null = null;
  if (opts.snapping) {
    const s = snap(to, snapPoints(base, opts.playhead, new Set([clipId])), threshold);
    if (s.snapped) {
      to = s.time;
      snapLine = s.time;
    }
  }
  to = snapToFrame(max(ZERO, to), rate);
  const trimMode = opts.roll ? 'roll' : opts.ripple ? 'ripple' : 'normal';
  // Linked picture and sound that share this edge are trimmed together.
  const partners = withLinked(base, [clipId])
    .map((id) => findClip(base, id))
    .filter((h): h is NonNullable<typeof h> => !!h && !h.track.locked)
    .filter((h) => {
      const t = edge === 'start' ? h.clip.start : clipEnd(h.clip);
      return t.n === edgeTime.n && t.d === edgeTime.d;
    });
  const commands: Command[] = partners.map((h) => ({ type: 'trimClip', clipId: h.clip.id, edge, to, mode: trimMode }));
  return { cmd: { type: 'batch', commands }, label: opts.roll ? 'history.roll' : 'history.trim', snapLine };
}

function TrackHeader({ track, t, removable }: { track: Track; t: T; removable: boolean }) {
  const set = (patch: { muted?: boolean; hidden?: boolean; locked?: boolean }) => controller.edit({ type: 'setTrack', trackId: track.id, ...patch }, 'history.track');
  return (
    <div className="cx-track-header" style={{ width: HEADER_W, height: LANE_H[track.kind] }}>
      <span className="w-6 text-xs font-semibold text-muted">{track.name}</span>
      {track.kind === 'audio' ? (
        <IconButton icon={track.muted ? 'mute' : 'volume'} size={15} label={t('tl.mute')} active={track.muted} onClick={() => set({ muted: !track.muted })} />
      ) : (
        <IconButton icon={track.hidden ? 'eyeOff' : 'eye'} size={15} label={t('tl.hide')} active={track.hidden} onClick={() => set({ hidden: !track.hidden })} />
      )}
      <IconButton icon={track.locked ? 'lock' : 'unlock'} size={15} label={t('tl.lock')} active={track.locked} onClick={() => set({ locked: !track.locked })} />
      {/* One undo brings the layer and its clips back, so no confirmation is asked. */}
      <IconButton icon="trash" size={15} testId="remove-track" label={removable ? t('tl.removeTrack') : t('tl.removeTrack.last')} disabled={!removable} onClick={() => controller.removeTrack(track.id)} />
    </div>
  );
}

/**
 * The playhead listens to the time by itself, so playback moves one small element
 * and the rest of the timeline is not drawn again on every frame.
 */
function Playhead({ zoom, viewLeft, scroller }: { zoom: number; viewLeft: number; scroller: RefObject<HTMLDivElement | null> }) {
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const x = toSeconds(time) * zoom;

  // Keep the playhead in view during playback.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !playing) return;
    const visibleLeft = el.scrollLeft;
    const visibleRight = el.scrollLeft + el.clientWidth - HEADER_W;
    if (x < visibleLeft || x > visibleRight - 60) el.scrollLeft = Math.max(0, x - 60);
  }, [x, playing, scroller]);

  if (x < viewLeft - 1) return null;
  // Moved with a transform, which the browser can do without laying out or repainting the timeline.
  return (
    <div data-testid="playhead" className="cx-playhead" style={{ left: HEADER_W, transform: `translateX(${x}px)`, willChange: 'transform' }}>
      <span className="cx-playhead-cap" />
    </div>
  );
}

export function Timeline() {
  const t = useT();
  const project = useProject();
  const zoom = useStore((s) => s.zoom);
  const selection = useStore((s) => s.selection);
  const assetUi = useStore((s) => s.assetUi);
  const snapping = useStore((s) => s.snapping);
  const ripple = useStore((s) => s.ripple);
  const draftInvalid = useStore((s) => s.draftInvalid);
  const dragging = useStore((s) => s.draft !== null || s.draftInvalid);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ViewWindow>({ left: 0, width: 1200 });
  const [snapLine, setSnapLine] = useState<Rational | null>(null);
  const [dragId, setDragId] = useState<Id | null>(null);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (el) setView((v) => (v.left === el.scrollLeft && v.width === el.clientWidth ? v : { left: el.scrollLeft, width: el.clientWidth }));
  }, []);

  useLayoutEffect(() => {
    measure();
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const setZoom = useCallback((next: number, anchorPx?: number) => {
    const el = scroller.current;
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    const old = useStore.getState().zoom;
    if (el) {
      const anchor = anchorPx ?? toSeconds(useStore.getState().time) * old - el.scrollLeft;
      const sec = (el.scrollLeft + anchor) / old;
      useStore.setState({ zoom: z });
      requestAnimationFrame(() => {
        el.scrollLeft = Math.max(0, sec * z - anchor);
      });
    } else useStore.setState({ zoom: z });
  }, []);

  // Ctrl + wheel zooms around the pointer.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      setZoom(useStore.getState().zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - rect.left - HEADER_W);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  const xToSeconds = useCallback((clientX: number) => {
    const el = scroller.current!;
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left - HEADER_W + el.scrollLeft) / useStore.getState().zoom);
  }, []);

  const scrub = useCallback((e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    controller.seekSeconds(xToSeconds(e.clientX));
    const move = (ev: PointerEvent) => controller.seekSeconds(xToSeconds(ev.clientX));
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }, [xToSeconds]);

  const onClipPointerDown = useCallback((e: ReactPointerEvent, clip: Clip, mode: DragMode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const base = controller.project;
    const hit = base ? findClip(base, clip.id) : null;
    if (!base || !hit) return;
    const state = useStore.getState();
    if (e.shiftKey) controller.select([clip.id], true);
    else if (!state.selection.includes(clip.id)) controller.select([clip.id]);
    if (hit.track.locked) return;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startScroll = scroller.current?.scrollLeft ?? 0;
    let last: ReturnType<typeof buildDragCommand> = null;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX + ((scroller.current?.scrollLeft ?? 0) - startScroll);
      if (!moved && Math.abs(dx) < 3 && Math.abs(ev.clientY - e.clientY) < 6) return;
      moved = true;
      const s = useStore.getState();
      let targetTrackId: Id | null = null;
      if (mode === 'move') {
        const lane = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el instanceof HTMLElement && el.dataset['trackId']) as HTMLElement | undefined;
        targetTrackId = lane?.dataset['trackId'] ?? null;
      }
      last = buildDragCommand(base, clip.id, mode, dx / s.zoom, s.zoom, { snapping: s.snapping !== ev.ctrlKey, ripple: s.ripple, roll: ev.altKey, playhead: s.time, targetTrackId });
      if (!last) return;
      setDragId(clip.id);
      setSnapLine(last.snapLine);
      controller.setDraft(last.cmd);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setSnapLine(null);
      setDragId(null);
      if (moved && last) controller.commitDraft(last.cmd, last.label);
      else controller.setDraft(null);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }, []);

  if (!project) return null;
  const durationSec = toSeconds(projectDuration(project));
  const contentW = Math.max(view.width - HEADER_W, (durationSec + 8) * zoom);
  // Top to bottom: what is drawn on top first (text, then video tracks from the top one down), then sound.
  const rows = [...project.tracks.filter((tr) => tr.kind !== 'audio').reverse(), ...project.tracks.filter((tr) => tr.kind === 'audio')];
  const empty = project.tracks.every((tr) => tr.clips.length === 0);
  const step = TICK_STEPS.find((s) => s * zoom >= 72) ?? 600;
  const firstTick = Math.floor(view.left / zoom / step) * step;
  const ticks: number[] = [];
  for (let s = firstTick; s * zoom < view.left + view.width; s += step) ticks.push(Math.round(s * 1000) / 1000);
  const fit = () => {
    if (durationSec > 0) setZoom((view.width - HEADER_W - 32) / durationSec, 0);
    if (scroller.current) scroller.current.scrollLeft = 0;
  };
  const hasSelection = selection.length > 0;

  return (
    <section className="flex h-full min-h-0 flex-col bg-surface" data-testid="timeline">
      <div className="cx-toolbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-2 py-1">
        <IconButton icon="split" label={`${t('tl.split')} (S)`} testId="split" disabled={empty} onClick={() => controller.splitAtPlayhead()} />
        <IconButton icon="trash" label={`${t('tl.delete')} (Del)`} testId="delete" disabled={!hasSelection} onClick={() => controller.deleteSelection(false)} />
        <IconButton icon="rippleDelete" label={`${t('tl.rippleDelete')} (Shift+Del)`} testId="ripple-delete" disabled={!hasSelection} onClick={() => controller.deleteSelection(true)} />
        <span className="mx-1 h-5 w-px bg-line" />
        <IconButton icon="magnet" label={`${t('tl.snap')} (N)`} testId="snap" active={snapping} onClick={() => useStore.setState({ snapping: !snapping })} />
        <IconButton icon="ripple" label={t('tl.ripple')} testId="ripple" active={ripple} onClick={() => useStore.setState({ ripple: !ripple })} />
        <IconButton icon="marker" label={`${t('tl.marker')} (M)`} testId="marker" onClick={() => controller.addMarker()} />
        <span className="mx-1 h-5 w-px bg-line" />
        <IconButton icon="freeze" testId="freeze" label={t('tl.freeze')} disabled={empty} onClick={() => controller.freezeFrame()} />
        <IconButton icon="layers" testId="add-adjust" label={t('tl.addAdjust')} onClick={() => controller.addAdjustment()} />
        <span className="mx-1 h-5 w-px bg-line" />
        <IconButton icon="film" label={t('tl.addVideo')} onClick={() => controller.addTrack('video')} />
        <IconButton icon="music" label={t('tl.addAudio')} onClick={() => controller.addTrack('audio')} />
        <span className="ml-auto hidden whitespace-nowrap px-2 text-[11px] text-muted xl:inline">{t('tl.hintTrim')}</span>
        <span className="ml-auto xl:hidden" />
        <IconButton icon="minus" label={t('tl.zoomOut')} onClick={() => setZoom(zoom / 1.4)} />
        <input
          type="range"
          className="cx-range hidden w-24 sm:block"
          aria-label={t('tl.zoomIn')}
          min={Math.log(MIN_ZOOM)}
          max={Math.log(MAX_ZOOM)}
          step={0.01}
          value={Math.log(zoom)}
          onChange={(e) => setZoom(Math.exp(Number(e.target.value)))}
        />
        <IconButton icon="plus" label={t('tl.zoomIn')} onClick={() => setZoom(zoom * 1.4)} />
        <IconButton icon="fit" label={t('tl.fit')} testId="fit" disabled={empty} onClick={fit} />
      </div>

      <div ref={scroller} className="cx-timeline-scroll relative min-h-0 flex-1 overflow-auto" onScroll={measure} data-testid="timeline-scroll">
        <div className="relative" style={{ width: contentW + HEADER_W, minHeight: '100%' }}>
          {/* Ruler */}
          <div className="sticky top-0 z-30 flex" style={{ height: RULER_H }}>
            <div className="sticky left-0 z-40 border-b border-r border-line bg-surface" style={{ width: HEADER_W }} />
            <div className="cx-ruler relative flex-1 cursor-ew-resize border-b border-line bg-surface" data-testid="ruler" onPointerDown={scrub}>
              {ticks.map((s) => (
                <span key={s} className="cx-tick" style={{ left: s * zoom }}>
                  {formatTick(s, step)}
                </span>
              ))}
              {project.markers.map((m) => (
                <span key={m.id} data-testid="marker-flag" className="absolute bottom-0 h-3 w-2 -translate-x-1/2 rounded-sm" style={{ left: toSeconds(m.time) * zoom, background: m.color }} title={m.label} />
              ))}
            </div>
          </div>

          {/* Tracks */}
          {rows.map((track) => (
            <div key={track.id} className="flex" style={{ height: LANE_H[track.kind] }}>
              <div className="sticky left-0 z-[36]">
                <TrackHeader track={track} t={t} removable={controller.canRemoveTrack(track.id)} />
              </div>
              <div
                data-track-id={track.id}
                data-testid={`lane-${track.kind}`}
                className={`cx-lane relative flex-1 ${track.locked ? 'cx-lane-locked' : ''} ${track.hidden || track.muted ? 'opacity-50' : ''}`}
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) {
                    useStore.setState({ selection: [] });
                    scrub(e);
                  }
                }}
              >
                {track.clips.map((clip) => {
                  const l = toSeconds(clip.start) * zoom;
                  const w = toSeconds(clip.duration) * zoom;
                  if (l + w < view.left - 300 || l > view.left + view.width + 300) return null;
                  return (
                    <ClipView
                      key={clip.id}
                      clip={clip}
                      trackKind={track.kind}
                      name={clipName(clip, project, t('tl.adjust'))}
                      ui={clip.kind === 'media' ? assetUi[clip.assetId] : undefined}
                      zoom={zoom}
                      view={view}
                      selected={selection.includes(clip.id)}
                      invalid={draftInvalid && dragging && (dragId === clip.id || selection.includes(clip.id))}
                      locked={track.locked}
                      onPointerDown={onClipPointerDown}
                    />
                  );
                })}
              </div>
            </div>
          ))}

          {empty && (
            <p className="pointer-events-none absolute left-0 right-0 px-6 text-center text-sm text-muted" style={{ top: RULER_H + 34, paddingLeft: HEADER_W }}>
              {t('tl.empty')}
            </p>
          )}

          {/* Marker lines, snap guide and playhead */}
          {project.markers.map((m) => (
            <span key={m.id} className="pointer-events-none absolute bottom-0 z-10 w-px opacity-60" style={{ left: HEADER_W + toSeconds(m.time) * zoom, top: RULER_H, background: m.color }} />
          ))}
          {snapLine && <span className="pointer-events-none absolute bottom-0 top-0 z-10 w-px bg-ok" style={{ left: HEADER_W + toSeconds(snapLine) * zoom }} />}
          <Playhead zoom={zoom} viewLeft={view.left} scroller={scroller} />
        </div>
      </div>
    </section>
  );
}
