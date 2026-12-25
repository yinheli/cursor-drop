import type { Language } from '../i18n';

import type { ResolvedThemeCopy, ThemeCopy } from './types';

interface SharedCopyDefaults {
  idleTone: '';
  emptySendTone: 'fail';
  emptyHistoryLoading: string;
  emptyHistoryError: string;
  invalidEmpty: string;
  invalidServer: string;
  invalidGeneric: string;
  authLost: string;
  historyErrorMore: string;
  historyErrorInitial: string;
}

const SHARED_DEFAULTS: Record<Language, SharedCopyDefaults> = {
  zh: {
    idleTone: '',
    emptySendTone: 'fail',
    emptyHistoryLoading: '正在载入记录…',
    emptyHistoryError: '读取记录失败',
    invalidEmpty: '内容为空',
    invalidServer: '电脑返回了异常响应',
    invalidGeneric: '请求无效',
    authLost: '授权已失效，请重新配对',
    historyErrorMore: '加载更早失败，请重试',
    historyErrorInitial: '读取记录失败，请重试',
  },
  en: {
    idleTone: '',
    emptySendTone: 'fail',
    emptyHistoryLoading: 'Loading history…',
    emptyHistoryError: 'Failed to load history',
    invalidEmpty: 'Content is empty',
    invalidServer: 'The computer returned an unexpected response',
    invalidGeneric: 'Invalid request',
    authLost: 'Authorization expired. Please pair again.',
    historyErrorMore: 'Failed to load older history. Please try again.',
    historyErrorInitial: 'Failed to load history. Please try again.',
  },
};

export function resolveThemeCopy(copy: ThemeCopy, language: Language): ResolvedThemeCopy {
  const defaults = SHARED_DEFAULTS[language];
  return {
    idleTone: defaults.idleTone,
    emptySend: copy.emptySend,
    emptySendTone: copy.emptySendTone ?? defaults.emptySendTone,
    emptyHistory: copy.emptyHistory,
    emptyHistoryLoading: copy.emptyHistoryLoading ?? defaults.emptyHistoryLoading,
    emptyHistoryError: copy.emptyHistoryError ?? defaults.emptyHistoryError,
    pendingDefault: copy.pendingDefault,
    pendingRetry: copy.pendingRetry,
    pendingResend: copy.pendingResend,
    failedPrefix: copy.failedPrefix,
    invalidEmpty: copy.invalidEmpty ?? defaults.invalidEmpty,
    invalidServer: copy.invalidServer ?? defaults.invalidServer,
    invalidGeneric: copy.invalidGeneric ?? defaults.invalidGeneric,
    authLost: copy.authLost ?? defaults.authLost,
    historyErrorMore: copy.historyErrorMore ?? defaults.historyErrorMore,
    historyErrorInitial: copy.historyErrorInitial ?? defaults.historyErrorInitial,
    soundDescription: copy.soundDescription,
  };
}
