import { STT_LANGUAGES, STT_MODELS, type SttModel } from '@cinevyx/ai';
import { useRef, useState } from 'react';
import { controller } from '../controller';
import { useT } from '../i18n';
import { useStore } from '../store';
import { Icon } from './Icon';

/** Captions: made from speech on this device, or read from and saved to subtitle files. */
export function CaptionsPanel() {
  const t = useT();
  const job = useStore((s) => s.captionJob);
  const lang = useStore((s) => s.lang);
  const memory = useStore((s) => s.caps?.memoryGb ?? 8);
  const touch = useStore((s) => s.caps?.touch ?? false);
  const [language, setLanguage] = useState<string>(lang === 'hi' ? 'hi' : '');
  // Phones and small machines start on the small-footprint model.
  const [model, setModel] = useState<SttModel['id']>(touch || memory < 8 ? 'base' : 'small');
  const file = useRef<HTMLInputElement>(null);
  const busy = job.phase === 'model' || job.phase === 'listening';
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
      <p className="text-[11px] text-muted">{t('captions.download')}</p>

      {busy ? (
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
        <button type="button" data-testid="caption-generate" className="cx-btn-primary" onClick={() => void controller.generateCaptions({ language: language || null, model })}>
          <Icon name="captions" size={16} />
          {t('captions.generate')}
        </button>
      )}
      {job.phase === 'done' && job.count > 0 && <p data-testid="caption-done" className="text-xs text-ok">{t('captions.done', { n: job.count })}</p>}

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
