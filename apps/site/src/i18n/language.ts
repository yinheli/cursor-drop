import type { Lang } from '../types';

/** Shared across desktop themes and the official site. */
export const LANGUAGE_STORAGE_KEY = 'cursordrop.lang';

export function normalizeLanguage(raw: string | null | undefined): Lang | null {
  if (!raw) return null;
  const value = raw.toLowerCase();
  if (value.startsWith('zh')) return 'zh';
  if (value.startsWith('en')) return 'en';
  return null;
}

export function detectBrowserLanguage(): Lang {
  if (typeof navigator === 'undefined') return 'zh';
  const candidates =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || ''];
  for (const candidate of candidates) {
    const normalized = normalizeLanguage(candidate);
    if (normalized) return normalized;
  }
  return 'zh';
}

export function readStoredLanguage(): Lang | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Optional `?lang=zh|en` override for shareable links. */
export function readQueryLanguage(search?: string): Lang | null {
  if (typeof window === 'undefined' && search === undefined) return null;
  try {
    const params = new URLSearchParams(
      search ?? (typeof window !== 'undefined' ? window.location.search : ''),
    );
    return normalizeLanguage(params.get('lang'));
  } catch {
    return null;
  }
}

export function detectLanguage(): Lang {
  return readQueryLanguage() ?? readStoredLanguage() ?? detectBrowserLanguage();
}

export function persistLanguage(lang: Lang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    /* private mode / storage unavailable */
  }
}

export function htmlLang(lang: Lang): string {
  return lang === 'zh' ? 'zh-CN' : 'en';
}

export function applyDocumentLanguage(lang: Lang): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = htmlLang(lang);
  }
}
