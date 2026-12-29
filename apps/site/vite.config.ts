import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { siteContentPlugin } from './scripts/vite-plugin-site.ts';
import { analyticsPlugin } from './scripts/vite-plugin-analytics.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const measurementId = process.env.VITE_GA_MEASUREMENT_ID?.trim();
  const analytics = mode === 'production' && measurementId ? analyticsPlugin(measurementId) : undefined;

  return {
    base: './',
    plugins: [siteContentPlugin(), ...(analytics ? [analytics] : []), react()],
    server: {
      host: '127.0.0.1',
      port: 4310,
    },
    preview: {
      host: '127.0.0.1',
      port: 4310,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      cssCodeSplit: true,
      chunkSizeWarningLimit: 750,
      rollupOptions: {
        input: {
          home: path.resolve(rootDir, 'index.html'),
          prompt: path.resolve(rootDir, 'prompt.html'),
          hero: path.resolve(rootDir, 'hero.html'),
        },
      },
    },
  };
});
