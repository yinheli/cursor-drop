import type { ComponentType } from 'react';

import type {
  ClientEventPayload,
  ClientEventReason,
  Message,
} from '../core/client';
import type { SoundProfile } from '../core/sounds';
import type { Language } from '../i18n';

export type NoticeTone = '' | 'ok' | 'pending' | 'fail';
export type HistoryMode = 'keep' | 'start' | 'end' | 'more';

export interface ThemeMeta {
  title: Record<Language, string>;
  themeColor: string;
  colorScheme: 'light' | 'dark';
}

export interface ThemeSwatch {
  bg: string;
  ink: string;
  accent: string;
}

export interface ThemeCopy {
  emptySend: string;
  emptySendTone?: NoticeTone;
  emptyHistory: string;
  emptyHistoryLoading?: string;
  emptyHistoryError?: string;
  pendingDefault: string;
  pendingRetry: string;
  pendingResend: string;
  failedPrefix: string;
  invalidEmpty?: string;
  invalidServer?: string;
  invalidGeneric?: string;
  authLost?: string;
  historyErrorMore?: string;
  historyErrorInitial?: string;
  soundDescription: string;
}

export interface ResolvedThemeCopy extends Required<ThemeCopy> {
  idleTone: NoticeTone;
}

export interface HistoryRenderContext {
  busy: boolean;
  animate: boolean;
  lang: Language;
}

export interface HistoryActionLabels {
  edit: string;
  editAria: string;
  resend: string;
  resendAria: string;
  delete: string;
  deleteAria: string;
  retry: string;
  retryAria: string;
}

export interface ThemeDefinition {
  soundProfile: SoundProfile;
  copy: Record<Language, ThemeCopy>;
  loadMoreAt: 'top' | 'bottom';
  reverseHistory?: boolean;
  historyMode?: (reason: ClientEventReason, payload: ClientEventPayload) => HistoryMode;
  renderHistoryItem: (message: Message, context: HistoryRenderContext) => string;
  Layout: ComponentType;
}

export interface ThemeRegistration {
  meta: ThemeMeta;
  swatch: ThemeSwatch;
  load: () => Promise<{ default: ThemeDefinition }>;
}

export interface ThemeRuntime {
  id: string;
  meta: ThemeMeta;
  swatch: ThemeSwatch;
  definition: ThemeDefinition;
}

export function defaultHistoryMode(
  reason: ClientEventReason,
  payload: ClientEventPayload,
): HistoryMode {
  const toTop =
    reason === 'pending' ||
    reason === 'delivered' ||
    reason === 'failed' ||
    (reason === 'history' && payload.reason === 'initial');
  return toTop ? 'start' : 'keep';
}
