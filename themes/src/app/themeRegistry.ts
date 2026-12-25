import type { ThemeRegistration, ThemeRuntime } from './types';

export const BUILTIN_THEMES = {
  jian: {
    meta: {
      title: { zh: '落字 · 笺', en: 'CursorDrop · Slip' },
      themeColor: '#f2ebde',
      colorScheme: 'light',
    },
    swatch: { bg: '#f1e9da', ink: '#211c17', accent: '#b23a27' },
    load: () => import('../../jian/theme'),
  },
  yehang: {
    meta: {
      title: { zh: '落字 · 夜航', en: 'CursorDrop · Nightflight' },
      themeColor: '#08100e',
      colorScheme: 'dark',
    },
    swatch: { bg: '#08100e', ink: '#e7efe9', accent: '#9fe3bd' },
    load: () => import('../../yehang/theme'),
  },
  sudi: {
    meta: {
      title: { zh: '落字 · 速递', en: 'CursorDrop · Courier' },
      themeColor: '#f5df48',
      colorScheme: 'light',
    },
    swatch: { bg: '#f5df48', ink: '#101010', accent: '#1f3de0' },
    load: () => import('../../sudi/theme'),
  },
  liuxian: {
    meta: {
      title: { zh: '落字 · 流线', en: 'CursorDrop · Streamline' },
      themeColor: '#e7f0ed',
      colorScheme: 'light',
    },
    swatch: { bg: '#e7f0ed', ink: '#17312f', accent: '#dd6443' },
    load: () => import('../../liuxian/theme'),
  },
  luozitai: {
    meta: {
      title: { zh: '落字 · 落字台', en: 'CursorDrop · Type Deck' },
      themeColor: '#d6d0c3',
      colorScheme: 'light',
    },
    swatch: { bg: '#d6d0c3', ink: '#22241f', accent: '#ff6a3d' },
    load: () => import('../../luozitai/theme'),
  },
} as const satisfies Record<string, ThemeRegistration>;

export type ThemeId = keyof typeof BUILTIN_THEMES;
export const DEFAULT_THEME_ID: ThemeId = 'yehang';

export function isBuiltinThemeId(value: string): value is ThemeId {
  return Object.prototype.hasOwnProperty.call(BUILTIN_THEMES, value);
}

export async function loadBuiltinTheme(id: ThemeId): Promise<ThemeRuntime> {
  const entry = BUILTIN_THEMES[id];
  const { default: definition } = await entry.load();
  return {
    id,
    meta: entry.meta,
    swatch: entry.swatch,
    definition,
  };
}
