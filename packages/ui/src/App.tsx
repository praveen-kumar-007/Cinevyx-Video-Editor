import { useEffect } from 'react';
import { Editor } from './components/Editor';
import { Home } from './components/Home';
import { controller } from './controller';
import { translate, useT } from './i18n';
import { useStore } from './store';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
  return el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range';
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (s.view !== 'editor' || isTyping(e.target) || s.exportOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      let handled = true;
      if (mod && key === 'z') e.shiftKey ? controller.redo() : controller.undo();
      else if (mod && key === 'y') controller.redo();
      else if (mod && key === 'b') controller.splitAtPlayhead();
      else if (mod && key === 'e') useStore.setState({ exportOpen: true });
      else if (mod && key === 'i') void controller.pickAndImport();
      else if (mod) handled = false;
      else if (e.code === 'Space') controller.togglePlay();
      else if (key === 'arrowleft') controller.stepFrames(e.shiftKey ? -10 : -1);
      else if (key === 'arrowright') controller.stepFrames(e.shiftKey ? 10 : 1);
      else if (key === 'home') controller.seekSeconds(0);
      else if (key === 'end') controller.seekSeconds(1e9);
      else if (key === 's') controller.splitAtPlayhead();
      else if (key === 'delete' || key === 'backspace') controller.deleteSelection(e.shiftKey || s.ripple);
      else if (key === 'm') controller.addMarker();
      else if (e.key === '[') controller.keyNav(-1);
      else if (e.key === ']') controller.keyNav(1);
      else if (key === 'n') useStore.setState({ snapping: !s.snapping });
      else if (key === 'escape') useStore.setState({ selection: [] });
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function NoticeBar() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const notice = useStore((s) => s.notice);
  useEffect(() => {
    if (notice?.kind !== 'info') return;
    const id = setTimeout(() => controller.notify(null), 3500);
    return () => clearTimeout(id);
  }, [notice]);
  if (!notice) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-3 md:bottom-6">
      <div
        role={notice.kind === 'error' ? 'alert' : 'status'}
        data-testid={notice.kind === 'error' ? 'error' : 'notice'}
        className={`pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border px-4 py-2.5 text-sm shadow-xl ${notice.kind === 'error' ? 'border-danger/50 bg-[#2a1519]' : 'border-line bg-surface-2'}`}
      >
        <span className="min-w-0 flex-1">{translate(lang, notice.key, notice.vars)}</span>
        <button type="button" className="cx-btn-ghost shrink-0" onClick={() => controller.notify(null)}>
          {t('common.dismiss')}
        </button>
      </div>
    </div>
  );
}

export function App() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const booting = useStore((s) => s.booting);
  const view = useStore((s) => s.view);
  useShortcuts();

  useEffect(() => {
    document.documentElement.lang = lang;
    void controller.start();
  }, [lang]);

  return (
    <>
      {booting ? (
        <div className="flex h-full items-center justify-center gap-3 bg-bg text-sm text-muted" role="status">
          <span className="cx-spinner" />
          {t('loading.start')}
        </div>
      ) : view === 'editor' ? (
        <Editor />
      ) : (
        <Home />
      )}
      <NoticeBar />
    </>
  );
}
