import { STT_LANGUAGES, STT_MODELS, type SttModel } from '@cinevyx/ai';
import { transcriptWords } from '@cinevyx/core';
import { useMemo, useRef, useState } from 'react';
import { controller } from '../controller';
import { useT } from '../i18n';
import { useProject, useStore } from '../store';
import { Icon } from './Icon';

/** The words of the captions as running text. Pressing words selects them; the selection can be cut out of the video. */
function Transcript() {
  const t = useT();
  const project = useProject();
  const words = useMemo(() => (project ? transcriptWords(project) : []), [project]);
  // The word under the playhead, so the list is drawn again only when that word changes.
  const current = useStore((s) => { const now = s.time.n / s.time.d; return words.findIndex((w) => now >= w.start && now < w.end); });
  const [sel, setSel] = useState<[number, number] | null>(null);
  if (words.length === 0) return <p className="mt-1 text-xs text-muted">{t('transcript.empty')}</p>;
  const lo = sel ? Math.min(sel[0], sel[1]) : -1;
  const hi = sel ? Math.max(sel[0], sel[1]) : -1;
  return (
    <div data-testid="transcript">
      <p className="mt-1 text-[11px] text-muted">{t('transcript.body')}</p>
      <p className="mt-2 select-none rounded-lg border border-line bg-surface-2 p-2 text-sm leading-7" lang="hi">
        {words.map((w, i) => (
          <button
            key={`${w.clipId}-${i}`}
            type="button"
            data-testid="word"
            className={`mr-1 rounded px-1 ${i >= lo && i <= hi ? 'bg-danger/40 text-text line-through' : i === current ? 'bg-accent/30' : 'hover:bg-line'}`}
            onClick={(e) => {
              controller.seekSeconds(w.start);
              setSel(e.shiftKey && sel ? [sel[0], i] : [i, i]);
            }}
          >
            {w.text}
          </button>
        ))}
      </p>
      {sel && (
        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            data-testid="remove-words"
            className="cx-btn-danger flex-1"
            onClick={() => {
              controller.removeWords(lo, hi);
              setSel(null);
            }}
          >
            {t('transcript.remove', { n: hi - lo + 1 })}
          </button>
          <button type="button" className="cx-btn-ghost" onClick={() => setSel(null)}>{t('transcript.clear')}</button>
        </div>
      )}
    </div>
  );
}

/** Captions: made from speech on this device, or read from and saved to subtitle files. */
export function CaptionsPanel() {
  const t = useT();
  const job = useStore((s) => s.captionJob);
  const lang = useStore((s) => s.lang);
  const memory = useStore((s) => s.caps?.memoryGb ?? 8);
  const touch = useStore((s) => s.caps?.touch ?? false);
  const singleThread = useStore((s) => s.caps?.crossOriginIsolated === false);
  const [language, setLanguage] = useState<string>(lang === 'hi' ? 'hi' : '');
  // Phones and small machines start on the small-footprint model.
  const [model, setModel] = useState<SttModel['id']>(touch || memory < 8 ? 'base' : 'small');
  const file = useRef<HTMLInputElement>(null);
  const task = useStore((s) => s.busy);
  const [thresholdDb, setThresholdDb] = useState(-40);
  const [minSilence, setMinSilence] = useState(0.5);
  const captioning = job.phase === 'model' || job.phase === 'listening';
  const busy = captioning || task !== null;
  const mb = (n: number) => Math.round(n / 1048576);

  return (
    <section data-testid="captions-panel" className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto bg-surface p-3">
      <div>
        <h2 className="cx-panel-title">{t('captions.title')}</h2>
        <p className="mt-1 text-xs text-muted">{t('captions.body')}</p>
      </div>
      <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
        {t('captions.language')}
        <select data-testid="caption-language" className="cx-select" value={language} disabled={busy} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">{t('captions.auto')}</option>
          {STT_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>{l.name}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
        {t('captions.model')}
        <select data-testid="caption-model" className="cx-select" value={model} disabled={busy} onChange={(e) => setModel(e.target.value as SttModel['id'])}>
          {STT_MODELS.map((m) => (
            <option key={m.id} value={m.id}>{t(`captions.model.${m.id}`, { mb: m.sizeMb })}</option>
          ))}
        </select>
      </label>
      {singleThread && <p data-testid="caption-single-thread" className="text-[11px] text-muted">{t('captions.single-thread')}</p>}
      <p className="text-[11px] text-muted">{t('captions.download')}</p>

      {job.phase === 'model' || job.phase === 'listening' ? (
        <div role="status" data-testid="caption-progress" className="rounded-lg border border-line bg-surface-2 p-3">
          <div className="h-2 overflow-hidden rounded-full bg-bg">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200"
              style={{ width: `${job.phase === 'model' ? (job.total ? (job.loaded / job.total) * 100 : 4) : (job.doneSec / Math.max(0.001, job.totalSec)) * 100}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-muted">
              {job.phase === 'model'
                ? job.total
                  ? t('captions.model-progress', { a: mb(job.loaded), b: mb(job.total) })
                  : t('captions.model-start')
                : t('captions.listening', { a: Math.round(job.doneSec), b: Math.round(job.totalSec) })}
            </span>
            <button type="button" className="cx-btn-ghost" onClick={() => controller.cancelCaptions()}>{t('common.cancel')}</button>
          </div>
        </div>
      ) : (
        <button type="button" data-testid="caption-generate" className="cx-btn-primary" disabled={busy} onClick={() => void controller.generateCaptions({ language: language || null, model })}>
          <Icon name="captions" size={16} />
          {t('captions.generate')}
        </button>
      )}
      {job.phase === 'done' && job.count > 0 && <p data-testid="caption-done" className="text-xs text-ok">{t('captions.done', { n: job.count })}</p>}

      <div className="mt-2 border-t border-line pt-3">
        <h2 className="cx-panel-title">{t('smart.title')}</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
            {t('smart.threshold')} · {thresholdDb} dB
            <input type="range" className="cx-range" min={-60} max={-20} step={1} value={thresholdDb} onChange={(e) => setThresholdDb(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
            {t('smart.min')} · {minSilence.toFixed(1)} s
            <input type="range" className="cx-range" min={0.2} max={3} step={0.1} value={minSilence} onChange={(e) => setMinSilence(Number(e.target.value))} />
          </label>
        </div>
        <button type="button" data-testid="remove-silences" className="cx-btn-ghost mt-2 w-full" disabled={busy} onClick={() => void controller.removeSilences({ thresholdDb, minSilence, padding: 0.12 })}>
          {task ? t(task) : t('smart.silences')}
        </button>
        <button type="button" data-testid="remove-fillers" className="cx-btn-ghost mt-2 w-full" disabled={busy} onClick={() => controller.removeFillers()}>
          {t('smart.fillers')}
        </button>
      </div>

      <div className="mt-2 border-t border-line pt-3">
        <h2 className="cx-panel-title">{t('transcript.title')}</h2>
        <Transcript />
      </div>

      <div className="mt-2 border-t border-line pt-3">
        <h2 className="cx-panel-title">{t('captions.files')}</h2>
        <input
          ref={file}
          type="file"
          accept=".srt,.vtt,.ass,.ssa,text/plain,text/vtt"
          className="hidden"
          data-testid="subtitle-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void controller.importSubtitles(f);
            e.target.value = '';
          }}
        />
        <button type="button" className="cx-btn-ghost mt-2 w-full gap-1.5" onClick={() => file.current?.click()}>
          <Icon name="folder" size={15} />
          {t('captions.import')}
        </button>
        <div className="mt-2 flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted">{t('captions.save')}</span>
          {(['srt', 'vtt', 'ass'] as const).map((f) => (
            <button key={f} type="button" data-testid={`save-${f}`} className="cx-chip flex-1 uppercase" onClick={() => void controller.exportSubtitles(f)}>
              {f}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
