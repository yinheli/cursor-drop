import { renderToString } from 'react-dom/server';

import { I18nProvider } from './i18n/I18nProvider';
import type { SitePage } from './lib/sitePaths';
import { HomePage } from './pages/HomePage';
import { PromptPage } from './pages/PromptPage';
import type { Lang } from './types';

export function renderSitePage(page: SitePage, lang: Lang): string {
  const app = page === 'home' ? <HomePage /> : <PromptPage />;
  return renderToString(
    <I18nProvider initialLang={lang} page={page}>
      {app}
    </I18nProvider>,
  );
}
