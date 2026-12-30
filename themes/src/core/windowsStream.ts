export type WindowStatus = 'ok' | 'locked' | 'accessibility_missing' | 'unsupported';

export interface WindowPanel {
  id: string;
  appId: string;
  app: string;
  title: string;
  displayId: string;
  display: string;
  spaceId: string | null;
  space: string | null;
  current: boolean;
  pinned: boolean;
  zoomed: boolean;
}

export interface WindowSnapshot {
  status: WindowStatus;
  windows: WindowPanel[];
}

export function emptyWindowSnapshot(): WindowSnapshot {
  return { status: 'ok', windows: [] };
}

const MAX_WINDOWS = 256;

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asOptionalText(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function parseStatus(value: unknown): WindowStatus | null {
  return value === 'ok' ||
    value === 'locked' ||
    value === 'accessibility_missing' ||
    value === 'unsupported'
    ? value
    : null;
}

export function normalizeWindowSnapshot(value: unknown): WindowSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const status = parseStatus(record.status);
  if (!status || !Array.isArray(record.windows)) return null;

  const windows: WindowPanel[] = [];
  const seen = new Set<string>();
  for (const item of record.windows) {
    if (windows.length >= MAX_WINDOWS) break;
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = asText(row.id);
    const appId = asText(row.appId);
    if (!id || !appId || seen.has(id)) continue;
    seen.add(id);
    windows.push({
      id,
      appId,
      app: asText(row.app),
      title: asText(row.title),
      displayId: asText(row.displayId),
      display: asText(row.display),
      spaceId: asOptionalText(row.spaceId),
      space: asOptionalText(row.space),
      current: row.current === true,
      pinned: row.pinned === true,
      zoomed: row.zoomed === true,
    });
  }
  return { status, windows };
}
