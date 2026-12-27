import type { ReactNode } from 'react';

import {
  buildLatencyChartGeometry,
  LATENCY_CHART_HEIGHT,
  LATENCY_CHART_WIDTH,
} from '../core/latencyChart';
import { formatLatencyMs } from '../core/latencyTest';
import type { UiMessages } from '../i18n';

export function LatencyChart({
  kind,
  samples,
  copy,
  footer,
}: {
  kind: string;
  samples: number[];
  copy: UiMessages['latencyTest'];
  footer?: ReactNode;
}) {
  const geometry = buildLatencyChartGeometry(samples);
  if (!geometry) return null;
  const gradientId = `latency-chart-area-${kind}`;

  return (
    <div className="latency-chart" data-latency-chart={kind}>
      <div className="latency-chart-scale">
        <span>
          <span className="latency-chart-scale-label">{copy.worst}</span>
          <b>{formatLatencyMs(geometry.summary.maxMs)}</b>
        </span>
        <span className="latency-chart-scale-average">
          <span className="latency-chart-scale-label">{copy.average}</span>
          <b>{formatLatencyMs(geometry.summary.averageMs)}</b>
        </span>
        <span>
          <span className="latency-chart-scale-label">{copy.best}</span>
          <b>{formatLatencyMs(geometry.summary.minMs)}</b>
        </span>
      </div>
      <div className="latency-chart-plot" aria-hidden="true">
        <i
          className="latency-chart-average"
          style={{ top: `${(geometry.averageY / LATENCY_CHART_HEIGHT) * 100}%` }}
        />
        <svg
          className="latency-chart-svg"
          viewBox={`0 0 ${LATENCY_CHART_WIDTH} ${LATENCY_CHART_HEIGHT}`}
          preserveAspectRatio="none"
          focusable="false"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="latency-chart-area-start" />
              <stop offset="1" className="latency-chart-area-end" />
            </linearGradient>
          </defs>
          <path
            className="latency-chart-axis"
            d={`M 0 0.5 V ${LATENCY_CHART_HEIGHT - 0.5} H ${LATENCY_CHART_WIDTH}`}
            vectorEffect="non-scaling-stroke"
          />
          <path
            className="latency-chart-area"
            d={geometry.areaPath}
            fill={`url(#${gradientId})`}
          />
          <path
            className="latency-chart-line"
            d={geometry.linePath}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      {footer}
    </div>
  );
}

export function LatencyChartPlaceholder({
  copy,
  footer,
}: {
  copy: UiMessages['latencyTest'];
  footer?: ReactNode;
}) {
  return (
    <div className="latency-chart is-placeholder" aria-hidden="true">
      <div className="latency-chart-scale">
        <span>
          <span className="latency-chart-scale-label">{copy.worst}</span>
          <b>—</b>
        </span>
        <span className="latency-chart-scale-average">
          <span className="latency-chart-scale-label">{copy.average}</span>
          <b>—</b>
        </span>
        <span>
          <span className="latency-chart-scale-label">{copy.best}</span>
          <b>—</b>
        </span>
      </div>
      <div className="latency-chart-plot">
        <svg
          className="latency-chart-svg"
          viewBox={`0 0 ${LATENCY_CHART_WIDTH} ${LATENCY_CHART_HEIGHT}`}
          preserveAspectRatio="none"
          focusable="false"
        >
          <path
            className="latency-chart-axis"
            d={`M 0 0.5 V ${LATENCY_CHART_HEIGHT - 0.5} H ${LATENCY_CHART_WIDTH}`}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      {footer}
    </div>
  );
}
