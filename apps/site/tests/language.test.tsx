import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'bun:test';

import { SiteHeader } from '../src/components/SiteHeader';
import { I18nProvider } from '../src/i18n/I18nProvider';
import {
  LANGUAGE_STORAGE_KEY,
  detectBrowserLanguage,
  detectLanguage,
  normalizeLanguage,
  readQueryLanguage,
} from '../src/i18n/language';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.lang = 'zh-CN';
  window.history.replaceState(null, '', '/');
  Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true });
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
    Object.defineProperty(navigator, 'languages', { value: ['fr-FR', 'en-GB'], configurable: true });
    expect(detectBrowserLanguage()).toBe('en');
    Object.defineProperty(navigator, 'languages', { value: ['zh-TW', 'en'], configurable: true });
    expect(detectBrowserLanguage()).toBe('zh');
    Object.defineProperty(navigator, 'languages', { value: [], configurable: true });
    Object.defineProperty(navigator, 'language', { value: 'fr', configurable: true });
    expect(detectBrowserLanguage()).toBe('zh');
  });

  it('reads a shareable ?lang= override', () => {
    expect(readQueryLanguage('?lang=en')).toBe('en');
    expect(readQueryLanguage('?lang=zh-CN')).toBe('zh');
    expect(readQueryLanguage('?lang=fr')).toBeNull();
    expect(readQueryLanguage('')).toBeNull();
  });

  it('lets a stored preference override browser language', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'zh');
    expect(detectLanguage()).toBe('zh');
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    expect(detectLanguage()).toBe('en');
    window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    Object.defineProperty(navigator, 'languages', { value: ['zh-CN'], configurable: true });
    expect(detectLanguage()).toBe('zh');
  });

  it('toggles the site language, updates document lang and persists it', () => {
    Object.defineProperty(navigator, 'languages', { value: ['zh-CN'], configurable: true });
    render(
      <I18nProvider initialLang="zh">
        <SiteHeader page="home" />
      </I18nProvider>,
    );
    const switchBtn = screen.getByRole('link', { name: 'Switch to English' });
    expect(switchBtn.textContent).toBe('EN');
    fireEvent.click(switchBtn);
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
    expect(screen.getByRole('link', { name: '切换到中文' }).textContent).toBe('中');
    expect(screen.getByRole('link', { name: 'Features' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '切换到中文' }));
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('zh');
  });
});
