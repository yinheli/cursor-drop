import { SITE } from '../data/site';
import { useI18n } from '../i18n/hooks';

const HOME_LINKS = [
  ['#demo', 'demo'],
  ['#why', 'why'],
  ['#ime', 'ime'],
  ['#custom', 'custom'],
  ['#themes', 'themes'],
  ['#mini', 'mini'],
  ['#flow', 'flow'],
  ['#local', 'local'],
] as const;

const PROMPT_LINKS = [
  ['./index.html#demo', 'demo'],
  ['./index.html#why', 'why'],
  ['./index.html#ime', 'ime'],
  ['./index.html#themes', 'themes'],
  ['./prompt.html', 'prompt'],
] as const;

export function SiteHeader({ variant }: { variant: 'home' | 'prompt' }) {
  const { lang, copy, toggleLang } = useI18n();
  const isHome = variant === 'home';
  const links = isHome ? HOME_LINKS : PROMPT_LINKS;
  const homeHref = isHome ? '#top' : './index.html';
  const downloadHref = isHome ? '#get' : './index.html#get';
  const brandLabel = isHome ? copy.common.brandHomeAria : copy.common.brandPromptAria;
  const targetLang = lang === 'zh' ? 'en' : 'zh';
  const switchLabel = lang === 'zh' ? copy.common.switchToEnglish : copy.common.switchToChinese;

  return (
    <header className="nav">
      <div className="wrap nav__in">
        <a className="brand" href={homeHref} aria-label={brandLabel}>
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path
              d="M9.4 6.6h8.2M13.5 6.6v18.8M9.4 25.4h8.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.65"
              strokeLinecap="round"
            />
            <circle className="brand__dot" cx="23.9" cy="22.3" r="3.2" fill="var(--mint)" />
          </svg>
          <b>{copy.common.brandPrimary}</b>
          <span>{copy.common.brandSecondary}</span>
        </a>
        <nav className="nav__links" aria-label={copy.common.navAria}>
          {links.map(([href, key]) => (
            <a
              key={href}
              href={href}
              aria-current={key === 'prompt' && !isHome ? 'page' : undefined}
              className={key === 'prompt' && !isHome ? 'is-current' : undefined}
            >
              {copy.nav[key]}
            </a>
          ))}
        </nav>
        <div className="nav__right">
          <a className="nav__gh" href={SITE.repo} target="_blank" rel="noreferrer">
            {copy.common.github}
          </a>
          <button
            type="button"
            className="nav__lang"
            data-lang-toggle
            data-target-lang={targetLang}
            aria-label={switchLabel}
            title={switchLabel}
            onClick={toggleLang}
          >
            {targetLang === 'en' ? copy.common.langEn : copy.common.langZh}
          </button>
          <a className="nav__cta" href={downloadHref}>
            {copy.common.download}
          </a>
        </div>
      </div>
    </header>
  );
}
