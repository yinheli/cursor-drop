import { createContext, useContext } from 'react';
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';

import type {
  Client,
  ClientEventPayload,
  ClientEventReason,
  ClientState,
  HostPlatform,
  KeyChordPayload,
} from '../core/client';
import type { QuickAction, TemplateQuickAction } from '../core/quickActions';
import type { Language, UiMessages } from '../i18n';
import type { ThemeCopy, ThemeDefinition } from './types';

export interface NoticeState {
  text: string;
  tone: string;
}

export interface ThemeEvent {
  seq: number;
  reason: ClientEventReason;
  payload: ClientEventPayload;
}

export interface AppContextValue {
  definition: ThemeDefinition;
  lang: Language;
  t: UiMessages;
  copy: ThemeCopy;
  setLanguage(language: Language): void;
  client: Client;
  state: ClientState;
  version: number;
  notice: NoticeState;
  draft: string;
  setDraft(value: string): void;
  getDraft(): string;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  composerZoomed: boolean;
  toggleComposerZoom(): void;
  submit(): void;
  historyRef: RefObject<HTMLDivElement | null>;
  onHistoryClick(event: ReactMouseEvent<HTMLElement>): void;
  refreshHistory(): void;
  reportControlError(code: string | null, detail?: string | null): void;
  lastEvent: ThemeEvent;
  settingsOpen: boolean;
  openSettings(): void;
  closeSettings(): void;
  platform: HostPlatform;
  quickActions: QuickAction[];
  quickEditorOpen: boolean;
  openQuickEditor(): void;
  closeQuickEditor(): void;
  saveQuickActions(actions: QuickAction[]): void;
  resetQuickActions(): void;
  sendQuickAction(combo: KeyChordPayload, glyph: string): void;
  insertTemplate(action: TemplateQuickAction): void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside ThemeApp');
  return value;
}

export function themeName(
  theme: { id: string; nameZh: string; nameEn: string },
  lang: Language,
): string {
  return lang === 'en'
    ? theme.nameEn || theme.nameZh || theme.id
    : theme.nameZh || theme.nameEn || theme.id;
}

