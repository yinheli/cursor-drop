import { useContext, useEffect } from 'react';

import { I18nContext, type I18nContextValue } from './context';

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function usePageMeta(title: string, description: string): void {
  useEffect(() => {
    document.title = title;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', description);
  }, [title, description]);
}
