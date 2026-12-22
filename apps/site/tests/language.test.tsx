import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { SiteHeader } from '../src/components/SiteHeader';
import { I18nProvider } from '../src/i18n/I18nProvider';
import {
  LANGUAGE_STORAGE_KEY,
  detectBrowserLanguage,
  detectLanguage,
  normalizeLanguage,
  readQueryLanguage,
} from '../src/i18n/language';

function setBrowserLanguages(languages: string[]) {
  Object.defineProperty(window.navigator, 'languages', {
    configurable: true,
    value: languages,
  });
  Object.defineProperty(window.navigator, 'language', {
    configurable: true,
    value: languages[0] ?? '',
  });
}

beforeEach(() => {
  window.localStorage.clear();
  setBrowserLanguages(['en-US', 'en']);
  document.documentElement.lang = 'zh-CN';
});

afterEach(() => {
  cleanup();
});

describe('language preference', () => {
  it('normalizes stored and browser language tags', () => {
    expect(normalizeLanguage('zh-CN')).toBe('zh');
    expect(normalizeLanguage('zh')).toBe('zh');
    expect(normalizeLanguage('en-GB')).toBe('en');
    expect(normalizeLanguage('fr-FR')).toBeNull();
    expect(normalizeLanguage(null)).toBeNull();
  });

  it('detects the first supported browser language and falls back to zh', () => {
    setBrowserLanguages(['fr-FR', 'en-US']);
    expect(detectBrowserLanguage()).toBe('en');
    setBrowserLanguages(['en-US', 'zh-CN']);
    expect(detectBrowserLanguage()).toBe('en');
    setBrowserLanguages(['fr-FR', 'ja-JP']);
    expect(detectBrowserLanguage()).toBe('zh');
  });

  it('reads a shareable ?lang= override', () => {
    expect(readQueryLanguage('?lang=en')).toBe('en');
    expect(readQueryLanguage('?lang=zh-CN')).toBe('zh');
    expect(readQueryLanguage('?lang=fr')).toBeNull();
    expect(readQueryLanguage('')).toBeNull();
  });

  it('lets a stored preference override browser language', () => {
    setBrowserLanguages(['zh-CN']);
    expect(detectLanguage()).toBe('zh');
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    expect(detectLanguage()).toBe('en');
    setBrowserLanguages(['en-US']);
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'zh');
    expect(detectLanguage()).toBe('zh');
  });

  it('toggles the site language immediately and persists it', () => {
    setBrowserLanguages(['zh-CN']);
    render(
      <I18nProvider>
        <SiteHeader variant="home" />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: 'Switch to English' }).textContent).toBe('EN');
    expect(screen.getByRole('link', { name: '演示' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh-CN');

    fireEvent.click(screen.getByRole('button', { name: 'Switch to English' }));
    expect(screen.getByRole('button', { name: '切换到中文' }).textContent).toBe('中');
    expect(screen.getByRole('link', { name: 'Demo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: '切换到中文' }));
    expect(screen.getByRole('link', { name: '演示' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('zh');
  });
});
