import { type FxDef, listFx } from '@cinevyx/engine';
import { useEffect, useMemo, useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, useT } from '../i18n';
import { type LeftTab, useStore } from '../store';

const KIND: Record<Exclude<LeftTab, 'media' | 'captions'>, FxDef['kind']> = { effects: 'effect', filters: 'filter', transitions: 'transition' };

/** Browser for effects, filters or transitions. Each tile shows the look on the frame under the playhead. */
export function FxPanel({ tab }: { tab: Exclude<LeftTab, 'media' | 'captions'> }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const thumbs = useStore((s) => s.fxThumbs);
  const playing = useStore((s) => s.playing);
  // Only where the playhead rests matters here, so the grid is not drawn again during playback.
  const time = useStore((s) => (s.playing ? null : s.time));
  const version = useStore((s) => s.history?.present);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const defs = useMemo(() => listFx(KIND[tab]), [tab]);
  const cats = useMemo(() => [...new Set(defs.map((d) => d.category))], [defs]);

  // Refresh the previews shortly after the playhead or the project settles.
  useEffect(() => {
    if (playing) return;
    const id = setTimeout(() => void controller.refreshFxThumbs(), thumbs ? 500 : 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time, playing, version]);

  useEffect(() => setCat(null), [tab]);

  const q = query.trim().toLowerCase();
  const shown = defs.filter((d) => (!cat || d.category === cat) && (!q || d.name.en.toLowerCase().includes(q) || d.name.hi.includes(query.trim())));

  return (
    <section data-testid={`fx-panel-${tab}`} className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex flex-col gap-2 border-b border-line p-2">
        <input type="search" className="cx-input" placeholder={t('fx.search')} aria-label={t('fx.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="cx-toolbar flex gap-1 overflow-x-auto">
          {cats.map((c) => (
            <button key={c} type="button" className={`cx-chip shrink-0 whitespace-nowrap px-2.5 ${cat === c ? 'cx-chip-on' : ''}`} aria-pressed={cat === c} onClick={() => setCat(cat === c ? null : c)}>
              {t(`cat.${c}` as MessageKey)}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <p className="mb-2 text-[11px] text-muted">{t(`fx.hint.${tab}`)}</p>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">{t('fx.none')}</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
            {shown.map((d) => {
              const i = thumbs?.index[d.id];
              return (
                <li key={d.id}>
                  <button type="button" data-testid={`fx-${d.id}`} className="cx-fx-tile" title={d.name[lang]} onClick={() => controller.applyFx(d.id)}>
                    <span className="cx-fx-thumb">
                      {thumbs && i !== undefined && (
                        <span
                          className="block"
                          style={{
                            width: thumbs.tileW,
                            height: thumbs.tileH,
                            backgroundImage: `url(${thumbs.url})`,
                            backgroundPosition: `-${(i % thumbs.cols) * thumbs.tileW}px -${Math.floor(i / thumbs.cols) * thumbs.tileH}px`,
                          }}
                        />
                      )}
                    </span>
                    <span className="block w-full truncate px-0.5 text-center text-[11px] leading-4">{d.name[lang]}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
