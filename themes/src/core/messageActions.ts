import type { Message } from './client';

export type ViewerAction = 'edit' | 'resend' | 'retry';

// Mirrors historyActionsHtml: delivered rows edit/resend, failed rows edit/retry,
// pending rows have no actions yet.
export function viewerActionsFor(status: Message['status']): ViewerAction[] {
  if (status === 'delivered') return ['edit', 'resend'];
  if (status === 'failed') return ['edit', 'retry'];
  return [];
}
