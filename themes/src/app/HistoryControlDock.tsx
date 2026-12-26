import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';

import { ControlPanel } from './ControlPanel';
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
  const [dockTab, setDockTab] = useState<'history' | 'control'>('history');
  const tablistRef = useRef<HTMLDivElement>(null);
  const historyTabRef = useRef<HTMLButtonElement>(null);
  const controlTabRef = useRef<HTMLButtonElement>(null);
  const refreshHistoryRef = useRef(refreshHistory);
  refreshHistoryRef.current = refreshHistory;
  const authorized = state.phase === 'authorized';

  function positionIndicator(): void {
    const tablist = tablistRef.current;
    const tab = dockTab === 'history' ? historyTabRef.current : controlTabRef.current;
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
  }, [dockTab, lang, authorized]);

  useEffect(() => {
    if (dockTab === 'history') refreshHistoryRef.current();
  }, [dockTab]);

  function selectTab(next: 'history' | 'control'): void {
    setDockTab(next);
    if (next === 'control' && document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
    }
  }

  function onTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    let next: 'history' | 'control' | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      next = dockTab === 'history' ? 'control' : 'history';
    } else if (event.key === 'Home') {
      next = 'history';
    } else if (event.key === 'End') {
      next = 'control';
    }
    if (!next) return;
    event.preventDefault();
    setDockTab(next);
    window.requestAnimationFrame(() => {
      (next === 'history' ? historyTabRef.current : controlTabRef.current)?.focus({
        preventScroll: true,
      });
    });
  }

  return (
    <div className={'hc-dock' + (className ? ' ' + className : '')} data-dock-tab={dockTab}>
      <div className={tabsClassName} ref={tablistRef}>
        <div
          className="hc-tabs-list"
          role="tablist"
          aria-label={tabsAriaLabel ?? t.control.tabsAria}
        >
        <button
          className={tabClassName}
          id="tab-history"
          type="button"
          role="tab"
          aria-selected={dockTab === 'history' ? 'true' : 'false'}
          aria-controls="panel-history"
          tabIndex={dockTab === 'history' ? 0 : -1}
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
          aria-selected={dockTab === 'control' ? 'true' : 'false'}
          aria-controls="panel-control"
          tabIndex={dockTab === 'control' ? 0 : -1}
          ref={controlTabRef}
          onClick={() => selectTab('control')}
          onKeyDown={onTabKeyDown}
        >
          <span className="tab-label">{t.control.controlTab}</span>
        </button>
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
          hidden={dockTab !== 'history'}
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
          hidden={dockTab !== 'control'}
        >
          <ControlPanel active={dockTab === 'control'} />
        </section>
      </div>
    </div>
  );
}
