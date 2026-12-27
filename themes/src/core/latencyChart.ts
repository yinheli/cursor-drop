import { summarizeLatency, type LatencySummary } from './latencyTest';

export const LATENCY_CHART_WIDTH = 100;
export const LATENCY_CHART_HEIGHT = 38;

const MAX_PAD_Y = 4;

export interface LatencyChartGeometry {
  summary: LatencySummary;
  linePath: string;
  areaPath: string;
  averageY: number;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function fixed(value: number): string {
  return (Object.is(round(value), -0) ? 0 : round(value)).toFixed(2);
}

function validSamples(samples: number[]): number[] {
  return samples.filter(
    (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  );
}

// Projects one probe's samples onto its own vertical scale so the HTTP and
// control curves never share or distort each other's range.
export function buildLatencyChartGeometry(
  samples: number[],
  width = LATENCY_CHART_WIDTH,
  height = LATENCY_CHART_HEIGHT,
): LatencyChartGeometry | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const valid = validSamples(samples);
  const summary = summarizeLatency(valid);
  if (!summary) return null;

  const padY = Math.min(MAX_PAD_Y, height / 4);
  const innerHeight = height - padY * 2;
  const span = summary.maxMs - summary.minMs;

  const xAt = (index: number): number =>
    valid.length === 1 ? width / 2 : (index / (valid.length - 1)) * width;
  const yAt = (value: number): number =>
    span <= 0
      ? padY + innerHeight / 2
      : padY + ((summary.maxMs - value) / span) * innerHeight;

  const points = valid.map((value, index) => ({
    x: round(xAt(index)),
    y: round(yAt(value)),
  }));
  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${fixed(point.x)} ${fixed(point.y)}`)
    .join(' ');
  const baseline = height - Math.min(0.5, height / 4);
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath =
    `${linePath} L ${fixed(last.x)} ${fixed(baseline)} ` +
    `L ${fixed(first.x)} ${fixed(baseline)} Z`;

  return {
    summary,
    linePath,
    areaPath,
    averageY: round(yAt(summary.averageMs)),
  };
}
