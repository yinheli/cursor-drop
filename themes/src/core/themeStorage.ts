const THEME_DRAFT_KEY = 'cursordrop.themeDraft';
const THEME_SWITCH_KEY = 'cursordrop.themeSwitch';

export function readThemeDraft(): string | null {
  try {
    const draft = window.sessionStorage.getItem(THEME_DRAFT_KEY);
    window.sessionStorage.removeItem(THEME_DRAFT_KEY);
    return draft;
  } catch {
    return null;
  }
}

export function saveThemeDraft(value: string): void {
  try {
    if (value) window.sessionStorage.setItem(THEME_DRAFT_KEY, value);
    else window.sessionStorage.removeItem(THEME_DRAFT_KEY);
  } catch {}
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
