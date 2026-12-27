import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prerenderSite } from '../scripts/prerender';

const TEMPLATE = `<!doctype html>
<html lang="zh-CN">
  <head>
    <!-- seo:start --><!-- seo:end -->
  </head>
  <body>
    <div id="root"><!-- app:start -->
      <main class="seo-fallback">fallback</main>
    <!-- app:end --></div>
  </body>
</html>
`;

describe('prerendered app markup', () => {
  it('injects app HTML without surrounding whitespace nodes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cursordrop-prerender-'));
    try {
      fs.writeFileSync(path.join(dir, 'index.html'), TEMPLATE);
      fs.writeFileSync(path.join(dir, 'prompt.html'), TEMPLATE);
      prerenderSite({
        distDir: dir,
        info: { version: '0.0.0', dateModified: '2026-01-01' },
        renderSitePage: () => '<main>stub</main>',
      });

      for (const file of ['index.html', 'prompt.html', 'en/index.html', 'en/prompt.html']) {
        const html = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(html, file).toContain('<div id="root" data-prerendered="true"><main>stub</main></div>');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
