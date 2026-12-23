import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { Lang } from '../types';
import { I18nContext, type I18nContextValue } from './context';
import {
  applyDocumentLanguage,
  detectLanguage,
  persistLanguage,
  readQueryLanguage,
} from './language';
import { languageFromPath, replaceLanguageUrl, type SitePage } from '../lib/sitePaths';
import { messages } from './messages';

export function I18nProvider({
  children,
  initialLang,
  page,
}: {
  children: ReactNode;
  initialLang?: Lang;
  page?: SitePage;
}) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (initialLang) return initialLang;
    const queryLang = readQueryLanguage();
    if (queryLang) {
      persistLanguage(queryLang);
      return queryLang;
    }
    return detectLanguage();
  });

  useEffect(() => {
    applyDocumentLanguage(lang);
  }, [lang]);

  useEffect(() => {
    if (!page || typeof window === 'undefined') return;
    const onPopState = () => {
      const next = languageFromPath(window.location.pathname);
      setLangState(next);
      persistLanguage(next);
      applyDocumentLanguage(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [page]);

  const value = useMemo<I18nContextValue>(() => {
    const setLang = (next: Lang) => {
      setLangState(next);
      persistLanguage(next);
      applyDocumentLanguage(next);
      if (page) replaceLanguageUrl(page, next, 'push');
    };
    return {
      lang,
      copy: messages[lang],
      setLang,
      toggleLang: () => setLang(lang === 'zh' ? 'en' : 'zh'),
    };
  }, [lang, page]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
