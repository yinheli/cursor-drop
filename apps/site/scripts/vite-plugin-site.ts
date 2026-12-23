import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

import {
  FONT_LICENSE_PATH,
  NOTES_PATH,
  PROMPT_PATH,
  SCHEMA_PATH,
  THEMES_DIR,
  loadSiteContent,
  type SiteContentBundle,
} from './lib/site-content.ts';
import { readSiteBuildInfo, renderSitemap } from './lib/site-meta.ts';
import type { SiteContent } from '../src/types';

export const VIRTUAL_SITE_CONTENT_ID = 'virtual:site-content';
const RESOLVED_ID = `\0${VIRTUAL_SITE_CONTENT_ID}`;

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
): void {
  const length = typeof body === 'string' ? Buffer.byteLength(body) : body.length;
  response.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

function payloadOf(bundle: SiteContentBundle): SiteContent {
  return {
    themes: bundle.themes,
    defaultThemeId: bundle.defaultThemeId,
    schemaRows: bundle.schemaRows,
  };
}

export function siteContentPlugin(): Plugin {
  let bundle: SiteContentBundle = loadSiteContent();
  let isSsr = false;

  const watchedFiles = (): string[] => [
    PROMPT_PATH,
    NOTES_PATH,
    SCHEMA_PATH,
    FONT_LICENSE_PATH,
    ...[...bundle.previewFiles.values()],
    path.join(THEMES_DIR, 'index.html'),
    path.join(THEMES_DIR, 'package.json'),
    ...bundle.themes.map((theme) => path.join(THEMES_DIR, theme.id, 'manifest.json')),
    ...bundle.themes.map((theme) => path.join(THEMES_DIR, theme.id, 'theme.tsx')),
    ...bundle.themes.map((theme) => path.join(THEMES_DIR, theme.id, 'style.css')),
  ];

  return {
    name: 'cursordrop-site-content',
    enforce: 'pre',

    configResolved(config) {
      bundle = loadSiteContent();
      isSsr = Boolean(config.build.ssr);
    },

    resolveId(id) {
      if (id === VIRTUAL_SITE_CONTENT_ID) return RESOLVED_ID;
      return null;
    },

    load(id) {
      if (id !== RESOLVED_ID) return null;
      return `export const siteContent = ${JSON.stringify(payloadOf(bundle))};\n`;
    },

    configureServer(server) {
      const refresh = () => {
        try {
          bundle = loadSiteContent();
          server.config.logger.info('site content reloaded (themes / schema / prompt)');
          server.ws.send({ type: 'full-reload' });
        } catch (error) {
          server.config.logger.error(
            `Site validation failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      };
      const tracked = new Set(watchedFiles());
      server.watcher.add([...tracked]);
      server.watcher.on('change', (file) => {
        if (tracked.has(path.resolve(file))) refresh();
      });

      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next) => {
        let pathname: string;
        try {
          pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
        } catch {
          next();
          return;
        }

        // Dev only: English pages are prerendered at build time; keep dev refreshes
        // working by routing them through the language override on the root page.
        if (pathname === '/en' || pathname === '/en/' || pathname === '/en/index.html') {
          res.writeHead(302, { Location: '/?lang=en' });
          res.end();
          return;
        }
        if (pathname === '/en/prompt.html') {
          res.writeHead(302, { Location: '/prompt.html?lang=en' });
          res.end();
          return;
        }

        if (pathname === '/sitemap.xml') {
          send(res, 200, 'application/xml; charset=utf-8', renderSitemap(readSiteBuildInfo()));
          return;
        }

        if (pathname === '/themes.json') {
          send(res, 200, 'application/json; charset=utf-8', bundle.themesJson);
          return;
        }
        if (pathname === '/assets/fonts/OFL-familjen-grotesk.txt') {
          send(res, 200, 'text/plain; charset=utf-8', fs.readFileSync(FONT_LICENSE_PATH));
          return;
        }
        const themeMatch = pathname.match(/^\/themes\/([^/]+)\/preview\.png$/);
        if (themeMatch) {
          const id = themeMatch[1] ?? '';
          const file = bundle.previewFiles.get(id);
          if (file) {
            send(res, 200, 'image/png', fs.readFileSync(file));
            return;
          }
          send(res, 404, 'text/plain; charset=utf-8', 'Not Found\n');
          return;
        }
        next();
      });
    },

    buildStart() {
      bundle = loadSiteContent();
      for (const file of watchedFiles()) {
        this.addWatchFile(file);
      }
    },

    generateBundle() {
      if (isSsr) return;
      this.emitFile({
        type: 'asset',
        fileName: 'themes.json',
        source: bundle.themesJson,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'assets/fonts/OFL-familjen-grotesk.txt',
        source: fs.readFileSync(FONT_LICENSE_PATH),
      });
      for (const theme of bundle.themes) {
        const file = bundle.previewFiles.get(theme.id);
        if (!file) throw new Error(`Missing preview for theme "${theme.id}"`);
        this.emitFile({
          type: 'asset',
          fileName: `themes/${theme.id}/preview.png`,
          source: fs.readFileSync(file),
        });
      }
    },

  };
}
