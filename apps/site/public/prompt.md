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
- 可选的 Agents 标签页（五套内置主题均已包含，自定义主题可选）：读取同源 `GET /api/events` 的 `event: agents` 快照（`{providers:[{id,name,active}],agents:[{provider,id,space,tab,title,app,machine,ssh,status,since,focused,zoomed}]}`；`status` 为 `blocked`/`working`/`done`/`idle`/`unknown`，`ssh` 为空表示本地/非 SSH，否则为从终端前台进程识别的纯文本 SSH 目标，最多 64 字符；`active` 为布尔值，表示该 Provider 的桌面应用当前是否在最前/活跃，变化会推送新快照）；仅当 `providers` 非空时在控制标签右侧显示 `Agents` 标签，无 provider 或断线时整块隐藏。标签上只在任意 Agent 为 `blocked` 时显示一个小圆点（无文字/计数）。面板始终使用两列紧凑卡片（窄屏也保持两列，标题/详情截断是保留空间利用率的取舍；不显示常驻手势提示行），支持按优先级（`blocked → done → working → idle → unknown`）或按 Space 分组，显示非纯颜色状态形状指示（状态写入无障碍标签）、相对时间（不足一分钟显示本地化 `刚刚`/`now`）、当前对焦与已最大化标记；当 Provider 的 `active` 为 false 时，仅“当前”标记的边框改为虚线（卡片边框保持实线；Provider 仍保留内部焦点，但桌面应用不在前台），无障碍标签说明当前焦点在后台；卡片详情同时显示 `machine` 与不同于 `machine` 的 `ssh` 主机，并在 `ssh` 非空时显示克制的中性 `SSH` 小标签（不用整卡边框/色条，无障碍标签含 `SSH <主机>`），不依赖任何 App 图标。触屏/鼠标单击卡片立即调用 `POST /api/agents/action`（`{provider,id,action:"focus"}`）；双击同一卡片（约 340ms、28px 位移内，仅指针点击）在首次聚焦成功后才调用 `action:"toggle_zoom"` 切换 Pane 最大化/还原；键盘/辅助技术激活卡片先聚焦，`Shift+Enter` 在聚焦后切换最大化/还原，`Shift+C` 复制；每张卡片还提供仅供读屏的复制与最大化/还原操作按钮，触屏读屏用户无需依赖手势。长按卡片约 450ms（位移不超过 8px，滚动/取消则不触发，且不会聚焦）松手把单行协作信息复制到手机剪贴板：本地化 `[Herdr Agent]` 前缀加 `id` 以及非空的 `app`/`space`/`tab`/`title`/`machine`/`ssh`（与 `machine` 相同的 `ssh` 省略，含空格或标点的值加引号），Herdr 后附 `hc send <id> "<消息>"` 与 `hc read <id>` 操作提示（命令中的 ID 必要时做 shell 引号转义）；显示“松手复制/已复制”反馈并礼貌播报，失败用 `role="alert"` 如实提示且不假装成功，不调用后端、不写电脑剪贴板也不记录日志（`aria-keyshortcuts="Shift+Enter Shift+C"`）；面板与分组使用语义化标题；状态与错误播报不放在隐藏面板内；错误保持到下一次用户操作，不被后台快照刷新清掉；短暂断线、SSE 重连、切前后台或切换语言时保留 Agents 标签选择与面板状态（排序模式等），重新出现后回到 Agents；Agents 消失时仅当焦点原本在 Agents 内才恢复到回退标签，卡片换组时若同一 Agent 仍存在则保持焦点。排序菜单打开聚焦当前选项并支持方向键/Home/End，Escape 关闭并回到触发按钮。对焦与最大化在全套预检通过后先把 Provider 桌面窗口还原/抬到最前（即使最小化、隐藏或不在前台），再聚焦对应 Pane；若落字自己是前台应用则按同一预检返回 `target_not_focused`；失败按 `code`/`errorDetail` 如实本地化提示（`cannot_zoom` 静默忽略、不弹错误；不额外发送动作命令，provider 仍可能做只读查询），与发送共用预检与串行化。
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
