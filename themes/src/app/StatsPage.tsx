import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { BrandMark } from './BrandMark';
import { Modal } from './Modal';
import { useApp } from './context';
import { localizeDeviceName } from '../i18n';
import { buildStatsShareImage, type StatsHabitRow } from './statsShare';
import {
  DEFAULT_STATS_WEEKS,
  STATS_RANGES,
  addLocalDays,
  buildHeatRange,
  buildStatsSummary,
  formatCount,
  formatMonthDay,
  formatYearMonthDay,
  literaryComparison,
  localDateKey,
  nightSharePercent,
  peakPersona,
  rangeLabel,
  shortRangeLabel,
  type CareTier,
  type HeatCell,
  type StatsData,
  type StatsSummary,
  type StatsWeeks,
} from '../core/stats';

const BRAND = '落字';
const COARSE_POINTER =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;
const HEAT_MIN_CELL = COARSE_POINTER ? 16 : 12;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function parseLocalDateKey(key: string): Date | null {
  const parts = key.split('-').map(Number);
  if (parts.length !== 3 || parts.some((value) => !Number.isFinite(value))) return null;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return Number.isNaN(date.getTime()) ? null : date;
}

type LoadPhase = 'loading' | 'ready' | 'error';
type LoadError = 'offline' | 'http';

interface StatsPageProps {
  open: boolean;
  onClose: () => void;
}

interface PendingTap {
  id: number;
  x: number;
  y: number;
  key: string;
}

interface RangeSwipeState {
  id: number;
  startX: number;
  startY: number;
  startIndex: number;
  baseX: number;
  active: boolean;
  dragX: number | null;
}

function delayStyle(ms: number): CSSProperties {
  return { '--stats-delay': `${ms}ms` } as unknown as CSSProperties;
}

function heatCellStyle(delayMs: number): CSSProperties {
  return { '--stats-d': `${delayMs}ms` } as unknown as CSSProperties;
}

function hourBarStyle(hour: number): CSSProperties {
  return { '--stats-h': `${hour}` } as unknown as CSSProperties;
}

function bumpElement(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [
      { opacity: 0.35, transform: 'translateY(2px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: 170, easing: 'cubic-bezier(.2, .8, .2, 1)' },
  );
}

export function StatsPage({ open, onClose }: StatsPageProps) {
  const { client, lang, t } = useApp();
  const s = t.stats;

  const [reloadKey, setReloadKey] = useState(0);
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [loadError, setLoadError] = useState<LoadError>('http');
  const [stats, setStats] = useState<StatsData | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [dataAnchor, setDataAnchor] = useState(() => new Date());
  const [weeks, setWeeks] = useState<StatsWeeks>(DEFAULT_STATS_WEEKS);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const [heatScrollable, setHeatScrollable] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);

  const appRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const heatElRef = useRef<HTMLDivElement>(null);
  const heatViewportRef = useRef<HTMLDivElement>(null);
  const hoursElRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLParagraphElement>(null);
  const hourNoteRef = useRef<HTMLParagraphElement>(null);
  const rangeSwitchRef = useRef<HTMLDivElement>(null);
  const rangeThumbRef = useRef<HTMLSpanElement>(null);
  const compareRef = useRef<HTMLSpanElement>(null);
  const sharePushedRef = useRef(false);
  const prevThumbXRef = useRef<number | null>(null);
  const thumbAnimateRef = useRef(false);
  const rangeSwipeRef = useRef<RangeSwipeState | null>(null);
  const rangeSuppressClickRef = useRef(false);

  const selectedKeyRef = useRef<string | null>(null);
  const selectedHourRef = useRef<number | null>(null);
  const heatPointerRef = useRef<number | null>(null);
  const hourPointerRef = useRef<number | null>(null);
  const pendingTapRef = useRef<PendingTap | null>(null);
  const heatScrollableRef = useRef(false);
  const cellMapRef = useRef<Map<string, HeatCell>>(new Map());
  const openRef = useRef(open);
  openRef.current = open;
  const liveDayRef = useRef(localDateKey(new Date()));
  const statsRequestRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setPhase('loading');
      setStats(null);
      setLoadError('http');
      setShareOpen(false);
      setShareUrl('');
      setCompareOpen(false);
      sharePushedRef.current = false;
      return;
    }
    setWeeks(DEFAULT_STATS_WEEKS);
    setActiveKey(null);
    setSelectedKey(null);
    setHoverKey(null);
    setSelectedHour(null);
    setHoverHour(null);
    setShareOpen(false);
    setShareUrl('');
    sharePushedRef.current = false;
    setHeatScrollable(false);
    selectedKeyRef.current = null;
    selectedHourRef.current = null;
    heatScrollableRef.current = false;
    prevThumbXRef.current = null;
    thumbAnimateRef.current = false;
    rangeSwipeRef.current = null;
    rangeSuppressClickRef.current = false;
    pendingTapRef.current = null;
    heatPointerRef.current = null;
    hourPointerRef.current = null;
    setScrollToTop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function setScrollToTop(): void {
    window.requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    });
  }

  const requestStats = useCallback(
    (showLoading: boolean) => {
      if (!openRef.current) return;
      const seq = ++statsRequestRef.current;
      if (showLoading) {
        setPhase('loading');
        setLoadError('http');
        setStats(null);
      }
      void client.getStats().then((result) => {
        if (seq !== statsRequestRef.current || !openRef.current) return;
        if (result.ok) {
          const fetchedAt = new Date(result.fetchedAt);
          setStats(result.stats);
          setDataAnchor(fetchedAt);
          setNow(fetchedAt);
          setLoadError('http');
          setPhase('ready');
          return;
        }
        if (!showLoading) return;
        if (result.reason === 'stale' || result.reason === 'unauthorized') {
          setLoadError('http');
        } else {
          setLoadError(result.reason === 'network' ? 'offline' : 'http');
        }
        setPhase('error');
      });
    },
    [client],
  );

  useEffect(() => {
    if (!open) return;
    requestStats(true);
    return () => {
      statsRequestRef.current += 1;
    };
  }, [open, reloadKey, requestStats]);

  useEffect(() => {
    if (!open) return;
    const refreshNow = () => {
      const next = new Date();
      const nextDay = localDateKey(next);
      setNow((prev) => {
        return next.getHours() === prev.getHours() && nextDay === localDateKey(prev)
          ? prev
          : next;
      });
      if (nextDay !== liveDayRef.current) {
        liveDayRef.current = nextDay;
        requestStats(false);
      }
    };
    const timer = window.setInterval(refreshNow, 60_000);
    const onVisibility = () => {
      if (document.hidden) return;
      refreshNow();
      requestStats(false);
    };
    window.addEventListener('focus', refreshNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, requestStats]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      appRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!shareOpen) return;
    const onPopState = () => {
      const state = window.history.state as { cursordropStatsShare?: boolean } | null;
      if (!state || !state.cursordropStatsShare) {
        sharePushedRef.current = false;
        setShareOpen(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [shareOpen]);

  useEffect(() => {
    if (!compareOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const node = compareRef.current;
      if (node && event.target instanceof Node && node.contains(event.target)) return;
      setCompareOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setCompareOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [compareOpen]);

  const summary: StatsSummary | null = useMemo(
    () => (stats ? buildStatsSummary(stats, dataAnchor, weeks) : null),
    [stats, dataAnchor, weeks],
  );
  const heatRange = useMemo(
    () => (summary ? buildHeatRange(summary, weeks, now, lang) : null),
    [summary, weeks, now, lang],
  );

  const rangeComparison = summary ? literaryComparison(summary.totalChars, lang) : null;
  const allTimeComparison = summary ? literaryComparison(summary.allTimeChars, lang) : null;

  const cellMap = useMemo(() => {
    const map = new Map<string, HeatCell>();
    if (heatRange) {
      for (const column of heatRange.columns) {
        for (const item of column) {
          if (item.key) map.set(item.key, item);
        }
      }
    }
    return map;
  }, [heatRange]);
  cellMapRef.current = cellMap;

  useEffect(() => {
    selectedKeyRef.current = null;
    setActiveKey(null);
    setSelectedKey(null);
    setHoverKey(null);
  }, [weeks]);

  const lastAvailableKey = useMemo(() => {
    if (!heatRange) return null;
    for (let col = heatRange.columns.length - 1; col >= 0; col--) {
      for (let row = 6; row >= 0; row--) {
        const cell = heatRange.columns[col][row];
        if (cell && cell.key && !cell.isFuture) return cell.key;
      }
    }
    return null;
  }, [heatRange]);
  const effectiveActiveKey =
    activeKey && cellMap.has(activeKey) ? activeKey : lastAvailableKey;

  const habitRows: StatsHabitRow[] = useMemo(() => {
    if (!summary) return [];
    const h = s.habits;
    const best = summary.bestDay
      ? h.bestDayValue(formatMonthDay(summary.bestDay.date, lang), summary.bestDay.count)
      : h.emptyValue;
    return [
      { label: h.bestDay, value: best },
      { label: h.longest, value: h.longestValue(summary.longestChars) },
      {
        label: h.average,
        value: h.averageValue(
          summary.totalMessages > 0 ? Math.round(summary.totalChars / summary.totalMessages) : 0,
        ),
      },
      { label: h.night, value: h.nightValue(nightSharePercent(summary)) },
      {
        label: h.device,
        value: summary.topDevice
          ? localizeDeviceName(summary.topDevice, lang)
          : h.emptyValue,
      },
    ];
  }, [summary, lang, s]);

  const activeHeatCell = hoverKey
    ? cellMap.get(hoverKey) ?? null
    : selectedKey
      ? cellMap.get(selectedKey) ?? null
      : null;
  const readoutText = !heatRange
    ? ''
    : activeHeatCell && activeHeatCell.date
      ? activeHeatCell.count > 0
        ? s.readoutDay(formatMonthDay(activeHeatCell.date, lang), activeHeatCell.count, activeHeatCell.chars)
        : s.readoutNone(formatMonthDay(activeHeatCell.date, lang))
      : s.readoutDefault(heatRange.longestStreak, heatRange.currentStreak);

  const peakHour = summary ? summary.peakHour : 0;
  const peakCount = summary ? summary.hourCounts[peakHour] || 0 : 0;
  const maxHourCount = summary ? Math.max(1, ...summary.hourCounts) : 1;
  const persona = s.personas[peakPersona(peakHour)];
  const activeHour = hoverHour !== null ? hoverHour : selectedHour;
  const hourNoteText = !summary
    ? ''
    : activeHour !== null
      ? activeHour === peakHour && peakCount > 0
        ? s.hourPeakNote(activeHour, summary.hourCounts[activeHour] || 0, persona)
        : s.hourNote(activeHour, summary.hourCounts[activeHour] || 0)
      : peakCount > 0
        ? s.hourPeakNote(peakHour, peakCount, persona)
        : '';

  const careTier: CareTier | null = summary ? summary.careTier : null;
  const careCopy = careTier ? s.care[careTier] : null;

  const selectHeatKey = useCallback((key: string, bump: boolean) => {
    const cell = cellMapRef.current.get(key);
    if (!cell || cell.isFuture) return;
    setActiveKey(key);
    if (selectedKeyRef.current !== key) {
      selectedKeyRef.current = key;
      setSelectedKey(key);
    }
    if (bump) {
      window.requestAnimationFrame(() => bumpElement(readoutRef.current));
    }
  }, []);

  const selectHour = useCallback((hour: number, bump: boolean) => {
    if (selectedHourRef.current !== hour) {
      selectedHourRef.current = hour;
      setSelectedHour(hour);
    }
    if (bump) {
      window.requestAnimationFrame(() => bumpElement(hourNoteRef.current));
    }
  }, []);

  function onHeatPointerOver(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    const target = event.target as Element | null;
    const cellEl = target?.closest?.('[data-heat-key]');
    const key = cellEl?.getAttribute('data-heat-key');
    if (key) setHoverKey(key);
  }

  function onHeatPointerLeave(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    setHoverKey(null);
  }

  function onHeatPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as Element | null;
    const cellEl = target?.closest?.('[data-heat-key]');
    const key = cellEl?.getAttribute('data-heat-key');
    if (!key) return;
    heatPointerRef.current = event.pointerId;
    setHoverKey(null);
    if (event.pointerType === 'touch' && heatScrollableRef.current) {
      pendingTapRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, key };
      return;
    }
    selectHeatKey(key, true);
  }

  function onHeatPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const pending = pendingTapRef.current;
    if (pending && pending.id === event.pointerId) {
      if (Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 6) {
        pendingTapRef.current = null;
      }
      return;
    }
    if (heatPointerRef.current !== event.pointerId) return;
    if (heatScrollableRef.current && event.pointerType === 'touch') return;
    const el = document.elementFromPoint(event.clientX, event.clientY);
    const cellEl = el?.closest?.('[data-heat-key]');
    if (!cellEl || !heatElRef.current?.contains(cellEl)) return;
    const key = cellEl.getAttribute('data-heat-key');
    if (key && key !== selectedKeyRef.current) selectHeatKey(key, false);
  }

  function onHeatGridFocus(): void {
    if (effectiveActiveKey) selectHeatKey(effectiveActiveKey, false);
  }

  function onHeatGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (!heatRange) return;
    const currentKey = effectiveActiveKey;
    let delta = 0;
    let target: string | null = null;
    if (event.key === 'ArrowLeft') delta = -7;
    else if (event.key === 'ArrowRight') delta = 7;
    else if (event.key === 'ArrowUp') delta = -1;
    else if (event.key === 'ArrowDown') delta = 1;
    else if (event.key === 'Home') target = localDateKey(heatRange.start);
    else if (event.key === 'End') target = lastAvailableKey;
    else if (event.key === 'Enter' || event.key === ' ') {
      if (!currentKey) return;
      event.preventDefault();
      selectHeatKey(currentKey, true);
      return;
    } else {
      return;
    }
    if (!target && currentKey) {
      const date = parseLocalDateKey(currentKey);
      if (!date || delta === 0) return;
      const moved = addLocalDays(date, delta);
      const minKey = localDateKey(heatRange.start);
      const maxKey = lastAvailableKey ?? minKey;
      const movedKey = localDateKey(moved);
      target = movedKey < minKey ? minKey : movedKey > maxKey ? maxKey : movedKey;
    }
    if (!target) return;
    event.preventDefault();
    if (target === currentKey) return;
    if (!cellMapRef.current.has(target)) return;
    setActiveKey(target);
    selectHeatKey(target, false);
  }

  function onHoursPointerOver(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    const bar = (event.target as Element | null)?.closest?.('[data-hour]');
    const raw = bar?.getAttribute('data-hour');
    if (raw != null) setHoverHour(Number(raw));
  }

  function onHoursPointerLeave(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    setHoverHour(null);
  }

  function onHoursPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const bar = (event.target as Element | null)?.closest?.('[data-hour]');
    const raw = bar?.getAttribute('data-hour');
    if (raw == null) return;
    hourPointerRef.current = event.pointerId;
    setHoverHour(null);
    selectHour(Number(raw), true);
  }

  function onHoursPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (hourPointerRef.current !== event.pointerId) return;
    const el = document.elementFromPoint(event.clientX, event.clientY);
    const bar = el?.closest?.('[data-hour]');
    if (!bar || !hoursElRef.current?.contains(bar)) return;
    const raw = bar.getAttribute('data-hour');
    if (raw == null) return;
    const hour = Number(raw);
    if (hour !== selectedHourRef.current) selectHour(hour, false);
  }

  useEffect(() => {
    if (!open) return;
    const endPointer = (event: PointerEvent) => {
      const pending = pendingTapRef.current;
      if (event.type === 'pointerup' && pending && pending.id === event.pointerId) {
        pendingTapRef.current = null;
        heatPointerRef.current = null;
        selectHeatKey(pending.key, true);
        return;
      }
      if (event.type === 'pointercancel' && pending && pending.id === event.pointerId) {
        pendingTapRef.current = null;
      }
      if (heatPointerRef.current === event.pointerId) heatPointerRef.current = null;
      if (hourPointerRef.current === event.pointerId) hourPointerRef.current = null;
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
    return () => {
      window.removeEventListener('pointerup', endPointer);
      window.removeEventListener('pointercancel', endPointer);
    };
  }, [open, selectHeatKey]);

  useEffect(() => {
    if (!open || phase !== 'ready' || !heatRange) return;
    let frame = 0;
    const sync = (scrollEnd: boolean) => {
      const viewport = heatViewportRef.current;
      if (!viewport) return;
      if (!viewport.clientWidth) {
        heatScrollableRef.current = false;
        setHeatScrollable(false);
        return;
      }
      const wasScrollable = heatScrollableRef.current;
      const prevLeft = viewport.scrollLeft;
      const prevMax = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
      const wasAtEnd = prevMax - prevLeft <= 8;
      const scrollable = viewport.scrollWidth > viewport.clientWidth + 8;
      heatScrollableRef.current = scrollable;
      setHeatScrollable(scrollable);
      if (!scrollable) {
        viewport.scrollLeft = 0;
      } else if (scrollEnd || (wasScrollable && wasAtEnd)) {
        viewport.scrollLeft = viewport.scrollWidth;
      } else {
        viewport.scrollLeft = Math.min(prevLeft, viewport.scrollWidth - viewport.clientWidth);
      }
    };
    frame = window.requestAnimationFrame(() => sync(true));
    const onResize = () => sync(false);
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [open, phase, heatRange]);

  const positionThumb = useCallback(
    (animate: boolean) => {
      const switchEl = rangeSwitchRef.current;
      const thumb = rangeThumbRef.current;
      if (!switchEl || !thumb) return;
      const active = switchEl.querySelector<HTMLElement>(`.stats-range-opt[data-weeks="${weeks}"]`);
      if (!active) return;
      const sr = switchEl.getBoundingClientRect();
      const br = active.getBoundingClientRect();
      if (!br.width) return;
      const x = br.left - sr.left;
      const w = br.width;
      const prevX = prevThumbXRef.current;
      thumb.style.width = `${w}px`;
      thumb.style.height = `${br.height}px`;
      thumb.style.top = `${br.top - sr.top}px`;
      thumb.style.transform = `translateX(${x}px)`;
      thumb.classList.add('is-ready');
      prevThumbXRef.current = x;
      if (
        animate &&
        prevX !== null &&
        prevX !== x &&
        !prefersReducedMotion() &&
        typeof thumb.animate === 'function'
      ) {
        const dir = x >= prevX ? 1 : -1;
        thumb.animate(
          [
            { transform: `translateX(${prevX}px) scaleX(1) scaleY(1)` },
            {
              transform: `translateX(${prevX + (x - prevX) * 0.45}px) scaleX(1.22) scaleY(1.04)`,
              offset: 0.42,
            },
            { transform: `translateX(${x + dir * 2}px) scaleX(0.97) scaleY(0.98)`, offset: 0.78 },
            { transform: `translateX(${x}px) scaleX(1) scaleY(1)` },
          ],
          { duration: 400, easing: 'cubic-bezier(.25, .85, .3, 1)' },
        );
      }
    },
    [weeks],
  );

  useLayoutEffect(() => {
    if (!open || phase !== 'ready') return;
    const animate = thumbAnimateRef.current;
    thumbAnimateRef.current = false;
    positionThumb(animate);
  }, [open, phase, weeks, lang, positionThumb]);

  useEffect(() => {
    if (!open || phase !== 'ready') return;
    const onResize = () => positionThumb(false);
    window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (open) positionThumb(false);
      });
    }
    return () => window.removeEventListener('resize', onResize);
  }, [open, phase, positionThumb]);

  function changeRange(next: StatsWeeks): void {
    if (next === weeks) return;
    setCompareOpen(false);
    thumbAnimateRef.current = true;
    setWeeks(next);
  }

  function snapThumbBack(fromX: number, baseX: number): void {
    const thumb = rangeThumbRef.current;
    if (!thumb) return;
    thumb.style.transform = `translateX(${baseX}px)`;
    if (
      Math.abs(fromX - baseX) > 0.5 &&
      !prefersReducedMotion() &&
      typeof thumb.animate === 'function'
    ) {
      thumb.animate(
        [
          { transform: `translateX(${fromX}px)` },
          { transform: `translateX(${baseX}px)` },
        ],
        { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' },
      );
    }
  }

  function beginRangeSwipe(id: number, clientX: number, clientY: number): void {
    const startIndex = STATS_RANGES.indexOf(weeks);
    const switchEl = rangeSwitchRef.current;
    if (startIndex < 0 || !switchEl) return;
    const sr = switchEl.getBoundingClientRect();
    const active = switchEl.querySelector<HTMLElement>(
      `.stats-range-opt[data-weeks="${weeks}"]`,
    );
    const br = active?.getBoundingClientRect();
    if (!br || !br.width) return;
    rangeSuppressClickRef.current = false;
    rangeSwipeRef.current = {
      id,
      startX: clientX,
      startY: clientY,
      startIndex,
      baseX: br.left - sr.left,
      active: false,
      dragX: null,
    };
  }

  function updateRangeSwipe(id: number, clientX: number, clientY: number): boolean {
    const swipe = rangeSwipeRef.current;
    if (!swipe || swipe.id !== id) return false;
    const dx = clientX - swipe.startX;
    const dy = clientY - swipe.startY;
    if (!swipe.active) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return false;
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.4) {
        rangeSwipeRef.current = null;
        return false;
      }
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy) * 0.6) return false;
      swipe.active = true;
    }
    const switchEl = rangeSwitchRef.current;
    const thumb = rangeThumbRef.current;
    if (!switchEl || !thumb) return false;
    const sr = switchEl.getBoundingClientRect();
    const opts = Array.from(switchEl.querySelectorAll<HTMLElement>('.stats-range-opt'));
    const direction = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const targetIndex = Math.min(opts.length - 1, Math.max(0, swipe.startIndex + direction));
    let displayX: number;
    if (direction === 0 || targetIndex === swipe.startIndex) {
      const rubber = Math.max(-10, Math.min(10, dx * 0.18));
      displayX = swipe.baseX + rubber;
    } else {
      const targetRect = opts[targetIndex].getBoundingClientRect();
      const targetX = targetRect.left - sr.left;
      const distance = Math.max(12, Math.abs(targetX - swipe.baseX));
      const progress = Math.min(1, Math.abs(dx) / distance);
      displayX = swipe.baseX + (targetX - swipe.baseX) * progress;
    }
    thumb.style.transform = `translateX(${displayX}px)`;
    swipe.dragX = displayX;
    return true;
  }

  function finishRangeSwipe(id: number, clientX: number, cancelled: boolean): void {
    const swipe = rangeSwipeRef.current;
    if (!swipe || swipe.id !== id) return;
    rangeSwipeRef.current = null;
    if (!swipe.active) return;
    // Keep click suppression until the synthesized click arrives (Firefox Android can
    // dispatch it after a frame); a new pointerdown/touchstart clears it for normal taps.
    rangeSuppressClickRef.current = true;
    if (cancelled) {
      snapThumbBack(swipe.dragX ?? swipe.baseX, swipe.baseX);
      return;
    }
    const switchEl = rangeSwitchRef.current;
    const width = switchEl?.getBoundingClientRect().width ?? 0;
    const threshold = Math.max(16, Math.min(28, width * 0.14));
    const dx = clientX - swipe.startX;
    let targetIndex = swipe.startIndex;
    if (dx <= -threshold) targetIndex = Math.max(0, swipe.startIndex - 1);
    else if (dx >= threshold) targetIndex = Math.min(STATS_RANGES.length - 1, swipe.startIndex + 1);
    if (targetIndex !== swipe.startIndex) {
      if (swipe.dragX !== null) prevThumbXRef.current = swipe.dragX;
      changeRange(STATS_RANGES[targetIndex]);
    } else {
      snapThumbBack(swipe.dragX ?? swipe.baseX, swipe.baseX);
    }
  }

  function onRangePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    beginRangeSwipe(event.pointerId, event.clientX, event.clientY);
  }

  function onRangePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    const swipe = rangeSwipeRef.current;
    if (!swipe || swipe.id !== event.pointerId) return;
    const wasActive = swipe.active;
    const active = updateRangeSwipe(event.pointerId, event.clientX, event.clientY);
    if (!active) return;
    if (!wasActive) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
      }
    }
    event.preventDefault();
  }

  function onRangePointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    finishRangeSwipe(event.pointerId, event.clientX, false);
  }

  function onRangePointerCancel(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'touch') return;
    finishRangeSwipe(event.pointerId, event.clientX, true);
  }

  function onRangeClickCapture(event: ReactMouseEvent<HTMLDivElement>): void {
    if (!rangeSuppressClickRef.current) return;
    rangeSuppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function onRangeKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = Math.min(STATS_RANGES.length - 1, index + 1);
    else if (event.key === 'ArrowLeft') nextIndex = Math.max(0, index - 1);
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = STATS_RANGES.length - 1;
    if (nextIndex === null || nextIndex === index) return;
    event.preventDefault();
    const next = STATS_RANGES[nextIndex];
    changeRange(next);
    window.requestAnimationFrame(() => {
      rangeSwitchRef.current
        ?.querySelector<HTMLElement>(`.stats-range-opt[data-weeks="${next}"]`)
        ?.focus({ preventScroll: true });
    });
  }

  function openShare(): void {
    if (!summary || !heatRange || summary.totalMessages <= 0) return;
    let url: string | null = null;
    try {
      url = buildStatsShareImage({
        summary,
        heatRange,
        weeks,
        careTier,
        habitRows,
        now,
        lang,
        stats: s,
        brandName: BRAND,
      });
    } catch {
      url = null;
    }
    setShareUrl(url ?? '');
    setShareOpen(true);
    try {
      const current = window.history.state;
      const base = current && typeof current === 'object' ? current : {};
      window.history.pushState({ ...base, cursordropStatsShare: true }, '');
      sharePushedRef.current = true;
    } catch {
      sharePushedRef.current = false;
    }
  }

  function closeShare(): void {
    if (!shareOpen) return;
    setShareOpen(false);
    if (sharePushedRef.current) {
      sharePushedRef.current = false;
      try {
        window.history.back();
      } catch {}
    }
  }

  function saveShare(): void {
    if (!shareUrl) return;
    const link = document.createElement('a');
    link.href = shareUrl;
    link.download = `${s.share.fileName}-${localDateKey(now)}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const hasHistory = Boolean(phase === 'ready' && summary && summary.firstDay !== null);
  const hasRangeData = Boolean(hasHistory && summary && summary.totalMessages > 0);
  const canShare = hasRangeData;
  const heatStep = Math.min(10, Math.max(3, Math.round(160 / weeks)));
  const heatGridStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`,
  };
  const heatMinWidth = weeks * HEAT_MIN_CELL + (weeks - 1) * 3;

  // Non-passive native touch listeners keep Firefox Android from turning the gesture into
  // a page scroll/synthetic click.
  useEffect(() => {
    if (!open || phase !== 'ready' || !hasHistory) return;
    const el = rangeSwitchRef.current;
    if (!el) return;
    const findTouch = (list: TouchList, id: number): Touch | null => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };
    const onTouchStart = (event: TouchEvent) => {
      const current = rangeSwipeRef.current;
      if (current) {
        rangeSwipeRef.current = null;
        if (current.active) snapThumbBack(current.dragX ?? current.baseX, current.baseX);
      }
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      beginRangeSwipe(touch.identifier, touch.clientX, touch.clientY);
    };
    const onTouchMove = (event: TouchEvent) => {
      const swipe = rangeSwipeRef.current;
      if (!swipe) return;
      const touch = findTouch(event.touches, swipe.id) ?? findTouch(event.changedTouches, swipe.id);
      if (!touch) return;
      const active = updateRangeSwipe(swipe.id, touch.clientX, touch.clientY);
      if (active) event.preventDefault();
    };
    const onTouchEnd = (event: TouchEvent) => {
      const swipe = rangeSwipeRef.current;
      if (!swipe) return;
      const touch = findTouch(event.changedTouches, swipe.id);
      if (!touch) return;
      if (swipe.active) event.preventDefault();
      finishRangeSwipe(swipe.id, touch.clientX, event.type === 'touchcancel');
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, phase, weeks, lang, hasHistory]);

  if (!open || typeof document === 'undefined') return null;

  const dayLabels = [s.weekdays[0], '', s.weekdays[1], '', s.weekdays[2], '', ''];

  return createPortal(
    <div className="stats-page" data-stats-page>
      <div className="stats-stage">
        <section
          className="stats-app"
          ref={appRef}
          tabIndex={-1}
          aria-label={`${BRAND} · ${s.title}`}
        >
          <h1 className="sr-only">{s.title}</h1>
          <header className="stats-head">
            <div className="stats-nav">
              <button
                className="stats-back"
                type="button"
                aria-label={s.backAria}
                title={s.backAria}
                onClick={() => onClose()}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 6l-6 6 6 6" />
                </svg>
              </button>
              <span className="stats-page-title">{s.title}</span>
              <button
                className="stats-share-icon"
                type="button"
                aria-label={s.shareAria}
                title={s.shareAria}
                disabled={!canShare}
                onClick={openShare}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="18" cy="5" r="2.4" />
                  <circle cx="6" cy="12" r="2.4" />
                  <circle cx="18" cy="19" r="2.4" />
                  <path d="M8.1 10.8l7.8-4.5" />
                  <path d="M8.1 13.2l7.8 4.5" />
                </svg>
              </button>
            </div>
            <div className="stats-brand">
              <BrandMark />
              <span className="stats-brand-name">{BRAND}</span>
            </div>
          </header>

          <div className="stats-scroll" ref={scrollRef}>
            <div className="stats-content">
              {phase === 'loading' && (
                <div className="stats-state" role="status">
                  <p>{s.loading}</p>
                </div>
              )}
              {phase === 'error' && (
                <div className="stats-state">
                  <p role="alert">{loadError === 'offline' ? s.errorOffline : s.errorHttp}</p>
                  <button
                    className="stats-retry"
                    type="button"
                    onClick={() => setReloadKey((value) => value + 1)}
                  >
                    {s.retry}
                  </button>
                </div>
              )}
              {hasHistory && summary && (
                <>
                  <section className="stats-scope" aria-label={s.rangeAria}>
                    <span className="stats-scope-label">{s.scopeLabel}</span>
                    <div
                      className="stats-range"
                      ref={rangeSwitchRef}
                      role="group"
                      aria-label={s.rangeAria}
                      onPointerDown={onRangePointerDown}
                      onPointerMove={onRangePointerMove}
                      onPointerUp={onRangePointerUp}
                      onPointerCancel={onRangePointerCancel}
                      onClickCapture={onRangeClickCapture}
                    >
                      <span className="stats-range-thumb" ref={rangeThumbRef} aria-hidden="true" />
                      {STATS_RANGES.map((value, index) => (
                        <button
                          key={value}
                          className="stats-range-opt"
                          type="button"
                          data-weeks={value}
                          aria-pressed={weeks === value}
                          onClick={() => changeRange(value)}
                          onKeyDown={(event) => onRangeKeyDown(event, index)}
                        >
                          {shortRangeLabel(value, lang)}
                        </button>
                      ))}
                    </div>
                  </section>
                  {hasRangeData && heatRange && (
                    <>
                  <section
                    className="stats-block stats-block--lead"
                    aria-labelledby="statsRhythmTitle"
                  >
                    <div className="stats-block-head">
                      <h2 id="statsRhythmTitle">{s.rhythmTitle}</h2>
                      <span>{rangeLabel(weeks, lang)}</span>
                    </div>

                    <div
                      className={
                        'stats-heat' + (heatScrollable ? ' is-scrollable' : '')
                      }
                      ref={heatElRef}
                      onPointerOver={onHeatPointerOver}
                      onPointerLeave={onHeatPointerLeave}
                      onPointerDown={onHeatPointerDown}
                      onPointerMove={onHeatPointerMove}
                    >
                      <div className="stats-heat-daycol" aria-hidden="true">
                        {dayLabels.map((label, index) => (
                          <span key={index}>{label}</span>
                        ))}
                      </div>
                      <div className="stats-heat-viewport" ref={heatViewportRef}>
                        <div
                          className="stats-heat-canvas"
                          style={{ minWidth: `${heatMinWidth}px` }}
                        >
                          <div
                            className="stats-heat-months"
                            aria-hidden="true"
                            style={heatGridStyle}
                          >
                            {heatRange.monthLabels.map((month) => (
                              <span
                                key={`${month.col}-${month.label}`}
                                className={month.end ? 'is-end' : undefined}
                                style={{ gridColumn: month.col + 1 }}
                              >
                                {month.label}
                              </span>
                            ))}
                          </div>
                          <div className="stats-heat-grid-wrap" key={weeks}>
                            <div
                              className="stats-heat-grid"
                              style={heatGridStyle}
                              role="grid"
                              tabIndex={0}
                              aria-label={s.heatAria(rangeLabel(weeks, lang))}
                              aria-activedescendant={
                                effectiveActiveKey ? `stats-heat-${effectiveActiveKey}` : undefined
                              }
                              onFocus={onHeatGridFocus}
                              onKeyDown={onHeatGridKeyDown}
                            >
                              {heatRange.columns.map((column, col) => (
                                <div className="stats-heat-col" role="row" key={col}>
                                  {column.map((cell, row) => {
                                    const delay = (col + row) * heatStep;
                                    if (cell.isFuture || !cell.date || !cell.key) {
                                      return (
                                        <span
                                          key={`${col}-${row}`}
                                          className="stats-heat-cell is-future"
                                          style={heatCellStyle(delay)}
                                          role="presentation"
                                        />
                                      );
                                    }
                                    const dateLabel = formatMonthDay(cell.date, lang);
                                    const label =
                                      cell.count > 0
                                        ? s.readoutDay(dateLabel, cell.count, cell.chars)
                                        : s.readoutNone(dateLabel);
                                    return (
                                      <span
                                        key={`${col}-${row}`}
                                        id={`stats-heat-${cell.key}`}
                                        className={
                                          'stats-heat-cell' +
                                          (cell.isToday ? ' is-today' : '') +
                                          (cell.key === selectedKey ? ' is-selected' : '') +
                                          (cell.key === effectiveActiveKey ? ' is-active' : '')
                                        }
                                        style={heatCellStyle(delay)}
                                        role="gridcell"
                                        data-heat-key={cell.key}
                                        data-level={cell.level}
                                        title={label}
                                        aria-label={label}
                                        aria-selected={cell.key === selectedKey}
                                      />
                                    );
                                  })}
                                </div>
                              ))}
                            </div>
                            <span className="stats-heat-sheen" aria-hidden="true" />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="stats-heat-foot">
                      <p className="stats-heat-readout" ref={readoutRef} aria-live="polite">
                        {readoutText}
                      </p>
                      <div className="stats-heat-legend" aria-hidden="true">
                        <span>{s.legendLess}</span>
                        <i data-level="0" />
                        <i data-level="1" />
                        <i data-level="2" />
                        <i data-level="3" />
                        <i data-level="4" />
                        <span>{s.legendMore}</span>
                      </div>
                    </div>
                  </section>

                  <section
                    className="stats-total-strip stats-enter"
                    style={delayStyle(100)}
                    aria-label={s.totals.messages + ' / ' + s.totals.chars + ' / ' + s.totals.activeDays}
                  >
                    <div className="stats-total">
                      <strong>{formatCount(summary.totalMessages)}</strong>
                      <span>{s.totals.messages}</span>
                    </div>
                    <div className="stats-total">
                      <strong>{formatCount(summary.totalChars)}</strong>
                      <span className="stats-total-chars">
                        {s.totals.chars}
                        {rangeComparison && (
                          <span className="stats-compare" ref={compareRef}>
                            <button
                              className="stats-compare-info"
                              type="button"
                              aria-label={s.literaryAria}
                              aria-expanded={compareOpen}
                              aria-controls={compareOpen ? 'statsCompareTip' : undefined}
                              aria-describedby={compareOpen ? 'statsCompareTip' : undefined}
                              onClick={() => setCompareOpen((value) => !value)}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 11v5" />
                                <path d="M12 8h.01" />
                              </svg>
                            </button>
                            {compareOpen && (
                              <span className="stats-compare-tip" id="statsCompareTip" role="tooltip">
                                {rangeComparison}
                                {lang === 'en' ? '.' : ''}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="stats-total">
                      <strong>{formatCount(summary.activeDays)}</strong>
                      <span>{s.totals.activeDays}</span>
                    </div>
                    <p className="stats-total-all">
                      {s.allTimeLine(
                        formatCount(summary.allTimeMessages),
                        formatCount(summary.allTimeChars),
                      )}
                      {allTimeComparison ? ` · ${allTimeComparison}` : ''}
                    </p>
                  </section>

                  <section
                    className="stats-block stats-enter"
                    style={delayStyle(160)}
                    aria-labelledby="statsHoursTitle"
                  >
                    <div className="stats-block-head">
                      <h2 id="statsHoursTitle">{s.hoursTitle}</h2>
                      <span>{s.hoursMeta}</span>
                    </div>
                    <div
                      className="stats-hours"
                      ref={hoursElRef}
                      role="group"
                      aria-label={s.hoursAria}
                      onPointerOver={onHoursPointerOver}
                      onPointerLeave={onHoursPointerLeave}
                      onPointerDown={onHoursPointerDown}
                      onPointerMove={onHoursPointerMove}
                    >
                      {summary.hourCounts.map((count, hour) => {
                        const height =
                          count === 0 ? 3 : Math.max(5, Math.round((count / maxHourCount) * 100));
                        const isPeak = hour === peakHour && peakCount > 0;
                        const label = s.hoursBarAria(hour, count);
                        return (
                          <button
                            key={hour}
                            className={
                              'stats-hour' +
                              (isPeak ? ' is-peak' : '') +
                              (selectedHour === hour ? ' is-selected' : '')
                            }
                            type="button"
                            style={hourBarStyle(hour)}
                            data-hour={hour}
                            data-count={count}
                            data-peak={isPeak ? 'true' : undefined}
                            aria-label={label}
                            aria-pressed={selectedHour === hour}
                            title={label}
                            onClick={(event) => {
                              if (event.detail === 0) selectHour(hour, true);
                            }}
                          >
                            <i style={{ height: `${height}%` }} />
                          </button>
                        );
                      })}
                    </div>
                    <div className="stats-hours-axis" aria-hidden="true">
                      {s.hoursAxis.map((label, index) => (
                        <span key={index}>{label}</span>
                      ))}
                    </div>
                    <p className="stats-block-note" ref={hourNoteRef} aria-live="polite">
                      {hourNoteText}
                    </p>
                  </section>

                  <section
                    className="stats-block stats-enter"
                    style={delayStyle(220)}
                    aria-labelledby="statsHabitsTitle"
                  >
                    <div className="stats-block-head">
                      <h2 id="statsHabitsTitle">{s.habitsTitle}</h2>
                    </div>
                    <dl className="stats-habits">
                      {habitRows.map((row) => (
                        <div className="stats-habit" key={row.label}>
                          <dt>{row.label}</dt>
                          <dd title={row.value}>{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                    </>
                  )}

                  {hasRangeData && careCopy && (
                    <section
                      className="stats-care-note stats-enter"
                      style={delayStyle(260)}
                      aria-labelledby="statsCareKicker"
                    >
                      <div className="stats-block-head">
                        <h2 id="statsCareKicker">{s.careKicker}</h2>
                      </div>
                      <div className="stats-care-quote">
                        <p className="stats-care-line">{careCopy.line}</p>
                        <p className="stats-care-sub">{careCopy.sub}</p>
                      </div>
                    </section>
                  )}

                  <footer className="stats-foot stats-enter" style={delayStyle(300)}>
                    <div className="stats-foot-brand">
                      <div className="stats-sign" aria-hidden="true">
                        <BrandMark />
                        <span>{BRAND}</span>
                      </div>
                      <p className="stats-foot-tagline">{s.share.footerTagline}</p>
                    </div>
                    <p className="stats-foot-together">
                      {s.togetherLine(
                        summary.daysTogether,
                        summary.firstDay ? formatYearMonthDay(summary.firstDay, lang) : '',
                      )}
                    </p>
                  </footer>
                </>
              )}
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={shareOpen}
        id="statsShareDialog"
        className="stats-share-modal"
        onClose={closeShare}
        labelledBy="statsShareTitle"
      >
        <div className="stats-share-panel">
          <header className="stats-share-head">
            <div>
              <p className="stats-share-kicker">
                {BRAND} · {s.title}
              </p>
              <h2 id="statsShareTitle">{s.share.title}</h2>
            </div>
            <button
              className="stats-share-close"
              type="button"
              aria-label={s.share.closeAria}
              onClick={closeShare}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>
          <div className="stats-share-body">
            {shareUrl ? (
              <img className="stats-share-image" src={shareUrl} alt={s.share.imageAlt} />
            ) : (
              <p className="stats-share-failed" role="alert">
                {s.share.failed}
              </p>
            )}
          </div>
          <div className="stats-share-footbar">
            <button
              className="stats-share-save"
              type="button"
              disabled={!shareUrl}
              onClick={saveShare}
            >
              {s.share.save}
            </button>
            <p className="stats-share-note">{s.share.note}</p>
          </div>
        </div>
      </Modal>
    </div>,
    document.body,
  );
}
