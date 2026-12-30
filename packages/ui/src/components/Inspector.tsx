import { type AnimProp, BLEND_MODES, type BlendMode, type Clip, type Command, EASES, type Ease, clipKeyTimes, easeAt, type EffectInstance, type MediaClip, type Rational, type TextClip, type TextProps, clamp, clipEnd, div, evalAnim, findClip, hasKeys, keyAt, rat, sub, toSeconds, toTimecode } from '@cinevyx/core';
import { FONT_FAMILIES, type ParamDef } from '@cinevyx/engine';
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, useT } from '../i18n';
import { useProject, useStore, useTime } from '../store';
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

function Field({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return (
    <label className={`flex flex-col gap-1 text-[11px] font-medium text-muted ${grow ? 'min-w-0 flex-1' : ''}`}>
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
  const last = useRef<Command | null>(null);
  const { clip, prop } = props;
  const anim = prop === 'volume' ? (clip.kind === 'media' ? clip.volume : null) : clip.transform[prop];
  // Without keyframes the value is the same at every time, so the slider need not follow the playhead.
  const time = useTime(!!anim && hasKeys(anim));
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
      <Field grow label={`${props.label} · ${props.show(value)}`}>
        <input
          type="range"
          className="cx-range"
          data-testid={`prop-${prop}`}
          min={props.min}
          max={props.max}
          step={props.step}
          value={value * k}
          onChange={(e) => {
            last.current = { type: 'setProp', clipId: clip.id, prop, value: Number(e.target.value) / k, at: controller.propTime(clip.id), key: useStore.getState().autoKey || undefined };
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
      {clip.caption && clip.words && (
        <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted">
          {t('insp.highlight')}
          <input type="color" data-testid="highlight" className="cx-color" value={tx.highlight || '#ffe14a'} onChange={(e) => live({ highlight: e.target.value })} onBlur={commit} />
        </label>
      )}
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

/** One number setting of an effect, with a keyframe toggle. */
function FxSlider({ clip, fx, param }: { clip: Clip; fx: EffectInstance; param: ParamDef }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const last = useRef<Command | null>(null);
  const anim = fx.values[param.id] ?? { v: Number(param.default) };
  const time = useTime(hasKeys(anim));
  const rel = sub(clamp(time, clip.start, clipEnd(clip)), clip.start);
  const value = evalAnim(anim, rel);
  const commit = () => {
    if (last.current) controller.commitDraft(last.current, 'history.effect-change');
    last.current = null;
  };
  const step = param.step ?? 0.01;
  const shown = step >= 1 ? String(Math.round(value)) : value.toFixed(step < 0.01 ? 3 : 2);
  return (
    <div className="flex items-end gap-1">
      <Field grow label={`${param.label[lang]} · ${shown}`}>
        <input
          type="range"
          className="cx-range"
          data-testid={`fx-param-${param.id}`}
          min={param.min ?? 0}
          max={param.max ?? 1}
          step={step}
          value={value}
          onChange={(e) => {
            last.current = { type: 'setEffectValue', clipId: clip.id, effectId: fx.id, param: param.id, value: Number(e.target.value), at: controller.propTime(clip.id), key: useStore.getState().autoKey || undefined };
            controller.setDraft(last.current);
          }}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
      </Field>
      <IconButton
        icon={keyAt(anim, rel) ? 'key' : 'keyOff'}
        size={14}
        label={t('insp.key')}
        active={hasKeys(anim)}
        onClick={() => controller.edit({ type: 'toggleEffectKey', clipId: clip.id, effectId: fx.id, param: param.id, at: controller.propTime(clip.id), fallback: Number(param.default) }, 'history.keyframe')}
      />
    </div>
  );
}

/** The clip's effects in order, each with its settings, and its incoming transition. */
function FxStack({ clip }: { clip: Clip }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const project = useProject()!;
  const lastColor = useRef<Command | null>(null);
  const commitColor = () => {
    if (lastColor.current) controller.commitDraft(lastColor.current, 'history.effect-change');
    lastColor.current = null;
  };
  const tr = clip.transitionIn;
  const trDef = tr ? controller.fxDef(tr.type) : undefined;
  const fps = project.frameRate.n / project.frameRate.d;
  if (clip.effects.length === 0 && !tr) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="fx-stack">
      {tr && (
        <div className="rounded-lg border border-line bg-surface-2 p-2" data-testid="transition-settings">
          <div className="flex items-center gap-1">
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{t('fx.transition')}: {trDef?.name[lang] ?? tr.type}</span>
            <IconButton icon="trash" size={14} label={t('fx.remove')} onClick={() => controller.edit({ type: 'setTransition', clipId: clip.id, transition: null }, 'history.effect-remove')} />
          </div>
          <Field label={`${t('fx.length')} · ${toSeconds(tr.duration).toFixed(2)} s`}>
            <input
              type="range"
              className="cx-range"
              data-testid="transition-length"
              min={2}
              max={Math.round(fps * 3)}
              step={1}
              value={Math.round(toSeconds(tr.duration) * fps)}
              onChange={(e) => controller.edit({ type: 'setTransition', clipId: clip.id, transition: { type: tr.type, duration: div(rat(Number(e.target.value)), project.frameRate) } }, 'history.effect-change')}
            />
          </Field>
        </div>
      )}
      {clip.effects.length > 0 && <h3 className="cx-panel-title">{t('fx.stack')}</h3>}
      {clip.effects.map((fx, i) => {
        const def = controller.fxDef(fx.type);
        return (
          <details key={fx.id} open={i === clip.effects.length - 1} className="rounded-lg border border-line bg-surface-2" data-testid="fx-item">
            <summary className="flex cursor-pointer select-none items-center gap-0.5 px-2 py-1">
              <input
                type="checkbox"
                className="mr-1 h-4 w-4 accent-accent"
                aria-label={t('fx.on')}
                title={t('fx.on')}
                checked={fx.enabled}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => controller.edit({ type: 'setEffect', clipId: clip.id, effectId: fx.id, enabled: e.target.checked }, 'history.effect-change')}
              />
              <span className={`min-w-0 flex-1 truncate text-xs font-medium ${fx.enabled ? '' : 'text-muted line-through'}`}>{def?.name[lang] ?? t('fx.missing')}</span>
              <IconButton icon="up" size={14} label={t('fx.up')} disabled={i === 0} onClick={() => controller.edit({ type: 'moveEffect', clipId: clip.id, effectId: fx.id, toIndex: i - 1 }, 'history.effect-change')} />
              <IconButton icon="down" size={14} label={t('fx.down')} disabled={i === clip.effects.length - 1} onClick={() => controller.edit({ type: 'moveEffect', clipId: clip.id, effectId: fx.id, toIndex: i + 1 }, 'history.effect-change')} />
              <IconButton icon="trash" size={14} testId="fx-remove" label={t('fx.remove')} onClick={() => controller.edit({ type: 'removeEffect', clipId: clip.id, effectId: fx.id }, 'history.effect-remove')} />
            </summary>
            {def && def.params.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-line p-2">
                {def.params.map((p) =>
                  p.type === 'float' ? (
                    <FxSlider key={p.id} clip={clip} fx={fx} param={p} />
                  ) : p.type === 'bool' ? (
                    <label key={p.id} className="flex items-center gap-2 text-xs text-text">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-accent"
                        checked={(fx.values[p.id]?.v ?? Number(p.default)) > 0.5}
                        onChange={(e) => controller.edit({ type: 'setEffectValue', clipId: clip.id, effectId: fx.id, param: p.id, value: e.target.checked ? 1 : 0, at: clip.start }, 'history.effect-change')}
                      />
                      {p.label[lang]}
                    </label>
                  ) : (
                    <label key={p.id} className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted">
                      {p.label[lang]}
                      <input
                        type="color"
                        className="cx-color"
                        value={fx.colors[p.id] ?? String(p.default)}
                        onChange={(e) => {
                          lastColor.current = { type: 'setEffect', clipId: clip.id, effectId: fx.id, colors: { [p.id]: e.target.value } };
                          controller.setDraft(lastColor.current);
                        }}
                        onBlur={commitColor}
                      />
                    </label>
                  ),
                )}
              </div>
            )}
          </details>
        );
      })}
    </div>
  );
}

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

/** Speed, direction and blend mode of a picture or sound clip. */
function SpeedSettings({ clip }: { clip: MediaClip }) {
  const t = useT();
  const rate = toSeconds(clip.speed);
  const [drag, setDrag] = useState<number | null>(null);
  useEffect(() => setDrag(null), [clip.speed]);
  // The slider is logarithmic: equal distances for halving and doubling.
  const toRational = (x: number): Rational => rat(Math.max(10, Math.min(10000, Math.round(x * 100))), 100);
  const shown = drag ?? rate;
  return (
    <div className="flex flex-col gap-2" data-testid="speed-settings">
      <h3 className="cx-panel-title">{t('insp.speed')}</h3>
      <Field label={`${t('insp.speed')} · ${Number(shown.toFixed(2))}x`}>
        <input
          type="range"
          className="cx-range"
          data-testid="speed-slider"
          min={Math.log(0.1)}
          max={Math.log(100)}
          step={0.01}
          value={Math.log(shown)}
          onChange={(e) => setDrag(Math.exp(Number(e.target.value)))}
          onPointerUp={() => drag !== null && controller.setSpeed(clip.id, toRational(drag))}
          onKeyUp={() => drag !== null && controller.setSpeed(clip.id, toRational(drag))}
        />
      </Field>
      <div className="grid grid-cols-6 gap-1">
        {SPEEDS.map((s) => (
          <button key={s} type="button" data-testid={`speed-${s}`} className={`cx-chip px-0 ${Math.abs(rate - s) < 0.001 ? 'cx-chip-on' : ''}`} onClick={() => controller.setSpeed(clip.id, toRational(s))}>
            {s}x
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs text-text">
        <input type="checkbox" data-testid="reverse" className="h-4 w-4 accent-accent" checked={clip.reverse} onChange={(e) => controller.setSpeed(clip.id, clip.speed, e.target.checked)} />
        {t('insp.reverse')}
      </label>
      {clip.reverse && <p className="text-[11px] text-muted">{t('insp.reverseNote')}</p>}
    </div>
  );
}

const EASE_NAMES = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'overshoot', 'anticipate', 'hold'] as const;

/** Curve editor for a keyframe's easing: time runs left to right, the value bottom to top; drag the two handles. */
function BezierEditor({ ease, onLive, onCommit }: { ease: readonly [number, number, number, number]; onLive: (e: [number, number, number, number]) => void; onCommit: () => void }) {
  const W = 200;
  const H = 150;
  const PAD = 12;
  // The value axis shows -0.5 to 1.5, so overshoot and pull-back fit.
  const px = (x: number) => PAD + x * (W - 2 * PAD);
  const py = (y: number) => PAD + ((1.5 - y) / 2) * (H - 2 * PAD);
  const [x1, y1, x2, y2] = ease;
  const drag = (which: 0 | 1) => (e: ReactPointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    const dot = e.currentTarget;
    const svg = dot.ownerSVGElement!;
    dot.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, ((ev.clientX - r.left) / r.width * W - PAD) / (W - 2 * PAD)));
      const y = Math.min(1.5, Math.max(-0.5, 1.5 - (((ev.clientY - r.top) / r.height * H - PAD) / (H - 2 * PAD)) * 2));
      const round = (v: number) => Math.round(v * 100) / 100;
      onLive(which === 0 ? [round(x), round(y), x2, y2] : [x1, y1, round(x), round(y)]);
    };
    const up = () => {
      dot.removeEventListener('pointermove', move);
      dot.removeEventListener('pointerup', up);
      onCommit();
    };
    dot.addEventListener('pointermove', move);
    dot.addEventListener('pointerup', up);
  };
  return (
    <svg data-testid="bezier" viewBox={`0 0 ${W} ${H}`} className="w-full touch-none rounded-lg border border-line bg-bg">
      <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(0)} stroke="var(--color-line)" />
      <line x1={px(0)} y1={py(1)} x2={px(1)} y2={py(1)} stroke="var(--color-line)" />
      <line x1={px(0)} y1={py(0)} x2={px(x1)} y2={py(y1)} stroke="var(--color-muted)" strokeDasharray="3 3" />
      <line x1={px(1)} y1={py(1)} x2={px(x2)} y2={py(y2)} stroke="var(--color-muted)" strokeDasharray="3 3" />
      <path d={`M ${px(0)} ${py(0)} C ${px(x1)} ${py(y1)}, ${px(x2)} ${py(y2)}, ${px(1)} ${py(1)}`} fill="none" stroke="var(--color-accent-strong)" strokeWidth="2.5" />
      <circle data-testid="bezier-h1" cx={px(x1)} cy={py(y1)} r="7" fill="var(--color-warn)" className="cursor-grab" onPointerDown={drag(0)} />
      <circle data-testid="bezier-h2" cx={px(x2)} cy={py(y2)} r="7" fill="var(--color-ok)" className="cursor-grab" onPointerDown={drag(1)} />
    </svg>
  );
}

/** Keyframe navigation, removal and easing for the selected clip, plus the auto-keyframe switch. */
function KeyframePanel({ clip }: { clip: Clip }) {
  const t = useT();
  const autoKey = useStore((s) => s.autoKey);
  const last = useRef<Command | null>(null);
  const keys = clipKeyTimes(clip);
  const time = useTime(keys.length > 0);
  const index = keys.findIndex((k) => k.n === time.n && k.d === time.d);
  const ease = index >= 0 ? easeAt(clip, sub(time, clip.start)) : null;
  const setEase = (e: Ease) => controller.edit({ type: 'setKeysEase', clipId: clip.id, at: time, ease: e }, 'history.key-ease');
  const isLast = index === keys.length - 1;
  return (
    <div className="flex flex-col gap-2" data-testid="keyframe-panel">
      <h3 className="cx-panel-title">{t('key.title')}</h3>
      <label className="flex items-center gap-2 text-xs text-text">
        <input type="checkbox" data-testid="auto-key" className="h-4 w-4 accent-accent" checked={autoKey} onChange={(e) => useStore.setState({ autoKey: e.target.checked })} />
        {t('key.auto')}
      </label>
      {keys.length === 0 ? (
        <p className="text-[11px] text-muted">{t('key.none')}</p>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <IconButton icon="prev" size={15} testId="key-prev" label={t('key.prev')} onClick={() => controller.keyNav(-1)} />
            <span data-testid="key-status" className="min-w-0 flex-1 truncate text-center text-xs text-text">
              {index >= 0 ? t('key.here', { i: index + 1, n: keys.length }) : t('key.count', { n: keys.length })}
            </span>
            <IconButton icon="next" size={15} testId="key-next" label={t('key.next')} onClick={() => controller.keyNav(1)} />
            <IconButton icon="trash" size={15} testId="key-delete" label={t('key.delete')} disabled={index < 0} onClick={() => controller.edit({ type: 'removeKeysAt', clipId: clip.id, at: time }, 'history.key-delete')} />
          </div>
          {index >= 0 && !isLast && (
            <>
              <p className="text-[11px] font-medium text-muted">{t('key.ease')}</p>
              <div className="grid grid-cols-4 gap-1">
                {EASE_NAMES.map((name) => (
                  <button key={name} type="button" data-testid={`ease-${name}`} className={`cx-chip px-0 text-[10px] ${JSON.stringify(ease) === JSON.stringify(EASES[name]) ? 'cx-chip-on' : ''}`} onClick={() => setEase(EASES[name])}>
                    {t(`ease.${name}`)}
                  </button>
                ))}
              </div>
              {Array.isArray(ease) && (
                <>
                  <BezierEditor
                    ease={ease as readonly [number, number, number, number]}
                    onLive={(e) => {
                      last.current = { type: 'setKeysEase', clipId: clip.id, at: time, ease: e };
                      controller.setDraft(last.current);
                    }}
                    onCommit={() => {
                      if (last.current) controller.commitDraft(last.current, 'history.key-ease');
                      last.current = null;
                    }}
                  />
                  <p className="text-[11px] text-muted">{t('ease.custom')}</p>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

const EQ_PRESETS: { key: 'flat' | 'voice' | 'warm' | 'bright' | 'phone'; low: number; mid: number; high: number }[] = [
  { key: 'flat', low: 0, mid: 0, high: 0 },
  { key: 'voice', low: -4, mid: 3, high: 4 },
  { key: 'warm', low: 5, mid: 0, high: -3 },
  { key: 'bright', low: -2, mid: 1, high: 6 },
  { key: 'phone', low: -12, mid: 8, high: -12 },
];

/** Fades, tone, dynamics and loudness of a sound clip. */
function AudioSettingsPanel({ clip, trackName }: { clip: MediaClip; trackName: string }) {
  const t = useT();
  const project = useProject()!;
  const busy = useStore((s) => s.busy);
  const last = useRef<Command | null>(null);
  const a = clip.audio;
  const fps = project.frameRate.n / project.frameRate.d;
  const live = (audio: Partial<MediaClip['audio']>) => {
    last.current = { type: 'setAudio', clipId: clip.id, audio };
    controller.setDraft(last.current);
  };
  const commit = () => {
    if (last.current) controller.commitDraft(last.current, 'history.audio');
    last.current = null;
  };
  const now = (audio: Partial<MediaClip['audio']>) => controller.edit({ type: 'setAudio', clipId: clip.id, audio }, 'history.audio');
  const maxFade = Math.max(1, Math.floor(Math.min(5, toSeconds(clip.duration) / 2) * fps));
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, testId?: string) => (
    <Field label={label}>
      <input type="range" className="cx-range" data-testid={testId} min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </Field>
  );
  const dB = (v: number) => `${v > 0 ? '+' : ''}${v} dB`;
  return (
    <div className="flex flex-col gap-2" data-testid="audio-settings">
      <h3 className="cx-panel-title">{t('audio.title')} · {trackName}</h3>
      <div className="grid grid-cols-2 gap-2">
        {slider(`${t('audio.fadeIn')} · ${toSeconds(a.fadeIn).toFixed(1)} s`, Math.round(toSeconds(a.fadeIn) * fps), 0, maxFade, 1, (v) => live({ fadeIn: div(rat(v), project.frameRate) }), 'fade-in')}
        {slider(`${t('audio.fadeOut')} · ${toSeconds(a.fadeOut).toFixed(1)} s`, Math.round(toSeconds(a.fadeOut) * fps), 0, maxFade, 1, (v) => live({ fadeOut: div(rat(v), project.frameRate) }), 'fade-out')}
      </div>
      <p className="text-[11px] font-medium text-muted">{t('audio.eq')}</p>
      <div className="grid grid-cols-5 gap-1">
        {EQ_PRESETS.map((p) => (
          <button key={p.key} type="button" data-testid={`eq-${p.key}`} className={`cx-chip px-0 text-[10px] ${a.eqLow === p.low && a.eqMid === p.mid && a.eqHigh === p.high ? 'cx-chip-on' : ''}`} onClick={() => now({ eqLow: p.low, eqMid: p.mid, eqHigh: p.high })}>
            {t(`audio.preset.${p.key}`)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {slider(`${t('audio.low')} ${dB(a.eqLow)}`, a.eqLow, -12, 12, 1, (v) => live({ eqLow: v }))}
        {slider(`${t('audio.mid')} ${dB(a.eqMid)}`, a.eqMid, -12, 12, 1, (v) => live({ eqMid: v }))}
        {slider(`${t('audio.high')} ${dB(a.eqHigh)}`, a.eqHigh, -12, 12, 1, (v) => live({ eqHigh: v }))}
      </div>
      <label className="flex items-center gap-2 text-xs text-text">
        <input type="checkbox" data-testid="compressor" className="h-4 w-4 accent-accent" checked={a.compressor} onChange={(e) => now({ compressor: e.target.checked })} />
        {t('audio.compressor')}
      </label>
      {a.compressor && (
        <div className="grid grid-cols-2 gap-2">
          {slider(`${t('audio.threshold')} ${a.compThreshold} dB`, a.compThreshold, -50, -5, 1, (v) => live({ compThreshold: v }))}
          {slider(`${t('audio.ratio')} ${a.compRatio}:1`, a.compRatio, 1.5, 12, 0.5, (v) => live({ compRatio: v }))}
        </div>
      )}
      <label className="flex items-center gap-2 text-xs text-text">
        <input type="checkbox" data-testid="gate" className="h-4 w-4 accent-accent" checked={a.gate} onChange={(e) => now({ gate: e.target.checked })} />
        {t('audio.gate')}
      </label>
      {a.gate && slider(`${t('audio.gateLevel')} ${a.gateThreshold} dB`, a.gateThreshold, -70, -20, 1, (v) => live({ gateThreshold: v }))}
      <button type="button" data-testid="normalise" className="cx-btn-ghost" disabled={busy !== null} onClick={() => void controller.normaliseLoudness(clip.id)}>
        {busy === 'audio.measuring' ? t(busy) : t('audio.normalise')}
      </button>
      <p className="text-[11px] text-muted">{t('audio.limiter')}</p>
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
  const title = first.kind === 'text' ? first.text.content.split('\n')[0] : first.kind === 'adjust' ? t('tl.adjust') : project.assets[first.assetId]?.name;
  const speedClip = hits.map((h) => h.clip).find((c): c is MediaClip => c.kind === 'media' && !c.freeze && project.assets[c.assetId]?.kind !== 'image');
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
      {visual && <FxStack clip={visual.clip} />}
      {visual?.clip.kind === 'adjust' && <PropSlider clip={visual.clip} prop="opacity" label={t('insp.strength')} min={0} max={100} step={1} scale={100} show={pct} />}
      {speedClip && <SpeedSettings clip={speedClip} />}
      {visual && visual.clip.kind !== 'adjust' && (
        <Field label={t('insp.blend')}>
          <select data-testid="blend" className="cx-select" value={visual.clip.blend} onChange={(e) => controller.edit({ type: 'setBlend', clipId: visual.clip.id, blend: e.target.value as BlendMode }, 'history.blend')}>
            {BLEND_MODES.map((m) => (
              <option key={m} value={m}>{t(`blend.${m}`)}</option>
            ))}
          </select>
        </Field>
      )}
      {visual && visual.clip.kind !== 'adjust' && (
        <div className="flex flex-col gap-2">
          <h3 className="cx-panel-title">{t('insp.transform')}</h3>
          <PropSlider clip={visual.clip} prop="x" label={t('insp.x')} min={-100} max={100} step={0.5} scale={100} show={(v) => `${Math.round(v * 100)}`} />
          <PropSlider clip={visual.clip} prop="y" label={t('insp.y')} min={-100} max={100} step={0.5} scale={100} show={(v) => `${Math.round(-v * 100)}`} />
          <PropSlider clip={visual.clip} prop="scale" label={t('insp.scale')} min={5} max={400} step={1} scale={100} show={pct} />
          <PropSlider clip={visual.clip} prop="rotation" label={t('insp.rotation')} min={-180} max={180} step={1} show={(v) => `${Math.round(v)}°`} />
          <PropSlider clip={visual.clip} prop="opacity" label={t('insp.opacity')} min={0} max={100} step={1} scale={100} show={pct} />
        </div>
      )}
      <KeyframePanel clip={(visual ?? hits[0]!).clip} />
      {audible.slice(0, 2).map(({ clip, track }) => (
        <div key={clip.id} className="flex flex-col gap-3">
          <PropSlider clip={clip} prop="volume" label={`${t('insp.volume')} · ${track.name}`} min={0} max={400} step={1} scale={100} show={pct} />
          {clip.kind === 'media' && !clip.reverse && !clip.freeze && <AudioSettingsPanel clip={clip} trackName={track.name} />}
        </div>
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
