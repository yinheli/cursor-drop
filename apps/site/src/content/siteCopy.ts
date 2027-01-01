export interface FaqItem {
  q: string;
  a: string;
}

export interface PromptMeta {
  title: string;
  description: string;
}

export interface PromptPageCopy {
  heroTitleBefore: string;
  heroTitleGlow: string;
  lede: string;
  copy: string;
  copied: string;
  copyFailed: string;
  copyOk: string;
  copyFail: string;
  facts: string;
  rawLink: string;
  cardTitle: string;
  cardHead: string;
  cardBadge: string;
  manifestTitle: string;
  manifestLead: string;
  tableAria: string;
  colField: string;
  colRequired: string;
  colConstraint: string;
  colNote: string;
  yes: string;
  no: string;
}

export const PROMPT_META: Record<'zh' | 'en', PromptMeta> = {
  "zh": {
    "title": "落字 Cursor Drop 主题制作提示词 — 让 AI 生成手机界面主题",
    "description": "落字 Cursor Drop 主题制作提示词：交给 AI 编程助手即可制作手机端主题，包含 manifest 字段、目录结构、配对与消息 API、离线约束、界面要求与自测清单；页面还提供可直接复制的短提示词与完整字段速查表，方便一次生成自包含的静态主题。"
  },
  "en": {
    "title": "Cursor Drop theme prompt — let AI build a phone theme",
    "description": "Cursor Drop theme prompt for AI coding assistants: manifest fields, APIs, offline rules, UI requirements, and a self-test checklist to build a phone theme."
  }
};

export const FAQ: Record<'zh' | 'en', FaqItem[]> = {
  "zh": [
    {
      "q": "落字 Cursor Drop 是什么？",
      "a": "一个装在电脑上的本地遥控器。手机浏览器扫码连上电脑，用语音输入法或打字把话落进电脑光标，也能当触控板、发快捷键、切换 Agent 和窗口。"
    },
    {
      "q": "手机要装 App 或注册账号吗？",
      "a": "不用。用手机浏览器扫电脑面板上的二维码就能打开；没有账号，也不用登录。"
    },
    {
      "q": "支持哪些系统？免费吗？",
      "a": "支持 macOS（Universal，Apple Silicon 与 Intel）和 Windows（x64）。免费下载，源码以 MIT OR Apache-2.0 开源。"
    },
    {
      "q": "需要联网吗？",
      "a": "不需要互联网，但手机和电脑要在同一个 Wi-Fi / 局域网里，电脑要开着且不能睡眠。出门在外用不了。"
    },
    {
      "q": "第一次打开为什么会有证书提示？",
      "a": "电脑在局域网里用的是一张本地自签证书，浏览器会提示不受信任，信任一次就好。"
    },
    {
      "q": "文字会经过云端吗？会录音吗？",
      "a": "不会。语音听写由你手机里的语音输入法完成，落字不录音；文字只在局域网里从手机传到电脑；历史保存在电脑本地。"
    },
    {
      "q": "手机语音输入法怎么配合？",
      "a": "在手机的语音输入法里把话听写、整理好，点发送；落字只负责把它送到电脑当前光标。像 Claude Code、聊天框这一类，就是把下一句直接递进输入框。"
    },
    {
      "q": "能当触控板和鼠标用吗？",
      "a": "能。同一 Wi-Fi 下，移动指针、带惯性的滚动、双指捏合缩放、左右键、长按拖选，以及复制 / 取消 / 粘贴；三指手势可以切桌面、任务视图、切窗口。它不投屏，滚轮可以放左侧或右侧。复制粘贴只在电脑上模拟快捷键，剪贴板内容不会传到手机。"
    },
    {
      "q": "能看和切换 Agent 吗？",
      "a": "能。电脑端接入 Herdr 后，Agents 标签会列出每个 Agent 的状态（等你处理、工作中、已完成、空闲）和 SSH 远程标记；点卡片切过去，再点一下放大或还原面板；只有在「等你处理」时标签上才有小圆点。没装时整个标签隐藏。"
    },
    {
      "q": "能切换窗口吗？",
      "a": "能。所有显示器、所有桌面上的窗口列成清单，点一下置前，再点一下最大化或还原；常用窗口可以置顶。只读取窗口信息，不截屏，也不记录标题。"
    },
    {
      "q": "能发快捷键和常用短语吗？",
      "a": "能。发送时可以附带回车或 Option / Alt + 回车；输入框上方的快捷条可以点按发组合键（回车、Esc、Tab、方向键、标点、F1–F12、字母和数字加修饰键，Windows 还可加 Win），也可以把常用语句填进输入框。快捷条可以分组、编辑、排序，保存在电脑上。"
    },
    {
      "q": "能换成自己的主题吗？",
      "a": "内置五套中英双语主题：笺、夜航、速递、流线、落字台。也可以在数据目录里放一个静态文件夹做自定义主题，或者按主题制作提示词让 AI 生成一套。"
    },
    {
      "q": "历史和统计会上传吗？",
      "a": "不会。历史存在电脑本地的 SQLite 里；统计是在本机汇总的条数、字数、时段和连续天数，不含消息内容，分享长图也只包含汇总数字和常用设备名。"
    },
    {
      "q": "手机上能用吗？",
      "a": "手机上不用装任何东西。用手机浏览器扫电脑面板上的二维码就能用；安装包是给电脑的。"
    }
  ],
  "en": [
    {
      "q": "What is Cursor Drop?",
      "a": "A local remote that lives on your computer. Scan a code with your phone browser to connect, then talk or type into your computer's cursor — and use the phone as a trackpad, a shortcut pad, and a way to switch agents and windows."
    },
    {
      "q": "Do I need a phone app or an account?",
      "a": "No. Scan the QR code on the computer panel with your phone browser. No app to install, no account, no login."
    },
    {
      "q": "Which systems does it support? Is it free?",
      "a": "macOS (Universal — Apple Silicon and Intel) and Windows (x64). Free to download, open source under MIT OR Apache-2.0."
    },
    {
      "q": "Do I need an internet connection?",
      "a": "No internet, but the phone and computer must be on the same Wi-Fi / local network, and the computer must be awake. It won't work when you're away from that network."
    },
    {
      "q": "Why is there a certificate warning the first time?",
      "a": "The computer serves the phone page over the local network with a self-signed certificate. The browser warns you once; accept it and you're set."
    },
    {
      "q": "Does my text go through the cloud? Does it record audio?",
      "a": "No. Dictation is handled by your phone's own voice keyboard — Cursor Drop doesn't record audio. Text travels from phone to computer over your local network only, and history stays on the computer."
    },
    {
      "q": "How do I use it with my phone's voice keyboard?",
      "a": "Dictate and clean up the text in your phone's voice keyboard, then tap send. Cursor Drop only delivers it to the active cursor on your computer — the next line into Claude Code, a chat box, wherever you're writing."
    },
    {
      "q": "Can it work as a trackpad and mouse?",
      "a": "Yes. On the same Wi-Fi: move the pointer, scroll with momentum, pinch to zoom, left and right click, press and drag to select, and copy / cancel / paste. Three-finger swipes switch Spaces, open Task View, or switch windows. It doesn't mirror your screen, and the scroll wheel can sit on the left or right. Copy and paste only simulate shortcuts on the computer; clipboard contents never reach the phone."
    },
    {
      "q": "Can I see and switch agents?",
      "a": "Yes. With Herdr connected on the computer, the Agents tab lists each agent's status (needs you, working, done, idle) and an SSH badge where relevant. Tap a card to jump there, tap again to maximize or restore its pane. A small dot appears on the tab only when an agent needs you. With no agent tool installed, the tab hides itself."
    },
    {
      "q": "Can I switch windows?",
      "a": "Yes. Every window across all displays and desktops is listed. Tap to bring it forward, tap again to maximize or restore; pin the ones you use most. It reads window information only — no screenshots, no saved titles."
    },
    {
      "q": "Can I send shortcuts and quick phrases?",
      "a": "Yes. A send can optionally end with Enter or Option / Alt + Enter. The quick bar above the composer sends key chords (Enter, Esc, Tab, arrows, punctuation, F1–F12, letters and digits with modifiers, plus Win on Windows) or fills the composer with a saved phrase. Quick actions can be grouped, edited, and reordered, and they live on the computer."
    },
    {
      "q": "Can I use my own theme?",
      "a": "Five built-in themes ship in Chinese and English: Slip, Nightflight, Courier, Streamline, Type Deck. You can also drop a static folder into the data directory as a custom theme, or have an AI generate one from the theme prompt."
    },
    {
      "q": "Are history and stats uploaded anywhere?",
      "a": "No. History is stored in a local SQLite database on the computer. Stats are aggregated locally — counts, characters, hours, streaks — and never include message text. The share image contains aggregate numbers and the top device name only."
    },
    {
      "q": "Can I use it on my phone?",
      "a": "Nothing to install on the phone. Scan the code on the computer panel with your phone browser; the installer is for the computer."
    }
  ]
};

export const PROMPT_PAGE: Record<'zh' | 'en', PromptPageCopy> = {
  "zh": {
    "heroTitleBefore": "让 AI 帮你做一套",
    "heroTitleGlow": "落字手机主题。",
    "lede": "不用再复制一整页规范。把下面这句短提示词交给 AI 编程助手，它会先去 GitHub 读取原始文件，再严格按文件里的要求制作落字手机主题。 主题包含 manifest.json、index.html 与 preview.png。",
    "copy": "复制提示词",
    "copied": "已复制",
    "copyFailed": "复制失败",
    "copyOk": "已复制短提示词（{count} 字符）。AI 会读取 GitHub 上的完整规范并开始制作。",
    "copyFail": "复制失败：请手动选中提示词卡片里的内容复制。",
    "facts": "短提示词 {count} 字符 · AI 读取 GitHub 原始规范 · 与 manifest 契约同步",
    "rawLink": "查看 GitHub 原始文件",
    "cardTitle": "复制给 AI 的短提示词",
    "cardHead": "prompt.txt",
    "cardBadge": "GitHub raw",
    "manifestTitle": "Manifest 字段速查",
    "manifestLead": "这张表在构建时由共享 JSON Schema 生成，与提示词、桌面端校验使用同一份字段契约（schemaVersion 1）。字段不允许额外键，目录名必须等于 <code>id</code>。",
    "tableAria": "manifest 字段参考表",
    "colField": "字段",
    "colRequired": "必填",
    "colConstraint": "约束",
    "colNote": "说明",
    "yes": "是",
    "no": "否"
  },
  "en": {
    "heroTitleBefore": "Let AI build",
    "heroTitleGlow": "a phone theme.",
    "lede": "No more copying a page of specs. Hand this short prompt to an AI coding assistant — it reads the raw file on GitHub first, then builds a Cursor Drop phone theme exactly as the file requires. A theme ships with manifest.json, index.html, and preview.png.",
    "copy": "Copy prompt",
    "copied": "Copied",
    "copyFailed": "Copy failed",
    "copyOk": "Short prompt copied ({count} chars). AI will read the full spec on GitHub and get started.",
    "copyFail": "Copy failed: select the text in the prompt card and copy it manually.",
    "facts": "Short prompt: {count} chars · AI reads the raw spec on GitHub · in sync with the manifest contract",
    "rawLink": "View raw file on GitHub",
    "cardTitle": "Short prompt for AI",
    "cardHead": "prompt.txt",
    "cardBadge": "GitHub raw",
    "manifestTitle": "Manifest field reference",
    "manifestLead": "This table is generated at build time from the shared JSON Schema — the same contract used by the prompt and desktop validation (schemaVersion 1). No extra keys are allowed, and the folder name must equal <code>id</code>.",
    "tableAria": "Manifest field reference table",
    "colField": "Field",
    "colRequired": "Required",
    "colConstraint": "Constraint",
    "colNote": "Note",
    "yes": "Yes",
    "no": "No"
  }
};

export const THEME_PROMPT_SHORT: Record<'zh' | 'en', string> = {
  "zh": "请先打开并完整阅读 GitHub 上的这个原始文件：\n{url}\n\n然后严格遵照文件里的指导，为我制作一套落字 Cursor Drop 手机主题。",
  "en": "Open and read this raw file on GitHub in full first:\n{url}\n\nThen follow its instructions exactly to build a Cursor Drop phone theme for me."
};
