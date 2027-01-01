/// <reference types="bun" />
import { describe, expect, it } from 'bun:test';

import {
  ARROW_KEYS,
  BACKSPACE_REPEAT_DELAY_MS,
  BACKSPACE_SWIPE_CLEAR_PX,
  INITIAL_KEYBOARD_STATE,
  KEYBOARD_UTILITY_ROW,
  applyKeyboardAction,
  charLegend,
  clearBeforeCursorShortcut,
  effectiveModifiers,
  hasComboModifier,
  isBackspaceSwipeUp,
  isPendingChord,
  keyboardPlatform,
  keyboardRows,
  modifierLabel,
  outputGlyph,
  pendingChordGlyph,
  platformLabel,
  repeatDelayMs,
  type KeyboardAction,
  type KeyboardState,
} from './keyboard';

function run(state: KeyboardState, actions: KeyboardAction[], platform: 'macos' | 'windows' = 'macos') {
  const sends: Array<{ key: string; modifiers: string[]; glyph: string }> = [];
  let current = state;
  for (const action of actions) {
    const result = applyKeyboardAction(current, action, platform);
    if (result.send) sends.push(result.send);
    current = {
      mods: result.mods,
      capsLock: result.capsLock,
      selectedKey: result.selectedKey,
      layer: result.layer,
    };
  }
  return { state: current, sends };
}

const itemKeys = (items: ReturnType<typeof keyboardRows>['top']) =>
  items.map((item) => {
    if (item.kind === 'char' || item.kind === 'fn') return item.key;
    if (item.kind === 'mod') return 'mod:' + item.mod;
    if (item.kind === 'layer') return 'layer:' + item.target;
    return item.kind;
  });

describe('remote keyboard layout', () => {
  it('uses a two-layer mobile layout with a compact utility strip', () => {
    expect(itemKeys(KEYBOARD_UTILITY_ROW)).toEqual(['esc', 'tab', 'caps', 'backspace']);

    const letters = keyboardRows('letters', 'macos');
    expect(itemKeys(letters.top)).toEqual('qwertyuiop'.split(''));
    expect(itemKeys(letters.home)).toEqual('asdfghjkl'.split(''));
    expect(itemKeys(letters.lower)).toEqual([
      'mod:shift',
      'z', 'x', 'c', 'v', 'b', 'n', 'm',
    ]);
    expect(itemKeys(letters.bottom)).toEqual([
      'layer:symbols',
      'mod:control',
      'mod:alt',
      'mod:primary',
      'space',
      'enter',
    ]);

    const symbols = keyboardRows('symbols', 'macos');
    expect(itemKeys(symbols.top)).toEqual('1234567890'.split(''));
    expect(itemKeys(symbols.home)).toEqual([
      'minus', 'equal', 'left_bracket', 'right_bracket', 'backslash', 'semicolon', 'quote',
    ]);
    expect(itemKeys(symbols.lower)).toEqual([
      'mod:shift',
      'comma', 'period', 'slash',
    ]);
    expect(itemKeys(symbols.bottom)).toEqual([
      'layer:letters',
      'mod:control',
      'mod:alt',
      'mod:primary',
      'space',
      'enter',
    ]);
  });

  it('exposes every digit and punctuation key on the symbols layer', () => {
    const symbols = keyboardRows('symbols', 'macos');
    const chars = [...symbols.top, ...symbols.home, ...symbols.lower]
      .filter((item) => item.kind === 'char')
      .map((item) => (item.kind === 'char' ? item.key : ''));
    expect(chars).toEqual([
      '1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
      'minus', 'equal', 'left_bracket', 'right_bracket', 'backslash', 'semicolon', 'quote',
      'comma', 'period', 'slash',
    ]);
    expect(ARROW_KEYS.map((key) => key.key)).toEqual(['up', 'left', 'down', 'right']);
  });

  it('uses left-side modifiers only and switches Win on Windows', () => {
    expect(itemKeys(keyboardRows('letters', 'windows').bottom)).toEqual([
      'layer:symbols',
      'mod:primary',
      'mod:win',
      'mod:alt',
      'space',
      'enter',
    ]);
    expect(itemKeys(keyboardRows('symbols', 'windows').bottom)[0]).toBe('layer:letters');
  });

  it('normalizes host platforms and derives shifted legends', () => {
    expect(keyboardPlatform('macos')).toBe('macos');
    expect(keyboardPlatform('windows')).toBe('windows');
    expect(keyboardPlatform('other')).toBe('macos');
    expect(platformLabel('macos')).toBe('macOS');
    expect(platformLabel('windows')).toBe('Windows');
    expect(charLegend('1', false)).toBe('1');
    expect(charLegend('1', true)).toBe('!');
    expect(charLegend('left_bracket', true)).toBe('{');
    expect(charLegend('a', true)).toBe('A');
    expect(charLegend('space', true)).toBeUndefined();
  });
});

describe('remote keyboard chord rules', () => {
  it('sends plain keys immediately without clearing caps lock', () => {
    const { state, sends } = run(INITIAL_KEYBOARD_STATE, [
      { type: 'press', key: 'a' },
      { type: 'toggleCaps' },
      { type: 'press', key: 'b' },
      { type: 'press', key: '2' },
    ]);
    expect(sends).toEqual([
      { key: 'a', modifiers: [], glyph: 'a' },
      { key: 'b', modifiers: ['shift'], glyph: 'B' },
      { key: '2', modifiers: [], glyph: '2' },
    ]);
    expect(state).toEqual({ mods: [], capsLock: true, selectedKey: null, layer: 'letters' });
  });

  it('sends shift-only characters immediately and clears shift', () => {
    const { state, sends } = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleMod', mod: 'shift' },
      { type: 'press', key: '1' },
      { type: 'toggleMod', mod: 'shift' },
      { type: 'press', key: 'slash' },
      { type: 'toggleMod', mod: 'shift' },
      { type: 'press', key: 'p' },
    ]);
    expect(sends).toEqual([
      { key: '1', modifiers: ['shift'], glyph: '!' },
      { key: 'slash', modifiers: ['shift'], glyph: '?' },
      { key: 'p', modifiers: ['shift'], glyph: 'P' },
    ]);
    expect(state.mods).toEqual([]);
    expect(state.selectedKey).toBeNull();
  });

  it('holds command chords for explicit send and supports selecting a key', () => {
    const selected = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleMod', mod: 'primary' },
      { type: 'press', key: 'p' },
    ]);
    expect(selected.sends).toEqual([]);
    expect(selected.state.selectedKey).toBe('p');
    expect(isPendingChord(selected.state)).toBe(true);
    expect(pendingChordGlyph(selected.state, 'macos')).toBe('⌘P');

    const replaced = run(selected.state, [{ type: 'press', key: 'q' }]);
    expect(replaced.state.selectedKey).toBe('q');
    const deselected = run(replaced.state, [{ type: 'press', key: 'q' }]);
    expect(deselected.state.selectedKey).toBeNull();
  });

  it('keeps shift+command pending and commits on send', () => {
    const pending = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleMod', mod: 'primary' },
      { type: 'toggleMod', mod: 'shift' },
      { type: 'press', key: 'p' },
    ]);
    expect(pending.sends).toEqual([]);
    expect(pendingChordGlyph(pending.state, 'macos')).toBe('⇧⌘P');

    const sent = run(pending.state, [{ type: 'sendPending' }]);
    expect(sent.sends).toEqual([
      { key: 'p', modifiers: ['primary', 'shift'], glyph: '⇧⌘P' },
    ]);
    expect(sent.state).toEqual({ mods: [], capsLock: false, selectedKey: null, layer: 'letters' });
  });

  it('maps win chords and labels on Windows', () => {
    const pending = run(
      INITIAL_KEYBOARD_STATE,
      [
        { type: 'toggleMod', mod: 'win' },
        { type: 'press', key: 'r' },
      ],
      'windows',
    );
    expect(pending.sends).toEqual([]);
    expect(pendingChordGlyph(pending.state, 'windows')).toBe('Win+R');
    expect(modifierLabel(pending.state.mods, 'windows')).toBe('Win');
    const sent = run(pending.state, [{ type: 'sendPending' }], 'windows');
    expect(sent.sends).toEqual([
      { key: 'r', modifiers: ['win'], glyph: 'Win+R' },
    ]);
  });

  it('switches layers while resetting pending modifiers and keeping caps lock', () => {
    const symbols = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleCaps' },
      { type: 'toggleMod', mod: 'primary' },
      { type: 'press', key: 'a' },
      { type: 'toggleLayer' },
    ]);
    expect(symbols.state).toEqual({
      mods: [],
      capsLock: true,
      selectedKey: null,
      layer: 'symbols',
    });
    const digit = run(symbols.state, [{ type: 'press', key: '1' }]);
    expect(digit.sends).toEqual([{ key: '1', modifiers: [], glyph: '1' }]);
    expect(digit.state.layer).toBe('symbols');
    const letters = run(digit.state, [{ type: 'toggleLayer' }]);
    expect(letters.state.layer).toBe('letters');
  });

  it('sends shifted symbols from the symbols layer immediately', () => {
    const { state, sends } = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleLayer' },
      { type: 'toggleMod', mod: 'shift' },
      { type: 'press', key: 'left_bracket' },
      { type: 'toggleMod', mod: 'shift' },
      { type: 'press', key: '1' },
    ]);
    expect(sends).toEqual([
      { key: 'left_bracket', modifiers: ['shift'], glyph: '{' },
      { key: '1', modifiers: ['shift'], glyph: '!' },
    ]);
    expect(state).toEqual({
      mods: [],
      capsLock: false,
      selectedKey: null,
      layer: 'symbols',
    });
  });

  it('derives caps lock shift modifiers for selected command letters', () => {
    const state = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleCaps' },
      { type: 'toggleMod', mod: 'primary' },
      { type: 'press', key: 'a' },
    ]).state;
    expect(effectiveModifiers(state.mods, state.capsLock, 'a')).toEqual([
      'primary',
      'shift',
    ]);
    expect(pendingChordGlyph(state, 'macos')).toBe('⇧⌘A');
  });

  it('drops a selected key when the last command modifier is released', () => {
    const selected = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleMod', mod: 'primary' },
      { type: 'press', key: 'p' },
      { type: 'toggleMod', mod: 'primary' },
    ]);
    expect(selected.state).toEqual({ mods: [], capsLock: false, selectedKey: null, layer: 'letters' });
    expect(selected.sends).toEqual([]);
    const next = run(selected.state, [{ type: 'press', key: 'q' }]);
    expect(next.sends).toEqual([{ key: 'q', modifiers: [], glyph: 'q' }]);
  });

  it('clears pending state without changing caps lock', () => {
    const state = run(INITIAL_KEYBOARD_STATE, [
      { type: 'toggleCaps' },
      { type: 'toggleMod', mod: 'alt' },
      { type: 'press', key: 'tab' },
      { type: 'clear' },
    ]).state;
    expect(state).toEqual({ mods: [], capsLock: true, selectedKey: null, layer: 'letters' });
  });

  it('accelerates backspace repeat while keeping arrow repeat fixed', () => {
    expect(BACKSPACE_REPEAT_DELAY_MS).toBe(380);
    expect(repeatDelayMs('backspace', 0)).toBe(120);
    const early = repeatDelayMs('backspace', 300);
    const middle = repeatDelayMs('backspace', 1600);
    const late = repeatDelayMs('backspace', 4000);
    expect(early).toBeGreaterThan(85);
    expect(middle).toBeLessThan(early);
    expect(late).toBeLessThan(middle);
    expect(late).toBeLessThanOrEqual(30);
    expect(repeatDelayMs('backspace', 60000)).toBe(26);
    expect(repeatDelayMs('up', 10000)).toBe(85);
    expect(repeatDelayMs('left', 0)).toBe(85);
  });

  it('recognizes an upward backspace swipe and rejects other directions', () => {
    expect(BACKSPACE_SWIPE_CLEAR_PX).toBe(32);
    expect(isBackspaceSwipeUp(0, -31)).toBe(false);
    expect(isBackspaceSwipeUp(0, -32)).toBe(true);
    expect(isBackspaceSwipeUp(8, -40)).toBe(true);
    expect(isBackspaceSwipeUp(0, 40)).toBe(false);
    expect(isBackspaceSwipeUp(90, -40)).toBe(false);
  });

  it('maps clear-before-cursor to platform text-editing shortcuts', () => {
    const mac = clearBeforeCursorShortcut('macos');
    expect(mac.chords.map((chord) => chord.key)).toEqual(['up', 'backspace']);
    expect(mac.chords.map((chord) => chord.modifiers)).toEqual([['primary', 'shift'], []]);
    expect(mac.glyph).toBe('⇧⌘↑ ⌫');

    const windows = clearBeforeCursorShortcut('windows');
    expect(windows.chords.map((chord) => chord.key)).toEqual(['home', 'backspace']);
    expect(windows.chords.map((chord) => chord.modifiers)).toEqual([['primary', 'shift'], []]);
    expect(windows.glyph).toBe('Ctrl+Shift+Home ⌫');
  });

  it('shows lowercase glyphs for plain letters and uppercase for shifted/chorded keys', () => {
    expect(outputGlyph('a', [], 'macos')).toBe('a');
    expect(outputGlyph('a', ['shift'], 'macos')).toBe('A');
    expect(outputGlyph('a', ['primary'], 'macos')).toBe('⌘A');
    expect(outputGlyph('a', ['primary', 'shift'], 'macos')).toBe('⇧⌘A');
    expect(outputGlyph('p', [], 'windows')).toBe('p');
    expect(outputGlyph('p', ['shift'], 'windows')).toBe('P');
  });

  it('does not treat shift as a command modifier', () => {
    expect(hasComboModifier(['shift'])).toBe(false);
    expect(hasComboModifier(['shift', 'control'])).toBe(true);
    expect(outputGlyph('semicolon', ['shift'], 'macos')).toBe(':');
    expect(outputGlyph('p', ['primary', 'shift'], 'macos')).toBe('⇧⌘P');
  });
});
