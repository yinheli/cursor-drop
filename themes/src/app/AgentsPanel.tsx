import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import type { AgentActionResult, AgentPanel, AgentStatus } from '../core/client';
import { copyText } from '../core/clipboard';
import { isDoubleTap, type TapSample } from '../core/doubleTap';
import { describeError, ui, type Language } from '../i18n';

import { useApp } from './context';

type SortMode = 'priority' | 'space';

const STATUS_ORDER: AgentStatus[] = ['blocked', 'done', 'working', 'idle', 'unknown'];

interface SortMenuProps {
  lang: Language;
  mode: SortMode;
  onSelect: (mode: SortMode) => void;
}

function SortIcon({ mode }: { mode: SortMode }) {
  if (mode === 'space') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3.8l8 4.1-8 4.1-8-4.1z" />
        <path d="M4 12.1l8 4.1 8-4.1" />
        <path d="M4 16.2l8 4.1 8-4.1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 7h14M5 12h10M5 17h6" />
    </svg>
  );
}

function sortAgents(agents: AgentPanel[]): AgentPanel[] {
  return agents
    .map((agent, index) => ({ agent, index }))
    .sort((a, b) => {
      const rank =
        STATUS_ORDER.indexOf(a.agent.status) - STATUS_ORDER.indexOf(b.agent.status);
      return rank || a.index - b.index;
    })
    .map((item) => item.agent);
}

function statusLabel(status: AgentStatus, lang: Language): string {
  const labels = ui[lang].agents;
  switch (status) {
    case 'blocked':
      return labels.statusBlocked;
    case 'working':
      return labels.statusWorking;
    case 'done':
      return labels.statusDone;
    case 'idle':
      return labels.statusIdle;
    default:
      return labels.statusUnknown;
  }
}

function ageLabel(since: number | null, now: number, lang: Language): string {
  if (since === null) return '';
  const diff = Math.max(0, now - since);
  if (diff < 60_000) return ui[lang].agents.ageNow;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function agentKey(agent: AgentPanel): string {
  return agent.provider + '\u0000' + agent.id;
}

export type OptimisticFocus = Record<string, string>;
export type OptimisticZoom = Record<string, boolean>;

export function effectiveFocused(
  agent: AgentPanel,
  optimistic: OptimisticFocus,
): boolean {
  const pending = optimistic[agent.provider];
  return pending === undefined ? agent.focused : pending === agentKey(agent);
}

export function effectiveZoomed(
  agent: AgentPanel,
  optimistic: OptimisticZoom,
): boolean {
  const key = agentKey(agent);
  return key in optimistic ? optimistic[key] : agent.zoomed;
}

export function applyOptimisticFocus(
  previous: OptimisticFocus,
  provider: string,
  key: string,
): OptimisticFocus {
  return previous[provider] === key ? previous : { ...previous, [provider]: key };
}

export function clearOptimisticFocus(
  previous: OptimisticFocus,
  provider: string,
): OptimisticFocus {
  if (!(provider in previous)) return previous;
  const next = { ...previous };
  delete next[provider];
  return next;
}

export function applyOptimisticZoom(
  previous: OptimisticZoom,
  agent: AgentPanel,
): OptimisticZoom {
  const key = agentKey(agent);
  return { ...previous, [key]: !effectiveZoomed(agent, previous) };
}

export function clearOptimisticZoom(
  previous: OptimisticZoom,
  key: string,
): OptimisticZoom {
  if (!(key in previous)) return previous;
  const next = { ...previous };
  delete next[key];
  return next;
}

export function nextOptimisticSeq(
  sequences: Map<string, number>,
  key: string,
): number {
  const seq = (sequences.get(key) ?? 0) + 1;
  sequences.set(key, seq);
  return seq;
}

export function rollbackOptimisticSeq(
  sequences: Map<string, number>,
  key: string,
  seq: number,
): boolean {
  if (sequences.get(key) !== seq) return false;
  sequences.delete(key);
  return true;
}

export function pruneOptimisticSeqs(
  sequences: Map<string, number>,
  live: ReadonlySet<string>,
): void {
  for (const key of Array.from(sequences.keys())) {
    if (!live.has(key)) sequences.delete(key);
  }
}

export function reconcileOptimisticFocus(
  agents: AgentPanel[],
  optimistic: OptimisticFocus,
): OptimisticFocus {
  let changed = false;
  const next: OptimisticFocus = {};
  for (const [provider, key] of Object.entries(optimistic)) {
    const target = agents.find(
      (agent) => agent.provider === provider && agentKey(agent) === key,
    );
    if (!target || target.focused) {
      changed = true;
      continue;
    }
    next[provider] = key;
  }
  return changed ? next : optimistic;
}

export function reconcileOptimisticZoom(
  agents: AgentPanel[],
  optimistic: OptimisticZoom,
): OptimisticZoom {
  const byKey = new Map(agents.map((agent) => [agentKey(agent), agent]));
  let changed = false;
  const next: OptimisticZoom = {};
  for (const [key, value] of Object.entries(optimistic)) {
    const target = byKey.get(key);
    if (!target || target.zoomed === value) {
      changed = true;
      continue;
    }
    next[key] = value;
  }
  return changed ? next : optimistic;
}
const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP_PX = 8;
const COPY_STATE_MS = 1500;

function formatCopyValue(value: string): string {
  return /^[A-Za-z0-9._/:@+-]+$/.test(value) ? value : JSON.stringify(value);
}

function formatCommandId(value: string): string {
  if (/^[A-Za-z0-9._/:@+-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function formatAgentCopyText(agent: AgentPanel, lang: Language): string {
  const fields = [`id=${formatCopyValue(agent.id)}`];
  const add = (name: string, value: string) => {
    if (value) fields.push(`${name}=${formatCopyValue(value)}`);
  };
  add('app', agent.app);
  add('space', agent.space);
  add('tab', agent.tab);
  add('title', agent.title);
  add('machine', agent.machine);
  if (agent.ssh && agent.ssh !== agent.machine) add('ssh', agent.ssh);
  const details = fields.join(', ');
  const label = agent.provider === 'herdr' ? 'Herdr Agent' : `${agent.provider} Agent`;
  if (agent.provider !== 'herdr') return `[${label}] ${details}`;
  return ui[lang].agents.copyLine(label, details, formatCommandId(agent.id));
}

function copyHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(5);
    }
  } catch {}
}

interface CopyPress {
  pointerId: number;
  key: string;
  element: HTMLButtonElement;
  x: number;
  y: number;
  timer: number;
  fired: boolean;
  moved: boolean;
}

function cardTitle(agent: AgentPanel, mode: SortMode, lang: Language): string {
  const space = agent.space || ui[lang].agents.ungrouped;
  if (mode === 'space') return agent.title || space;
  return space;
}

function cardDetail(agent: AgentPanel, mode: SortMode, includeHost = true): string {
  const parts: string[] = [];
  if (agent.app) parts.push(agent.app);
  if (mode === 'space') {
    if (agent.tab) parts.push(agent.tab);
  } else if (agent.title) {
    parts.push(agent.title);
  }
  if (includeHost) {
    if (agent.machine) parts.push(agent.machine);
    if (agent.ssh && agent.ssh !== agent.machine) parts.push(agent.ssh);
  }
  return parts.join(' · ');
}

function ariaDetail(agent: AgentPanel, mode: SortMode): string {
  const parts = [cardDetail(agent, mode, false)];
  if (agent.machine && agent.machine !== agent.ssh) parts.push(agent.machine);
  if (agent.ssh) parts.push(`SSH ${agent.ssh}`);
  else if (agent.machine) parts.push(agent.machine);
  return parts.filter(Boolean).join(' · ');
}

function SortMenu({ lang, mode, onSelect }: SortMenuProps) {
  const labels = ui[lang].agents;
  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const options = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    );
    if (options.length === 0) return;
    event.preventDefault();
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (event.key === 'End') next = options.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % options.length;
    else if (event.key === 'ArrowUp') next = current < 0 ? options.length - 1 : (current - 1 + options.length) % options.length;
    options[next]?.focus();
  }
  return (
    <div
      className="agents-sort-menu"
      role="menu"
      aria-label={labels.sortAria}
      onKeyDown={handleKeyDown}
    >
      {(['priority', 'space'] as const).map((value) => (
        <button
          key={value}
          className="agents-sort-option"
          type="button"
          role="menuitemradio"
          data-sort={value}
          aria-checked={mode === value}
          autoFocus={mode === value}
          onClick={() => onSelect(value)}
        >
          <SortIcon mode={value} />
          <span>{value === 'priority' ? labels.sortPriority : labels.sortSpace}</span>
          <svg
            className="agents-sort-check"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </button>
      ))}
    </div>
  );
}

function AgentCard({
  agent,
  mode,
  lang,
  now,
  pending,
  armed,
  copied,
  providerActive,
  onActivate,
  onToggleZoom,
  onCopy,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  agent: AgentPanel;
  mode: SortMode;
  lang: Language;
  now: number;
  pending: boolean;
  armed: boolean;
  copied: boolean;
  providerActive: boolean;
  onActivate: (agent: AgentPanel, event: ReactMouseEvent<HTMLButtonElement>) => void;
  onToggleZoom: (agent: AgentPanel) => void;
  onCopy: (agent: AgentPanel) => void;
  onPointerDown: (agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerCancel: (agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  const title = cardTitle(agent, mode, lang);
  const detail = cardDetail(agent, mode);
  const status = statusLabel(agent.status, lang);
  const age = ageLabel(agent.since, now, lang);
  const current = agent.focused;
  const inBackground = current && !providerActive;
  const baseAria = ui[lang].agents.cardAria(
    title,
    ariaDetail(agent, mode),
    status,
    age,
    current,
    inBackground,
  );
  const ariaParts = [baseAria];
  if (agent.zoomed) ariaParts.push(ui[lang].agents.zoomed);
  const aria = ariaParts.join(lang === 'zh' ? '，' : ', ');

  return (
    <div className="agents-card-wrap">
      <button
      className={
        'agents-card' +
        (current ? ' is-focused' : '') +
        (pending ? ' is-pending' : '') +
        (agent.zoomed ? ' is-zoomed' : '') +
        (armed ? ' is-copy-armed' : '') +
        (copied ? ' is-copied' : '')
      }
      type="button"
      data-status={agent.status}
      data-provider-active={providerActive ? 'true' : 'false'}
      data-provider={agent.provider}
      data-agent-id={agent.id}
      data-zoomed={agent.zoomed ? 'true' : undefined}
      data-copy-state={copied ? 'copied' : armed ? 'armed' : undefined}
      aria-label={aria}
      aria-current={current ? 'true' : undefined}
      aria-busy={pending}
      aria-keyshortcuts="Shift+Enter Shift+C"
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
        if (event.key === 'Enter' && event.shiftKey) {
          event.preventDefault();
          onToggleZoom(agent);
          return;
        }
        if (event.key.toLowerCase() === 'c' && event.shiftKey) {
          event.preventDefault();
          onCopy(agent);
        }
      }}
      onPointerDown={(event) => onPointerDown(agent, event)}
      onPointerMove={(event) => onPointerMove(agent, event)}
      onPointerUp={(event) => onPointerUp(agent, event)}
      onPointerCancel={(event) => onPointerCancel(agent, event)}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'touch') onPointerCancel(agent, event);
      }}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => onActivate(agent, event)}
    >
      <span className="agents-card-head">
        <span className="agents-card-name">{title}</span>
        {current ? (
          <span className={'agents-card-current' + (inBackground ? ' is-background' : '')}>
            {ui[lang].agents.current}
          </span>
        ) : null}
        <span className="agents-indicator" data-status={agent.status} aria-hidden="true" />
      </span>
      <span className="agents-card-meta">
        <span className="agents-card-detail">
          {agent.ssh ? <span className="agents-card-remote">SSH</span> : null}
          <span className="agents-card-detail-text">{detail}</span>
        </span>
        {agent.zoomed ? (
          <span
            className="agents-card-zoomed"
            title={ui[lang].agents.zoomed}
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
            </svg>
          </span>
        ) : null}
        {armed ? (
          <span className="agents-card-copy-state is-armed">{ui[lang].agents.copyArmed}</span>
        ) : copied ? (
          <span className="agents-card-copy-state is-copied">{ui[lang].agents.copied}</span>
        ) : age ? (
          <span className="agents-card-age">{age}</span>
        ) : null}
      </span>
      </button>
      <button
        className="agents-a11y-action"
        type="button"
        tabIndex={-1}
        aria-label={ui[lang].agents.copyActionAria(title)}
        onClick={() => onCopy(agent)}
      >
        {ui[lang].agents.copyAction}
      </button>
      <button
        className="agents-a11y-action"
        type="button"
        tabIndex={-1}
        aria-label={ui[lang].agents.zoomActionAria(title)}
        onClick={() => onToggleZoom(agent)}
      >
        {ui[lang].agents.zoomAction}
      </button>
    </div>
  );
}

interface Group {
  key: string;
  label: string;
  status: AgentStatus | null;
  agents: AgentPanel[];
}

export function buildGroups(agents: AgentPanel[], mode: SortMode, lang: Language): Group[] {
  if (mode === 'priority') {
    const sorted = sortAgents(agents);
    return STATUS_ORDER.map((status) => ({
      key: status,
      label: statusLabel(status, lang),
      status,
      agents: sorted.filter((agent) => agent.status === status),
    })).filter((group) => group.agents.length > 0);
  }
  // Space mode is a map, not a queue: keep the provider's reported order
  // (herdr lists spaces in sidebar order, then tabs, then panes) so groups and
  // cards stay put while statuses change.
  const groups: Group[] = [];
  const bySpace = new Map<string, Group>();
  for (const agent of agents) {
    const space = agent.space || '';
    let group = bySpace.get(space);
    if (!group) {
      group = {
        key: space || '__ungrouped__',
        label: space || ui[lang].agents.ungrouped,
        status: null,
        agents: [],
      };
      bySpace.set(space, group);
      groups.push(group);
    }
    group.agents.push(agent);
  }
  return groups;
}

interface AgentsPanelProps {
  onAnnounce?: (text: string) => void;
  onAlert?: (text: string | null) => void;
}

export function AgentsPanel({ onAnnounce, onAlert }: AgentsPanelProps = {}) {
  const { client, lang, state, t } = useApp();
  const [mode, setMode] = useState<SortMode>('priority');
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [optimisticFocus, setOptimisticFocus] = useState<OptimisticFocus>({});
  const [optimisticZoom, setOptimisticZoom] = useState<OptimisticZoom>({});
  const [error, setError] = useState<string | null>(null);
  const [armedKey, setArmedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const panelRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  const agentsRef = useRef<AgentPanel[]>([]);
  const focusedCardRef = useRef<{ key: string; element: HTMLElement } | null>(null);
  const pendingCountsRef = useRef(new Map<string, number>());
  const focusSeqRef = useRef(new Map<string, number>());
  const zoomSeqRef = useRef(new Map<string, number>());
  const lastTapRef = useRef<TapSample | null>(null);
  const focusChainsRef = useRef(new Map<string, Promise<AgentActionResult>>());
  const pressRef = useRef<CopyPress | null>(null);
  const copyTimerRef = useRef(0);
  const announceTimerRef = useRef(0);
  const suppressClickRef = useRef<{ key: string; until: number } | null>(null);

  const agents = state.agents.agents;
  agentsRef.current = agents;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const press = pressRef.current;
      if (press?.timer) window.clearTimeout(press.timer);
      pressRef.current = null;
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = 0;
      if (announceTimerRef.current) window.clearTimeout(announceTimerRef.current);
      announceTimerRef.current = 0;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        sortBtnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const groups = useMemo(
    () => buildGroups(agents, mode, lang),
    [agents, mode, lang],
  );
  const activeProviders = useMemo(
    () =>
      new Set(
        state.agents.providers
          .filter((provider) => provider.active)
          .map((provider) => provider.id),
      ),
    [state.agents.providers],
  );

  useEffect(() => {
    setNow(Date.now());
  }, [state.agents]);

  useEffect(() => {
    setOptimisticFocus((previous) => reconcileOptimisticFocus(agents, previous));
    setOptimisticZoom((previous) => reconcileOptimisticZoom(agents, previous));
    pruneOptimisticSeqs(
      focusSeqRef.current,
      new Set(agents.map((agent) => agent.provider)),
    );
    pruneOptimisticSeqs(zoomSeqRef.current, new Set(agents.map(agentKey)));
  }, [agents]);

  useEffect(() => {
    onAlert?.(error);
  }, [error, onAlert]);

  useEffect(() => {
    const press = pressRef.current;
    if (!press) return;
    const live = agentsRef.current.some((agent) => agentKey(agent) === press.key);
    if (!press.element.isConnected || !live) cancelCardPress();
  }, [agents]);

  useEffect(() => {
    const focused = focusedCardRef.current;
    if (!focused || focused.element.isConnected) return;
    if (document.activeElement !== document.body) {
      focusedCardRef.current = null;
      return;
    }
    const root = panelRef.current;
    if (!root || root.closest('[hidden]')) {
      focusedCardRef.current = null;
      return;
    }
    const next = Array.from(root.querySelectorAll<HTMLElement>('.agents-card')).find(
      (element) =>
        `${element.dataset.provider ?? ''}\u0000${element.dataset.agentId ?? ''}` ===
        focused.key,
    );
    focusedCardRef.current = null;
    if (next) next.focus({ preventScroll: true });
    else sortBtnRef.current?.focus({ preventScroll: true });
  }, [agents]);

  function beginPending(key: string) {
    const counts = pendingCountsRef.current;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    setPendingKeys(new Set(counts.keys()));
  }

  function endPending(key: string) {
    const counts = pendingCountsRef.current;
    const next = (counts.get(key) ?? 0) - 1;
    if (next > 0) {
      counts.set(key, next);
    } else {
      counts.delete(key);
    }
    setPendingKeys(new Set(counts.keys()));
  }

  function showActionError(result: AgentActionResult) {
    const code = result.code || result.reason || 'internal';
    if (code === 'unauthorized' || code === 'stale' || code === 'cannot_zoom') return;
    setError(describeError(code, result.detail ?? null, lang));
  }

  function startOptimisticFocus(agent: AgentPanel): { provider: string; seq: number } {
    const provider = agent.provider;
    const key = agentKey(agent);
    const seq = nextOptimisticSeq(focusSeqRef.current, provider);
    setOptimisticFocus((previous) => applyOptimisticFocus(previous, provider, key));
    return { provider, seq };
  }

  function rollbackOptimisticFocus(provider: string, seq: number) {
    if (!rollbackOptimisticSeq(focusSeqRef.current, provider, seq)) return;
    if (!mountedRef.current) return;
    setOptimisticFocus((previous) => clearOptimisticFocus(previous, provider));
  }

  function startOptimisticZoom(agent: AgentPanel): { key: string; seq: number } {
    const key = agentKey(agent);
    const seq = nextOptimisticSeq(zoomSeqRef.current, key);
    setOptimisticZoom((previous) => applyOptimisticZoom(previous, agent));
    return { key, seq };
  }

  function rollbackOptimisticZoom(key: string, seq: number) {
    if (!rollbackOptimisticSeq(zoomSeqRef.current, key, seq)) return;
    if (!mountedRef.current) return;
    setOptimisticZoom((previous) => clearOptimisticZoom(previous, key));
  }

  function handleFocus(agent: AgentPanel): Promise<AgentActionResult> {
    const key = agentKey(agent);
    setError(null);
    beginPending(key);
    const { provider, seq } = startOptimisticFocus(agent);
    const promise = client.focusAgent(provider, agent.id).then((result) => {
      if (mountedRef.current) {
        endPending(key);
        if (!result.ok) {
          rollbackOptimisticFocus(provider, seq);
          showActionError(result);
        }
      }
      return result;
    });
    focusChainsRef.current.set(key, promise);
    return promise;
  }

  function handleToggleZoom(agent: AgentPanel, reuseFocus = false) {
    const key = agentKey(agent);
    setError(null);
    beginPending(key);
    const prior = reuseFocus ? focusChainsRef.current.get(key) : undefined;
    const focus = startOptimisticFocus(agent);
    const zoom = startOptimisticZoom(agent);
    void (async () => {
      try {
        let focused: AgentActionResult;
        if (prior) {
          focused = await prior;
        } else {
          focused = await client.focusAgent(focus.provider, agent.id);
          if (!focused.ok && mountedRef.current) showActionError(focused);
        }
        if (!focused.ok) {
          rollbackOptimisticFocus(focus.provider, focus.seq);
          rollbackOptimisticZoom(zoom.key, zoom.seq);
          return;
        }
        const result = await client.toggleAgentZoom(focus.provider, agent.id);
        if (!result.ok) {
          rollbackOptimisticZoom(zoom.key, zoom.seq);
          if (mountedRef.current) showActionError(result);
        }
      } finally {
        if (mountedRef.current) endPending(key);
      }
    })();
  }

  function cancelCardPress() {
    const press = pressRef.current;
    if (!press) return;
    pressRef.current = null;
    if (press.timer) window.clearTimeout(press.timer);
    if (press.fired && mountedRef.current) setArmedKey(null);
  }

  function copyAgentInfo(agent: AgentPanel) {
    const key = agentKey(agent);
    const live = agentsRef.current.find((item) => agentKey(item) === key);
    if (!live) {
      setError(describeError('agent_not_found', null, lang));
      return;
    }
    setError(null);
    const text = formatAgentCopyText(live, lang);
    void copyText(text).then((ok) => {
      if (!mountedRef.current) return;
      if (!ok) {
        setError(ui[lang].agents.copyFailed);
        return;
      }
      setCopiedKey(key);
      if (onAnnounce) {
        onAnnounce('');
        if (announceTimerRef.current) window.clearTimeout(announceTimerRef.current);
        announceTimerRef.current = window.setTimeout(() => {
          announceTimerRef.current = 0;
          if (mountedRef.current) onAnnounce(ui[lang].agents.copiedAnnounce);
        }, 30);
      }
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = 0;
        if (mountedRef.current) {
          setCopiedKey((current) => (current === key ? null : current));
        }
      }, COPY_STATE_MS);
    });
  }

  function handleCardPointerDown(agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!event.isPrimary) {
      cancelCardPress();
      return;
    }
    suppressClickRef.current = null;
    cancelCardPress();
    const key = agentKey(agent);
    const press: CopyPress = {
      pointerId: event.pointerId,
      key,
      element: event.currentTarget,
      x: event.clientX,
      y: event.clientY,
      timer: 0,
      fired: false,
      moved: false,
    };
    press.timer = window.setTimeout(() => {
      if (pressRef.current !== press) return;
      const live = agentsRef.current.some((item) => agentKey(item) === key);
      if (!press.element.isConnected || !live) {
        cancelCardPress();
        return;
      }
      press.timer = 0;
      press.fired = true;
      if (mountedRef.current) {
        setArmedKey(key);
        setCopiedKey((current) => (current === key ? null : current));
      }
      lastTapRef.current = null;
      copyHaptic();
    }, LONG_PRESS_MS);
    pressRef.current = press;
  }

  function handleCardPointerMove(agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId || press.key !== agentKey(agent)) return;
    if (
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP_PX &&
      !press.moved
    ) {
      press.moved = true;
      if (press.timer) window.clearTimeout(press.timer);
      press.timer = 0;
      if (press.fired && mountedRef.current) {
        press.fired = false;
        setArmedKey(null);
      }
      lastTapRef.current = null;
    }
  }

  function suppressCardClick(key: string, durationMs: number) {
    suppressClickRef.current = { key, until: Date.now() + durationMs };
    window.setTimeout(() => {
      const suppressed = suppressClickRef.current;
      if (suppressed?.key === key && Date.now() >= suppressed.until) {
        suppressClickRef.current = null;
      }
    }, durationMs + 50);
  }

  function handleCardPointerUp(agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId || press.key !== agentKey(agent)) return;
    if (press.timer) window.clearTimeout(press.timer);
    press.timer = 0;
    pressRef.current = null;
    if (press.fired) {
      if (mountedRef.current) setArmedKey(null);
      lastTapRef.current = null;
      const live = agentsRef.current.find((item) => agentKey(item) === press.key);
      if (!live) return;
      suppressCardClick(press.key, 1000);
      copyAgentInfo(live);
      return;
    }
    if (press.moved) {
      lastTapRef.current = null;
      suppressCardClick(press.key, 350);
    }
  }

  function handleCardPointerCancel(agent: AgentPanel, event: ReactPointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId || press.key !== agentKey(agent)) return;
    cancelCardPress();
    lastTapRef.current = null;
  }

  function consumeSuppressedClick(key: string): boolean {
    const suppressed = suppressClickRef.current;
    if (!suppressed || suppressed.key !== key) return false;
    suppressClickRef.current = null;
    return Date.now() <= suppressed.until;
  }

  function handleActivate(agent: AgentPanel, event: ReactMouseEvent<HTMLButtonElement>) {
    if (event.detail !== 0 && consumeSuppressedClick(agentKey(agent))) {
      lastTapRef.current = null;
      return;
    }
    if (event.detail === 0) {
      lastTapRef.current = null;
      if (event.shiftKey) {
        handleToggleZoom(agent, false);
        return;
      }
      void handleFocus(agent);
      return;
    }
    const sample: TapSample = {
      id: agentKey(agent),
      time: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
    };
    const double = isDoubleTap(lastTapRef.current, sample);
    lastTapRef.current = double ? null : sample;
    if (double) {
      handleToggleZoom(agent, true);
      return;
    }
    void handleFocus(agent);
  }

  if (state.agents.providers.length === 0) return null;

  return (
    <div
      className="agents-panel"
      data-sort={mode}
      ref={panelRef}
      onFocusCapture={(event) => {
        const target = event.target;
        if (target instanceof Element) {
          const card = target.closest<HTMLElement>('.agents-card');
          if (card && event.currentTarget.contains(card)) {
            focusedCardRef.current = {
              key: `${card.dataset.provider ?? ''}\u0000${card.dataset.agentId ?? ''}`,
              element: card,
            };
            return;
          }
        }
        focusedCardRef.current = null;
      }}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        const target = event.target;
        if (target instanceof Node && !target.isConnected) return;
        focusedCardRef.current = null;
      }}
    >
      <div className="agents-head">
        <span className="agents-title-wrap">
          <h2 className="agents-title">{t.agents.title}</h2>
          <span className="agents-count">{agents.length}</span>
        </span>
        <div
          className="agents-sort-wrap"
          ref={menuRef}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
              setMenuOpen(false);
            }
          }}
        >
          <button
            className="agents-sort-btn"
            ref={sortBtnRef}
            type="button"
            title={t.agents.sortAria}
            aria-label={t.agents.sortAria}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <SortIcon mode={mode} />
          </button>
          {menuOpen ? (
            <SortMenu
              lang={lang}
              mode={mode}
              onSelect={(next) => {
                setMode(next);
                setMenuOpen(false);
                sortBtnRef.current?.focus();
              }}
            />
          ) : null}
        </div>
      </div>
      {error ? <p className="agents-error">{error}</p> : null}
      <div className="agents-scroll">
        {groups.length === 0 ? (
          <p className="agents-empty">{t.agents.empty}</p>
        ) : (
          groups.map((group) => (
            <section
              key={group.key}
              className="agents-group"
              aria-label={group.label}
            >
              <h3
                className={
                  'agents-group-head' + (group.status ? '' : ' is-space')
                }
                data-status={group.status ?? undefined}
              >
                <span>{group.label}</span>
                {group.status ? (
                  <span className="agents-group-count">{group.agents.length}</span>
                ) : null}
              </h3>
              <div className="agents-grid">
                {group.agents.map((agent) => {
                  const key = agentKey(agent);
                  const view: AgentPanel = {
                    ...agent,
                    focused: effectiveFocused(agent, optimisticFocus),
                    zoomed: effectiveZoomed(agent, optimisticZoom),
                  };
                  return (
                    <AgentCard
                      key={key}
                      agent={view}
                      mode={mode}
                      lang={lang}
                      now={now}
                      pending={pendingKeys.has(key)}
                      armed={armedKey === key}
                      copied={copiedKey === key}
                      providerActive={activeProviders.has(agent.provider)}
                      onActivate={handleActivate}
                      onToggleZoom={handleToggleZoom}
                      onCopy={copyAgentInfo}
                      onPointerDown={handleCardPointerDown}
                      onPointerMove={handleCardPointerMove}
                      onPointerUp={handleCardPointerUp}
                      onPointerCancel={handleCardPointerCancel}
                    />
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
