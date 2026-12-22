import type { Language } from '../i18n';
import type { ThemeMeta } from './types';

export function applyThemeDocument(meta: ThemeMeta, lang: Language): void {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = meta.title[lang];
  const colorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (colorMeta) colorMeta.content = meta.themeColor;
  const schemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (schemeMeta) schemeMeta.content = meta.colorScheme;
}
