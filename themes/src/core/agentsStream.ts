export type AgentStatus = 'blocked' | 'working' | 'done' | 'idle' | 'unknown';

export interface AgentProviderInfo {
  id: string;
  name: string;
  active: boolean;
}

export interface AgentPanel {
  provider: string;
  id: string;
  space: string;
  tab: string;
  title: string;
  app: string;
  machine: string;
  status: AgentStatus;
  since: number | null;
  focused: boolean;
  zoomed: boolean;
  ssh: string;
}

export interface AgentSnapshot {
  providers: AgentProviderInfo[];
  agents: AgentPanel[];
}

export function emptyAgentSnapshot(): AgentSnapshot {
  return { providers: [], agents: [] };
}

const MAX_PROVIDERS = 8;
const MAX_AGENTS = 128;

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseStatus(value: unknown): AgentStatus {
  return value === 'blocked' ||
    value === 'working' ||
    value === 'done' ||
    value === 'idle' ||
    value === 'unknown'
    ? value
    : 'unknown';
}

function parseSince(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

export function normalizeAgentSnapshot(value: unknown): AgentSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.providers) || !Array.isArray(record.agents)) return null;

  const providers: AgentProviderInfo[] = [];
  const providerIds = new Set<string>();
  for (const item of record.providers) {
    if (providers.length >= MAX_PROVIDERS) break;
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = asText(row.id);
    if (!id || providerIds.has(id)) continue;
    providerIds.add(id);
    providers.push({
      id,
      name: asText(row.name) || id,
      active: typeof row.active === 'boolean' ? row.active : true,
    });
  }

  const agents: AgentPanel[] = [];
  const seenAgents = new Set<string>();
  for (const item of record.agents) {
    if (agents.length >= MAX_AGENTS) break;
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const provider = asText(row.provider);
    const id = asText(row.id);
    if (!provider || !id || !providerIds.has(provider)) continue;
    const key = provider + '\u0000' + id;
    if (seenAgents.has(key)) continue;
    seenAgents.add(key);
    agents.push({
      provider,
      id,
      space: asText(row.space),
      tab: asText(row.tab),
      title: asText(row.title),
      app: asText(row.app),
      machine: asText(row.machine),
      status: parseStatus(row.status),
      since: parseSince(row.since),
      focused: row.focused === true,
      zoomed: row.zoomed === true,
      ssh: asText(row.ssh),
    });
  }

  return { providers, agents };
}
