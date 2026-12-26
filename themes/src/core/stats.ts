import { formatCount, type Language } from '../i18n';
import type { StatsData, StatsHour, StatsRange, StatsTotal } from './clientTypes';

export type { StatsData, StatsHour, StatsRange, StatsTotal } from './clientTypes';

export type CareTier = 'heavy' | 'night' | 'steady';

export interface DayStats {
  key: string;
  date: Date;
  count: number;
  chars: number;
}

export interface StatsSummary {
  firstAt: number | null;
  firstDay: Date | null;
  daysTogether: number;
  allTimeMessages: number;
  allTimeChars: number;
  careTier: CareTier | null;
  totalMessages: number;
  totalChars: number;
  activeDays: number;
  bestDay: DayStats | null;
  days: Map<string, DayStats>;
  hourCounts: number[];
  peakHour: number;
  longestChars: number;
  topDevice: string | null;
}

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

export interface HeatCell {
  key: string | null;
  date: Date | null;
  count: number;
  chars: number;
  level: HeatLevel;
  isToday: boolean;
  isFuture: boolean;
}

export interface HeatMonthLabel {
  col: number;
  label: string;
  end: boolean;
}

export interface HeatRange {
  weeks: number;
  start: Date;
  columns: HeatCell[][];
  monthLabels: HeatMonthLabel[];
  longestStreak: number;
  currentStreak: number;
}

export const STATS_RANGES = [13, 26, 52] as const;
export type StatsWeeks = (typeof STATS_RANGES)[number];
export const DEFAULT_STATS_WEEKS: StatsWeeks = 13;

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 24 * 60 * 60 * 1000;
const NIGHT_START_HOUR = 23;
const NIGHT_END_HOUR = 5;
const HEAVY_NIGHT_SHARE = 0.2;
const HEAVY_NIGHT_MIN = 3;

function finiteCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

export { formatCount };

export function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function startOfLocalDay(date: Date): Date {
  const next = new Date(date.getTime());
  next.setHours(0, 0, 0, 0);
  return next;
}

export function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function formatMonthDay(date: Date, lang: Language): string {
  if (lang === 'en') return `${MONTHS_EN[date.getMonth()]} ${date.getDate()}`;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

export function formatYearMonthDay(date: Date, lang: Language): string {
  if (lang === 'en') return `${MONTHS_EN[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

interface LiteraryWorkZh {
  chars: number;
  title: string;
  unit: '首' | '篇' | '部';
}

interface LiteraryWorkEn {
  chars: number;
  title: string;
}

const LITERARY_WORKS_ZH: LiteraryWorkZh[] = [
  { chars: 20, title: '静夜思', unit: '首' },
  { chars: 81, title: '陋室铭', unit: '篇' },
  { chars: 360, title: '岳阳楼记', unit: '篇' },
  { chars: 1500, title: '背影', unit: '篇' },
  { chars: 5000, title: '故乡', unit: '篇' },
  { chars: 16000, title: '论语', unit: '部' },
  { chars: 25000, title: '小王子', unit: '部' },
  { chars: 40000, title: '老人与海', unit: '部' },
  { chars: 120000, title: '活着', unit: '部' },
  { chars: 300000, title: '百年孤独', unit: '部' },
  { chars: 730000, title: '红楼梦', unit: '部' },
  { chars: 1300000, title: '战争与和平', unit: '部' },
  { chars: 2400000, title: '追忆似水年华', unit: '部' },
];

const LITERARY_WORKS_EN: LiteraryWorkEn[] = [
  { chars: 800, title: 'Goodnight Moon' },
  { chars: 9500, title: 'The Cat in the Hat' },
  { chars: 100000, title: 'The Little Prince' },
  { chars: 180000, title: 'Animal Farm' },
  { chars: 280000, title: 'The Great Gatsby' },
  { chars: 460000, title: "Harry Potter and the Sorcerer's Stone" },
  { chars: 1200000, title: 'Harry Potter and the Deathly Hallows' },
  { chars: 2700000, title: 'The Lord of the Rings' },
  { chars: 3500000, title: 'War and Peace' },
  { chars: 7200000, title: 'In Search of Lost Time' },
];

function nearestWork<T extends { chars: number }>(works: T[], chars: number): T {
  let best = works[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const work of works) {
    const distance = Math.abs(Math.log(chars / work.chars));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = work;
    }
  }
  return best;
}

export function literaryComparison(chars: number, lang: Language): string | null {
  if (!Number.isFinite(chars) || chars <= 0) return null;
  if (lang === 'en') {
    const works = LITERARY_WORKS_EN;
    const smallest = works[0];
    if (chars < smallest.chars * 0.5) return `Shorter than ${smallest.title}`;
    const best = nearestWork(works, chars);
    const count = Math.max(1, Math.round(chars / best.chars));
    return count === 1
      ? `Roughly the length of ${best.title}`
      : `Roughly the length of ${formatCount(count)} copies of ${best.title}`;
  }
  const works = LITERARY_WORKS_ZH;
  const smallest = works[0];
  if (chars < smallest.chars * 0.5) {
    return `还不到 1 ${smallest.unit}《${smallest.title}》`;
  }
  const best = nearestWork(works, chars);
  const count = Math.max(1, Math.round(chars / best.chars));
  return `约等于 ${formatCount(count)} ${best.unit}《${best.title}》`;
}

export function shortRangeLabel(weeks: StatsWeeks, lang: Language): string {
  if (lang === 'en') {
    if (weeks === 13) return '3 months';
    if (weeks === 26) return '6 months';
    return '1 year';
  }
  if (weeks === 13) return '3 个月';
  if (weeks === 26) return '6 个月';
  return '1 年';
}

export function rangeLabel(weeks: StatsWeeks, lang: Language): string {
  if (lang === 'en') {
    if (weeks === 13) return 'Past 3 months';
    if (weeks === 26) return 'Past 6 months';
    return 'Past 1 year';
  }
  if (weeks === 13) return '过去 3 个月';
  if (weeks === 26) return '过去 6 个月';
  return '过去 1 年';
}

export function normalizeStats(value: unknown): StatsData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.ranges) || raw.ranges.length !== STATS_RANGES.length) return null;
  if (!Array.isArray(raw.hours)) return null;

  let firstAt: number | null = null;
  if (typeof raw.firstAt === 'number' && Number.isFinite(raw.firstAt) && raw.firstAt >= 0) {
    firstAt = Math.floor(raw.firstAt);
  }

  if (!raw.total || typeof raw.total !== 'object' || Array.isArray(raw.total)) return null;
  const rawTotal = raw.total as Record<string, unknown>;
  const totalMessages = finiteCount(rawTotal.messages);
  const totalChars = finiteCount(rawTotal.chars);
  if (totalMessages === null || totalChars === null) return null;
  const total: StatsTotal = { messages: totalMessages, chars: totalChars };

  const ranges: StatsRange[] = [];
  for (let index = 0; index < STATS_RANGES.length; index++) {
    const entry = raw.ranges[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const range = entry as Record<string, unknown>;
    const messages = finiteCount(range.messages);
    const chars = finiteCount(range.chars);
    const longestChars = finiteCount(range.longestChars ?? 0);
    if (messages === null || chars === null || longestChars === null) return null;
    const topDevice =
      typeof range.topDevice === 'string' && range.topDevice.trim() ? range.topDevice : null;
    ranges.push({ weeks: STATS_RANGES[index], messages, chars, longestChars, topDevice });
  }

  const hours: StatsHour[] = [];
  for (const entry of raw.hours) {
    if (!Array.isArray(entry) || entry.length < 3) continue;
    const ts = entry[0];
    const count = finiteCount(entry[1]);
    const chars = finiteCount(entry[2]);
    if (typeof ts !== 'number' || !Number.isFinite(ts)) continue;
    if (count === null || chars === null || count === 0) continue;
    hours.push([Math.trunc(ts), count, chars]);
  }
  hours.sort((a, b) => a[0] - b[0]);

  return { firstAt, total, ranges, hours };
}

export function careTierFor(
  hourCounts: number[],
  totalMessages: number,
): CareTier | null {
  if (totalMessages <= 0) return null;
  let nightCount = hourCounts[NIGHT_START_HOUR] || 0;
  for (let h = 0; h < NIGHT_END_HOUR; h++) nightCount += hourCounts[h] || 0;
  if (nightCount <= 0) return 'steady';
  const nightShare = nightCount / totalMessages;
  if (nightCount >= HEAVY_NIGHT_MIN && nightShare >= HEAVY_NIGHT_SHARE) return 'heavy';
  return 'night';
}

export function rangeStartFor(now: Date, weeks: number): Date {
  const today = startOfLocalDay(now);
  const mondayOffset = (today.getDay() + 6) % 7;
  const thisMonday = addLocalDays(today, -mondayOffset);
  return addLocalDays(thisMonday, -(weeks - 1) * 7);
}

export function buildStatsSummary(
  data: StatsData,
  now = new Date(),
  weeks: number = DEFAULT_STATS_WEEKS,
): StatsSummary {
  const rangeScalars = data.ranges.find((range) => range.weeks === weeks) ?? null;
  const rangeStart = rangeStartFor(now, weeks);
  const rangeStartMs = rangeStart.getTime();

  const days = new Map<string, DayStats>();
  const hourCounts = new Array<number>(24).fill(0);

  for (const [ts, count, chars] of data.hours) {
    if (count <= 0) continue;
    if (ts < rangeStartMs) continue;
    const date = new Date(ts);
    const hour = date.getHours();
    const key = localDateKey(date);
    const existing = days.get(key);
    if (existing) {
      existing.count += count;
      existing.chars += chars;
    } else {
      days.set(key, { key, date: startOfLocalDay(date), count, chars });
    }
    hourCounts[hour] += count;
  }
  const careTier = careTierFor(hourCounts, rangeScalars ? rangeScalars.messages : 0);

  let peakHour = 0;
  let peakCount = 0;
  for (let h = 0; h < 24; h++) {
    if (hourCounts[h] > peakCount) {
      peakCount = hourCounts[h];
      peakHour = h;
    }
  }

  let bestDay: DayStats | null = null;
  for (const day of Array.from(days.values()).sort((a, b) => a.key.localeCompare(b.key))) {
    if (!bestDay || day.count > bestDay.count) bestDay = day;
  }

  const firstDay =
    data.firstAt !== null && Number.isFinite(data.firstAt)
      ? startOfLocalDay(new Date(data.firstAt))
      : null;
  const daysTogether = daysTogetherFor(firstDay, now);

  return {
    firstAt: data.firstAt,
    firstDay,
    daysTogether,
    allTimeMessages: data.total.messages,
    allTimeChars: data.total.chars,
    careTier,
    totalMessages: rangeScalars ? rangeScalars.messages : 0,
    totalChars: rangeScalars ? rangeScalars.chars : 0,
    activeDays: days.size,
    bestDay,
    days,
    hourCounts,
    peakHour,
    longestChars: rangeScalars ? rangeScalars.longestChars : 0,
    topDevice: rangeScalars ? rangeScalars.topDevice : null,
  };
}

export function peakPersona(hour: number): 'nightOwl' | 'earlyBird' | 'morning' | 'casual' {
  if (hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR) return 'nightOwl';
  if (hour >= 5 && hour <= 8) return 'earlyBird';
  if (hour >= 9 && hour <= 11) return 'morning';
  return 'casual';
}

export type HeatThresholds = readonly [number, number, number];

function heatThresholdsFor(counts: Iterable<number>): HeatThresholds | null {
  const sorted = Array.from(counts)
    .filter((count) => count > 0)
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const at = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
  return [at(0.25), at(0.5), at(0.75)];
}

export function heatLevelFor(
  count: number,
  thresholds: HeatThresholds | null = null,
): HeatLevel {
  if (count <= 0) return 0;
  const cuts = thresholds ?? [3, 6, 10];
  if (count <= cuts[0]) return 1;
  if (count <= cuts[1]) return 2;
  if (count <= cuts[2]) return 3;
  return 4;
}

export function monthLabelFor(date: Date, lang: Language): string {
  if (lang === 'en') return MONTHS_EN[date.getMonth()];
  return `${date.getMonth() + 1} 月`;
}

export function buildHeatRange(
  summary: StatsSummary,
  weeks: StatsWeeks,
  now: Date,
  lang: Language,
): HeatRange {
  const today = startOfLocalDay(now);
  const todayKey = localDateKey(today);
  const start = rangeStartFor(now, weeks);
  const thresholds = heatThresholdsFor(Array.from(summary.days.values(), (day) => day.count));

  const columns: HeatCell[][] = [];
  const monthLabels: HeatMonthLabel[] = [];
  let previousMonth = -1;

  for (let col = 0; col < weeks; col++) {
    const monthDate = addLocalDays(start, col * 7 + 3);
    const month = monthDate.getMonth();
    if (month !== previousMonth) {
      monthLabels.push({
        col,
        label: monthLabelFor(monthDate, lang),
        end: col >= weeks - 2,
      });
      previousMonth = month;
    }
    const column: HeatCell[] = [];
    for (let row = 0; row < 7; row++) {
      const date = addLocalDays(start, col * 7 + row);
      if (date.getTime() > today.getTime()) {
        column.push({
          key: null,
          date: null,
          count: 0,
          chars: 0,
          level: 0,
          isToday: false,
          isFuture: true,
        });
        continue;
      }
      const key = localDateKey(date);
      const day = summary.days.get(key);
      const count = day ? day.count : 0;
      column.push({
        key,
        date,
        count,
        chars: day ? day.chars : 0,
        level: heatLevelFor(count, thresholds),
        isToday: key === todayKey,
        isFuture: false,
      });
    }
    columns.push(column);
  }

  let longestStreak = 0;
  let run = 0;
  let lastActiveKey: string | null = null;
  let runAtLastActive = 0;
  for (let cursor = new Date(start.getTime()); cursor.getTime() <= today.getTime(); ) {
    const key = localDateKey(cursor);
    const day = summary.days.get(key);
    if (day && day.count > 0) {
      run += 1;
      lastActiveKey = key;
      runAtLastActive = run;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
    const next = addLocalDays(cursor, 1);
    if (next.getTime() <= cursor.getTime()) break;
    cursor = next;
  }
  const yesterdayKey = localDateKey(addLocalDays(today, -1));
  const currentStreak =
    lastActiveKey === todayKey || lastActiveKey === yesterdayKey ? runAtLastActive : 0;

  return { weeks, start, columns, monthLabels, longestStreak, currentStreak };
}

function daysTogetherFor(firstDay: Date | null, now: Date): number {
  if (!firstDay) return 0;
  const today = startOfLocalDay(now);
  const diff = Math.round((today.getTime() - firstDay.getTime()) / DAY_MS);
  return Math.max(1, diff + 1);
}

export function daysTogether(summary: StatsSummary, now: Date): number {
  return daysTogetherFor(summary.firstDay, now);
}

export function nightSharePercent(summary: StatsSummary): number {
  if (summary.totalMessages <= 0) return 0;
  let nightCount = summary.hourCounts[NIGHT_START_HOUR] || 0;
  for (let h = 0; h < NIGHT_END_HOUR; h++) nightCount += summary.hourCounts[h] || 0;
  return Math.round((nightCount / summary.totalMessages) * 100);
}
