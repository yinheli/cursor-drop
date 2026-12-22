import { createRoot } from 'react-dom/client';

import { ThemeApp } from './app/ThemeApp';
import { applyThemeDocument } from './app/themeDocument';
import { installViewportSync } from './app/viewport';
import type { ThemeDefinition, ThemeId } from './app/types';
import { getLanguage } from './i18n';
import './styles/index.css';

const loaders: Record<ThemeId, () => Promise<{ default: ThemeDefinition }>> = {
  jian: () => import('../jian/theme'),
  liuxian: () => import('../liuxian/theme'),
  sudi: () => import('../sudi/theme'),
  luozitai: () => import('../luozitai/theme'),
  yehang: () => import('../yehang/theme'),
};

installViewportSync();

const DEFAULT_THEME_ID: ThemeId = 'yehang';
const rawId = document.documentElement.dataset.theme || DEFAULT_THEME_ID;
const themeId: ThemeId =
  rawId in loaders ? (rawId as ThemeId) : DEFAULT_THEME_ID;
const root = createRoot(document.getElementById('root')!);

void loaders[themeId]()
  .then(({ default: definition }) => {
    applyThemeDocument(definition.meta, getLanguage());
    root.render(<ThemeApp definition={definition} />);
  })
  .catch((error: unknown) => {
    console.error('Failed to load theme', error);
    root.render(
      <main style={{ padding: '24px', fontFamily: 'sans-serif' }}>
        <h1>落字</h1>
        <p role="alert">主题加载失败，请重新打开面板或重新选择主题。</p>
      </main>,
    );
  });

export type { ThemeDefinition };
