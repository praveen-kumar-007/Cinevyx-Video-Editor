import { type Command, type Rational, findClip, rat, toSeconds, toTimecode } from '@cinevyx/core';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, useT } from '../i18n';
import { useProject, useStore } from '../store';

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

function ClipSettings() {
  const t = useT();
  const project = useProject()!;
  const selection = useStore((s) => s.selection);
  const last = useRef<Command | null>(null);
  const hits = selection.map((id) => findClip(project, id)).filter((h): h is NonNullable<typeof h> => !!h);
  if (hits.length === 0) return null;
  const { clip } = hits[0]!;
  const asset = project.assets[clip.assetId];
  const commit = () => {
    if (last.current) controller.commitDraft(last.current, 'history.level');
    last.current = null;
  };
  return (
    <div className="flex flex-col gap-3" data-testid="clip-settings">
      <h3 className="cx-panel-title">{t('insp.clip')}</h3>
      <p className="truncate text-xs font-medium text-text" title={asset?.name}>{asset?.name}</p>
      {hits.length > 1 && <p className="text-[11px] text-muted">{t('insp.multi', { n: hits.length })}</p>}
      <div>
        <Row label={t('insp.start')}>{toTimecode(clip.start, project.frameRate)}</Row>
        <Row label={t('insp.duration')}>{toTimecode(clip.duration, project.frameRate)}</Row>
        <Row label={t('insp.source')}>{toSeconds(clip.sourceIn).toFixed(2)} s</Row>
      </div>
      {hits.map(({ clip: c, track: tr }) => (
        <Field key={c.id} label={`${t(tr.kind === 'video' ? 'insp.opacity' : 'insp.volume')} · ${tr.name} · ${Math.round(c.level * 100)}%`}>
          <input
            type="range"
            className="cx-range"
            data-testid={`level-${tr.kind}`}
            min={0}
            max={tr.kind === 'video' ? 100 : 200}
            value={Math.round(c.level * 100)}
            onChange={(e) => {
              last.current = { type: 'setClip', clipId: c.id, level: Number(e.target.value) / 100 };
              controller.setDraft(last.current);
            }}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
        </Field>
      )).slice(0, 4)}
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
