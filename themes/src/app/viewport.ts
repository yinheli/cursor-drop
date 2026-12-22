/** Current visible height (shrinks when the on-screen keyboard opens). */
export function getViewportHeight(): number {
  const vv = window.visualViewport;
  return Math.max(
    1,
    Math.round(
      (vv && vv.height) || window.innerHeight || document.documentElement.clientHeight || 844,
    ),
  );
}

/**
 * Keeps the mobile layout sized to the visual viewport (iOS/Android soft keyboard) so the
 * normal-sized content stays scrollable instead of being hidden behind the keyboard.
 */
export function installViewportSync(): () => void {
  const root = document.documentElement;
  let frame = 0;
  let lastState = '';

  const apply = (): void => {
    frame = 0;
    const height = getViewportHeight();
    const vv = window.visualViewport;
    const top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    root.style.setProperty('--app-height', `${height}px`);
    root.style.setProperty('--app-top', `${top}px`);
    const nextState = `${height}|${top}`;
    if (nextState !== lastState) {
      lastState = nextState;
      window.dispatchEvent(new Event('cursordrop:viewport'));
    }
  };

  const schedule = (): void => {
    if (!frame) frame = window.requestAnimationFrame(apply);
  };

  apply();
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
    window.visualViewport?.removeEventListener('resize', schedule);
    window.visualViewport?.removeEventListener('scroll', schedule);
  };
}
