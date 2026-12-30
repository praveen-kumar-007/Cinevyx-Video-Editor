import { toSeconds } from '@cinevyx/core';
import { useState } from 'react';
import { controller } from '../controller';
import { useT } from '../i18n';
import { useStore } from '../store';
import { Icon, IconButton } from './Icon';

function clock(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${String(Math.floor(sec - m * 60)).padStart(2, '0')}`;
}

export function MediaPanel() {
  const t = useT();
  const assets = useStore((s) => s.history?.present.assets);
  const assetUi = useStore((s) => s.assetUi);
  const importing = useStore((s) => s.importing);
  const [over, setOver] = useState(false);
  const sources = useStore((s) => s.pickSources);
  const [choosing, setChoosing] = useState(false);
  const askSource = sources.length > 1;
  const list = Object.values(assets ?? {});

  return (
    <section
      data-testid="media-panel"
      className={`flex h-full min-h-0 flex-col bg-surface ${over ? 'outline outline-2 -outline-offset-2 outline-accent' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void controller.importFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="cx-panel-title">{t('media.title')}</h2>
        <div className="flex items-center gap-1.5">
          <button type="button" data-testid="add-text" className="cx-btn-ghost gap-1" onClick={() => controller.addText()}>
            <Icon name="text" size={15} />
            {t('media.text')}
          </button>
          <div className="relative">
            <button
              type="button"
              data-testid="import"
              aria-haspopup={askSource ? 'menu' : undefined}
              aria-expanded={askSource ? choosing : undefined}
              className="cx-btn-primary cx-btn-sm"
              onClick={() => (askSource ? setChoosing((v) => !v) : void controller.pickAndImport())}
            >
              <Icon name="plus" size={16} />
              {t('media.import')}
            </button>
            {askSource && choosing && (
              <>
                <button type="button" aria-label={t('common.cancel')} className="fixed inset-0 z-40 cursor-default" onClick={() => setChoosing(false)} />
                <div role="menu" data-testid="import-menu" className="absolute right-0 top-full z-50 mt-1.5 flex w-52 flex-col gap-1 rounded-xl border border-line bg-surface-2 p-1.5 shadow-xl shadow-black/50">
                  {sources.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="menuitem"
                      data-testid={`import-${s}`}
                      className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-left text-sm text-text hover:bg-line"
                      onClick={() => {
                        setChoosing(false);
                        void controller.pickAndImport(s);
                      }}
                    >
                      <Icon name={s === 'gallery' ? 'image' : 'folder'} size={18} />
                      <span className="flex flex-col leading-tight">
                        {t(`media.from.${s}`)}
                        <span className="text-[11px] text-muted">{t(`media.from.${s}.hint`)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {list.length === 0 && importing.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 py-6 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface-2 text-accent">
              <Icon name="film" size={24} />
            </span>
            <p className="text-sm font-medium text-text">{t('media.empty.title')}</p>
            <p className="text-xs text-muted">{t('media.empty.body')}</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {list.map((a) => {
              const ui = assetUi[a.id];
              return (
                <li key={a.id} data-testid="media-item" className="cx-media-item" onDoubleClick={() => controller.addToTimeline(a.id)}>
                  <span className="relative flex h-11 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded bg-black text-muted">
                    {ui?.posterUrl ? <img src={ui.posterUrl} alt="" className="h-full w-full object-cover" /> : <Icon name={a.kind === 'audio' ? 'music' : a.kind === 'image' ? 'image' : 'film'} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-text" title={a.name}>{a.name}</span>
                    <span className={`block truncate text-[11px] ${ui?.status === 'offline' ? 'text-danger' : 'text-muted'}`}>
                      {ui?.status === 'offline'
                        ? t('media.offline')
                        : ui?.status === 'copying'
                          ? t('media.copying')
                          : `${a.kind === 'image' ? '' : `${clock(toSeconds(a.duration))} · `}${a.video ? `${a.video.width}×${a.video.height}` : `${a.audio?.sampleRate ?? ''} Hz`}`}
                    </span>
                  </span>
                  <IconButton icon="plus" testId="add-to-timeline" label={t('media.add')} disabled={ui?.status === 'offline'} onClick={() => controller.addToTimeline(a.id)} />
                  <IconButton icon="trash" size={15} label={t('media.remove')} onClick={() => void controller.removeAsset(a.id)} />
                </li>
              );
            })}
            {importing.map((i) => (
              <li key={i.id} className="cx-media-item" role="status">
                <span className="flex h-11 w-[72px] shrink-0 items-center justify-center rounded bg-black">
                  <span className="cx-spinner" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-text">{i.name}</span>
                  <span className="block text-[11px] text-muted">{t('media.reading')}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
