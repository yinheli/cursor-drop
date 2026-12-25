import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { DemoStage } from '../src/components/DemoStage';
import { ControlSection } from '../src/components/ControlSection';
import { ImeSection } from '../src/components/ImeSection';
import { ThemesSection } from '../src/components/ThemesSection';
import { I18nProvider } from '../src/i18n/I18nProvider';
import { loadSiteContent } from '../scripts/lib/site-content';

let reducedMotion = false;

function stubMatchMedia() {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

beforeEach(() => {
  reducedMotion = false;
  stubMatchMedia();
});

afterEach(() => {
  cleanup();
});

describe('ImeSection', () => {
  it('switches examples and cancels a pending switch when the current tab is clicked', async () => {
    render(<ImeSection />);
    const raw = document.getElementById('imeRaw');
    const body = document.getElementById('imeBody');
    const weekly = screen.getByRole('button', { name: '写周报' });
    const errors = screen.getByRole('button', { name: '改报错' });

    fireEvent.click(errors);
    expect(body?.classList.contains('is-swapping')).toBe(true);
    fireEvent.click(weekly);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });
    expect(raw?.textContent).toContain('明天 那个 周报');
    expect(body?.classList.contains('is-swapping')).toBe(false);

    fireEvent.click(errors);
    await waitFor(
      () => {
        expect(document.getElementById('imeRaw')?.textContent).toContain('这段 报错');
        expect(document.getElementById('imeClean')?.textContent).toContain('是不是路径写错了');
        expect(document.getElementById('imeBody')?.classList.contains('is-swapping')).toBe(false);
      },
      { timeout: 600 },
    );
  });
});

describe('DemoStage', () => {
  it('auto-plays once after a delay, leaves the result with a subtle replay hint, then hands control to the user', async () => {
    reducedMotion = true;
    stubMatchMedia();
    render(<DemoStage />);
    const textarea = document.getElementById('phoneText') as HTMLTextAreaElement;
    const hint = document.getElementById('imeHint');

    expect(textarea.value).toBe('');
    expect(document.getElementById('phoneCount')?.textContent).toBe('0');
    expect(document.getElementById('sendBtn')?.textContent?.trim()).toBe('发送');
    expect(document.getElementById('demo')?.dataset.phase).toBe('idle');

    await waitFor(
      () => {
        expect(document.getElementById('demo')?.dataset.phase).toBe('sent');
        expect(document.getElementById('termText')?.textContent).not.toBe(
          'Try "fix typecheck errors"',
        );
      },
      { timeout: 1600 },
    );
    expect(document.getElementById('demo')?.getAttribute('aria-busy')).toBe('false');
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe('');
    expect(document.getElementById('phoneCount')?.textContent).toBe('0');
    expect(hint?.textContent).toBe('已落进电脑当前光标，历史可重发。');
    expect(document.querySelectorAll('.phone__bubble')).toHaveLength(2);
    expect(document.querySelector('.phone__bubble small')?.textContent).toBe('已落');
    const autoReplay = screen.getByRole('button', { name: /再试试/ });
    expect(autoReplay.id).toBe('retryBtn');
    expect(autoReplay.classList.contains('desk__replay')).toBe(true);

    fireEvent.click(autoReplay);
    expect(document.getElementById('demo')?.dataset.phase).toBe('idle');
    expect(document.getElementById('demo')?.getAttribute('aria-busy')).toBe('false');
    expect(document.getElementById('retryBtn')).toBeNull();
    expect(document.querySelectorAll('.phone__bubble')).toHaveLength(1);
    expect(document.querySelector('.phone__bubble')?.textContent).toBe('先把首页 hero 的文案收一收。');
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe('');
    expect(document.getElementById('phoneCount')?.textContent).toBe('0');
    expect(document.getElementById('imeMode')?.textContent).toBe('语音输入');
    expect(hint?.textContent).toBe('');
    expect(document.getElementById('sendBtn')?.textContent?.trim()).toBe('发送');
    expect(document.getElementById('termText')?.textContent).toBe('Try "fix typecheck errors"');
    expect(document.getElementById('termText')?.classList.contains('is-placeholder')).toBe(true);
    expect(document.getElementById('termPanel')?.classList.contains('is-fresh')).toBe(false);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(document.getElementById('demo')?.dataset.phase).toBe('idle');
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe('');

    fireEvent.click(document.getElementById('imeMic') as HTMLButtonElement);
    const listened = '看看这个报错：找不到本地配置，先别改代码，把路径补回来。';
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe(listened);
    expect(hint?.textContent).toBe('听写好了，可以改一改再发送。');
    expect(document.getElementById('imeHint')?.scrollWidth).toBeLessThanOrEqual(
      (document.getElementById('imeHint')?.clientWidth ?? 0) + 1,
    );

    fireEvent.change(textarea, { target: { value: '   ' } });
    fireEvent.click(document.getElementById('sendBtn') as HTMLButtonElement);
    expect(document.getElementById('demo')?.dataset.phase).toBe('error');
    expect(hint?.textContent).toBe('还没写内容，先写一句再发送。');
    expect(document.getElementById('termText')?.classList.contains('is-placeholder')).toBe(true);
    expect(document.querySelectorAll('.phone__bubble')).toHaveLength(1);

    fireEvent.change(textarea, { target: { value: listened } });
    fireEvent.click(document.getElementById('sendBtn') as HTMLButtonElement);
    await waitFor(
      () => {
        expect(document.getElementById('demo')?.dataset.phase).toBe('sent');
        expect(document.getElementById('termText')?.textContent).toBe(listened);
      },
      { timeout: 800 },
    );
    expect(document.getElementById('termPanel')?.classList.contains('is-fresh')).toBe(true);
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe('');
    expect(document.getElementById('phoneCount')?.textContent).toBe('0');
    const bubbles = document.querySelectorAll('.phone__bubble');
    expect(bubbles).toHaveLength(2);
    expect(bubbles[1]?.querySelector('small')?.textContent).toBe('已落');
    expect(screen.getByRole('button', { name: /再试试/ }).id).toBe('retryBtn');

    fireEvent.click(screen.getByRole('button', { name: /再试试/ }));
    expect(document.getElementById('demo')?.dataset.phase).toBe('idle');
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe('');
    expect(document.querySelectorAll('.phone__bubble')).toHaveLength(1);
    expect(document.getElementById('termText')?.classList.contains('is-placeholder')).toBe(true);
  });

  it('renders the demo in English when the site language is en', () => {
    reducedMotion = true;
    stubMatchMedia();
    render(
      <I18nProvider initialLang="en">
        <DemoStage />
      </I18nProvider>,
    );
    expect((document.getElementById('phoneText') as HTMLTextAreaElement).value).toBe('');
    expect(document.querySelector('.phone__count')?.textContent).toBe('0 chars');
    expect(document.getElementById('sendBtn')?.textContent?.trim()).toBe('Send');
    expect(document.querySelector('.phone__bubble')?.textContent).toBe(
      'Tighten up the homepage hero copy first.',
    );
    expect(document.getElementById('imeMode')?.textContent).toBe('Voice input');
    expect(document.querySelector('.phone__logo')?.textContent).toBe('Cursor Drop');
  });

  it('counts emoji as one character each and lets the user cancel the pending auto demo', () => {
    reducedMotion = true;
    stubMatchMedia();
    render(<DemoStage />);
    const textarea = document.getElementById('phoneText') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'hi 👋 耳语' } });
    expect(document.getElementById('phoneCount')?.textContent).toBe('7');
    expect(document.getElementById('imeMode')?.textContent).toBe('语音输入');
  });
});

describe('ControlSection', () => {
  it('presents the remote trackpad scenarios and mock control page in both languages', () => {
    render(<ControlSection />);
    expect(document.querySelector('#w-control')?.textContent).toContain('离开键盘');
    expect(document.querySelectorAll('.control__points li')).toHaveLength(3);
    expect(document.querySelectorAll('.control__facts li')).toHaveLength(3);
    expect(document.querySelector('.control__visual')?.getAttribute('aria-label')).toContain('触控板');
    cleanup();
    render(
      <I18nProvider initialLang="en">
        <ControlSection />
      </I18nProvider>,
    );
    expect(document.querySelector('#w-control')?.textContent).toContain('Step away from the desk');
    expect(document.querySelectorAll('.control__points li')).toHaveLength(3);
    expect(document.querySelector('.control__phone-tabs .is-active')?.textContent).toBe('Control');
  });
});

describe('ThemesSection', () => {
  it('renders the real five themes and switches the preview with pressed state', () => {
    const content = loadSiteContent();
    render(
      <ThemesSection themes={content.themes} defaultThemeId={content.defaultThemeId} />,
    );
    const picks = screen.getAllByRole('button').filter((button) =>
      button.classList.contains('themes__pick'),
    );
    expect(picks).toHaveLength(5);
    const defaultPick = picks.find((button) => button.getAttribute('aria-pressed') === 'true');
    expect(defaultPick?.textContent).toContain('夜航');
    expect(document.querySelector('.themes__phone img')?.getAttribute('src')).toBe(
      './themes/yehang/preview.png',
    );
    expect(document.querySelector('.themes__info h3')?.textContent).toContain('夜航');
    expect(document.querySelector('.themes__default')?.textContent).toBe('默认主题');

    fireEvent.click(screen.getByRole('button', { name: /速递/ }));
    expect(screen.getByRole('button', { name: /速递/ }).getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.themes__phone img')?.getAttribute('src')).toBe(
      './themes/sudi/preview.png',
    );
    expect(document.querySelector('.themes__info h3')?.textContent).toContain('速递');
    expect(document.querySelectorAll('.themes__tags li')).toHaveLength(3);
    expect(document.querySelector('.themes__meta')).toBeNull();
  });
});
