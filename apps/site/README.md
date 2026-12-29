# Cursor Drop site

Official bilingual site for 落字 Cursor Drop, statically built for GitHub Pages at `/cursor-drop/`.

## Stack

- **Bun** for runtime, package management, scripts, and tests
- **Vite 8** + **React 19** + **TypeScript strict**
- Hand-written CSS (no UI, router, i18n, or SSG framework)
- `bun test` + happy-dom + Testing Library; ESLint
- Real-time Three.js hero in `src/hero-film/`, rendered in `hero.html` and embedded in the home page as a same-origin, non-interactive iframe

## Commands

Run from `apps/site` (or with `--cwd apps/site` from the repository root):

```sh
bun install
bun run dev        # http://127.0.0.1:4310
bun run check      # validate + typecheck + lint + test
bun run build      # validate + mirrors + typecheck + Vite build + SSR prerender
bun run preview    # serve dist/ at http://127.0.0.1:4310
bun run mirrors    # regenerate public/{index.md,prompt.md,llms.txt,llms-full.txt}
```

The site reads theme manifests and previews from the repository's `themes/` and `schemas/theme.schema.json`, so build the themes before a full local verification (`bun run --cwd themes build`).

## Architecture

- **Static, subpath-safe**: Vite `base: './'` with three entries (`index.html`, `prompt.html`, `hero.html`). No backend and no runtime external requests. Production builds optionally inject Google Analytics only into the two page entries when `VITE_GA_MEASUREMENT_ID` is set; the hero iframe is excluded.
- **Two pages, two languages**: home (`/` + `/en/`) and theme prompt (`/prompt.html` + `/en/prompt.html`); `?lang=` normalizes to the language path.
- **Prerender + hydrate**: `scripts/build.ts` runs the client build, builds `src/entry-server.tsx` with `react-dom/server`, then injects app HTML and SEO head metadata into HTML comment markers (`scripts/prerender.ts`). `src/mount.tsx` hydrates the prerendered roots. All copy, FAQ (14 items), download facts, and theme data are in the initial HTML; the templates ship no-JS fallback content.
- **Build-time content pipeline**: `scripts/vite-plugin-site.ts` provides `virtual:site-content` from real `themes/` manifests, `src/assets/theme-previews/`, and `schemas/theme.schema.json`, validates `src/content/theme-prompt.md` against the schema, emits `themes.json` and `themes/<id>/preview.png`, and fails the build on validation errors. `src/assets/theme-previews/` holds committed copies of the theme previews with a phone status bar composited on top; update them alongside the source theme previews.
- **Copy and data**: home and prompt-page copy live in `src/content/home.ts` and `src/content/siteCopy.ts`; shared SEO/common/footer copy lives in `src/i18n/shared.ts`; `src/i18n/messages.ts` assembles the typed bilingual message tree. `src/data/site.ts` is the single source for URLs, release downloads, and the raw theme-prompt URL. `scripts/generate-mirrors.ts` generates the Markdown/LLM mirrors from the same copy and schema rows.
- **Hero film**: autoplays the looping Three.js feature film after the phone model loads (no play button), pauses when offscreen/hidden, and loops with a 2.5s pause. Supports `?lang=zh|en`; falls back to a static poster and honest error state. `public/hero/` contains the optimized GLB models, Mac icons, and font; `public/media/hero-poster.webp` is the poster frame.
- **Visual system**: warm paper `#f4f2ec`, pine `#27493b`, ink `#151e1a`, copper `#c26d48`, subtle dot grid and grain. Screenshots use burgundy device frames (`PhoneFrame`) with subtle pointer-driven tilt (`Tilt`, disabled for reduced motion/touch). Five built-in theme previews come from the theme pipeline.
- **Responsive**: desktop editorial grid collapses at 1100px; ≤760px hides the download band, header download/GitHub CTA, and nav links while keeping normal-size scrollable content and the mobile hero layout. No QR/download imagery on mobile.
- **SEO / GEO**: per-language/page title, description, canonical, `hreflang` (zh-CN/en/x-default), Open Graph/Twitter, `og-image.png`, JSON-LD (`Organization`, `WebSite`, `SoftwareApplication`, `WebPage`, `FAQPage`, `TechArticle`, `BreadcrumbList`), generated `sitemap.xml`, crawler-friendly `robots.txt`, `llms.txt`, `llms-full.txt`, and Markdown mirrors linked via `<link rel="alternate" type="text/markdown">`. The full theme specification lives only in `src/content/theme-prompt.md`; the raw GitHub URL points there.
- **Tests**: `tests/` covers manifest/schema validation, site content contract, short prompt, paths/language URLs, i18n parity, language switching, prerender injection, install metadata, analytics injection, GEO/SEO assets and mirror sync, SSR facts, hero loading/error states, tilt/frames, home sections/FAQ, and prompt copy behavior.

## Files

- `scripts/build.ts`, `scripts/prerender.ts`, `scripts/lib/*` — build, SSR injection, metadata, schema/theme validation, content loading
- `scripts/vite-plugin-site.ts`, `scripts/vite-plugin-analytics.ts`, `scripts/generate-mirrors.ts` — virtual content/dev endpoints/emitted assets, production analytics, mirrors
- `src/pages/*`, `src/components/*`, `src/styles/*` — pages, hero wrapper, header/footer, phone frames, tilt, styles
- `src/content/*`, `src/data/*`, `src/i18n/*`, `src/lib/*` — copy, site facts, i18n, path/OS/clipboard helpers
- `src/hero-film/*`, `src/hero-main.ts`, `hero.html` — self-contained Three.js hero runtime and iframe entry
- `src/assets/*` — bundled font, license, and processed theme previews
- `public/hero/*`, `public/media/*`, `public/assets/fonts/*` — hero models/icons/font, screenshots/diagrams/poster, font license, plus icons, manifest, robots, and generated mirrors
