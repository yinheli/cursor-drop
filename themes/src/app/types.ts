import type { ComponentType } from 'react';

import type {
  ClientEventPayload,
  ClientEventReason,
  Message,
  SoundProfile,
} from '../core/client';
import type { Language } from '../i18n';

export type ThemeId = 'jian' | 'liuxian' | 'sudi' | 'luozitai' | 'yehang';

export interface ThemeMeta {
  title: Record<Language, string>;
  themeColor: string;
  colorScheme: 'light' | 'dark';
}

export interface ThemeCopy {
  idleText: string;
  idleTone: string;
  emptySend: string;
  emptySendTone: string;
  emptyHistoryLoading: string;
  emptyHistory: string;
  emptyHistoryError: string;
  pendingDefault: string;
  pendingRetry: string;
  pendingResend: string;
  deliveredPrefix: string;
  failedPrefix: string;
  invalidEmpty: string;
  invalidServer: string;
  invalidGeneric: string;
  authLost: string;
  historyErrorMore: string;
  historyErrorInitial: string;
  soundDescription: string;
}

export interface HistoryRenderContext {
  busy: boolean;
  animate: boolean;
  lang: Language;
}

export interface ThemeDefinition {
  id: ThemeId;
  soundProfile: SoundProfile;
  meta: ThemeMeta;
  copy: Record<Language, ThemeCopy>;
  loadMoreAt: 'top' | 'bottom';
  reverseHistory?: boolean;
  historyMode?: (reason: ClientEventReason, payload: ClientEventPayload) => string;
  renderHistoryItem: (message: Message, context: HistoryRenderContext) => string;
  Layout: ComponentType;
}

export function defaultHistoryMode(
  reason: ClientEventReason,
  payload: ClientEventPayload,
): string {
  const toTop =
    reason === 'pending' ||
    reason === 'delivered' ||
    reason === 'failed' ||
    (reason === 'history' && payload.reason === 'initial');
  return toTop ? 'start' : 'keep';
}
