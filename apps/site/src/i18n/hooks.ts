import { useContext, useEffect } from 'react';

import type { Lang } from '../types';
import { htmlLang } from './language';
import { I18nContext, type I18nContextValue } from './context';

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

function updateMeta(selector: string, content: string): void {
  const meta = document.querySelector(selector);
  if (meta) meta.setAttribute('content', content);
}

export function usePageMeta(title: string, description: string, lang?: Lang): void {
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
  }, [title, description, lang]);
}
