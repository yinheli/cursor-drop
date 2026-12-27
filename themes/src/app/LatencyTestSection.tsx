import { useEffect, useRef, useState } from 'react';

import {
  LATENCY_SAMPLE_COUNT,
  classifyLatencyQuality,
  formatLatencyMs,
  summarizeLatency,
  type LatencyProbeResult,
  type LatencyQuality,
} from '../core/latencyTest';
import type { UiMessages } from '../i18n';

import { LatencyChart, LatencyChartPlaceholder } from './LatencyChart';
import { useApp } from './context';

type LatencyView =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; http: LatencyProbeResult; websocket: LatencyProbeResult };

export function LatencyTestSection() {
  const { client, state, t } = useApp();
  const authorized = state.phase === 'authorized';
  const [view, setView] = useState<LatencyView>({ status: 'idle' });
  const [qualityInfoOpen, setQualityInfoOpen] = useState(false);
  const runRef = useRef(0);
  const runningRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const qualityRef = useRef<HTMLSpanElement>(null);

  useEffect(
    () => () => {
      runRef.current++;
      runningRef.current = false;
    },
    [],
  );

  const running = view.status === 'running';
  let quality: LatencyQuality | 'unknown' | null = null;
  if (view.status === 'done') {
    quality = view.websocket.ok
      ? (classifyLatencyQuality(view.websocket.samples) ?? 'unknown')
      : 'unknown';
  }

  useEffect(() => {
    if (!qualityInfoOpen) return;
    const closeOnPointer = (event: PointerEvent) => {
      if (!qualityRef.current?.contains(event.target as Node)) {
        setQualityInfoOpen(false);
      }
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQualityInfoOpen(false);
    };
    document.addEventListener('pointerdown', closeOnPointer);
    document.addEventListener('keydown', closeOnKey);
    return () => {
      document.removeEventListener('pointerdown', closeOnPointer);
      document.removeEventListener('keydown', closeOnKey);
    };
  }, [qualityInfoOpen]);

  function setButtonProgress(percent: number): void {
    buttonRef.current?.style.setProperty(
      '--latency-progress',
      Math.min(100, Math.max(0, percent)).toFixed(1) + '%',
    );
  }

  async function runTest(): Promise<void> {
    if (runningRef.current || !authorized) return;
    runningRef.current = true;
    const run = ++runRef.current;
    setQualityInfoOpen(false);
    setButtonProgress(0);
    setView({ status: 'running' });
    client.play('tap');
    const total = LATENCY_SAMPLE_COUNT * 2;
    const report = (base: number) => (completed: number) => {
      if (run !== runRef.current) return;
      setButtonProgress(((base + completed) / total) * 100);
    };
    const http = await client.testHttpLatency(report(0));
    if (run !== runRef.current) return;
    const websocket = await client.testWebSocketLatency(report(LATENCY_SAMPLE_COUNT));
    if (run !== runRef.current) return;
    runningRef.current = false;
    setButtonProgress(100);
    setView({ status: 'done', http, websocket });
    if (http.ok && websocket.ok) client.play('delivered');
  }

  return (
    <section className="settings-group" data-settings-group="latency">
      <div className="settings-group-head">
        <h3>{t.latencyTest.title}</h3>
        {quality ? (
          <span className="latency-quality-wrap" ref={qualityRef}>
            <span
              className="latency-quality"
              data-latency-quality={quality}
              role="status"
              aria-label={`${t.latencyTest.qualityLabel}: ${t.latencyTest.quality[quality]}`}
            >
              {t.latencyTest.qualityLabel} · {t.latencyTest.quality[quality]}
            </span>
            <button
              className="latency-quality-info"
              type="button"
              data-latency-quality-info
              aria-label={t.latencyTest.qualityInfoAria}
              aria-expanded={qualityInfoOpen ? 'true' : 'false'}
              aria-controls="latencyQualityHint"
              onClick={() => setQualityInfoOpen((open) => !open)}
            >
              <svg
                viewBox="0 0 16 16"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="6.1" />
                <path d="M8 7.2v3.4" />
                <path d="M8 5.1h.01" />
              </svg>
            </button>
            {qualityInfoOpen ? (
              <span
                id="latencyQualityHint"
                className="latency-quality-tooltip"
                role="tooltip"
              >
                {t.latencyTest.qualityHint[quality]}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
      <div
        className={'latency-results' + (running ? ' is-running' : '')}
        data-latency-results
        aria-live="polite"
      >
        {view.status === 'done' ? (
          <>
            <LatencyRow
              key="http-done"
              kind="http"
              title={t.latencyTest.http}
              result={view.http}
              copy={t.latencyTest}
            />
            <LatencyRow
              key="websocket-done"
              kind="websocket"
              title={t.latencyTest.websocket}
              result={view.websocket}
              copy={t.latencyTest}
            />
          </>
        ) : (
          <>
            <LatencyPlaceholder key="http-pending" kind="http" title={t.latencyTest.http} copy={t.latencyTest} />
            <LatencyPlaceholder
              key="websocket-pending"
              kind="websocket"
              title={t.latencyTest.websocket}
              copy={t.latencyTest}
            />
          </>
        )}
      </div>
      <button
        ref={buttonRef}
        className="preview-btn latency-run"
        type="button"
        data-latency-run
        data-running={running ? 'true' : 'false'}
        aria-disabled={!authorized || running ? 'true' : 'false'}
        aria-busy={running ? 'true' : undefined}
        disabled={!authorized}
        onClick={() => {
          void runTest();
        }}
      >
        <span className="latency-run-label">
          {running
            ? t.latencyTest.running
            : view.status === 'done'
              ? t.latencyTest.retest
              : t.latencyTest.start}
        </span>
      </button>
    </section>
  );
}

function LatencyRow({
  kind,
  title,
  result,
  copy,
}: {
  kind: string;
  title: string;
  result: LatencyProbeResult;
  copy: UiMessages['latencyTest'];
}) {
  if (!result.ok) {
    return (
      <div className="latency-row" data-latency-row={kind}>
        <div className="latency-row-head">
          <strong>{title}</strong>
        </div>
        <p className="latency-error" role="alert">
          {copy.error(result.reason)}
        </p>
      </div>
    );
  }
  const summary = summarizeLatency(result.samples);
  if (!summary) {
    return (
      <div className="latency-row" data-latency-row={kind}>
        <div className="latency-row-head">
          <strong>{title}</strong>
        </div>
        <p className="latency-error" role="alert">
          {copy.error('server')}
        </p>
      </div>
    );
  }
  return (
    <div className="latency-row" data-latency-row={kind}>
      <div className="latency-row-head">
        <strong>{title}</strong>
      </div>
      <LatencyChart
        kind={kind}
        samples={result.samples}
        copy={copy}
        footer={
          <div className="latency-stats">
            <LatencyStat label={copy.median} value={formatLatencyMs(summary.medianMs)} />
            <LatencyStat label={copy.p95} value={formatLatencyMs(summary.p95Ms)} />
            <LatencyStat label={copy.stdDev} value={formatLatencyMs(summary.stdDevMs)} />
          </div>
        }
      />
    </div>
  );
}

function LatencyPlaceholder({
  kind,
  title,
  copy,
}: {
  kind: string;
  title: string;
  copy: UiMessages['latencyTest'];
}) {
  return (
    <div className="latency-row is-placeholder" data-latency-row={kind}>
      <div className="latency-row-head">
        <strong>{title}</strong>
      </div>
      <LatencyChartPlaceholder
        copy={copy}
        footer={
          <div className="latency-stats" aria-hidden="true">
            <LatencyStat label={copy.median} value="—" />
            <LatencyStat label={copy.p95} value="—" />
            <LatencyStat label={copy.stdDev} value="—" />
          </div>
        }
      />
    </div>
  );
}

function LatencyStat({ label, value }: { label: string; value: string }) {
  return (
    <span className="latency-stat">
      <span>{label}</span>
      <b>{value}</b>
    </span>
  );
}
