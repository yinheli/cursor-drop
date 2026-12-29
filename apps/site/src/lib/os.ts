import type { Lang } from '../types';

export type OsKind = 'mac' | 'windows' | 'other';

export function detectOs(platform: string, userAgent: string): OsKind {
  const probe = `${platform} ${userAgent}`.toLowerCase();
  if (/windows|win32|win64|wow64/.test(probe)) return 'windows';
  if (
    !/iphone|ipad|ipod|android/.test(probe) &&
    /macintosh|mac os x|macintel|macppc|mac68k|macos/.test(probe)
  ) {
    return 'mac';
  }
  return 'other';
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: { platform?: string };
}

export function detectNavigatorOs(): OsKind {
  if (typeof navigator === 'undefined') return 'other';
  const nav = navigator as NavigatorWithUAData;
  const platform = nav.userAgentData?.platform ?? nav.platform ?? '';
  return detectOs(platform, nav.userAgent ?? '');
}

export const OS_NOTE_TEXT: Record<Lang, Record<OsKind, string>> = {
  zh: {
    mac: 'macOS · 已为你标出推荐版本',
    windows: 'Windows · 已为你标出推荐版本',
    other: '请选择 macOS 或 Windows 版本',
  },
  en: {
    mac: 'macOS · recommended build marked',
    windows: 'Windows · recommended build marked',
    other: 'Choose the macOS or Windows build',
  },
};

export function osNoteText(os: OsKind, lang: Lang): string {
  return OS_NOTE_TEXT[lang][os];
}
