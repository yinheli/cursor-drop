export const COMPOSER_AUTO_GROW_RATIO = 0.8;
export const COMPOSER_MIN_MAX_HEIGHT = 120;

export function composerMaxHeight(viewportHeight: number): number {
  return Math.max(
    COMPOSER_MIN_MAX_HEIGHT,
    Math.round(Math.max(1, viewportHeight) * COMPOSER_AUTO_GROW_RATIO),
  );
}

export function getViewportHeight(): number {
  const vv = window.visualViewport;
  return Math.max(
    1,
    Math.round(
      (vv && vv.height) || window.innerHeight || document.documentElement.clientHeight || 844,
    ),
  );
}

function isIOS(): boolean {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return (
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  );
}

type ZoomGuardTarget = Pick<Document, 'addEventListener' | 'removeEventListener'>;

const PAGE_GESTURE_EVENTS = ['gesturestart', 'gesturechange', 'gestureend'] as const;

/**
 * Pins the page scale. Viewport meta and CSS `touch-action` cover most browsers, but iOS
 * Safari ignores `user-scalable=no`; blocking its proprietary gesture events stops pinch
 * zoom there. Element-level gestures (`touch-action: none`, e.g. the touchpad) still work.
 */
export function preventPageZoom(target: ZoomGuardTarget = document): () => void {
  const prevent = (event: Event) => event.preventDefault();
  for (const name of PAGE_GESTURE_EVENTS) {
    target.addEventListener(name, prevent, { passive: false });
  }
  return () => {
    for (const name of PAGE_GESTURE_EVENTS) {
      target.removeEventListener(name, prevent);
    }
  };
}

/**
 * Keeps the mobile layout sized to the visual viewport when the soft keyboard overlays the
 * layout viewport. Browsers that resize the layout viewport itself (`resizes-content`) are
 * left to CSS `100dvh` so the native keyboard animation stays smooth.
 *
 * iOS reports drifting intermediate height/offset values during the keyboard animation, so
 * commit only after the reported viewport settles. Android Firefox (resizes-visual when the
 * meta flag is ignored) reports usable per-frame sizes, which are followed immediately.
 */
export function installViewportSync(): () => void {
  const root = document.documentElement;
  const STABLE_MS = 80;
  const MIN_VISIBLE = 120;
  const OVERLAY_THRESHOLD = 48;
  const ios = isIOS();
  let frame = 0;
  let timer = 0;
  let lastState = '';

  const measure = (): { state: string; height: number; top: number; overlay: boolean } | null => {
    const vv = window.visualViewport;
    const layoutHeight = Math.max(
      1,
      Math.round(window.innerHeight || document.documentElement.clientHeight || 844),
    );
    const visualHeight = Math.max(1, Math.round((vv && vv.height) || layoutHeight));
    if (visualHeight < MIN_VISIBLE) return null;
    const overlay = layoutHeight - visualHeight > OVERLAY_THRESHOLD;
    const maxTop = Math.max(0, layoutHeight - visualHeight);
    const top = overlay
      ? Math.min(Math.max(0, Math.round((vv && vv.offsetTop) || 0)), maxTop)
      : 0;
    if (!overlay) {
      return { state: `native|${layoutHeight}`, height: layoutHeight, top: 0, overlay: false };
    }
    return {
      state: `visual|${visualHeight}|${top}`,
      height: visualHeight,
      top,
      overlay: true,
    };
  };

  const commit = (): void => {
    frame = 0;
    timer = 0;
    const next = measure();
    if (!next) return;
    if (next.overlay) {
      root.style.setProperty('--app-height', `${next.height}px`);
      if (next.top > 0) {
        root.style.setProperty('--app-top', `${next.top}px`);
        root.dataset.appTop = '';
      } else {
        root.style.removeProperty('--app-top');
        delete root.dataset.appTop;
      }
    } else {
      // Let CSS 100dvh track layout-viewport resizes natively.
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-top');
      delete root.dataset.appTop;
    }
    if (next.state !== lastState) {
      lastState = next.state;
      window.dispatchEvent(new Event('cursordrop:viewport'));
    }
  };

  const applyFrame = (): void => {
    frame = 0;
    commit();
  };

  const schedule = (): void => {
    if (ios) {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        if (!frame) frame = window.requestAnimationFrame(applyFrame);
      }, STABLE_MS);
      return;
    }
    if (!frame) frame = window.requestAnimationFrame(applyFrame);
  };

  commit();
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    if (timer) window.clearTimeout(timer);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
    window.visualViewport?.removeEventListener('resize', schedule);
    window.visualViewport?.removeEventListener('scroll', schedule);
  };
}
