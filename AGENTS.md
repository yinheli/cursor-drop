# AGENTS.md

Guide for AI coding agents. Read the code and canonical docs before changing behavior; keep changes focused and prefer existing helpers/contracts; do not add frameworks or change directory conventions. Never claim a check you did not run; when behavior changes, update every affected file in Change Routing in the same change. Put new contracts in the canonical docs or tests, not here.

**Canonical docs:** `CONTRIBUTING.md` (setup, checks, workflow, release — owns the command list), `schemas/theme.schema.json` (manifest), `themes/README.md` (built-in theme architecture), `apps/site/src/content/theme-prompt.md` (`theme-prompt.md` below; theme/API contract), `SECURITY.md` (private reports), `THIRD_PARTY_NOTICES.md` (licenses). Code and tests own exact constants, protocols, error codes, and security assertions.

## Repository Map

| Path | Responsibility |
|---|---|
| `apps/desktop/src/core/` | Framework-agnostic backend: config, HTTP/API, themes, devices, input, history, updates |
| `apps/desktop/src/ui/` | CPUI UI: tray, windows, panel, platform, bilingual copy |
| `apps/desktop/tests/` | Offscreen UI tests |
| `apps/site/` | Site and theme/manifest validation |
| `themes/` | Built-in themes; shared runtime `themes/src/`, per-theme art/copy `themes/<id>/` |
| `schemas/` | Theme manifest schema |
| `assets/`, `scripts/` | Icons and `Info.plist`; `run_debug`, `release`, `make_icons` |

## Verification

Run the relevant commands from the repository root (this list mirrors `CONTRIBUTING.md`):

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
cargo deny check

bun install --cwd themes --frozen-lockfile
bun run --cwd themes typecheck && bun run --cwd themes test && bun run --cwd themes build

bun install --cwd apps/site --frozen-lockfile
bun run --cwd apps/site check && bun run --cwd apps/site build
```

Bun ≥ 1.4 is required; Cargo builds and tests build themes via `apps/desktop/build.rs`. Regenerate icons with `bun scripts/make_icons.ts` only when needed. Windows cross-check on macOS (mingw-w64 with target C compiler + `windres`): run `cargo check`, `cargo clippy -- -D warnings`, and `cargo test --no-run`, adding `--workspace --all-targets --target x86_64-pc-windows-gnu --locked` to each (before `--`). CI covers native MSVC; tray/installer/auto-update checks remain manual.

## Hard Rules

- **CPUI isolation.** Keep CPUI pinned and upgrade only in dedicated macOS + Windows changes; production CPUI types live only in `apps/desktop/src/ui/`; `core/` stays UI-agnostic (platform OS bindings allowed; `main.rs` only calls `ui::launch()`).
- **Theme contract.** Keep custom themes self-contained static folders under `<data_dir>/themes/<id>/` with no runtime external requests; manifest fields live in `schemas/theme.schema.json` and `core/themes.rs` validation.
- **Theme spec & site.** Treat `theme-prompt.md` as the only full theme spec; the site shows only short prompts pointing to it. Never add top-level `skills/`, `SKILL.md`, or MCP; keep zh/en copy, `apps/site/public/` mirrors, and `index.html`/`prompt.html` fallback copy in sync (`bun run --cwd apps/site mirrors`).
- **Built-in themes.** Keep shared behavior in `themes/src/`; `themes/<id>/` owns only manifest, layout/voice copy, `style.css`, and fonts/assets; no cross-theme imports or symlinks; `preview.png` stays out of the binary unless size-reviewed.
- **Local-first, privacy, honesty.** No accounts, cloud, or relay; only the GitHub update check and user-confirmed update download leave the desktop. Never leak tokens, clipboard contents, or message text into logs/console/title/URLs/errors (in URLs, the pairing token belongs only in the `#pair=…` fragment); never fake or hide a failure.
- **Security boundaries.** Never weaken the LAN peer filter, CSP/Origin checks, path-traversal protections, `0600` config writes, or pairing/device lifecycle and revocation; keep related tests passing.
- **Input pipeline.** Run permission/secure-input/foreground preflight before any user action; run a suffix only after a successful paste; `/api/keys` and `/api/input` must share preflight/serialization with sends, validate/allowlist input, never touch clipboard/history, and never mask error codes.
- **Updates.** Keep background update checks on by default but never download/install without a user click; verify `SHA256SUMS.txt`/API digest; keep a skipped version skipped until a newer release; always surface failures and never silently exit; release via `bun scripts/release.ts`.
- **History.** Keep history in SQLite `history.db` (never `config.json`); make migrations fail closed and preserve the DB, with backup-and-rebuild only for SQLite corruption; keep history APIs lazy and built-in themes on the shared bounded virtual list.
- **Licensing.** Keep code `MIT OR Apache-2.0`; keep the CPUI Apache notice without CPUI branding; keep OFL font files and third-party theme licenses/attribution.

## Change Routing

| Change | Read / update | Verify |
|---|---|---|
| Manifest fields / theme validation | `schemas/theme.schema.json`, `apps/desktop/src/core/themes.rs`, `apps/site/scripts/{validate-themes.ts,lib/manifest.ts}`, `apps/site/src/data/manifest-notes.ts`, `apps/site/src/content/theme-prompt.md`, `apps/site/src/assets/theme-previews/`, built-in manifests, tests | site check, Rust tests |
| Built-in / shared themes | `themes/README.md`, `themes/src/`, affected `themes/<id>/`, `theme-prompt.md` if contract-facing | themes checks, browser |
| Desktop UI / tray / i18n | `apps/desktop/src/ui/` (paired zh/en), `apps/desktop/tests/ui_preview.rs` | Rust/UI tests, screenshots |
| Site copy / prompt / mirrors | `apps/site/src/content/{home.ts,siteCopy.ts,theme-prompt.md}`, `apps/site/src/i18n/{messages.ts,shared.ts}`, `apps/site/scripts/generate-mirrors.ts`, `apps/site/public/{index.md,prompt.md,llms.txt,llms-full.txt}`, `apps/site/{index,prompt}.html` fallbacks, site tests | site check + build |
| Security / pairing / LAN / CSP / static serving | `apps/desktop/src/core/{web,server,devices,assets,net,config}.rs`, `apps/desktop/src/core/tests/` | core tests |
| Paste / keys / remote control | `apps/desktop/src/core/{actuator,action,paste,keys,input,input_session,system,server}.rs`, `themes/src/app/ControlPanel.tsx`, `themes/src/core/{controlInput,client}.ts`, tests | core tests, themes checks, browser touch check |
| History / stats / share image | `apps/desktop/src/core/{history.rs,history_migrations.rs}`, `apps/desktop/src/core/tests/stats.rs`, `themes/src/app/{HistoryList,StatsPage}.tsx`, `themes/src/app/statsShare.ts`, `themes/src/core/{virtualList,stats}.ts`, `theme-prompt.md` | core/themes/site checks, browser |
| Updates / dependencies / licenses / release | `apps/desktop/src/core/updater/`, `Cargo.lock`, `deny.toml`, `THIRD_PARTY_NOTICES.md`, `.github/workflows/`, `scripts/` | updater tests, `cargo deny check`, site build |

After a dependency upgrade, run `cargo deny check`, remove stale skips, add only reasoned skips for pinned-upstream duplicates, and sync `THIRD_PARTY_NOTICES.md`. Release/deploy mechanics are owned by `CONTRIBUTING.md` and `.github/workflows/`.

## Testing Notes

- Test locations: module-local `#[cfg(test)]` plus `apps/desktop/src/core/tests/` (shared fixtures in `apps/desktop/src/core/test_support.rs`); desktop UI in `apps/desktop/tests/ui_preview.rs`; themes in `themes/src/**/*.test.ts`; site in `apps/site/tests/`.
- Prefer the offscreen `Harness`; screenshots: `CURSORDROP_UI_DUMP=/tmp/dir cargo test -p cursordrop --test ui_preview`. Never send real keystrokes to unrelated apps or change real system settings/login items; mock them.
- Browser-check responsive UI at 320/390 and short viewports 320–500px; keep mobile layouts normal-size and scrollable; verify history rendering with 500+ mock messages (DOM count, scroll anchor, lazy load).
- Report vulnerabilities privately per `SECURITY.md`, never in public issues.
