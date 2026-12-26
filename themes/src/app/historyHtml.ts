import type { Message } from '../core/client';
import { escapeHtml } from '../core/text';
import { errorText, formatTime, type Language } from '../i18n';

import type { HistoryActionLabels } from './types';

export interface HistoryActionsOptions {
  busy: boolean;
  actionClassName: string;
  labels: HistoryActionLabels;
  pendingAction?: string;
}

function actionButton(
  message: Message,
  action: string,
  label: string,
  ariaLabel: string,
  className: string,
  disabled = false,
): string {
  return (
    '<button class="' +
    escapeHtml(className) +
    '" type="button" data-action="' +
    escapeHtml(action) +
    '" data-id="' +
    escapeHtml(message.id) +
    '"' +
    (disabled ? ' disabled' : '') +
    ' aria-label="' +
    escapeHtml(ariaLabel) +
    '">' +
    escapeHtml(label) +
    '</button>'
  );
}

export function historyActionsHtml(message: Message, options: HistoryActionsOptions): string {
  const { labels, actionClassName, busy } = options;
  if (message.status === 'delivered') {
    return (
      actionButton(message, 'edit', labels.edit, labels.editAria, actionClassName) +
      actionButton(
        message,
        'resend',
        labels.resend,
        labels.resendAria,
        actionClassName,
        busy,
      ) +
      actionButton(message, 'delete', labels.delete, labels.deleteAria, actionClassName)
    );
  }
  if (message.status === 'failed') {
    return (
      actionButton(message, 'edit', labels.edit, labels.editAria, actionClassName) +
      actionButton(
        message,
        'retry',
        labels.retry,
        labels.retryAria,
        actionClassName,
        busy,
      ) +
      actionButton(message, 'delete', labels.delete, labels.deleteAria, actionClassName)
    );
  }
  if (!options.pendingAction) return '';
  return (
    '<button class="' +
    escapeHtml(actionClassName) +
    '" type="button" disabled>' +
    escapeHtml(options.pendingAction) +
    '</button>'
  );
}

export function historyTimeHtml(message: Message, lang: Language): string {
  return (
    '<time datetime="' +
    new Date(message.createdAt).toISOString() +
    '">' +
    escapeHtml(formatTime(message.createdAt, undefined, lang)) +
    '</time>'
  );
}

export function historyErrorHtml(
  message: Message,
  lang: Language,
  className: string,
  tag: 'p' | 'span' = 'p',
): string {
  if (message.status !== 'failed') return '';
  return (
    '<' +
    tag +
    ' class="' +
    escapeHtml(className) +
    '">' +
    escapeHtml(errorText(message, lang)) +
    '</' +
    tag +
    '>'
  );
}

export function historyTextHtml(
  message: Message,
  className: string,
  tag: 'p' | 'span' = 'p',
): string {
  return (
    '<' +
    tag +
    ' class="' +
    escapeHtml(className) +
    '">' +
    escapeHtml(message.text) +
    '</' +
    tag +
    '>'
  );
}

export function historyItemHtml(
  message: Message,
  className: string,
  animate: boolean,
  contentHtml: string,
): string {
  const classes = [className, 'is-' + message.status];
  if (animate) classes.push('is-new');
  return (
    '<article class="' +
    escapeHtml(classes.join(' ')) +
    '" data-id="' +
    escapeHtml(message.id) +
    '" data-vitem="' +
    escapeHtml(message.id) +
    '" tabindex="0" aria-haspopup="dialog">' +
    contentHtml +
    '</article>'
  );
}
