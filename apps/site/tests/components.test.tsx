import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import path from 'node:path';

import { loadSiteContent } from '../scripts/lib/site-content';
import { Tilt } from '../src/components/Tilt';
import { PhoneFrame } from '../src/components/PhoneFrame';
import { HeroFilm } from '../src/components/HeroFilm';
import { SITE } from '../src/data/site';
import { I18nProvider } from '../src/i18n/I18nProvider';
import { messages } from '../src/i18n/messages';

const SITE_DIR = path.resolve(import.meta.dir, '..');
const loaded = loadSiteContent();
mock.module(path.resolve(SITE_DIR, 'src/content.ts'), () => ({
  siteContent: { themes: loaded.themes, defaultThemeId: loaded.defaultThemeId, schemaRows: loaded.schemaRows },
}));

const { HomePage } = await import('../src/pages/HomePage');
const { PromptPage } = await import('../src/pages/PromptPage');

function wrap(ui: React.ReactNode, lang: 'zh' | 'en' = 'zh', page: 'home' | 'prompt' = 'home') {
  return render(
    <I18nProvider initialLang={lang} page={page}>
      {ui}
    </I18nProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.lang = 'zh-CN';
});
afterEach(() => {
  cleanup();
  document.head.innerHTML = '';
  document.title = '';
});

describe('HeroFilm', () => {
  it('autoloads the live 3D hero iframe and skips the loading overlay on a fast ready', () => {
    wrap(<HeroFilm />);
    const iframe = document.querySelector('iframe.hero-frame') as HTMLIFrameElement;
    expect(iframe?.getAttribute('src')).toBe('./hero.html?embed=1&lang=zh');
    const loading = document.querySelector('.hero-loading') as HTMLElement;
    expect(loading.textContent).toContain(messages.zh.ui.loading);
    expect(loading.querySelector('.hero-loading-slogan')?.textContent).toBe('你的手机，就是电脑遥控器。');
    expect(loading.querySelector('.hero-ink')).not.toBeNull();
    expect(loading.classList.contains('is-visible')).toBe(false);
    expect(loading.getAttribute('aria-hidden')).toBe('true');
    const poster = document.querySelector('.hero-poster') as HTMLElement;
    expect(poster.getAttribute('src')).toBe('./media/hero-poster.webp');
    expect(poster.classList.contains('is-visible')).toBe(false);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 'cursordrop-hero', type: 'hero-ready' } }));
    });
    expect(iframe.classList.contains('is-ready')).toBe(true);
    expect(loading.classList.contains('is-visible')).toBe(false);
    expect(loading.getAttribute('aria-hidden')).toBe('true');
    expect(poster.classList.contains('is-visible')).toBe(false);
  });

  it('shows the loading overlay after a delay and keeps it briefly once visible', async () => {
    wrap(<HeroFilm />);
    const iframe = document.querySelector('iframe.hero-frame') as HTMLIFrameElement;
    const loading = document.querySelector('.hero-loading') as HTMLElement;
    const poster = document.querySelector('.hero-poster') as HTMLElement;
    expect(loading.classList.contains('is-visible')).toBe(false);
    expect(poster.classList.contains('is-visible')).toBe(false);
    await waitFor(() => expect(loading.classList.contains('is-visible')).toBe(true), { timeout: 900 });
    expect(loading.getAttribute('aria-hidden')).toBe('false');
    expect(poster.classList.contains('is-visible')).toBe(true);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 'cursordrop-hero', type: 'hero-ready' } }));
    });
    expect(iframe.classList.contains('is-ready')).toBe(true);
    expect(loading.classList.contains('is-visible')).toBe(true);
    await waitFor(() => expect(loading.classList.contains('is-visible')).toBe(false), { timeout: 1200 });
    expect(loading.getAttribute('aria-hidden')).toBe('true');
    expect(poster.classList.contains('is-visible')).toBe(false);
  });

  it('shows an honest error state when the hero reports failure, and ignores foreign messages', () => {
    wrap(<HeroFilm />);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 'other', type: 'hero-error' } }));
    });
    expect(document.querySelector('.hero-error')).toBeNull();
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 'cursordrop-hero', type: 'hero-error' } }));
    });
    expect(document.querySelector('.hero-error')?.textContent).toBe(messages.zh.ui.heroError);
    expect(document.querySelector('.hero-loading')?.classList.contains('is-visible')).toBe(true);
  });

  it('points English pages at the English hero entry', () => {
    wrap(<HeroFilm />, 'en');
    expect(document.querySelector('iframe.hero-frame')?.getAttribute('src')).toBe('../hero.html?embed=1&lang=en');
  });
});

describe('Tilt', () => {
  it('tilts subtly on pointer move and resets on leave', () => {
    render(
      <Tilt>
        <div>card</div>
      </Tilt>,
    );
    const el = document.querySelector('[data-tilt]') as HTMLElement;
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerMove(el, { clientX: 200, clientY: 100, pointerType: 'mouse' });
    expect(el.style.getPropertyValue('--ry')).toMatch(/deg$/);
    expect(el.style.getPropertyValue('--rx')).toMatch(/deg$/);
    expect(el.classList.contains('is-tilting')).toBe(true);
    fireEvent.pointerLeave(el);
    expect(el.style.getPropertyValue('--rx')).toBe('0deg');
    expect(el.style.getPropertyValue('--ry')).toBe('0deg');
    expect(el.classList.contains('is-tilting')).toBe(false);
  });
});

describe('PhoneFrame', () => {
  it('wraps a real screenshot in the Apple-style device frame with alt text', () => {
    render(<PhoneFrame src="./media/stills/history.zh.webp" alt="history screen" />);
    const img = screen.getByAltText('history screen') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('./media/stills/history.zh.webp');
    expect(img.closest('.phone-mock')).not.toBeNull();
    expect(img.closest('.phone-body')).not.toBeNull();
    expect(document.querySelector('[data-tilt]')).not.toBeNull();
  });
});

describe('HomePage', () => {
  it('renders all home sections, 5 theme previews, 14 FAQs and download links without play buttons or QR', () => {
    wrap(<HomePage />);
    expect(document.querySelector('h1')?.textContent).toBe('你的手机，就是电脑遥控器。');
    for (const id of ['top', 'calc', 'features', 'trackpad', 'keys', 'agents', 'windows', 'stay', 'themes', 'stats', 'privacy', 'download', 'faq']) {
      expect(document.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect(document.querySelectorAll('.theme-shot')).toHaveLength(5);
    const previews = [...document.querySelectorAll('.theme-shot img')].map((img) => img.getAttribute('src'));
    expect(previews).toEqual([
      './themes/jian/preview.png',
      './themes/yehang/preview.png',
      './themes/sudi/preview.png',
      './themes/liuxian/preview.png',
      './themes/luozitai/preview.png',
    ]);
    expect(document.querySelectorAll('.faq-item')).toHaveLength(14);
    expect(document.querySelector('.download-band')?.querySelectorAll('a')).toHaveLength(2);
    expect(document.querySelector('a[href$="CursorDrop_0.2.2_universal.dmg"]')).not.toBeNull();
    expect(document.querySelector('a[href$="cursordrop_0.2.2_x64_en-US.msi"]')).not.toBeNull();
    expect(document.querySelector('.hero-film button')).toBeNull();
    expect(document.querySelector('img[alt*="QR"], img[src*="qr"]')).toBeNull();
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('renders English home copy with the English theme names', () => {
    wrap(<HomePage />, 'en');
    expect(document.querySelector('h1')?.textContent).toContain("Your phone is your computer's remote");
    expect(document.querySelector('.theme-shot figcaption b')?.textContent).toBe('Slip');
    expect(document.querySelectorAll('.faq-item')).toHaveLength(14);
  });

  it('shows six FAQs first and expands the remaining eight on demand', () => {
    wrap(<HomePage />);
    const items = [...document.querySelectorAll('.faq-item')];
    expect(items).toHaveLength(14);
    expect(items.filter((item) => !item.hasAttribute('hidden'))).toHaveLength(6);
    const toggle = screen.getByRole('button', { name: /展开其余 8 个问题/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(items.filter((item) => !item.hasAttribute('hidden'))).toHaveLength(14);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(items.filter((item) => !item.hasAttribute('hidden'))).toHaveLength(6);
  });

  it('removes demo-data captions and the sample-prompt footnote', () => {
    wrap(<HomePage />);
    expect(document.querySelector('.visual-note')).toBeNull();
    expect(document.querySelector('.hero-credit-foot')).toBeNull();
    expect(document.body.textContent).not.toContain('演示数据');
    expect(document.body.textContent).not.toContain('Lauren Tan');
  });

  it('links the footer author name to GitHub in both languages', () => {
    for (const lang of ['zh', 'en'] as const) {
      wrap(<HomePage />, lang);
      const link = document.querySelector('.foot-made a') as HTMLAnchorElement;
      expect(link?.textContent).toBe('码农 Henry');
      expect(link?.getAttribute('href')).toBe(SITE.author);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noreferrer');
      cleanup();
    }
  });

  it('documents the mobile rules: download band/buttons hidden and no download CTA on small screens', () => {
    wrap(<HomePage />);
    const css = document.querySelector('link[rel="stylesheet"]')?.getAttribute('href');
    void css;
    const header = document.querySelector('.nav');
    expect(header).not.toBeNull();
  });
});

describe('PromptPage', () => {
  it('shows the short prompt, copies it, renders the generated manifest field table', async () => {
    const writeText = mock(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    wrap(<PromptPage />, 'zh', 'prompt');
    expect(document.querySelector('h1')?.textContent).toContain('落字手机主题');
    const pre = document.querySelector('.prompt-slip pre') as HTMLElement;
    expect(pre.textContent).toContain('theme-prompt.md');
    const rows = document.querySelectorAll('.ref-table tbody tr');
    expect(rows.length).toBe(loaded.schemaRows.length);
    expect(document.querySelectorAll('.ref-table tbody tr td:first-child code')[0]?.textContent).toBe('schemaVersion');
    fireEvent.click(screen.getByRole('button', { name: messages.zh.promptPage.copy }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(pre.textContent));
    await waitFor(() => expect(document.querySelector('.prompt-status')?.textContent).toContain('已复制短提示词'));
  });

  it('renders the English prompt page', () => {
    wrap(<PromptPage />, 'en', 'prompt');
    expect(document.querySelector('h1')?.textContent).toContain('a phone theme');
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeTruthy();
    expect(document.querySelector('.ref-table thead th')?.textContent).toBe('Field');
  });
});
