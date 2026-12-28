# 落字 Cursor Drop — 手机耳语输入，文字直接落进电脑光标

> 落字 Cursor Drop 是本地优先的手机到电脑输入工具：用手机语音输入法耳语或打字，整理好的文字通过局域网直接落进 Mac 与 Windows 当前光标；同一 Wi-Fi 下还能把手机当随身触控板，移动指针、滚动、双指缩放、点击、拖选与复制粘贴。手机浏览器打开即用，无需安装 App、不用注册账号、不经过云端中继，也不录音。支持五套内置主题、消息历史、发送后缀与快捷条。

- 官网：https://yinheli.com/cursor-drop/
- 源码：https://github.com/yinheli/cursor-drop
- 下载：https://github.com/yinheli/cursor-drop/releases/latest
- 平台：macOS（Universal，Apple Silicon 与 Intel）与 Windows（x64）
- 许可：MIT OR Apache-2.0
- 语言：简体中文 / English（页眉与主题内均可切换）
- 相关文件：[llms.txt](https://yinheli.com/cursor-drop/llms.txt) · [llms-full.txt](https://yinheli.com/cursor-drop/llms-full.txt) · [主题制作提示词](https://yinheli.com/cursor-drop/prompt.md)

## 它是什么

落字 Cursor Drop 把手机浏览器变成电脑的随身输入设备。电脑端显示二维码，手机扫码后在同一 Wi-Fi 局域网内配对；在手机上用语音输入法听写或直接打字，点发送，文字就会直接粘贴到电脑当前聚焦应用的光标处。

不用开麦，也别吵醒谁。半夜写东西时，手机就在手边，而手机输入法已经擅长听写、加标点和整理口癖；落字只负责最后一小步：把整理好的文字通过局域网送进电脑当前光标，比如跑 Claude Code 这类终端 Agent 时，就是把下一段需求递进它的输入框。

它不是远程桌面，不投射屏幕、不切换窗口；但同一 Wi-Fi 下，手机也是电脑的随身触控板：从桌前站起来、单手拿着手机，就能移动指针、带惯性滚动、双指捏合缩放、左右点击、长按拖选以及复制/取消/粘贴，不用为了点一下又坐回键盘前。五套内置主题的「控制」页都提供这套能力，各自按主题配色与造型呈现；设置页可把滚轮切到左侧或右侧，默认在左，剪贴板内容始终留在电脑上。其余时候它只负责把内容送到当前光标。它也不是云端剪贴板，没有账号、无云端、无公网中继、无遥测。消息与历史只保存在这台电脑上。

## 核心能力

- **手机浏览器即用**：扫描电脑面板上的二维码即可打开输入页，不安装手机 App，不注册账号。
- **配合手机语音输入法**：豆包、微信等输入法负责听写、加标点、整理口癖；落字不抢麦克风，也不录音。
- **文字落进当前光标**：粘贴到 macOS 或 Windows 当前聚焦的输入框，支持终端 Agent、文档和聊天框。
- **随身触控板与鼠标**：五套内置主题都带控制页。站起身或站在大屏旁时，单手移动指针、带惯性滚动、双指捏合缩放、左右点击、长按拖选并复制/取消/粘贴；给 Claude Code 这类终端 Agent 发完需求后，也能顺手滚动输出、选中复制、点击确认；滚轮位置可在设置里切换，照顾左右手习惯。复制粘贴只在电脑上触发快捷键，不读取或传输剪贴板内容。
- **发送后缀与快捷条**：每次粘贴后可选择不附加、回车或 Option/Alt+回车，粘贴失败时不会误按附加键；输入框上方可一键发送组合键（回车、Option+回车、Esc、Tab、⌘N、F1–F12 等），也可把常用语句填入输入框（不会自动发送）；常用按钮可在手机上编辑、排序并分成多组，保存在电脑上，重新扫码或换浏览器也不会丢失，并可在快捷条编辑里切换。
- **如实回执**：粘贴失败会说明原因（例如缺少辅助功能权限或安全输入开启），消息保留在历史里，可立即重发，不会假装成功。
- **本地消息历史**：保存在电脑本地 SQLite 数据库；支持编辑、重发、重试、单条删除，以及按 6 个月或 1 年清理。
- **Agents 标签页**：适配 Herdr 等 Agent 工具后，五套内置主题会在「控制」右侧显示 Agents 标签；两列紧凑卡片（窄屏也保持两列，允许截断以保留空间利用率；不显示常驻手势提示）展示每个 Agent 的状态（等你处理、工作中、已完成、空闲），并用克制的 SSH 小标签标出远程运行的 Agent；只有需要你处理时标签上亮起小圆点；单击卡片即可让电脑端对焦到对应 Agent，双击同一张卡片（或键盘聚焦后按 Shift+Enter）可切换该 Pane 的最大化/还原，长按卡片（或按 Shift+C）可复制紧凑的单行协作信息（含 ID 与 hc 收发命令提示）到手机剪贴板，方便直接粘给另一个 Agent，手机留在输入页继续打字。没有安装任何 Agent 工具时整个标签隐藏。
- **窗口标签页**：五套内置主题始终在 Agents 左侧显示「窗口」标签，通过 `GET /api/windows/events` 的 `windows` 快照按显示屏与桌面分组、以两列卡片列出电脑上打开的窗口；单击切到前台，双击放大/还原，长按固定当前窗口（固定后该窗口移到顶部「已固定」区，不再在位置分组重复出现，同应用其他窗口不受影响），不显示应用图标、缩略图或搜索框。
- **五套内置主题，中英双语**：夜航（默认）、流线、笺、速递、落字台；支持自定义静态主题。
- **用户确认的更新**：默认开启后台检查 GitHub Release 新版本，只有用户确认后才下载并安装，并校验 SHA-256。

## 工作方式

1. 在电脑菜单栏/托盘打开落字，面板显示同一局域网内的二维码与访问地址。
2. 手机扫码，浏览器直接进入输入页，无需安装 App 或注册账号。
3. 新设备首次连接会发来请求：电脑通知并询问允许或拒绝；允许过的设备可以记住，也能随时移除。
4. 在手机语音输入法里听写或直接打字，修改后点发送；文字落进此刻焦点所在的光标。发送时可附加回车或 Option/Alt+回车，输入框上方的一行目标条会显示当前焦点会落到哪（含 Herdr 的 space/tab/agent 与 Chrome 标签页，点开可看详情），快捷条可一键发送组合键或填入常用语句；快捷条分组保存在电脑上并可在手机上随时切换。历史里保留每条消息，点一下就能重发。
5. 发送后如果切了窗口，文字会落在新的前台焦点，发送前请确认光标位置。粘贴完成后原剪贴板会恢复（仅在未被其他应用改动时）。

## 五套内置主题

- **夜航 Nightflight**（默认）：暗色链路台，状态沿着手机到电脑的链路一眼看清。
- **流线 Streamline**：海雾绿的气泡对话，轻轻滑到光标。
- **笺 Slip**：暖纸、墨黑与朱砂印，把一句话写成落到光标上的笺。
- **速递 Courier**：高饱和投递单，发出、盖章、退回都像一件正经小事。
- **落字台 Type Deck**：暖灰机身、深色读数窗、信号橙落字键与走纸回执。

内置主题共享配对、API、历史、发送、声音、主题切换、发送后缀、快捷条、目标条、远程控制页、Agents 标签页与虚拟滚动历史；每套主题保留自己的布局、文案、配色与字体，并为控制页设计各自的滚轮、触控板和 Tab 样式。五套主题都支持简体中文与英文。

## 隐私与安全

- 纯局域网：手机与电脑在同一 Wi-Fi 下扫码配对后直连，不经过第三方服务器、账号或公网中继。
- 无遥测：不收集使用统计；默认除 GitHub Release 更新检查外不发起外部请求。
- 不碰声音：听写与整理发生在手机语音输入法内，落字不抢麦克风，也不录音。
- 凭据保护：配对令牌只存在于 URL fragment，不写入日志；日志不记录 `pairToken`、`deviceToken`、剪贴板内容或完整消息文本。
- 本地存储：配置以原子方式写入，Unix 权限 0600；历史保存在本地 SQLite `history.db`（WAL，Unix 权限 0600）。
- 剪贴板保护：粘贴前保存原剪贴板，仅在未被其他应用改动时恢复；Windows 下排除剪贴板历史、云同步与监控格式。

## 常见问题

### 落字 Cursor Drop 是什么？

一款本地优先的手机到电脑输入工具：用手机语音输入法耳语或打字，点一下发送，整理好的文字就会落进电脑当前光标。

### 需要安装手机 App 或注册账号吗？

不需要。手机浏览器扫描电脑面板上的二维码就能打开输入页，不用安装 App，也不用注册或登录账号。

### 支持哪些系统？是免费开源的吗？

支持 macOS（Universal，Apple Silicon 与 Intel）和 Windows（x64）。应用免费下载，源码以 MIT OR Apache-2.0 开源。

### 文字会经过云端吗？会录音吗？

不会。手机和电脑在同一 Wi-Fi 下局域网直连，无账号、无云端、无公网中继；落字不录音，听写由手机语音输入法完成，消息历史只保存在本机。

### 手机语音输入法怎么配合？

在手机语音输入法里完成听写和整理，再点发送；落字只负责把文字通过局域网送到电脑光标。像在 Claude Code 或聊天框里，就是把下一句直接递进输入框。

### 可以换成自己的手机界面吗？

可以。内置五套中英双语主题；也可以在数据目录放入静态自定义主题，或按主题制作提示词让 AI 帮你生成一套。

### 手机可以当触控板和鼠标用吗？

可以。五套内置主题都有「控制」页：同一 Wi-Fi 下可移动指针、带惯性滚动、双指捏合缩放、左右点击、长按拖选，以及复制/取消/粘贴；设置里可把滚轮放左侧或右侧。它不投屏，复制粘贴只在电脑上模拟快捷键，剪贴板内容不会传到手机。

### 手机可以查看并切换电脑上的 Agent 吗？

可以。电脑端适配了 Agent 工具（首批为 Herdr）后，主题会显示 Agents 标签页：列出每个 Agent 的状态（等你处理、工作中、已完成、空闲）与 SSH 远程标记，单击卡片把电脑端焦点切过去，双击同一张卡片（或键盘聚焦后按 Shift+Enter）切换 Pane 最大化/还原，长按卡片（或按 Shift+C）可复制紧凑的单行协作信息（含 ID 与 hc 收发命令提示）到手机剪贴板，方便直接粘给另一个 Agent；只有「等你处理」时标签上会有一个小圆点提醒。没装这类工具时整个标签隐藏，对普通用户没有影响。

### 可以在手机上按回车或组合键吗？

可以。每次发送都可选择附加回车或 Option/Alt+回车；输入框上方的快捷条点一下就会向电脑发送组合键（如回车、Esc、Tab、⌘N，还可添加 F1–F12 与字母组合），或者把常用语句填入输入框而不自动发送。快捷条可在手机上编辑、排序并分成多组，保存在电脑上，重新扫码或换浏览器也不会丢失，可在快捷条编辑里切换。

## Custom themes

自定义主题是数据目录 `<data_dir>/themes/<id>/` 下的静态文件夹，包含 `manifest.json`、`index.html`、`preview.png`，可选 `style.css`、`app.js` 与 `assets/`；目录名必须等于 manifest 的 `id`，运行时零外部请求。`manifest.json` 严格遵循 `schemas/theme.schema.json`（schemaVersion 1，不允许未知字段）。

- 主题制作提示词页：https://yinheli.com/cursor-drop/prompt.html
- 完整英文规范：https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md

---

# Cursor Drop — Whisper on your phone, land at the cursor

> Cursor Drop is a local-first phone-to-computer input tool: whisper or type with your phone's voice input, and send tidied text straight to the focused cursor on macOS or Windows over your local network — or use the phone as a pocket trackpad for pointer, scroll, pinch-zoom, clicks, drag-select, and copy/paste. No app, no account, no cloud, no recording. Five built-in themes, local message history, send suffix, and a quick bar for key combos and snippets.

- Website: https://yinheli.com/cursor-drop/
- Source: https://github.com/yinheli/cursor-drop
- Downloads: https://github.com/yinheli/cursor-drop/releases/latest
- Platforms: macOS (Universal: Apple Silicon + Intel) and Windows (x64)
- License: MIT OR Apache-2.0
- Languages: English and Simplified Chinese

## What it is

Cursor Drop turns a phone browser into a pocket input device for a computer. The desktop app shows a QR code; after pairing on the same Wi-Fi network, dictate with the phone's voice input or type in the browser, tap send, and the text is pasted at the focused cursor on the computer.

It is built for late-night writing where speaking aloud would wake someone, typing in the dark is slow, and a desk Mac mini has no microphone. Your phone is already within reach, and its input method already handles dictation and tidying; Cursor Drop only handles the last small step — delivering the tidied text to your computer's focused cursor over the local network.

It is not a remote desktop: it does not mirror the screen or switch windows. On the same Wi-Fi, though, your phone is also a pocket trackpad: stand up, step away from the desk, hold the phone in one hand, and move the pointer, scroll with momentum, pinch-zoom, left/right click, long-press to drag-select, and copy/cancel/paste without sitting back down at the keyboard. All five built-in themes include this Control tab in their own style; Settings can put the wheel on the left or right, and clipboard contents stay on the computer. Otherwise Cursor Drop only delivers text to the focused cursor. It is not a cloud clipboard: there is no account, cloud dependency, public relay, or telemetry. Messages and history stay on this computer.

## Core capabilities

- **Phone in, text at your cursor**: use the phone keyboard or voice dictation; send and it pastes into the app you are using on your computer.
- **Works with phone voice input**: voice input such as Doubao or WeChat handles dictation, punctuation, and tidying; Cursor Drop never grabs the mic or records audio.
- **Agents tab**: when an agent provider such as Herdr is available, every built-in theme adds an Agents tab with two-column compact status cards at every mobile width (intentional truncation preserves density, no persistent gesture-hint line; needs you, working, done, idle) and a restrained SSH badge marking agents running remotely; a single small dot appears on the tab only when an agent needs you. Tap a card to focus that agent on the computer; double-tap the same card (or focus it and press Shift+Enter) to maximize/restore its pane; long-press a card (or press Shift+C) to copy a compact one-line collaborator reference with its ID and hc send/read hints to the phone clipboard, ready to paste into another agent, while the phone stays on the input page. The tab is hidden entirely when no agent provider is installed.
- **Windows tab**: every built-in theme always shows a Windows tab left of Agents, fed by the `windows` snapshot from `GET /api/windows/events`: two-column cards grouped by display and desktop list open windows; tap to focus, double-tap to maximize/restore, hold to pin that window (the pinned window moves to the top Pinned group and leaves its display/desktop group while other windows of the same app stay put), with no app icons, thumbnails, or search box.
- **Send suffix & quick bar**: follow each paste with nothing, Enter, or Option/Alt+Enter (never after a failed paste); above the input, one-tap key combos (Enter, Option+Enter, Esc, Tab, ⌘N, F1–F12, …) send keys directly and editable text snippets fill the input without sending; actions can be reordered and split into multiple groups stored on the computer, surviving re-scanning or switching browsers, and switched in the quick bar editor.
- **Honest receipts**: if a paste fails, the phone says why (for example, missing Accessibility permission or Secure Input enabled), keeps the message in history, and lets you resend — it never pretends a paste succeeded.
- **Local message history**: stored in a local SQLite database on the computer; edit, resend, retry, delete a single entry, or clear by 6 months or 1 year.
- **Five built-in bilingual themes**: Nightflight (default), Streamline, Slip, Courier, and Type Deck; switch themes or interface language while keeping drafts.
- **Custom static themes**: one self-contained static folder per theme, zero external requests; build one by hand or with the AI theme authoring prompt.
- **User-confirmed updates**: background checking of GitHub Releases is on by default, but nothing is downloaded or installed until the user confirms; SHA-256 is verified.

## How it works

1. Open Cursor Drop from the menu bar/tray. The panel shows a QR code and local-network address.
2. Scan the QR code with your phone browser. The input page opens directly — no app install and no account.
3. A new phone's first connection sends a request: the computer notifies you and the panel asks Allow or Deny. Allowed devices can be remembered and removed at any time.
4. Dictate with phone voice input or type, edit if needed, then tap send. Text lands at whichever cursor is focused; optionally append Enter or Option/Alt+Enter, or use the quick bar above the input to send key combos or fill a saved snippet; quick-bar groups are saved on the computer and can be switched in the quick bar editor. Every message stays in history for one-tap resending.
5. If you switch windows after sending, text lands at the new foreground focus — check the cursor before sending. After pasting, the previous clipboard is restored (only if another app has not changed it).

## Built-in themes

- **Nightflight** (default): A dark link console where every delivery and failure reads along one phone-to-computer rail.
- **Streamline**: Mist-green chat bubbles that glide to the cursor.
- **Slip**: Warm paper, ink black, and a cinnabar seal: write a line and drop it at the cursor.
- **Courier**: A saturated dispatch ticket: every send, stamp, and return feels like a proper errand.
- **Type Deck**: Warm gray deck, dark readout, signal-orange send key, and paper-strip receipts.

## Privacy and security

- LAN only: phone and computer connect directly over the same Wi-Fi after QR pairing — no third-party server, account, or public relay.
- No telemetry: no usage analytics; the only default outbound request is the GitHub Release update check.
- Never touches audio: dictation and tidying happen in phone voice input; Cursor Drop never grabs the microphone or records audio.
- Credential care: pairing tokens live only in the URL fragment and are never logged; logs never include `pairToken`, `deviceToken`, clipboard contents, or full message text.
- Local storage: config is written atomically with Unix mode 0600; history lives in a local SQLite `history.db` (WAL, Unix mode 0600).
- Clipboard care: the previous clipboard is saved before pasting and restored only when another app has not changed it; on Windows, clipboard history, cloud sync, and monitor formats are excluded.

## Theme authoring prompt

- Theme prompt page: https://yinheli.com/cursor-drop/prompt.html
- Markdown prompt mirror: https://yinheli.com/cursor-drop/prompt.md
- Full specification (GitHub raw): https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md

Short prompt:

> Open and read this raw file on GitHub in full first:
> https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md
>
> Then follow its instructions exactly to build a Cursor Drop phone theme for me.

## FAQ

**What is Cursor Drop?**
A local-first phone-to-computer input tool: whisper or type with your phone voice input, tap send, and the tidied text lands at your computer's focused cursor.

**Do I need a phone app or an account?**
No. Scan the QR code on your computer panel with your phone browser to open the input page — no app to install, no account to register or sign in to.

**Which platforms are supported? Is it free and open source?**
macOS (Universal: Apple Silicon and Intel) and Windows (x64). The app is free to download, and the source is open under MIT OR Apache-2.0.

**Does text go through the cloud? Does it record audio?**
No. Phone and computer connect directly over the same Wi-Fi LAN — no account, cloud, or public relay. Cursor Drop never records audio; dictation happens in phone voice input, and message history stays on this computer.

**How does it work with phone voice input?**
Dictate and tidy inside your phone voice input, then tap send. Cursor Drop only delivers the text to your computer's cursor over the LAN — for example, straight into Claude Code or any focused chat box.

**Can I replace the phone interface?**
Yes. Five built-in bilingual themes are included; you can drop a static custom theme into the data folder or use the theme authoring prompt to have AI build one.

**Can my phone also act as a trackpad and mouse?**
Yes. Every built-in theme includes a Control tab for pointer movement, momentum scrolling, pinch-zoom, left/right clicks, long-press drag-selection, and copy/cancel/paste over the same Wi-Fi; Settings can put the wheel on the left or right. It does not mirror the screen, and copy/paste only synthesize desktop shortcuts — clipboard contents never go to the phone.

**Can my phone view and switch agents on my computer?**
Yes. When an agent provider is supported on the computer (Herdr first), the theme adds an Agents tab listing each agent’s status (needs you, working, done, idle) with an SSH marker for remote agents. Tap a card to focus that agent on the computer; double-tap the same card (or focus it and press Shift+Enter) to maximize/restore its pane; long-press a card (or press Shift+C) to copy a compact one-line collaborator reference with its ID and hc send/read hints to the phone clipboard, ready to paste into another agent. A single small dot appears on the tab only when an agent needs you. With no provider installed the tab stays hidden, so ordinary users see no change.

**Can I press Enter or shortcuts from the phone?**
Yes. Each send can optionally follow with Enter or Option/Alt+Enter; the quick bar above the input sends key combos (Enter, Esc, Tab, ⌘N, plus F1–F12 and letter combos you add) or fills the input with a saved snippet without sending. The quick bar can be edited, reordered, and split into multiple groups in the phone; the groups are stored on the computer, survive re-scanning or switching browsers, and can be switched in the quick bar editor.
