import { SITE } from '../data/site.ts';
import type { Lang } from '../types';

export type SitePage = 'home' | 'prompt';

export const SITE_PAGE_PATHS: Record<Lang, Record<SitePage, string>> = {
  zh: { home: '', prompt: 'prompt.html' },
  en: { home: 'en/', prompt: 'en/prompt.html' },
};

export function sitePagePath(page: SitePage, lang: Lang): string {
  return SITE_PAGE_PATHS[lang][page];
}

export function sitePageCanonicalUrl(page: SitePage, lang: Lang): string {
  return `${SITE.url}${sitePagePath(page, lang)}`;
}

export function siteRootPrefix(lang: Lang): string {
  return lang === 'en' ? '../' : './';
}

/** Resolve a public asset stored at the site root for the current language page. */
export function siteAssetUrl(assetPath: string, lang: Lang): string {
  return `${siteRootPrefix(lang)}${assetPath.replace(/^\.\//, '')}`;
}

export function languageFromPath(pathname: string): Lang {
  return /(^|\/)en(\/|$)/.test(pathname) ? 'en' : 'zh';
}

export function pageFromPath(pathname: string): SitePage {
  return /(^|\/)prompt\.html$/.test(pathname) ? 'prompt' : 'home';
}

/** Build the localized URL for a page, preserving non-language query params and the hash. */
export function localizedPageUrl(
  page: SitePage,
  lang: Lang,
  current: { href: string; pathname: string; search: string; hash: string },
): string {
  const currentLang = languageFromPath(current.pathname);
  const basePath =
    current.pathname.endsWith('/') || /\.html$/.test(current.pathname)
      ? current.pathname
      : `${current.pathname}/`;
  const origin = new URL(current.href).origin;
  const root = new URL(siteRootPrefix(currentLang), `${origin}${basePath}`);
  const target = new URL(sitePagePath(page, lang), root);
  const params = new URLSearchParams(current.search);
  params.delete('lang');
  const query = params.toString();
  target.search = query ? `?${query}` : '';
  target.hash = current.hash;
  return `${target.pathname}${target.search}${target.hash}`;
}

export function replaceLanguageUrl(page: SitePage, lang: Lang, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined') return;
  const current = window.location;
  const next = localizedPageUrl(page, lang, {
    href: current.href,
    pathname: current.pathname,
    search: current.search,
    hash: current.hash,
  });
  const currentUrl = `${current.pathname}${current.search}${current.hash}`;
  if (next === currentUrl) return;
  if (mode === 'push') window.history.pushState(null, '', next);
  else window.history.replaceState(null, '', next);
}
