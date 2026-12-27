export interface RectOrigin {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
}

export interface BoxRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ExpandInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const ROW_OPEN_FEEDBACK_MS = 320;

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function originFromElement(el: Element | null): RectOrigin | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  let radius = 0;
  try {
    const style = window.getComputedStyle(el);
    radius = Math.max(0, Number.parseFloat(style.borderTopLeftRadius) || 0);
  } catch {}
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    radius,
  };
}

// Clip-path insets on a fullscreen surface so its reveal starts at the origin rect.
// Insets are relative to the surface box, which may be offset by --app-top.
export function expandInsets(origin: RectOrigin, surface: BoxRect): ExpandInsets | null {
  const surfaceRight = surface.left + surface.width;
  const surfaceBottom = surface.top + surface.height;
  const overlapLeft = Math.max(origin.left, surface.left);
  const overlapTop = Math.max(origin.top, surface.top);
  const overlapRight = Math.min(origin.left + origin.width, surfaceRight);
  const overlapBottom = Math.min(origin.top + origin.height, surfaceBottom);
  if (overlapRight - overlapLeft < 1 || overlapBottom - overlapTop < 1) return null;
  return {
    top: overlapTop - surface.top,
    right: surfaceRight - overlapRight,
    bottom: surfaceBottom - overlapBottom,
    left: overlapLeft - surface.left,
  };
}

// Writes the custom properties read by the expand/collapse clip-path keyframes.
export function setExpandVars(el: HTMLElement, insets: ExpandInsets, radius: number): void {
  el.style.setProperty('--expand-top', `${insets.top}px`);
  el.style.setProperty('--expand-right', `${insets.right}px`);
  el.style.setProperty('--expand-bottom', `${insets.bottom}px`);
  el.style.setProperty('--expand-left', `${insets.left}px`);
  el.style.setProperty('--expand-radius', `${Math.max(0, radius)}px`);
}

export function playRowOpenFeedback(el: Element | null): void {
  if (!(el instanceof HTMLElement)) return;
  el.classList.remove('is-viewer-opening');
  // Restart the pop if the same row is reopened quickly.
  void el.offsetWidth;
  el.classList.add('is-viewer-opening');
  window.setTimeout(() => el.classList.remove('is-viewer-opening'), ROW_OPEN_FEEDBACK_MS);
}
