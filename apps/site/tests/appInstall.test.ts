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
function metaContent(doc: Document, name: string): string {
  return doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '';
}

describe('home screen installation metadata', () => {
  it('ships valid PNG icons and favicon', () => {
    for (const [name, size] of [
      ['icon-192.png', 192],
      ['icon-512.png', 512],
      ['apple-touch-icon.png', 180],
      ['favicon-32.png', 32],
    ] as const) {
      const info = readPngInfo(path.join(PUBLIC_DIR, name));
      expect(info, name).not.toBeNull();
      expect(info?.width, name).toBeGreaterThanOrEqual(size);
      expect(info?.height, name).toBeGreaterThanOrEqual(size);
    }
    const ico = fs.readFileSync(path.join(PUBLIC_DIR, 'favicon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
  });

  it('links subpath-safe icons, theme color and manifest in both page templates', () => {
    for (const file of ['index.html', 'prompt.html']) {
      const doc = parseHtml(file);
      expect(doc.querySelector('link[rel="manifest"]')?.getAttribute('href')).toBe('./site.webmanifest');
      expect(doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe('./apple-touch-icon.png');
      expect(doc.querySelector('link[rel="icon"][href="./favicon.ico"]')).not.toBeNull();
      expect(doc.querySelector('link[rel="icon"][href="./favicon-32.png"]')).not.toBeNull();
      expect(doc.querySelector('link[rel="icon"][href="./icon-192.png"]')).not.toBeNull();
      expect(metaContent(doc, 'theme-color')).toBe('#f4f2ec');
      expect(metaContent(doc, 'mobile-web-app-capable')).toBe('yes');
      expect(metaContent(doc, 'apple-mobile-web-app-capable')).toBe('yes');
      expect(metaContent(doc, 'apple-mobile-web-app-title')).toBe('落字');
    }
  });

  it('declares a standalone manifest whose icons exist and match the light theme', () => {
    const manifest = JSON.parse(read('site.webmanifest', PUBLIC_DIR)) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };
    expect(manifest.name).toBe('落字 Cursor Drop');
    expect(manifest.short_name).toBe('落字');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#f4f2ec');
    expect(manifest.background_color).toBe('#f4f2ec');
    expect(manifest.icons).toContainEqual({ src: './icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' });
    expect(manifest.icons.some((i) => i.src === './icon-512.png' && i.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons) {
      const [w, h] = icon.sizes.split('x').map(Number);
      const info = readPngInfo(path.join(PUBLIC_DIR, icon.src));
      expect(info, icon.src).not.toBeNull();
      expect(info!.width).toBeGreaterThanOrEqual(w);
      expect(info!.height).toBeGreaterThanOrEqual(h);
    }
  });
});

describe('localized prerender paths', () => {
  it('rewrites asset and icon links for English pages while keeping prompt links in-page', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cursordrop-prerender-'));
    try {
      const template = `<!doctype html><html lang="zh-CN"><head>
<link rel="manifest" href="./site.webmanifest" />
<link rel="stylesheet" href="./assets/site.css" />
<!-- seo:start --><!-- seo:end -->
</head><body><div id="root"><!-- app:start --><main class="seo-fallback">fallback</main><!-- app:end --></div>
<script type="module" src="./assets/home.js"></script></body></html>`;
      fs.writeFileSync(path.join(dir, 'index.html'), template);
      fs.writeFileSync(path.join(dir, 'prompt.html'), template);
      prerenderSite({
        distDir: dir,
        info: { version: '0.0.0', dateModified: '2026-01-01' },
        renderSitePage: (page, lang) => `<main data-page="${page}" data-lang="${lang}"><a href="./prompt.html">prompt</a></main>`,
      });
      for (const [file, prefix] of [
        ['index.html', './'],
        ['prompt.html', './'],
        ['en/index.html', '../'],
        ['en/prompt.html', '../'],
      ] as const) {
        const html = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(html, file).toContain(`href="${prefix}site.webmanifest"`);
        expect(html, file).toContain(`href="${prefix}assets/site.css"`);
        expect(html, file).toContain(`src="${prefix}assets/home.js"`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
