import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readPngInfo } from '../scripts/lib/manifest';
import { prerenderSite } from '../scripts/prerender';

const SITE_DIR = path.resolve(import.meta.dir, '..');
const PUBLIC_DIR = path.join(SITE_DIR, 'public');

function read(file: string, base = SITE_DIR): string {
  return fs.readFileSync(path.join(base, file), 'utf8');
}

function parseHtml(file: string): Document {
  return new DOMParser().parseFromString(read(file), 'text/html');
}

function metaContent(doc: Document, key: string): string | null {
  return doc.querySelector(`meta[name="${key}"]`)?.getAttribute('content') ?? null;
}

describe('home screen installation metadata', () => {
  it('ships opaque full-size PNG icons for every platform', () => {
    const icons: Array<[string, number]> = [
      ['apple-touch-icon.png', 180],
      ['favicon-32.png', 32],
      ['icon-192.png', 192],
      ['icon-512.png', 512],
    ];
    for (const [name, size] of icons) {
      expect(readPngInfo(path.join(PUBLIC_DIR, name)), name).toEqual({
        width: size,
        height: size,
      });
    }
    const ico = fs.readFileSync(path.join(PUBLIC_DIR, 'favicon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(3);
  });

  it('links a subpath-safe web app manifest and iOS/Android icon metadata', () => {
    for (const file of ['index.html', 'prompt.html']) {
      const doc = parseHtml(file);
      expect(doc.querySelector('link[rel="manifest"]')?.getAttribute('href')).toBe(
        './site.webmanifest',
      );
      expect(doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe(
        './apple-touch-icon.png',
      );
      const iconLinks = [...doc.querySelectorAll('link[rel="icon"][type="image/png"]')].map(
        (link) => [link.getAttribute('sizes'), link.getAttribute('href')],
      );
      expect(doc.querySelector('link[rel="icon"][href="./favicon.ico"]')).not.toBeNull();
      expect(doc.querySelector('link[rel="icon"][href^="data:"]')).toBeNull();
      expect(iconLinks).toContainEqual(['32x32', './favicon-32.png']);
      expect(iconLinks).toContainEqual(['192x192', './icon-192.png']);
      expect(metaContent(doc, 'theme-color')).toBe('#050807');
      expect(metaContent(doc, 'mobile-web-app-capable')).toBe('yes');
      expect(metaContent(doc, 'apple-mobile-web-app-capable')).toBe('yes');
      expect(metaContent(doc, 'apple-mobile-web-app-title')).toBe('落字');
      expect(metaContent(doc, 'apple-mobile-web-app-status-bar-style')).toBe(
        'black-translucent',
      );
    }
  });

  it('declares a valid standalone manifest whose icons exist in public/', () => {
    const manifest = JSON.parse(read('site.webmanifest', PUBLIC_DIR)) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{
        src: string;
        sizes: string;
        type: string;
        purpose: string;
      }>;
    };
    expect(manifest.name).toBe('落字 Cursor Drop');
    expect(manifest.short_name).toBe('落字');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#050807');
    expect(manifest.background_color).toBe('#050807');

    const purposes = manifest.icons.map((icon) => [icon.src, icon.sizes, icon.purpose]);
    expect(purposes).toContainEqual(['./icon-192.png', '192x192', 'any']);
    expect(purposes).toContainEqual(['./icon-512.png', '512x512', 'any']);
    expect(purposes).toContainEqual(['./icon-512.png', '512x512', 'maskable']);

    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      const [width, height] = icon.sizes.split('x').map(Number);
      expect(readPngInfo(path.join(PUBLIC_DIR, icon.src))).toEqual({ width, height });
    }
  });
});

describe('localized install metadata paths', () => {
  it('rewrites root icon and manifest links for English pages only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cursordrop-site-'));
    try {
      const template = `<!doctype html>
<html lang="zh-CN">
  <head>
    <link rel="manifest" href="./site.webmanifest" />
    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
    <link rel="icon" href="./favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" sizes="32x32" href="./favicon-32.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png" />
    <!-- seo:start --><!-- seo:end -->
  </head>
  <body>
    <div id="root"><!-- app:start --><!-- app:end --></div>
    <a href="./prompt.html">prompt</a>
  </body>
</html>
`;
      fs.writeFileSync(path.join(dir, 'index.html'), template);
      fs.writeFileSync(path.join(dir, 'prompt.html'), template);
      prerenderSite({
        distDir: dir,
        info: { version: '0.0.0', dateModified: '2026-01-01' },
        renderSitePage: () => '<main>stub</main>',
      });

      const zh = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
      expect(zh).toContain('href="./site.webmanifest"');
      expect(zh).toContain('href="./apple-touch-icon.png"');
      expect(zh).toContain('href="./favicon.ico"');
      expect(zh).toContain('href="./favicon-32.png"');
      expect(zh).toContain('href="./icon-192.png"');

      for (const enFile of ['en/index.html', 'en/prompt.html']) {
        const en = fs.readFileSync(path.join(dir, enFile), 'utf8');
        expect(en, enFile).toContain('href="../site.webmanifest"');
        expect(en, enFile).toContain('href="../apple-touch-icon.png"');
        expect(en, enFile).toContain('href="../favicon.ico"');
        expect(en, enFile).toContain('href="../favicon-32.png"');
        expect(en, enFile).toContain('href="../icon-192.png"');
        expect(en, enFile).toContain('href="./prompt.html"');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
