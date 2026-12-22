import type { LocalizedText } from '../types';

// Human notes rendered next to each manifest field on the prompt page. The
// build fails if these keys drift from schemas/theme.schema.json, or if a
// language is missing a note.
export const manifestNotes = {
  schemaVersion: {
    zh: '契约版本，当前只接受 1。',
    en: 'Contract version; only 1 is accepted right now.',
  },
  id: {
    zh: '主题唯一标识，必须等于主题目录名；发布后不要修改。',
    en: 'Unique theme id; must match the theme folder name. Don’t change it after publishing.',
  },
  name: {
    zh: '中文 / 英文显示名。',
    en: 'Chinese / English display name.',
  },
  description: {
    zh: '中文 / 英文一句话简介。',
    en: 'One-line description in Chinese / English.',
  },
  version: {
    zh: '主题自身版本，语义化三段。',
    en: 'Theme version, three-part semantic version.',
  },
  author: {
    zh: '作者或维护者署名。',
    en: 'Author or maintainer credit.',
  },
  license: {
    zh: '许可证标识（建议 SPDX，如 MIT）。第三方素材须保留许可。',
    en: 'License identifier (SPDX recommended, e.g. MIT). Keep third-party asset licenses.',
  },
  entry: {
    zh: '主题入口文件，固定为 index.html。',
    en: 'Theme entry file, always index.html.',
  },
  preview: {
    zh: '首屏预览图，固定为 preview.png。',
    en: 'First-screen preview image, always preview.png.',
  },
  order: {
    zh: '内置主题默认排序，数值越小越靠前。',
    en: 'Default built-in ordering; lower numbers come first.',
  },
  featured: {
    zh: '是否为精选 / 默认主题，缺省为 false。',
    en: 'Whether this is the featured / default theme; defaults to false.',
  },
  minAppVersion: {
    zh: '最低桌面端版本；桌面端版本更低时拒绝加载。',
    en: 'Minimum desktop version; the desktop refuses to load the theme on older builds.',
  },
  tags: {
    zh: '2–4 个不重复的小写标签，用于画廊展示。',
    en: '2–4 unique lowercase tags for the gallery.',
  },
} satisfies Record<string, LocalizedText>;
