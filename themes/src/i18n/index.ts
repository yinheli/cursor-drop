export type Language = 'zh' | 'en';

export const LANGUAGE_KEY = 'cursordrop.lang';

interface MessageLike {
  status?: string;
  latencyMs?: number | null;
  error?: string | null;
  errorDetail?: string | null;
}

function normalizeLanguage(raw: string | null | undefined): Language | null {
  if (!raw) return null;
  const value = raw.toLowerCase();
  if (value.startsWith('zh')) return 'zh';
  if (value.startsWith('en')) return 'en';
  return null;
}

function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'zh';
  const candidates =
    navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
  for (const candidate of candidates) {
    const normalized = normalizeLanguage(candidate);
    if (normalized) return normalized;
  }
  return 'zh';
}

function readStoredLanguage(): Language | null {
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_KEY));
  } catch {
    return null;
  }
}

let currentLanguage: Language =
  typeof window === 'undefined' ? 'zh' : (readStoredLanguage() ?? detectBrowserLanguage());

export function getLanguage(): Language {
  return currentLanguage;
}

export function setLanguage(language: Language): void {
  currentLanguage = language;
  try {
    window.localStorage.setItem(LANGUAGE_KEY, language);
  } catch {}
}

export interface GateCopy {
  boot: { kicker: string; title: string; desc: string };
  gateOffline: { kicker: string; title: string; desc: string };
  gateHttp: { kicker: string; title: string; desc: string };
  gateReauth: { kicker: string; title: string; desc: string; hint: string };
  gateIdle: { kicker: string; title: string; desc: string; hint: string };
  pairingStarting: { kicker: string; title: string; desc: string };
  pairingPending: { kicker: string; title: string; desc: string; hint: string };
  pairingApproved: { kicker: string; title: string; desc: string };
  pairingDenied: { kicker: string; title: string; desc: string };
  pairingExpired: { kicker: string; title: string; desc: string };
  pairingInvalid: { kicker: string; title: string; desc: string };
  pairingOffline: { kicker: string; title: string; desc: string };
  pairingError: { kicker: string; title: string; desc: string };
  actions: {
    retry: string;
    reload: string;
    retryPair: string;
    tryAgain: string;
  };
}

export const gateCopy: Record<Language, GateCopy> = {
  zh: {
    boot: {
      kicker: '连接中',
      title: '正在连接电脑…',
      desc: '正在检查这台设备的连接状态。',
    },
    gateOffline: {
      kicker: '连接失败',
      title: '连接不上电脑',
      desc: '请确认手机和电脑在同一个 Wi-Fi，并且电脑上的落字正在运行。',
    },
    gateHttp: {
      kicker: '连接失败',
      title: '电脑返回了异常响应',
      desc: '服务暂时不可用，请稍后重试。',
    },
    gateReauth: {
      kicker: '需要重新配对',
      title: '这台设备需要重新授权',
      desc: '授权已失效或在电脑上被移除。请用手机相机扫描电脑面板上的当前二维码。',
      hint: '扫码后页面会自动刷新并再次请求确认。',
    },
    gateIdle: {
      kicker: '未配对',
      title: '扫描电脑上的二维码',
      desc: '在电脑上打开落字面板，用手机相机扫描面板上的当前二维码。扫码后回到这里，等待电脑确认。',
      hint: '配对凭据只保存在这台手机和电脑上。',
    },
    pairingStarting: {
      kicker: '连接中',
      title: '正在向电脑发起连接请求…',
      desc: '请稍候。',
    },
    pairingPending: {
      kicker: '等待确认',
      title: '等待在电脑上确认',
      desc: '已向电脑发送连接请求，请在电脑面板点「允许」。',
      hint: '允许后会自动进入，无需刷新页面。',
    },
    pairingApproved: {
      kicker: '已允许',
      title: '已获电脑允许',
      desc: '正在进入输入板…',
    },
    pairingDenied: {
      kicker: '已拒绝',
      title: '电脑拒绝了这次连接',
      desc: '可以在电脑面板重新允许后再发起请求；每次连接都需要在电脑上确认。',
    },
    pairingExpired: {
      kicker: '已过期',
      title: '连接请求已过期',
      desc: '请求未在电脑上及时确认。请再发起一次；如果仍然过期，请重新扫描电脑面板上的当前二维码。',
    },
    pairingInvalid: {
      kicker: '配对码无效',
      title: '配对码已失效',
      desc: '这台电脑不再接受当前的配对码。请用手机相机扫描电脑面板上的当前二维码。',
    },
    pairingOffline: {
      kicker: '连接中断',
      title: '连接不上电脑',
      desc: '请确认手机和电脑在同一个 Wi-Fi，并且电脑上的落字正在运行。',
    },
    pairingError: {
      kicker: '连接失败',
      title: '无法发起连接请求',
      desc: '电脑上的服务暂时不可用，请稍后重试。',
    },
    actions: {
      retry: '重试',
      reload: '重新检查',
      retryPair: '重新发起请求',
      tryAgain: '再试一次',
    },
  },
  en: {
    boot: {
      kicker: 'Connecting',
      title: 'Connecting to computer…',
      desc: 'Checking this device’s connection status.',
    },
    gateOffline: {
      kicker: 'Connection failed',
      title: 'Cannot reach the computer',
      desc: 'Make sure the phone and computer are on the same Wi-Fi and Cursor Drop is running on the computer.',
    },
    gateHttp: {
      kicker: 'Connection failed',
      title: 'The computer returned an unexpected response',
      desc: 'Service temporarily unavailable. Please try again shortly.',
    },
    gateReauth: {
      kicker: 'Pair again',
      title: 'This device needs authorization again',
      desc: 'Authorization expired or was removed on the computer. Scan the current QR code on the computer panel with your phone camera.',
      hint: 'After scanning, the page refreshes and asks for confirmation again.',
    },
    gateIdle: {
      kicker: 'Not paired',
      title: 'Scan the QR code on the computer',
      desc: 'Open Cursor Drop on the computer and scan the current QR code on the panel with your phone camera, then wait for confirmation.',
      hint: 'Pairing credentials stay only on this phone and computer.',
    },
    pairingStarting: {
      kicker: 'Connecting',
      title: 'Sending a connection request to the computer…',
      desc: 'Please wait.',
    },
    pairingPending: {
      kicker: 'Waiting for confirmation',
      title: 'Waiting for confirmation on the computer',
      desc: 'Request sent. Tap “Allow” on the computer panel.',
      hint: 'You will enter automatically after approval; no refresh needed.',
    },
    pairingApproved: {
      kicker: 'Allowed',
      title: 'Allowed by the computer',
      desc: 'Opening the input panel…',
    },
    pairingDenied: {
      kicker: 'Denied',
      title: 'The computer denied this connection',
      desc: 'Allow it again on the computer panel and send a new request; every connection must be confirmed on the computer.',
    },
    pairingExpired: {
      kicker: 'Expired',
      title: 'The connection request expired',
      desc: 'The request was not confirmed in time. Send another one; if it still expires, scan the current QR code on the computer panel again.',
    },
    pairingInvalid: {
      kicker: 'Invalid pairing code',
      title: 'The pairing code has expired',
      desc: 'This computer no longer accepts the current pairing code. Scan the current QR code on the computer panel with your phone camera.',
    },
    pairingOffline: {
      kicker: 'Connection interrupted',
      title: 'Cannot reach the computer',
      desc: 'Make sure the phone and computer are on the same Wi-Fi and Cursor Drop is running on the computer.',
    },
    pairingError: {
      kicker: 'Connection failed',
      title: 'Could not send the connection request',
      desc: 'The computer service is temporarily unavailable. Please try again shortly.',
    },
    actions: {
      retry: 'Retry',
      reload: 'Check again',
      retryPair: 'Send request again',
      tryAgain: 'Try again',
    },
  },
};

export interface UiMessages {
  skipToInput: string;
  charUnit: string;
  topbar: {
    settingsAria: string;
  };
  settings: {
    kicker: string;
    title: string;
    closeAria: string;
    desc: string;
    controlTitle: string;
    controlHint: string;
    controlGroupAria: string;
    wheelLeft: string;
    wheelRight: string;
  };
  suffix: {
    groupAria: string;
    none: string;
    noneTitle: string;
    enterTitle: string;
    altEnterTitle: string;
  };
  composer: {
    zoomGroupAria: string;
    zoomIn: string;
    zoomOut: string;
  };
  target: {
    aria: string;
    openAria: string;
    closeAria: string;
    unknown: string;
  };
  quickbar: {
    toolbarAria: string;
    edit: string;
    editTitle: string;
    keyTitle(combo: string): string;
    keySent(combo: string): string;
    storageError: string;
    loadError: string;
  };
  quickEditor: {
    kicker: string;
    title: string;
    closeAria: string;
    desc: string;
    loading: string;
    secProfiles: string;
    newProfile: string;
    renameProfile: string;
    deleteProfile: string;
    switchProfileAria(name: string): string;
    renameProfileTitle: string;
    profileNameField: string;
    profileNamePh: string;
    profileLimitReached: string;
    lastProfileHint: string;
    deleteProfileConfirmTitle: string;
    deleteProfileConfirmDesc(name: string): string;
    secKeys: string;
    secKeysHint: string;
    secTemplates: string;
    secTemplatesHint: string;
    emptyKeys: string;
    emptyTemplates: string;
    addKey: string;
    addTemplate: string;
    reset: string;
    dragHandleAria(label: string): string;
    editRowAria(label: string): string;
    deleteRowAria(label: string): string;
    deleteConfirmTitle: string;
    deleteConfirmDesc(label: string): string;
    resetConfirmTitle: string;
    resetConfirmDesc: string;
    resetConfirmConfirm: string;
    limitReached: string;
    newKeyTitle: string;
    editKeyTitle: string;
    newTemplateTitle: string;
    editTemplateTitle: string;
    backAria: string;
    save: string;
    templateLabelField: string;
    templateLabelPh: string;
    contentField: string;
    contentPh: string;
    templateHint: string;
    keyLabelField: string;
    keyLabelPh: string;
    modifierCap: string;
    keyCap: string;
    spaceName: string;
    previewCap: string;
    previewEmpty: string;
  };
  keyboard: {
    title: string;
    closeAria: string;
    openAria: string;
    openTitle: string;
    platformAria: string;
    trayAria: string;
    groupsAria: string;
    arrowsAria: string;
    switchGroupAria(name: string): string;
    edit: string;
    editTitle: string;
    trayEmpty: string;
    echoRecent: string;
    echoIdle: string;
    echoPending: string;
    echoHeld(label: string): string;
    echoError: string;
    layerToSymbolsAria: string;
    layerToLettersAria: string;
    send: string;
    clear: string;
    sendCharAria(label: string): string;
    modifierAria(name: string): string;
    modifierTitle(name: string): string;
    keys: {
      esc: string;
      tab: string;
      caps: string;
      backspace: string;
      enter: string;
      space: string;
      up: string;
      down: string;
      left: string;
      right: string;
    };
  };
  gate: {
    deviceLabel: string;
    fallbackDevice: string;
  };
  sound: {
    kicker: string;
    title: string;
    switchLabel: string;
    switchState(on: boolean): string;
    switchAria: string;
    volume: string;
    softest: string;
    clear: string;
    preview: string;
    previewOff: string;
    foot: string;
  };
  themeDialog: {
    kicker: string;
    title: string;
    desc: string;
    foot: string;
    groupAria: string;
    unauthorized: string;
    loading: string;
    empty: string;
    retry: string;
    current: string;
    custom: string;
    applying: string;
    selectionError(code: string): string;
    listError(code: string): string;
  };
  language: {
    title: string;
    hint: string;
    groupAria: string;
    quickSwitch: string;
  };
  latencyTest: {
    title: string;
    start: string;
    running: string;
    retest: string;
    http: string;
    websocket: string;
    average: string;
    median: string;
    p95: string;
    best: string;
    worst: string;
    stdDev: string;
    qualityLabel: string;
    qualityInfoAria: string;
    quality: {
      smooth: string;
      good: string;
      laggy: string;
      poor: string;
      unknown: string;
    };
    qualityHint: {
      smooth: string;
      good: string;
      laggy: string;
      poor: string;
      unknown: string;
    };
    error(reason: string): string;
  };
  control: {
    tabsAria: string;
    historyTab: string;
    controlTab: string;
    wheelAria: string;
    wheelUpAria: string;
    wheelDownAria: string;
    wheelLaneAria: string;
    padAria: string;
    selectionGroupAria: string;
    copy: string;
    copyAria: string;
    cancelSelection: string;
    cancelSelectionAria: string;
    paste: string;
    pasteAria: string;
  };
  agents: {
    tab: string;
    tabAria: string;
    tabAlertAria: string;
    tabsAria: string;
    title: string;
    empty: string;
    ungrouped: string;
    sortAria: string;
    sortPriority: string;
    sortSpace: string;
    statusBlocked: string;
    statusWorking: string;
    statusDone: string;
    statusIdle: string;
    statusUnknown: string;
    current: string;
    ageNow: string;
    zoomed: string;
    copyArmed: string;
    copied: string;
    copiedAnnounce: string;
    copyFailed: string;
    copyAction: string;
    copyActionAria(name: string): string;
    zoomAction: string;
    zoomActionAria(name: string): string;
    copyLine(label: string, details: string, id: string): string;
    cardAria(
      space: string,
      detail: string,
      status: string,
      age: string,
      current: boolean,
      background?: boolean,
    ): string;
  };
  windows: {
    tab: string;
    tabsAria: string;
    tabsAriaNoAgents: string;
    title: string;
    hint: string;
    pinned: string;
    current: string;
    zoomed: string;
    empty: string;
    locked: string;
    permissionMissing: string;
    unsupported: string;
    cardAria(
      title: string,
      app: string,
      location: string,
      current: boolean,
      pinned: boolean,
      zoomed: boolean,
    ): string;
  };
  history: {
    loadingMore: string;
    loadOlder: string;
    reload: string;
    deleteTitle: string;
    deleteDesc: string;
    deleteCancel: string;
    deleteConfirm: string;
    deleteCloseAria: string;
    deleteFailed: string;
    viewerAria: string;
    viewerClose: string;
    viewerCopy: string;
    viewerCopied: string;
    viewerCopyFailed: string;
  };
  stats: {
    entry: string;
    entryAria: string;
    title: string;
    backAria: string;
    shareAria: string;
    loading: string;
    errorOffline: string;
    errorHttp: string;
    retry: string;
    rangeAria: string;
    scopeLabel: string;
    togetherLine(days: number, since: string): string;
    rhythmTitle: string;
    legendLess: string;
    legendMore: string;
    weekdays: [string, string, string];
    heatAria(label: string): string;
    readoutDefault(longest: number, current: number): string;
    readoutDay(dateLabel: string, count: number, chars: number): string;
    readoutNone(dateLabel: string): string;
    totals: { messages: string; chars: string; activeDays: string };
    allTimeLine(messages: string, chars: string): string;
    literaryAria: string;
    hoursTitle: string;
    hoursMeta: string;
    hoursAria: string;
    hoursAxis: [string, string, string, string, string];
    hoursBarAria(hour: number, count: number): string;
    hourPeakNote(hour: number, count: number, persona: string): string;
    hourNote(hour: number, count: number): string;
    personas: { nightOwl: string; earlyBird: string; morning: string; casual: string };
    habitsTitle: string;
    habits: {
      bestDay: string;
      bestDayValue(dateLabel: string, count: number): string;
      longest: string;
      longestValue(chars: number): string;
      average: string;
      averageValue(chars: number): string;
      night: string;
      nightValue(percent: number): string;
      device: string;
      emptyValue: string;
    };
    careKicker: string;
    care: {
      heavy: { line: string; sub: string };
      night: { line: string; sub: string };
      steady: { line: string; sub: string };
    };
    share: {
      title: string;
      closeAria: string;
      save: string;
      note: string;
      imageAlt: string;
      fileName: string;
      failed: string;
      footerTagline: string;
    };
  };
}

export function formatCount(value: number): string {
  return String(Math.max(0, Math.round(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export const ui: Record<Language, UiMessages> = {
  zh: {
    skipToInput: '跳到输入框',
    charUnit: '字',
    topbar: {
      settingsAria: '打开设置',
    },
    settings: {
      kicker: '本机',
      title: '设置',
      closeAria: '关闭设置',
      desc: '声音、主题、控制页布局和界面语言都在这里调整。',
      controlTitle: '控制页布局',
      controlHint: '默认滚轮在左',
      controlGroupAria: '控制页滚轮位置',
      wheelLeft: '滚轮在左',
      wheelRight: '滚轮在右',
    },
    suffix: {
      groupAria: '发送后附加的按键',
      none: '无',
      noneTitle: '只发送文字',
      enterTitle: '发送文字后按回车',
      altEnterTitle: '发送文字后按 Option/Alt+回车',
    },
    composer: {
      zoomGroupAria: '编辑区大小',
      zoomIn: '放大编辑',
      zoomOut: '收起编辑',
    },
    target: {
      aria: '发送目标',
      openAria: '展开目标详情',
      closeAria: '收起目标详情',
      unknown: '目标未知',
    },
    quickbar: {
      toolbarAria: '快捷条：按键会直接发到电脑，模板会填入输入框',
      edit: '编辑',
      editTitle: '编辑快捷条',
      keyTitle: (combo) => '直接向电脑发送 ' + combo,
      keySent: (combo) => '已向电脑发送 ' + combo,
      storageError: '无法保存快捷条到电脑，请重试',
      loadError: '无法从电脑读取快捷条，请检查连接后重试',
    },
    quickEditor: {
      kicker: '快捷条',
      title: '编辑快捷条',
      closeAria: '关闭快捷条编辑',
      desc: '组合键点了直接发给电脑，模板点了填入输入框。点一项编辑，拖住前面的把手调整顺序。',
      loading: '正在读取快捷条…',
      secProfiles: '分组',
      newProfile: '＋ 新建分组',
      renameProfile: '重命名',
      deleteProfile: '删除分组',
      switchProfileAria: (name) => '切换到分组 ' + name,
      renameProfileTitle: '重命名分组',
      profileNameField: '分组名称',
      profileNamePh: '例如 编程 / 日常',
      profileLimitReached: '最多 20 个分组',
      lastProfileHint: '至少保留一个分组',
      deleteProfileConfirmTitle: '删除这个分组？',
      deleteProfileConfirmDesc: (name) => '「' + name + '」及其中的快捷按钮会被删除，无法恢复。',
      secKeys: '组合键',
      secKeysHint: '点了直接发给电脑',
      secTemplates: '模板',
      secTemplatesHint: '点了填入输入框',
      emptyKeys: '还没有组合键。',
      emptyTemplates: '还没有模板。',
      addKey: '＋ 新建组合键',
      addTemplate: '＋ 新建模板',
      reset: '恢复当前分组为默认快捷条',
      dragHandleAria: (label) => '拖拽排序：' + label + '，也可按上下方向键',
      editRowAria: (label) => '编辑 ' + label,
      deleteRowAria: (label) => '删除 ' + label,
      deleteConfirmTitle: '删除这个快捷按钮？',
      deleteConfirmDesc: (label) => '「' + label + '」删除后无法恢复。',
      resetConfirmTitle: '恢复当前分组的默认快捷条？',
      resetConfirmDesc: '当前分组自定义的组合键和模板会被清空，无法恢复。',
      resetConfirmConfirm: '恢复默认',
      limitReached: '最多 100 个快捷按钮',
      newKeyTitle: '新建组合键',
      editKeyTitle: '编辑组合键',
      newTemplateTitle: '新建模板',
      editTemplateTitle: '编辑模板',
      backAria: '返回快捷条列表',
      save: '保存',
      templateLabelField: '按钮文字',
      templateLabelPh: '例如 /review 或 继续',
      contentField: '填入内容',
      contentPh: '点一下后填入输入框的文字',
      templateHint: '点这个按钮时，上面的内容会追加进输入框，不会自动发送。',
      keyLabelField: '按钮文字（可选）',
      keyLabelPh: '例如 新建 Thread',
      modifierCap: '修饰键',
      keyCap: '按键',
      spaceName: '空格',
      previewCap: '将发送',
      previewEmpty: '先选一个按键',
    },
    keyboard: {
      title: '遥控键盘',
      closeAria: '收起键盘',
      openAria: '打开遥控键盘',
      openTitle: '打开遥控键盘',
      platformAria: '主机平台',
      trayAria: '快捷动作托盘',
      groupsAria: '快捷分组',
      arrowsAria: '方向键',
      switchGroupAria: (name) => '切换到分组 ' + name,
      edit: '编辑',
      editTitle: '编辑快捷条',
      trayEmpty: '这个分组还没有快捷按钮，点右侧「编辑」添加。',
      echoRecent: '最近发送',
      echoIdle: '等待按键',
      echoPending: '待发送组合键',
      echoHeld: (label) => '已按住 ' + label,
      echoError: '发送失败',
      layerToSymbolsAria: '切换到数字和符号',
      layerToLettersAria: '切换回字母键盘',
      send: '发送',
      clear: '清除',
      sendCharAria: (label) => '发送 ' + label,
      modifierAria: (name) => name + ' 修饰键',
      modifierTitle: (name) => name + '：点一下锁定，再点取消',
      keys: {
        esc: 'Esc',
        tab: 'Tab',
        caps: '大写锁定',
        backspace: '退格',
        enter: '回车',
        space: '空格',
        up: '上箭头',
        down: '下箭头',
        left: '左箭头',
        right: '右箭头',
      },
    },
    gate: {
      deviceLabel: '这台设备',
      fallbackDevice: '手机浏览器',
    },
    sound: {
      kicker: '声音',
      title: '操作音效',
      switchLabel: '提示音',
      switchState: (on) => (on ? '已开启' : '已关闭'),
      switchAria: '操作音效',
      volume: '音量',
      softest: '极轻',
      clear: '清楚',
      preview: '试听送达音',
      previewOff: '音效已关闭',
      foot: '默认开启。你的选择会保存在这台设备上。',
    },
    themeDialog: {
      kicker: '外观',
      title: '手机端主题',
      desc: '点选即应用，主题会同步保存在电脑上。',
      foot: '切换后重载主题；草稿保留，无需重新扫码。',
      groupAria: '可用主题',
      unauthorized: '配对连接电脑后即可切换主题。',
      loading: '正在读取主题列表…',
      empty: '暂无可用主题',
      retry: '重试',
      current: '当前',
      custom: '自定义',
      applying: '正在应用…',
      selectionError: (code) => {
        if (code === 'network') return '切换失败：连接不上电脑，请检查同一局域网后重试';
        if (code === 'unauthorized') return '授权已失效，请重新配对后再切换主题';
        if (code === 'invalid_theme') return '这个主题已不可用，请关闭后重新打开主题列表';
        if (code === 'server') return '电脑返回了异常响应，请重试';
        return '切换主题失败，请重试';
      },
      listError: (code) => {
        if (code === 'network') return '连接不上电脑，请检查同一局域网后重试';
        if (code === 'unauthorized') return '授权已失效，请重新配对';
        return '读取主题列表失败，请重试';
      },
    },
    language: {
      title: '界面语言',
      hint: '保存在这台设备上',
      groupAria: '界面语言',
      quickSwitch: '切换到英文',
    },
    latencyTest: {
      title: '延迟测试',
      start: '开始测试',
      running: '正在测试…',
      retest: '重新测试',
      http: '请求通道',
      websocket: '控制通道',
      average: '平均',
      median: '中位数',
      p95: 'P95',
      best: '最好',
      worst: '最坏',
      stdDev: '标准差',
      qualityLabel: '网络质量',
      qualityInfoAria: '查看网络质量说明',
      quality: {
        smooth: '流畅',
        good: '基本流畅',
        laggy: '偶有卡顿',
        poor: '明显卡顿',
        unknown: '无法评估',
      },
      qualityHint: {
        smooth: '控制跟手，几乎感觉不到延迟',
        good: '延迟轻微，正常操作可用',
        laggy: '延迟或波动明显，精细操作会吃力',
        poor: '控制明显滞后，建议靠近路由器或换 5 GHz 网络',
        unknown: '控制通道未测完，暂时无法评估网络质量',
      },
      error: (reason) => {
        if (reason === 'unauthorized') return '授权已失效，请重新配对后再试';
        if (reason === 'network') return '连接中断，请确认手机和电脑在同一 Wi-Fi';
        if (reason === 'timeout') return '等待电脑响应超时，请重试';
        if (reason === 'server') return '电脑返回了异常响应，请重试';
        return '测速失败，请重试';
      },
    },
    control: {
      tabsAria: '历史消息与控制',
      historyTab: '历史消息',
      controlTab: '控制',
      wheelAria: '鼠标滚轮',
      wheelUpAria: '向上滚动一格',
      wheelDownAria: '向下滚动一格',
      wheelLaneAria: '滚轮区域，上下滑动',
      padAria:
        '触控板，用一根手指滑动移动电脑指针，轻点左键，两指轻点右键，长按后拖动可按住左键拖选',
      selectionGroupAria: '选区操作',
      copy: '复制',
      copyAria: '复制到电脑剪贴板',
      cancelSelection: '取消',
      cancelSelectionAria: '松开左键并退出拖选',
      paste: '粘贴',
      pasteAria: '粘贴电脑剪贴板内容',
    },
    agents: {
      tab: 'Agents',
      tabAria: 'Agents',
      tabAlertAria: 'Agents，有 Agent 等你处理',
      tabsAria: '历史消息、控制与 Agents',
      title: 'Agents',
      empty: '没有正在运行的 Agent。',
      ungrouped: '未分组',
      sortAria: '排序方式',
      sortPriority: '优先级',
      sortSpace: '按 Space 分组',
      statusBlocked: '等你处理',
      statusWorking: '工作中',
      statusDone: '已完成',
      statusIdle: '空闲',
      statusUnknown: '未知状态',
      current: '当前',
      ageNow: '刚刚',
      zoomed: '已最大化',
      copyArmed: '松手复制',
      copied: '已复制',
      copiedAnnounce: '已复制 Agent 信息',
      copyFailed: '复制失败，请检查浏览器剪贴板权限',
      copyAction: '复制 Agent 信息',
      copyActionAria: (name) => `复制 ${name} 的 Agent 信息`,
      zoomAction: '最大化或还原 Pane',
      zoomActionAria: (name) => `最大化或还原 ${name} 的 Pane`,
      copyLine: (label, details, id) =>
        `[${label}] ${details}。发消息：\`hc send ${id} "<消息>"\`；查看输出：\`hc read ${id}\`。`,
      cardAria: (space, detail, status, age, current, background) =>
        [
          space,
          detail,
          status,
          age,
          current ? (background ? '当前对焦（后台）' : '当前对焦') : '',
        ]
          .filter(Boolean)
          .join('，'),
    },
    windows: {
      tab: '窗口',
      tabsAria: '历史消息、控制、窗口与 Agents',
      tabsAriaNoAgents: '历史消息、控制与窗口',
      title: '窗口',
      hint: '长按卡片固定窗口',
      pinned: '已固定',
      current: '当前',
      zoomed: '已放大',
      empty: '没有打开的窗口。',
      locked: '电脑已锁屏，解锁后恢复窗口列表。',
      permissionMissing: '需要辅助功能权限才能列出窗口，请在电脑端开启后重试。',
      unsupported: '当前平台暂不支持窗口切换。',
      cardAria: (title, app, location, current, pinned, zoomed) =>
        [
          title || app,
          app,
          location,
          current ? '当前窗口' : '',
          pinned ? '已固定' : '',
          zoomed ? '已放大' : '',
        ]
          .filter(Boolean)
          .join('，'),
    },
    history: {
      loadingMore: '正在加载…',
      loadOlder: '加载更早',
      reload: '重新载入',
      deleteTitle: '删除这条消息？',
      deleteDesc: '删除后无法恢复，其它设备刷新后也会消失。',
      deleteCancel: '取消',
      deleteConfirm: '删除',
      deleteCloseAria: '关闭删除确认',
      deleteFailed: '删除失败，请重试',
      viewerAria: '消息全文',
      viewerClose: '关闭',
      viewerCopy: '复制',
      viewerCopied: '已复制',
      viewerCopyFailed: '复制失败',
    },
    stats: {
      entry: '统计',
      entryAria: '打开落字统计',
      title: '统计',
      backAria: '返回落字',
      shareAria: '生成分享长图',
      loading: '正在整理落字记录…',
      errorOffline: '连接不上电脑，读取统计失败',
      errorHttp: '读取统计失败，请稍后重试',
      retry: '重试',
      rangeAria: '统计范围',
      scopeLabel: '统计范围',
      togetherLine: (days, since) => `一起走过 ${formatCount(days)} 天 · 自 ${since}`,
      rhythmTitle: '落字节奏',
      legendLess: '少',
      legendMore: '多',
      weekdays: ['一', '三', '五'],
      heatAria: (label) => `${label}每日落字热力图`,
      readoutDefault: (longest, current) =>
        `最长连续 ${formatCount(longest)} 天 · 当前连续 ${formatCount(current)} 天`,
      readoutDay: (dateLabel, count, chars) =>
        `${dateLabel} · ${formatCount(count)} 条 · ${formatCount(chars)} 字`,
      readoutNone: (dateLabel) => `${dateLabel} · 没有落字`,
      totals: { messages: '条落字', chars: '字落下', activeDays: '个活跃日' },
      allTimeLine: (messages, chars) => `累计 ${messages} 条 · ${chars} 字`,
      literaryAria: '查看这段字数的文学比喻',
      hoursTitle: '你常在几点找它',
      hoursMeta: '24 小时',
      hoursAria: '一天 24 小时落字分布',
      hoursAxis: ['0 点', '6', '12', '18', '23 点'],
      hoursBarAria: (hour, count) => `${hour} 点，${count} 条`,
      hourPeakNote: (hour, count, persona) => `${hour} 点是你最常找它的时间，共 ${count} 条 · ${persona}`,
      hourNote: (hour, count) => `${hour} 点 · ${count} 条`,
      personas: { nightOwl: '夜猫子', earlyBird: '早起鸟', morning: '上午派', casual: '顺手就落' },
      habitsTitle: '一些小习惯',
      habits: {
        bestDay: '最忙的一天',
        bestDayValue: (dateLabel, count) => `${dateLabel} · ${formatCount(count)} 条`,
        longest: '最长的一条',
        longestValue: (chars) => `${formatCount(chars)} 字`,
        average: '平均每条',
        averageValue: (chars) => `${formatCount(chars)} 字`,
        night: '深夜落字',
        nightValue: (percent) => `${formatCount(percent)}% · 23 点–5 点`,
        device: '常用设备',
        emptyValue: '—',
      },
      careKicker: '写给你',
      care: {
        heavy: {
          line: '你和夜晚见面的次数有点多呀。',
          sub: '今晚试着早点收工吧，字明天还在。',
        },
        night: {
          line: '夜里也落过字，辛苦了。',
          sub: '记得把觉补回来，别总跟月亮较劲。',
        },
        steady: {
          line: '作息稳稳的，挺好。',
          sub: '白天的落字也很踏实，保持现在这样就好。',
        },
      },
      share: {
        title: '分享长图',
        closeAria: '关闭分享长图',
        save: '保存长图',
        note: '只包含本机统计信息（含常用设备名称），不含任何消息内容；如果浏览器没有开始下载，长按图片保存。',
        imageAlt: '落字统计长图，包含落字节奏、累计数据、时段分布、小习惯和一句写给你的提醒',
        fileName: 'cursor-drop-stats',
        failed: '生成分享长图失败，请重试',
        footerTagline: '把手机里的句子，递到电脑的光标上',
      },
    },
  },
  en: {
    skipToInput: 'Skip to input',
    charUnit: 'chars',
    topbar: {
      settingsAria: 'Open settings',
    },
    settings: {
      kicker: 'This device',
      title: 'Settings',
      closeAria: 'Close settings',
      desc: 'Sound, theme, control layout, and language live here.',
      controlTitle: 'Control layout',
      controlHint: 'Wheel on the left by default',
      controlGroupAria: 'Control wheel side',
      wheelLeft: 'Wheel left',
      wheelRight: 'Wheel right',
    },
    suffix: {
      groupAria: 'Key sent after the text',
      none: 'None',
      noneTitle: 'Text only',
      enterTitle: 'Press Enter after sending',
      altEnterTitle: 'Press Option+Enter after sending (Alt+Enter on Windows)',
    },
    composer: {
      zoomGroupAria: 'Editor size',
      zoomIn: 'Expand editor',
      zoomOut: 'Collapse editor',
    },
    target: {
      aria: 'Send target',
      openAria: 'Show target details',
      closeAria: 'Hide target details',
      unknown: 'Target unknown',
    },
    quickbar: {
      toolbarAria: 'Quick bar: keys go straight to the computer, templates fill the input',
      edit: 'Edit',
      editTitle: 'Edit quick bar',
      keyTitle: (combo) => 'Send ' + combo + ' to the computer',
      keySent: (combo) => 'Sent ' + combo + ' to the computer',
      storageError: 'Could not save the quick bar to the computer. Please try again.',
      loadError: 'Could not load the quick bar from the computer. Check the connection and try again.',
    },
    quickEditor: {
      kicker: 'Quick bar',
      title: 'Edit quick bar',
      closeAria: 'Close quick bar editor',
      desc: 'Key combos go straight to the computer; templates fill the input. Tap an item to edit, drag the handle to reorder.',
      loading: 'Loading quick bar…',
      secProfiles: 'Groups',
      newProfile: '＋ New group',
      renameProfile: 'Rename',
      deleteProfile: 'Delete group',
      switchProfileAria: (name) => 'Switch to group ' + name,
      renameProfileTitle: 'Rename group',
      profileNameField: 'Group name',
      profileNamePh: 'e.g. Coding / Daily',
      profileLimitReached: 'Up to 20 groups',
      lastProfileHint: 'At least one group is required',
      deleteProfileConfirmTitle: 'Delete this group?',
      deleteProfileConfirmDesc: (name) => '“' + name + '” and its quick actions will be removed permanently.',
      secKeys: 'Key combos',
      secKeysHint: 'Tap to send to the computer',
      secTemplates: 'Templates',
      secTemplatesHint: 'Tap to fill the input',
      emptyKeys: 'No key combos yet.',
      emptyTemplates: 'No templates yet.',
      addKey: '＋ New key combo',
      addTemplate: '＋ New template',
      reset: 'Reset this group to defaults',
      dragHandleAria: (label) => 'Reorder ' + label + '; drag or press Up/Down arrows',
      editRowAria: (label) => 'Edit ' + label,
      deleteRowAria: (label) => 'Delete ' + label,
      deleteConfirmTitle: 'Delete this quick action?',
      deleteConfirmDesc: (label) => '“' + label + '” will be permanently removed.',
      resetConfirmTitle: 'Reset this group to defaults?',
      resetConfirmDesc: 'Custom key combos and templates in this group will be removed permanently.',
      resetConfirmConfirm: 'Reset',
      limitReached: 'Up to 100 quick actions',
      newKeyTitle: 'New key combo',
      editKeyTitle: 'Edit key combo',
      newTemplateTitle: 'New template',
      editTemplateTitle: 'Edit template',
      backAria: 'Back to quick bar list',
      save: 'Save',
      templateLabelField: 'Button label',
      templateLabelPh: 'e.g. /review or Continue',
      contentField: 'Text to insert',
      contentPh: 'Text appended to the input when tapped',
      templateHint: 'Tapping appends this text to the input — it is not sent automatically.',
      keyLabelField: 'Button label (optional)',
      keyLabelPh: 'e.g. New thread',
      modifierCap: 'Modifiers',
      keyCap: 'Key',
      spaceName: 'Space',
      previewCap: 'Will send',
      previewEmpty: 'Pick a key first',
    },
    keyboard: {
      title: 'Remote keyboard',
      closeAria: 'Hide keyboard',
      openAria: 'Open remote keyboard',
      openTitle: 'Open remote keyboard',
      platformAria: 'Host platform',
      trayAria: 'Quick actions tray',
      groupsAria: 'Quick groups',
      arrowsAria: 'Arrow keys',
      switchGroupAria: (name) => 'Switch to group ' + name,
      edit: 'Edit',
      editTitle: 'Edit quick bar',
      trayEmpty: 'No quick actions in this group. Tap Edit to add some.',
      echoRecent: 'Last sent',
      echoIdle: 'Waiting for a key',
      echoPending: 'Pending chord',
      echoHeld: (label) => 'Held ' + label,
      echoError: 'Send failed',
      layerToSymbolsAria: 'Switch to numbers and symbols',
      layerToLettersAria: 'Switch back to letters',
      send: 'Send',
      clear: 'Clear',
      sendCharAria: (label) => 'Send ' + label,
      modifierAria: (name) => name + ' modifier',
      modifierTitle: (name) => name + ': tap to latch, tap again to release',
      keys: {
        esc: 'Esc',
        tab: 'Tab',
        caps: 'Caps lock',
        backspace: 'Backspace',
        enter: 'Enter',
        space: 'Space',
        up: 'Up arrow',
        down: 'Down arrow',
        left: 'Left arrow',
        right: 'Right arrow',
      },
    },
    gate: {
      deviceLabel: 'This device',
      fallbackDevice: 'Mobile browser',
    },
    sound: {
      kicker: 'Sound',
      title: 'Sound effects',
      switchLabel: 'Cues',
      switchState: (on) => (on ? 'On' : 'Off'),
      switchAria: 'Sound effects',
      volume: 'Volume',
      softest: 'Softest',
      clear: 'Clear',
      preview: 'Preview delivered sound',
      previewOff: 'Sound is off',
      foot: 'On by default. Your choice is saved on this device.',
    },
    themeDialog: {
      kicker: 'Appearance',
      title: 'Phone theme',
      desc: 'Select to apply; the theme is synced to your computer.',
      foot: 'Switching reloads the theme; your draft is kept and no re-scan is needed.',
      groupAria: 'Available themes',
      unauthorized: 'Pair with your computer to switch themes.',
      loading: 'Loading themes…',
      empty: 'No themes available',
      retry: 'Retry',
      current: 'Current',
      custom: 'Custom',
      applying: 'Applying…',
      selectionError: (code) => {
        if (code === 'network') return 'Switch failed: cannot reach the computer. Check the local network and try again.';
        if (code === 'unauthorized') return 'Authorization expired. Pair again before switching themes.';
        if (code === 'invalid_theme') return 'This theme is no longer available. Close and reopen the theme list.';
        if (code === 'server') return 'The computer returned an unexpected response. Please try again.';
        return 'Failed to switch theme. Please try again.';
      },
      listError: (code) => {
        if (code === 'network') return 'Cannot reach the computer. Check the local network and try again.';
        if (code === 'unauthorized') return 'Authorization expired. Please pair again.';
        return 'Failed to load themes. Please try again.';
      },
    },
    language: {
      title: 'Language',
      hint: 'Saved on this device',
      groupAria: 'Interface language',
      quickSwitch: 'Switch to Chinese',
    },
    latencyTest: {
      title: 'Latency test',
      start: 'Start test',
      running: 'Testing…',
      retest: 'Retest',
      http: 'Request channel',
      websocket: 'Control channel',
      average: 'Avg',
      median: 'P50',
      p95: 'P95',
      best: 'Best',
      worst: 'Worst',
      stdDev: 'SD',
      qualityLabel: 'Network quality',
      qualityInfoAria: 'Show network quality details',
      quality: {
        smooth: 'Smooth',
        good: 'Mostly smooth',
        laggy: 'Occasional lag',
        poor: 'Noticeable lag',
        unknown: 'Unable to rate',
      },
      qualityHint: {
        smooth: 'Control follows immediately with almost no noticeable delay',
        good: 'Slight delay; normal use feels fine',
        laggy: 'Noticeable delay or jitter; precise control feels sluggish',
        poor: 'Control lags clearly; move closer to the router or switch to 5 GHz',
        unknown: 'The control channel did not finish, so quality cannot be rated',
      },
      error: (reason) => {
        if (reason === 'unauthorized') return 'Authorization expired. Pair again and retry.';
        if (reason === 'network') return 'Connection lost. Check that the phone and computer share the same Wi-Fi.';
        if (reason === 'timeout') return 'Timed out waiting for the computer. Please try again.';
        if (reason === 'server') return 'The computer returned an unexpected response. Please try again.';
        return 'Latency test failed. Please try again.';
      },
    },
    control: {
      tabsAria: 'History and control',
      historyTab: 'History',
      controlTab: 'Control',
      wheelAria: 'Mouse wheel',
      wheelUpAria: 'Scroll up one step',
      wheelDownAria: 'Scroll down one step',
      wheelLaneAria: 'Wheel area, drag up or down',
      padAria:
        'Touchpad; drag with one finger to move the computer pointer, tap to left-click, two-finger tap to right-click, press and hold then drag to select with the left button held',
      selectionGroupAria: 'Selection actions',
      copy: 'Copy',
      copyAria: 'Copy to computer clipboard',
      cancelSelection: 'Cancel',
      cancelSelectionAria: 'Release the left button and exit drag selection',
      paste: 'Paste',
      pasteAria: 'Paste computer clipboard contents',
    },
    agents: {
      tab: 'Agents',
      tabAria: 'Agents',
      tabAlertAria: 'Agents, an agent needs you',
      tabsAria: 'History, control and Agents',
      title: 'Agents',
      empty: 'No agents are running.',
      ungrouped: 'Ungrouped',
      sortAria: 'Sort agents',
      sortPriority: 'Priority',
      sortSpace: 'Grouped by Space',
      statusBlocked: 'Needs you',
      statusWorking: 'Working',
      statusDone: 'Done',
      statusIdle: 'Idle',
      statusUnknown: 'Unknown',
      current: 'Current',
      ageNow: 'now',
      zoomed: 'Maximized',
      copyArmed: 'Release to copy',
      copied: 'Copied',
      copiedAnnounce: 'Copied agent info',
      copyFailed: 'Copy failed. Check the browser clipboard permission.',
      copyAction: 'Copy agent info',
      copyActionAria: (name) => `Copy agent info for ${name}`,
      zoomAction: 'Maximize or restore pane',
      zoomActionAria: (name) => `Maximize or restore the pane for ${name}`,
      copyLine: (label, details, id) =>
        `[${label}] ${details}. Send: \`hc send ${id} "<message>"\`; inspect output: \`hc read ${id}\`.`,
      cardAria: (space, detail, status, age, current, background) =>
        [
          space,
          detail,
          status,
          age,
          current ? (background ? 'currently focused (background)' : 'currently focused') : '',
        ]
          .filter(Boolean)
          .join(', '),
    },
    windows: {
      tab: 'Windows',
      tabsAria: 'History, control, windows and Agents',
      tabsAriaNoAgents: 'History, control and windows',
      title: 'Windows',
      hint: 'Hold a card to pin the window',
      pinned: 'Pinned',
      current: 'Current',
      zoomed: 'Maximized',
      empty: 'No open windows.',
      locked: 'The computer is locked. Unlock it to refresh the window list.',
      permissionMissing: 'Accessibility permission is required to list windows. Enable it on the computer and try again.',
      unsupported: 'Window switching is not supported on this platform yet.',
      cardAria: (title, app, location, current, pinned, zoomed) =>
        [
          title || app,
          app,
          location,
          current ? 'current window' : '',
          pinned ? 'pinned' : '',
          zoomed ? 'maximized' : '',
        ]
          .filter(Boolean)
          .join(', '),
    },
    history: {
      loadingMore: 'Loading…',
      loadOlder: 'Load older',
      reload: 'Reload',
      deleteTitle: 'Delete this message?',
      deleteDesc: 'This cannot be undone. Other devices will see it gone after refreshing.',
      deleteCancel: 'Cancel',
      deleteConfirm: 'Delete',
      deleteCloseAria: 'Close delete confirmation',
      deleteFailed: 'Delete failed. Please try again.',
      viewerAria: 'Full message',
      viewerClose: 'Close',
      viewerCopy: 'Copy',
      viewerCopied: 'Copied',
      viewerCopyFailed: 'Copy failed',
    },
    stats: {
      entry: 'Stats',
      entryAria: 'Open drop stats',
      title: 'Stats',
      backAria: 'Back to CursorDrop',
      shareAria: 'Create share image',
      loading: 'Gathering your drop history…',
      errorOffline: 'Cannot reach the computer; could not load stats',
      errorHttp: 'Could not load stats. Please try again.',
      retry: 'Retry',
      rangeAria: 'Stats range',
      scopeLabel: 'Range',
      togetherLine: (days, since) =>
        `Together for ${formatCount(days)} ${days === 1 ? 'day' : 'days'} · since ${since}`,
      rhythmTitle: 'Drop rhythm',
      legendLess: 'Less',
      legendMore: 'More',
      weekdays: ['M', 'W', 'F'],
      heatAria: (label) => `${label}: daily drops heatmap`,
      readoutDefault: (longest, current) =>
        `Longest streak ${formatCount(longest)} ${longest === 1 ? 'day' : 'days'} · current ${formatCount(current)} ${current === 1 ? 'day' : 'days'}`,
      readoutDay: (dateLabel, count, chars) =>
        `${dateLabel} · ${formatCount(count)} ${count === 1 ? 'drop' : 'drops'} · ${formatCount(chars)} chars`,
      readoutNone: (dateLabel) => `${dateLabel} · no drops`,
      totals: { messages: 'drops', chars: 'chars dropped', activeDays: 'active days' },
      allTimeLine: (messages, chars) => `All-time ${messages} drops · ${chars} chars`,
      literaryAria: 'Show a literary comparison for this range',
      hoursTitle: 'When you usually find it',
      hoursMeta: '24 hours',
      hoursAria: 'Drops by hour of day',
      hoursAxis: ['0', '6', '12', '18', '23'],
      hoursBarAria: (hour, count) =>
        `${hour}:00, ${formatCount(count)} ${count === 1 ? 'drop' : 'drops'}`,
      hourPeakNote: (hour, count, persona) =>
        `${hour}:00 is when you drop most — ${formatCount(count)} ${count === 1 ? 'drop' : 'drops'} · ${persona}`,
      hourNote: (hour, count) =>
        `${hour}:00 · ${formatCount(count)} ${count === 1 ? 'drop' : 'drops'}`,
      personas: { nightOwl: 'Night owl', earlyBird: 'Early bird', morning: 'Morning type', casual: 'Spontaneous' },
      habitsTitle: 'Small habits',
      habits: {
        bestDay: 'Busiest day',
        bestDayValue: (dateLabel, count) =>
          `${dateLabel} · ${formatCount(count)} ${count === 1 ? 'drop' : 'drops'}`,
        longest: 'Longest drop',
        longestValue: (chars) => `${formatCount(chars)} chars`,
        average: 'Average per drop',
        averageValue: (chars) => `${formatCount(chars)} chars`,
        night: 'Late-night drops',
        nightValue: (percent) => `${formatCount(percent)}% · 11 pm–5 am`,
        device: 'Top device',
        emptyValue: '—',
      },
      careKicker: 'A note for you',
      care: {
        heavy: {
          line: 'You and late nights have been spending a lot of time together.',
          sub: 'Try wrapping up a little earlier tonight. The words will still be here tomorrow.',
        },
        night: {
          line: "You've sent messages late at night too. Make sure you get some rest.",
          sub: "Catch up on sleep, and don't keep the moon company every night.",
        },
        steady: {
          line: 'A steady routine looks good on you.',
          sub: 'Daytime messages suit you too. Keep doing what works.',
        },
      },
      share: {
        title: 'Share image',
        closeAria: 'Close share image',
        save: 'Save image',
        note: 'Local aggregate stats only (including the top device name), never message text. If the download does not start, long-press the image to save.',
        imageAlt:
          'CursorDrop stats long image with drop rhythm, cumulative totals, hour distribution, small habits and a note for you',
        fileName: 'cursor-drop-stats',
        failed: 'Could not create the share image. Please try again',
        footerTagline: 'Bring the words on your phone to the cursor on your computer',
      },
    },
  },
};

const DEVICE_NAME_EQUIVALENTS: Array<[string, string]> = [
  ['手机浏览器', 'Mobile browser'],
  ['浏览器', 'Browser'],
  ['iPhone · 浏览器', 'iPhone · Browser'],
  ['iPad · 浏览器', 'iPad · Browser'],
  ['Android · 浏览器', 'Android · Browser'],
];

export function localizeDeviceName(
  name: string | null | undefined,
  language?: Language,
): string {
  if (!name) return '';
  const lang = language ?? currentLanguage;
  for (const [zh, en] of DEVICE_NAME_EQUIVALENTS) {
    if (name === zh || name === en) return lang === 'zh' ? zh : en;
  }
  return name;
}

const ERRORS: Record<Language, Record<string, string>> = {
  zh: {
    accessibility_missing: '电脑未授予辅助功能权限，无法完成操作',
    secure_input: '电脑处于安全输入状态，无法模拟粘贴',
    clipboard_read: '读取电脑剪贴板失败',
    clipboard_write: '写入电脑剪贴板失败',
    paste_failed: '模拟粘贴失败',
    key_failed: '模拟按键失败，请检查电脑的辅助功能权限',
    mouse_failed: '模拟鼠标操作失败，请检查电脑的辅助功能权限',
    too_many_connections: '控制连接太多，请关闭多余的页面后重试',
    enter_failed: '文字已粘贴，但附加按键失败，请在电脑上手动操作',
    agent_not_found: '这个 Agent 已不可用',
    focus_failed: '切换焦点失败',
    locked: '电脑已锁屏，请解锁后重试',
    window_not_found: '这个窗口已不可用',
    unsupported: '当前平台暂不支持窗口切换',
    cannot_zoom: '这个 Agent 所在的 Pane 无法最大化',
    zoom_failed: '切换最大化失败',
    internal: '电脑端内部错误',
    network: '连接不上电脑，请检查是否在同一局域网',
    server: '电脑返回了异常响应',
    invalid_request: '请求无效',
    empty_text: '内容为空',
    unauthorized: '授权已失效，需要重新配对',
    busy: '上一条还在落字，请稍候',
  },
  en: {
    accessibility_missing: 'Accessibility permission is not granted on the computer',
    secure_input: 'Secure input is active on the computer; cannot simulate paste',
    clipboard_read: 'Failed to read the computer clipboard',
    clipboard_write: 'Failed to write to the computer clipboard',
    paste_failed: 'Failed to simulate paste',
    key_failed: 'Failed to simulate the key press; check Accessibility permission on the computer',
    mouse_failed: 'Failed to simulate mouse input; check Accessibility permission on the computer',
    too_many_connections: 'Too many control connections; close extra tabs and try again',
    enter_failed: 'Text pasted, but the follow-up key failed; press it on the computer',
    agent_not_found: 'This agent is no longer available',
    focus_failed: 'Could not focus the target',
    locked: 'The computer is locked; unlock it and try again',
    window_not_found: 'This window is no longer available',
    unsupported: 'Window switching is not supported on this platform yet',
    cannot_zoom: 'This agent\'s pane cannot be maximized',
    zoom_failed: 'Could not toggle maximization',
    internal: 'Internal computer-side error',
    network: 'Cannot reach the computer; check that both devices are on the same local network',
    server: 'The computer returned an unexpected response',
    invalid_request: 'Invalid request',
    empty_text: 'Content is empty',
    unauthorized: 'Authorization expired; pair again',
    busy: 'The previous drop is still in progress; please wait',
  },
};

const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatTime(ts: number, now?: number, language?: Language): string {
  const lang = language ?? currentLanguage;
  const current = now || Date.now();
  const d = new Date(ts);
  const n = new Date(current);
  const diff = Math.max(0, current - ts);
  if (diff < 60000) return lang === 'zh' ? '刚刚' : 'just now';
  if (diff < 3600000) {
    const minutes = Math.floor(diff / 60000);
    return lang === 'zh' ? minutes + ' 分钟前' : minutes + ' min ago';
  }
  const pad = (v: number) => (v < 10 ? '0' + v : '' + v);
  const hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
  const sameDay =
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate();
  if (sameDay) return (lang === 'zh' ? '今天 ' : 'Today ') + hm;
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return (lang === 'zh' ? '昨天 ' : 'Yesterday ') + hm;
  }
  return lang === 'zh'
    ? d.getMonth() + 1 + ' 月 ' + d.getDate() + ' 日'
    : MONTHS_EN[d.getMonth()] + ' ' + d.getDate();
}

export function latencyText(message: MessageLike | null | undefined, language?: Language): string {
  const lang = language ?? currentLanguage;
  if (!message || message.status !== 'delivered') return '';
  const ms = message.latencyMs;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  if (ms >= 1000) return (ms / 1000).toFixed(2) + (lang === 'zh' ? ' 秒' : ' s');
  return Math.round(ms) + ' ms';
}

export function describeError(
  code: string | null | undefined,
  detail?: string | null,
  language?: Language,
): string {
  const lang = language ?? currentLanguage;
  let label = code ? ERRORS[lang][code] : undefined;
  if (!label) {
    label =
      typeof code === 'string' && code && !/^[a-z0-9_]+$/.test(code)
        ? code
        : lang === 'zh'
          ? '未落字，请重试'
          : 'Not dropped. Please try again.';
  }
  if (detail) label += ' · ' + detail;
  return label;
}

export function errorText(message: MessageLike | null | undefined, language?: Language): string {
  const lang = language ?? currentLanguage;
  if (!message) return lang === 'zh' ? '未落字，请重试' : 'Not dropped. Please try again.';
  return describeError(message.error || 'internal', message.errorDetail || null, lang);
}

const HISTORY_ACTION_LABELS = {
  zh: {
    edit: '编辑',
    editAria: '编辑这条消息',
    resend: '重发',
    resendAria: '重发这条消息',
    delete: '删除',
    deleteAria: '删除这条消息',
    retry: '重新落字',
    retryAria: '重新落字这条消息',
  },
  en: {
    edit: 'Edit',
    editAria: 'Edit this message',
    resend: 'Resend',
    resendAria: 'Resend this message',
    delete: 'Delete',
    deleteAria: 'Delete this message',
    retry: 'Drop again',
    retryAria: 'Drop this message again',
  },
} as const;

export function historyActionLabels(language: Language) {
  return HISTORY_ACTION_LABELS[language];
}
