// Copies message text to this device's clipboard. The LAN page is often served over plain
// HTTP, where navigator.clipboard is unavailable, so fall back to a hidden textarea.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  if (typeof document === 'undefined') return false;
  const activeElement = document.activeElement;
  const active =
    activeElement && typeof (activeElement as HTMLElement).focus === 'function'
      ? (activeElement as HTMLElement)
      : null;
  let area: HTMLTextAreaElement | null = null;
  let selection: Selection | null = null;
  let previous: Range | null = null;
  let ok = false;
  try {
    selection = document.getSelection();
    previous = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, area.value.length);
    ok = Boolean(typeof document.execCommand === 'function' && document.execCommand('copy'));
  } catch {
    ok = false;
  } finally {
    if (area) {
      try {
        area.remove();
      } catch {}
    }
    try {
      if (selection) {
        selection.removeAllRanges();
        if (previous) selection.addRange(previous);
      }
    } catch {}
    try {
      if (active && active.isConnected && document.activeElement !== active) {
        active.focus({ preventScroll: true });
      }
    } catch {}
  }
  return ok;
}
