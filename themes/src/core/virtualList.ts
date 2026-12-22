import { getLanguage, ui } from '../i18n';
import type { Message } from './client';

export interface VirtualItem {
  id?: string;
  clientId?: string;
  text?: string;
  status?: string;
  error?: string | null;
  errorDetail?: string | null;
  source?: string;
}

export interface VirtualListOptions<T extends VirtualItem> {
  scroller: HTMLElement;
  loadMoreAt?: 'top' | 'bottom';
  overscan?: number;
  onLoadMore?: () => void;
  keyOf?: (item: T) => string;
  renderItem?: (item: T, index: number) => string;
}

export interface VirtualRenderOptions<T extends VirtualItem> {
  items: T[];
  hasMore?: boolean;
  loadingMore?: boolean;
  mode?: 'keep' | 'start' | 'end' | 'more' | string;
  keyOf?: (item: T) => string;
  renderItem?: (item: T, index: number) => string;
  anchor?: { key: string; offset: number } | null;
}

export interface VirtualList<T extends VirtualItem> {
  render(options: VirtualRenderOptions<T>): void;
  clear(): void;
  destroy(): void;
}

export function captureFocus(): { action: string; id: string } | null {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return null;
  if (el.dataset && el.dataset.action) {
    return { action: el.dataset.action, id: el.dataset.id || '' };
  }
  return null;
}

export function restoreFocus(token: { action: string; id: string } | null): void {
  if (!token) return;
  const buttons = document.querySelectorAll<HTMLElement>('[data-action]');
  let target: HTMLElement | null = null;
  let fallback: HTMLElement | null = null;
  for (let i = 0; i < buttons.length; i++) {
    const el = buttons[i];
    if (!el || (el as HTMLButtonElement).disabled || el.dataset.action !== token.action) continue;
    if (!fallback) fallback = el;
    if (!token.id || el.dataset.id === token.id) {
      target = el;
      break;
    }
  }
  target = target || fallback;
  if (target) target.focus({ preventScroll: true });
}

/**
 * Small dynamic-height virtual list for the message history. Only the visible rows plus
 * a few overscan rows exist in the DOM; older pages keep arriving through `onLoadMore`
 * whenever the scroll position nears the older edge (`loadMoreAt`). Heights are measured
 * after render and cached per message signature (text/status/error/width), with a text-length
 * estimate for rows that have not been rendered yet.
 */
export function createVirtualList<T extends VirtualItem>(
  options: VirtualListOptions<T>,
): VirtualList<T> {
  const scroller = options.scroller;
  const loadMoreAt = options.loadMoreAt === 'top' ? 'top' : 'bottom';
  const overscan = options.overscan || 6;
  const onLoadMore = typeof options.onLoadMore === 'function' ? options.onLoadMore : () => {};
  const styleScroller = scroller as HTMLElement;
  let data: T[] = [];
  let renderItem: (item: T, index: number) => string = () => '';
  let keyOf: (item: T) => string = (item) =>
    item && item.id != null ? String(item.id) : '';
  let heights: Record<string, { sig: string; height: number }> = Object.create(null);
  let keyIndex: Record<string, number> = Object.create(null);
  let prefix: number[] = [0];
  let loaderHeight = 40;
  let hasMore = false;
  let loadingMore = false;
  let renderedStart = 0;
  let renderedEnd = 0;
  let frame = 0;
  let resizeTimer = 0;
  let active = false;

  function width(): number {
    return scroller.clientWidth || 360;
  }

  function signature(item: T): string {
    const text = item && typeof item.text === 'string' ? item.text : '';
    let newlines = 0;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) newlines++;
    }
    return (
      width() +
      '|' +
      (item && item.status) +
      '|' +
      ((item && item.error) || '') +
      '|' +
      ((item && item.errorDetail) || '') +
      '|' +
      ((item && item.source) || '') +
      '|' +
      text.length +
      '|' +
      newlines
    );
  }

  function estimate(item: T): number {
    const text = item && typeof item.text === 'string' ? item.text : '';
    const charsPerLine = Math.max(8, Math.floor((width() - 36) / 17));
    let lines = 0;
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      lines += Math.max(1, Math.ceil(Math.max(parts[i].length, 1) / charsPerLine));
    }
    return 54 + Math.max(1, lines) * 26;
  }

  function heightAt(index: number): number {
    const item = data[index];
    const key = keyOf(item);
    const entry = heights[key];
    if (entry && entry.sig === signature(item)) return entry.height;
    return estimate(item);
  }

  function rebuild(): void {
    prefix = new Array(data.length + 1);
    prefix[0] = loadMoreAt === 'top' && hasMore ? loaderHeight : 0;
    for (let i = 0; i < data.length; i++) prefix[i + 1] = prefix[i] + heightAt(i);
  }

  function totalHeight(): number {
    return prefix[data.length] + (loadMoreAt === 'bottom' && hasMore ? loaderHeight : 0);
  }

  function maxScroll(): number {
    return Math.max(0, totalHeight() - (scroller.clientHeight || 0));
  }

  function indexOfKey(key: string | null | undefined): number {
    if (key == null) return -1;
    const index = keyIndex[key];
    return typeof index === 'number' ? index : -1;
  }

  function indexAt(y: number): number {
    let lo = 0;
    let hi = data.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (prefix[mid + 1] <= y) lo = mid + 1;
      else hi = mid;
    }
    if (!data.length) return 0;
    return Math.min(Math.max(lo, 0), data.length - 1);
  }

  function rangeFor(scrollTop: number): { start: number; end: number } {
    if (!data.length) return { start: 0, end: 0 };
    const viewport = scroller.clientHeight || 400;
    const first = indexAt(scrollTop + 1);
    const last = indexAt(scrollTop + viewport);
    const start = Math.max(0, first - overscan);
    const end = Math.min(data.length, last + overscan + 1);
    if (end <= start) return { start, end: Math.min(data.length, start + 1) };
    return { start, end };
  }

  function captureAnchor(): { key: string; offset: number; scrollTop: number } | null {
    if (!data.length) return null;
    const st = scroller.scrollTop || 0;
    const idx = indexAt(st + 1);
    return { key: keyOf(data[idx]), offset: st - prefix[idx], scrollTop: st };
  }

  function loaderHtml(): string {
    const labels = ui[getLanguage()].history;
    return (
      '<div class="list-more' +
      (loadMoreAt === 'top' ? ' list-more--top' : '') +
      '"><button class="load-more" type="button" data-action="more"' +
      (loadingMore ? ' disabled' : '') +
      '>' +
      (loadingMore ? labels.loadingMore : labels.loadOlder) +
      '</button></div>'
    );
  }

  function measure(): boolean {
    const nodes = scroller.querySelectorAll<HTMLElement>('[data-vitem]');
    let changed = false;
    for (let i = 0; i < nodes.length; i++) {
      const index = renderedStart + i;
      if (index >= renderedEnd || index >= data.length) break;
      const item = data[index];
      const key = keyOf(item);
      const sig = signature(item);
      const el = nodes[i];
      const rect = el.getBoundingClientRect();
      let height = rect.height;
      const cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (cs) height += (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
      const entry = heights[key];
      if (!entry || entry.sig !== sig || Math.abs(entry.height - height) > 0.4) {
        heights[key] = { sig, height };
        changed = true;
      }
    }
    const loader = scroller.querySelector<HTMLElement>('.list-more');
    if (loader) {
      const measuredLoader = loader.getBoundingClientRect().height;
      if (measuredLoader > 0 && Math.abs(loaderHeight - measuredLoader) > 0.4) {
        loaderHeight = measuredLoader;
        changed = true;
      }
    }
    if (changed) rebuild();
    return changed;
  }

  function paintRange(range: { start: number; end: number }): void {
    let html = '';
    if (loadMoreAt === 'top' && hasMore) html += loaderHtml();
    const topSpacer =
      prefix[range.start] - (loadMoreAt === 'top' && hasMore ? loaderHeight : 0);
    html +=
      '<div class="v-spacer" aria-hidden="true" style="height:' +
      Math.max(0, topSpacer).toFixed(2) +
      'px"></div>';
    for (let i = range.start; i < range.end; i++) html += renderItem(data[i], i);
    const bottomSpacer = prefix[data.length] - prefix[range.end];
    html +=
      '<div class="v-spacer" aria-hidden="true" style="height:' +
      Math.max(0, bottomSpacer).toFixed(2) +
      'px"></div>';
    if (loadMoreAt === 'bottom' && hasMore) html += loaderHtml();
    renderedStart = range.start;
    renderedEnd = range.end;
    scroller.innerHTML = html;
    measure();
  }

  function scrollFor(
    mode: string,
    anchor: { key: string; offset: number } | null,
    fallback: number,
  ): number {
    if (mode === 'start') return 0;
    if (mode === 'end') return maxScroll();
    if (anchor) {
      const index = indexOfKey(anchor.key);
      if (index >= 0) return prefix[index] + anchor.offset;
    }
    return Math.max(0, Math.min(fallback || 0, maxScroll()));
  }

  function paint(
    mode: string,
    anchor: { key: string; offset: number } | null,
    fallback: number,
    depth: number,
  ): void {
    let target = scrollFor(mode, anchor, fallback);
    const range = rangeFor(target);
    paintRange(range);
    target = scrollFor(mode, anchor, fallback);
    target = Math.max(0, Math.min(target, maxScroll()));
    scroller.scrollTop = target;
    const nextRange = rangeFor(target);
    if (depth < 3 && (nextRange.start !== range.start || nextRange.end !== range.end)) {
      paint(mode, anchor, target, depth + 1);
    }
  }

  function onScroll(): void {
    if (!active || !data.length) return;
    const st = scroller.scrollTop || 0;
    const viewport = scroller.clientHeight || 400;
    if (hasMore && !loadingMore) {
      const near = loadMoreAt === 'top' ? st < 90 : st + viewport > totalHeight() - 90;
      if (near) onLoadMore();
    }
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (!active || !data.length) return;
      const current = scroller.scrollTop || 0;
      const range = rangeFor(current);
      if (range.start === renderedStart && range.end === renderedEnd) return;
      const idx = indexAt(current + 1);
      const anchor = { key: keyOf(data[idx]), offset: current - prefix[idx] };
      paint('keep', anchor, current, 0);
    });
  }

  function onResize(): void {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      resizeTimer = 0;
      if (!active || !data.length) return;
      const old = captureAnchor();
      rebuild();
      paint('keep', old, scroller.scrollTop || 0, 0);
    }, 120);
  }

  // Programmatic virtual-list positioning must be instantaneous; a themed `scroll-behavior: smooth` would otherwise animate through the top edge and trigger lazy loading repeatedly.
  styleScroller.style.scrollBehavior = 'auto';
  scroller.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  if (document.fonts && document.fonts.ready) void document.fonts.ready.then(onResize);

  function render(opts: VirtualRenderOptions<T>): void {
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    const oldAnchor = data.length ? captureAnchor() : null;
    const fallback = scroller.scrollTop || 0;
    data = Array.isArray(opts.items) ? opts.items : [];
    if (typeof opts.renderItem === 'function') renderItem = opts.renderItem;
    if (typeof opts.keyOf === 'function') keyOf = opts.keyOf;
    keyIndex = Object.create(null);
    for (let i = 0; i < data.length; i++) keyIndex[keyOf(data[i])] = i;
    hasMore = Boolean(opts.hasMore);
    loadingMore = Boolean(opts.loadingMore);
    const mode = opts.mode || 'keep';
    if (!data.length) {
      clear();
      return;
    }
    active = true;
    if (hasMore && !loaderHeight) loaderHeight = 40;
    rebuild();
    let anchor: { key: string; offset: number } | null = null;
    if (mode !== 'start' && mode !== 'end') {
      if (opts.anchor) anchor = opts.anchor;
      else if (oldAnchor) anchor = oldAnchor;
    }
    paint(mode, anchor, fallback, 0);
  }

  function clear(): void {
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    active = false;
    data = [];
    heights = Object.create(null);
    keyIndex = Object.create(null);
    prefix = [0];
    renderedStart = 0;
    renderedEnd = 0;
  }

  function destroy(): void {
    clear();
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = 0;
    scroller.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
  }

  return { render, clear, destroy };
}

/** Type helper for theme history renderers. */
export type HistoryItem = Message;
