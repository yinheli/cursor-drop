/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

import {
  clearDeviceToken,
  clearPairRequestId,
  loadDeviceId,
  loadDeviceName,
  loadDeviceToken,
  loadPairRequestId,
  loadPairToken,
  loadSendSuffix,
  loadSoundPrefs,
  loadWheelSide,
  readPlatform,
  rememberPlatform,
  saveSoundPrefs,
  storeDeviceName,
  storeDeviceToken,
  storePairRequestId,
  storePairToken,
  writeSendSuffix,
  writeWheelSide,
} from './clientStorage';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

let storage = new MemoryStorage();
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function installWindow(): void {
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: storage,
    crypto: globalThis.crypto,
  };
}

beforeEach(() => {
  storage = new MemoryStorage();
  installWindow();
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 0,
    },
    configurable: true,
  });
});

afterAll(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else delete (globalThis as unknown as { window?: unknown }).window;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete (globalThis as unknown as { navigator?: unknown }).navigator;
});

describe('preferences storage', () => {
  it('migrates the legacy send suffix and persists explicit values', () => {
    expect(loadSendSuffix()).toBe('none');
    storage.setItem('cursordrop.autoEnter', '1');
    expect(loadSendSuffix()).toBe('enter');
    expect(storage.getItem('cursordrop.sendSuffix')).toBe('enter');
    expect(storage.getItem('cursordrop.autoEnter')).toBeNull();

    writeSendSuffix('alt_enter');
    expect(loadSendSuffix()).toBe('alt_enter');
  });

  it('persists wheel side and the reported platform with safe defaults', () => {
    expect(loadWheelSide()).toBe('left');
    writeWheelSide('right');
    expect(loadWheelSide()).toBe('right');

    expect(readPlatform()).toBe('macos');
    expect(rememberPlatform('windows')).toBe('windows');
    expect(readPlatform()).toBe('windows');
    expect(rememberPlatform('linux')).toBeNull();
    expect(readPlatform()).toBe('windows');
  });

  it('stores per-theme sound settings', () => {
    expect(loadSoundPrefs('jian')).toEqual({ on: true, level: 0.35 });
    saveSoundPrefs('jian', { on: false, level: 0.8 });
    expect(loadSoundPrefs('jian')).toEqual({ on: false, level: 0.8 });
    expect(loadSoundPrefs('yehang')).toEqual({ on: true, level: 0.35 });
    storage.setItem('cursordrop.sound.jian', JSON.stringify({ on: true, level: 9 }));
    expect(loadSoundPrefs('jian').level).toBe(1);
  });
});

describe('device identity and tokens', () => {
  it('generates and reuses a valid device id', () => {
    const first = loadDeviceId();
    expect(first).toMatch(/^[A-Za-z0-9._-]{8,64}$/);
    expect(loadDeviceId()).toBe(first);
  });

  it('stores device names and falls back to a generated name', () => {
    storeDeviceName('My Phone');
    expect(loadDeviceName('zh')).toBe('My Phone');
    storage.removeItem('cursordrop.deviceName');
    expect(loadDeviceName('en')).toMatch(/^iPhone · /);
  });

  it('reads, writes, and clears tokens and pending request ids', () => {
    storePairToken('pt');
    expect(loadPairToken()).toBe('pt');
    storePairToken('');
    expect(loadPairToken()).toBe('');

    storeDeviceToken('dt');
    expect(loadDeviceToken()).toBe('dt');
    clearDeviceToken();
    expect(loadDeviceToken()).toBe('');

    expect(loadPairRequestId()).toBeNull();
    storePairRequestId('req');
    expect(loadPairRequestId()).toBe('req');
    clearPairRequestId();
    expect(loadPairRequestId()).toBeNull();
  });
});
