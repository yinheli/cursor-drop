import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SITE } from '../../src/data/site.ts';
import { messages } from '../../src/i18n/messages.ts';
import {
  sitePageCanonicalUrl,
  type SitePage,
} from '../../src/lib/sitePaths.ts';
import type { Lang } from '../../src/types.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(SCRIPT_DIR, '../..');
const REPO_DIR = path.resolve(SITE_DIR, '../..');

const BRAND_ALTERNATE_NAMES = ['Cursor Drop', '落字', 'CursorDrop'];

export interface SiteBuildInfo {
  version: string;
  dateModified: string;
}

export function readSiteBuildInfo(): SiteBuildInfo {
  const cargo = fs.readFileSync(path.join(REPO_DIR, 'Cargo.toml'), 'utf8');
  const section = cargo.split(/^\[workspace\.package\]\s*$/m)[1]?.split(/^\[/m)[0] ?? '';
  const version = section.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  if (!version) throw new Error('Could not read [workspace.package] version from Cargo.toml');

  let dateModified = new Date().toISOString().slice(0, 10);
  try {
    const gitDate = execFileSync('git', ['log', '-1', '--format=%cs'], {
      cwd: REPO_DIR,
      encoding: 'utf8',
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(gitDate)) dateModified = gitDate;
  } catch {
    // Fall back to today's date outside a git checkout.
  }
  return { version, dateModified };
}

export function siteName(lang: Lang): string {
  const { brandPrimary, brandSecondary } = messages[lang].common;
  return brandSecondary ? `${brandPrimary} ${brandSecondary}` : brandPrimary;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonScript(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(/</g, '\\u003c');
}

function sharedGraph(lang: Lang) {
  const copy = messages[lang];
  const name = siteName(lang);
  const organizationId = `${SITE.url}#organization`;
  const websiteId = `${SITE.url}#website`;
  const softwareId = `${SITE.url}#software`;

  return {
    ids: { organizationId, websiteId, softwareId },
    organization: {
      '@type': 'Organization',
      '@id': organizationId,
      name,
      alternateName: BRAND_ALTERNATE_NAMES,
      url: SITE.url,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE.url}icon-512.png`,
        width: 512,
        height: 512,
      },
      image: `${SITE.url}og-image.png`,
      description: copy.seo.organizationDescription,
      sameAs: [SITE.repo],
      founder: {
        '@type': 'Person',
        name: 'yinheli',
        url: 'https://github.com/yinheli',
      },
    },
    website: {
      '@type': 'WebSite',
      '@id': websiteId,
      url: SITE.url,
      name,
      alternateName: BRAND_ALTERNATE_NAMES,
      description: copy.seo.websiteDescription,
      inLanguage: ['zh-CN', 'en'],
      publisher: { '@id': organizationId },
    },
    software: {
      '@type': 'SoftwareApplication',
      '@id': softwareId,
      name,
      alternateName: BRAND_ALTERNATE_NAMES,
      url: SITE.url,
      description: copy.seo.applicationDescription,
      applicationCategory: 'UtilitiesApplication',
      applicationSubCategory: copy.seo.applicationSubCategory,
      operatingSystem: ['macOS', 'Windows'],
      isAccessibleForFree: true,
      license: `${SITE.repo}/blob/main/LICENSE-MIT`,
      copyrightNotice: 'MIT OR Apache-2.0',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: `${SITE.repo}/releases/latest`,
      },
      downloadUrl: `${SITE.repo}/releases/latest`,
      installUrl: `${SITE.repo}/releases/latest`,
      releaseNotes: `${SITE.repo}/releases`,
      screenshot: [
        `${SITE.url}og-image.png`,
        `${SITE.url}themes/yehang/preview.png`,
      ],
      featureList: copy.seo.featureList,
      brand: {
        '@type': 'Brand',
        name,
        logo: `${SITE.url}icon-512.png`,
      },
      publisher: { '@id': organizationId },
      author: { '@id': organizationId },
      inLanguage: ['zh-CN', 'en'],
      audience: {
        '@type': 'Audience',
        audienceType: copy.seo.audienceType,
      },
      keywords: copy.seo.keywords.software,
    },
  };
}

export function buildJsonLd(
  page: SitePage,
  lang: Lang,
  info: SiteBuildInfo,
): Record<string, unknown> {
  const copy = messages[lang];
  const htmlLang = lang === 'zh' ? 'zh-CN' : 'en';
  const pageUrl = sitePageCanonicalUrl(page, lang);
  const { ids, organization, website, software } = sharedGraph(lang);
  const imageOfPage = {
    '@type': 'ImageObject',
    url: `${SITE.url}og-image.png`,
    width: 1200,
    height: 630,
  };

  if (page === 'home') {
    const softwareWithVersion = { ...software, softwareVersion: info.version };
    const webpage = {
      '@type': 'WebPage',
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      name: copy.meta.homeTitle,
      description: copy.meta.homeDescription,
      isPartOf: { '@id': ids.websiteId },
      about: { '@id': ids.softwareId },
      mainEntity: { '@id': ids.softwareId },
      primaryImageOfPage: imageOfPage,
      inLanguage: htmlLang,
      dateModified: info.dateModified,
    };
    const faq = {
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      isPartOf: { '@id': ids.websiteId },
      inLanguage: htmlLang,
      mainEntity: copy.faq.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    };
    return {
      '@context': 'https://schema.org',
      '@graph': [organization, website, softwareWithVersion, webpage, faq],
    };
  }

  const webpage = {
    '@type': 'WebPage',
    '@id': `${pageUrl}#webpage`,
    url: pageUrl,
    name: copy.meta.promptTitle,
    description: copy.meta.promptDescription,
    isPartOf: { '@id': ids.websiteId },
    primaryImageOfPage: imageOfPage,
    inLanguage: htmlLang,
    dateModified: info.dateModified,
    breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
  };
  const breadcrumb = {
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: siteName(lang),
        item: SITE.url,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: copy.seo.breadcrumbPrompt,
        item: pageUrl,
      },
    ],
  };
  const article = {
    '@type': 'TechArticle',
    '@id': `${pageUrl}#article`,
    headline: copy.meta.promptTitle,
    description: copy.seo.articleDescription,
    articleSection: copy.seo.articleSection,
    inLanguage: htmlLang,
    dateModified: info.dateModified,
    author: { '@id': ids.organizationId },
    publisher: { '@id': ids.organizationId },
    mainEntityOfPage: { '@id': `${pageUrl}#webpage` },
    about: {
      '@type': 'SoftwareApplication',
      name: siteName(lang),
      url: SITE.url,
    },
    keywords: copy.seo.keywords.prompt,
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [organization, website, webpage, breadcrumb, article],
  };
}

export function renderHeadMetadata(
  page: SitePage,
  lang: Lang,
  info: SiteBuildInfo,
): string {
  const copy = messages[lang];
  const title = page === 'home' ? copy.meta.homeTitle : copy.meta.promptTitle;
  const description =
    page === 'home' ? copy.meta.homeDescription : copy.meta.promptDescription;
  const pageKey: 'home' | 'prompt' = page;
  const canonical = sitePageCanonicalUrl(page, lang);
  const zhUrl = sitePageCanonicalUrl(page, 'zh');
  const enUrl = sitePageCanonicalUrl(page, 'en');
  const imageUrl = `${SITE.url}og-image.png`;
  const keywords = page === 'home' ? copy.seo.keywords.home : copy.seo.keywords.prompt;
  const imageAlt = copy.seo.ogImageAlt[pageKey];
  const twitterDescription =
    page === 'home'
      ? copy.seo.twitter.homeDescription
      : copy.seo.twitter.promptDescription;
  const markdown =
    page === 'home'
      ? { href: `${SITE.url}index.md`, title: 'Markdown' }
      : { href: `${SITE.url}prompt.md`, title: 'Markdown' };
  const llmsLink =
    page === 'home'
      ? `    <link rel="alternate" type="text/plain" href="${SITE.url}llms.txt" title="llms.txt" />\n`
      : '';
  const locale = lang === 'zh' ? 'zh_CN' : 'en_US';
  const alternateLocale = lang === 'zh' ? 'en_US' : 'zh_CN';

  return `    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
    <meta name="author" content="yinheli" />
    <meta name="keywords" content="${escapeHtml(keywords)}" />
    <link rel="canonical" href="${canonical}" />
    <link rel="alternate" hreflang="zh-CN" href="${zhUrl}" />
    <link rel="alternate" hreflang="en" href="${enUrl}" />
    <link rel="alternate" hreflang="x-default" href="${zhUrl}" />
    <link rel="alternate" type="text/markdown" href="${markdown.href}" title="${markdown.title}" />
${llmsLink}    <meta property="og:type" content="${page === 'home' ? 'website' : 'article'}" />
    <meta property="og:site_name" content="${escapeHtml(siteName(lang))}" />
    <meta property="og:locale" content="${locale}" />
    <meta property="og:locale:alternate" content="${alternateLocale}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(twitterDescription)}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />
    <script type="application/ld+json">
${jsonScript(buildJsonLd(page, lang, info))}
    </script>`;
}

export function renderSitemap(info: SiteBuildInfo): string {
  const pageEntries: Array<{ page: SitePage; priority: string }> = [
    { page: 'home', priority: '1.0' },
    { page: 'prompt', priority: '0.7' },
  ];
  const urls: string[] = [];
  for (const { page, priority } of pageEntries) {
    for (const lang of ['zh', 'en'] as const) {
      const loc = sitePageCanonicalUrl(page, lang);
      urls.push(`  <url>
    <loc>${loc}</loc>
    <lastmod>${info.dateModified}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${priority}</priority>
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${sitePageCanonicalUrl(page, 'zh')}" />
    <xhtml:link rel="alternate" hreflang="en" href="${sitePageCanonicalUrl(page, 'en')}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${sitePageCanonicalUrl(page, 'zh')}" />
  </url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

