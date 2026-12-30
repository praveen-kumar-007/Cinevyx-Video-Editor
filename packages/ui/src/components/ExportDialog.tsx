import { projectDuration, toSeconds } from '@cinevyx/core';
import { useEffect, useState } from 'react';
import { type ExportChoice, FORMATS, controller } from '../controller';
import { type MessageKey, useT } from '../i18n';
import { useProject, useStore } from '../store';
import { IconButton } from './Icon';

interface Preset {
  id: 'youtube' | 'reels' | 'facebook' | 'custom';
  label: MessageKey;
  shortSide: number | null;
  quality: number;
  /** Canvas shape the preset is meant for. */
  wants: 'wide' | 'tall' | null;
}

const PRESETS: Preset[] = [
  { id: 'youtube', label: 'export.preset.youtube', shortSide: 1080, quality: 1.5, wants: 'wide' },
  { id: 'reels', label: 'export.preset.reels', shortSide: 1080, quality: 1.25, wants: 'tall' },
  { id: 'facebook', label: 'export.preset.facebook', shortSide: 720, quality: 1, wants: null },
  { id: 'custom', label: 'export.preset.custom', shortSide: null, quality: 1, wants: null },
];

const SIZES = [8640, 4320, 2160, 1440, 1080, 720, 480];
const SIZE_NAME: Record<number, string> = { 8640: '16K', 4320: '8K', 2160: '4K' };

export function formatBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(2)} GB`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function ExportDialog() {
  const t = useT();
  const project = useProject();
  const caps = useStore((s) => s.caps);
  const st = useStore((s) => s.exportState);
  const canMp4 = !!caps?.encode.avc;
  const canWebm = !!caps?.encode.vp9;
  const [presetId, setPresetId] = useState<Preset['id']>('youtube');
  const [shortSide, setShortSide] = useState<number | null>(null);
  const [quality, setQuality] = useState(1);
  const [format, setFormat] = useState<ExportChoice['format'] | null>(null);
  const running = st.phase === 'running';
  const close = () => {
    if (!running) useStore.setState({ exportOpen: false });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!project || !caps) return null;
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const chosenFormat: ExportChoice['format'] | null = format ?? (canMp4 ? 'mp4-avc' : canWebm ? 'webm-vp9' : null);
  const canvasShort = Math.min(project.canvas.width, project.canvas.height);
  // Never upscale: a preset asking for more than the canvas has uses the canvas size.
  const canvasLong = Math.max(project.canvas.width, project.canvas.height);
  // What this device can really produce in the chosen format: limited by its encoder and by the largest picture its graphics hardware holds.
  const encoderMax = chosenFormat ? caps.maxEncode[FORMATS[chosenFormat].codec] : 0;
  const fits = (short: number) => short <= encoderMax && (short * canvasLong) / canvasShort <= caps.maxTexture;
  const sizes = SIZES.filter((h) => h !== canvasShort && fits(h));
  // Presets never enlarge the picture; a custom size may.
  const wantShort = presetId === 'custom' ? (shortSide && fits(shortSide) ? shortSide : null) : preset.shortSide && preset.shortSide < canvasShort ? preset.shortSide : null;
  const choice: ExportChoice | null = chosenFormat ? { format: chosenFormat, shortSide: wantShort, quality: presetId === 'custom' ? quality : preset.quality } : null;
  const outShort = wantShort ?? canvasShort;
  const settings = choice ? controller.buildSettings(choice) : null;
  const durationSec = toSeconds(projectDuration(project));
  const shape = project.canvas.width > project.canvas.height ? 'wide' : project.canvas.width < project.canvas.height ? 'tall' : 'square';
  const ratio = (w: number, h: number) => (w === h ? '1:1' : w * 9 === h * 16 ? '16:9' : w * 16 === h * 9 ? '9:16' : w * 5 === h * 4 ? '4:5' : `${w}×${h}`);

  return (
    <div className="cx-overlay fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label={t('export.title')} data-testid="export-dialog" className="max-h-full w-full overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 shadow-2xl sm:max-w-md sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-text">{t('export.title')}</h2>
          <IconButton icon="close" label={t('common.close')} disabled={running} onClick={close} />
        </div>

        {!chosenFormat || !settings ? (
          <p className="text-sm text-warn">{t('export.none')}</p>
        ) : running ? (
          <div role="status">
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${st.total ? (st.frame / st.total) * 100 : 0}%` }} />
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <span data-testid="export-progress" className="text-sm tabular-nums text-muted">{t('export.progress', { a: st.frame, b: st.total || '…' })}</span>
              <button type="button" data-testid="export-cancel" className="cx-btn-ghost" onClick={() => controller.cancelExport()}>{t('common.cancel')}</button>
            </div>
          </div>
        ) : st.phase === 'done' ? (
          <div data-testid="export-done">
            <p className="text-sm font-medium text-ok">{t('export.done')}</p>
            <p className="mt-1 text-xs text-muted">
              {t('export.stats', {
                frames: st.result.frames,
                size: formatBytes(st.result.bytes),
                time: (st.result.elapsedMs / 1000).toFixed(1),
                speed: (durationSec / Math.max(0.001, st.result.elapsedMs / 1000)).toFixed(1),
              })}
            </p>
            {st.probe && (
              <p data-testid="probe" className="mt-1 text-xs text-muted">
                {t('export.probe', { tool: st.probe.tool })}: {st.probe.streams.map((s) => (s.type === 'video' ? `${s.codec} ${s.width}×${s.height} ${s.frameRate ?? ''}` : `${s.codec} ${s.sampleRate} Hz`)).join(', ')}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {st.delivered ? (
                <p className="mr-auto text-sm text-text">{st.delivered === 'saved' ? t('export.saved') : t('export.delivered')}</p>
              ) : (
                <button type="button" className="cx-btn-primary" onClick={() => void controller.deliver()}>
                  {caps.platform === 'android' ? t('export.share') : t('export.download')}
                </button>
              )}
              <button type="button" className="cx-btn-ghost" onClick={() => useStore.setState({ exportState: { phase: 'idle' } })}>{t('export.again')}</button>
            </div>
          </div>
        ) : (
          <>
            <p className="mb-1 text-[11px] font-medium text-muted">{t('export.preset')}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" data-testid={`preset-${p.id}`} className={`cx-chip justify-start px-3 py-2 text-left ${presetId === p.id ? 'cx-chip-on' : ''}`} onClick={() => setPresetId(p.id)}>
                  {t(p.label)}
                </button>
              ))}
            </div>
            {preset.wants && shape !== preset.wants && (
              <p className="mt-2 rounded-lg border border-warn/40 bg-warn/10 p-2 text-xs text-text">
                {t('export.shapeHint', { want: preset.wants === 'wide' ? '16:9' : '9:16', have: ratio(project.canvas.width, project.canvas.height) })}
              </p>
            )}
            {presetId === 'custom' && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
                  {t('export.size')}
                  <select className="cx-select" data-testid="export-size" value={shortSide ?? ''} onChange={(e) => setShortSide(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">{t('export.canvasSize')} ({canvasShort}p)</option>
                    {sizes.map((h) => (
                      <option key={h} value={h}>{SIZE_NAME[h] ? `${SIZE_NAME[h]} (${h}p)` : `${h}p`}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
                  {t('export.quality')}
                  <select className="cx-select" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
                    <option value={1}>{t('export.quality.standard')}</option>
                    <option value={1.6}>{t('export.quality.high')}</option>
                  </select>
                </label>
              </div>
            )}
            <label className="mt-3 flex flex-col gap-1 text-[11px] font-medium text-muted">
              {t('export.format')}
              <select className="cx-select" data-testid="export-format" value={chosenFormat} onChange={(e) => setFormat(e.target.value as ExportChoice['format'])}>
                {canMp4 && <option value="mp4-avc">MP4 (H.264)</option>}
                {canWebm && <option value="webm-vp9">WebM (VP9)</option>}
                {caps.encode.av1 && <option value="mp4-av1">MP4 (AV1)</option>}
                {caps.encode.av1 && <option value="webm-av1">WebM (AV1)</option>}
                {caps.encode.aac && <option value="m4a-aac">{t('export.audioOnly')} (M4A)</option>}
                <option value="wav-pcm">{t('export.audioOnly')} (WAV)</option>
              </select>
            </label>
            <p data-testid="export-summary" className="mt-3 text-xs text-muted">
              {(chosenFormat === 'm4a-aac' || chosenFormat === 'wav-pcm') ? t('export.audioOnly') : t('export.summary', {
                w: settings.width,
                h: settings.height,
                fps: Number((project.frameRate.n / project.frameRate.d).toFixed(2)),
                mb: Math.max(1, Math.round(((settings.videoBitrate + settings.audioBitrate) * durationSec) / 8 / 1e6)),
              })}
            </p>
            {presetId === 'custom' && chosenFormat && FORMATS[chosenFormat].container !== 'm4a' && FORMATS[chosenFormat].container !== 'wav' && (
              <>
                {outShort > 2160 && <p data-testid="export-huge" className="mt-2 rounded-lg border border-warn/40 bg-warn/10 p-2 text-xs text-text">{t('export.huge')}</p>}
                {outShort > canvasShort && <p className="mt-2 text-xs text-muted">{t('export.upscale', { p: canvasShort })}</p>}
                {encoderMax < 8640 && <p className="mt-2 text-xs text-muted">{t('export.sizeLimit', { p: Math.max(0, ...SIZES.filter(fits), fits(canvasShort) ? canvasShort : 0) })}</p>}
              </>
            )}
            {st.phase === 'cancelled' && <p className="mt-2 text-xs text-muted">{t('export.cancelled')}</p>}
            <button type="button" data-testid="export-start" className="cx-btn-primary mt-4 w-full" disabled={durationSec === 0} onClick={() => choice && void controller.export(choice)}>
              {t('export.start')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
