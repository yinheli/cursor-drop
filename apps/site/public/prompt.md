# 落字 Cursor Drop 主题制作提示词 / Theme Authoring Prompt

- 主题制作页面 / Prompt page (中文): https://yinheli.com/cursor-drop/prompt.html
- Prompt page (English): https://yinheli.com/cursor-drop/en/prompt.html
- 完整规范 / Full specification (GitHub raw): https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md
- Manifest schema: https://github.com/yinheli/cursor-drop/blob/main/schemas/theme.schema.json

## 中文短提示词 / Short prompt (zh)

```text
请先打开并完整阅读 GitHub 上的这个原始文件：
https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md

然后严格遵照文件里的指导，为我制作一套落字 Cursor Drop 手机主题。
```

## English short prompt

```text
Open and read this raw file on GitHub in full first:
https://raw.githubusercontent.com/yinheli/cursor-drop/main/apps/site/src/content/theme-prompt.md

Then follow its instructions exactly to build a Cursor Drop phone theme for me.
```

## 说明 / Notes

- 主题是数据目录 `<data_dir>/themes/<id>/` 下的纯静态文件夹，必须包含 `index.html`、`manifest.json`、`preview.png`；运行时不允许外部请求。
- `manifest.json` 严格遵循 `schemas/theme.schema.json` (schemaVersion 1)，目录名必须等于 manifest 的 `id`。
- 完整字段约束与中文/英文说明在主题制作页面由共享 JSON Schema 生成，字段如下：


| 字段 / Field | 必填 / Required | 约束 / Constraint | 说明 / Note |
| --- | --- | --- | --- |
| `schemaVersion` | yes / 是 | 整数 · 固定为 1 / integer · fixed at 1 | 契约版本，当前只接受 1。 / Contract version; only 1 is accepted right now. |
| `id` | yes / 是 | 字符串 · 匹配 ^[a-z0-9]+(?:-[a-z0-9]+)*$ · 最长 128 字符 / string · matches ^[a-z0-9]+(?:-[a-z0-9]+)*$ · max 128 chars | 主题唯一标识，必须等于主题目录名；发布后不要修改。 / Unique theme id; must match the theme folder name. Don’t change it after publishing. |
| `name` | yes / 是 | 对象 · { zh, en }，各为非空字符串，不允许额外键 / object · { zh, en }, non-empty strings, no extra keys | 中文 / 英文显示名。 / Chinese / English display name. |
| `description` | yes / 是 | 对象 · { zh, en }，各为非空字符串，不允许额外键 / object · { zh, en }, non-empty strings, no extra keys | 中文 / 英文一句话简介。 / One-line description in Chinese / English. |
| `version` | yes / 是 | 字符串 · 匹配 ^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)$ / string · matches ^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)$ | 主题自身版本，语义化三段。 / Theme version, three-part semantic version. |
| `author` | yes / 是 | 字符串 · 非空 / string · non-empty | 作者或维护者署名。 / Author or maintainer credit. |
| `license` | yes / 是 | 字符串 · 非空 / string · non-empty | 许可证标识（建议 SPDX，如 MIT）。第三方素材须保留许可。 / License identifier (SPDX recommended, e.g. MIT). Keep third-party asset licenses. |
| `entry` | yes / 是 | 字符串 · 固定为 "index.html" / string · fixed at "index.html" | 主题入口文件，固定为 index.html。 / Theme entry file, always index.html. |
| `preview` | yes / 是 | 字符串 · 固定为 "preview.png" / string · fixed at "preview.png" | 首屏预览图，固定为 preview.png。 / First-screen preview image, always preview.png. |
| `order` | yes / 是 | 整数 · 0–9999 / integer · 0–9999 | 内置主题默认排序，数值越小越靠前。 / Default built-in ordering; lower numbers come first. |
| `featured` | no / 否 | 布尔值 / boolean | 是否为精选 / 默认主题，缺省为 false。 / Whether this is the featured / default theme; defaults to false. |
| `minAppVersion` | yes / 是 | 字符串 · 匹配 ^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)$ / string · matches ^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)$ | 最低桌面端版本；桌面端版本更低时拒绝加载。 / Minimum desktop version; the desktop refuses to load the theme on older builds. |
| `tags` | yes / 是 | 字符串数组 · 2–4 项 · 不重复 · 每项匹配 ^[a-z0-9]+(?:-[a-z0-9]+)*$ · 每项最长 128 字符 / array of strings · 2–4 items · unique · each matches ^[a-z0-9]+(?:-[a-z0-9]+)*$ · each max 128 chars | 2–4 个不重复的小写标签，用于画廊展示。 / 2–4 unique lowercase tags for the gallery. |- 完整主题规范只在 `theme-prompt.md` 维护一份；请让 AI 助手直接读取上面的 GitHub raw 链接。
