import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { Lang } from '../types';
import { I18nContext, type I18nContextValue } from './context';
import {
  applyDocumentLanguage,
  detectLanguage,
  persistLanguage,
  readQueryLanguage,
} from './language';
import { messages } from './messages';

export function I18nProvider({
  children,
  initialLang,
}: {
  children: ReactNode;
  initialLang?: Lang;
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

  const value = useMemo<I18nContextValue>(() => {
    const setLang = (next: Lang) => {
      setLangState(next);
      persistLanguage(next);
      applyDocumentLanguage(next);
    };
    return {
      lang,
      copy: messages[lang],
      setLang,
      toggleLang: () => setLang(lang === 'zh' ? 'en' : 'zh'),
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
