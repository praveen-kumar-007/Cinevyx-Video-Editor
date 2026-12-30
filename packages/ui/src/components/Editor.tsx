import { canRedo, canUndo } from '@cinevyx/core';
import { type PointerEvent as ReactPointerEvent, useEffect, useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, translate, useT } from '../i18n';
import { type LeftTab, useProject, useStore } from '../store';
import { CaptionsPanel } from './CaptionsPanel';
import { FxPanel } from './FxPanel';
import { ExportDialog } from './ExportDialog';
import { Icon, IconButton, type IconName } from './Icon';
import { Inspector } from './Inspector';
import { Logo } from './Logo';
import { MediaPanel } from './MediaPanel';
import { Preview } from './Preview';
import { Timeline } from './Timeline';

interface Sizes {
  left: number;
  right: number;
  bottom: number;
}

const DEFAULT_SIZES: Sizes = { left: 320, right: 290, bottom: 300 };

function loadSizes(): Sizes {
  try {
    return { ...DEFAULT_SIZES, ...(JSON.parse(localStorage.getItem('cinevyx.panels') ?? '{}') as Partial<Sizes>) };
  } catch {
    return DEFAULT_SIZES;
  }
}

/** Drag handle between two panels. */
function Splitter({ axis, onDrag, onDone }: { axis: 'x' | 'y'; onDrag: (delta: number) => void; onDone: () => void }) {
  const down = (e: ReactPointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let last = axis === 'x' ? e.clientX : e.clientY;
    const move = (ev: PointerEvent) => {
      const now = axis === 'x' ? ev.clientX : ev.clientY;
      onDrag(now - last);
      last = now;
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      onDone();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return <div role="separator" aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} className={axis === 'x' ? 'cx-splitter-x' : 'cx-splitter-y'} onPointerDown={down} />;
}

function useIsPhone(): boolean {
  const query = '(max-width: 767px)';
  const [phone, setPhone] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

function TopBar() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const project = useProject();
  const history = useStore((s) => s.history);
  const saveState = useStore((s) => s.saveState);
  const dbPersistent = useStore((s) => s.dbPersistent);
  const undoLabel = history && canUndo(history) ? `${t('top.undo')}: ${translate(lang, history.label as never)} (Ctrl+Z)` : t('top.undo');
  const redoLabel = history && canRedo(history) ? `${t('top.redo')}: ${translate(lang, history.future[0]!.label as never)} (Ctrl+Shift+Z)` : t('top.redo');
  return (
    <header className="flex items-center gap-1 border-b border-line bg-surface px-2 py-1.5">
      <button type="button" data-testid="back" className="cx-btn-icon" aria-label={t('top.back')} title={t('top.back')} onClick={() => void controller.closeProject()}>
        <Icon name="back" size={20} />
      </button>
      <span className="hidden sm:block"><Logo size={24} /></span>
      <div className="ml-1 min-w-0 leading-tight">
        <h1 data-testid="project-title" className="truncate text-sm font-semibold">{project?.name}</h1>
        <p data-testid="save-state" className="truncate text-[11px] text-muted">{dbPersistent ? t(`save.${saveState}`) : t('save.memory')}</p>
      </div>
      <div className="ml-auto flex items-center gap-0.5">
        <IconButton icon="file" testId="save-file" label={t('top.saveFile')} onClick={() => void controller.saveProjectFile()} />
        <IconButton icon="undo" testId="undo" label={undoLabel} disabled={!history || !canUndo(history)} onClick={() => controller.undo()} />
        <IconButton icon="redo" testId="redo" label={redoLabel} disabled={!history || !canRedo(history)} onClick={() => controller.redo()} />
        <button type="button" data-testid="lang" className="cx-btn-ghost mx-1 hidden sm:inline-flex" onClick={() => controller.setLang(lang === 'en' ? 'hi' : 'en')}>
          {t('lang.switch')}
        </button>
        <button type="button" data-testid="export-open" className="cx-btn-primary cx-btn-sm" onClick={() => useStore.setState({ exportOpen: true })}>
          <Icon name="export" size={16} />
          {t('top.export')}
        </button>
      </div>
    </header>
  );
}

const LEFT_TABS: { id: LeftTab; icon: 'film' | 'wand' | 'palette' | 'swap' | 'captions'; label: 'tab.media' | 'tab.effects' | 'tab.filters' | 'tab.transitions' | 'tab.captions' }[] = [
  { id: 'media', icon: 'film', label: 'tab.media' },
  { id: 'effects', icon: 'wand', label: 'tab.effects' },
  { id: 'filters', icon: 'palette', label: 'tab.filters' },
  { id: 'transitions', icon: 'swap', label: 'tab.transitions' },
  { id: 'captions', icon: 'captions', label: 'tab.captions' },
];

/** Left panel on desktop: media library and the effect, filter and transition browsers. */
function LeftPanel() {
  const t = useT();
  const tab = useStore((s) => s.leftTab);
  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex shrink-0 border-b border-line" role="tablist">
        {LEFT_TABS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} data-testid={`left-${x.id}`} className={`cx-left-tab ${tab === x.id ? 'cx-left-tab-on' : ''}`} title={t(x.label)} onClick={() => useStore.setState({ leftTab: x.id })}>
            <Icon name={x.icon} size={15} />
            {/* Five tabs do not fit as words in a narrow panel: the open one is named, the rest show on hover. */}
            {tab === x.id && <span className="truncate">{t(x.label)}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{tab === 'media' ? <MediaPanel /> : tab === 'captions' ? <CaptionsPanel /> : <FxPanel tab={tab} />}</div>
    </div>
  );
}

export function Editor() {
  const t = useT();
  const phone = useIsPhone();
  const exportOpen = useStore((s) => s.exportOpen);
  const phoneTab = useStore((s) => s.phoneTab);
  const [sizes, setSizes] = useState(loadSizes);
  const save = () => {
    try {
      localStorage.setItem('cinevyx.panels', JSON.stringify(sizes));
    } catch {
      /* not remembered */
    }
  };
  const clampSize = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  return (
    <div className="flex h-full flex-col bg-bg text-text" data-testid="editor">
      <TopBar />
      {phone ? (
        // Phone: preview on top, timeline below, tools in a bottom bar that opens sheets.
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-[5]"><Preview /></div>
          <div className="min-h-0 flex-[4] border-t border-line"><Timeline /></div>
          {phoneTab && (
            <div className="absolute inset-x-0 bottom-14 top-1/3 z-40 flex flex-col rounded-t-2xl border border-line bg-surface shadow-2xl" data-testid="phone-sheet">
              <div className="flex justify-end px-1 pt-1">
                <IconButton icon="close" label={t('common.close')} onClick={() => useStore.setState({ phoneTab: null })} />
              </div>
              <div className="min-h-0 flex-1">{phoneTab === 'media' ? <MediaPanel /> : phoneTab === 'inspector' ? <Inspector /> : phoneTab === 'captions' ? <CaptionsPanel /> : <FxPanel tab={phoneTab} />}</div>
            </div>
          )}
          <nav className="z-50 flex h-14 shrink-0 border-t border-line bg-surface">
            {([...LEFT_TABS.map((x) => ({ id: x.id as LeftTab | 'inspector', icon: x.icon as IconName, label: x.label as MessageKey })), { id: 'inspector' as const, icon: 'sliders' as IconName, label: 'phone.inspector' as MessageKey }]).map((x) => (
              <button key={x.id} type="button" data-testid={`tab-${x.id}`} aria-pressed={phoneTab === x.id} className={`cx-tab ${phoneTab === x.id ? 'text-accent' : 'text-muted'}`} onClick={() => useStore.setState({ phoneTab: phoneTab === x.id ? null : x.id })}>
                <Icon name={x.icon} size={20} />
                <span className="max-w-full truncate px-0.5">{t(x.label)}</span>
              </button>
            ))}
          </nav>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            <div style={{ width: sizes.left }} className="shrink-0"><LeftPanel /></div>
            <Splitter axis="x" onDrag={(d) => setSizes((s) => ({ ...s, left: clampSize(s.left + d, 200, 480) }))} onDone={save} />
            <div className="min-w-0 flex-1"><Preview /></div>
            <Splitter axis="x" onDrag={(d) => setSizes((s) => ({ ...s, right: clampSize(s.right - d, 220, 480) }))} onDone={save} />
            <div style={{ width: sizes.right }} className="shrink-0"><Inspector /></div>
          </div>
          <Splitter axis="y" onDrag={(d) => setSizes((s) => ({ ...s, bottom: clampSize(s.bottom - d, 160, 640) }))} onDone={save} />
          <div style={{ height: sizes.bottom }} className="shrink-0"><Timeline /></div>
        </div>
      )}
      {exportOpen && <ExportDialog />}
    </div>
  );
}
