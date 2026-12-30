import { useState } from 'react';
import { controller } from '../controller';
import { type MessageKey, useT } from '../i18n';
import { useStore } from '../store';
import { Icon } from './Icon';
import { SHAPES } from './Inspector';
import { Logo } from './Logo';

function clock(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${String(Math.floor(sec - m * 60)).padStart(2, '0')}`;
}

export function Home() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const projects = useStore((s) => s.projects);
  const problems = useStore((s) => s.problems);
  const dbPersistent = useStore((s) => s.dbPersistent);
  const [name, setName] = useState('');
  const [shape, setShape] = useState(0);
  const [confirm, setConfirm] = useState<string | null>(null);
  const blocked = problems.some((p) => p.blocking);
  const when = new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-bg text-text" data-testid="home">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-6">
        <Logo />
        <div className="leading-tight">
          <h1 className="text-base font-semibold tracking-wide">Cinevyx</h1>
          <p className="text-xs text-muted">{t('app.tagline')}</p>
        </div>
        <button type="button" data-testid="lang" className="cx-btn-ghost ml-auto" onClick={() => controller.setLang(lang === 'en' ? 'hi' : 'en')}>
          {t('lang.switch')}
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 lg:flex-row lg:items-start lg:gap-10 lg:py-10">
        {blocked ? (
          <section className="flex-1 rounded-2xl border border-line bg-surface p-6">
            <ul className="space-y-3 text-sm">
              {problems.filter((p) => p.blocking).map((p) => (
                <li key={p.id}>{t(`problem.${p.id}`)}</li>
              ))}
            </ul>
          </section>
        ) : (
          <>
            <section className="w-full shrink-0 lg:w-[26rem]">
              <h2 className="text-2xl font-semibold tracking-tight">{t('home.hero')}</h2>
              <p className="mt-1.5 text-sm text-muted">{t('home.hero.body')}</p>
              <form
                className="mt-5 flex flex-col gap-5 rounded-2xl border border-line bg-surface p-4 sm:p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const s = SHAPES[shape]!;
                  void controller.newProject(name.trim() || t('home.defaultName'), { width: s.width, height: s.height });
                }}
              >
                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-muted">{t('home.shape')}</legend>
                  <div className="grid grid-cols-4 gap-2">
                    {SHAPES.map((s, i) => (
                      <button
                        key={s.ratio}
                        type="button"
                        data-testid={`new-shape-${s.ratio}`}
                        aria-pressed={shape === i}
                        aria-label={t(s.key)}
                        className={`flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 pb-2.5 pt-3 transition-colors ${shape === i ? 'border-accent bg-accent/15 text-accent-strong' : 'border-line bg-surface-2 text-text hover:border-muted'}`}
                        onClick={() => setShape(i)}
                      >
                        <span className="flex h-9 w-9 items-center justify-center">
                          <span className="rounded-[3px] border-2 border-current" style={{ width: s.width >= s.height ? 32 : (32 * s.width) / s.height, height: s.height >= s.width ? 32 : (32 * s.height) / s.width }} />
                        </span>
                        <span className="mt-1 text-sm font-semibold">{s.ratio}</span>
                        <span className={`text-center text-[11px] leading-tight ${shape === i ? '' : 'text-muted'}`}>{t(`shape.use.${s.ratio}` as MessageKey)}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="flex flex-col gap-2 text-xs font-medium text-muted">
                  {t('home.name')}
                  <input data-testid="new-name" className="cx-input h-11 text-sm" value={name} placeholder={t('home.defaultName')} maxLength={80} onChange={(e) => setName(e.target.value)} />
                </label>
                <button type="submit" data-testid="create-project" className="cx-btn-primary h-12 text-base">
                  <Icon name="plus" size={18} />
                  {t('home.create')}
                </button>
              </form>
            </section>

            <section className="min-w-0 flex-1">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">{t('home.title')}</h2>
                <button type="button" data-testid="open-file" className="cx-btn-ghost gap-1.5" onClick={() => void controller.pickAndOpenProjectFile()}>
                  <Icon name="folder" size={15} />
                  {t('home.openFile')}
                </button>
              </div>
              {dbPersistent === false && <p className="mb-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs">{t('home.noDb')}</p>}
              {problems.filter((p) => !p.blocking && p.id !== 'not-isolated').map((p) => (
                <p key={p.id} data-testid={`problem-${p.id}`} className="mb-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs">{t(`problem.${p.id}`)}</p>
              ))}
              {projects.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface-2 text-accent"><Icon name="film" size={24} /></span>
                  <p className="text-sm font-medium">{t('home.empty.title')}</p>
                  <p className="max-w-sm text-xs text-muted">{t('home.empty.body')}</p>
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {projects.map((p) => (
                    <li key={p.id} data-testid="project-row" className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void controller.openProject(p.id)}>
                        <span className="block truncate text-sm font-medium">{p.name}</span>
                        <span className="block truncate text-[11px] text-muted">
                          {p.width}×{p.height} · {clock(p.durationSec)} · {t('home.updated', { when: when.format(p.updatedAt) })}
                        </span>
                      </button>
                      {confirm === p.id ? (
                        <>
                          <span className="hidden text-xs text-muted sm:inline">{t('home.deleteConfirm')}</span>
                          <button type="button" data-testid="confirm-delete" className="cx-btn-danger" onClick={() => void controller.deleteProject(p.id).then(() => setConfirm(null))}>{t('common.delete')}</button>
                          <button type="button" className="cx-btn-ghost" onClick={() => setConfirm(null)}>{t('common.cancel')}</button>
                        </>
                      ) : (
                        <>
                          <button type="button" data-testid="open-project" className="cx-btn-ghost" onClick={() => void controller.openProject(p.id)}>{t('common.open')}</button>
                          <button type="button" data-testid="delete-project" className="cx-btn-icon" aria-label={t('common.delete')} title={t('common.delete')} onClick={() => setConfirm(p.id)}>
                            <Icon name="trash" size={16} />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
