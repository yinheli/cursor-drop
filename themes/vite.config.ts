import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));

// Emit each built-in theme's manifest alongside the shared runtime bundle so a direct
// `bun run --cwd themes build` produces a complete `.build/` tree (Vite clears outDir first).
function emitThemeManifests(): Plugin {
  return {
    name: 'cursordrop-emit-theme-manifests',
    apply: 'build',
    closeBundle() {
      const outDir = path.join(root, '.build');
      let count = 0;
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        if (entry.name === 'src' || entry.name === 'node_modules') continue;
        const manifest = path.join(root, entry.name, 'manifest.json');
        if (!fs.existsSync(manifest)) continue;
        const target = path.join(outDir, entry.name);
        fs.mkdirSync(target, { recursive: true });
        fs.copyFileSync(manifest, path.join(target, 'manifest.json'));
        count++;
      }
      if (count === 0) {
        throw new Error('themes build produced no built-in <id>/manifest.json files');
      }
    },
  };
}

// Built-in themes share one React application and one runtime chunk. Each theme is a lazy
// chunk with its own CSS, fonts and layout so the five themes never load each other's styles.
// The output directory is embedded by `apps/desktop` at build time and is never committed.
export default defineConfig({
  root,
  base: './',
  plugins: [react(), tailwindcss(), emitThemeManifests()],
  build: {
    outDir: '.build',
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: true,
    sourcemap: false,
    rollupOptions: {
      input: path.join(root, 'index.html'),
      output: {
        entryFileNames: 'assets/app-[hash].js',
        chunkFileNames: 'assets/chunk-[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
