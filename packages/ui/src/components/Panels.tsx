import { toSeconds } from '@cinevyx/core';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { type ExportChoice, controller } from '../controller';
import { useT } from '../i18n';
import { useStore } from '../store';

function Card({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="rounded-xl border border-line bg-surface p-4">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-text">{children}</span>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(2)} GB`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function ClipPanel() {
  const t = useT();
  const media = useStore((s) => s.media);
  if (!media) return null;
  const fps = media.video ? media.video.frameRate.n / media.video.frameRate.d : 0;
  return (
    <Card title={t('info.title')} testId="clip-panel">
      <p className="mb-2 truncate text-sm font-medium text-text" title={media.name}>{media.name}</p>
      <Row label={t('info.duration')}>{toSeconds(media.duration).toFixed(2)} s</Row>
      {media.video && (
        <Row label={t('info.video')}>
          {media.video.width}×{media.video.height}, {Number(fps.toFixed(3))} fps, {media.video.codec.toUpperCase()}
        </Row>
      )}
      <Row label={t('info.audio')}>
        {media.audio ? `${media.audio.codec.toUpperCase()}, ${media.audio.sampleRate} Hz, ${media.audio.channels} ch` : t('info.noAudio')}
      </Row>
      <Row label={t('info.size')}>{formatBytes(media.sizeBytes)}</Row>
    </Card>
  );
}

export function DevicePanel() {
  const t = useT();
  const caps = useStore((s) => s.caps);
  const backend = useStore((s) => s.backend);
  const db = useStore((s) => s.db);
  if (!caps) return null;
  const codecs = [caps.encode.avc && 'H.264', caps.encode.hevc && 'HEVC', caps.encode.vp9 && 'VP9', caps.encode.av1 && 'AV1'].filter(Boolean).join(', ');
  return (
    <Card title={t('device.title')} testId="device-panel">
      <Row label={t('device.renderer')}>
        <span data-testid="backend">{backend === 'webgpu' ? 'WebGPU' : backend === 'webgl2' ? 'WebGL2' : '-'}</span>
      </Row>
      {caps.gpuName && <Row label={t('device.gpu')}>{caps.gpuName}</Row>}
      <Row label={t('device.codecs')}>{codecs || '-'}</Row>
      <Row label={t('device.storage')}>
        <span data-testid="db">{db ? t(db.persistent ? 'device.dbDisk' : 'device.dbMemory', { v: db.version }) : '…'}</span>
      </Row>
      <Row label={t('device.native')}>{caps.nativeExport ? t('device.yes') : t('device.no')}</Row>
      <p className="mt-2 text-xs text-muted">
        {t('device.cores', { n: caps.cores })}
        {db ? ` · ${t('device.exports', { n: db.exportCount })}` : ''}
      </p>
    </Card>
  );
}

const HEIGHTS = [2160, 1080, 720, 480] as const;

export function ExportPanel() {
  const t = useT();
  const media = useStore((s) => s.media);
  const caps = useStore((s) => s.caps);
  const st = useStore((s) => s.exportState);
  const canMp4 = !!caps?.encode.avc;
  const canWebm = !!caps?.encode.vp9;
  const [shortSide, setShortSide] = useState<number | null>(null);
  const [format, setFormat] = useState<ExportChoice['format'] | null>(null);
  if (!media?.video || !caps) return null;
  const chosen: ExportChoice['format'] | null = format ?? (canMp4 ? 'mp4-avc' : canWebm ? 'webm-vp9' : null);
  const srcShort = Math.min(media.video.width, media.video.height);

  return (
    <Card title={t('export.title')} testId="export-panel">
      {!chosen ? (
        <p className="text-sm text-warn">{t('export.none')}</p>
      ) : st.phase === 'running' ? (
        <div role="status">
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${st.total ? (st.frame / st.total) * 100 : 0}%` }} />
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span data-testid="export-progress" className="text-sm tabular-nums text-muted">
              {t('export.progress', { a: st.frame, b: st.total || '…' })}
            </span>
            <button type="button" data-testid="export-cancel" className="cx-btn-ghost" onClick={() => controller.cancelExport()}>
              {t('export.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t('export.size')}
              <select className="cx-select" value={shortSide ?? ''} onChange={(e) => setShortSide(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{t('export.source')} ({srcShort}p)</option>
                {HEIGHTS.filter((h) => h < srcShort).map((h) => (
                  <option key={h} value={h}>{h}p</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t('export.format')}
              <select className="cx-select" value={chosen} onChange={(e) => setFormat(e.target.value as ExportChoice['format'])}>
                {canMp4 && <option value="mp4-avc">MP4 (H.264)</option>}
                {canWebm && <option value="webm-vp9">WebM (VP9)</option>}
              </select>
            </label>
          </div>
          <button type="button" data-testid="export-start" className="cx-btn-primary mt-4 w-full" onClick={() => void controller.export({ shortSide, format: chosen })}>
            {t('export.start')}
          </button>
          {st.phase === 'cancelled' && <p className="mt-3 text-sm text-muted">{t('export.cancelled')}</p>}
          {st.phase === 'done' && (
            <div data-testid="export-done" className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
              <p className="text-sm font-medium text-ok">{t('export.done')}</p>
              <p className="mt-1 text-xs text-muted">
                {t('export.stats', {
                  frames: st.result.frames,
                  size: formatBytes(st.result.bytes),
                  time: (st.result.elapsedMs / 1000).toFixed(1),
                  speed: (toSeconds(media.duration) / Math.max(0.001, st.result.elapsedMs / 1000)).toFixed(1),
                })}
              </p>
              {st.probe && (
                <p data-testid="probe" className="mt-1 text-xs text-muted">
                  {t('export.probe', { tool: st.probe.tool })}: {st.probe.streams.map((s) => (s.type === 'video' ? `${s.codec} ${s.width}×${s.height} ${s.frameRate ?? ''}` : `${s.codec} ${s.sampleRate} Hz`)).join(', ')}
                </p>
              )}
              {st.delivered ? (
                <p className="mt-2 text-xs text-text">{st.delivered === 'saved' ? t('export.saved') : t('export.delivered')}</p>
              ) : (
                <button type="button" className="cx-btn-ghost mt-2" onClick={() => void controller.deliver()}>
                  {caps.platform === 'android' ? t('export.share') : t('export.download')}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}
