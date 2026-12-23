import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

import { prerenderSite } from './prerender';
import { readSiteBuildInfo } from './lib/site-meta';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ssrDir = path.join(rootDir, '.ssr');

fs.rmSync(ssrDir, { recursive: true, force: true });

await build({ root: rootDir, configFile: path.join(rootDir, 'vite.config.ts') });

await build({
  root: rootDir,
  configFile: path.join(rootDir, 'vite.config.ts'),
  build: {
    ssr: path.join(rootDir, 'src/entry-server.tsx'),
    outDir: ssrDir,
    emptyOutDir: true,
  },
});

try {
  const entryUrl = pathToFileURL(path.join(ssrDir, 'entry-server.js')).href;
  const { renderSitePage } = (await import(entryUrl)) as {
    renderSitePage: (page: 'home' | 'prompt', lang: 'zh' | 'en') => string;
  };
  prerenderSite({
    distDir: path.join(rootDir, 'dist'),
    info: readSiteBuildInfo(),
    renderSitePage,
  });
} finally {
  fs.rmSync(ssrDir, { recursive: true, force: true });
}
