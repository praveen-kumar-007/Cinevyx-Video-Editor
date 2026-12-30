import { toSeconds, toTimecode } from '@cinevyx/core';
import { useEffect, useRef, useState } from 'react';
import { controller } from '../controller';
import { useT } from '../i18n';
import { useStore } from '../store';

function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function Preview() {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const media = useStore((s) => s.media);
  const loading = useStore((s) => s.loadingMedia);
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const exporting = useStore((s) => s.exportState.phase === 'running');
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (el && controller.canvas.parentElement !== el) el.appendChild(controller.canvas);
  }, []);

  const rate = media?.video?.frameRate ?? { n: 30, d: 1 };
  const duration = media ? toSeconds(media.duration) : 0;
  const fraction = duration > 0 ? Math.min(1, toSeconds(time) / duration) : 0;
  const vw = media?.video?.width ?? 16;
  const vh = media?.video?.height ?? 9;

  return (
    <section
      className={`relative flex min-h-0 flex-1 flex-col rounded-xl border bg-surface ${dragOver ? 'border-accent' : 'border-line'}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void controller.openFile(file);
      }}
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        {/* The frame is sized to the clip's shape inside whatever space the panel has. */}
        <div className={`h-full w-full items-center justify-center ${media ? 'flex' : 'hidden'}`} style={{ containerType: 'size' }}>
          <div
            ref={host}
            data-testid="preview"
            className="overflow-hidden rounded-lg bg-black"
            style={{ width: `min(100cqw, calc(100cqh * ${vw} / ${vh}))`, aspectRatio: `${vw} / ${vh}` }}
          />
        </div>
        {!media && !loading && (
          <div className="flex max-w-sm flex-col items-center gap-3 px-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-2 text-accent">
              <Icon d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm6 4v6l5-3z" />
            </div>
            <h2 className="text-lg font-semibold text-text">{t('empty.title')}</h2>
            <p className="text-sm text-muted">{t('empty.body')}</p>
            <button type="button" data-testid="open" className="cx-btn-primary mt-1" onClick={() => void controller.pickAndOpen()}>
              {t('empty.cta')}
            </button>
            <p className="text-xs text-muted">{t('empty.drop')}</p>
          </div>
        )}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-bg/70" role="status">
            <div className="flex items-center gap-3 text-sm text-muted">
              <span className="cx-spinner" />
              {t('loading.media')}
            </div>
          </div>
        )}
      </div>

      {media && (
        <div className="flex flex-col gap-2 border-t border-line px-4 py-3">
          <input
            type="range"
            aria-label={t('info.duration')}
            data-testid="scrub"
            className="cx-range"
            min={0}
            max={1000}
            value={Math.round(fraction * 1000)}
            disabled={exporting}
            onChange={(e) => controller.seekFraction(Number(e.target.value) / 1000)}
          />
          <div className="flex items-center gap-1 sm:gap-2">
            <button type="button" className="cx-btn-icon" aria-label={t('transport.prev')} title={t('transport.prev')} disabled={exporting} onClick={() => controller.stepFrames(-1)}>
              <Icon d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
            </button>
            <button
              type="button"
              data-testid="play"
              className="cx-btn-icon cx-btn-icon-lg"
              aria-label={playing ? t('transport.pause') : t('transport.play')}
              title={playing ? t('transport.pause') : t('transport.play')}
              disabled={exporting}
              onClick={() => controller.togglePlay()}
            >
              <Icon d={playing ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M8 5v14l11-7z'} />
            </button>
            <button type="button" className="cx-btn-icon" aria-label={t('transport.next')} title={t('transport.next')} disabled={exporting} onClick={() => controller.stepFrames(1)}>
              <Icon d="M16 6h2v12h-2zM6 18l8.5-6L6 6z" />
            </button>
            <span data-testid="timecode" className="ml-1 whitespace-nowrap font-mono text-xs tabular-nums text-text sm:ml-2 sm:text-sm">
              {toTimecode(time, rate)}
            </span>
            <span className="hidden whitespace-nowrap font-mono text-sm tabular-nums text-muted min-[440px]:inline">/ {toTimecode(media.duration, rate)}</span>
            <button type="button" className="cx-btn-ghost ml-auto whitespace-nowrap" disabled={exporting} onClick={() => void controller.pickAndOpen()}>
              {t('open.another')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
