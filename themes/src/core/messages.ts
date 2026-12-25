import type { Message, MessageStatus } from './clientTypes';

export function normalizeMessage(value: unknown): Message | null {
  if (!value || typeof value !== 'object') return null;
  const m = value as Record<string, unknown>;
  const status: MessageStatus =
    m.status === 'delivered' ? 'delivered' : m.status === 'failed' ? 'failed' : 'pending';
  const latency =
    typeof m.latencyMs === 'number' && Number.isFinite(m.latencyMs) && m.latencyMs >= 0
      ? m.latencyMs
      : null;
  return {
    id: String(m.id || m.clientId || ''),
    clientId: String(m.clientId || m.id || ''),
    text: typeof m.text === 'string' ? m.text : '',
    source: m.source === 'dictation' ? 'dictation' : 'text',
    createdAt: Number(m.createdAt) || Date.now(),
    status,
    error: m.error == null ? null : String(m.error),
    errorDetail: m.errorDetail == null ? null : String(m.errorDetail),
    latencyMs: latency,
    deviceId: m.deviceId == null ? null : String(m.deviceId),
    deviceName: m.deviceName == null ? null : String(m.deviceName),
  };
}

export function normalizeMessages(values: unknown[]): Message[] {
  return values.map(normalizeMessage).filter((m): m is Message => Boolean(m));
}

export function mergeInitialHistory(existing: Message[], fetched: Message[]): Message[] {
  const seen = new Set<string>();
  for (const m of fetched) {
    if (m.id) seen.add('i:' + m.id);
    if (m.clientId) seen.add('c:' + m.clientId);
  }
  // Preserve in-flight optimistic or newer local send results that the fetched snapshot may not include.
  const localOnly = existing.filter((m) => {
    if (!m || !m.local) return false;
    if (m.id && seen.has('i:' + m.id)) return false;
    if (m.clientId && seen.has('c:' + m.clientId)) return false;
    return true;
  });
  return localOnly.concat(fetched);
}

export function mergeOlderHistory(existing: Message[], older: Message[]): Message[] {
  const seen = new Set<string>();
  for (const m of existing) {
    if (m.id) seen.add('i:' + m.id);
    if (m.clientId) seen.add('c:' + m.clientId);
  }
  const fresh = older.filter((m) => {
    const byId = 'i:' + m.id;
    const byClient = 'c:' + m.clientId;
    if (seen.has(byId) || seen.has(byClient)) return false;
    seen.add(byId);
    seen.add(byClient);
    return true;
  });
  return existing.concat(fresh);
}

export function replaceLocalMessage(
  messages: Message[],
  clientId: string,
  message: Message,
): Message[] {
  const nextMessage = message.id ? message : { ...message, id: message.clientId || clientId };
  let replaced = false;
  const next = messages.map((m) => {
    if (m.clientId === clientId || m.id === 'local:' + clientId) {
      replaced = true;
      return nextMessage;
    }
    return m;
  });
  return replaced ? next : [nextMessage, ...messages];
}

export function removeLocalMessage(messages: Message[], clientId: string): Message[] {
  return messages.filter((m) => !(m.clientId === clientId || m.id === 'local:' + clientId));
}
