/// <reference types="bun" />
import { describe, expect, it } from 'bun:test';

import {
  QUICK_ACTIONS_MAX,
  QUICK_CONTENT_MAX,
  QUICK_PROFILES_MAX,
  activeQuickProfile,
  addQuickProfile,
  appendTemplateText,
  cloneQuickActions,
  comboGlyph,
  createDefaultQuickProfile,
  defaultQuickActions,
  deleteQuickProfileById,
  insertTemplateText,
  isValidQuickProfileName,
  modifierOptions,
  newQuickProfileId,
  nextQuickProfileName,
  normalizeModifiersForPlatform,
  normalizeQuickActionOrder,
  parseQuickProfiles,
  renameQuickProfileById,
  resolveQuickText,
  selectQuickProfile,
  type QuickAction,
  type QuickActionProfile,
} from './quickActions';

describe('quick action defaults', () => {
  it('starts with five key combos then two bilingual templates', () => {
    const actions = defaultQuickActions();
    expect(actions.filter((a) => a.kind === 'key').map((a) => a.id)).toEqual([
      'default-enter',
      'default-option-enter',
      'default-esc',
      'default-tab',
      'default-new-thread',
    ]);
    const newThread = actions[4];
    expect(newThread.kind).toBe('key');
    if (newThread.kind === 'key') {
      expect(newThread.key).toBe('n');
      expect(newThread.modifiers).toEqual(['primary']);
      expect(newThread.label).toBeUndefined();
    }
    expect(actions.filter((a) => a.kind === 'template').map((a) => a.id)).toEqual([
      'default-continue',
      'default-explain',
    ]);
    const explain = actions[6];
    expect(explain.kind).toBe('template');
    if (explain.kind === 'template') {
      expect(resolveQuickText(explain.label, 'zh')).toBe('解释这段代码');
      expect(resolveQuickText(explain.label, 'en')).toBe('Explain this code');
    }
    expect(defaultQuickActions()).not.toBe(actions);
  });
});

describe('quick action text and glyphs', () => {
  it('appends templates with a single separator only when needed', () => {
    expect(appendTemplateText('', '继续')).toBe('继续');
    expect(appendTemplateText('  继续', '解释')).toBe('  继续 解释');
    expect(appendTemplateText('先写这段', '继续')).toBe('先写这段 继续');
    expect(appendTemplateText('结尾空格 ', '继续')).toBe('结尾空格 继续');
    expect(appendTemplateText('前文', '，然后')).toBe('前文，然后');
    expect(appendTemplateText('前文\n', '/review')).toBe('前文\n/review');
  });

  it('inserts templates at the caret and leaves the caret after the inserted text', () => {
    expect(insertTemplateText('', '继续', 0, 0)).toEqual({ text: '继续', caret: 2 });
    expect(insertTemplateText('abcdef', 'X', 3, 3)).toEqual({ text: 'abc X def', caret: 5 });
    expect(insertTemplateText('你好', '继续', 0, 0)).toEqual({ text: '继续 你好', caret: 2 });
    expect(insertTemplateText('前文', '，然后', 2, 2)).toEqual({ text: '前文，然后', caret: 5 });
    expect(insertTemplateText('先写这段 继续', '解释', 4, 4)).toEqual({
      text: '先写这段 解释 继续',
      caret: 7,
    });
  });

  it('replaces the active selection when inserting', () => {
    expect(insertTemplateText('abcdef', 'X', 2, 4)).toEqual({ text: 'ab X ef', caret: 4 });
    expect(insertTemplateText('abcdef', 'X', 4, 2)).toEqual({ text: 'ab X ef', caret: 4 });
  });

  it('keeps one whitespace boundary on each side of the insertion', () => {
    expect(insertTemplateText('a b', 'X', 1, 1)).toEqual({ text: 'a X b', caret: 3 });
    expect(insertTemplateText('a b', 'X', 2, 2)).toEqual({ text: 'a X b', caret: 3 });
    expect(insertTemplateText('前文\n', '/review', 3, 3)).toEqual({ text: '前文\n/review', caret: 10 });
    expect(insertTemplateText('结尾空格 ', '继续', 5, 5)).toEqual({ text: '结尾空格 继续', caret: 7 });
  });

  it('honors punctuation on both sides of the insertion', () => {
    expect(insertTemplateText('abcdef', 'Hello,', 3, 3)).toEqual({
      text: 'abc Hello, def',
      caret: 10,
    });
    expect(insertTemplateText('你好。', 'X', 3, 3)).toEqual({ text: '你好。X', caret: 4 });
    expect(insertTemplateText('Hello.', 'X', 6, 6)).toEqual({ text: 'Hello. X', caret: 8 });
    expect(insertTemplateText('，你好', 'X', 0, 0)).toEqual({ text: 'X，你好', caret: 1 });
    expect(insertTemplateText('abc, def', 'X', 3, 3)).toEqual({ text: 'abc X, def', caret: 5 });
    expect(insertTemplateText('世界', '你好，', 0, 0)).toEqual({ text: '你好，世界', caret: 3 });
  });

  it('adds no outer space when inserting at the start or end', () => {
    expect(insertTemplateText('abc', 'X', 0, 0)).toEqual({ text: 'X abc', caret: 1 });
    expect(insertTemplateText('abc', 'X', 3, 3)).toEqual({ text: 'abc X', caret: 5 });
  });

  it('matches appendTemplateText when the caret is at the end', () => {
    const cases: Array<[string, string]> = [
      ['', '继续'],
      ['  继续', '解释'],
      ['先写这段', '继续'],
      ['结尾空格 ', '继续'],
      ['前文', '，然后'],
      ['前文\n', '/review'],
    ];
    for (const [current, value] of cases) {
      expect(insertTemplateText(current, value, current.length, current.length).text).toBe(
        appendTemplateText(current, value),
      );
    }
  });

  it('clamps out-of-range carets instead of corrupting the draft', () => {
    expect(insertTemplateText('abc', 'X', 99, 99)).toEqual({ text: 'abc X', caret: 5 });
    expect(insertTemplateText('abc', 'X', -1, -1)).toEqual({ text: 'X abc', caret: 1 });
    expect(insertTemplateText('abc', 'X', Number.NaN, 1)).toEqual({ text: 'X bc', caret: 1 });
  });

  it('renders platform-specific chords with canonical modifier order', () => {
    expect(comboGlyph([], 'enter', 'macos')).toBe('⏎');
    expect(comboGlyph(['alt'], 'enter', 'macos')).toBe('⌥⏎');
    expect(comboGlyph(['primary', 'shift', 'control'], 'p', 'macos')).toBe('⌃⇧⌘P');
    expect(comboGlyph(['primary', 'alt', 'shift'], 'p', 'windows')).toBe('Ctrl+Alt+Shift+P');
    expect(comboGlyph(['win', 'primary', 'alt'], 'r', 'windows')).toBe('Ctrl+Win+Alt+R');
    expect(comboGlyph(['win'], 'p', 'macos')).toBe('⌘P');
    expect(comboGlyph([], 'minus', 'macos')).toBe('-');
    expect(comboGlyph(['shift'], 'slash', 'windows')).toBe('Shift+/');
    expect(comboGlyph(['control'], 'enter', 'windows')).toBe('Ctrl+⏎');
    expect(comboGlyph([], 'f5', 'windows')).toBe('F5');
  });

  it('folds Control into Ctrl on Windows only', () => {
    expect(modifierOptions('windows').map((o) => o.id)).toEqual(['primary', 'win', 'alt', 'shift']);
    expect(modifierOptions('macos').map((o) => o.id)).toEqual([
      'primary',
      'control',
      'alt',
      'shift',
    ]);
    expect(normalizeModifiersForPlatform('windows', ['control', 'alt'])).toEqual([
      'primary',
      'alt',
    ]);
    expect(normalizeModifiersForPlatform('macos', ['control', 'alt'])).toEqual([
      'control',
      'alt',
    ]);
  });
});

describe('quick action profiles', () => {
  function sampleProfile(overrides: Partial<QuickActionProfile> = {}): QuickActionProfile {
    return {
      id: 'p-one',
      name: '默认',
      active: true,
      actions: defaultQuickActions(),
      ...overrides,
    };
  }

  it('seeds a bilingual default profile with a unique id', () => {
    const zh = createDefaultQuickProfile('zh');
    const en = createDefaultQuickProfile('en');
    expect(zh.name).toBe('默认');
    expect(en.name).toBe('Default');
    expect(zh.active).toBe(true);
    expect(zh.actions).toEqual(defaultQuickActions());
    expect(zh.id).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
    expect(newQuickProfileId()).not.toBe(zh.id);
  });

  it('parses server profile payloads and finds the active profile', () => {
    const payload = {
      profiles: [
        sampleProfile({ id: 'p-one', active: false }),
        sampleProfile({ id: 'p-two', active: true, name: 'Coding' }),
      ],
    };
    const profiles = parseQuickProfiles(payload);
    expect(profiles).not.toBeNull();
    expect(activeQuickProfile(profiles || [])?.id).toBe('p-two');
    expect(parseQuickProfiles({ profiles: [] })).toEqual([]);
  });

  it('accepts punctuation keys and the win modifier', () => {
    const profiles = parseQuickProfiles({
      profiles: [
        sampleProfile({
          actions: [
            { id: 'punct', kind: 'key', key: 'left_bracket', modifiers: ['shift'] },
            { id: 'win-key', kind: 'key', key: 'r', modifiers: ['win'] },
          ],
        }),
      ],
    });
    expect(profiles).not.toBeNull();
    const actions = profiles?.[0].actions || [];
    expect(actions[0] && actions[0].kind === 'key' ? actions[0].key : '').toBe('left_bracket');
    expect(actions[0] && actions[0].kind === 'key' ? actions[0].modifiers : []).toEqual(['shift']);
    expect(actions[1] && actions[1].kind === 'key' ? actions[1].modifiers : []).toEqual(['win']);
    const allMods = parseQuickProfiles({
      profiles: [
        sampleProfile({
          actions: [
            {
              id: 'all-mods',
              kind: 'key',
              key: 'p',
              modifiers: ['win', 'shift', 'alt', 'control', 'primary'],
            },
          ],
        }),
      ],
    });
    const allAction = allMods?.[0].actions[0];
    expect(allAction && allAction.kind === 'key' ? allAction.modifiers : []).toEqual([
      'primary',
      'control',
      'alt',
      'shift',
      'win',
    ]);
    for (const bad of ['meta', 'cmd']) {
      expect(
        parseQuickProfiles({
          profiles: [
            sampleProfile({
              actions: [
                { id: 'bad-mod', kind: 'key', key: 'r', modifiers: [bad] } as unknown as QuickAction,
              ],
            }),
          ],
        }),
      ).toBeNull();
    }
  });

  it('rejects more than five modifiers', () => {
    const profiles = parseQuickProfiles({
      profiles: [
        sampleProfile({
          actions: [
            {
              id: 'too-many',
              kind: 'key',
              key: 'p',
              modifiers: ['primary', 'control', 'alt', 'shift', 'win', 'alt'],
            } as unknown as QuickAction,
          ],
        }),
      ],
    });
    expect(profiles).toBeNull();
  });

  it('accepts Home and End keys', () => {
    const profiles = parseQuickProfiles({
      profiles: [
        sampleProfile({
          actions: [
            { id: 'home', kind: 'key', key: 'home', modifiers: ['primary'] },
            { id: 'end', kind: 'key', key: 'end', modifiers: ['shift'] },
          ],
        }),
      ],
    });
    expect(profiles).not.toBeNull();
    const actions = profiles?.[0].actions || [];
    expect(actions.map((action) => (action.kind === 'key' ? action.key : ''))).toEqual([
      'home',
      'end',
    ]);
    expect(comboGlyph(['primary'], 'home', 'windows')).toBe('Ctrl+Home');
  });

  it('accepts digit keys and rejects invalid digit names', () => {
    const profiles = parseQuickProfiles({
      profiles: [
        sampleProfile({
          actions: [{ id: 'digit', kind: 'key', key: '1', modifiers: ['primary'] }],
        }),
      ],
    });
    expect(profiles).not.toBeNull();
    const action = profiles?.[0].actions[0];
    expect(action && action.kind === 'key' ? action.key : '').toBe('1');
    expect(comboGlyph(['primary'], '1', 'macos')).toBe('⌘1');
    expect(comboGlyph(['primary'], '0', 'windows')).toBe('Ctrl+0');
    for (const bad of ['00', '10', '１', '-']) {
      expect(
        parseQuickProfiles({
          profiles: [
            sampleProfile({
              actions: [
                { id: 'bad-digit', kind: 'key', key: bad, modifiers: [] } as unknown as QuickAction,
              ],
            }),
          ],
        }),
      ).toBeNull();
    }
  });

  it('rejects malformed profile payloads instead of guessing', () => {
    expect(parseQuickProfiles(null)).toBeNull();
    expect(parseQuickProfiles({})).toBeNull();
    expect(parseQuickProfiles({ profiles: [], extra: true })).toBeNull();
    expect(parseQuickProfiles({ profiles: [sampleProfile({ id: 'bad id' })] })).toBeNull();
    expect(parseQuickProfiles({ profiles: [sampleProfile({ name: '   ' })] })).toBeNull();
    expect(parseQuickProfiles({ profiles: [sampleProfile({ active: false })] })).toBeNull();
    expect(
      parseQuickProfiles({
        profiles: [sampleProfile({ id: 'p-one' }), sampleProfile({ id: 'p-one' })],
      }),
    ).toBeNull();
    expect(
      parseQuickProfiles({
        profiles: [sampleProfile({ actions: [{ id: 'bad', kind: 'key', key: 'nope', modifiers: [] } as unknown as QuickAction] })],
      }),
    ).toBeNull();
    expect(
      parseQuickProfiles({
        profiles: [
          sampleProfile({
            actions: [
              { id: 'dup', kind: 'key', key: 'enter', modifiers: [] },
              { id: 'dup', kind: 'key', key: 'tab', modifiers: [] },
            ],
          }),
        ],
      }),
    ).toBeNull();
    expect(
      parseQuickProfiles({
        profiles: [
          sampleProfile({
            actions: [
              {
                id: 'extra',
                kind: 'key',
                key: 'enter',
                modifiers: [],
                extra: true,
              } as unknown as QuickAction,
            ],
          }),
        ],
      }),
    ).toBeNull();
    expect(parseQuickProfiles({ profiles: [sampleProfile({ name: 'bad\u0007' })] })).toBeNull();
    expect(parseQuickProfiles({ profiles: [sampleProfile({ name: '\ufeff' })] })).toBeNull();
    expect(isValidQuickProfileName('Coding')).toBe(true);
    expect(isValidQuickProfileName('Coding\u0007')).toBe(false);
    expect(isValidQuickProfileName('   ')).toBe(false);
    expect(isValidQuickProfileName('字'.repeat(41))).toBe(false);
    const tooMany = Array.from({ length: QUICK_PROFILES_MAX + 1 }, (_, index) =>
      sampleProfile({ id: 'p-' + index, active: index === 0 }),
    );
    expect(parseQuickProfiles({ profiles: tooMany })).toBeNull();
  });

  it('accepts template content up to the documented limit', () => {
    const content = 'a'.repeat(QUICK_CONTENT_MAX);
    const profiles = parseQuickProfiles({
      profiles: [
        sampleProfile({
          actions: [{ id: 'max', kind: 'template', label: '最大', content }],
        }),
      ],
    });
    expect(profiles).not.toBeNull();
    const action = profiles?.[0].actions[0];
    expect(action && action.kind === 'template' ? resolveQuickText(action.content, 'zh') : '').toBe(
      content,
    );
  });

  it('clones actions deeply and generates unique group names', () => {
    const actions: QuickAction[] = [
      { id: 't-1', kind: 'template', label: { zh: '继续', en: 'Continue' }, content: '继续' },
      { id: 'k-1', kind: 'key', key: 'p', modifiers: ['primary', 'shift'], label: '命令面板' },
    ];
    const cloned = cloneQuickActions(actions);
    expect(cloned).toEqual(actions);
    expect(cloned).not.toBe(actions);
    expect(cloned[0]).not.toBe(actions[0]);
    expect(cloned[1]).not.toBe(actions[1]);
    if (cloned[1].kind === 'key') cloned[1].modifiers.push('alt');
    if (actions[1].kind === 'key') expect(actions[1].modifiers).toEqual(['primary', 'shift']);

    expect(nextQuickProfileName([], 'zh')).toBe('新分组');
    expect(nextQuickProfileName([], 'en')).toBe('New group');
    expect(nextQuickProfileName([sampleProfile({ name: '新分组' })], 'zh')).toBe('新分组 2');
    expect(nextQuickProfileName([sampleProfile({ name: '新分组' })], 'en')).toBe('New group');
  });

  it('maintains profile invariants through add, select, rename and delete helpers', () => {
    const first = sampleProfile({ id: 'p-one', name: 'One' });
    const second = sampleProfile({ id: 'p-two', name: 'Two', active: false });
    const profiles = [first, second];

    const selected = selectQuickProfile(profiles, 'p-two');
    expect(selected?.map((p) => [p.id, p.active])).toEqual([
      ['p-one', false],
      ['p-two', true],
    ]);
    expect(selectQuickProfile(profiles, 'missing')).toBeNull();

    const added = addQuickProfile(profiles, 'p-three', 'en');
    expect(added?.map((p) => [p.id, p.name, p.active])).toEqual([
      ['p-one', 'One', false],
      ['p-two', 'Two', false],
      ['p-three', 'New group', true],
    ]);
    expect(added?.[2].actions).toEqual(first.actions);
    expect(added?.[2].actions).not.toBe(first.actions);
    expect(addQuickProfile(profiles, 'p-one', 'en')).toBeNull();

    const renamed = renameQuickProfileById(profiles, 'p-two', '  Coding  ');
    expect(renamed?.find((p) => p.id === 'p-two')?.name).toBe('Coding');
    expect(renameQuickProfileById(profiles, 'p-two', 'Bad\u0007')).toBeNull();
    expect(renameQuickProfileById(profiles, 'missing', 'Name')).toBeNull();

    const deletedInactive = deleteQuickProfileById(profiles, 'p-two');
    expect(deletedInactive?.map((p) => [p.id, p.active])).toEqual([['p-one', true]]);
    const deletedActive = deleteQuickProfileById(profiles, 'p-one');
    expect(deletedActive?.map((p) => [p.id, p.active])).toEqual([['p-two', true]]);
    expect(deleteQuickProfileById([first], 'p-one')).toBeNull();

    const full = Array.from({ length: QUICK_PROFILES_MAX }, (_, index) =>
      sampleProfile({ id: 'p-' + index, active: index === 0 }),
    );
    expect(addQuickProfile(full, 'p-extra', 'en')).toBeNull();
  });

  it('caps actions per profile and accepts an empty profile list', () => {
    const actions: QuickAction[] = [];
    for (let i = 0; i <= QUICK_ACTIONS_MAX; i++) {
      actions.push({ id: 'k-' + i, kind: 'key', key: 'enter', modifiers: [] });
    }
    expect(parseQuickProfiles({ profiles: [sampleProfile({ actions })] })).toBeNull();
    expect(parseQuickProfiles({ profiles: [sampleProfile({ actions: actions.slice(0, QUICK_ACTIONS_MAX) })] })).not.toBeNull();
    expect(normalizeQuickActionOrder(actions.slice(0, 2)).length).toBe(2);
  });
});
