import { localizeDeviceName, type Language } from '../i18n';

import type { HostPlatform, SendSuffix, WheelSide } from './clientTypes';
import { clamp01, type SoundSettings } from './sounds';

const KEYS = {
  pairToken: 'cursordrop.pairToken',
  pairRequestId: 'cursordrop.pairRequestId',
  deviceId: 'cursordrop.deviceId',
  deviceToken: 'cursordrop.deviceToken',
  deviceName: 'cursordrop.deviceName',
} as const;

const SEND_SUFFIX_KEY = 'cursordrop.sendSuffix';
const LEGACY_AUTO_ENTER_KEY = 'cursordrop.autoEnter';
const PLATFORM_KEY = 'cursordrop.platform';
const WHEEL_SIDE_KEY = 'cursordrop.wheelSide';

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {}
}

export function randomHex(bytes: number): string {
  let out = '';
  let arr: Uint8Array<ArrayBuffer> | null = null;
  try {
    if (window.crypto && window.crypto.getRandomValues) {
      arr = new Uint8Array(new ArrayBuffer(bytes));
      window.crypto.getRandomValues(arr);
    }
  } catch {
    arr = null;
  }
  for (let i = 0; i < bytes; i++) {
    const v = arr ? arr[i] : Math.floor(Math.random() * 256);
    out += (v < 16 ? '0' : '') + v.toString(16);
  }
  return out;
}

export function isSendSuffix(value: unknown): value is SendSuffix {
  return value === 'none' || value === 'enter' || value === 'alt_enter';
}

export function loadSendSuffix(): SendSuffix {
  const stored = storageGet(SEND_SUFFIX_KEY);
  if (isSendSuffix(stored)) return stored;
  const legacy = storageGet(LEGACY_AUTO_ENTER_KEY);
  if (legacy !== null) {
    const migrated: SendSuffix = legacy === '1' ? 'enter' : 'none';
    storageSet(SEND_SUFFIX_KEY, migrated);
    storageRemove(LEGACY_AUTO_ENTER_KEY);
    return migrated;
  }
  return 'none';
}

export function writeSendSuffix(suffix: SendSuffix): void {
  storageSet(SEND_SUFFIX_KEY, suffix);
  storageRemove(LEGACY_AUTO_ENTER_KEY);
}

export function loadWheelSide(): WheelSide {
  return storageGet(WHEEL_SIDE_KEY) === 'right' ? 'right' : 'left';
}

export function writeWheelSide(side: WheelSide): void {
  storageSet(WHEEL_SIDE_KEY, side === 'right' ? 'right' : 'left');
}

function parsePlatform(value: unknown): HostPlatform | null {
  return value === 'macos' || value === 'windows' || value === 'other' ? value : null;
}

export function readPlatform(): HostPlatform {
  return parsePlatform(storageGet(PLATFORM_KEY)) || 'macos';
}

export function rememberPlatform(value: unknown): HostPlatform | null {
  const platform = parsePlatform(value);
  if (platform) storageSet(PLATFORM_KEY, platform);
  return platform;
}

export function loadPairToken(): string {
  return storageGet(KEYS.pairToken) || '';
}

export function storePairToken(token: string): void {
  if (token) storageSet(KEYS.pairToken, token);
  else storageRemove(KEYS.pairToken);
}

export function loadDeviceToken(): string {
  return storageGet(KEYS.deviceToken) || '';
}

export function storeDeviceToken(token: string): void {
  storageSet(KEYS.deviceToken, token);
}

export function clearDeviceToken(): void {
  storageRemove(KEYS.deviceToken);
}

export function loadPairRequestId(): string | null {
  return storageGet(KEYS.pairRequestId);
}

export function storePairRequestId(id: string): void {
  storageSet(KEYS.pairRequestId, id);
}

export function clearPairRequestId(): void {
  storageRemove(KEYS.pairRequestId);
}

function detectDeviceName(language: Language): string {
  const ua = String(navigator.userAgent || '');
  let browser = language === 'zh' ? '浏览器' : 'Browser';
  if (/CriOS/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/EdgiOS/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Safari/i.test(ua) && /Version\//i.test(ua)) browser = 'Safari';

  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    return 'iPad · ' + browser;
  }
  if (/iPhone/i.test(ua)) return 'iPhone · ' + browser;
  if (/Android/i.test(ua)) return 'Android · ' + browser;
  return language === 'zh' ? '手机浏览器' : 'Mobile browser';
}

export function loadDeviceId(): string {
  let id = storageGet(KEYS.deviceId);
  if (!id || !/^[A-Za-z0-9._-]{8,64}$/.test(id)) {
    id = 'd-' + randomHex(10);
    storageSet(KEYS.deviceId, id);
  }
  return id;
}

export function loadDeviceName(language: Language): string {
  const stored = storageGet(KEYS.deviceName);
  if (stored && stored.length >= 1 && stored.length <= 80) {
    return localizeDeviceName(stored, language);
  }
  const name = detectDeviceName(language);
  storageSet(KEYS.deviceName, name);
  return name;
}

export function storeDeviceName(name: string): void {
  storageSet(KEYS.deviceName, name);
}

export function loadSoundPrefs(themeId: string): SoundSettings {
  const sound: SoundSettings = { on: true, level: 0.35 };
  try {
    const saved = storageGet('cursordrop.sound.' + themeId);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const value = parsed as Record<string, unknown>;
        if (value.on === false) sound.on = false;
        if (value.level !== undefined) sound.level = clamp01(value.level);
      }
    }
  } catch {}
  return sound;
}

export function saveSoundPrefs(themeId: string, sound: SoundSettings): void {
  storageSet(
    'cursordrop.sound.' + themeId,
    JSON.stringify({ on: sound.on, level: sound.level }),
  );
}
