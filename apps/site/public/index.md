# 落字 Cursor Drop — 手机就是电脑遥控器

> 本地优先的手机到电脑输入与遥控工具：手机浏览器扫码连上同一 Wi-Fi 下的电脑，用语音输入法或键盘把文字落进当前光标，还能当触控板、发快捷键、切换 Agent 与窗口。不装 App、不注册账号、无云端、无遥测、不录音。免费开源，支持 macOS 与 Windows。

- 官网: https://yinheli.com/cursor-drop/
- 源码: https://github.com/yinheli/cursor-drop
- 下载: https://github.com/yinheli/cursor-drop/releases/download/v0.3.0/CursorDrop_0.3.0_universal.dmg / https://github.com/yinheli/cursor-drop/releases/download/v0.3.0/cursordrop_0.3.0_x64_en-US.msi
- 平台: macOS (Universal, Apple Silicon + Intel), Windows (x64)
- 许可: MIT OR Apache-2.0
- 语言: 简体中文 / English
- 相关文件: [llms.txt](https://yinheli.com/cursor-drop/llms.txt) · [llms-full.txt](https://yinheli.com/cursor-drop/llms-full.txt) · [主题制作提示词](https://yinheli.com/cursor-drop/prompt.html)

## 它是什么

扫码连上电脑，往人体工学椅上一躺，手机就能往光标里打字、轻声说话，也能当触控板和鼠标。Agent 在电脑上干活，你刷着手机、看着短剧，偶尔瞟一眼进度，顺手把下一句递到光标里。不用装 App，也不用注册，同一个 Wi-Fi 就行。

## 价格对照

给 AI 编程做的语音键盘、按键小键盘，这两年出了不少。拆开看就是几颗键、一个麦克风、一圈状态灯，加一个按住说话的动作。 这些你手机上都有。手机还多一块能看能点的屏：能看见哪个 Agent 在等你，也能看见这句话会落在哪个窗口。 先别急着下单，手机就在你手里。

## 打字与语音输入

用手机里顺手的语音输入法就行。把手机贴近嘴边，小声说，它反而认得准，因为手机离嘴最近。点发送，字就落进电脑当前的光标。 在工位上，看起来只是在回消息。下一句，已经落到电脑光标。

## 触控板

人不用起身。光标、滚动、缩放、点击、拖选，拇指在手机上都能做。 滚动跟手，带惯性。 长文档、长网页能一路滑下去。 两指捏合缩放，长按拖选。 选中后可以直接复制、取消或粘贴，不用回电脑按快捷键。 三指一划。 Mac 上切桌面、打开调度中心；Windows 上切任务视图、显示桌面、换窗口。 它不投屏。 就是一个遥控器。滚轮放左边还是右边，随你。

## 快捷键与快捷条

常用的按键做成按钮，常用的话存成快捷短语。不用背快捷键，也不用切回键盘。 按键直接发到电脑。 回车、Esc、Tab、空格、退格、方向键、F1–F12、字母、数字和常用标点，都能加 ⌘ / Ctrl / Option / Shift（Windows 还可加 Win）。 短语只填，不替你发。 点一下先放进输入框。发不发、什么时候发，你决定。 可以分组，也能随手改。 快捷栏存在电脑上，换手机或重新扫码都还在。示例沿用作者本地「默认」分组的顺序。

## Agents

电脑上装了 Herdr，每个 Agent 的状态都会出现在手机上：等你处理、工作中、已完成、空闲。 点一下，直接切过去。 对应的窗口和面板会来到最前面。再点一下，放大或还原。 真的等你时才提醒。 只有「等你处理」的时候，标签上才亮一个小圆点。不用一直盯着屏幕。 SSH 上的也看得到。 跑在另一台机器上的 Agent 会标出来。跑完了，在手机上就能跳过去看结果。 没装 Herdr 的话，这个标签不会出现，不打扰。

## 窗口

所有显示器、所有桌面上的窗口都在一张清单里，点一下就能切过去。 在哪个屏、哪个桌面，都写着。 现在最前面的那个会单独标出来。 常用的可以置顶。 钉在最上面，不用每次翻。 点一下置前，再点一下最大化。 不用记快捷键。 只读取窗口信息，不截屏，也不记录窗口标题。

## 历史与主题

每一条落字都会记在电脑的历史里。想再发一次、看一眼或者删掉，都随你。 五套主题：笺、夜航、速递、流线、落字台。中文和英文界面都有，换主题不会丢草稿。 也可以自己写。在数据目录里放一个静态文件夹，就是一套主题；或者把主题制作提示词交给 AI，让它帮你做一套。

## 统计

它只算条数、字数、写字的时段和连续天数。这些数字都在你电脑上，不包含消息内容。 落字节奏。 过去 3 个月、半年或一年的热力图，还有最长连续天数。 你常在几点找它。 一天 24 小时的落字分布，顺带认领一个身份：夜猫子、早起鸟、上午派、顺手就落。 一些小习惯。 最忙的一天、最长的一条、平均每条多少字、深夜落字占多少、最常用哪台设备。 分享长图。 把这段时间的落字做成一张长图。只有汇总数字和常用设备名，没有你写的内容。

## 隐私

没有账号，没有云端，也没有遥测。手机和电脑只在你家的局域网里说话。 手机不用装 App。 浏览器打开就能用。 没有账号，没有云端，没有中转。 不做遥测。 历史留在电脑本地。 剪贴板不会传到手机。 复制粘贴只是在电脑上模拟快捷键。 开源。 MIT OR Apache-2.0，代码都在 GitHub 上。

## 下载

免费，开源。装在你的 Mac 或 Windows 电脑上，装好以后用手机扫一下码。 第一次启动会请求辅助功能权限；Windows 还会询问防火墙权限。装好以后打开面板，用手机扫上面的二维码。

## 常见问题

### 落字 Cursor Drop 是什么？

一个装在电脑上的本地遥控器。手机浏览器扫码连上电脑，用语音输入法或打字把话落进电脑光标，也能当触控板、发快捷键、切换 Agent 和窗口。

### 手机要装 App 或注册账号吗？

不用。用手机浏览器扫电脑面板上的二维码就能打开；没有账号，也不用登录。

### 支持哪些系统？免费吗？

支持 macOS（Universal，Apple Silicon 与 Intel）和 Windows（x64）。免费下载，源码以 MIT OR Apache-2.0 开源。

### 需要联网吗？

不需要互联网，但手机和电脑要在同一个 Wi-Fi / 局域网里，电脑要开着且不能睡眠。出门在外用不了。

### 第一次打开为什么会有证书提示？

电脑在局域网里用的是一张本地自签证书，浏览器会提示不受信任，信任一次就好。

### 文字会经过云端吗？会录音吗？

不会。语音听写由你手机里的语音输入法完成，落字不录音；文字只在局域网里从手机传到电脑；历史保存在电脑本地。

### 手机语音输入法怎么配合？

在手机的语音输入法里把话听写、整理好，点发送；落字只负责把它送到电脑当前光标。像 Claude Code、聊天框这一类，就是把下一句直接递进输入框。

### 能当触控板和鼠标用吗？

能。同一 Wi-Fi 下，移动指针、带惯性的滚动、双指捏合缩放、左右键、长按拖选，以及复制 / 取消 / 粘贴；三指手势可以切桌面、任务视图、切窗口。它不投屏，滚轮可以放左侧或右侧。复制粘贴只在电脑上模拟快捷键，剪贴板内容不会传到手机。

### 能看和切换 Agent 吗？

能。电脑端接入 Herdr 后，Agents 标签会列出每个 Agent 的状态（等你处理、工作中、已完成、空闲）和 SSH 远程标记；点卡片切过去，再点一下放大或还原面板；只有在「等你处理」时标签上才有小圆点。没装时整个标签隐藏。

### 能切换窗口吗？

能。所有显示器、所有桌面上的窗口列成清单，点一下置前，再点一下最大化或还原；常用窗口可以置顶。只读取窗口信息，不截屏，也不记录标题。

### 能发快捷键和常用短语吗？

能。发送时可以附带回车或 Option / Alt + 回车；输入框上方的快捷条可以点按发组合键（回车、Esc、Tab、方向键、标点、F1–F12、字母和数字加修饰键，Windows 还可加 Win），也可以把常用语句填进输入框。快捷条可以分组、编辑、排序，保存在电脑上。

### 能换成自己的主题吗？

内置五套中英双语主题：笺、夜航、速递、流线、落字台。也可以在数据目录里放一个静态文件夹做自定义主题，或者按主题制作提示词让 AI 生成一套。

### 历史和统计会上传吗？

不会。历史存在电脑本地的 SQLite 里；统计是在本机汇总的条数、字数、时段和连续天数，不含消息内容，分享长图也只包含汇总数字和常用设备名。

### 手机上能用吗？

手机上不用装任何东西。用手机浏览器扫电脑面板上的二维码就能用；安装包是给电脑的。

---

# Cursor Drop — your phone is your computer's remote

> A local-first phone-to-computer input and remote tool: pair your phone browser over the same Wi-Fi, type or dictate into the focused cursor, use the phone as a trackpad, send key combos, and switch agents and windows. No app, no account, no cloud, no telemetry, no audio recording. Free and open source for macOS and Windows.

- Website: https://yinheli.com/cursor-drop/en/
- Source: https://github.com/yinheli/cursor-drop
- Downloads: https://github.com/yinheli/cursor-drop/releases/download/v0.3.0/CursorDrop_0.3.0_universal.dmg / https://github.com/yinheli/cursor-drop/releases/download/v0.3.0/cursordrop_0.3.0_x64_en-US.msi
- Platforms: macOS (Universal, Apple Silicon + Intel), Windows (x64)
- License: MIT OR Apache-2.0
- Languages: 简体中文 / English
- Related files: [llms.txt](https://yinheli.com/cursor-drop/en/llms.txt) · [llms-full.txt](https://yinheli.com/cursor-drop/en/llms-full.txt) · [Theme prompt](https://yinheli.com/cursor-drop/en/prompt.html)

## What it is

Scan the code, lean back in your ergonomic chair, and your phone can type or whisper into your computer's cursor — or act as a trackpad and mouse. An agent works away on the computer while you scroll your phone, watch a show, glance at the progress, and hand over the next line. No app, no account: same Wi-Fi is all it takes.

## Hardware comparison

Plenty of new voice keyboards and keypads are being made for AI coding. Take one apart and it's a few keys, a microphone, a ring of status lights, and a push-to-talk button. Your phone has all of that. It also has a screen: it shows you which agent is waiting, and which window your sentence will land in. Before you order one: the phone is already in your hand.

## Typing and voice input

Use the voice keyboard already on your phone. Hold the phone near your mouth and speak quietly; it gets the words right, because your phone is the closest thing to your mouth. Tap send and the text lands in the app that's focused on your computer. At your desk, it looks like a quick reply. The next line is already at the cursor.

## Trackpad

You don't have to get up. Pointer, scroll, zoom, click, drag-select: your thumb can do all of it. Scrolling keeps up. It carries momentum, so long documents and pages don't stop halfway. Pinch to zoom, press and drag to select. Then copy, cancel or paste without reaching for the keyboard. Three-finger swipe. Spaces and Mission Control on macOS; Task View, Show Desktop and window switching on Windows. No screen mirroring. It's a remote, not a mirror. Put the scroll wheel on the left or right, whichever you like.

## Keys and quick bar

Turn the keys you use into buttons, and save phrases you type all the time. No shortcuts to memorize, no reaching for the keyboard. A key press goes straight to the computer. Enter, Esc, Tab, space, backspace, arrows, F1–F12, letters, digits and punctuation, with ⌘ / Ctrl / Option / Shift (plus Win on Windows). A phrase fills the box. It won't send. Tap it and the text goes into the composer. Whether and when to send is up to you. Group them, reorder them, edit them. They live on the computer, so a new phone or a fresh scan keeps them. The mock uses the author's own "Default" group order.

## Agents

With Herdr on your computer, each agent's state shows up on the phone: needs you, working, done, idle. Tap once to go there. The window and pane come to the front. Tap again to maximize or restore. It only lights up when it needs you. A small dot appears on the tab only when an agent is waiting. Nothing to watch. SSH agents are marked too. If it's running on another machine, you'll see it. When it's done, open the result from your phone. No Herdr installed? The tab doesn't show up at all.

## Windows

Every window on every display and desktop is in one list. Tap one and you're there. You can see where it is. Which display and desktop it's on, and which one is in front right now. Pin the ones you use. They stay at the top; no scrolling around. Tap to bring it forward. Tap again to maximize. No shortcut to remember. It reads window information only. No screenshots, no saved titles.

## History and themes

Every drop is saved in a local history on the computer. Send it again, read it, delete it: your call. Five themes: Slip, Nightflight, Courier, Streamline, Type Deck. Each comes in Chinese and English, and switching doesn't clear your draft. You can also make your own. Put a static folder in the data directory and it's a theme; or give the theme prompt to an AI and let it build one.

## Stats

It only counts drops, characters, the hours you write and your streaks. All of it stays on your computer, and none of it includes message text. Drop rhythm. A heatmap for the last 3, 6 or 12 months, plus your longest streak. When you usually find it. A 24-hour chart, with a label you can claim: night owl, early bird, morning type, spontaneous. Small habits. Busiest day, longest drop, average length, share of late-night drops, top device. Share image. Turn a stretch of drops into one long image. Totals and the top device name only: no message text.

## Privacy

No account, no cloud, no telemetry. Your phone and computer talk to each other on your own network. No phone app. Open it in the browser. No account, no cloud, no relay. No telemetry. History lives on your computer. Clipboard never leaves the computer. Copy and paste only simulate shortcuts on the desktop. Open source. MIT OR Apache-2.0, all on GitHub.

## Download

Free and open source. Install it on your Mac or Windows PC, then scan from your phone. On first launch it asks for Accessibility access; Windows will also ask about firewall access. Once it's open, scan the code on the panel with your phone.

## FAQ

### What is Cursor Drop?

A local remote that lives on your computer. Scan a code with your phone browser to connect, then talk or type into your computer's cursor — and use the phone as a trackpad, a shortcut pad, and a way to switch agents and windows.

### Do I need a phone app or an account?

No. Scan the QR code on the computer panel with your phone browser. No app to install, no account, no login.

### Which systems does it support? Is it free?

macOS (Universal — Apple Silicon and Intel) and Windows (x64). Free to download, open source under MIT OR Apache-2.0.

### Do I need an internet connection?

No internet, but the phone and computer must be on the same Wi-Fi / local network, and the computer must be awake. It won't work when you're away from that network.

### Why is there a certificate warning the first time?

The computer serves the phone page over the local network with a self-signed certificate. The browser warns you once; accept it and you're set.

### Does my text go through the cloud? Does it record audio?

No. Dictation is handled by your phone's own voice keyboard — Cursor Drop doesn't record audio. Text travels from phone to computer over your local network only, and history stays on the computer.

### How do I use it with my phone's voice keyboard?

Dictate and clean up the text in your phone's voice keyboard, then tap send. Cursor Drop only delivers it to the active cursor on your computer — the next line into Claude Code, a chat box, wherever you're writing.

### Can it work as a trackpad and mouse?

Yes. On the same Wi-Fi: move the pointer, scroll with momentum, pinch to zoom, left and right click, press and drag to select, and copy / cancel / paste. Three-finger swipes switch Spaces, open Task View, or switch windows. It doesn't mirror your screen, and the scroll wheel can sit on the left or right. Copy and paste only simulate shortcuts on the computer; clipboard contents never reach the phone.

### Can I see and switch agents?

Yes. With Herdr connected on the computer, the Agents tab lists each agent's status (needs you, working, done, idle) and an SSH badge where relevant. Tap a card to jump there, tap again to maximize or restore its pane. A small dot appears on the tab only when an agent needs you. With no agent tool installed, the tab hides itself.

### Can I switch windows?

Yes. Every window across all displays and desktops is listed. Tap to bring it forward, tap again to maximize or restore; pin the ones you use most. It reads window information only — no screenshots, no saved titles.

### Can I send shortcuts and quick phrases?

Yes. A send can optionally end with Enter or Option / Alt + Enter. The quick bar above the composer sends key chords (Enter, Esc, Tab, arrows, punctuation, F1–F12, letters and digits with modifiers, plus Win on Windows) or fills the composer with a saved phrase. Quick actions can be grouped, edited, and reordered, and they live on the computer.

### Can I use my own theme?

Five built-in themes ship in Chinese and English: Slip, Nightflight, Courier, Streamline, Type Deck. You can also drop a static folder into the data directory as a custom theme, or have an AI generate one from the theme prompt.

### Are history and stats uploaded anywhere?

No. History is stored in a local SQLite database on the computer. Stats are aggregated locally — counts, characters, hours, streaks — and never include message text. The share image contains aggregate numbers and the top device name only.

### Can I use it on my phone?

Nothing to install on the phone. Scan the code on the computer panel with your phone browser; the installer is for the computer.
