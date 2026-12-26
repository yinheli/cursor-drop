import { createRoot } from 'react-dom/client';

import { ThemeApp } from './app/ThemeApp';
import {
  DEFAULT_THEME_ID,
  isBuiltinThemeId,
  loadBuiltinTheme,
} from './app/themeRegistry';
import { applyThemeDocument } from './app/themeDocument';
import { installViewportSync, preventPageZoom } from './app/viewport';
import { getLanguage } from './i18n';
import './styles/index.css';

installViewportSync();
preventPageZoom();

const root = createRoot(document.getElementById('root')!);
const rawId = document.documentElement.dataset.theme || DEFAULT_THEME_ID;

function renderThemeLoadError(message: string): void {
  root.render(
    <main style={{ padding: '24px', fontFamily: 'sans-serif' }}>
      <h1>落字</h1>
      <p role="alert">{message}</p>
    </main>,
  );
}

if (!isBuiltinThemeId(rawId)) {
  console.error('Theme is not registered in the built-in theme registry:', rawId);
  renderThemeLoadError('主题未注册，请重新选择主题。');
} else {
  void loadBuiltinTheme(rawId)
    .then((theme) => {
      applyThemeDocument(theme.meta, getLanguage());
      root.render(<ThemeApp theme={theme} />);
    })
    .catch((error: unknown) => {
      console.error('Failed to load theme', error);
      renderThemeLoadError('主题加载失败，请重新打开面板或重新选择主题。');
    });
}
