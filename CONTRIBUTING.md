# Contributing to Cursor Drop

Thanks for helping improve **落字 / Cursor Drop**! This is currently a **0.3.0 preview**.

## Ways to help

- Report bugs, suggest features, or share theme ideas via GitHub Issues.
- Improve the Rust desktop app, built-in themes, official website, or documentation.
- Test on real devices — especially Windows tray, IME, mixed DPI, and MSI install/upgrade; and macOS (Apple Silicon and Intel) Accessibility, Secure Input, and packaged `.app` behavior.
- Open an issue to align on scope before starting a large change.

## Setup and checks

Requirements: Rust ≥ 1.89 (stable) and Bun ≥ 1.4. No Node.js or npm needed.

Run from the repository root:

```sh
# Desktop app
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked

# Dependency policy (advisories, licenses, bans, sources; config in deny.toml)
# Install once: cargo install cargo-deny --locked (or use a prebuilt release)
cargo deny check

# Built-in themes
bun install --cwd themes --frozen-lockfile
bun run --cwd themes typecheck
bun run --cwd themes test
bun run --cwd themes build

# Official website
bun install --cwd apps/site --frozen-lockfile
bun run --cwd apps/site check
bun run --cwd apps/site build
```

Useful commands:

- Run the desktop app (debug; stops any running CursorDrop, rebuilds, logs to `target/debug/cursordrop.log`; on macOS signs with `Cursor Drop Dev`, an `Apple Development` identity, or creates `Cursor Drop Dev` in the login keychain when missing; override with `CURSORDROP_SIGN_IDENTITY`): `bun scripts/run_debug.ts`
- Run a release build: `cargo run --release -p cursordrop` (verify tray, single-instance behavior, and the real API)
- Preview the website: `bun run --cwd apps/site dev` (`http://127.0.0.1:4310/`)
- Export offscreen desktop UI screenshots: `CURSORDROP_UI_DUMP=/tmp/ui-shots cargo test -p cursordrop --test ui_preview`
- Regenerate application icons: `bun scripts/make_icons.ts`

Real drop testing pastes into the foreground application — do not trigger it casually in an unrelated environment. Automated tests use an injected fake paster.

## Guidelines

- **Issues / PRs**: explain why, what changed, and how it was verified. Keep a PR focused on one thing. Chinese or English is fine; stay consistent within a thread.
- **Commit messages**: use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `perf:`, `test:`, `build:`, `ci:`, `chore:`). Release notes are generated with [git-cliff](https://git-cliff.org/) using [`cliff.toml`](cliff.toml).
- **Core constraints**:
  - CPUI is pinned at `=0.4.3`; CPUI types belong only in `apps/desktop/src/ui/`.
  - Report failures honestly — never pretend a paste succeeded.
  - Themes stay offline and self-contained at runtime.
  - Keep `schemas/theme.schema.json`, desktop validation, website prompts, and tests in sync.
- **Themes and website**:
  - Built-in themes share code in `themes/src/`; each theme's layout and copy live in `themes/<id>/theme.tsx`. Both Chinese and English UI copy must stay in sync.
  - Website copy lives in `apps/site/src/content/` (`home.ts`, `siteCopy.ts`) and `apps/site/src/i18n/` (`messages.ts`, `shared.ts`); update both languages, regenerate mirrors with `bun run --cwd apps/site mirrors`, and keep `apps/site/src/content/theme-prompt.md`, the schema, and notes aligned.
  - Changes to `apps/site/`, `themes/`, or `schemas/` on `main` deploy the website via GitHub Pages.
  - Google Analytics is injected only into production site page builds when the `GA_MEASUREMENT_ID` GitHub Actions repository variable (`G-XXXXXXXXXX`) is set; local dev, preview, builds without it, and the embedded 3D hero iframe stay analytics-free.
- **Do not commit**: `local/`, local agent tooling (`.agents/`, `.claude/`, `.taste-skill/`), `target/`, `themes/.build/`, `apps/site/dist/`, `node_modules/`, keys/certificates, or logs/screenshots containing tokens, clipboard contents, or message text.
- **Behavior and security**: participation is subject to the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md); do not open public issues for them.

## Releasing

Maintainers: run `bun scripts/release.ts` (default patch; `--patch`/`--minor`/`--major`, `--dry-run`). It updates version-bound files, commits locally, and creates an annotated `vX.Y.Z` tag — it never pushes. Review and push the tag yourself (`git push origin HEAD --follow-tags`); this triggers the release workflow.

## License

Contributions are licensed under **MIT OR Apache-2.0** unless stated otherwise. Theme assets retain their own licenses and attribution; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
