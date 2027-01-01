export interface HomeDetail {
  title: string;
  body: string;
}

export interface HomeCopy {
  hero: {
    line1: string;
    line2Before: string;
    line2Hl: string;
    line2After: string;
    sub: string;
  };
  calc: {
    line1: string;
    line2Before: string;
    price: string;
    line2After: string;
    body1: string;
    body2: string;
    close: string;
    diagramAlt: string;
  };
  bigtype: {
    h2: string;
    sub: string;
  };
  drop: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    alt: string;
  };
  pad: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    alt: string;
  };
  keys: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    alt: string;
    quick: {
      label: string;
      keysLabel: string;
      keysHint: string;
      phrasesLabel: string;
      phrasesHint: string;
      phrases: string[];
      edit: string;
      composerLabel: string;
      suffixNone: string;
      draft: string;
    };
  };
  agents: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    note: string;
    alt: string;
  };
  windows: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    note: string;
    alt: string;
  };
  stay: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    historyAlt: string;
    themesIntroBefore: string;
    themesNames: string;
    themesIntroAfter: string;
    themesBody: string;
    customCode: string;
  };
  stats: {
    h2: string;
    lead: string;
    details: HomeDetail[];
    alt: string;
  };
  trust: {
    h2: string;
    lead: string;
    link: string;
    i1a: string;
    i1b: string;
    i2: string;
    i3: string;
    i4: string;
    i5a: string;
    i5b: string;
    i6a: string;
    i6b: string;
  };
  download: {
    h2: string;
    lead: string;
    mac: string;
    win: string;
    fine: string;
    first: string;
  };
}

export const homeZh: HomeCopy = {
  "hero": {
    "line1": "你的手机，",
    "line2Before": "就是电脑",
    "line2Hl": "遥控器",
    "line2After": "。",
    "sub": "扫码连上电脑，往人体工学椅上一躺，手机就能往光标里打字、轻声说话，也能当触控板和鼠标。Agent 在电脑上干活，你刷着手机、看着短剧，偶尔瞟一眼进度，顺手把下一句递到光标里。不用装 App，也不用注册，同一个 Wi-Fi 就行。"
  },
  "calc": {
    "line1": "这样一块键盘，",
    "line2Before": "卖 ",
    "price": "150–230 美元",
    "line2After": "。",
    "body1": "给 AI 编程做的语音键盘、按键小键盘，这两年出了不少。拆开看就是几颗键、一个麦克风、一圈状态灯，加一个按住说话的动作。",
    "body2": "这些你手机上都有。手机还多一块能看能点的屏：能看见哪个 Agent 在等你，也能看见这句话会落在哪个窗口。",
    "close": "先别急着下单，手机就在你手里。",
    "diagramAlt": "硬件对比示意图：几颗键、一个麦克风、一圈状态灯，对比一台全都有还多一块屏的手机"
  },
  "bigtype": {
    "h2": "同事以为\n你在回微信。",
    "sub": "在工位上，看起来只是在回消息。下一句，已经落到电脑光标。"
  },
  "drop": {
    "h2": "贴着手机，小声说。",
    "lead": "用手机里顺手的语音输入法就行。把手机贴近嘴边，小声说，它反而认得准，因为手机离嘴最近。点发送，字就落进电脑当前的光标。",
    "details": [
      {
        "title": "发送前先看落点。",
        "body": "输入框上方写着会落到哪个应用、哪个窗口。不对就切一下，别发错地方。"
      },
      {
        "title": "要不要回车，提前选好。",
        "body": "可以选择发送后补一个回车，或者 Option / Alt + 回车。字没落进去，它不会自己按。"
      },
      {
        "title": "没发完的草稿不会丢。",
        "body": "切主题、换语言，甚至不小心刷新，字还在手机上。"
      },
      {
        "title": "长段落可以全屏写。",
        "body": "输入框能放大到整屏，写长一点不挤。"
      }
    ],
    "alt": "夜航主题的落字输入页：输入框里有一句已经写好的话，下方是历史记录"
  },
  "pad": {
    "h2": "手机也能当触控板。",
    "lead": "人不用起身。光标、滚动、缩放、点击、拖选，拇指在手机上都能做。",
    "details": [
      {
        "title": "滚动跟手，带惯性。",
        "body": "长文档、长网页能一路滑下去。"
      },
      {
        "title": "两指捏合缩放，长按拖选。",
        "body": "选中后可以直接复制、取消或粘贴，不用回电脑按快捷键。"
      },
      {
        "title": "三指一划。",
        "body": "Mac 上切桌面、打开调度中心；Windows 上切任务视图、显示桌面、换窗口。"
      },
      {
        "title": "它不投屏。",
        "body": "就是一个遥控器。滚轮放左边还是右边，随你。"
      }
    ],
    "alt": "夜航主题的控制页：左侧滚轮刻度，右侧触控板与准星"
  },
  "keys": {
    "h2": "回车、Esc、Tab，\n点一下就行。",
    "lead": "常用的按键做成按钮，常用的话存成快捷短语。不用背快捷键，也不用切回键盘。",
    "details": [
      {
        "title": "按键直接发到电脑。",
        "body": "回车、Esc、Tab、空格、退格、方向键、F1–F12、字母、数字和常用标点，都能加 ⌘ / Ctrl / Option / Shift（Windows 还可加 Win）。"
      },
      {
        "title": "短语只填，不替你发。",
        "body": "点一下先放进输入框。发不发、什么时候发，你决定。"
      },
      {
        "title": "可以分组，也能随手改。",
        "body": "快捷栏存在电脑上，换手机或重新扫码都还在。示例沿用作者本地「默认」分组的顺序。"
      }
    ],
    "alt": "快捷栏示意图：左边是 Esc、Tab、回车、Option+回车、⌘N 按键按钮和「继续」「解释这段代码」短语按钮，按键会直接发到电脑；右边是带目标窗口提示和发送按钮的输入框，短语只填进这里。",
    "quick": {
      "label": "快捷栏",
      "keysLabel": "按键",
      "keysHint": "点一下，直接发到电脑",
      "phrasesLabel": "短语",
      "phrasesHint": "点一下，只填进输入框",
      "phrases": [
        "继续",
        "解释这段代码"
      ],
      "edit": "编辑",
      "composerLabel": "输入框",
      "suffixNone": "无",
      "draft": "把这句落进光标。"
    }
  },
  "agents": {
    "h2": "哪个 Agent 在等你，\n手机上看一眼。",
    "lead": "电脑上装了 Herdr，每个 Agent 的状态都会出现在手机上：等你处理、工作中、已完成、空闲。",
    "details": [
      {
        "title": "点一下，直接切过去。",
        "body": "对应的窗口和面板会来到最前面。再点一下，放大或还原。"
      },
      {
        "title": "真的等你时才提醒。",
        "body": "只有「等你处理」的时候，标签上才亮一个小圆点。不用一直盯着屏幕。"
      },
      {
        "title": "SSH 上的也看得到。",
        "body": "跑在另一台机器上的 Agent 会标出来。跑完了，在手机上就能跳过去看结果。"
      }
    ],
    "note": "没装 Herdr 的话，这个标签不会出现，不打扰。",
    "alt": "夜航主题的 Agents 标签页：列出等你处理、已完成、工作中和空闲的 Agent"
  },
  "windows": {
    "h2": "切窗口，点一下。",
    "lead": "所有显示器、所有桌面上的窗口都在一张清单里，点一下就能切过去。",
    "details": [
      {
        "title": "在哪个屏、哪个桌面，都写着。",
        "body": "现在最前面的那个会单独标出来。"
      },
      {
        "title": "常用的可以置顶。",
        "body": "钉在最上面，不用每次翻。"
      },
      {
        "title": "点一下置前，再点一下最大化。",
        "body": "不用记快捷键。"
      }
    ],
    "note": "只读取窗口信息，不截屏，也不记录窗口标题。",
    "alt": "夜航主题的窗口页：按显示器分组的窗口清单，当前窗口高亮"
  },
  "stay": {
    "h2": "说过的话，\n都在本地。",
    "lead": "每一条落字都会记在电脑的历史里。想再发一次、看一眼或者删掉，都随你。",
    "details": [
      {
        "title": "送达了没有，看得见。",
        "body": "成功还是失败、用了多少毫秒、从哪台设备发的。"
      },
      {
        "title": "失败的可以重发。",
        "body": "不要的可以删掉。"
      },
      {
        "title": "没有账号，也不会上传到别处。",
        "body": "历史只存在这台电脑上。"
      }
    ],
    "historyAlt": "夜航主题的历史消息页：能看见每条落字的送达状态、延迟和时间",
    "themesIntroBefore": "五套主题：",
    "themesNames": "笺、夜航、速递、流线、落字台",
    "themesIntroAfter": "。中文和英文界面都有，换主题不会丢草稿。",
    "themesBody": "也可以自己写。在数据目录里放一个静态文件夹，就是一套主题；或者把主题制作提示词交给 AI，让它帮你做一套。",
    "customCode": "index.html + manifest.json + preview.png"
  },
  "stats": {
    "h2": "它不记你说了什么，\n只记得你写了多少。",
    "lead": "它只算条数、字数、写字的时段和连续天数。这些数字都在你电脑上，不包含消息内容。",
    "details": [
      {
        "title": "落字节奏。",
        "body": "过去 3 个月、半年或一年的热力图，还有最长连续天数。"
      },
      {
        "title": "你常在几点找它。",
        "body": "一天 24 小时的落字分布，顺带认领一个身份：夜猫子、早起鸟、上午派、顺手就落。"
      },
      {
        "title": "一些小习惯。",
        "body": "最忙的一天、最长的一条、平均每条多少字、深夜落字占多少、最常用哪台设备。"
      },
      {
        "title": "分享长图。",
        "body": "把这段时间的落字做成一张长图。只有汇总数字和常用设备名，没有你写的内容。"
      }
    ],
    "alt": "夜航主题的统计页：热力图、落字时段分布和一些小习惯，全部是本机汇总数字"
  },
  "trust": {
    "h2": "它不连互联网，\n只连你的 Wi-Fi。",
    "lead": "没有账号，没有云端，也没有遥测。手机和电脑只在你家的局域网里说话。",
    "link": "在 GitHub 看源码 →",
    "i1a": "手机不用装 App。",
    "i1b": "浏览器打开就能用。",
    "i2": "没有账号，没有云端，没有中转。",
    "i3": "不做遥测。",
    "i4": "历史留在电脑本地。",
    "i5a": "剪贴板不会传到手机。",
    "i5b": "复制粘贴只是在电脑上模拟快捷键。",
    "i6a": "开源。",
    "i6b": "MIT OR Apache-2.0，代码都在 GitHub 上。"
  },
  "download": {
    "h2": "现在就试试。",
    "lead": "免费，开源。装在你的 Mac 或 Windows 电脑上，装好以后用手机扫一下码。",
    "mac": "下载 macOS 版（Apple Silicon 与 Intel）",
    "win": "下载 Windows 版（x64）",
    "fine": "免费 · 最新版 · 开源（MIT / Apache-2.0）",
    "first": "第一次启动会请求辅助功能权限；Windows 还会询问防火墙权限。装好以后打开面板，用手机扫上面的二维码。"
  }
};

export const homeEn: HomeCopy = {
  "hero": {
    "line1": "Your phone is ",
    "line2Before": "your computer's ",
    "line2Hl": "remote",
    "line2After": ".",
    "sub": "Scan the code, lean back in your ergonomic chair, and your phone can type or whisper into your computer's cursor — or act as a trackpad and mouse. An agent works away on the computer while you scroll your phone, watch a show, glance at the progress, and hand over the next line. No app, no account: same Wi-Fi is all it takes."
  },
  "calc": {
    "line1": "A keyboard for this",
    "line2Before": "costs ",
    "price": "$150–230",
    "line2After": ".",
    "body1": "Plenty of new voice keyboards and keypads are being made for AI coding. Take one apart and it's a few keys, a microphone, a ring of status lights, and a push-to-talk button.",
    "body2": "Your phone has all of that. It also has a screen: it shows you which agent is waiting, and which window your sentence will land in.",
    "close": "Before you order one: the phone is already in your hand.",
    "diagramAlt": "Hardware comparison diagram: a few keys, a microphone and a ring of status lights, next to a phone that has all of them plus a screen"
  },
  "bigtype": {
    "h2": "Your coworkers think\nyou're answering a text.",
    "sub": "At your desk, it looks like a quick reply. The next line is already at the cursor."
  },
  "drop": {
    "h2": "Whisper into your phone.",
    "lead": "Use the voice keyboard already on your phone. Hold the phone near your mouth and speak quietly; it gets the words right, because your phone is the closest thing to your mouth. Tap send and the text lands in the app that's focused on your computer.",
    "details": [
      {
        "title": "Check where it will land.",
        "body": "A line above the box names the app and window it will go to. Wrong one? Switch it first."
      },
      {
        "title": "Decide about Enter beforehand.",
        "body": "You can add Enter, or Option / Alt + Enter, after a send. If the text doesn't land, the key is never pressed."
      },
      {
        "title": "Your draft stays put.",
        "body": "Switch themes, change language, refresh by accident: the unsent words are still on the phone."
      },
      {
        "title": "Full screen for long passages.",
        "body": "Expand the box when you have more to say."
      }
    ],
    "alt": "Nightflight drop screen: a line already typed in the composer, with history below"
  },
  "pad": {
    "h2": "Your phone is\na trackpad, too.",
    "lead": "You don't have to get up. Pointer, scroll, zoom, click, drag-select: your thumb can do all of it.",
    "details": [
      {
        "title": "Scrolling keeps up.",
        "body": "It carries momentum, so long documents and pages don't stop halfway."
      },
      {
        "title": "Pinch to zoom, press and drag to select.",
        "body": "Then copy, cancel or paste without reaching for the keyboard."
      },
      {
        "title": "Three-finger swipe.",
        "body": "Spaces and Mission Control on macOS; Task View, Show Desktop and window switching on Windows."
      },
      {
        "title": "No screen mirroring.",
        "body": "It's a remote, not a mirror. Put the scroll wheel on the left or right, whichever you like."
      }
    ],
    "alt": "Nightflight control screen: a scroll wheel lane on the left and a trackpad with a reticle on the right"
  },
  "keys": {
    "h2": "Enter, Esc, Tab: one tap.",
    "lead": "Turn the keys you use into buttons, and save phrases you type all the time. No shortcuts to memorize, no reaching for the keyboard.",
    "details": [
      {
        "title": "A key press goes straight to the computer.",
        "body": "Enter, Esc, Tab, space, backspace, arrows, F1–F12, letters, digits and punctuation, with ⌘ / Ctrl / Option / Shift (plus Win on Windows)."
      },
      {
        "title": "A phrase fills the box. It won't send.",
        "body": "Tap it and the text goes into the composer. Whether and when to send is up to you."
      },
      {
        "title": "Group them, reorder them, edit them.",
        "body": "They live on the computer, so a new phone or a fresh scan keeps them. The mock uses the author's own \"Default\" group order."
      }
    ],
    "alt": "Quick bar illustration: Esc, Tab, Enter, Option+Enter and ⌘N key buttons send straight to the computer, while Continue and Explain this code phrase buttons fill the composer on the right, with a target hint and send button.",
    "quick": {
      "label": "Quick bar",
      "keysLabel": "Keys",
      "keysHint": "Tap once. It goes to the computer.",
      "phrasesLabel": "Phrases",
      "phrasesHint": "Tap once. It fills the box.",
      "phrases": [
        "Continue",
        "Explain this code"
      ],
      "edit": "Edit",
      "composerLabel": "Composer",
      "suffixNone": "None",
      "draft": "Land this line at the cursor."
    }
  },
  "agents": {
    "h2": "See which agent\nis waiting.",
    "lead": "With Herdr on your computer, each agent's state shows up on the phone: needs you, working, done, idle.",
    "details": [
      {
        "title": "Tap once to go there.",
        "body": "The window and pane come to the front. Tap again to maximize or restore."
      },
      {
        "title": "It only lights up when it needs you.",
        "body": "A small dot appears on the tab only when an agent is waiting. Nothing to watch."
      },
      {
        "title": "SSH agents are marked too.",
        "body": "If it's running on another machine, you'll see it. When it's done, open the result from your phone."
      }
    ],
    "note": "No Herdr installed? The tab doesn't show up at all.",
    "alt": "Nightflight Agents tab: waiting, done, working and idle agents in one list"
  },
  "windows": {
    "h2": "Switch windows\nwith one tap.",
    "lead": "Every window on every display and desktop is in one list. Tap one and you're there.",
    "details": [
      {
        "title": "You can see where it is.",
        "body": "Which display and desktop it's on, and which one is in front right now."
      },
      {
        "title": "Pin the ones you use.",
        "body": "They stay at the top; no scrolling around."
      },
      {
        "title": "Tap to bring it forward. Tap again to maximize.",
        "body": "No shortcut to remember."
      }
    ],
    "note": "It reads window information only. No screenshots, no saved titles.",
    "alt": "Nightflight Windows tab: window cards grouped by display, with the current window highlighted"
  },
  "stay": {
    "h2": "What you said\nstays on your computer.",
    "lead": "Every drop is saved in a local history on the computer. Send it again, read it, delete it: your call.",
    "details": [
      {
        "title": "You can see if it arrived.",
        "body": "Delivered or failed, how many milliseconds it took, which device sent it."
      },
      {
        "title": "Failed drops can be resent.",
        "body": "Ones you don't need can be deleted."
      },
      {
        "title": "No account, and no upload.",
        "body": "History stays on this computer."
      }
    ],
    "historyAlt": "Nightflight history screen: delivery status, latency and time for each drop",
    "themesIntroBefore": "Five themes: ",
    "themesNames": "Slip, Nightflight, Courier, Streamline, Type Deck",
    "themesIntroAfter": ". Each comes in Chinese and English, and switching doesn't clear your draft.",
    "themesBody": "You can also make your own. Put a static folder in the data directory and it's a theme; or give the theme prompt to an AI and let it build one.",
    "customCode": "index.html + manifest.json + preview.png"
  },
  "stats": {
    "h2": "It doesn't remember what you said.\nOnly how much you wrote.",
    "lead": "It only counts drops, characters, the hours you write and your streaks. All of it stays on your computer, and none of it includes message text.",
    "details": [
      {
        "title": "Drop rhythm.",
        "body": "A heatmap for the last 3, 6 or 12 months, plus your longest streak."
      },
      {
        "title": "When you usually find it.",
        "body": "A 24-hour chart, with a label you can claim: night owl, early bird, morning type, spontaneous."
      },
      {
        "title": "Small habits.",
        "body": "Busiest day, longest drop, average length, share of late-night drops, top device."
      },
      {
        "title": "Share image.",
        "body": "Turn a stretch of drops into one long image. Totals and the top device name only: no message text."
      }
    ],
    "alt": "Nightflight stats page: heatmap, time-of-day chart and small habits, all aggregated locally"
  },
  "trust": {
    "h2": "No internet.\nJust your Wi-Fi.",
    "lead": "No account, no cloud, no telemetry. Your phone and computer talk to each other on your own network.",
    "link": "Read the source on GitHub →",
    "i1a": "No phone app.",
    "i1b": "Open it in the browser.",
    "i2": "No account, no cloud, no relay.",
    "i3": "No telemetry.",
    "i4": "History lives on your computer.",
    "i5a": "Clipboard never leaves the computer.",
    "i5b": "Copy and paste only simulate shortcuts on the desktop.",
    "i6a": "Open source.",
    "i6b": "MIT OR Apache-2.0, all on GitHub."
  },
  "download": {
    "h2": "Try it now.",
    "lead": "Free and open source. Install it on your Mac or Windows PC, then scan from your phone.",
    "mac": "Download for macOS (Apple Silicon & Intel)",
    "win": "Download for Windows (x64)",
    "fine": "Free · Latest release · Open source (MIT / Apache-2.0)",
    "first": "On first launch it asks for Accessibility access; Windows will also ask about firewall access. Once it's open, scan the code on the panel with your phone."
  }
};

export const HOME = { zh: homeZh, en: homeEn } as const;
