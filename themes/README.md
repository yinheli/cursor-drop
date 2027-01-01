# Built-in Themes Architecture

The built-in themes are one shared React application with five lazy-loaded design
chunks. Visual identity belongs to each theme; product behavior belongs to shared code.

## Layer map

| Layer | Path | Owns |
|---|---|---|
| Domain/runtime | `src/core/` | API/state/auth, history virtualization, quick actions, input control math, sound engine, text safety helpers, stats aggregation/care tiers (`stats.ts`), target/agents/windows SSE normalization (`targetStream.ts`, `agentsStream.ts`, `windowsStream.ts`), theme switch storage |
| Shared UI | `src/app/` | Behavior primitives and overlays shared by every built-in theme: `ThemeApp`, `AuthStage` (gate/app crossfade stage), `Gate`, `AppBody`, `HistoryList`, `MessageViewer` (double-tap fullscreen message reader), `SendButton`, `ThemeNotice`, `QuickBar`, `RemoteKeyboard`, `TargetStrip`, `HistoryControlDock`, `ControlPanel`, `AgentsPanel`, `WindowPanel`, `StatsPage`, stats share image builder (`statsShare.ts`), settings and quick-bar editors |
| Shared styles | `src/styles/` | Reset/base, tokenized control deck, shared chrome skeleton (`chrome.css`), full-screen keyboard (`keyboard.css`), tokenized stats page (`stats.css`) |
| Registry | `src/app/themeRegistry.ts` | Single place for built-in theme ids, lazy loaders, document meta, picker swatches and the default theme |
| Theme | `<id>/` | Manifest, fonts/assets, CSS tokens, visual layout composition and theme-voice copy |

## What a theme must provide

Each `<id>/theme.tsx` default-exports a `ThemeDefinition`:

- `soundProfile` — key from `src/core/sounds.ts`
- `copy` — theme-voice strings (`emptySend`, `emptyHistory`, pending/failed wording,
  `soundDescription`). Generic protocol errors/loading/aria strings come from
  `themeCopy.ts` and `i18n`; override them only when the theme intentionally changes wording.
- `loadMoreAt`, optional `reverseHistory`, optional `historyMode` returning
  `'keep' | 'start' | 'end' | 'more'`
- `renderHistoryItem` — build row content with `historyHtml.ts` helpers
  (`historyItemHtml`, `historyTimeHtml`, `historyTextHtml`, `historyErrorHtml`,
  `historyActionsHtml`). Never hand-assemble action buttons or `data-*` hooks.
- `Layout` — compose the page with shared primitives (`SkipToInput`, `AuthStage` wrapping
  `Gate` and `AppBody`, `QuickBar`, `TargetStrip`, `ComposerTextarea`, `ComposerTools`, `CharCount`,
  `SendButton`, `ThemeNotice`, `HistoryControlDock`, `HistoryList`, `TopbarControls`). Do
  not manually recreate `#sendBtn`, `data-auth`, history refs/click wiring or notice
  live-region attrs.
- `style.css` — define the shared `--stats-*`, `--viewer-*`, and `--ctrl-agents-*` tokens required by
  `src/styles/stats.css`, the shared fullscreen message viewer, and the shared Agents and Windows tabs (the token lists are
  enforced by `src/app/themes.test.ts`). The shared stats page and its `#stats` entry in
  `HistoryControlDock` are wired once in shared code.

Shared action labels come from `historyActionLabels(lang)`; theme `Labels` interfaces
extend `HistoryActionLabels` and spread the shared labels before adding theme-only labels.

## Adding or changing a built-in theme

1. Add/update `<id>/manifest.json`, `theme.tsx`, `style.css`, fonts/assets and
   `assets/fonts.css`.
2. Register `meta`, `swatch` and lazy `load` in `src/app/themeRegistry.ts`.
3. If the theme introduces a new sound profile, add its key/implementation in
   `src/core/sounds.ts`; otherwise reuse an existing profile.
4. Run from `themes/`: `bun run typecheck`, `bun test`, `bun run build`.
5. `bun test` enforces manifest ↔ registry sync, metadata prefixes, copy completeness,
   history escaping/action hooks and history mode values. Typecheck covers `*/theme.tsx`
   as well as `src/`.

## Rules of thumb

- Shared code owns mechanics, accessibility, persistence, error handling and safe HTML
  generation. Themes own art direction, layout composition, motion and voice copy.
- Do not import across theme folders. Do not add a second place that hardcodes theme ids,
  picker swatches or sound profile unions.
- Do not add theme-specific class names to shared CSS selectors; expose a common class or
  a CSS custom property instead.
- Generic strings (`invalidEmpty`, `authLost`, loading/history errors) belong in
  `src/app/themeCopy.ts`; only theme-voice strings belong in `<id>/theme.tsx`.

## Custom/third-party themes

Custom themes remain self-contained static folders under `<data_dir>/themes/<id>/` and do
not import this runtime. Their contract is `manifest.json` plus the behavior documented in
`apps/site/src/content/theme-prompt.md`; this shared React architecture is private to the
built-in themes and may be refactored freely.
