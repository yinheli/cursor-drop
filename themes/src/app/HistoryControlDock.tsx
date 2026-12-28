import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';

import { AgentsPanel } from './AgentsPanel';
import { ControlPanel } from './ControlPanel';
import { WindowPanel } from './WindowPanel';
import { useApp } from './context';

interface HistoryControlDockProps {
  className?: string;
  tabsClassName?: string;
  tabClassName?: string;
  indicatorClassName?: string;
  panelsClassName?: string;
  historyPanelClassName?: string;
  controlPanelClassName?: string;
  history: ReactNode;
  tabsAriaLabel?: string;
}

export function HistoryControlDock({
  className = '',
  tabsClassName = 'hc-tabs',
  tabClassName = 'hc-tab',
  indicatorClassName = 'hc-indicator',
  panelsClassName = 'hc-panels',
  historyPanelClassName = '',
  controlPanelClassName = '',
  history,
  tabsAriaLabel,
}: HistoryControlDockProps) {
  const { state, lang, t, refreshHistory, openStats } = useApp();
  const [dockTab, setDockTab] = useState<'history' | 'control' | 'windows' | 'agents'>('history');
  const [agentAnnouncement, setAgentAnnouncement] = useState('');
  const [agentAlert, setAgentAlert] = useState<string | null>(null);
  const tablistRef = useRef<HTMLDivElement>(null);
  const historyTabRef = useRef<HTMLButtonElement>(null);
  const controlTabRef = useRef<HTMLButtonElement>(null);
  const windowsTabRef = useRef<HTMLButtonElement>(null);
  const agentsTabRef = useRef<HTMLButtonElement>(null);
  const lastNonAgentsTabRef = useRef<'history' | 'control' | 'windows'>('history');
  const everHadAgentsRef = useRef(false);
  const focusInAgentsRef = useRef(false);
  const restoreFrameRef = useRef(0);
  const refreshHistoryRef = useRef(refreshHistory);
  refreshHistoryRef.current = refreshHistory;
  const authorized = state.phase === 'authorized';
  const hasAgents = state.agents.providers.length > 0;
  if (hasAgents) everHadAgentsRef.current = true;
  const hasBlocked = state.agents.agents.some((agent) => agent.status === 'blocked');
  const fallbackTab: 'history' | 'control' | 'windows' =
    typeof document !== 'undefined' && document.hidden
      ? 'history'
      : lastNonAgentsTabRef.current;
  const activeTab: 'history' | 'control' | 'windows' | 'agents' =
    dockTab === 'agents' && !hasAgents ? fallbackTab : dockTab;

  useEffect(() => {
    if (dockTab !== 'agents') lastNonAgentsTabRef.current = dockTab;
  }, [dockTab]);

  useEffect(() => {
    if (hasAgents || dockTab !== 'agents') return;
    const restoreFocus = focusInAgentsRef.current;
    focusInAgentsRef.current = false;
    if (!restoreFocus) return;
    if (restoreFrameRef.current) window.cancelAnimationFrame(restoreFrameRef.current);
    restoreFrameRef.current = window.requestAnimationFrame(() => {
      restoreFrameRef.current = 0;
      const active = document.activeElement;
      if (active !== null && active !== document.body) return;
      const ref =
        fallbackTab === 'history'
          ? historyTabRef
          : fallbackTab === 'control'
            ? controlTabRef
            : windowsTabRef;
      ref.current?.focus({ preventScroll: true });
    });
  }, [hasAgents, dockTab, fallbackTab]);

  useEffect(
    () => () => {
      if (restoreFrameRef.current) {
        window.cancelAnimationFrame(restoreFrameRef.current);
        restoreFrameRef.current = 0;
      }
    },
    [],
  );

  function positionIndicator(): void {
    const tablist = tablistRef.current;
    const tab =
      activeTab === 'history'
        ? historyTabRef.current
        : activeTab === 'control'
          ? controlTabRef.current
          : activeTab === 'windows'
            ? windowsTabRef.current
            : agentsTabRef.current;
    const label = tab?.querySelector<HTMLElement>('.tab-label');
    if (!tablist || !label) return;
    const listRect = tablist.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();
    tablist.style.setProperty('--ind-x', labelRect.left - listRect.left + 'px');
    tablist.style.setProperty('--ind-w', labelRect.width + 'px');
  }

  useLayoutEffect(() => {
    positionIndicator();
    window.addEventListener('resize', positionIndicator);
    let alive = true;
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (alive) positionIndicator();
      });
    }
    return () => {
      alive = false;
      window.removeEventListener('resize', positionIndicator);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, lang, authorized, hasAgents]);

  useEffect(() => {
    if (activeTab === 'history') refreshHistoryRef.current();
  }, [activeTab]);

  function selectTab(next: 'history' | 'control' | 'windows' | 'agents'): void {
    setDockTab(next);
    if (next !== 'history' && document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
    }
  }

  function onTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    const order: Array<'history' | 'control' | 'windows' | 'agents'> = hasAgents
      ? ['history', 'control', 'windows', 'agents']
      : ['history', 'control', 'windows'];
    const current = order.indexOf(activeTab);
    let next: 'history' | 'control' | 'windows' | 'agents' | null = null;
    if (event.key === 'ArrowRight') {
      next = order[(Math.max(current, 0) + 1) % order.length];
    } else if (event.key === 'ArrowLeft') {
      next = order[(Math.max(current, 0) - 1 + order.length) % order.length];
    } else if (event.key === 'Home') {
      next = order[0];
    } else if (event.key === 'End') {
      next = order[order.length - 1];
    }
    if (!next) return;
    event.preventDefault();
    setDockTab(next);
    window.requestAnimationFrame(() => {
      const ref =
        next === 'history'
          ? historyTabRef
          : next === 'control'
            ? controlTabRef
            : next === 'windows'
              ? windowsTabRef
              : agentsTabRef;
      ref.current?.focus({ preventScroll: true });
    });
  }

  return (
    <div
      className={'hc-dock' + (className ? ' ' + className : '')}
      data-dock-tab={activeTab}
      onFocusCapture={(event) => {
        const target = event.target;
        focusInAgentsRef.current =
          target instanceof Element &&
          (target.id === 'tab-agents' || target.closest('#panel-agents') !== null);
      }}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          focusInAgentsRef.current = false;
        }
      }}
    >
      <div className={tabsClassName} ref={tablistRef}>
        <div
          className="hc-tabs-list"
          role="tablist"
          aria-label={
            tabsAriaLabel ??
            (hasAgents ? t.windows.tabsAria : t.windows.tabsAriaNoAgents)
          }
        >
        <button
          className={tabClassName}
          id="tab-history"
          type="button"
          role="tab"
          aria-selected={activeTab === 'history' ? 'true' : 'false'}
          aria-controls="panel-history"
          tabIndex={activeTab === 'history' ? 0 : -1}
          ref={historyTabRef}
          onClick={() => selectTab('history')}
          onKeyDown={onTabKeyDown}
        >
          <span className="tab-label">{t.control.historyTab}</span>
        </button>
        <button
          className={tabClassName}
          id="tab-control"
          type="button"
          role="tab"
          aria-selected={activeTab === 'control' ? 'true' : 'false'}
          aria-controls="panel-control"
          tabIndex={activeTab === 'control' ? 0 : -1}
          ref={controlTabRef}
          onClick={() => selectTab('control')}
          onKeyDown={onTabKeyDown}
        >
          <span className="tab-label">{t.control.controlTab}</span>
        </button>
        <button
          className={tabClassName}
          id="tab-windows"
          type="button"
          role="tab"
          aria-selected={activeTab === 'windows' ? 'true' : 'false'}
          aria-controls="panel-windows"
          tabIndex={activeTab === 'windows' ? 0 : -1}
          ref={windowsTabRef}
          onClick={() => selectTab('windows')}
          onKeyDown={onTabKeyDown}
        >
          <span className="tab-label">{t.windows.tab}</span>
        </button>
        {hasAgents ? (
          <button
            className={`${tabClassName} hc-agents-tab`}
            id="tab-agents"
            type="button"
            role="tab"
            aria-selected={activeTab === 'agents' ? 'true' : 'false'}
            aria-controls="panel-agents"
            aria-label={hasBlocked ? t.agents.tabAlertAria : t.agents.tabAria}
            tabIndex={activeTab === 'agents' ? 0 : -1}
            ref={agentsTabRef}
            onClick={() => selectTab('agents')}
            onKeyDown={onTabKeyDown}
          >
            <span className="tab-label">{t.agents.tab}</span>
            {hasBlocked ? <span className="hc-tab-dot" aria-hidden="true" /> : null}
          </button>
        ) : null}
        </div>
        <button
          className={`hc-stats-entry ${tabClassName}`}
          type="button"
          data-stats-entry
          aria-label={t.stats.entryAria}
          onClick={openStats}
        >
          <span>{t.stats.entry}</span>
        </button>
        <span className={indicatorClassName} aria-hidden="true" />
      </div>
      <div className={panelsClassName}>
        <section
          className={
            'hc-panel hc-history-panel' +
            (historyPanelClassName ? ' ' + historyPanelClassName : '')
          }
          id="panel-history"
          role="tabpanel"
          aria-labelledby="tab-history"
          hidden={activeTab !== 'history'}
        >
          {history}
        </section>
        <section
          className={
            'hc-panel hc-control-panel' +
            (controlPanelClassName ? ' ' + controlPanelClassName : '')
          }
          id="panel-control"
          role="tabpanel"
          aria-labelledby="tab-control"
          hidden={activeTab !== 'control'}
        >
          <ControlPanel active={activeTab === 'control'} />
        </section>
        <section
          className="hc-panel hc-windows-panel"
          id="panel-windows"
          role="tabpanel"
          aria-labelledby="tab-windows"
          hidden={activeTab !== 'windows'}
        >
          {activeTab === 'windows' ? <WindowPanel active /> : null}
        </section>
        {everHadAgentsRef.current ? (
          <section
            className="hc-panel hc-agents-panel"
            id="panel-agents"
            role="tabpanel"
            aria-labelledby="tab-agents"
            hidden={activeTab !== 'agents' || !hasAgents}
          >
            <AgentsPanel onAnnounce={setAgentAnnouncement} onAlert={setAgentAlert} />
          </section>
        ) : null}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {hasAgents && hasBlocked ? t.agents.tabAlertAria : ''}
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {agentAnnouncement}
      </span>
      <span className="sr-only" role="alert">
        {agentAlert ?? ''}
      </span>
    </div>
  );
}
