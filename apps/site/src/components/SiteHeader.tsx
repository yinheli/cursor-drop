import { useEffect } from 'react';

import { SITE } from '../data/site';
import { useI18n } from '../i18n/hooks';
import { sitePagePath, siteRootPrefix, type SitePage } from '../lib/sitePaths';

export function SiteHeader({ page }: { page: SitePage }) {
  const { lang, copy, setLang } = useI18n();
  const home = page === 'home';
  const root = siteRootPrefix(lang);
  const homeHref = home ? '#top' : `${root}${sitePagePath('home', lang)}`;
  const promptHref = `${root}${sitePagePath('prompt', lang)}`;
  const anchor = (hash: string) => (home ? hash : `${root}${hash}`);
  const targetLang = lang === 'zh' ? 'en' : 'zh';
  const langHref = `${root}${sitePagePath(page, targetLang)}`;
  const navLabel = copy.ui.navAria;
  const switchLabel = targetLang === 'en' ? copy.common.switchToEnglish : copy.common.switchToChinese;

  useEffect(() => {
    const nav = document.querySelector('[data-nav]');
    const update = () => nav?.classList.toggle('is-stuck', window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  const switchLanguage = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    setLang(targetLang);
  };

  return (
    <header className="nav" data-nav>
      <div className="wrap nav-in">
        <a className="nav-brand" href={homeHref} aria-label={home ? copy.common.brandHomeAria : copy.common.brandPromptAria}>
          <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M9.4 6.6h8.2M13.5 6.6v18.8M9.4 25.4h8.2" fill="none" stroke="currentColor" strokeWidth="2.65" strokeLinecap="round" />
            <circle cx="23.9" cy="22.3" r="3.2" fill="var(--pine)" />
          </svg>
          <b>{copy.common.brandPrimary}</b>
          {copy.common.brandSecondary ? <span>{copy.common.brandSecondary}</span> : null}
        </a>
        <nav className="nav-links" aria-label={navLabel}>
          <a href={anchor('#features')}>{copy.ui.menu.features}</a>
          <a href={anchor('#themes')}>{copy.ui.menu.themes}</a>
          <a href={anchor('#stats')}>{copy.ui.menu.stats}</a>
          <a href={anchor('#privacy')}>{copy.ui.menu.privacy}</a>
          <a href={anchor('#faq')}>{copy.ui.menu.faq}</a>
          <a href={promptHref} aria-current={!home ? 'page' : undefined}>{copy.ui.menu.prompt}</a>
        </nav>
        <div className="nav-right">
          <a className="nav-download desktop-only" href={anchor('#download')}>{copy.ui.menu.download}</a>
          <a
            className="nav-lang"
            href={langHref}
            hrefLang={targetLang === 'en' ? 'en' : 'zh-CN'}
            lang={targetLang === 'en' ? 'en' : 'zh-CN'}
            aria-label={switchLabel}
            title={switchLabel}
            onClick={switchLanguage}
          >
            {targetLang === 'en' ? copy.common.langEn : copy.common.langZh}
          </a>
          <a className="nav-gh desktop-only" href={SITE.repo} target="_blank" rel="noreferrer">
            {copy.common.github}
          </a>
        </div>
      </div>
    </header>
  );
}
