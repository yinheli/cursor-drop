import { createContext, useContext } from 'react';
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';

import type {
  Client,
  ClientEventPayload,
  ClientEventReason,
  ClientState,
  HostPlatform,
  KeyChordPayload,
  Message,
  SendKeyResult,
} from '../core/client';
import type { QuickAction, QuickActionProfile, TemplateQuickAction } from '../core/quickActions';
import type { Language, UiMessages } from '../i18n';
import type { ResolvedThemeCopy } from './types';
import type { RectOrigin } from './motion';

export type MessageAction = 'edit' | 'resend' | 'retry';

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
  lang: Language;
  t: UiMessages;
  copy: ResolvedThemeCopy;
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
  viewerMessage: Message | null;
  viewerOrigin: RectOrigin | null;
  openMessageViewer(id: string, origin?: RectOrigin | null): void;
  closeMessageViewer(): void;
  messageAction(action: MessageAction, message: Message): void;
  refreshHistory(): void;
  reportControlError(code: string | null, detail?: string | null): void;
  openStats(): void;
  lastEvent: ThemeEvent;
  settingsOpen: boolean;
  openSettings(): void;
  closeSettings(): void;
  platform: HostPlatform;
  quickProfiles: QuickActionProfile[];
  activeQuickProfileId: string;
  quickActions: QuickAction[];
  quickLoading: boolean;
  quickActionsError: 'load' | 'save' | null;
  quickEditorOpen: boolean;
  openQuickEditor(): void;
  closeQuickEditor(): void;
  keyboardOpen: boolean;
  openKeyboard(): void;
  closeKeyboard(): void;
  sendKeyChord(
    combo: KeyChordPayload,
    glyph: string,
    options?: { quiet?: boolean },
  ): Promise<SendKeyResult>;
  saveQuickActions(actions: QuickAction[]): void;
  resetQuickActions(): void;
  switchQuickProfile(id: string): void;
  createQuickProfile(): void;
  renameQuickProfile(id: string, name: string): void;
  deleteQuickProfile(id: string): void;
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

