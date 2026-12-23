import { useContext, useEffect } from 'react';

import type { Lang } from '../types';
import { htmlLang } from './language';
import { I18nContext, type I18nContextValue } from './context';
import { messages } from './messages';
import {
  sitePageCanonicalUrl,
  type SitePage,
} from '../lib/sitePaths';

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

function updateMeta(selector: string, content: string): void {
  const meta = document.querySelector(selector);
  if (meta) meta.setAttribute('content', content);
}

function setMeta(attr: 'name' | 'property', key: string, content: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attr, key);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', content);
}

function setCanonical(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function setHreflang(hreflang: string, href: string): void {
  let link = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].find(
    (item) => item.getAttribute('hreflang') === hreflang,
  );
  if (!link) {
    link = document.createElement('link');
    link.rel = 'alternate';
    link.setAttribute('hreflang', hreflang);
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function usePageMeta(
  title: string,
  description: string,
  lang?: Lang,
  page?: SitePage,
): void {
  useEffect(() => {
    document.title = title;
    updateMeta('meta[name="description"]', description);
    updateMeta('meta[property="og:title"]', title);
    updateMeta('meta[property="og:description"]', description);
    updateMeta('meta[name="twitter:title"]', title);
    updateMeta('meta[name="twitter:description"]', description);
    if (lang) {
      document.documentElement.lang = htmlLang(lang);
      updateMeta('meta[property="og:locale"]', lang === 'zh' ? 'zh_CN' : 'en_US');
      updateMeta(
        'meta[property="og:locale:alternate"]',
        lang === 'zh' ? 'en_US' : 'zh_CN',
      );
    }
    if (lang && page) {
      const canonical = sitePageCanonicalUrl(page, lang);
      const zhUrl = sitePageCanonicalUrl(page, 'zh');
      const enUrl = sitePageCanonicalUrl(page, 'en');
      const seo = messages[lang].seo;
      setCanonical(canonical);
      setMeta('property', 'og:url', canonical);
      setMeta('name', 'keywords', page === 'home' ? seo.keywords.home : seo.keywords.prompt);
      setMeta('property', 'og:image:alt', seo.ogImageAlt[page]);
      setMeta('name', 'twitter:image:alt', seo.ogImageAlt[page]);
      setHreflang('zh-CN', zhUrl);
      setHreflang('en', enUrl);
      setHreflang('x-default', zhUrl);
    }
  }, [title, description, lang, page]);
}
