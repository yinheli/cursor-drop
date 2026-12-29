import { SITE } from '../data/site';
import { useI18n } from '../i18n/hooks';
import { sitePagePath, siteRootPrefix, type SitePage } from '../lib/sitePaths';

export function SiteFooter({ page }: { page: SitePage }) {
  const { lang, copy } = useI18n();
  const home = page === 'home';
  const root = siteRootPrefix(lang);
  const anchor = (hash: string) => (home ? hash : `${root}${hash}`);
  const promptHref = `${root}${sitePagePath('prompt', lang)}`;

  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-top">
          <div className="foot-brand">
            <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
              <path d="M9.4 6.6h8.2M13.5 6.6v18.8M9.4 25.4h8.2" fill="none" stroke="currentColor" strokeWidth="2.65" strokeLinecap="round" />
              <circle cx="23.9" cy="22.3" r="3.2" fill="var(--pine)" />
            </svg>
            <b>{copy.common.brandPrimary}</b>
            {copy.common.brandSecondary ? <span>{copy.common.brandSecondary}</span> : null}
          </div>
          <nav className="foot-links" aria-label={copy.footer.navAria}>
            <a href={anchor('#features')}>{copy.ui.menu.features}</a>
            <a href={anchor('#themes')}>{copy.ui.menu.themes}</a>
            <a href={anchor('#stats')}>{copy.ui.menu.stats}</a>
            <a href={anchor('#privacy')}>{copy.ui.menu.privacy}</a>
            <a href={anchor('#faq')}>{copy.ui.menu.faq}</a>
            <a href={promptHref}>{copy.ui.menu.prompt}</a>
            <a href={SITE.repo} target="_blank" rel="noreferrer">{copy.common.github}</a>
          </nav>
        </div>
        <div className="foot-bottom">
          <p className="foot-tagline">
            {copy.footer.tagline} <span className="foot-heart" aria-hidden="true">❤️</span>{' '}
            <span className="foot-made">Made by <a href={SITE.author} target="_blank" rel="noreferrer">码农 Henry</a></span>
          </p>
        </div>
      </div>
    </footer>
  );
}
