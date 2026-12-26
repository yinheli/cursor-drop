const DRAFT_KEY = 'cursordrop.draft';
const COMPOSER_ZOOM_KEY = 'cursordrop.composerZoom';
const THEME_SWITCH_KEY = 'cursordrop.themeSwitch';

export const MAX_DRAFT_LENGTH = 512 * 1024;

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {}
}

export function loadDraft(): string {
  return storageGet(DRAFT_KEY) ?? '';
}

export function saveDraft(value: string): void {
  if (!value || value.length > MAX_DRAFT_LENGTH) {
    storageRemove(DRAFT_KEY);
    return;
  }
  // Never leave an older shorter draft behind if the current one cannot be stored.
  if (!storageSet(DRAFT_KEY, value)) storageRemove(DRAFT_KEY);
}

export function loadComposerZoom(): boolean {
  return storageGet(COMPOSER_ZOOM_KEY) === '1';
}

export function saveComposerZoom(zoomed: boolean): void {
  if (!zoomed) {
    storageRemove(COMPOSER_ZOOM_KEY);
    return;
  }
  storageSet(COMPOSER_ZOOM_KEY, '1');
}

export function markThemeSwitch(): void {
  try {
    window.sessionStorage.setItem(THEME_SWITCH_KEY, '1');
  } catch {}
}

export function consumeThemeSwitchFlag(): boolean {
  try {
    const reload = window.sessionStorage.getItem(THEME_SWITCH_KEY) === '1';
    window.sessionStorage.removeItem(THEME_SWITCH_KEY);
    return reload;
  } catch {
    return false;
  }
}
