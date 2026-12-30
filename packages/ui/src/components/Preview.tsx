import { type Rational, projectDuration, toSeconds, toTimecode } from '@cinevyx/core';
import { useEffect, useRef } from 'react';
import { controller } from '../controller';
import { useT } from '../i18n';
import { useProject, useStore } from '../store';
import { Icon, IconButton } from './Icon';

/** Listens to the time by itself so the rest of the preview panel is not drawn again on every frame. */
function Timecode({ rate }: { rate: Rational }) {
  const time = useStore((s) => s.time);
  return <>{toTimecode(time, rate)}</>;
}

export function Preview() {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const project = useProject();
  const playing = useStore((s) => s.playing);
  const exporting = useStore((s) => s.exportState.phase === 'running');

  useEffect(() => {
    const el = host.current;
    if (el && controller.canvas.parentElement !== el) el.appendChild(controller.canvas);
  }, []);

  if (!project) return null;
  const { width: vw, height: vh } = project.canvas;
  const duration = projectDuration(project);
  const empty = toSeconds(duration) === 0;

  return (
    <section className="flex h-full min-h-0 flex-col bg-bg">
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        {/* The frame keeps the canvas shape inside whatever space the panel has. */}
        <div className="flex h-full w-full items-center justify-center" style={{ containerType: 'size' }}>
          <div
            ref={host}
            data-testid="preview"
            className="overflow-hidden rounded-md bg-black shadow-lg shadow-black/40"
            style={{ width: `min(100cqw, calc(100cqh * ${vw} / ${vh}))`, aspectRatio: `${vw} / ${vh}` }}
          />
        </div>
        {empty && <p className="pointer-events-none absolute px-6 text-center text-sm text-muted">{t('preview.empty')}</p>}
      </div>
      <div className="flex items-center justify-center gap-1 border-t border-line px-3 py-1.5">
        <span data-testid="timecode" style={{ contain: 'strict', height: '1.5em' }} className="mr-auto w-24 whitespace-nowrap font-mono text-xs tabular-nums text-text sm:text-sm">
          <Timecode rate={project.frameRate} />
        </span>
        <IconButton icon="prev" label={`${t('transport.prev')} (←)`} disabled={exporting || empty} onClick={() => controller.stepFrames(-1)} />
        <button
          type="button"
          data-testid="play"
          className="cx-btn-icon cx-btn-play"
          aria-label={playing ? t('transport.pause') : t('transport.play')}
          title={`${playing ? t('transport.pause') : t('transport.play')} (Space)`}
          disabled={exporting || empty}
          onClick={() => controller.togglePlay()}
        >
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
        <IconButton icon="next" label={`${t('transport.next')} (→)`} disabled={exporting || empty} onClick={() => controller.stepFrames(1)} />
        <span data-testid="duration" className="ml-auto w-24 whitespace-nowrap text-right font-mono text-xs tabular-nums text-muted sm:text-sm">
          {toTimecode(duration, project.frameRate)}
        </span>
      </div>
    </section>
  );
}
