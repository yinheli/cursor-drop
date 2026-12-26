import fs from 'node:fs';
import path from 'node:path';

import type { Lang } from '../src/types';
import type { SitePage } from '../src/lib/sitePaths';
import {
  renderHeadMetadata,
  renderSitemap,
  type SiteBuildInfo,
} from './lib/site-meta';

const SEO_START = '<!-- seo:start -->';
const SEO_END = '<!-- seo:end -->';
const APP_START = '<!-- app:start -->';
const APP_END = '<!-- app:end -->';

function replaceBlock(html: string, start: string, end: string, content: string): string {
  const pattern = new RegExp(
    `[ \\t]*${escapeRegExp(start)}[\\s\\S]*?[ \\t]*${escapeRegExp(end)}`,
  );
  if (!pattern.test(html)) throw new Error(`Missing HTML block markers ${start} ... ${end}`);
  return html.replace(pattern, () => content);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function injectPage(
  template: string,
  page: SitePage,
  lang: Lang,
  appHtml: string,
  info: SiteBuildInfo,
): string {
  const htmlLang = lang === 'zh' ? 'zh-CN' : 'en';
  let html = template.replace(/<html lang="[^"]*">/, `<html lang="${htmlLang}">`);
  html = replaceBlock(html, SEO_START, SEO_END, renderHeadMetadata(page, lang, info));
  html = replaceBlock(html, APP_START, APP_END, `\n${appHtml}\n    `);
  html = html.replace('<div id="root">', '<div id="root" data-prerendered="true">');
  if (lang === 'en') {
    html = html.replace(/(src|href)="\.\/(assets\/[^"]+)"/g, '$1="../$2"');
    html = html.replace(
      /(src|href)="\.\/(apple-touch-icon\.png|favicon-32\.png|favicon\.ico|icon-192\.png|icon-512\.png|site\.webmanifest)"/g,
      '$1="../$2"',
    );
  }
  return html;
}

export interface PrerenderOptions {
  distDir: string;
  info: SiteBuildInfo;
  renderSitePage: (page: SitePage, lang: Lang) => string;
}

const PAGES: Array<SitePage> = ['home', 'prompt'];

export function prerenderSite({
  distDir,
  info,
  renderSitePage,
}: PrerenderOptions): void {
  const templates: Record<SitePage, string> = {
    home: fs.readFileSync(path.join(distDir, 'index.html'), 'utf8'),
    prompt: fs.readFileSync(path.join(distDir, 'prompt.html'), 'utf8'),
  };

  for (const page of PAGES) {
    const template = templates[page];
    const zh = injectPage(template, page, 'zh', renderSitePage(page, 'zh'), info);
    const en = injectPage(template, page, 'en', renderSitePage(page, 'en'), info);
    const zhFile = page === 'home' ? 'index.html' : 'prompt.html';
    const enFile = page === 'home' ? 'en/index.html' : 'en/prompt.html';
    fs.mkdirSync(path.dirname(path.join(distDir, enFile)), { recursive: true });
    fs.writeFileSync(path.join(distDir, zhFile), zh);
    fs.writeFileSync(path.join(distDir, enFile), en);
  }

  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), renderSitemap(info));
}
