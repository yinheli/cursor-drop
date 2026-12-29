export interface SharedCopy {
  seo: {
    keywords: { home: string; prompt: string; software: string };
    ogImageAlt: { home: string; prompt: string };
    twitter: { homeDescription: string; promptDescription: string };
    organizationDescription: string;
    websiteDescription: string;
    applicationSubCategory: string;
    applicationDescription: string;
    featureList: string[];
    audienceType: string;
    articleDescription: string;
    articleSection: string;
    breadcrumbPrompt: string;
  };
  common: {
    brandPrimary: string;
    brandSecondary: string;
    brandHomeAria: string;
    brandPromptAria: string;
    skipToMain: string;
    github: string;
    switchToEnglish: string;
    switchToChinese: string;
    langEn: string;
    langZh: string;
  };
  footer: {
    tagline: string;
    navAria: string;
  };
}

export const shared = {
  "zh": {
    "seo": {
      "keywords": {
        "home": "落字, Cursor Drop, CursorDrop, 手机语音输入法, 手机到电脑输入, 局域网输入, 语音听写, 剪贴板工具, 远程触控板, 手机鼠标, phone trackpad, macOS, Windows, Claude Code",
        "prompt": "落字 Cursor Drop, 主题制作提示词, 手机主题, manifest.json, AI 编程助手, 静态主题, 自定义界面",
        "software": "落字, Cursor Drop, 手机语音输入法, 手机到电脑输入, 局域网输入, 语音听写, macOS, Windows"
      },
      "ogImageAlt": {
        "home": "落字 Cursor Drop — 手机语音输入与随身触控板，文字落进电脑光标",
        "prompt": "落字 Cursor Drop 主题制作提示词"
      },
      "twitter": {
        "homeDescription": "本地优先的手机到电脑输入工具：手机语音输入法耳语一句，整理好的文字通过局域网直接落进 Mac 与 Windows 当前光标；同一 Wi-Fi 下，手机也能当触控板操作电脑。无账号、无云端、不录音。",
        "promptDescription": "把短提示词交给 AI 编程助手，读取 GitHub 上的完整主题规范，生成自包含、离线可用的落字手机主题。"
      },
      "organizationDescription": "落字 Cursor Drop 是本地优先的手机到电脑输入工具，用手机语音输入法或键盘把文字通过局域网送进 macOS 与 Windows 当前光标，也能把手机当触控板和鼠标操作电脑。",
      "websiteDescription": "落字 Cursor Drop 官方网站：手机语音输入法耳语一句，整理好的文字直接落进电脑当前光标；手机也能当随身触控板。",
      "applicationSubCategory": "Phone-to-computer text input, dictation, and remote trackpad utility",
      "applicationDescription": "本地优先的手机到电脑输入工具：用手机语音输入法听写或打字，通过局域网把文字直接粘贴到 macOS 或 Windows 当前聚焦光标；手机还能当随身触控板，移动指针、滚动、双指缩放、点击、拖选与复制粘贴。手机端无需安装 App，无账号、无云端、无遥测、不录音。",
      "featureList": [
        "手机浏览器扫码配对，手机端无需安装 App 或注册账号",
        "配合手机语音输入法听写，电脑端不需要麦克风，落字不录音",
        "局域网直连，把文字粘贴到 macOS 与 Windows 当前聚焦光标",
        "五套内置主题都在输入框上方显示当前发送目标（App、窗口标题，以及 Herdr 的 space/tab/agent 或 Chrome 标签页，点开可看详情），不发消息只做提示",
        "五套内置主题都带控制页：同一 Wi-Fi 下把手机当随身触控板，移动指针、带惯性滚动、双指捏合缩放、左右点击、长按拖选与复制/取消/粘贴，滚轮可在设置中放左侧或右侧，剪贴板内容不离开电脑",
        "五套内置主题还带 Agents 标签页：列出可聚焦的 Agent 面板与状态（等你处理、工作中、已完成、空闲），用克制的 SSH 小标签标出远程运行的 Agent；只有等你处理时在标签上显示小圆点，单击卡片让电脑端对焦过去，双击同一张卡片（或键盘聚焦后按 Shift+Enter）切换 Pane 最大化/还原，长按卡片（或按 Shift+C）可复制紧凑的单行协作信息（含 ID 与 hc 收发命令提示）到手机剪贴板；没有 Agent 适配器时整个入口隐藏；另有始终显示的「窗口」标签页（在 Agents 左侧）：按显示屏与桌面分组、两列卡片列出电脑上打开的窗口，单击切到前台，双击放大/还原，长按固定当前窗口（固定后该窗口移到顶部，取消即移回，同应用其他窗口不受影响），不显示图标、缩略图或搜索框",
        "粘贴成功后可附加回车或 Option/Alt+Enter，也可用快捷条一键发送组合键或把常用语句填入输入框；快捷条支持多组按钮，保存在电脑上并可在快捷条编辑里切换，失败时如实报告原因并可重试",
        "五套内置中英双语主题，支持纯静态自定义主题",
        "本地消息历史，支持编辑、重发、重试与单条删除",
        "本地优先：无账号、无云端、无公网中继、无遥测"
      ],
      "audienceType": "macOS and Windows users who want local phone-to-computer text input and a pocket trackpad",
      "articleDescription": "把短提示词交给 AI 编程助手，读取 GitHub 上的完整主题规范，生成自包含、离线可用的落字手机主题，并按 JSON Schema 校验 manifest。",
      "articleSection": "Theme authoring",
      "breadcrumbPrompt": "主题制作提示词"
    },
    "common": {
      "brandPrimary": "落字",
      "brandSecondary": "Cursor Drop",
      "brandHomeAria": "落字 Cursor Drop，回到顶部",
      "brandPromptAria": "落字 Cursor Drop 首页",
      "skipToMain": "跳到主要内容",
      "github": "GitHub",
      "switchToEnglish": "Switch to English",
      "switchToChinese": "切换到中文",
      "langEn": "EN",
      "langZh": "中"
    },
    "footer": {
      "tagline": "落字 Cursor Drop · 手机听写，落到光标",
      "navAria": "页脚导航"
    }
  },
  "en": {
    "seo": {
      "keywords": {
        "home": "Cursor Drop, CursorDrop, phone voice input, phone to computer input, LAN input, voice dictation, clipboard tool, remote trackpad, phone mouse, phone trackpad, macOS, Windows, Claude Code",
        "prompt": "Cursor Drop, theme authoring prompt, phone theme, manifest.json, AI coding assistant, static theme, custom interface",
        "software": "Cursor Drop, phone voice input, phone to computer input, LAN input, voice dictation, remote trackpad, phone mouse, macOS, Windows"
      },
      "ogImageAlt": {
        "home": "Cursor Drop — phone voice input and pocket trackpad for your computer",
        "prompt": "Cursor Drop theme authoring prompt"
      },
      "twitter": {
        "homeDescription": "A local-first phone-to-computer input tool: whisper with your phone voice input and land the tidied text at the cursor on macOS and Windows over your LAN — or use the phone as a pocket trackpad to move, scroll, pinch-zoom, click, drag-select, and copy/paste. No account, cloud, or recording.",
        "promptDescription": "Hand the short prompt to an AI coding assistant — it reads the full theme spec on GitHub and builds a self-contained, offline Cursor Drop phone theme."
      },
      "organizationDescription": "Cursor Drop is a local-first phone-to-computer input tool that sends text from phone voice input or typing straight to the focused cursor on macOS and Windows over your local network, and can turn the phone into a pocket trackpad and mouse.",
      "websiteDescription": "Cursor Drop official site: whisper a line with your phone voice input and land the tidied text at your computer’s cursor — or use your phone as a pocket trackpad.",
      "applicationSubCategory": "Phone-to-computer text input, dictation, and remote trackpad utility",
      "applicationDescription": "Local-first phone-to-computer input tool: dictate or type with phone voice input and paste text straight into the focused cursor on macOS or Windows over your LAN; the phone also works as a pocket trackpad for pointer movement, momentum scrolling, pinch-zoom, clicks, drag-selection, and copy/paste. No phone app, account, cloud, or telemetry.",
      "featureList": [
        "Pair by scanning a QR code in the phone browser — no phone app to install and no account to register",
        "Dictate with your phone voice input; no microphone needed on the computer, and Cursor Drop never records audio",
        "Direct LAN connection pastes text at the focused cursor on macOS and Windows",
        "Every built-in theme shows the current send target above the input (app, window title, Herdr space/tab/agent, or the Chrome tab, with tap-to-open details) as an informational strip that never sends by itself",
        "Every built-in theme includes a remote trackpad control page: move the pointer, scroll with momentum, pinch-zoom, left/right click, long-press to drag-select, and copy/cancel/paste over the same LAN, with the wheel on either side in Settings — clipboard contents stay on the computer",
        "Every built-in theme also has an Agents tab listing focusable agent panels with status (needs you, working, done, idle) and a restrained SSH badge for remote agents, a single dot on the tab only when one needs you, one-tap focus from the phone, double-tap on the same card (or Shift+Enter from the keyboard) to maximize/restore its pane, and long-press (or Shift+C) to copy a compact one-line collaborator reference with its ID and hc send/read hints to the phone clipboard; the tab is hidden when no agent provider is available; a separate always-visible Windows tab (left of Agents) lists open desktop windows as two-column cards grouped by display and desktop, with tap to focus, double-tap to maximize/restore, hold to pin that window (the pinned window moves to the top and leaves its display group while other windows of the same app stay put), and no icons, thumbnails, or search",
        "Optionally follow a successful paste with Enter or Option/Alt+Enter, or use the quick bar to send key combos or fill the input with saved phrases; multiple quick-bar groups are saved on the computer and can be switched in the quick bar editor, and failures are reported honestly and can be retried",
        "Five built-in bilingual themes plus static custom themes",
        "Local message history with edit, resend, retry, and single-message delete",
        "Local-first: no account, cloud, public relay, or telemetry"
      ],
      "audienceType": "macOS and Windows users who want local phone-to-computer text input and a pocket trackpad",
      "articleDescription": "Hand the short prompt to an AI coding assistant; it reads the full theme spec on GitHub, builds a self-contained offline Cursor Drop phone theme, and validates the manifest against the JSON Schema.",
      "articleSection": "Theme authoring",
      "breadcrumbPrompt": "Theme prompt"
    },
    "common": {
      "brandPrimary": "Cursor Drop",
      "brandSecondary": "",
      "brandHomeAria": "Cursor Drop — back to top",
      "brandPromptAria": "Cursor Drop home",
      "skipToMain": "Skip to main content",
      "github": "GitHub",
      "switchToEnglish": "Switch to English",
      "switchToChinese": "切换到中文",
      "langEn": "EN",
      "langZh": "中"
    },
    "footer": {
      "tagline": "Cursor Drop · Dictate on your phone, land at the cursor",
      "navAria": "Footer navigation"
    }
  }
} as const satisfies Record<'zh' | 'en', SharedCopy>;

export function formatMessage(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : match,
  );
}
