import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './styles/site.css';
import './styles/prompt.css';
import { I18nProvider } from './i18n/I18nProvider';
import { applyDocumentLanguage, detectLanguage } from './i18n/language';
import { PromptPage } from './pages/PromptPage';

applyDocumentLanguage(detectLanguage());

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root container');

createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <PromptPage />
    </I18nProvider>
  </StrictMode>,
);
