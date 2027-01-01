import { useEffect, useRef, useState } from 'react';

import { useApp } from './context';

function summaryText(app: string, context: string, anchor: string): string {
  return [app, context, anchor].filter(Boolean).join(' ');
}

// Same arrow as the Nightflight send button.
function ArrowIcon() {
  return (
    <svg
      className="target-strip-arrow"
      viewBox="0 0 24 24"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h13M12.5 6.5L18 12l-5.5 5.5" />
    </svg>
  );
}

export function TargetStrip({ detailsId = 'target-strip-details' }: { detailsId?: string } = {}) {
  const { state, t } = useApp();
  const target = state.target;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const previousRef = useRef<string | null>(null);
  const flashTimerRef = useRef(0);

  const stateName = target ? target.state : 'unknown';
  const app =
    target && target.line.app.trim().length > 0 ? target.line.app : t.target.unknown;
  const context = target ? target.line.context : '';
  const rawAnchor = target ? target.line.anchor : '';
  const anchor =
    rawAnchor && rawAnchor.trim().toLowerCase() !== app.trim().toLowerCase() ? rawAnchor : '';
  const details = target && target.state === 'target' ? target.details : [];
  const expandable = stateName === 'target' && details.length > 0;
  const signature = target ? JSON.stringify(target) : '';

  useEffect(() => {
    const prev = previousRef.current;
    previousRef.current = signature;
    if (!prev || prev === signature) return;
    let prevState = '';
    try {
      prevState = prev ? (JSON.parse(prev) as { state?: string }).state || '' : '';
    } catch {
      prevState = '';
    }
    const root = rootRef.current;
    if (root) {
      root.classList.remove('is-flash');
      window.clearTimeout(flashTimerRef.current);
      if (prevState === 'target' && stateName === 'target') {
        // Restart the animation for rapid target changes.
        void root.offsetWidth;
        root.classList.add('is-flash');
        flashTimerRef.current = window.setTimeout(() => root.classList.remove('is-flash'), 700);
      }
    }
  }, [signature, stateName]);

  useEffect(
    () => () => {
      window.clearTimeout(flashTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!expandable && open) setOpen(false);
  }, [expandable, open]);

  const summary = summaryText(app, context, anchor);

  if (!expandable) {
    return (
      <div
        ref={rootRef}
        className="target-strip"
        data-state={stateName}
        role="status"
        aria-label={t.target.aria}
      >
        <span className="target-strip-line target-strip-placeholder">
          {stateName === 'target' ? (
            <ArrowIcon />
          ) : (
            <span className="target-strip-arrow" aria-hidden="true">
              —
            </span>
          )}
          <span className="target-strip-app">{app}</span>
          {context ? <span className="target-strip-context">{context}</span> : null}
          {anchor ? <span className="target-strip-anchor">{anchor}</span> : null}
        </span>
        <p className="sr-only" aria-live="polite">
          {summary}
        </p>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className="target-strip"
      data-state={stateName}
      data-open={open ? 'true' : 'false'}
    >
      <button
        type="button"
        className="target-strip-line target-strip-toggle"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        aria-label={
          open
            ? `${t.target.closeAria}: ${summary}`
            : `${t.target.openAria}: ${summary}`
        }
        onClick={() => setOpen((value) => !value)}
      >
        <ArrowIcon />
        <span className="target-strip-app">{app}</span>
        {context ? <span className="target-strip-context">{context}</span> : null}
        {context && anchor ? (
          <span className="target-strip-sep" aria-hidden="true">
            ›
          </span>
        ) : null}
        {anchor ? <span className="target-strip-anchor">{anchor}</span> : null}
        <svg
          className="target-strip-chev"
          viewBox="0 0 24 24"
          width="9"
          height="9"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <dl className="target-strip-details" id={detailsId}>
          {details.map((row, index) => (
            <div className="target-strip-row" key={`${index}-${row.label}`}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {t.target.aria}: {summary}
      </p>
    </div>
  );
}
