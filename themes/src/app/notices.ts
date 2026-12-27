import type {
  ClientEventPayload,
  ClientEventReason,
} from '../core/client';
import { describeError, errorText, ui, type Language } from '../i18n';

import type { NoticeState } from './context';
import type { ResolvedThemeCopy } from './types';

export type NoticeSource =
  | { kind: 'event'; reason: ClientEventReason; payload: ClientEventPayload }
  | { kind: 'emptySend' }
  | { kind: 'quickKey'; ok: boolean; glyph: string; code?: string }
  | { kind: 'quickStorageError' }
  | { kind: 'quickLoadError' }
  | { kind: 'control'; code: string; detail?: string | null }
  | null;

export function noticeResponds(reason: ClientEventReason, payload: ClientEventPayload): boolean {
  return (
    reason === 'authorized' ||
    reason === 'pending' ||
    reason === 'delivered' ||
    reason === 'failed' ||
    reason === 'invalid' ||
    reason === 'authLost' ||
    reason === 'historyError' ||
    (reason === 'history' && payload.reason === 'more') ||
    (reason === 'delete' && payload.status === 'failed')
  );
}

function computeNotice(
  current: ResolvedThemeCopy,
  reason: ClientEventReason,
  payload: ClientEventPayload,
  language: Language,
): NoticeState | null {
  if (reason === 'authorized') {
    return { text: '', tone: current.idleTone };
  }
  if (reason === 'pending') {
    const text =
      payload.after === 'retry'
        ? current.pendingRetry
        : payload.after === 'resend'
          ? current.pendingResend
          : current.pendingDefault;
    return { text, tone: 'pending' };
  }
  if (reason === 'failed') {
    return {
      text: current.failedPrefix + ' · ' + errorText(payload.message, language),
      tone: 'fail',
    };
  }
  if (reason === 'invalid') {
    const code = payload.code;
    const text =
      code === 'empty_text'
        ? current.invalidEmpty
        : code === 'server'
          ? current.invalidServer
          : current.invalidGeneric;
    return { text, tone: 'fail' };
  }
  if (reason === 'authLost') {
    return { text: current.authLost, tone: 'fail' };
  }
  if (reason === 'historyError') {
    return {
      text:
        payload.scope === 'more' ? current.historyErrorMore : current.historyErrorInitial,
      tone: 'fail',
    };
  }
  if (reason === 'history' && payload.reason === 'more') {
    return { text: '', tone: current.idleTone };
  }
  if (reason === 'delete' && payload.status === 'failed') {
    return { text: ui[language].history.deleteFailed, tone: 'fail' };
  }
  return null;
}

export function resolveNotice(
  source: NoticeSource,
  current: ResolvedThemeCopy,
  language: Language,
): NoticeState {
  if (!source) return { text: '', tone: '' };
  if (source.kind === 'emptySend') {
    return { text: current.emptySend, tone: current.emptySendTone };
  }
  if (source.kind === 'quickKey') {
    if (source.ok) {
      return { text: ui[language].quickbar.keySent(source.glyph), tone: 'ok' };
    }
    return { text: describeError(source.code || 'internal', null, language), tone: 'fail' };
  }
  if (source.kind === 'quickStorageError') {
    return { text: ui[language].quickbar.storageError, tone: 'fail' };
  }
  if (source.kind === 'quickLoadError') {
    return { text: ui[language].quickbar.loadError, tone: 'fail' };
  }
  if (source.kind === 'control') {
    return { text: describeError(source.code, source.detail ?? null, language), tone: 'fail' };
  }
  return (
    computeNotice(current, source.reason, source.payload, language) ?? {
      text: '',
      tone: current.idleTone,
    }
  );
}
