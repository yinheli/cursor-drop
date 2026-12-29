import { HOME } from '../content/home.ts';
import {
  FAQ,
  PROMPT_META,
  PROMPT_PAGE,
  THEME_PROMPT_SHORT,
} from '../content/siteCopy.ts';
import { formatMessage, shared } from './shared.ts';

export { formatMessage };

const meta = {
  zh: {
    homeTitle: '落字 Cursor Drop — 手机就是电脑遥控器：局域网输入与触控板',
    homeDescription:
      '落字 Cursor Drop 是本地优先的手机到电脑遥控器：手机浏览器扫码连上同一 Wi-Fi 下的电脑，即可轻声说话、打字直达光标，还能当触控板、切换 Agent 和窗口。不装 App、不注册，免费开源，支持 macOS 与 Windows。',
    promptTitle: PROMPT_META.zh.title,
    promptDescription: PROMPT_META.zh.description,
  },
  en: {
    homeTitle: "Cursor Drop — your phone is your computer's remote",
    homeDescription:
      'Cursor Drop is a local-first phone remote for your computer: type or whisper into the cursor, use the phone as a trackpad, and switch agents over Wi-Fi. No app or account. Free and open source.',
    promptTitle: PROMPT_META.en.title,
    promptDescription: PROMPT_META.en.description,
  },
};

const faqCopy = {
  zh: {
    title: '常见问题',
    lead: '关于安装、系统、隐私和自定义主题，直接回答。',
    items: FAQ.zh,
    more: '展开其余 {count} 个问题',
    less: '收起更多问题',
  },
  en: {
    title: 'Questions',
    lead: 'Install, systems, privacy, and custom themes — straight answers.',
    items: FAQ.en,
    more: 'Show {count} more questions',
    less: 'Show fewer questions',
  },
};

const ui = {
  zh: {
    navAria: '页面导航',
    menu: {
      features: '功能',
      themes: '主题',
      stats: '统计',
      privacy: '隐私',
      faq: '常见问题',
      prompt: '主题提示词',
      download: '下载',
    },
    heroAria: '落字 Cursor Drop 实时 3D 演示：手机界面、输入、触控板、Agents、窗口与统计循环播放',
    loading: '字，正在落下来。',
    loadingSub: '正在铺开手机与界面，稍等片刻。',
    heroError: '3D 演示暂时无法加载，已显示静态画面。',
    scrollHint: '向下滚动',
    themePromptLink: '主题制作提示词 →',
    downloadAria: '下载落字 Cursor Drop',
    themeAlt: '「{name}」主题手机首屏预览：{description}',
    defaultBadge: '默认主题',
    themeReelAria: '五套内置主题的首屏截图',
  },
  en: {
    navAria: 'Site navigation',
    menu: {
      features: 'Features',
      themes: 'Themes',
      stats: 'Stats',
      privacy: 'Privacy',
      faq: 'FAQ',
      prompt: 'Theme prompt',
      download: 'Download',
    },
    heroAria: 'Cursor Drop live 3D demo: phone interface, typing, trackpad, Agents, windows and stats on loop',
    loading: 'The words are on their way down.',
    loadingSub: 'Unfolding the phone and its screens…',
    heroError: 'The 3D demo could not load. A static frame is shown instead.',
    scrollHint: 'Scroll down',
    themePromptLink: 'Theme authoring prompt →',
    downloadAria: 'Download Cursor Drop',
    themeAlt: '“{name}” theme phone preview: {description}',
    defaultBadge: 'Default',
    themeReelAria: 'First screens of the five built-in themes',
  },
};

export const zh = {
  ...shared.zh,
  meta: meta.zh,
  faq: faqCopy.zh,
  home: HOME.zh,
  promptPage: PROMPT_PAGE.zh,
  themePromptShort: THEME_PROMPT_SHORT.zh,
  ui: ui.zh,
};

type Widen<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Widen<U>[]
    : T extends object
      ? { readonly [K in keyof T]: Widen<T[K]> }
      : T;
export type Messages = Widen<typeof zh>;

export const en: Messages = {
  ...shared.en,
  meta: meta.en,
  faq: faqCopy.en,
  home: HOME.en,
  promptPage: PROMPT_PAGE.en,
  themePromptShort: THEME_PROMPT_SHORT.en,
  ui: ui.en,
};

export const messages: Record<'zh' | 'en', Messages> = { zh, en };
