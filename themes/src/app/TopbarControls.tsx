import { useApp } from './context';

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
  const { lang, t, setLanguage, openSettings } = useApp();

  return (
    <div className={`${actionsClassName} topbar-actions`}>
      <button
        className={`${buttonClassName} settings-btn`}
        type="button"
        data-settings-open
        aria-haspopup="dialog"
        aria-label={t.topbar.settingsAria}
        title={t.topbar.settingsAria}
        onClick={openSettings}
      >
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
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
