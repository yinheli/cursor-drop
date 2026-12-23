import { StrictMode, type ReactNode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';

import { I18nProvider } from './i18n/I18nProvider';
import { applyDocumentLanguage, readQueryLanguage } from './i18n/language';
import {
  languageFromPath,
  replaceLanguageUrl,
  type SitePage,
} from './lib/sitePaths';

export function mountSite(page: SitePage, app: ReactNode): void {
  const container = document.getElementById('root');
  if (!container) throw new Error('Missing #root container');

  const pathLang = languageFromPath(window.location.pathname);
  const queryLang = readQueryLanguage();
  const initialLang = queryLang ?? pathLang;
  if (queryLang && queryLang !== pathLang) {
    replaceLanguageUrl(page, queryLang, 'replace');
  }

  applyDocumentLanguage(initialLang);

  const tree = (
    <StrictMode>
      <I18nProvider initialLang={initialLang} page={page}>
        {app}
      </I18nProvider>
    </StrictMode>
  );

  if (container.dataset.prerendered === 'true') {
    hydrateRoot(container, tree);
  } else {
    createRoot(container).render(tree);
  }
}
