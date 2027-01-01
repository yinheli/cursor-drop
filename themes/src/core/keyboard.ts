import type { HostPlatform } from './client';
import {
  PUNCTUATION_KEYS,
  comboGlyph,
  sortModifiers,
  type KeyName,
  type Modifier,
} from './quickActions';

export type KeyboardPlatform = 'macos' | 'windows';

export function keyboardPlatform(platform: HostPlatform): KeyboardPlatform {
  return platform === 'windows' ? 'windows' : 'macos';
}

export function platformLabel(platform: HostPlatform): string {
  if (platform === 'windows') return 'Windows';
  if (platform === 'other') return 'Other';
  return 'macOS';
}

export function isLetterKey(key: string): boolean {
  return /^[a-z]$/.test(key);
}

export interface CharLegend {
  main: string;
  shift: string;
}

const DIGIT_SHIFT: Record<string, string> = {
  '1': '!',
  '2': '@',
  '3': '#',
  '4': '$',
  '5': '%',
  '6': '^',
  '7': '&',
  '8': '*',
  '9': '(',
  '0': ')',
};

const PUNCT_LEGENDS: Record<(typeof PUNCTUATION_KEYS)[number], CharLegend> = {
  minus: { main: '-', shift: '_' },
  equal: { main: '=', shift: '+' },
  left_bracket: { main: '[', shift: '{' },
  right_bracket: { main: ']', shift: '}' },
  backslash: { main: '\\', shift: '|' },
  semicolon: { main: ';', shift: ':' },
  quote: { main: "'", shift: '"' },
  comma: { main: ',', shift: '<' },
  period: { main: '.', shift: '>' },
  slash: { main: '/', shift: '?' },
};

export const CHAR_LEGENDS: Record<string, CharLegend> = {};
for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
  const upper = letter.toUpperCase();
  CHAR_LEGENDS[letter] = { main: upper, shift: upper };
}
for (const [digit, shifted] of Object.entries(DIGIT_SHIFT)) {
  CHAR_LEGENDS[digit] = { main: digit, shift: shifted };
}
for (const key of PUNCTUATION_KEYS) {
  CHAR_LEGENDS[key] = PUNCT_LEGENDS[key];
}

export function charLegend(key: string, shiftActive: boolean): string | undefined {
  const legend = CHAR_LEGENDS[key];
  if (!legend) return undefined;
  return shiftActive ? legend.shift : legend.main;
}

export interface KeyboardModifierDef {
  glyph: string;
  text: boolean;
  aria: string;
}

export const MODIFIER_DEFS: Record<KeyboardPlatform, Record<string, KeyboardModifierDef>> = {
  macos: {
    control: { glyph: '⌃', text: false, aria: 'Control' },
    alt: { glyph: '⌥', text: false, aria: 'Option' },
    shift: { glyph: '⇧', text: false, aria: 'Shift' },
    primary: { glyph: '⌘', text: false, aria: 'Command' },
  },
  windows: {
    control: { glyph: 'Ctrl', text: true, aria: 'Control' },
    primary: { glyph: 'Ctrl', text: true, aria: 'Ctrl' },
    win: { glyph: '⊞', text: false, aria: 'Win' },
    alt: { glyph: 'Alt', text: true, aria: 'Alt' },
    shift: { glyph: 'Shift', text: true, aria: 'Shift' },
  },
};

export function modifierDef(platform: KeyboardPlatform, id: Modifier): KeyboardModifierDef {
  const direct = MODIFIER_DEFS[platform][id];
  if (direct) return direct;
  return MODIFIER_DEFS.macos.primary;
}

export type KeyboardLayer = 'letters' | 'symbols';

export type KeyboardItem =
  | { kind: 'char'; key: KeyName; units: number }
  | { kind: 'fn'; key: KeyName; glyph: string; units: number; repeat?: boolean }
  | { kind: 'caps'; units: number }
  | { kind: 'enter'; units: number }
  | { kind: 'layer'; target: KeyboardLayer; units: number }
  | { kind: 'mod'; mod: Modifier; units: number }
  | { kind: 'space'; units: number };

export const KEYBOARD_UTILITY_ROW: KeyboardItem[] = [
  { kind: 'fn', key: 'esc', glyph: 'Esc', units: 1 },
  { kind: 'fn', key: 'tab', glyph: 'Tab', units: 1 },
  { kind: 'caps', units: 1 },
  { kind: 'fn', key: 'backspace', glyph: '⌫', units: 1, repeat: true },
];

export interface KeyboardRows {
  top: KeyboardItem[];
  home: KeyboardItem[];
  lower: KeyboardItem[];
  bottom: KeyboardItem[];
}

function charRow(keys: string): KeyboardItem[] {
  return keys.split('').map((key): KeyboardItem => ({ kind: 'char', key: key as KeyName, units: 1 }));
}

function punctuationRow(keys: KeyName[]): KeyboardItem[] {
  return keys.map((key): KeyboardItem => ({ kind: 'char', key, units: 1 }));
}

function bottomRow(layer: KeyboardLayer, platform: KeyboardPlatform): KeyboardItem[] {
  const toggle: KeyboardItem = {
    kind: 'layer',
    target: layer === 'letters' ? 'symbols' : 'letters',
    units: 1.3,
  };
  const tail: KeyboardItem[] = [
    { kind: 'space', units: 4.2 },
    { kind: 'enter', units: 1.35 },
  ];
  if (platform === 'windows') {
    return [
      toggle,
      { kind: 'mod', mod: 'primary', units: 1.15 },
      { kind: 'mod', mod: 'win', units: 1.15 },
      { kind: 'mod', mod: 'alt', units: 1.15 },
      ...tail,
    ];
  }
  return [
    toggle,
    { kind: 'mod', mod: 'control', units: 1.15 },
    { kind: 'mod', mod: 'alt', units: 1.15 },
    { kind: 'mod', mod: 'primary', units: 1.25 },
    ...tail,
  ];
}

export function keyboardRows(
  layer: KeyboardLayer,
  platform: KeyboardPlatform,
): KeyboardRows {
  const bottom = bottomRow(layer, platform);
  if (layer === 'symbols') {
    return {
      top: charRow('1234567890'),
      home: punctuationRow([
        'minus',
        'equal',
        'left_bracket',
        'right_bracket',
        'backslash',
        'semicolon',
        'quote',
      ]),
      lower: [
        { kind: 'mod', mod: 'shift', units: 1.25 },
        ...punctuationRow(['comma', 'period', 'slash']),
      ],
      bottom,
    };
  }
  return {
    top: charRow('qwertyuiop'),
    home: charRow('asdfghjkl'),
    lower: [
      { kind: 'mod', mod: 'shift', units: 1.25 },
      ...charRow('zxcvbnm'),
    ],
    bottom,
  };
}

export interface ArrowKeyDef {
  key: 'up' | 'left' | 'down' | 'right';
  glyph: string;
  repeat: true;
}

export const ARROW_KEYS: ArrowKeyDef[] = [
  { key: 'up', glyph: '↑', repeat: true },
  { key: 'left', glyph: '←', repeat: true },
  { key: 'down', glyph: '↓', repeat: true },
  { key: 'right', glyph: '→', repeat: true },
];

export interface KeyboardState {
  mods: Modifier[];
  capsLock: boolean;
  selectedKey: KeyName | null;
  layer: KeyboardLayer;
}

export const INITIAL_KEYBOARD_STATE: KeyboardState = {
  mods: [],
  capsLock: false,
  selectedKey: null,
  layer: 'letters',
};

export interface KeyboardChord {
  key: KeyName;
  modifiers: Modifier[];
  glyph: string;
}

export type KeyboardAction =
  | { type: 'toggleMod'; mod: Modifier }
  | { type: 'toggleCaps' }
  | { type: 'toggleLayer' }
  | { type: 'press'; key: KeyName }
  | { type: 'sendPending' }
  | { type: 'clear' };

export interface KeyboardTransition extends KeyboardState {
  send?: KeyboardChord;
}

export function hasComboModifier(mods: readonly string[]): boolean {
  return mods.some((id) => id !== 'shift');
}

export function isPendingChord(state: KeyboardState): boolean {
  return hasComboModifier(state.mods) || state.selectedKey !== null;
}

export function effectiveModifiers(
  mods: readonly Modifier[],
  capsLock: boolean,
  key: KeyName,
): Modifier[] {
  const set = new Set<Modifier>(mods);
  if (capsLock && isLetterKey(key)) set.add('shift');
  return sortModifiers(Array.from(set));
}

export function outputGlyph(
  key: KeyName,
  mods: readonly Modifier[],
  platform: KeyboardPlatform,
): string {
  if (!hasComboModifier(mods)) {
    if (isLetterKey(key)) return mods.includes('shift') ? key.toUpperCase() : key;
    if (mods.includes('shift')) {
      const shifted = charLegend(key, true);
      if (shifted !== undefined && CHAR_LEGENDS[key]) return shifted;
    }
  }
  return comboGlyph(mods as Modifier[], key, platform);
}

export const BACKSPACE_REPEAT_DELAY_MS = 380;
export const BACKSPACE_SWIPE_CLEAR_PX = 32;

export function repeatDelayMs(key: string, elapsedSinceRepeatStartMs: number): number {
  if (key !== 'backspace') return 85;
  const elapsed = Math.max(0, elapsedSinceRepeatStartMs);
  return Math.max(26, Math.round(26 + 94 * Math.exp(-elapsed / 800)));
}

export function isBackspaceSwipeUp(dx: number, dy: number): boolean {
  const up = -dy;
  return up >= BACKSPACE_SWIPE_CLEAR_PX && up >= Math.abs(dx) * 0.8;
}

export interface ClearBeforeCursorShortcut {
  chords: KeyboardChord[];
  glyph: string;
}

export function clearBeforeCursorShortcut(platform: KeyboardPlatform): ClearBeforeCursorShortcut {
  const selectKey: KeyName = platform === 'windows' ? 'home' : 'up';
  const selectModifiers: Modifier[] = ['primary', 'shift'];
  const select: KeyboardChord = {
    key: selectKey,
    modifiers: selectModifiers,
    glyph: comboGlyph(selectModifiers, selectKey, platform),
  };
  const backspace: KeyboardChord = {
    key: 'backspace',
    modifiers: [],
    glyph: comboGlyph([], 'backspace', platform),
  };
  return {
    chords: [select, backspace],
    glyph: select.glyph + ' ' + backspace.glyph,
  };
}

export function modifierLabel(mods: readonly string[], platform: KeyboardPlatform): string {
  const set = new Set(mods);
  if (platform === 'windows') {
    const parts: string[] = [];
    if (set.has('primary') || set.has('control')) parts.push('Ctrl');
    if (set.has('win')) parts.push('Win');
    if (set.has('alt')) parts.push('Alt');
    if (set.has('shift')) parts.push('Shift');
    return parts.join('+');
  }
  let label = '';
  if (set.has('control')) label += '⌃';
  if (set.has('alt')) label += '⌥';
  if (set.has('shift')) label += '⇧';
  if (set.has('primary') || set.has('win')) label += '⌘';
  return label;
}

export function pendingChordGlyph(state: KeyboardState, platform: KeyboardPlatform): string {
  if (!state.selectedKey) return '';
  const mods = effectiveModifiers(state.mods, state.capsLock, state.selectedKey);
  return outputGlyph(state.selectedKey, mods, platform);
}

export function applyKeyboardAction(
  state: KeyboardState,
  action: KeyboardAction,
  platform: KeyboardPlatform,
): KeyboardTransition {
  switch (action.type) {
    case 'toggleMod': {
      const mods = state.mods.includes(action.mod)
        ? state.mods.filter((id) => id !== action.mod)
        : sortModifiers(state.mods.concat(action.mod));
      return {
        ...state,
        mods,
        selectedKey: hasComboModifier(mods) ? state.selectedKey : null,
      };
    }
    case 'toggleCaps':
      return { ...state, capsLock: !state.capsLock };
    case 'toggleLayer':
      return {
        ...state,
        mods: [],
        selectedKey: null,
        layer: state.layer === 'letters' ? 'symbols' : 'letters',
      };
    case 'press': {
      if (isPendingChord(state)) {
        const selectedKey = state.selectedKey === action.key ? null : action.key;
        return { ...state, selectedKey };
      }
      const modifiers = effectiveModifiers(state.mods, state.capsLock, action.key);
      const glyph = outputGlyph(action.key, modifiers, platform);
      return {
        mods: [],
        capsLock: state.capsLock,
        selectedKey: null,
        layer: state.layer,
        send: { key: action.key, modifiers, glyph },
      };
    }
    case 'sendPending': {
      if (!state.selectedKey) return state;
      const key = state.selectedKey;
      const modifiers = effectiveModifiers(state.mods, state.capsLock, key);
      const glyph = outputGlyph(key, modifiers, platform);
      return {
        mods: [],
        capsLock: state.capsLock,
        selectedKey: null,
        layer: state.layer,
        send: { key, modifiers, glyph },
      };
    }
    case 'clear':
      return { ...state, mods: [], selectedKey: null };
  }
}
