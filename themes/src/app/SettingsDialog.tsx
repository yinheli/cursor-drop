import type { CSSProperties, ReactNode } from 'react';

import { markThemeSwitch, saveThemeDraft, type WheelSide } from '../core/client';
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

const WHEEL_SIDE_OPTIONS: Array<{ id: WheelSide; icon: ReactNode }> = [
  {
    id: 'left',
    icon: (
      <svg
        className="choice-icon"
        viewBox="0 0 24 16"
        width="22"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        aria-hidden="true"
      >
        <rect x="2.5" y="2.5" width="7" height="11" rx="2" fill="currentColor" stroke="none" />
        <rect x="12.5" y="2.5" width="9" height="11" rx="2" />
      </svg>
    ),
  },
  {
    id: 'right',
    icon: (
      <svg
        className="choice-icon"
        viewBox="0 0 24 16"
        width="22"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        aria-hidden="true"
      >
        <rect x="2.5" y="2.5" width="9" height="11" rx="2" />
        <rect x="14.5" y="2.5" width="7" height="11" rx="2" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
];

export function SettingsDialog() {
  const {
    client,
    state,
    lang,
    t,
    copy,
    setLanguage,
    getDraft,
    closeSettings,
    settingsOpen,
  } = useApp();
  const authorized = state.phase === 'authorized';
  const sound = state.sound;
  const soundOn = sound.on;
  const pct = Math.round(sound.level * 100);

  let themeList: ReactNode;
  if (!authorized) {
    themeList = <p className="theme-empty">{t.themeDialog.unauthorized}</p>;
  } else if (state.themesStatus === 'error') {
    const unauthorized = state.themeError === 'unauthorized';
    themeList = (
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
    themeList = <p className="theme-empty">{t.themeDialog.loading}</p>;
  } else if (!state.themes.length) {
    themeList = <p className="theme-empty">{t.themeDialog.empty}</p>;
  } else {
    const switchingAny = Boolean(state.themeSwitchingId);
    themeList = state.themes.map((theme) => {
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
              closeSettings();
              return;
            }
            client.play('tap');
            void client.selectTheme(theme.id).then((result) => {
              if (result && result.ok) {
                if (result.unchanged) {
                  closeSettings();
                  return;
                }
                saveThemeDraft(getDraft());
                markThemeSwitch();
                closeSettings();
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

  let themeError = '';
  if (authorized && state.themesStatus !== 'error' && state.themeError) {
    themeError = t.themeDialog.selectionError(state.themeError);
  }

  return (
    <Modal
      open={settingsOpen}
      id="settingsDialog"
      className="modal theme-dialog settings-dialog"
      labelledBy="settingsTitle"
      onClose={closeSettings}
    >
      <div className="modal-panel theme-panel settings-panel">
        <header className="modal-head">
          <div>
            <p className="modal-kicker">{t.settings.kicker}</p>
            <h2 id="settingsTitle">{t.settings.title}</h2>
          </div>
          <button
            className="close-btn"
            type="button"
            data-close-dialog
            aria-label={t.settings.closeAria}
            onClick={closeSettings}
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
        <p className="modal-desc">{t.settings.desc}</p>

        <section className="settings-group" data-settings-group="layout">
          <div className="settings-group-head">
            <h3>{t.settings.controlTitle}</h3>
            <span>{t.settings.controlHint}</span>
          </div>
          <div className="choice-row" role="group" aria-label={t.settings.controlGroupAria}>
            {WHEEL_SIDE_OPTIONS.map((option) => (
              <button
                key={option.id}
                className={
                  'choice-btn' + (state.wheelSide === option.id ? ' is-selected' : '')
                }
                type="button"
                data-wheel-side={option.id}
                aria-pressed={state.wheelSide === option.id ? 'true' : 'false'}
                onClick={() => {
                  client.setWheelSide(option.id);
                  client.play('tap');
                }}
              >
                {option.icon}
                <span>
                  {option.id === 'left' ? t.settings.wheelLeft : t.settings.wheelRight}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="settings-group" data-settings-group="sound">
          <div className="settings-group-head">
            <h3>{t.sound.title}</h3>
            <span>{t.sound.kicker}</span>
          </div>
          <p className="modal-desc">{copy.soundDescription}</p>
          <div className="setting-row">
            <div>
              <strong>{t.sound.switchLabel}</strong>
              <span data-sound-switch-label>{t.sound.switchState(soundOn)}</span>
            </div>
            <button
              className="switch"
              type="button"
              role="switch"
              aria-checked={soundOn ? 'true' : 'false'}
              aria-label={t.sound.switchAria}
              data-sound-switch
              onClick={() => {
                const next = !client.getState().sound.on;
                client.setSound({ on: next });
                if (next) client.play('tap');
              }}
            >
              <i></i>
            </button>
          </div>
          <div className="volume-block">
            <div className="volume-head">
              <label htmlFor="soundLevel">{t.sound.volume}</label>
              <output htmlFor="soundLevel" data-volume-out>
                {pct}%
              </output>
            </div>
            <input
              id="soundLevel"
              type="range"
              min="5"
              max="100"
              step="5"
              value={pct}
              data-sound-level
              onChange={(event) => {
                client.setSound({ level: Number(event.target.value) / 100 });
              }}
              onMouseUp={() => client.play('tap')}
              onTouchEnd={() => client.play('tap')}
            />
            <div className="volume-ends">
              <span>{t.sound.softest}</span>
              <span>{t.sound.clear}</span>
            </div>
          </div>
          <button
            className="preview-btn"
            type="button"
            data-preview-sound
            disabled={!soundOn}
            onClick={() => {
              if (client.getState().sound.on) client.play('delivered');
            }}
          >
            {soundOn ? t.sound.preview : t.sound.previewOff}
          </button>
          <p className="modal-foot">{t.sound.foot}</p>
        </section>

        <section className="settings-group" data-settings-group="theme">
          <div className="settings-group-head">
            <h3>{t.themeDialog.title}</h3>
            <span>{t.themeDialog.kicker}</span>
          </div>
          <p className="modal-desc">{t.themeDialog.desc}</p>
          <div
            className="theme-list grid grid-cols-2 gap-2 mt-3"
            data-theme-list
            role="group"
            aria-label={t.themeDialog.groupAria}
          >
            {themeList}
          </div>
          <p className="theme-error" data-theme-error role="alert" hidden={!themeError}>
            {themeError}
          </p>
          <p className="modal-foot">{t.themeDialog.foot}</p>
        </section>

        <section className="settings-group" data-settings-group="language">
          <div className="settings-group-head">
            <h3>{t.language.title}</h3>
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
        </section>
      </div>
    </Modal>
  );
}
