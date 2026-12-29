import { describe, expect, it } from 'bun:test';

import { analyticsPlugin, analyticsTags } from '../scripts/vite-plugin-analytics';

describe('site analytics', () => {
  it('injects gtag only when a measurement ID is configured', () => {
    const disabled = analyticsPlugin(undefined).transformIndexHtml;
    expect(typeof disabled).toBe('function');
    if (typeof disabled === 'function') {
      expect(
        disabled.call({} as never, '', { path: '', filename: '', server: undefined } as never),
      ).toEqual([]);
    }
  });

  it('renders the official Google tag snippet with the measurement ID', () => {
    const tags = analyticsTags('G-ABC123');
    expect(tags).toHaveLength(2);
    expect(tags[0]?.attrs?.src).toBe(
      'https://www.googletagmanager.com/gtm.js?id=G-ABC123',
    );
    expect(tags[0]?.injectTo).toBe('head-prepend');
    expect(tags[1]?.injectTo).toBe('head-prepend');
    expect(tags[1]?.children).toContain("gtag('js', new Date())");
  });


  it('does not inject analytics into the embedded hero iframe document', () => {
    const hook = analyticsPlugin('G-ABC123').transformIndexHtml;
    expect(typeof hook).toBe('function');
    const fn = hook as unknown as (html: string, ctx: { filename: string }) => unknown;
    expect(fn('', { filename: '/repo/apps/site/hero.html' })).toEqual([]);
    expect(fn('', { filename: '/repo/apps/site/index.html' })).toHaveLength(2);
  });

  it('rejects malformed measurement IDs', () => {
    expect(() => analyticsTags('not-an-id')).toThrow('Invalid Google Analytics measurement ID');
  });
});
