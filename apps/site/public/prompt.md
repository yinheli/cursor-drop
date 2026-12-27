# 落字 Cursor Drop Theme Authoring Prompt / 主题制作提示词

> 把短提示词交给 AI 编程助手，它会先去 GitHub 读取完整规范，再制作一套自包含、离线可用的落字 Cursor Drop 手机主题。
>
> Hand this short prompt to an AI coding assistant. It reads the full specification on GitHub first, then builds a self-contained, offline Cursor Drop phone theme.

- 主题制作页 / Theme prompt page: https://yinheli.com/cursor-drop/prompt.html
- 官网首页 / Home: https://yinheli.com/cursor-drop/
- 完整英文规范 / Full English spec: https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md
- 共享 JSON Schema / Shared schema: https://github.com/yinheli/cursor-drop/blob/main/schemas/theme.schema.json
- 示例主题 / Example themes: https://github.com/yinheli/cursor-drop/tree/main/themes

## Short prompt (English)

```text
Open and read this raw file on GitHub in full first:
https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md

Then follow its instructions exactly to build a Cursor Drop phone theme for me.
```

## 短提示词（中文）

```text
请先打开并完整阅读 GitHub 上的这个原始文件：
https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md

然后严格遵照文件里的指导，为我制作一套落字 Cursor Drop 手机主题。
```

## 主题契约 / Theme contract

每个主题是一个自包含的静态文件夹，放在数据目录的 `<data_dir>/themes/<id>/` 下；文件夹名必须等于 `manifest.json` 的 `id`，运行时零外部请求。标准结构：

```text
<id>/
  manifest.json   # required, strict schema
  index.html      # required, entry
  preview.png     # required, production phone screenshot
  style.css       # optional
  app.js          # optional
  assets/         # optional, local fonts/images only
```

`manifest.json` 使用 `schemaVersion: 1`，严格遵循 `schemas/theme.schema.json`，不允许未知字段。关键字段：

- `id`：小写主题标识，与目录名一致。
- `name` / `description`：中英文双语对象 `{ "zh": "...", "en": "..." }`。
- `version`、`author`、`license`、`minAppVersion`。
- `entry: "index.html"`、`preview: "preview.png"`。
- `order`（0–9999）、`featured`（可选）、`tags`（2–4 个不重复小写标签）。

## 主题需要实现的行为 / Required theme behavior

- 配对、API、历史、发送、声音、主题切换、发送后缀、快捷条、语言切换与草稿恢复等共享行为通过主题客户端完成；组合键通过 `POST /api/keys` 发送；快捷条分组保存在电脑端 `config.json`，通过 `GET`/`PUT /api/quick-actions` 读写，不在浏览器 localStorage 保存。延迟测试使用 `GET /api/ping` 与 `/api/input` 鉴权后的 `ping`/`pong` 数据帧，预热不计入统计，不触发输入、剪贴板或历史。
- 可选的目标条（五套内置主题均已包含，自定义主题可选）：在快捷条与输入框之间用一行极小文字显示下一次发送将落到哪里，数据只来自同源 `GET /api/events`（SSE 格式，Bearer 头鉴权，token 不进 URL），`none`/`unknown` 为同高不可展开占位，`target` 可点开紧凑的下拉显示 `{label,value}` 详情，切换真实目标时轻提示但不抖动布局。
- 可选的控制页（五套内置主题均已包含，自定义主题可选）通过同源 WebSocket `/api/input` 发送相对指针移动、滚轮步进/像素平滑滚动、左右点击、长按拖动按住左键拖选、三指上下左右滑动（一次性触发按平台硬编码的系统默认手势快捷键），以及选区复制/取消/粘贴（只模拟电脑快捷键，不读取或传输剪贴板内容；无中键、无历史）；第一帧用 `deviceToken` 鉴权，桌面端逐帧预检并与发送串行，失败如实返回错误码；拖选断线/隐藏/卸载时必须松开左键；滚轮默认在左，可在设置页切换左右（只保存在 `cursordrop.wheelSide`）；只能连接同源 `/api/input`，不得连接其它 WebSocket 主机或外网。
- 顶栏保留语言快捷切换与一个齿轮/螺丝样式设置按钮（`data-settings-open`）；设置页合并界面语言、控制页滚轮左右布局、声音和主题，最后是延迟测试（一个按钮，分别测 HTTP 与 WebSocket 的数据往返，去掉预热后各采样多次，两条测试各自显示独立坐标曲线和最好/平均/中位数/P95/最坏/标准差，测完后轻微淡入并尊重减弱动效设置；按控制通道的延迟与抖动给出流畅/基本流畅/偶有卡顿/明显卡顿的文字评估，不含连接握手），不再单独放声音/主题入口。
- 手机端支持简体中文与英文：页眉语言切换、设置页（语言、控制布局、声音、主题、延迟测试）、输入与发送按钮、历史条目与状态、相对时间/日期、错误与通知、aria-label/title、页面标题与 `<html lang>`。
- 历史使用虚拟列表：只渲染可见窗口与 overscan，加载更早消息时保持滚动锚点，不把所有消息留在 DOM 中。
- 模糊失败用同一 `clientId` 重试一次并在失败时恢复草稿；明确失败使用新的 `clientId`；不得掩盖或丢弃错误码。
- 粘贴失败不得假装成功或误按附加键；发送后缀（无 / 回车 / Option+回车，Windows 为 Alt+回车）只在粘贴成功后触发；组合键失败如实显示 `key_failed`。
- 预览图 `preview.png` 必须是真实生产截图，不使用假数据或假锁屏。
- 主题是纯静态的：不请求外网资源，断网也能使用；字体许可文件需与字体一起保留。

## 设计参考 / Design references

- 产品与功能说明：https://yinheli.com/cursor-drop/index.md
- 完整站点文本：https://yinheli.com/cursor-drop/llms-full.txt
- 官方主题示例（React/Vite 源码）：https://github.com/yinheli/cursor-drop/tree/main/themes
- 官方提示词文件（唯一完整规范，英文）：https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md
