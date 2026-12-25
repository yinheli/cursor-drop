import { SITE } from '../data/site';
import { useI18n } from '../i18n/hooks';
import { siteAssetUrl } from '../lib/sitePaths';

export function SiteFooter({ variant }: { variant: 'home' | 'prompt' }) {
  const { lang, copy } = useI18n();
  const isHome = variant === 'home';
  const homeHref = (hash: string) => (isHome ? hash : `./${hash}`);

  return (
    <footer className="footer">
      <div className="wrap footer__in">
        <span>{copy.footer.tagline}</span>
        <nav className="footer__links" aria-label={copy.footer.navAria}>
          <a href={homeHref('#demo')}>{copy.footer.demo}</a>
          <a href={homeHref('#themes')}>{copy.footer.themes}</a>
          <a href={homeHref('#control')}>{copy.footer.control}</a>
          <a href={homeHref('#mini')}>{copy.footer.mini}</a>
          <a href={homeHref('#flow')}>{copy.footer.flow}</a>
          <a href={homeHref('#local')}>{copy.footer.local}</a>
          <a href={homeHref('#faq')}>{copy.footer.faq}</a>
          <a href="./prompt.html">{copy.footer.prompt}</a>
          <a href={SITE.repo} target="_blank" rel="noreferrer">
            {copy.footer.github}
          </a>
        </nav>
        <span className="footer__small">
          MIT OR Apache-2.0 ·{' '}
          <a href={siteAssetUrl('assets/fonts/OFL-familjen-grotesk.txt', lang)} target="_blank" rel="noreferrer">
            {copy.footer.fontLink}
          </a>
        </span>
      </div>
    </footer>
  );
}
