import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import { readPngInfo } from '../scripts/lib/manifest';
import { SITE } from '../src/data/site';
import { messages } from '../src/i18n/messages';
import { readSiteBuildInfo, renderHeadMetadata, renderSitemap, buildJsonLd } from '../scripts/lib/site-meta';

const SITE_DIR = path.resolve(import.meta.dir, '..');
const PUBLIC_DIR = path.join(SITE_DIR, 'public');
const SITE_URL = SITE.url;

function read(file: string, base = SITE_DIR): string {
  return fs.readFileSync(path.join(base, file), 'utf8');
}
function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}
function renderDoc(page: 'home' | 'prompt', lang: 'zh' | 'en'): Document {
  const info = readSiteBuildInfo();
  return parse(`<!doctype html><html><head>${renderHeadMetadata(page, lang, info)}</head><body></body></html>`);
}
function meta(doc: Document, attr: 'name' | 'property', key: string): string {
  const node = doc.querySelector(`meta[${attr}="${key}"]`);
  expect(node, `missing ${attr}=${key}`).not.toBeNull();
  return node?.getAttribute('content') ?? '';
}
function graph(doc: Document): Array<Record<string, unknown>> {
  const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')];
  expect(scripts.length).toBeGreaterThan(0);
  return scripts.flatMap((script) => {
    const parsed = JSON.parse(script.textContent ?? '') as { '@graph'?: Array<Record<string, unknown>> };
    expect((parsed['@graph'] ?? []).length).toBeGreaterThan(0);
    return parsed['@graph'] ?? [];
  });
}
function node(graphNodes: Array<Record<string, unknown>>, type: string): Record<string, unknown> {
  const found = graphNodes.find((item) => item['@type'] === type);
  expect(found, `missing JSON-LD ${type}`).toBeDefined();
  return found as Record<string, unknown>;
}

describe('SEO / GEO head metadata', () => {
  it('emits complete canonical, hreflang, social, keywords and JSON-LD for the Chinese home page', () => {
    const doc = renderDoc('home', 'zh');
    expect(doc.querySelector('title')?.textContent).toBe(messages.zh.meta.homeTitle);
    expect(meta(doc, 'name', 'description')).toBe(messages.zh.meta.homeDescription);
    expect(meta(doc, 'name', 'robots')).toBe('index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    expect(meta(doc, 'name', 'author')).toBe('yinheli');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(SITE_URL);
    const alternates = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => [l.getAttribute('hreflang'), l.getAttribute('href')]);
    expect(alternates).toContainEqual(['zh-CN', SITE_URL]);
    expect(alternates).toContainEqual(['en', `${SITE_URL}en/`]);
    expect(alternates).toContainEqual(['x-default', SITE_URL]);
    expect(doc.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute('href')).toBe(`${SITE_URL}index.md`);
    expect(doc.querySelector('link[rel="alternate"][type="text/plain"]')?.getAttribute('href')).toBe(`${SITE_URL}llms.txt`);
    expect(meta(doc, 'property', 'og:type')).toBe('website');
    expect(meta(doc, 'property', 'og:url')).toBe(SITE_URL);
    expect(meta(doc, 'property', 'og:image')).toBe(`${SITE_URL}og-image.png`);
    expect(meta(doc, 'name', 'twitter:card')).toBe('summary_large_image');
    const g = graph(doc);
    expect(Array.isArray(node(g, 'Organization')['sameAs'])).toBe(true);
    expect(node(g, 'WebSite')['inLanguage']).toEqual(['zh-CN', 'en']);
    const software = node(g, 'SoftwareApplication');
    expect(software.softwareVersion).toBe(readSiteBuildInfo().version);
    expect(software.operatingSystem).toEqual(['macOS', 'Windows']);
    expect(software.license).toContain('LICENSE-MIT');
    expect((software.featureList as string[]).length).toBeGreaterThanOrEqual(8);
    expect(node(g, 'WebPage')['about']).toEqual({ '@id': `${SITE_URL}#software` });
    const faq = node(g, 'FAQPage');
    const qs = faq.mainEntity as Array<{ name: string; acceptedAnswer: { text: string } }>;
    expect(qs).toHaveLength(14);
    expect(qs.map((q) => q.name)).toEqual(messages.zh.faq.items.map((i) => i.q));
  });

  it('emits self-canonical English home and prompt pages with matching language signals', () => {
    for (const page of ['home', 'prompt'] as const) {
      const doc = renderDoc(page, 'en');
      const canonical = page === 'home' ? `${SITE_URL}en/` : `${SITE_URL}en/prompt.html`;
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical);
      expect(meta(doc, 'property', 'og:url')).toBe(canonical);
      expect(meta(doc, 'property', 'og:locale')).toBe('en_US');
      expect(doc.querySelector('title')?.textContent).toBe(page === 'home' ? messages.en.meta.homeTitle : messages.en.meta.promptTitle);
      const alternates = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => [l.getAttribute('hreflang'), l.getAttribute('href')]);
      expect(alternates).toContainEqual(['zh-CN', page === 'home' ? SITE_URL : `${SITE_URL}prompt.html`]);
      expect(alternates).toContainEqual(['en', canonical]);
      expect(alternates).toContainEqual(['x-default', page === 'home' ? SITE_URL : `${SITE_URL}prompt.html`]);
    }
    const doc = renderDoc('prompt', 'en');
    expect(doc.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute('href')).toBe(`${SITE_URL}prompt.md`);
    const g = graph(doc);
    const article = node(g, 'TechArticle');
    expect(article.mainEntityOfPage).toEqual({ '@id': `${SITE_URL}en/prompt.html#webpage` });
    expect(article.inLanguage).toBe('en');
    const crumb = node(g, 'BreadcrumbList');
    expect((crumb.itemListElement as unknown[]).length).toBe(2);
    expect(node(g, 'WebPage')['inLanguage']).toBe('en');
  });

  it('keeps titles and descriptions within search-friendly lengths', () => {
    for (const lang of ['zh', 'en'] as const) {
      for (const key of ['homeTitle', 'promptTitle', 'homeDescription', 'promptDescription'] as const) {
        const value = messages[lang].meta[key];
        if (key.endsWith('Title')) {
          expect(value.length, `${lang}.${key}`).toBeGreaterThanOrEqual(25);
          expect(value.length, `${lang}.${key}`).toBeLessThanOrEqual(60);
        } else {
          expect(value.length, `${lang}.${key}`).toBeGreaterThanOrEqual(80);
          expect(value.length, `${lang}.${key}`).toBeLessThanOrEqual(200);
        }
      }
    }
  });

  it('renders sitemap with all four language/page URLs and hreflang alternates', () => {
    const info = readSiteBuildInfo();
    const xml = renderSitemap(info);
    for (const url of [SITE_URL, `${SITE_URL}en/`, `${SITE_URL}prompt.html`, `${SITE_URL}en/prompt.html`]) {
      expect(xml).toContain(`<loc>${url}</loc>`);
    }
    expect(xml).toContain(`hreflang="en" href="${SITE_URL}en/"`);
    expect(xml).toContain(`<lastmod>${info.dateModified}</lastmod>`);
    expect(info.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('keeps JSON-LD graphs in sync with language and FAQ content', () => {
    const info = readSiteBuildInfo();
    const zh = buildJsonLd('home', 'zh', info);
    const en = buildJsonLd('home', 'en', info);
    const zhGraph = zh['@graph'] as Array<Record<string, unknown>>;
    const enGraph = en['@graph'] as Array<Record<string, unknown>>;
    expect(node(zhGraph, 'WebPage').inLanguage).toBe('zh-CN');
    expect(node(enGraph, 'WebPage').inLanguage).toBe('en');
    const enFaq = node(enGraph, 'FAQPage');
    expect((enFaq.mainEntity as unknown[]).length).toBe(14);
  });
});

describe('GEO static assets (llms, markdown mirrors, robots, sitemap)', () => {
  it('allows search and AI crawlers and points to the sitemap', () => {
    const robots = read('robots.txt', PUBLIC_DIR);
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    for (const bot of ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'CCBot', 'Applebot-Extended', 'Bingbot']) {
      expect(robots).toContain(`User-agent: ${bot}`);
    }
    expect(robots).toContain(`Sitemap: ${SITE_URL}sitemap.xml`);
  });

  it('publishes consistent index.md, prompt.md, llms.txt and llms-full.txt', () => {
    const indexMd = read('index.md', PUBLIC_DIR);
    const promptMd = read('prompt.md', PUBLIC_DIR);
    const llms = read('llms.txt', PUBLIC_DIR);
    const full = read('llms-full.txt', PUBLIC_DIR);
    for (const doc of [indexMd, llms, full]) {
      expect(doc).toContain(SITE_URL);
      expect(doc).toContain(SITE.repo);
      expect(doc).toContain('MIT OR Apache-2.0');
    }
    for (const item of messages.zh.faq.items) {
      expect(indexMd).toContain(`### ${item.q}`);
      expect(indexMd).toContain(item.a);
      expect(full).toContain(item.a);
    }
    for (const item of messages.en.faq.items) {
      expect(indexMd).toContain(`### ${item.q}`);
      expect(full).toContain(`### ${item.q}`);
    }
    expect(promptMd).toContain('theme-prompt.md');
    expect(promptMd).toContain('schemas/theme.schema.json');
    for (const field of ['schemaVersion', 'id', 'name', 'description', 'version', 'featured', 'minAppVersion', 'tags']) {
      expect(promptMd).toContain(`\`${field}\``);
    }
    expect(llms).toContain('## Key Facts');
    expect(llms).toContain('## Guidance');
    expect(llms).toContain(`${SITE_URL}index.md`);
    expect(llms).toContain(`${SITE_URL}prompt.md`);
    expect(llms).toContain(`${SITE_URL}llms-full.txt`);
    expect(full.length).toBeGreaterThan(llms.length);
    expect(full).toContain('中文常见问题');
  });

  it('ships a 1200x630 og-image and valid app icons', () => {
    expect(readPngInfo(path.join(PUBLIC_DIR, 'og-image.png'))).toEqual({ width: 1200, height: 630 });
    expect(readPngInfo(path.join(PUBLIC_DIR, 'icon-512.png'))).toEqual({ width: 512, height: 512 });
    expect(readPngInfo(path.join(PUBLIC_DIR, 'icon-192.png'))).toEqual({ width: 192, height: 192 });
  });
});

describe('prerendered pages expose key facts without JS', () => {
  it('server-renders both pages in both languages with FAQ, hero iframe, download links and schema rows', async () => {
    const content = await import('../scripts/lib/site-content');
    const { mock } = await import('bun:test');
    const contentPath = path.resolve(SITE_DIR, 'src/content.ts');
    const loaded = content.loadSiteContent();
    mock.module(contentPath, () => ({
      siteContent: { themes: loaded.themes, defaultThemeId: loaded.defaultThemeId, schemaRows: loaded.schemaRows },
    }));
    const { renderSitePage } = await import('../src/entry-server');
    for (const lang of ['zh', 'en'] as const) {
      const home = renderSitePage('home', lang);
      expect(home).toContain('<h1');
      expect((home.match(/<details class="faq-item"/g) ?? []).length).toBe(14);
      expect(home).toContain(lang === 'zh' ? '下载 macOS 版' : 'Download for macOS');
      expect(home).toContain(lang === 'zh' ? './hero.html?embed=1&amp;lang=zh' : '../hero.html?embed=1&amp;lang=en');
      expect(home).toContain(lang === 'zh' ? './prompt.html' : '../en/prompt.html');
      expect(home).toContain(lang === 'zh' ? 'themes/yehang/preview.png' : '../themes/yehang/preview.png');
      expect(home).not.toMatch(/<button[^>]*(play|hero)/i);
      expect(home).not.toContain('qrcode');
      expect(home).toContain('class="faq-toggle"');
      const prompt = renderSitePage('prompt', lang);
      expect((prompt.match(/<tr>/g) ?? []).length).toBe(1 + loaded.schemaRows.length);
      expect(prompt).toContain('manifest.json');
      expect(prompt).toContain(lang === 'zh' ? '复制提示词' : 'Copy prompt');
    }
  });
});
