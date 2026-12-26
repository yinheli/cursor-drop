import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_STATS_WEEKS,
  STATS_RANGES,
  buildHeatRange,
  buildStatsSummary,
  careTierFor,
  daysTogether,
  formatCount,
  formatMonthDay,
  formatYearMonthDay,
  literaryComparison,
  heatLevelFor,
  nightSharePercent,
  normalizeStats,
  peakPersona,
  rangeLabel,
  rangeStartFor,
  shortRangeLabel,
  type StatsData,
  type StatsHour,
  type StatsRange,
  type StatsWeeks,
} from './stats';

const localMs = (year: number, month: number, day: number, hour: number, minute = 0) =>
  new Date(year, month, day, hour, minute, 0, 0).getTime();

function range(
  weeks: StatsWeeks,
  partial: Partial<Omit<StatsRange, 'weeks'>> = {},
): StatsRange {
  return { weeks, messages: 0, chars: 0, longestChars: 0, topDevice: null, ...partial };
}

function data(partial: Partial<StatsData> = {}): StatsData {
  return {
    firstAt: null,
    total: { messages: 0, chars: 0 },
    ranges: STATS_RANGES.map((weeks) => range(weeks)),
    hours: [],
    ...partial,
  };
}

function hour(ts: number, count: number, chars: number): StatsHour {
  return [ts, count, chars];
}

describe('stats normalization', () => {
  test('accepts the compact ranges + local-hour windows shape', () => {
    const normalized = normalizeStats({
      firstAt: 1000,
      total: { messages: 4, chars: 20 },
      ranges: [
        { messages: 2, chars: 12, longestChars: 8, topDevice: 'Phone' },
        { messages: 1, chars: 6, longestChars: 6, topDevice: '  ' },
        { messages: 0, chars: 0, longestChars: 0, topDevice: null },
      ],
      hours: [
        [900, 1, 4],
        [0, 1, 8],
        [0, 0, 0],
        ['bad', 1, 1],
        [100, -1, 2],
      ],
    });
    expect(normalized).toEqual({
      firstAt: 1000,
      total: { messages: 4, chars: 20 },
      ranges: [
        { weeks: 13, messages: 2, chars: 12, longestChars: 8, topDevice: 'Phone' },
        { weeks: 26, messages: 1, chars: 6, longestChars: 6, topDevice: null },
        { weeks: 52, messages: 0, chars: 0, longestChars: 0, topDevice: null },
      ],
      hours: [
        [0, 1, 8],
        [900, 1, 4],
      ],
    });
  });

  test('rejects malformed payloads', () => {
    expect(normalizeStats(null)).toBeNull();
    expect(normalizeStats([])).toBeNull();
    expect(normalizeStats({ firstAt: null, ranges: [], hours: [] })).toBeNull();
    expect(normalizeStats({ firstAt: null, ranges: [{}], hours: [] })).toBeNull();
    expect(
      normalizeStats({
        firstAt: null,
        total: { messages: 0, chars: 0 },
        ranges: [
          { messages: 'x', chars: 0, longestChars: 0, topDevice: null },
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
        ],
        hours: [],
      }),
    ).toBeNull();
    expect(
      normalizeStats({
        firstAt: null,
        ranges: [
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
        ],
        hours: 'nope',
      }),
    ).toBeNull();
    expect(
      normalizeStats({
        firstAt: null,
        total: { messages: -1, chars: 0 },
        ranges: [
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
          { messages: 0, chars: 0, longestChars: 0, topDevice: null },
        ],
        hours: [],
      }),
    ).toBeNull();
  });
});

describe('stats aggregation and range scoping', () => {
  test('range scalars + hour windows produce days, hours, streaks and care', () => {
    const hours: StatsHour[] = [
      hour(localMs(2026, 4, 10, 9), 2, 20),
      hour(localMs(2026, 4, 10, 23), 1, 8),
      hour(localMs(2026, 4, 11, 1), 1, 12),
    ];
    const summary = buildStatsSummary(
      data({
        firstAt: localMs(2026, 4, 10, 9) + 1000,
        total: { messages: 120, chars: 1200 },
        ranges: [range(13, { messages: 4, chars: 40, longestChars: 12, topDevice: 'Phone' })],
        hours,
      }),
      new Date(2026, 4, 11, 12, 0),
      13,
    );
    expect(summary.totalMessages).toBe(4);
    expect(summary.totalChars).toBe(40);
    expect(summary.allTimeMessages).toBe(120);
    expect(summary.allTimeChars).toBe(1200);
    expect(summary.activeDays).toBe(2);
    expect(summary.bestDay?.count).toBe(3);
    expect(summary.hourCounts[9]).toBe(2);
    expect(summary.hourCounts[23]).toBe(1);
    expect(summary.hourCounts[1]).toBe(1);
    expect(summary.peakHour).toBe(9);
    expect(summary.longestChars).toBe(12);
    expect(summary.topDevice).toBe('Phone');
    expect(summary.firstDay?.getDate()).toBe(10);
    expect(summary.daysTogether).toBeGreaterThan(1);
    expect(summary.careTier).toBe('night');
  });

  test('short range excludes older hours and care follows the selected range', () => {
    const now = new Date(2026, 11, 26, 15, 0, 0);
    const oldMs = localMs(2026, 0, 10, 23, 0);
    const recentMs = localMs(2026, 11, 20, 10, 0);
    const base = data({
      firstAt: oldMs + 500,
      ranges: [
        range(13, { messages: 2, chars: 20, longestChars: 12, topDevice: 'NewPhone' }),
        range(26, { messages: 2, chars: 20, longestChars: 12, topDevice: 'NewPhone' }),
        range(52, { messages: 12, chars: 120, longestChars: 30, topDevice: 'OldPhone' }),
      ],
      hours: [hour(oldMs, 10, 100), hour(recentMs, 2, 20)],
    });

    const short = buildStatsSummary(base, now, 13);
    expect(short.totalMessages).toBe(2);
    expect(short.totalChars).toBe(20);
    expect(short.activeDays).toBe(1);
    expect(short.longestChars).toBe(12);
    expect(short.topDevice).toBe('NewPhone');
    expect(short.hourCounts[10]).toBe(2);
    expect(short.bestDay?.date.getDate()).toBe(20);
    expect(short.firstAt).toBe(oldMs + 500);
    expect(short.firstDay?.getMonth()).toBe(0);
    expect(short.careTier).toBe('steady');

    const year = buildStatsSummary(base, now, 52);
    expect(year.totalMessages).toBe(12);
    expect(year.totalChars).toBe(120);
    expect(year.activeDays).toBe(2);
    expect(year.longestChars).toBe(30);
    expect(year.topDevice).toBe('OldPhone');
    expect(year.peakHour).toBe(23);
    expect(year.firstDay?.getTime()).toBe(short.firstDay?.getTime());
    expect(year.daysTogether).toBe(short.daysTogether);
    expect(year.careTier).toBe('heavy');
  });

  test('range with no hours reports zeros and hides care', () => {
    const now = new Date(2026, 11, 26, 15, 0, 0);
    const oldMs = localMs(2026, 0, 10, 23, 0);
    const summary = buildStatsSummary(
      data({
        firstAt: oldMs,
        ranges: [
          range(13, { messages: 0, chars: 0, longestChars: 0, topDevice: null }),
          range(26, { messages: 0, chars: 0, longestChars: 0, topDevice: null }),
          range(52, { messages: 3, chars: 30, longestChars: 12, topDevice: 'OldPhone' }),
        ],
        hours: [hour(oldMs, 3, 30)],
      }),
      now,
      13,
    );
    expect(summary.totalMessages).toBe(0);
    expect(summary.totalChars).toBe(0);
    expect(summary.activeDays).toBe(0);
    expect(summary.bestDay).toBeNull();
    expect(summary.longestChars).toBe(0);
    expect(summary.topDevice).toBeNull();
    expect(summary.hourCounts.every((count) => count === 0)).toBe(true);
    expect(summary.firstDay?.getFullYear()).toBe(2026);
    expect(summary.careTier).toBeNull();
  });

  test('night share percent is range-scoped', () => {
    const now = new Date(2026, 4, 11, 12, 0, 0);
    const summary = buildStatsSummary(
      data({
        firstAt: localMs(2026, 4, 10, 10, 0),
        ranges: [range(13, { messages: 10, chars: 100, longestChars: 10, topDevice: 'Phone' })],
        hours: [hour(localMs(2026, 4, 10, 10), 9, 90), hour(localMs(2026, 4, 10, 23), 1, 10)],
      }),
      now,
      13,
    );
    expect(nightSharePercent(summary)).toBe(10);
  });

  test('peak persona boundaries follow the 23:00-04:59 night window', () => {
    expect(peakPersona(22)).toBe('casual');
    expect(peakPersona(23)).toBe('nightOwl');
    expect(peakPersona(0)).toBe('nightOwl');
    expect(peakPersona(4)).toBe('nightOwl');
    expect(peakPersona(5)).toBe('earlyBird');
    expect(peakPersona(8)).toBe('earlyBird');
    expect(peakPersona(9)).toBe('morning');
    expect(peakPersona(11)).toBe('morning');
    expect(peakPersona(12)).toBe('casual');
  });
});

describe('care tier logic', () => {
  test('no data hides care; daytime-only data returns steady', () => {
    const evening = new Array<number>(24).fill(0);
    evening[22] = 100;
    expect(careTierFor(evening, 100)).toBe('steady');
    const daytime = new Array<number>(24).fill(0);
    daytime[10] = 100;
    expect(careTierFor(daytime, 100)).toBe('steady');
    expect(careTierFor(daytime, 0)).toBeNull();
    const empty = new Array<number>(24).fill(0);
    expect(careTierFor(empty, 100)).toBe('steady');
  });

  test('any night activity returns night unless heavy thresholds are met', () => {
    const oneNight = new Array<number>(24).fill(0);
    oneNight[10] = 99;
    oneNight[23] = 1;
    expect(careTierFor(oneNight, 100)).toBe('night');

    const twoNightHighShare = new Array<number>(24).fill(0);
    twoNightHighShare[0] = 2;
    twoNightHighShare[10] = 3;
    expect(careTierFor(twoNightHighShare, 5)).toBe('night');

    const threeNightLowShare = new Array<number>(24).fill(0);
    threeNightLowShare[23] = 3;
    threeNightLowShare[10] = 97;
    expect(careTierFor(threeNightLowShare, 100)).toBe('night');

    const earlyMorningBoundary = new Array<number>(24).fill(0);
    earlyMorningBoundary[4] = 3;
    earlyMorningBoundary[10] = 12;
    expect(careTierFor(earlyMorningBoundary, 15)).toBe('heavy');
    const fiveAmIsDay = new Array<number>(24).fill(0);
    fiveAmIsDay[5] = 3;
    fiveAmIsDay[10] = 12;
    expect(careTierFor(fiveAmIsDay, 15)).toBe('steady');
  });

  test('heavy requires at least 3 night messages and 20% night share', () => {
    const atThreshold = new Array<number>(24).fill(0);
    atThreshold[23] = 3;
    atThreshold[10] = 12;
    expect(careTierFor(atThreshold, 15)).toBe('heavy');

    const tooFew = new Array<number>(24).fill(0);
    tooFew[23] = 2;
    tooFew[10] = 8;
    expect(careTierFor(tooFew, 10)).toBe('night');

    const belowShare = new Array<number>(24).fill(0);
    belowShare[23] = 3;
    belowShare[10] = 13;
    expect(careTierFor(belowShare, 16)).toBe('night');
  });
});

describe('stats ranges and heatmap', () => {
  const now = new Date(2026, 11, 26, 15, 0, 0);

  function summaryFor(days: Array<[number, number, number]>) {
    const last = days.length ? days[days.length - 1] : null;
    return buildStatsSummary(
      data({
        firstAt: last ? localMs(last[0], last[1], last[2], 10, 0) : null,
        ranges: [
          range(13, {
            messages: days.length,
            chars: days.length * 10,
            longestChars: 10,
            topDevice: 'Phone',
          }),
        ],
        hours: days.map(([y, m, d]) => hour(localMs(y, m, d, 10), 1, 10)),
      }),
      now,
      13,
    );
  }

  test('range helpers use human calendar units and Monday starts', () => {
    expect(STATS_RANGES).toEqual([13, 26, 52]);
    expect(DEFAULT_STATS_WEEKS).toBe(13);
    expect(shortRangeLabel(13, 'zh')).toBe('3 个月');
    expect(shortRangeLabel(26, 'zh')).toBe('6 个月');
    expect(shortRangeLabel(26, 'en')).toBe('6 months');
    expect(shortRangeLabel(52, 'zh')).toBe('1 年');
    expect(rangeLabel(13, 'zh')).toBe('过去 3 个月');
    expect(rangeLabel(26, 'zh')).toBe('过去 6 个月');
    expect(rangeLabel(26, 'en')).toBe('Past 6 months');
    expect(rangeLabel(52, 'zh')).toBe('过去 1 年');
    expect(rangeLabel(52, 'en')).toBe('Past 1 year');
    expect(formatCount(2546)).toBe('2,546');
    expect(formatMonthDay(new Date(2026, 4, 10), 'zh')).toBe('5 月 10 日');
    expect(formatMonthDay(new Date(2026, 4, 10), 'en')).toBe('May 10');
    expect(formatYearMonthDay(new Date(2026, 4, 10), 'zh')).toBe('2026 年 5 月 10 日');
    expect(formatYearMonthDay(new Date(2026, 4, 10), 'en')).toBe('May 10, 2026');
    expect(literaryComparison(0, 'zh')).toBeNull();
    expect(literaryComparison(5, 'zh')).toBe('还不到 1 首《静夜思》');
    expect(literaryComparison(20, 'zh')).toBe('约等于 1 首《静夜思》');
    expect(literaryComparison(30, 'zh')).toBe('约等于 2 首《静夜思》');
    expect(literaryComparison(81, 'zh')).toBe('约等于 1 篇《陋室铭》');
    expect(literaryComparison(678901, 'zh')).toBe('约等于 1 部《红楼梦》');
    expect(literaryComparison(12000000, 'zh')).toBe('约等于 5 部《追忆似水年华》');
    expect(literaryComparison(5, 'en')).toBe('Shorter than Goodnight Moon');
    expect(literaryComparison(800, 'en')).toBe('Roughly the length of Goodnight Moon');
    expect(literaryComparison(1200000, 'en')).toBe('Roughly the length of Harry Potter and the Deathly Hallows');
    expect(literaryComparison(5400000, 'en')).toBe('Roughly the length of In Search of Lost Time');
    expect(literaryComparison(10800000, 'en')).toBe('Roughly the length of 2 copies of In Search of Lost Time');
    expect(literaryComparison(14400000, 'en')).toBe('Roughly the length of 2 copies of In Search of Lost Time');
    for (const weeks of STATS_RANGES) {
      expect(rangeStartFor(now, weeks).getDay()).toBe(1);
    }
  });

  test('block sizes keep a rich grid and rows align Monday..Sunday', () => {
    const summary = summaryFor([]);
    const range13 = buildHeatRange(summary, 13, now, 'zh');
    expect(range13.columns).toHaveLength(13);
    expect(range13.columns.every((col) => col.length === 7)).toBe(true);
    expect(range13.columns.flat().length).toBeGreaterThanOrEqual(91);
    expect(range13.columns.flat().filter((cell) => !cell.isFuture).length).toBeGreaterThanOrEqual(
      90,
    );
    expect(range13.columns[12][5].isToday).toBe(true);
    expect(range13.columns[12][6].isFuture).toBe(true);
    expect(range13.monthLabels[0].col).toBe(0);
    expect(range13.monthLabels.at(-1)?.label).toMatch(/月$/);

    const yearSummary = buildStatsSummary(data(), now, 52);
    const range52 = buildHeatRange(yearSummary, 52, now, 'zh');
    expect(range52.columns).toHaveLength(52);
    expect(range52.columns.flat().length).toBe(364);
  });

  test('counts, levels, longest and scoped streaks are correct', () => {
    const summary = summaryFor([
      [2026, 11, 20],
      [2026, 11, 21],
      [2026, 11, 22],
      [2026, 11, 24],
      [2026, 11, 25],
      [2026, 11, 26],
    ]);
    const rich = buildStatsSummary(
      data({
        firstAt: localMs(2026, 11, 22, 10, 0),
        ranges: [
          range(13, { messages: 25, chars: 250, longestChars: 214, topDevice: 'Phone' }),
        ],
        hours: [
          hour(localMs(2026, 11, 22, 10), 2, 20),
          hour(localMs(2026, 11, 24, 10), 4, 40),
          hour(localMs(2026, 11, 25, 10), 7, 70),
          hour(localMs(2026, 11, 26, 10), 12, 120),
        ],
      }),
      now,
      13,
    );
    expect(buildHeatRange(rich, 13, now, 'zh').currentStreak).toBe(3);
    expect(buildHeatRange(summary, 13, now, 'zh').longestStreak).toBe(3);
    expect(heatLevelFor(0)).toBe(0);
    expect(heatLevelFor(2)).toBe(1);
    expect(heatLevelFor(4)).toBe(2);
    expect(heatLevelFor(7)).toBe(3);
    expect(heatLevelFor(12)).toBe(4);
    const rangeData = buildHeatRange(rich, 13, now, 'zh');
    const cells = rangeData.columns.flat();
    const dayOf = (d: number) =>
      cells.find((cell) => cell.date?.getDate() === d && cell.date?.getMonth() === 11);
    expect(dayOf(22)?.count).toBe(2);
    expect(dayOf(22)?.level).toBe(1);
    expect(dayOf(24)?.level).toBe(2);
    expect(dayOf(25)?.level).toBe(3);
    expect(dayOf(26)?.level).toBe(4);
    expect(dayOf(26)?.chars).toBe(120);
    expect(rich.longestChars).toBe(214);
  });

  test('heat levels stay relative and readable for heavy usage days', () => {
    const heavy = buildStatsSummary(
      data({
        ranges: [range(13, { messages: 960, chars: 96000, longestChars: 1268, topDevice: 'Phone' })],
        hours: [
          hour(localMs(2026, 11, 20, 10), 20, 2000),
          hour(localMs(2026, 11, 21, 10), 60, 6000),
          hour(localMs(2026, 11, 22, 10), 180, 18000),
          hour(localMs(2026, 11, 23, 10), 700, 70000),
        ],
      }),
      now,
      13,
    );
    const cells = buildHeatRange(heavy, 13, now, 'zh').columns.flat();
    const dayOf = (d: number) =>
      cells.find((cell) => cell.date?.getDate() === d && cell.date?.getMonth() === 11);
    expect(dayOf(20)?.level).toBe(1);
    expect(dayOf(21)?.level).toBe(2);
    expect(dayOf(22)?.level).toBe(3);
    expect(dayOf(23)?.level).toBe(4);
  });

  test('current streak only counts runs ending today or yesterday', () => {
    const stale = summaryFor([
      [2026, 11, 10],
      [2026, 11, 11],
      [2026, 11, 12],
      [2026, 11, 13],
      [2026, 11, 14],
    ]);
    const staleRange = buildHeatRange(stale, 13, now, 'zh');
    expect(staleRange.longestStreak).toBe(5);
    expect(staleRange.currentStreak).toBe(0);

    const untilYesterday = summaryFor([
      [2026, 11, 23],
      [2026, 11, 24],
      [2026, 11, 25],
    ]);
    const yRange = buildHeatRange(untilYesterday, 13, now, 'zh');
    expect(yRange.longestStreak).toBe(3);
    expect(yRange.currentStreak).toBe(3);
  });

  test('daysTogether counts the first day inclusively', () => {
    const summary = buildStatsSummary(
      data({ firstAt: localMs(2026, 11, 26, 10, 0) }),
      now,
      13,
    );
    expect(daysTogether(summary, now)).toBe(1);
    const older = buildStatsSummary(
      data({ firstAt: localMs(2026, 11, 25, 23, 59) }),
      now,
      13,
    );
    expect(daysTogether(older, now)).toBe(2);
  });
});
