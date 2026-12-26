import type { Language, UiMessages } from '../i18n';
import {
  formatCount,
  formatYearMonthDay,
  literaryComparison,
  peakPersona,
  rangeLabel,
  type CareTier,
  type HeatRange,
  type StatsSummary,
  type StatsWeeks,
} from '../core/stats';

export interface StatsHabitRow {
  label: string;
  value: string;
}

export interface StatsShareInput {
  summary: StatsSummary;
  heatRange: HeatRange;
  weeks: StatsWeeks;
  careTier: CareTier | null;
  habitRows: StatsHabitRow[];
  now: Date;
  lang: Language;
  stats: UiMessages['stats'];
  brandName: string;
}

interface ShareTokens {
  bg: string;
  glow1: string;
  glow2: string;
  frame: string;
  ink: string;
  muted: string;
  dim: string;
  line: string;
  accent: string;
  heat0: string;
  heat1: string;
  heat2: string;
  heat3: string;
  heat4: string;
  heatToday: string;
  heatFutureFill: string;
  heatFutureStroke: string;
  chartBar: string;
  chartZero: string;
  careRule: string;
  brandBeam: string;
  brandDot: string;
  fontUi: string;
  fontDisplay: string;
  fontLatin: string;
  fontMono: string;
}

const SHARE_W = 1080;
const FALLBACK_UI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const FALLBACK_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

function readTokens(): ShareTokens {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const fontUi = read('--stats-font-ui', FALLBACK_UI);
  return {
    bg: read('--stats-share-bg', '#08100e'),
    glow1: read('--stats-share-glow-1', 'rgba(45, 91, 73, .40)'),
    glow2: read('--stats-share-glow-2', 'rgba(34, 74, 82, .32)'),
    frame: read('--stats-share-frame', 'rgba(205, 231, 219, .11)'),
    ink: read('--stats-ink', '#e7efe9'),
    muted: read('--stats-muted', '#9aaba3'),
    dim: read('--stats-dim', '#8fa29a'),
    line: read('--stats-line', 'rgba(205, 231, 219, .13)'),
    accent: read('--stats-accent', '#9fe3bd'),
    heat0: read('--stats-heat-0', 'rgba(205, 231, 219, .065)'),
    heat1: read('--stats-heat-1', 'rgba(159, 227, 189, .20)'),
    heat2: read('--stats-heat-2', 'rgba(159, 227, 189, .38)'),
    heat3: read('--stats-heat-3', 'rgba(159, 227, 189, .62)'),
    heat4: read('--stats-heat-4', '#9fe3bd'),
    heatToday: read('--stats-heat-today', 'rgba(231, 239, 233, .5)'),
    heatFutureFill: read('--stats-heat-future-fill', 'rgba(205, 231, 219, .025)'),
    heatFutureStroke: read('--stats-heat-future-stroke', 'rgba(205, 231, 219, .05)'),
    chartBar: read('--stats-chart-bar', 'rgba(205, 231, 219, .16)'),
    chartZero: read('--stats-chart-zero', 'rgba(205, 231, 219, .10)'),
    careRule: read('--stats-care-rule', 'rgba(159, 227, 189, .42)'),
    brandBeam: read('--brand-beam', '#f6f3ea'),
    brandDot: read('--brand-dot', '#b8f56a'),
    fontUi,
    fontDisplay: read('--stats-font-display', fontUi),
    fontLatin: read('--stats-font-latin', fontUi),
    fontMono: read('--stats-font-mono', FALLBACK_MONO),
  };
}

function withAlpha(color: string, alpha: number): string {
  const value = color.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(value)) {
    let hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = Array.from(hex).map((c) => c + c).join('');
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  const match = value.match(/^rgba?\(([^)]+)\)$/i);
  if (match) {
    const parts = match[1].split(',').map((part) => part.trim());
    if (parts.length >= 3) return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
  }
  return `rgba(0, 0, 0, ${alpha})`;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) {
    chars.pop();
  }
  return chars.join('') + '…';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  tokens: ShareTokens,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  ctx.strokeStyle = tokens.brandBeam;
  ctx.lineWidth = 2.65;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(9.4, 6.6);
  ctx.lineTo(17.6, 6.6);
  ctx.moveTo(13.5, 6.6);
  ctx.lineTo(13.5, 25.4);
  ctx.moveTo(9.4, 25.4);
  ctx.lineTo(17.6, 25.4);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(23.9, 22.3, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = tokens.brandDot;
  ctx.fill();
  ctx.restore();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of String(text).split('\n')) {
    if (!paragraph) {
      lines.push('');
      continue;
    }
    const tokens =
      paragraph.match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|\S+|\s+/g) ?? [];
    let line = '';
    const pushLine = () => {
      lines.push(line.trimEnd());
      line = '';
    };
    for (const token of tokens) {
      if (/^\s+$/.test(token)) {
        if (line) line += ' ';
        continue;
      }
      const candidate = line + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) pushLine();
      if (ctx.measureText(token).width <= maxWidth) {
        line = token;
        continue;
      }
      let chunk = '';
      for (const ch of Array.from(token)) {
        if (ctx.measureText(chunk + ch).width <= maxWidth || !chunk) chunk += ch;
        else {
          lines.push(chunk);
          chunk = ch;
        }
      }
      line = chunk;
    }
    if (line) pushLine();
    else if (!lines.length) lines.push('');
  }
  return lines.length ? lines : [''];
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
): number {
  let cursorY = y;
  for (const line of lines) {
    ctx.fillText(line, x, cursorY);
    cursorY += lineHeight;
  }
  return cursorY - lineHeight;
}

export function buildStatsShareImage(input: StatsShareInput): string | null {
  const { summary, heatRange, weeks, careTier, habitRows, now, lang, stats, brandName } = input;
  const tokens = readTokens();
  const fontUi = tokens.fontUi;
  const fontDisplay = tokens.fontDisplay;
  const fontLatin = tokens.fontLatin;
  const fontMono = tokens.fontMono;

  const px = 72;
  const rightEdge = SHARE_W - px;

  const labelCol = 42;
  const baseGridX = px + labelCol;
  const gridAreaW = rightEdge - baseGridX;
  const gap = weeks >= 40 ? 4 : weeks >= 20 ? 5 : 6;
  const cell = Math.min(52, (gridAreaW - gap * (weeks - 1)) / weeks);
  const gridWidth = weeks * cell + (weeks - 1) * gap;
  const gridX = baseGridX + (gridAreaW - gridWidth) / 2;
  const gridTop = 274;
  const gridHeight = 7 * cell + 6 * gap;
  const gridBottom = gridTop + gridHeight;

  const line2Y = gridBottom + 82;
  const statNumberY = line2Y + 92;
  const statLabelY = line2Y + 134;
  const line3Y = line2Y + 214;

  const hoursHeadY = line3Y + 62;
  const hoursTop = line3Y + 100;
  const hoursH = 150;
  const hoursBaseline = hoursTop + hoursH;
  const hoursAxisY = hoursBaseline + 34;
  const hoursNoteY = hoursBaseline + 82;
  const line4Y = hoursBaseline + 128;

  const habitsHeadY = line4Y + 62;
  const habitsStartY = line4Y + 108;
  const habitRowH = 62;
  const habitsEndY = habitsStartY + habitRows.length * habitRowH;
  const line5Y = habitsEndY + 2;

  const care = careTier ? stats.care[careTier] : null;
  const careTop = line5Y + 42;
  const quoteX = px + 24;
  const careMaxWidth = rightEdge - quoteX;

  const canvas = document.createElement('canvas');
  canvas.width = SHARE_W;
  canvas.height = 200;
  const maybeCtx = canvas.getContext('2d');
  if (!maybeCtx) return null;
  const ctx: CanvasRenderingContext2D = maybeCtx;

  let careLines: string[] = [];
  if (care) {
    ctx.font = `400 24px ${fontUi}`;
    careLines = wrapLines(ctx, care.sub, careMaxWidth);
  }
  const careLastBaseline = care ? careTop + 110 + Math.max(0, careLines.length - 1) * 42 : line5Y;
  const footerLineY = care ? careLastBaseline + 88 : line5Y + 64;
  const footCenterY = footerLineY + 54;
  const togetherY = footCenterY + 46;
  const shareHeight = Math.ceil(togetherY + 50);

  canvas.height = shareHeight;

  ctx.fillStyle = tokens.bg;
  ctx.fillRect(0, 0, SHARE_W, shareHeight);
  let grad = ctx.createRadialGradient(120, 0, 0, 120, 0, 1150);
  grad.addColorStop(0, tokens.glow1);
  grad.addColorStop(1, withAlpha(tokens.glow1, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SHARE_W, shareHeight);
  grad = ctx.createRadialGradient(SHARE_W, shareHeight, 0, SHARE_W, shareHeight, 1050);
  grad.addColorStop(0, tokens.glow2);
  grad.addColorStop(1, withAlpha(tokens.glow2, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SHARE_W, shareHeight);

  roundRect(ctx, 30, 30, SHARE_W - 60, shareHeight - 60, 28);
  ctx.strokeStyle = tokens.frame;
  ctx.lineWidth = 2;
  ctx.stroke();

  function hairline(y: number): void {
    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, y);
    ctx.lineTo(rightEdge, y);
    ctx.stroke();
  }

  drawBrandMark(ctx, tokens, px, 86, 40);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = tokens.ink;
  ctx.font = `600 36px ${fontDisplay}`;
  ctx.fillText(brandName, px + 54, 108);
  const brandWidth = ctx.measureText(brandName).width;
  const sepX = px + 54 + brandWidth + 22;
  ctx.strokeStyle = tokens.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sepX, 93);
  ctx.lineTo(sepX, 123);
  ctx.stroke();
  ctx.fillStyle = tokens.muted;
  ctx.font = `400 23px ${fontUi}`;
  ctx.fillText(stats.title, sepX + 18, 109);
  hairline(160);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = tokens.ink;
  ctx.font = `500 27px ${fontDisplay}`;
  ctx.fillText(stats.rhythmTitle, px, 216);
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 19px ${fontMono}`;
  ctx.textAlign = 'right';
  ctx.fillText(rangeLabel(weeks, lang), rightEdge, 215);
  ctx.textAlign = 'left';

  const monthFontSize = weeks >= 40 ? 15 : weeks >= 20 ? 16 : 18;
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 ${monthFontSize}px ${fontLatin}`;
  for (const month of heatRange.monthLabels) {
    const x = gridX + month.col * (cell + gap);
    if (month.end) {
      ctx.textAlign = 'right';
      ctx.fillText(month.label, x + cell + (month.col === weeks - 1 ? 0 : gap), 250);
      ctx.textAlign = 'left';
    } else {
      ctx.fillText(month.label, x, 250);
    }
  }

  const dayFontSize = weeks >= 40 ? 15 : 18;
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 ${dayFontSize}px ${fontUi}`;
  ctx.textAlign = 'right';
  const weekdayRows = [0, 2, 4];
  for (let i = 0; i < weekdayRows.length; i++) {
    const row = weekdayRows[i];
    const y = gridTop + row * (cell + gap) + cell / 2 + dayFontSize * 0.34;
    ctx.fillText(stats.weekdays[i], gridX - 16, y);
  }
  ctx.textAlign = 'left';

  const levelColors = [tokens.heat0, tokens.heat1, tokens.heat2, tokens.heat3, tokens.heat4];
  const radius = Math.max(2.5, Math.min(8, cell * 0.16));
  for (let col = 0; col < weeks; col++) {
    const column = heatRange.columns[col];
    if (!column) continue;
    for (let row = 0; row < 7; row++) {
      const item = column[row];
      const x = gridX + col * (cell + gap);
      const y = gridTop + row * (cell + gap);
      if (!item || item.isFuture) {
        roundRect(ctx, x, y, cell, cell, radius);
        ctx.fillStyle = tokens.heatFutureFill;
        ctx.fill();
        ctx.strokeStyle = tokens.heatFutureStroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        continue;
      }
      roundRect(ctx, x, y, cell, cell, radius);
      ctx.fillStyle = levelColors[item.level] || levelColors[0];
      ctx.fill();
      if (item.isToday) {
        roundRect(ctx, x + 0.75, y + 0.75, cell - 1.5, cell - 1.5, Math.max(2, radius - 0.5));
        ctx.strokeStyle = tokens.heatToday;
        ctx.lineWidth = Math.min(1.8, Math.max(1, cell * 0.07));
        ctx.stroke();
      }
    }
  }

  ctx.fillStyle = tokens.muted;
  ctx.font = `400 21px ${fontLatin}`;
  ctx.fillText(
    fitText(ctx, stats.readoutDefault(heatRange.longestStreak, heatRange.currentStreak), rightEdge - px - 170),
    px,
    gridBottom + 46,
  );

  ctx.font = `400 17px ${fontUi}`;
  ctx.fillStyle = tokens.dim;
  const legendY = gridBottom + 46;
  ctx.textAlign = 'right';
  ctx.fillText(stats.legendMore, rightEdge, legendY);
  const legendMoreW = ctx.measureText(stats.legendMore).width;
  let lx = rightEdge - legendMoreW - 10;
  const sw = 14;
  for (let i = 4; i >= 0; i--) {
    lx -= sw;
    roundRect(ctx, lx, legendY - 12, sw, sw, 3);
    ctx.fillStyle = levelColors[i];
    ctx.fill();
    lx -= 5;
  }
  lx -= 4;
  ctx.fillStyle = tokens.dim;
  ctx.textAlign = 'right';
  ctx.fillText(stats.legendLess, lx, legendY);
  ctx.textAlign = 'left';
  hairline(line2Y);

  const statCols = [
    { x: px, number: formatCount(summary.totalMessages), label: stats.totals.messages },
    { x: px + 312, number: formatCount(summary.totalChars), label: stats.totals.chars },
    { x: px + 624, number: formatCount(summary.activeDays), label: stats.totals.activeDays },
  ];
  ctx.fillStyle = tokens.ink;
  ctx.font = `500 54px ${fontLatin}`;
  for (const item of statCols) ctx.fillText(item.number, item.x, statNumberY);
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 21px ${fontUi}`;
  for (const item of statCols) ctx.fillText(item.label, item.x, statLabelY);
  ctx.font = `400 18px ${fontUi}`;
  const allTimeCompare = literaryComparison(summary.allTimeChars, lang);
  const allTimeLine =
    stats.allTimeLine(formatCount(summary.allTimeMessages), formatCount(summary.allTimeChars)) +
    (allTimeCompare ? ` · ${allTimeCompare}` : '');
  ctx.fillText(fitText(ctx, allTimeLine, rightEdge - px), px, line2Y + 170);
  ctx.strokeStyle = tokens.line;
  ctx.lineWidth = 1.5;
  for (const dividerX of [px + 300, px + 612]) {
    ctx.beginPath();
    ctx.moveTo(dividerX, line2Y + 36);
    ctx.lineTo(dividerX, line2Y + 144);
    ctx.stroke();
  }
  hairline(line3Y);

  ctx.fillStyle = tokens.ink;
  ctx.font = `500 27px ${fontDisplay}`;
  ctx.fillText(stats.hoursTitle, px, hoursHeadY);
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 19px ${fontMono}`;
  ctx.textAlign = 'right';
  ctx.fillText(stats.hoursMeta, rightEdge, hoursHeadY - 1);
  ctx.textAlign = 'left';

  const hoursAreaW = rightEdge - px;
  const barGap = 6;
  const barW = (hoursAreaW - barGap * 23) / 24;
  const maxHourCount = Math.max(1, ...summary.hourCounts);
  for (let hour = 0; hour < 24; hour++) {
    const count = summary.hourCounts[hour] || 0;
    const h = count === 0 ? 4 : Math.max(8, (count / maxHourCount) * hoursH);
    const x = px + hour * (barW + barGap);
    const y = hoursBaseline - h;
    roundRect(ctx, x, y, barW, h, Math.min(4, barW / 3));
    ctx.fillStyle =
      hour === summary.peakHour && count > 0
        ? withAlpha(tokens.accent, 0.68)
        : count === 0
          ? tokens.chartZero
          : tokens.chartBar;
    ctx.fill();
  }
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 18px ${fontMono}`;
  ctx.textAlign = 'left';
  ctx.fillText(stats.hoursAxis[0], px, hoursAxisY);
  ctx.textAlign = 'center';
  for (const index of [1, 2, 3]) {
    const hour = index * 6;
    const centerX = px + hour * (barW + barGap) + barW / 2;
    ctx.fillText(stats.hoursAxis[index], centerX, hoursAxisY);
  }
  ctx.textAlign = 'right';
  ctx.fillText(stats.hoursAxis[4], rightEdge, hoursAxisY);
  ctx.textAlign = 'left';
  ctx.fillStyle = tokens.muted;
  ctx.font = `400 22px ${fontUi}`;
  const peakCount = summary.hourCounts[summary.peakHour] || 0;
  const hourNote =
    peakCount > 0
      ? stats.hourPeakNote(
          summary.peakHour,
          peakCount,
          stats.personas[peakPersona(summary.peakHour)],
        )
      : '';
  if (hourNote) ctx.fillText(fitText(ctx, hourNote, rightEdge - px), px, hoursNoteY);
  hairline(line4Y);

  ctx.fillStyle = tokens.ink;
  ctx.font = `500 27px ${fontDisplay}`;
  ctx.fillText(stats.habitsTitle, px, habitsHeadY);
  ctx.font = `400 24px ${fontUi}`;
  for (let i = 0; i < habitRows.length; i++) {
    const rowTop = habitsStartY + i * habitRowH;
    const baseline = rowTop + 34;
    if (i > 0) hairline(rowTop - 10);
    ctx.fillStyle = tokens.muted;
    ctx.textAlign = 'left';
    const label = fitText(ctx, habitRows[i].label, 320);
    ctx.fillText(label, px, baseline);
    const valueWidth = Math.max(80, rightEdge - px - ctx.measureText(label).width - 36);
    ctx.fillStyle = tokens.ink;
    ctx.textAlign = 'right';
    ctx.fillText(fitText(ctx, habitRows[i].value, valueWidth), rightEdge, baseline);
  }
  ctx.textAlign = 'left';
  hairline(line5Y);

  if (care) {
    ctx.fillStyle = tokens.dim;
    ctx.font = `500 19px ${fontUi}`;
    ctx.fillText(stats.careKicker, quoteX, careTop + 8);
    ctx.fillStyle = tokens.ink;
    ctx.font = `500 31px ${fontUi}`;
    ctx.fillText(fitText(ctx, care.line, careMaxWidth), quoteX, careTop + 62);
    ctx.fillStyle = tokens.muted;
    ctx.font = `400 24px ${fontUi}`;
    const lastY = drawLines(ctx, careLines, quoteX, careTop + 110, 42);
    roundRect(ctx, px, careTop, 3, lastY - careTop + 20, 1.5);
    ctx.fillStyle = tokens.careRule;
    ctx.fill();
  }

  hairline(footerLineY);
  drawBrandMark(ctx, tokens, px, footCenterY - 13, 28);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tokens.ink;
  ctx.font = `600 24px ${fontDisplay}`;
  ctx.fillText(brandName, px + 40, footCenterY);
  const footerBrandWidth = ctx.measureText(brandName).width;
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 18px ${fontUi}`;
  const taglineX = px + 40 + footerBrandWidth + 16;
  const taglineMax = Math.max(120, rightEdge - taglineX);
  ctx.fillText(fitText(ctx, stats.share.footerTagline, taglineMax), taglineX, footCenterY + 1);
  ctx.textBaseline = 'alphabetic';
  const firstDay = summary.firstDay ?? now;
  const together = stats.togetherLine(
    summary.daysTogether,
    formatYearMonthDay(firstDay, lang),
  );
  ctx.fillStyle = tokens.dim;
  ctx.font = `400 17px ${fontUi}`;
  ctx.fillText(fitText(ctx, together, rightEdge - px), px, togetherY);

  return canvas.toDataURL('image/png');
}
