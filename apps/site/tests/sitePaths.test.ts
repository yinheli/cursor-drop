import { describe, expect, it } from 'bun:test';

import {
  languageFromPath,
  localizedPageUrl,
  pageFromPath,
  siteAssetUrl,
  sitePageCanonicalUrl,
} from '../src/lib/sitePaths';

describe('site path helpers', () => {
  it('derives language and page from pathname', () => {
    expect(languageFromPath('/cursor-drop/')).toBe('zh');
    expect(languageFromPath('/cursor-drop/en/')).toBe('en');
    expect(languageFromPath('/cursor-drop/en/prompt.html')).toBe('en');
    expect(pageFromPath('/cursor-drop/prompt.html')).toBe('prompt');
    expect(pageFromPath('/cursor-drop/en/prompt.html')).toBe('prompt');
    expect(pageFromPath('/cursor-drop/en/')).toBe('home');
  });

  it('builds canonical URLs and language-aware root asset URLs', () => {
    expect(sitePageCanonicalUrl('home', 'zh')).toBe('https://yinheli.com/cursor-drop/');
    expect(sitePageCanonicalUrl('home', 'en')).toBe('https://yinheli.com/cursor-drop/en/');
    expect(sitePageCanonicalUrl('prompt', 'en')).toBe(
      'https://yinheli.com/cursor-drop/en/prompt.html',
    );
    expect(siteAssetUrl('themes/yehang/preview.png', 'zh')).toBe('./themes/yehang/preview.png');
    expect(siteAssetUrl('./themes/yehang/preview.png', 'en')).toBe('../themes/yehang/preview.png');
  });

  it('switches language URLs while preserving hashes and other query params', () => {
    expect(
      localizedPageUrl('home', 'en', {
        href: 'https://yinheli.com/cursor-drop/#faq',
        pathname: '/cursor-drop/',
        search: '',
        hash: '#faq',
      }),
    ).toBe('/cursor-drop/en/#faq');
    expect(
      localizedPageUrl('prompt', 'zh', {
        href: 'https://yinheli.com/cursor-drop/en/prompt.html?lang=en',
        pathname: '/cursor-drop/en/prompt.html',
        search: '?lang=en',
        hash: '',
      }),
    ).toBe('/cursor-drop/prompt.html');
    expect(
      localizedPageUrl('prompt', 'en', {
        href: 'https://yinheli.com/cursor-drop/prompt.html?foo=1&lang=zh#ref',
        pathname: '/cursor-drop/prompt.html',
        search: '?foo=1&lang=zh',
        hash: '#ref',
      }),
    ).toBe('/cursor-drop/en/prompt.html?foo=1#ref');
  });

  it('handles directory URLs without a trailing slash', () => {
    expect(
      localizedPageUrl('home', 'zh', {
        href: 'https://yinheli.com/cursor-drop/en',
        pathname: '/cursor-drop/en',
        search: '',
        hash: '',
      }),
    ).toBe('/cursor-drop/');
    expect(
      localizedPageUrl('home', 'en', {
        href: 'https://yinheli.com/cursor-drop',
        pathname: '/cursor-drop',
        search: '',
        hash: '',
      }),
    ).toBe('/cursor-drop/en/');
  });
});
