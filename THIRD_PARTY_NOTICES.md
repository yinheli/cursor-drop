# Third-party notices / 第三方声明

「落字 / Cursor Drop」自身代码以 **MIT OR Apache-2.0** 双许可发布（见 `LICENSE-MIT`、`LICENSE-APACHE`）。本文件汇总随应用分发的第三方组件与素材的归属声明；完整依赖树与许可证文本可通过 `cargo metadata` / crates.io 获取。

## CPUI

桌面界面使用 [CPUI](https://github.com/DEEIX-AI/cpui)（crates：`cpui`、`cpui-desktop`、`cpui-notify`、`cpui-icons`、`cpui-render`，版本 `0.4.3`），以 Apache License 2.0 授权：

```text
CPUI
Copyright 2026 Chenyme (https://github.com/chenyme) and DEEIX AI (https://deeix.com)

This product is licensed under the Apache License, Version 2.0.
See the LICENSE file for the full license text.

The rendering layer (crates/cpui-render) is derived from
Winc (https://github.com/DEEIX-AI/Winc), Copyright 2026 Chenyme and DEEIX AI,
licensed under the Apache License, Version 2.0.

The license does not grant permission to use the CPUI name or logo; see
https://github.com/DEEIX-AI/cpui/blob/main/TRADEMARKS.md.
```

本项目使用 CPUI 仅作为界面与桌面集成框架，不把 CPUI 的名称或 Logo 用作产品标识。

## 字体（SIL Open Font License 1.1）

内置手机主题各自打包了以下拉丁字体子集及对应 OFL 许可文件（位于 `themes/<id>/assets/fonts/`）：

| 主题 | 字体 | 许可 |
|---|---|---|
| `jian` 笺 | Newsreader | SIL OFL 1.1 |
| `yehang` 夜航 | Instrument Sans | SIL OFL 1.1 |
| `sudi` 速递 | Bricolage Grotesque | SIL OFL 1.1 |
| `liuxian` 流线 | Figtree | SIL OFL 1.1 |
| `luozitai` 落字台 | Familjen Grotesk | SIL OFL 1.1 |

中文文字使用设备系统字体（macOS / Windows / 手机系统自带字体），不随主题分发。

## 内置主题前端运行时

内置手机主题（`themes/`）由 Vite 构建并随二进制嵌入：

- **React / React DOM**（`19.3.1`，MIT License，Copyright (c) Meta Platforms, Inc. and affiliates）
- **Tailwind CSS**（`4.3.5`，MIT License，Copyright (c) Tailwind Labs, Inc.）

构建期依赖 Vite、TypeScript、@vitejs/plugin-react、@tailwindcss/vite 与 Bun，不随运行时单独分发；完整依赖树见 `themes/package.json` 与 `themes/bun.lock`。

## SQLite / rusqlite

消息历史使用 [rusqlite](https://github.com/rusqlite/rusqlite)（MIT，版本 `0.44.0`，crate `libsqlite3-sys` 0.41.0 同样为 MIT）及随其打包的 SQLite（SQLite 3.55.0，Public Domain）。

## Rust 依赖

其余 Rust crate（例如 `axum`、`tokio`、`tokio-tungstenite` / `tungstenite`、`arboard`、`enigo`、`rust-embed`、`fast_qr`、`directories`、`auto-launch`、`image` 等）分别遵循各自的 MIT / Apache-2.0 / 其他宽松许可证；其中本地控制通道的 WebSocket 栈（`tokio-tungstenite`、`tungstenite`）为 MIT 许可；本地 HTTPS 使用 [`rcgen`](https://github.com/rustls/rcgen)（`0.14.12`，MIT OR Apache-2.0）、[`rustls`](https://github.com/rustls/rustls)（`0.23.46`，Apache-2.0 OR ISC OR MIT）、`tokio-rustls`（`0.26.6`，MIT OR Apache-2.0）、`ring`（`0.17.14`，Apache-2.0 AND ISC）与 `time`（`0.3.55`，MIT OR Apache-2.0），不依赖 OpenSSL 或其他系统 TLS 工具；Windows 构建期依赖 [`winresource`](https://github.com/BenjaminRi/winresource)（MIT，版本 `0.1.34`）用于把 `assets/icon.ico` 与版本信息嵌入可执行文件，不随运行时发行。Rust 依赖的许可证白名单由根目录 `deny.toml` 约束，CI 通过 `cargo deny check licenses` 强制校验；发行构建时仍请以 `cargo metadata` 导出的许可证清单为准，并保留本文件与项目根目录的许可证文本。
