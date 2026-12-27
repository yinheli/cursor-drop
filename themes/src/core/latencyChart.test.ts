/// <reference types="bun" />
import { describe, expect, it } from 'bun:test';

import {
  buildLatencyChartGeometry,
  LATENCY_CHART_HEIGHT,
  LATENCY_CHART_WIDTH,
} from './latencyChart';

describe('latency chart geometry', () => {
  it('projects each probe onto its own vertical scale', () => {
    const low = buildLatencyChartGeometry([10, 20, 30]);
    const high = buildLatencyChartGeometry([100, 200, 300]);
    expect(low).not.toBeNull();
    expect(high).not.toBeNull();

    // Same shape scaled independently: absolute values only appear in labels.
    expect(low!.linePath).toBe(high!.linePath);
    expect(low!.summary.maxMs).toBe(30);
    expect(high!.summary.maxMs).toBe(300);
    expect(low!.linePath).toBe('M0.00 34.00 L50.00 19.00 L100.00 4.00');
    expect(low!.areaPath).toContain('L 100.00 37.50 L 0.00 37.50 Z');
    expect(low!.averageY).toBe(19);
  });

  it('keeps distinct sample shapes on the same axes', () => {
    const rising = buildLatencyChartGeometry([10, 20, 30]);
    const peak = buildLatencyChartGeometry([10, 30, 20]);
    expect(rising!.linePath).not.toBe(peak!.linePath);
    expect(peak!.summary.averageMs).toBeCloseTo(20, 5);
    expect(peak!.averageY).toBe(19);
  });

  it('centers a flat or single-sample series instead of dividing by zero', () => {
    const flat = buildLatencyChartGeometry([25, 25, 25]);
    expect(flat).not.toBeNull();
    expect(flat!.linePath).toBe('M0.00 19.00 L50.00 19.00 L100.00 19.00');
    expect(Number.isFinite(flat!.averageY)).toBe(true);

    const single = buildLatencyChartGeometry([12]);
    expect(single).not.toBeNull();
    expect(single!.linePath).toBe('M50.00 19.00');
  });

  it('ignores invalid samples and rejects empty or invalid dimensions', () => {
    const cleaned = buildLatencyChartGeometry([10, Number.NaN, -4, 30]);
    expect(cleaned).not.toBeNull();
    expect(cleaned!.summary.minMs).toBe(10);
    expect(cleaned!.summary.maxMs).toBe(30);

    expect(buildLatencyChartGeometry([Number.NaN, -4])).toBeNull();
    expect(buildLatencyChartGeometry([10], 0, LATENCY_CHART_HEIGHT)).toBeNull();
    expect(buildLatencyChartGeometry([10], LATENCY_CHART_WIDTH, -1)).toBeNull();
  });
});
