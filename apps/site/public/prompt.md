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

- 配对、API、历史、发送、声音、主题切换、发送后缀、快捷条、语言切换与草稿恢复等共享行为通过主题客户端完成；组合键通过 `POST /api/keys` 发送，快捷条内容仅保存在本机 localStorage。
- 手机端支持简体中文与英文：页眉语言切换、主题/声音面板、输入与发送按钮、历史条目与状态、相对时间/日期、错误与通知、aria-label/title、页面标题与 `<html lang>`。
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
