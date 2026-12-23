// Single place for outbound links and inferred GitHub Release downloads.

export const SITE = {
  url: 'https://yinheli.com/cursor-drop/',
  repo: 'https://github.com/yinheli/cursor-drop',
  // Assumes the repository is pushed to GitHub on `main` with this layout.
  rawBase: 'https://raw.githubusercontent.com/yinheli/cursor-drop/main',
  downloads: {
    // Release assets produced by .github/workflows/release-desktop.yml for tag
    // v<Cargo.toml workspace version>:
    //   cargo-packager (macOS universal: arm64 + x86_64): CursorDrop_<version>_universal.dmg
    //   cargo-packager (Windows x64, default en-US): cursordrop_<version>_x64_en-US.msi
    // Keep version / asset names in sync when the next v* tag ships.
    macos:
      'https://github.com/yinheli/cursor-drop/releases/download/v0.1.1/CursorDrop_0.1.1_universal.dmg',
    windows:
      'https://github.com/yinheli/cursor-drop/releases/download/v0.1.1/cursordrop_0.1.1_x64_en-US.msi',
    // Kept for when the tap is ready; hidden in the UI while features.homebrew is false.
    brew: 'brew tap yinheli/cursor-drop && brew install --cask cursordrop',
  },
  features: {
    // Not in homebrew-cask yet and our own tap is not ready: hide the Homebrew block.
    homebrew: false,
  },
} as const;

/** Raw GitHub file the short prompt tells an AI agent to read. */
export const PROMPT_RAW_URL = `${SITE.rawBase}/apps/site/src/content/theme-prompt.md`;
