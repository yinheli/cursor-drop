export const SITE = {
  url: 'https://yinheli.com/cursor-drop/',
  author: 'https://github.com/yinheli',
  repo: 'https://github.com/yinheli/cursor-drop',
  rawBase: 'https://raw.githubusercontent.com/yinheli/cursor-drop/main',
  downloads: {
    // Release assets produced by .github/workflows/release-desktop.yml for tag
    // v<Cargo.toml workspace version>:
    //   cargo-packager (macOS universal: arm64 + x86_64): CursorDrop_<version>_universal.dmg
    //   cargo-packager (Windows x64, default en-US): cursordrop_<version>_x64_en-US.msi
    // Keep version / asset names in sync when the next v* tag ships.
    macos:
      'https://github.com/yinheli/cursor-drop/releases/download/v0.3.0/CursorDrop_0.3.0_universal.dmg',
    windows:
      'https://github.com/yinheli/cursor-drop/releases/download/v0.3.0/cursordrop_0.3.0_x64_en-US.msi',
    brew: 'brew tap yinheli/cursor-drop && brew install --cask cursordrop',
  },
  features: {
    // Not in homebrew-cask yet and our own tap is not ready: hide the Homebrew block.
    homebrew: false,
  },
} as const;

export const PROMPT_RAW_URL = `${SITE.rawBase}/apps/site/src/content/theme-prompt.md`;
