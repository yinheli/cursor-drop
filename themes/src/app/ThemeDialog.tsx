import type { CSSProperties, ReactNode } from 'react';

import { markThemeSwitch, saveThemeDraft } from '../core/client';
import type { Language } from '../i18n';

import { Modal } from './Modal';
import { themeName, useApp } from './context';

const THEME_SWATCHES: Record<string, { bg: string; ink: string; accent: string }> = {
  jian: { bg: '#f1e9da', ink: '#211c17', accent: '#b23a27' },
  yehang: { bg: '#08100e', ink: '#e7efe9', accent: '#9fe3bd' },
  sudi: { bg: '#f5df48', ink: '#101010', accent: '#1f3de0' },
  liuxian: { bg: '#e7f0ed', ink: '#17312f', accent: '#dd6443' },
  luozitai: { bg: '#d6d0c3', ink: '#22241f', accent: '#ff6a3d' },
};

const LANGUAGE_OPTIONS: Array<{ id: Language; label: string }> = [
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
];

export function ThemeDialog() {
  const { client, state, lang, t, setLanguage, getDraft, closeTheme, themeOpen } = useApp();
  const authorized = state.phase === 'authorized';

  let listContent: ReactNode;
  if (!authorized) {
    listContent = <p className="theme-empty">{t.themeDialog.unauthorized}</p>;
  } else if (state.themesStatus === 'error') {
    const unauthorized = state.themeError === 'unauthorized';
    listContent = (
      <div className="theme-empty">
        <p>{t.themeDialog.listError(state.themeError)}</p>
        {unauthorized ? null : (
          <button
            className="theme-retry"
            type="button"
            data-theme-retry
            onClick={() => {
              client.play('tap');
              void client.loadThemes();
            }}
          >
            {t.themeDialog.retry}
          </button>
        )}
      </div>
    );
  } else if (state.themesStatus === 'loading' && !state.themes.length) {
    listContent = <p className="theme-empty">{t.themeDialog.loading}</p>;
  } else if (!state.themes.length) {
    listContent = <p className="theme-empty">{t.themeDialog.empty}</p>;
  } else {
    const switchingAny = Boolean(state.themeSwitchingId);
    listContent = state.themes.map((theme) => {
      const selected = theme.id === state.selectedTheme;
      const switching = state.themeSwitchingId === theme.id;
      const sub = switching
        ? t.themeDialog.applying
        : selected
          ? t.themeDialog.current
          : theme.builtin
            ? ''
            : t.themeDialog.custom;
      const colors = THEME_SWATCHES[theme.id] || {
        bg: '#ece6da',
        ink: '#3a352c',
        accent: '#b06a4a',
      };
      return (
        <button
          key={theme.id}
          className={'theme-option' + (selected ? ' is-selected' : '')}
          type="button"
          data-theme-id={theme.id}
          aria-pressed={selected ? 'true' : 'false'}
          disabled={switchingAny}
          onClick={() => {
            const current = client.getState();
            if (current.themeSwitchingId) return;
            if (theme.id === current.selectedTheme) {
              closeTheme();
              return;
            }
            client.play('tap');
            void client.selectTheme(theme.id).then((result) => {
              if (result && result.ok) {
                if (result.unchanged) {
                  closeTheme();
                  return;
                }
                saveThemeDraft(getDraft());
                markThemeSwitch();
                closeTheme();
                window.location.reload();
              }
            });
          }}
        >
          <span
            className="theme-swatch"
            style={
              {
                '--sw-bg': colors.bg,
                '--sw-ink': colors.ink,
                '--sw-accent': colors.accent,
              } as CSSProperties
            }
            aria-hidden="true"
          >
            <i></i>
            <i></i>
            <i></i>
          </span>
          <span className="theme-option-text">
            <strong>{themeName(theme, lang)}</strong>
            {sub ? <em>{sub}</em> : null}
          </span>
        </button>
      );
    });
  }

  let message = '';
  if (authorized && state.themesStatus !== 'error' && state.themeError) {
    message = t.themeDialog.selectionError(state.themeError);
  }

  return (
    <Modal open={themeOpen} id="themeDialog" className="modal theme-dialog" onClose={closeTheme}>
      <div className="modal-panel theme-panel">
        <header className="modal-head">
          <div>
            <p className="modal-kicker">{t.themeDialog.kicker}</p>
            <h2 id="themeTitle">{t.themeDialog.title}</h2>
          </div>
          <button
            className="close-btn"
            type="button"
            data-close-dialog
            aria-label={t.themeDialog.closeAria}
            onClick={closeTheme}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        <p className="modal-desc">{t.themeDialog.desc}</p>
        <div
          className="theme-list grid grid-cols-2 gap-2 mt-3"
          data-theme-list
          role="group"
          aria-label={t.themeDialog.groupAria}
        >
          {listContent}
        </div>
        <p className="theme-error" data-theme-error role="alert" hidden={!message}>
          {message}
        </p>
        <div className="language-block">
          <div className="language-head">
            <strong>{t.language.title}</strong>
            <span>{t.language.hint}</span>
          </div>
          <div className="language-options" role="group" aria-label={t.language.groupAria}>
            {LANGUAGE_OPTIONS.map((option) => (
              <button
                key={option.id}
                className={'language-option' + (lang === option.id ? ' is-selected' : '')}
                type="button"
                data-lang={option.id}
                aria-pressed={lang === option.id ? 'true' : 'false'}
                onClick={() => setLanguage(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <p className="modal-foot">{t.themeDialog.foot}</p>
      </div>
    </Modal>
  );
}
