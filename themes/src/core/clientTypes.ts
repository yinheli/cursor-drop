import type { AgentSnapshot } from './agentsStream';
import type { SwipeDirection, ZoomPhase } from './controlInput';
import type { LatencyProbeResult } from './latencyTest';
import type { QuickActionProfile } from './quickActions';
import type { SoundKind, SoundProfile, SoundSettings } from './sounds';
import type { TargetSnapshot } from './targetStream';
import type { WindowSnapshot } from './windowsStream';

export type { AgentPanel, AgentProviderInfo, AgentSnapshot, AgentStatus } from './agentsStream';
export type { WindowPanel, WindowSnapshot, WindowStatus } from './windowsStream';
export type { SwipeDirection, ZoomPhase } from './controlInput';
export type {
  TargetDetail,
  TargetLine,
  TargetSnapshot,
  TargetState,
} from './targetStream';

export type MessageStatus = 'pending' | 'delivered' | 'failed';

export interface Message {
  id: string;
  clientId: string;
  text: string;
  source: 'text' | 'dictation';
  createdAt: number;
  status: MessageStatus;
  error: string | null;
  errorDetail: string | null;
  latencyMs: number | null;
  deviceId: string | null;
  deviceName: string | null;
  local?: boolean;
  retrySameClient?: boolean;
  retryClientId?: string | null;
}

export type SendSuffix = 'none' | 'enter' | 'alt_enter';
export type HostPlatform = 'macos' | 'windows' | 'other';
export type WheelSide = 'left' | 'right';

export interface KeyChordPayload {
  key: string;
  modifiers: string[];
}

export interface SendKeyResult {
  ok: boolean;
  reason?: string;
  code?: string;
}

export type AgentAction = 'focus' | 'toggle_zoom';
export type WindowAction = 'focus' | 'toggle_zoom';

export interface AgentActionResult {
  ok: boolean;
  reason?: string;
  code?: string;
  detail?: string | null;
}

export interface WindowActionResult {
  ok: boolean;
  reason?: string;
  code?: string;
  detail?: string | null;
}

export type InputChannelStatus = 'connecting' | 'ready' | 'offline' | 'closed';

export interface InputChannelState {
  status: InputChannelStatus;
  errorCode: string | null;
  errorDetail: string | null;
}

export type ScrollPixelPhase =
  | 'drag_begin'
  | 'drag_change'
  | 'drag_end'
  | 'momentum_begin'
  | 'momentum_change'
  | 'momentum_end';

export type SelectionAction = 'copy' | 'cancel' | 'paste';

export interface InputChannel {
  start(): void;
  close(): void;
  subscribe(listener: (state: InputChannelState) => void): () => void;
  getState(): InputChannelState;
  sendPing(id: number): boolean;
  sendMove(dx: number, dy: number): void;
  sendScroll(steps: number): void;
  sendScrollPixels(pixels: number, phase?: ScrollPixelPhase, momentum?: number): boolean;
  sendScrollPixels2D(
    x: number,
    y: number,
    phase?: ScrollPixelPhase,
    momentumX?: number,
    momentumY?: number,
  ): boolean;
  sendScrollStop(): void;
  sendZoom(delta: number, phase: ZoomPhase): boolean;
  sendClick(button: 'left' | 'right'): void;
  sendDrag(phase: 'begin' | 'end'): boolean;
  sendSelection(action: SelectionAction): boolean;
  sendGesture(direction: SwipeDirection): boolean;
}

export interface ThemeInfo {
  id: string;
  nameZh: string;
  nameEn: string;
  builtin: boolean;
}

export interface PairingState {
  status: string;
  requestId: string | null;
}

export interface DeviceInfo {
  id?: string;
  name?: string;
}

export type Phase = 'boot' | 'gate' | 'pairing' | 'authorized';
export type HistoryStatus = 'idle' | 'loading' | 'ready' | 'error';
export type ThemesStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ClientState {
  phase: Phase;
  pairing: PairingState | null;
  sessionError: 'offline' | 'http' | null;
  gateReason: 'reapproval' | 'unauthorized' | null;
  deviceId: string;
  deviceName: string;
  device: DeviceInfo | null;
  messages: Message[];
  hasMore: boolean;
  loadingMore: boolean;
  historyStatus: HistoryStatus;
  historyError: 'offline' | 'http' | null;
  sendingClientId: string | null;
  sound: SoundSettings;
  sendSuffix: SendSuffix;
  wheelSide: WheelSide;
  platform: HostPlatform;
  themes: ThemeInfo[];
  themesStatus: ThemesStatus;
  themeError: string;
  selectedTheme: string;
  themeSwitchingId: string | null;
  target: TargetSnapshot | null;
  agents: AgentSnapshot;
  windows: WindowSnapshot;
}

export type ClientEventReason =
  | 'boot'
  | 'gate'
  | 'pairing'
  | 'authorized'
  | 'authLost'
  | 'historyLoading'
  | 'historyError'
  | 'history'
  | 'delete'
  | 'loadingMore'
  | 'pending'
  | 'delivered'
  | 'failed'
  | 'invalid'
  | 'sound'
  | 'suffix'
  | 'layout'
  | 'themes'
  | 'theme'
  | 'target'
  | 'agents'
  | 'windows';

export interface ClientEventPayload {
  after?: string;
  message?: Message;
  text?: string | null;
  code?: string;
  status?: number | string;
  reason?: string;
  scope?: string;
  themeId?: string;
  [key: string]: unknown;
}

export type ClientListener = (
  state: ClientState,
  reason: ClientEventReason,
  payload: ClientEventPayload,
) => void;

export interface SendOptions {
  after?: string;
  clientId?: string;
  suffix?: SendSuffix;
}

export interface SendResult {
  ok: boolean;
  reason?: string;
  message?: Message;
  code?: string;
}

export type StatsHour = [number, number, number];

export interface StatsRange {
  weeks: number;
  messages: number;
  chars: number;
  longestChars: number;
  topDevice: string | null;
}

export interface StatsTotal {
  messages: number;
  chars: number;
}

export interface StatsData {
  firstAt: number | null;
  total: StatsTotal;
  ranges: StatsRange[];
  hours: StatsHour[];
}

export type StatsFailureReason = 'stale' | 'unauthorized' | 'network' | 'http';

export type StatsResult =
  | { ok: true; stats: StatsData; fetchedAt: number }
  | { ok: false; reason: StatsFailureReason };

export interface DeleteMessageResult {
  ok: boolean;
  reason?: string;
  code?: string;
}

export interface ThemeListResult {
  ok: boolean;
  reason?: string;
  themes?: ThemeInfo[];
  selectedTheme?: string;
}

export interface SelectThemeResult {
  ok: boolean;
  reason?: string;
  code?: string;
  selectedTheme?: string;
  unchanged?: boolean;
}

export type QuickActionsFailureReason =
  | 'stale'
  | 'unauthorized'
  | 'network'
  | 'http'
  | 'invalid_request'
  | 'server';

export type QuickActionsResult =
  | { ok: true; profiles: QuickActionProfile[] }
  | { ok: false; reason: QuickActionsFailureReason };

export interface Client {
  getState(): ClientState;
  subscribe(listener: ClientListener): () => void;
  start(): void;
  send(text: string, options?: SendOptions): Promise<SendResult>;
  retry(): void;
  reloadHistory(): Promise<void>;
  loadMore(): Promise<void>;
  deleteMessage(id: string): Promise<DeleteMessageResult>;
  getStats(): Promise<StatsResult>;
  testHttpLatency(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<LatencyProbeResult>;
  testWebSocketLatency(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<LatencyProbeResult>;
  loadThemes(): Promise<ThemeListResult>;
  selectTheme(themeId: string): Promise<SelectThemeResult>;
  loadQuickActions(): Promise<QuickActionsResult>;
  saveQuickActions(profiles: QuickActionProfile[]): Promise<QuickActionsResult>;
  setSound(patch: Partial<SoundSettings>): SoundSettings;
  setSendSuffix(suffix: SendSuffix): SendSuffix;
  setWheelSide(side: WheelSide): WheelSide;
  sendKey(chord: KeyChordPayload): Promise<SendKeyResult>;
  focusAgent(provider: string, id: string): Promise<AgentActionResult>;
  toggleAgentZoom(provider: string, id: string): Promise<AgentActionResult>;
  focusWindow(id: string): Promise<WindowActionResult>;
  toggleWindowZoom(id: string): Promise<WindowActionResult>;
  setWindowPinned(windowId: string, pinned: boolean): Promise<WindowActionResult>;
  setWindowsActive(active: boolean): void;
  openInputChannel(): InputChannel;
  reconnectTarget(): void;
  play(kind: SoundKind): void;
  playTick(direction: 1 | -1): void;
  playWheelTick(direction: 1 | -1): void;
  gateKey(): string;
  themeId: string;
}

export interface ClientOptions {
  themeId: string;
  soundProfile: SoundProfile;
}
