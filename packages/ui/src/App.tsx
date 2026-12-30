import { useEffect } from 'react';
import { Logo } from './components/Logo';
import { ClipPanel, DevicePanel, ExportPanel } from './components/Panels';
import { Preview } from './components/Preview';
import { controller } from './controller';
import { translate, useT } from './i18n';
import { useStore } from './store';

export function App() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const booting = useStore((s) => s.booting);
  const problems = useStore((s) => s.problems);
  const error = useStore((s) => s.error);
  const blocked = problems.some((p) => p.blocking);

  useEffect(() => {
    document.documentElement.lang = lang;
    void controller.start();
  }, [lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range'))) return;
      if (useStore.getState().exportState.phase === 'running') return;
      if (e.code === 'Space') {
        e.preventDefault();
        controller.togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        controller.stepFrames(e.shiftKey ? -10 : -1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        controller.stepFrames(e.shiftKey ? 10 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
        <Logo />
        <div className="leading-tight">
          <h1 className="text-sm font-semibold tracking-wide">Cinevyx</h1>
          <p className="text-[11px] text-muted">{t('app.tagline')} · {t('app.milestone')}</p>
        </div>
        <button type="button" data-testid="lang" className="cx-btn-ghost ml-auto" onClick={() => controller.setLang(lang === 'en' ? 'hi' : 'en')}>
          {t('lang.switch')}
        </button>
      </header>

      {error && (
        <div role="alert" data-testid="error" className="flex items-start gap-3 border-b border-danger/40 bg-danger/10 px-4 py-2.5 text-sm text-text">
          <span className="min-w-0 flex-1">{translate(lang, error.key, error.vars)}</span>
          <button type="button" className="cx-btn-ghost shrink-0" onClick={() => controller.dismissError()}>
            {t('error.dismiss')}
          </button>
        </div>
      )}

      {booting ? (
        <div className="flex flex-1 items-center justify-center gap-3 text-sm text-muted" role="status">
          <span className="cx-spinner" />
          {t('loading.start')}
        </div>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 lg:flex-row lg:overflow-hidden">
          <div className="flex min-h-[46vh] min-w-0 flex-1 flex-col lg:min-h-0">
            {blocked ? (
              <section className="flex flex-1 items-center justify-center rounded-xl border border-line bg-surface p-6">
                <ul className="max-w-lg space-y-3 text-sm text-text">
                  {problems.filter((p) => p.blocking).map((p) => (
                    <li key={p.id}>{t(`problem.${p.id}`)}</li>
                  ))}
                </ul>
              </section>
            ) : (
              <Preview />
            )}
          </div>
          <aside className="flex w-full shrink-0 flex-col gap-3 lg:w-80 lg:overflow-y-auto">
            {problems.filter((p) => !p.blocking).map((p) => (
              <p key={p.id} data-testid={`problem-${p.id}`} className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs text-text">
                {t(`problem.${p.id}`)}
              </p>
            ))}
            <ClipPanel />
            <ExportPanel />
            <DevicePanel />
          </aside>
        </main>
      )}
    </div>
  );
}
