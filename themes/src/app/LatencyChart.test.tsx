/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { ui } from '../i18n';
import { LatencyChart, LatencyChartPlaceholder } from './LatencyChart';

const copy = ui.zh.latencyTest;

describe('latency charts', () => {
  test('renders independent SVG curves for each probe', () => {
    const http = renderToStaticMarkup(
      <LatencyChart kind="http" samples={[10, 20, 30]} copy={copy} />,
    );
    const websocket = renderToStaticMarkup(
      <LatencyChart kind="websocket" samples={[100, 300, 200, 250]} copy={copy} />,
    );

    expect(http).toContain('data-latency-chart="http"');
    expect(websocket).toContain('data-latency-chart="websocket"');
    expect(http).toContain('latency-chart-line');
    expect(websocket).toContain('latency-chart-line');
    expect(http).toContain('最好');
    expect(http).toContain('最坏');
    expect(http).toContain('30 ms');
    expect(http).toContain('平均');
    expect(http).toContain('20 ms');
    expect(websocket).toContain('300 ms');
    expect(http).not.toBe(websocket);
  });

  test('placeholder keeps the chart footprint without drawing data', () => {
    const html = renderToStaticMarkup(<LatencyChartPlaceholder copy={copy} />);
    expect(html).toContain('is-placeholder');
    expect(html).toContain('latency-chart-axis');
    expect(html).not.toContain('latency-chart-line');
    expect(html).not.toContain('latency-chart-dot');
  });
});
