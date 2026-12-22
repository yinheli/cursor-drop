import { themeOpenLabel, useApp } from './context';

interface TopbarControlsProps {
  actionsClassName: string;
  buttonClassName: string;
  iconSize?: number;
}

export function TopbarControls({
  actionsClassName,
  buttonClassName,
  iconSize = 17,
}: TopbarControlsProps) {
  const { state, client, lang, t, setLanguage, openSound, openTheme } = useApp();
  const soundOn = state.sound.on;
  const autoEnter = Boolean(state.autoEnter);
  const soundLabel = soundOn ? t.topbar.soundOn : t.topbar.soundOff;

  return (
    <div className={actionsClassName}>
      <button
        className={buttonClassName}
        type="button"
        data-sound-open
        data-sound-on={soundOn ? 'true' : 'false'}
        aria-haspopup="dialog"
        aria-label={t.topbar.soundSettingsAria(soundOn)}
        onClick={openSound}
      >
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 9.5h3.2L12 6.2v11.6L7.2 14.5H4z" />
          {soundOn ? (
            <>
              <path d="M15.4 9.3a3.8 3.8 0 0 1 0 5.4" />
              <path d="M18 7a7.1 7.1 0 0 1 0 10" />
            </>
          ) : (
            <>
              <path d="M15.5 9.5l5 5" />
              <path d="M20.5 9.5l-5 5" />
            </>
          )}
        </svg>
        <span data-sound-label>{soundLabel}</span>
      </button>
      <button
        className={`${buttonClassName} theme-btn`}
        type="button"
        data-theme-open
        aria-haspopup="dialog"
        aria-label={themeOpenLabel(state, lang)}
        onClick={openTheme}
      >
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8.4" />
          <circle cx="8.7" cy="10.2" r="1.05" fill="currentColor" stroke="none" />
          <circle cx="12" cy="8.1" r="1.05" fill="currentColor" stroke="none" />
          <circle cx="15.3" cy="10.2" r="1.05" fill="currentColor" stroke="none" />
          <path d="M12 20.4c1.4 0 2.4-1 2.4-2.2 0-1.4-1.3-1.7-2.4-1.7-.9 0-1.5-.6-1.5-1.4 0-1.1 1-1.6 2.2-1.6" />
        </svg>
        <span>{t.topbar.theme}</span>
      </button>
      <button
        className={`${buttonClassName} autoenter-btn`}
        type="button"
        data-autoenter-toggle
        aria-pressed={autoEnter ? 'true' : 'false'}
        aria-label={t.topbar.autoEnterAria(autoEnter)}
        title={t.topbar.autoEnterTitle(autoEnter)}
        onClick={() => {
          const next = !client.getState().autoEnter;
          client.setAutoEnter(next);
          client.play('tap');
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 5v6a4 4 0 0 1-4 4H6" />
          <path d="M9.5 11.5L6 15l3.5 3.5" />
        </svg>
        <span data-autoenter-label>
          {autoEnter ? t.topbar.autoEnterOn : t.topbar.autoEnterOff}
        </span>
      </button>
      <button
        className={`${buttonClassName} lang-toggle`}
        type="button"
        data-lang-toggle
        aria-label={t.language.quickSwitch}
        title={t.language.quickSwitch}
        onClick={() => setLanguage(lang === 'zh' ? 'en' : 'zh')}
      >
        <span className="lang-badge" lang={lang === 'zh' ? 'en' : 'zh-CN'}>
          {lang === 'zh' ? 'EN' : '中'}
        </span>
      </button>
    </div>
  );
}
