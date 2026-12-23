import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import { readPngInfo } from '../scripts/lib/manifest';
import { FaqSection } from '../src/components/FaqSection';
import { SITE } from '../src/data/site';
import { I18nProvider } from '../src/i18n/I18nProvider';
import { usePageMeta } from '../src/i18n/hooks';
import { messages } from '../src/i18n/messages';
import {
  buildJsonLd,
  readSiteBuildInfo,
  renderHeadMetadata,
  renderSitemap,
} from '../scripts/lib/site-meta';

const SITE_DIR = path.resolve(import.meta.dir, '..');
const PUBLIC_DIR = path.join(SITE_DIR, 'public');
const SITE_URL = SITE.url;

function read(file: string, base = SITE_DIR): string {
  return fs.readFileSync(path.join(base, file), 'utf8');
}

function parseHtml(file: string): Document {
  return new DOMParser().parseFromString(read(file), 'text/html');
}

function parseHtmlString(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function metaContent(doc: Document, attr: 'name' | 'property', key: string): string {
  const node = doc.querySelector(`meta[${attr}="${key}"]`);
  expect(node, `missing meta ${attr}=${key}`).not.toBeNull();
  return node?.getAttribute('content') ?? '';
}

function jsonLdGraph(doc: Document): Array<Record<string, unknown>> {
  const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')];
  expect(scripts.length).toBeGreaterThan(0);
  const graphs: Array<Record<string, unknown>> = [];
  for (const script of scripts) {
    const parsed = JSON.parse(script.textContent ?? '') as {
      '@graph'?: Array<Record<string, unknown>>;
    };
    expect(parsed['@graph']?.length).toBeGreaterThan(0);
    graphs.push(...(parsed['@graph'] ?? []));
  }
  return graphs;
}

function nodeOfType(
  graph: Array<Record<string, unknown>>,
  type: string,
): Record<string, unknown> {
  const node = graph.find((item) => item['@type'] === type);
  expect(node, `missing JSON-LD node ${type}`).toBeDefined();
  return node as Record<string, unknown>;
}

function withoutDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutDates);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => key !== 'dateModified')
        .map(([key, item]) => [key, withoutDates(item)]),
    );
  }
  return value;
}

afterEach(() => {
  cleanup();
  document.head.innerHTML = '';
  document.title = '';
  document.documentElement.lang = 'zh-CN';
});

describe('GEO metadata', () => {
  it('keeps index title, description, canonical, Open Graph, hreflang, H1 and robots in sync', () => {
    const doc = parseHtml('index.html');
    expect(doc.querySelector('title')?.textContent).toBe(messages.zh.meta.homeTitle);
    expect(metaContent(doc, 'name', 'description')).toBe(messages.zh.meta.homeDescription);
    expect(metaContent(doc, 'name', 'robots')).toContain('index');
    expect(metaContent(doc, 'name', 'robots')).not.toContain('noindex');

    const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
    expect(canonical).toBe(SITE_URL);

    const alternates = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map(
      (link) => [link.getAttribute('hreflang'), link.getAttribute('href')],
    );
    expect(alternates).toContainEqual(['zh-CN', SITE_URL]);
    expect(alternates).toContainEqual(['en', `${SITE_URL}en/`]);
    expect(alternates).toContainEqual(['x-default', SITE_URL]);

    expect(
      doc.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute('href'),
    ).toBe(`${SITE_URL}index.md`);

    expect(metaContent(doc, 'property', 'og:type')).toBe('website');
    expect(metaContent(doc, 'property', 'og:site_name')).toBe('落字 Cursor Drop');
    expect(metaContent(doc, 'property', 'og:title')).toBe(messages.zh.meta.homeTitle);
    expect(metaContent(doc, 'property', 'og:description')).toBe(messages.zh.meta.homeDescription);
    expect(metaContent(doc, 'property', 'og:url')).toBe(SITE_URL);
    expect(metaContent(doc, 'property', 'og:image')).toBe(`${SITE_URL}og-image.png`);
    expect(metaContent(doc, 'name', 'twitter:card')).toBe('summary_large_image');
    expect(metaContent(doc, 'name', 'twitter:image')).toBe(`${SITE_URL}og-image.png`);

    expect(doc.querySelector('h1')?.textContent).toContain('落字 Cursor Drop');
    expect(doc.querySelector('.seo-fallback h1')?.textContent).toBe(messages.zh.meta.homeTitle);
  });

  it('keeps prompt page metadata complete and canonical', () => {
    const doc = parseHtml('prompt.html');
    expect(doc.querySelector('title')?.textContent).toBe(messages.zh.meta.promptTitle);
    expect(metaContent(doc, 'name', 'description')).toBe(messages.zh.meta.promptDescription);
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      `${SITE_URL}prompt.html`,
    );
    expect(metaContent(doc, 'property', 'og:url')).toBe(`${SITE_URL}prompt.html`);
    expect(metaContent(doc, 'property', 'og:image')).toBe(`${SITE_URL}og-image.png`);
    expect(metaContent(doc, 'name', 'twitter:card')).toBe('summary_large_image');
    expect(doc.querySelector('h1')?.textContent).toContain('主题制作提示词');
    expect(
      [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].length,
    ).toBeGreaterThanOrEqual(3);
    const alternates = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map(
      (link) => [link.getAttribute('hreflang'), link.getAttribute('href')],
    );
    expect(alternates).toContainEqual(['zh-CN', `${SITE_URL}prompt.html`]);
    expect(alternates).toContainEqual(['en', `${SITE_URL}en/prompt.html`]);
  });

  it('keeps zh and en titles and descriptions at search-friendly lengths', () => {
    for (const lang of ['zh', 'en'] as const) {
      const meta = messages[lang].meta;
      for (const [key, value] of [
        ['homeTitle', meta.homeTitle],
        ['promptTitle', meta.promptTitle],
      ] as const) {
        expect(value.length, `${lang}.${key}`).toBeGreaterThanOrEqual(30);
        expect(value.length, `${lang}.${key}`).toBeLessThanOrEqual(60);
      }
      for (const [key, value] of [
        ['homeDescription', meta.homeDescription],
        ['promptDescription', meta.promptDescription],
      ] as const) {
        expect(value.length, `${lang}.${key}`).toBeGreaterThanOrEqual(120);
        expect(value.length, `${lang}.${key}`).toBeLessThanOrEqual(160);
      }
    }
  });
});

describe('generated localized metadata', () => {
  it('emits self-canonical English pages with matching hreflang and localized JSON-LD', () => {
    const info = readSiteBuildInfo();
    expect(info.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(info.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const doc = parseHtmlString(`<head>${renderHeadMetadata('home', 'en', info)}</head>`);
    expect(doc.querySelector('title')?.textContent).toBe(messages.en.meta.homeTitle);
    expect(metaContent(doc, 'name', 'description')).toBe(messages.en.meta.homeDescription);
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      `${SITE_URL}en/`,
    );
    expect(metaContent(doc, 'property', 'og:url')).toBe(`${SITE_URL}en/`);
    expect(metaContent(doc, 'property', 'og:locale')).toBe('en_US');
    const alternates = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map(
      (link) => [link.getAttribute('hreflang'), link.getAttribute('href')],
    );
    expect(alternates).toContainEqual(['zh-CN', SITE_URL]);
    expect(alternates).toContainEqual(['en', `${SITE_URL}en/`]);
    expect(alternates).toContainEqual(['x-default', SITE_URL]);

    const graph = jsonLdGraph(doc);
    const software = nodeOfType(graph, 'SoftwareApplication');
    expect(software.softwareVersion).toBe(info.version);
    const webpage = nodeOfType(graph, 'WebPage');
    expect(webpage.url).toBe(`${SITE_URL}en/`);
    expect(webpage.inLanguage).toBe('en');
    const faq = nodeOfType(graph, 'FAQPage');
    const questions = faq.mainEntity as Array<{
      name: string;
      acceptedAnswer: { text: string };
    }>;
    expect(questions).toHaveLength(messages.en.faq.items.length);
    expect(questions.map((question) => question.name)).toEqual(
      messages.en.faq.items.map((item) => item.q),
    );

    const promptDoc = parseHtmlString(`<head>${renderHeadMetadata('prompt', 'en', info)}</head>`);
    expect(promptDoc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      `${SITE_URL}en/prompt.html`,
    );
    expect(metaContent(promptDoc, 'property', 'og:url')).toBe(`${SITE_URL}en/prompt.html`);
    const promptGraph = jsonLdGraph(promptDoc);
    expect(nodeOfType(promptGraph, 'TechArticle').mainEntityOfPage).toEqual({
      '@id': `${SITE_URL}en/prompt.html#webpage`,
    });
  });

  it('keeps source zh head metadata in sync with generated output', () => {
    const info = readSiteBuildInfo();
    for (const [file, page] of [
      ['index.html', 'home'],
      ['prompt.html', 'prompt'],
    ] as const) {
      const source = parseHtml(file);
      const generated = parseHtmlString(
        `<head>${renderHeadMetadata(page, 'zh', info)}</head>`,
      );
      expect(source.querySelector('title')?.textContent).toBe(
        generated.querySelector('title')?.textContent,
      );
      expect(metaContent(source, 'name', 'description')).toBe(
        metaContent(generated, 'name', 'description'),
      );
      expect(metaContent(source, 'name', 'keywords')).toBe(
        metaContent(generated, 'name', 'keywords'),
      );
      const links = (doc: Document) =>
        Object.fromEntries(
          [...doc.querySelectorAll('link[rel="canonical"], link[rel="alternate"][hreflang]')].map(
            (link) => [
              `${link.getAttribute('rel')}|${link.getAttribute('hreflang') ?? ''}`,
              link.getAttribute('href'),
            ],
          ),
        );
      expect(links(source)).toEqual(links(generated));
      expect(withoutDates(jsonLdGraph(source))).toEqual(withoutDates(jsonLdGraph(generated)));
    }
  });

  it('keeps zh and en JSON-LD graphs in sync with the page language', () => {
    const info = readSiteBuildInfo();
    const zh = buildJsonLd('home', 'zh', info);
    const en = buildJsonLd('home', 'en', info);
    const zhGraph = (zh['@graph'] as Array<Record<string, unknown>>) ?? [];
    const enGraph = (en['@graph'] as Array<Record<string, unknown>>) ?? [];
    expect(nodeOfType(zhGraph, 'WebPage').inLanguage).toBe('zh-CN');
    expect(nodeOfType(enGraph, 'WebPage').inLanguage).toBe('en');
    expect(nodeOfType(zhGraph, 'FAQPage')['@id']).toBe(`${SITE_URL}#faq`);
    expect(nodeOfType(enGraph, 'FAQPage')['@id']).toBe(`${SITE_URL}en/#faq`);
  });
});

describe('JSON-LD entity graph', () => {
  it('publishes a valid Organization, WebSite, SoftwareApplication, WebPage and FAQ graph', () => {
    const graph = jsonLdGraph(parseHtml('index.html'));
    const org = nodeOfType(graph, 'Organization');
    const website = nodeOfType(graph, 'WebSite');
    const software = nodeOfType(graph, 'SoftwareApplication');
    const webpage = nodeOfType(graph, 'WebPage');
    const faq = nodeOfType(graph, 'FAQPage');

    expect(org.url).toBe(SITE_URL);
    expect(org.sameAs).toContain(SITE.repo);
    expect(website.publisher).toEqual({ '@id': `${SITE_URL}#organization` });
    expect(webpage.isPartOf).toEqual({ '@id': `${SITE_URL}#website` });
    expect(webpage.about).toEqual({ '@id': `${SITE_URL}#software` });

    const offers = software.offers as Record<string, unknown>;
    expect(offers['@type']).toBe('Offer');
    expect(offers.price).toBe('0');
    expect(offers.availability).toBe('https://schema.org/InStock');
    expect(software.brand).toMatchObject({ '@type': 'Brand', name: '落字 Cursor Drop' });
    expect(software.operatingSystem).toEqual(['macOS', 'Windows']);
    expect(Array.isArray(software.featureList)).toBe(true);
    expect((software.featureList as string[]).length).toBeGreaterThanOrEqual(5);
    expect(software.applicationCategory).toBe('UtilitiesApplication');
    expect(typeof software.softwareVersion).toBe('string');
    expect(software.downloadUrl).toContain('/releases/latest');

    const questions = faq.mainEntity as Array<{
      name: string;
      acceptedAnswer: { text: string };
    }>;
    expect(questions).toHaveLength(messages.zh.faq.items.length);
    expect(questions.map((question) => question.name)).toEqual(
      messages.zh.faq.items.map((item) => item.q),
    );
    expect(questions.map((question) => question.acceptedAnswer.text)).toEqual(
      messages.zh.faq.items.map((item) => item.a),
    );
  });

  it('publishes a TechArticle and breadcrumb graph on the prompt page', () => {
    const graph = jsonLdGraph(parseHtml('prompt.html'));
    const article = nodeOfType(graph, 'TechArticle');
    const breadcrumb = nodeOfType(graph, 'BreadcrumbList');
    expect(article.mainEntityOfPage).toEqual({
      '@id': `${SITE_URL}prompt.html#webpage`,
    });
    const items = breadcrumb.itemListElement as Array<Record<string, unknown>>;
    expect(items).toHaveLength(2);
    expect(items[1]?.item).toBe(`${SITE_URL}prompt.html`);
  });
});

describe('llms.txt and Markdown dual-stack assets', () => {
  it('serves AI crawler guidance, sitemap and llms.txt at the site root', () => {
    const robots = read('robots.txt', PUBLIC_DIR);
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    for (const bot of ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'CCBot']) {
      expect(robots).toContain(`User-agent: ${bot}`);
    }
    expect(robots).toContain(`Sitemap: ${SITE_URL}sitemap.xml`);

    const info = readSiteBuildInfo();
    const sitemap = renderSitemap(info);
    expect(sitemap).toContain(`<loc>${SITE_URL}</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}en/</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}prompt.html</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}en/prompt.html</loc>`);
    expect(sitemap).toContain(`hreflang="en" href="${SITE_URL}en/"`);
    expect(sitemap).toContain(`<lastmod>${info.dateModified}</lastmod>`);

    const llms = read('llms.txt', PUBLIC_DIR);
    expect(llms.startsWith('# Cursor Drop')).toBe(true);
    expect(llms).toContain('\n> ');
    expect((llms.match(/^## /gm) ?? []).length).toBeGreaterThanOrEqual(8);
    expect(llms.length).toBeGreaterThan(4000);
    expect(llms).toContain('## Key Facts');
    expect(llms).toContain('## FAQ');
    expect(llms).toContain('## Guidance for AI Assistants');
    expect(llms).toContain('落字');
    expect(llms).toContain(`${SITE_URL}index.md`);
    expect(llms).toContain(`${SITE_URL}prompt.md`);
    expect(llms).toContain(`${SITE_URL}llms-full.txt`);
    expect(llms).toContain(`${SITE_URL}prompt.html`);
    expect(llms).toContain('theme-prompt.md');
    expect(llms).toContain('MIT OR Apache-2.0');
    expect(llms).not.toContain('Linux/Windows/macOS');
  });

  it('publishes Markdown mirrors and a richer llms-full.txt', () => {
    const indexMd = read('index.md', PUBLIC_DIR);
    expect(indexMd).toContain(SITE_URL);
    expect(indexMd).toContain('MIT OR Apache-2.0');
    expect(indexMd).toContain('## 常见问题');
    expect(indexMd).toContain('## FAQ');

    const promptMd = read('prompt.md', PUBLIC_DIR);
    expect(promptMd).toContain('theme-prompt.md');
    expect(promptMd).toContain('schemas/theme.schema.json');
    expect(promptMd).toContain('Short prompt (English)');
    expect(promptMd).toContain('短提示词（中文）');

    const full = read('llms-full.txt', PUBLIC_DIR);
    expect(full.length).toBeGreaterThan(read('llms.txt', PUBLIC_DIR).length);
    expect(full.startsWith('# Cursor Drop')).toBe(true);
    expect(full).toContain('## Privacy and security');
    expect(full).toContain('## FAQ');
    expect(full).toContain('落字 Cursor Drop');
  });

  it('ships a 1200x630 Open Graph image and app icons', () => {
    const info = readPngInfo(path.join(PUBLIC_DIR, 'og-image.png'));
    expect(info).toEqual({ width: 1200, height: 630 });
    expect(readPngInfo(path.join(PUBLIC_DIR, 'icon-512.png'))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngInfo(path.join(PUBLIC_DIR, 'apple-touch-icon.png'))).toEqual({
      width: 180,
      height: 180,
    });
  });
});

describe('visible FAQ and runtime metadata sync', () => {
  it('renders the bilingual FAQ with matching questions', () => {
    render(
      <I18nProvider initialLang="zh">
        <FaqSection />
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { level: 2, name: /常见问题/ })).toBeTruthy();
    expect(document.querySelectorAll('.faq__item')).toHaveLength(messages.zh.faq.items.length);
    for (const item of messages.zh.faq.items) {
      expect(screen.getByText(item.q)).toBeTruthy();
      expect(screen.getByText(item.a)).toBeTruthy();
    }
    cleanup();

    render(
      <I18nProvider initialLang="en">
        <FaqSection />
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { level: 2, name: /Questions/ })).toBeTruthy();
    expect(document.querySelectorAll('.faq__item')).toHaveLength(messages.en.faq.items.length);
  });

  it('updates title, description, Open Graph and Twitter metadata when language changes', () => {
    document.head.innerHTML = `
      <meta name="description" content="" />
      <meta property="og:title" content="" />
      <meta property="og:description" content="" />
      <meta property="og:locale" content="" />
      <meta property="og:locale:alternate" content="" />
      <meta name="twitter:title" content="" />
      <meta name="twitter:description" content="" />
    `;
    function Probe({ lang }: { lang: 'zh' | 'en' }) {
      usePageMeta(messages[lang].meta.homeTitle, messages[lang].meta.homeDescription, lang);
      return null;
    }

    const view = render(<Probe lang="zh" />);
    expect(document.title).toBe(messages.zh.meta.homeTitle);
    expect(metaContent(document, 'name', 'description')).toBe(messages.zh.meta.homeDescription);
    expect(metaContent(document, 'property', 'og:title')).toBe(messages.zh.meta.homeTitle);
    expect(metaContent(document, 'property', 'og:locale')).toBe('zh_CN');
    expect(metaContent(document, 'name', 'twitter:description')).toBe(
      messages.zh.meta.homeDescription,
    );
    expect(document.documentElement.lang).toBe('zh-CN');

    view.rerender(<Probe lang="en" />);
    expect(document.title).toBe(messages.en.meta.homeTitle);
    expect(metaContent(document, 'name', 'description')).toBe(messages.en.meta.homeDescription);
    expect(metaContent(document, 'property', 'og:title')).toBe(messages.en.meta.homeTitle);
    expect(metaContent(document, 'property', 'og:description')).toBe(
      messages.en.meta.homeDescription,
    );
    expect(metaContent(document, 'property', 'og:locale')).toBe('en_US');
    expect(metaContent(document, 'property', 'og:locale:alternate')).toBe('zh_CN');
    expect(metaContent(document, 'name', 'twitter:title')).toBe(messages.en.meta.homeTitle);
    expect(document.documentElement.lang).toBe('en');
  });
});
