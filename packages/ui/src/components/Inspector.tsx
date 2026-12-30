import { type AnimProp, type Clip, type Command, type Rational, type TextClip, type TextProps, clamp, clipEnd, evalAnim, findClip, hasKeys, keyAt, rat, sub, toSeconds, toTimecode } from '@cinevyx/core';
import { FONT_FAMILIES } from '@cinevyx/engine';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, useT } from '../i18n';
import { useProject, useStore } from '../store';
import { IconButton } from './Icon';

export const SHAPES: { key: MessageKey; ratio: string; width: number; height: number }[] = [
  { key: 'shape.16:9', ratio: '16:9', width: 1920, height: 1080 },
  { key: 'shape.9:16', ratio: '9:16', width: 1080, height: 1920 },
  { key: 'shape.1:1', ratio: '1:1', width: 1080, height: 1080 },
  { key: 'shape.4:5', ratio: '4:5', width: 1080, height: 1350 },
];

const RATES: { label: string; value: Rational }[] = [
  { label: '23.976', value: rat(24000, 1001) },
  { label: '24', value: rat(24) },
  { label: '25', value: rat(25) },
  { label: '29.97', value: rat(30000, 1001) },
  { label: '30', value: rat(30) },
  { label: '50', value: rat(50) },
  { label: '59.94', value: rat(60000, 1001) },
  { label: '60', value: rat(60) },
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
      {label}
      {children}
    </label>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-text">{children}</span>
    </div>
  );
}

/** A text field that commits one undo step when the user leaves it or presses Enter. */
function CommitInput(props: { value: string; onCommit: (v: string) => void; type?: 'text' | 'number'; testId?: string; min?: number; max?: number }) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  const commit = () => {
    if (text !== props.value) props.onCommit(text);
  };
  return (
    <input
      data-testid={props.testId}
      className="cx-input"
      type={props.type ?? 'text'}
      min={props.min}
      max={props.max}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function ProjectSettings() {
  const t = useT();
  const project = useProject()!;
  const empty = project.tracks.every((tr) => tr.clips.length === 0);
  const setCanvas = (width: number, height: number) => {
    const w = Math.max(16, Math.min(7680, Math.round(width / 2) * 2));
    const h = Math.max(16, Math.min(7680, Math.round(height / 2) * 2));
    controller.edit({ type: 'setProject', canvas: { width: w, height: h } }, 'history.project');
  };
  const rateIndex = RATES.findIndex((r) => r.value.n === project.frameRate.n && r.value.d === project.frameRate.d);
  return (
    <div className="flex flex-col gap-3">
      <h3 className="cx-panel-title">{t('insp.project')}</h3>
      <Field label={t('insp.name')}>
        <CommitInput testId="project-name" value={project.name} onCommit={(v) => v.trim() && controller.edit({ type: 'setProject', name: v.trim() }, 'history.project')} />
      </Field>
      <div>
        <p className="mb-1 text-[11px] font-medium text-muted">{t('insp.canvas')}</p>
        <div className="grid grid-cols-4 gap-1">
          {SHAPES.map((s) => (
            <button
              key={s.ratio}
              type="button"
              data-testid={`shape-${s.ratio}`}
              title={t(s.key)}
              className={`cx-chip ${project.canvas.width === s.width && project.canvas.height === s.height ? 'cx-chip-on' : ''}`}
              onClick={() => setCanvas(s.width, s.height)}
            >
              {s.ratio}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label={t('insp.width')}>
            <CommitInput type="number" min={16} max={7680} value={String(project.canvas.width)} onCommit={(v) => Number(v) > 0 && setCanvas(Number(v), project.canvas.height)} />
          </Field>
          <Field label={t('insp.height')}>
            <CommitInput type="number" min={16} max={7680} value={String(project.canvas.height)} onCommit={(v) => Number(v) > 0 && setCanvas(project.canvas.width, Number(v))} />
          </Field>
        </div>
      </div>
      <Field label={t('insp.fps')}>
        <select
          className="cx-select"
          disabled={!empty}
          value={rateIndex}
          onChange={(e) => controller.edit({ type: 'setProject', frameRate: RATES[Number(e.target.value)]!.value }, 'history.project')}
        >
          {rateIndex < 0 && <option value={-1}>{Number((project.frameRate.n / project.frameRate.d).toFixed(3))}</option>}
          {RATES.map((r, i) => (
            <option key={r.label} value={i}>{r.label}</option>
          ))}
        </select>
      </Field>
      {!empty && <p className="text-[11px] text-muted">{t('insp.fpsLocked')}</p>}
    </div>
  );
}

/** Slider for an animatable property. Shows the value at the playhead; the diamond adds or removes a keyframe there. */
function PropSlider(props: { clip: Clip; prop: AnimProp; label: string; min: number; max: number; step: number; show: (v: number) => string; scale?: number }) {
  const t = useT();
  const time = useStore((s) => s.time);
  const last = useRef<Command | null>(null);
  const { clip, prop } = props;
  const anim = prop === 'volume' ? (clip.kind === 'media' ? clip.volume : null) : clip.transform[prop];
  if (!anim) return null;
  const k = props.scale ?? 1;
  const at = clamp(time, clip.start, clipEnd(clip));
  const rel = sub(at, clip.start);
  const value = evalAnim(anim, rel);
  const keyed = !!keyAt(anim, rel);
  const commit = () => {
    if (last.current) controller.commitDraft(last.current, prop === 'volume' ? 'history.level' : 'history.transform');
    last.current = null;
  };
  return (
    <div className="flex items-end gap-1">
      <Field label={`${props.label} · ${props.show(value)}`}>
        <input
          type="range"
          className="cx-range"
          data-testid={`prop-${prop}`}
          min={props.min}
          max={props.max}
          step={props.step}
          value={value * k}
          onChange={(e) => {
            last.current = { type: 'setProp', clipId: clip.id, prop, value: Number(e.target.value) / k, at: controller.propTime(clip.id) };
            controller.setDraft(last.current);
          }}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
      </Field>
      <IconButton icon={keyed ? 'key' : 'keyOff'} size={14} testId={`key-${prop}`} label={t('insp.key')} active={hasKeys(anim)} onClick={() => controller.toggleKey(clip.id, prop)} />
    </div>
  );
}

function TextSettings({ clip }: { clip: TextClip }) {
  const t = useT();
  const last = useRef<Command | null>(null);
  const tx = clip.text;
  const live = (patch: Partial<TextProps>) => {
    last.current = { type: 'setText', clipId: clip.id, text: patch };
    controller.setDraft(last.current);
  };
  const commit = () => {
    if (last.current) controller.commitDraft(last.current, 'history.text');
    last.current = null;
  };
  const now = (patch: Partial<TextProps>) => controller.edit({ type: 'setText', clipId: clip.id, text: patch }, 'history.text');
  return (
    <div className="flex flex-col gap-3" data-testid="text-settings">
      <h3 className="cx-panel-title">{t('insp.text')}</h3>
      <textarea data-testid="text-content" className="cx-textarea" rows={3} lang="hi" value={tx.content} onChange={(e) => live({ content: e.target.value })} onBlur={commit} />
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label={t('insp.font')}>
          <select data-testid="text-font" className="cx-select" value={tx.font} onChange={(e) => now({ font: e.target.value })}>
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </Field>
        <button type="button" className={`cx-chip px-3 font-bold ${tx.weight === 700 ? 'cx-chip-on' : ''}`} aria-pressed={tx.weight === 700} title={t('insp.bold')} onClick={() => now({ weight: tx.weight === 700 ? 400 : 700 })}>
          B
        </button>
      </div>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label={`${t('insp.textSize')} · ${Math.round(tx.size * 100)}%`}>
          <input type="range" className="cx-range" data-testid="text-size" min={2} max={40} step={0.5} value={tx.size * 100} onChange={(e) => live({ size: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        </Field>
        <input type="color" className="cx-color" aria-label={t('insp.color')} title={t('insp.color')} value={tx.color} onChange={(e) => live({ color: e.target.value })} onBlur={commit} />
      </div>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label={`${t('insp.outline')} · ${Math.round(tx.strokeWidth * 100)}%`}>
          <input type="range" className="cx-range" min={0} max={30} step={1} value={tx.strokeWidth * 100} onChange={(e) => live({ strokeWidth: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        </Field>
        <input type="color" className="cx-color" aria-label={t('insp.outline')} title={t('insp.outline')} value={tx.strokeColor} onChange={(e) => live({ strokeColor: e.target.value })} onBlur={commit} />
      </div>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label={`${t('insp.shadow')} · ${Math.round(tx.shadowBlur * 100)}%`}>
          <input type="range" className="cx-range" min={0} max={40} step={1} value={tx.shadowBlur * 100} onChange={(e) => live({ shadowBlur: Number(e.target.value) / 100, shadowOffset: Number(e.target.value) / 400 })} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        </Field>
        <input type="color" className="cx-color" aria-label={t('insp.shadow')} title={t('insp.shadow')} value={tx.shadowColor} onChange={(e) => live({ shadowColor: e.target.value })} onBlur={commit} />
      </div>
      <div className="flex items-center gap-2">
        <label className="flex flex-1 items-center gap-2 text-xs text-text">
          <input type="checkbox" className="h-4 w-4 accent-accent" checked={!!tx.background} onChange={(e) => now({ background: e.target.checked ? '#000000' : '' })} />
          {t('insp.box')}
        </label>
        {tx.background && <input type="color" className="cx-color" aria-label={t('insp.box')} value={tx.background} onChange={(e) => live({ background: e.target.value })} onBlur={commit} />}
      </div>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label={t('insp.align')}>
        {(['left', 'center', 'right'] as const).map((al) => (
          <button key={al} type="button" className={`cx-chip ${tx.align === al ? 'cx-chip-on' : ''}`} aria-pressed={tx.align === al} onClick={() => now({ align: al })}>
            {t(`insp.align.${al}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

function ClipSettings() {
  const t = useT();
  const project = useProject()!;
  const selection = useStore((s) => s.selection);
  const hits = selection.map((id) => findClip(project, id)).filter((h): h is NonNullable<typeof h> => !!h);
  if (hits.length === 0) return null;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const visual = hits.find((h) => h.track.kind !== 'audio');
  const audible = hits.filter((h) => h.track.kind === 'audio');
  const first = hits[0]!.clip;
  const title = first.kind === 'text' ? first.text.content.split('\n')[0] : project.assets[first.assetId]?.name;
  return (
    <div className="flex flex-col gap-4" data-testid="clip-settings">
      <div>
        <h3 className="cx-panel-title">{t('insp.clip')}</h3>
        <p className="mt-2 truncate text-xs font-medium text-text" title={title}>{title}</p>
        {hits.length > 1 && <p className="text-[11px] text-muted">{t('insp.multi', { n: hits.length })}</p>}
        <div className="mt-1">
          <Row label={t('insp.start')}>{toTimecode(first.start, project.frameRate)}</Row>
          <Row label={t('insp.duration')}>{toTimecode(first.duration, project.frameRate)}</Row>
          {first.kind === 'media' && <Row label={t('insp.source')}>{toSeconds(first.sourceIn).toFixed(2)} s</Row>}
        </div>
      </div>
      {visual?.clip.kind === 'text' && <TextSettings clip={visual.clip} />}
      {visual && (
        <div className="flex flex-col gap-2">
          <h3 className="cx-panel-title">{t('insp.transform')}</h3>
          <PropSlider clip={visual.clip} prop="x" label={t('insp.x')} min={-100} max={100} step={0.5} scale={100} show={(v) => `${Math.round(v * 100)}`} />
          <PropSlider clip={visual.clip} prop="y" label={t('insp.y')} min={-100} max={100} step={0.5} scale={100} show={(v) => `${Math.round(-v * 100)}`} />
          <PropSlider clip={visual.clip} prop="scale" label={t('insp.scale')} min={5} max={400} step={1} scale={100} show={pct} />
          <PropSlider clip={visual.clip} prop="rotation" label={t('insp.rotation')} min={-180} max={180} step={1} show={(v) => `${Math.round(v)}°`} />
          <PropSlider clip={visual.clip} prop="opacity" label={t('insp.opacity')} min={0} max={100} step={1} scale={100} show={pct} />
        </div>
      )}
      {audible.slice(0, 2).map(({ clip, track }) => (
        <PropSlider key={clip.id} clip={clip} prop="volume" label={`${t('insp.volume')} · ${track.name}`} min={0} max={200} step={1} scale={100} show={pct} />
      ))}
    </div>
  );
}

function DeviceInfo() {
  const t = useT();
  const caps = useStore((s) => s.caps);
  const backend = useStore((s) => s.backend);
  if (!caps) return null;
  const codecs = [caps.encode.avc && 'H.264', caps.encode.hevc && 'HEVC', caps.encode.vp9 && 'VP9', caps.encode.av1 && 'AV1'].filter(Boolean).join(', ');
  return (
    <details className="mt-auto border-t border-line pt-2 text-xs" data-testid="device-info">
      <summary className="cursor-pointer select-none text-[11px] font-medium text-muted">{t('insp.device')}</summary>
      <div className="mt-1">
        <Row label={t('insp.renderer')}><span data-testid="backend">{backend === 'webgpu' ? 'WebGPU' : backend === 'webgl2' ? 'WebGL2' : '-'}</span></Row>
        {caps.gpuName && <Row label={t('insp.gpu')}>{caps.gpuName}</Row>}
        <Row label={t('insp.codecs')}>{codecs || '-'}</Row>
      </div>
    </details>
  );
}

export function Inspector() {
  const hasSelection = useStore((s) => s.selection.length > 0);
  return (
    <section data-testid="inspector" className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto bg-surface p-3">
      {hasSelection ? <ClipSettings /> : <ProjectSettings />}
      <DeviceInfo />
    </section>
  );
}
