export type Lang = 'zh' | 'en';

export interface LocalizedText {
  zh: string;
  en: string;
}

export interface ThemeManifest {
  schemaVersion: 1;
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  version: string;
  author: string;
  license: string;
  entry: 'index.html';
  preview: 'preview.png';
  order: number;
  featured?: boolean;
  minAppVersion: string;
  tags: string[];
}

export interface SiteTheme {
  id: string;
  order: number;
  featured: boolean;
  name: LocalizedText;
  description: LocalizedText;
  version: string;
  author: string;
  license: string;
  entry: string;
  preview: string;
  minAppVersion: string;
  tags: string[];
  previewWidth: number;
  previewHeight: number;
  previewUrl: string;
  isDefault: boolean;
  manifest: ThemeManifest;
}

export interface SchemaRow {
  name: string;
  required: boolean;
  constraint: LocalizedText;
  note: LocalizedText;
}

export interface PromptVariant {
  text: string;
  charCount: number;
}

export interface SiteContent {
  themes: SiteTheme[];
  defaultThemeId: string;
  schemaRows: SchemaRow[];
}
