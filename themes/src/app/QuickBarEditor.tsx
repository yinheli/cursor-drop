import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

import {
  DIGIT_KEYS,
  FUNCTION_KEYS,
  LETTER_KEYS,
  NAMED_KEYS,
  PUNCTUATION_KEYS,
  QUICK_ACTIONS_MAX,
  QUICK_CONTENT_MAX,
  QUICK_LABEL_MAX,
  QUICK_PROFILES_MAX,
  QUICK_PROFILE_NAME_MAX,
  actionComboGlyph,
  comboGlyph,
  isValidQuickProfileName,
  keyGlyph,
  modifierOptions,
  newQuickActionId,
  normalizeModifiersForPlatform,
  resolveQuickText,
  sortModifiers,
  type KeyName,
  type KeyQuickAction,
  type Modifier,
  type QuickAction,
  type TemplateQuickAction,
} from '../core/quickActions';

import { Modal } from './Modal';
import { useApp } from './context';

const SVG_CLOSE = (
  <svg
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
const SVG_BACK = (
  <svg
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M14.5 6.5L9 12l5.5 5.5" />
  </svg>
);
const SVG_GRIP = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
    <circle cx="9" cy="6" r="1.5" />
    <circle cx="15" cy="6" r="1.5" />
    <circle cx="9" cy="12" r="1.5" />
    <circle cx="15" cy="12" r="1.5" />
    <circle cx="9" cy="18" r="1.5" />
    <circle cx="15" cy="18" r="1.5" />
  </svg>
);
const SVG_TRASH = (
  <svg
    viewBox="0 0 24 24"
    width="15"
    height="15"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 7h14" />
    <path d="M10 7V5.2h4V7" />
    <path d="M7.2 7l.8 11.6h8L16.8 7" />
    <path d="M10.2 10.6v4.8M13.8 10.6v4.8" />
  </svg>
);

type Screen = 'list' | 'template' | 'key' | 'profile';

interface TemplateDraft {
  id: string | null;
  label: string;
  content: string;
}

interface KeyDraft {
  id: string | null;
  label: string;
  key: KeyName | null;
  modifiers: Modifier[];
}

interface DragState {
  row: HTMLElement;
  container: HTMLElement;
  handle: HTMLElement;
  pointerId: number;
  kind: 'key' | 'template';
  y: number;
  groupLength: number;
}

type ConfirmRequest =
  | { kind: 'delete'; action: QuickAction }
  | { kind: 'reset' }
  | { kind: 'delete-profile'; id: string; name: string }
  | null;

export function QuickBarEditor() {
  const {
    quickEditorOpen,
    closeQuickEditor,
    quickProfiles,
    activeQuickProfileId,
    quickActions,
    quickLoading,
    quickActionsError,
    saveQuickActions,
    resetQuickActions,
    switchQuickProfile,
    createQuickProfile,
    renameQuickProfile,
    deleteQuickProfile,
    platform,
    lang,
    t,
    client,
  } = useApp();
  const qe = t.quickEditor;
  const activeProfile =
    quickProfiles.find((profile) => profile.id === activeQuickProfileId) || null;
  const editingDisabled =
    quickLoading || quickActionsError === 'load' || !activeProfile;
  const [screen, setScreen] = useState<Screen>('list');
  const [profileDraft, setProfileDraft] = useState('');
  const [renameProfileId, setRenameProfileId] = useState<string | null>(null);
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft>({
    id: null,
    label: '',
    content: '',
  });
  const [keyDraft, setKeyDraft] = useState<KeyDraft>({
    id: null,
    label: '',
    key: null,
    modifiers: [],
  });
  const [confirm, setConfirm] = useState<ConfirmRequest>(null);
  const [listEpoch, setListEpoch] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<{
    id?: string;
    handle?: boolean;
    profile?: boolean;
    profileId?: string;
  } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragRafRef = useRef(0);

  function removeDragListeners(): void {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  function cleanupDrag(): boolean {
    const drag = dragRef.current;
    if (!drag) return false;
    dragRef.current = null;
    window.cancelAnimationFrame(dragRafRef.current);
    removeDragListeners();
    try {
      if (drag.handle.hasPointerCapture(drag.pointerId)) {
        drag.handle.releasePointerCapture(drag.pointerId);
      }
    } catch {
    }
    drag.row.classList.remove('is-dragging');
    return true;
  }

  function cancelDrag(): void {
    if (cleanupDrag()) setListEpoch((value) => value + 1);
  }

  useEffect(() => {
    if (quickEditorOpen) {
      setScreen('list');
      setProfileDraft('');
      setRenameProfileId(null);
      setTemplateDraft({ id: null, label: '', content: '' });
      setKeyDraft({ id: null, label: '', key: null, modifiers: [] });
      setConfirm(null);
      pendingFocusRef.current = null;
    } else {
      setConfirm(null);
      cleanupDrag();
      // Reopen on the lightweight list screen instead of briefly remounting a stale
      // edit form (and its key grid) before the next reset runs.
      setScreen('list');
    }
  }, [quickEditorOpen]);

  useEffect(
    () => () => {
      cleanupDrag();
    },
    [],
  );

  useEffect(() => {
    if (!quickEditorOpen) return;
    const panel = panelRef.current;
    if (!panel) return;
    if (screen === 'profile') {
      const input = panel.querySelector<HTMLElement>('#quick-profile-name');
      if (input) {
        try {
          input.focus({ preventScroll: true });
        } catch {
          input.focus();
        }
      }
      return;
    }
    if (screen === 'template') {
      const input = panel.querySelector<HTMLElement>('#quick-template-label');
      if (input) {
        try {
          input.focus({ preventScroll: true });
        } catch {
          input.focus();
        }
      }
      return;
    }
    if (screen === 'key') {
      const target =
        panel.querySelector<HTMLElement>('.quick-key[aria-pressed="true"]') ||
        panel.querySelector<HTMLElement>('.quick-key');
      if (target) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
      }
      return;
    }
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    let target: HTMLElement | null = null;
    if (pending.profileId) {
      for (const tab of Array.from(
        panel.querySelectorAll<HTMLElement>('.quick-profile-tab'),
      )) {
        if (tab.dataset.profileId === pending.profileId) {
          target = tab;
          break;
        }
      }
    }
    if (!target && pending.profile) {
      target =
        panel.querySelector<HTMLElement>('.quick-profile-tab[aria-pressed="true"]') ||
        panel.querySelector<HTMLElement>('.quick-profile-add');
    }
    if (!target && pending.id) {
      for (const row of Array.from(panel.querySelectorAll<HTMLElement>('.quick-row'))) {
        if (row.dataset.id === pending.id) {
          target = row.querySelector<HTMLElement>(
            pending.handle ? '.quick-handle' : '.quick-main',
          );
          break;
        }
      }
    }
    if (!target && !pending.profile && !pending.profileId) {
      target =
        panel.querySelector<HTMLElement>('.quick-row .quick-main') ||
        panel.querySelector<HTMLElement>('.quick-add');
    }
    if (target) {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }
  }, [screen, quickEditorOpen, listEpoch]);

  function close(): void {
    cancelDrag();
    setConfirm(null);
    closeQuickEditor();
  }

  function closeConfirm(): void {
    setConfirm(null);
  }

  function confirmPending(): void {
    const pending = confirm;
    setConfirm(null);
    if (!pending) return;
    client.play('tap');
    pendingFocusRef.current = pending.kind === 'delete-profile' ? { profile: true } : {};
    if (pending.kind === 'reset') {
      resetQuickActions();
    } else if (pending.kind === 'delete-profile') {
      deleteQuickProfile(pending.id);
    } else {
      saveQuickActions(quickActions.filter((item) => item.id !== pending.action.id));
    }
    setListEpoch((value) => value + 1);
  }

  function reorderAtPointer(): void {
    const drag = dragRef.current;
    if (!drag) return;
    const rows = Array.from(drag.container.querySelectorAll<HTMLElement>('.quick-row'));
    const others = rows.filter((row) => row !== drag.row);
    let next: HTMLElement | null = null;
    for (const row of others) {
      const rect = row.getBoundingClientRect();
      if (drag.y < rect.top + rect.height / 2) {
        next = row;
        break;
      }
    }
    if (next) {
      if (drag.row.nextElementSibling !== next) {
        drag.container.insertBefore(drag.row, next);
      }
    } else {
      const last = others[others.length - 1];
      if (last && drag.row.previousElementSibling !== last) {
        drag.container.appendChild(drag.row);
      }
    }
  }

  function dragTick(): void {
    const drag = dragRef.current;
    if (!drag) return;
    const panel = panelRef.current;
    if (panel) {
      const rect = panel.getBoundingClientRect();
      const edge = 54;
      let dy = 0;
      if (drag.y < rect.top + edge) {
        dy = -Math.min(9, (rect.top + edge - drag.y) / 5 + 1.5);
      } else if (drag.y > rect.bottom - edge) {
        dy = Math.min(9, (drag.y - (rect.bottom - edge)) / 5 + 1.5);
      }
      if (dy) {
        const before = panel.scrollTop;
        panel.scrollTop += dy;
        if (panel.scrollTop !== before) reorderAtPointer();
      }
    }
    dragRafRef.current = window.requestAnimationFrame(dragTick);
  }

  function onPointerMove(event: PointerEvent): void {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.y = event.clientY;
    reorderAtPointer();
  }

  function finishDrag(): void {
    const drag = dragRef.current;
    if (!drag) return;
    const ids = Array.from(drag.container.querySelectorAll<HTMLElement>('.quick-row')).map(
      (row) => row.dataset.id || '',
    );
    const kind = drag.kind;
    const groupLength = drag.groupLength;
    cleanupDrag();
    const byId = new Map<string, QuickAction>(
      quickActions.map((action) => [action.id, action] as const),
    );
    const ordered = ids
      .map((id) => byId.get(id))
      .filter((action): action is QuickAction => Boolean(action));
    if (ordered.length !== groupLength) return;
    const tpls: QuickAction[] = quickActions.filter((action) => action.kind === 'template');
    const keysOnly: QuickAction[] = quickActions.filter((action) => action.kind === 'key');
    const next: QuickAction[] = kind === 'key' ? ordered.concat(tpls) : keysOnly.concat(ordered);
    saveQuickActions(next);
    client.play('tap');
  }

  function onPointerUp(event: PointerEvent): void {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    finishDrag();
  }

  function onPointerCancel(event: PointerEvent): void {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    cancelDrag();
  }

  function onListPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (editingDisabled) return;
    if (event.button !== undefined && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    const handle = target ? target.closest<HTMLElement>('.quick-handle') : null;
    if (!handle) return;
    const row = handle.closest<HTMLElement>('.quick-row');
    const container = row ? row.parentElement : null;
    const kind = row ? row.dataset.kind : undefined;
    if (!row || !container || (kind !== 'key' && kind !== 'template')) return;
    event.preventDefault();
    dragRef.current = {
      row,
      container,
      handle,
      pointerId: event.pointerId,
      kind,
      y: event.clientY,
      groupLength: container.querySelectorAll('.quick-row').length,
    };
    row.classList.add('is-dragging');
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    dragRafRef.current = window.requestAnimationFrame(dragTick);
  }

  function moveBy(action: QuickAction, dir: -1 | 1): void {
    if (editingDisabled) return;
    const group = quickActions.filter((item) => item.kind === action.kind);
    const index = group.findIndex((item) => item.id === action.id);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= group.length) return;
    const reordered = group.slice();
    const moved = reordered[index];
    reordered[index] = reordered[target];
    reordered[target] = moved;
    const tpls: QuickAction[] = quickActions.filter((item) => item.kind === 'template');
    const keysOnly: QuickAction[] = quickActions.filter((item) => item.kind === 'key');
    const next: QuickAction[] = action.kind === 'key' ? reordered.concat(tpls) : keysOnly.concat(reordered);
    pendingFocusRef.current = { id: action.id, handle: true };
    saveQuickActions(next);
    client.play('tap');
    setListEpoch((value) => value + 1);
  }

  function onHandleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, action: QuickAction): void {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    moveBy(action, event.key === 'ArrowUp' ? -1 : 1);
  }

  function requestDelete(action: QuickAction): void {
    if (editingDisabled) return;
    client.play('tap');
    setConfirm({ kind: 'delete', action });
  }

  function requestReset(): void {
    if (editingDisabled) return;
    client.play('tap');
    setConfirm({ kind: 'reset' });
  }

  function requestDeleteProfile(): void {
    if (editingDisabled || !activeProfile || quickProfiles.length <= 1) return;
    client.play('tap');
    setConfirm({ kind: 'delete-profile', id: activeProfile.id, name: activeProfile.name });
  }

  function openRenameProfile(): void {
    if (editingDisabled || !activeProfile) return;
    client.play('tap');
    setRenameProfileId(activeProfile.id);
    setProfileDraft(activeProfile.name);
    setScreen('profile');
  }

  const profileNameValid = isValidQuickProfileName(profileDraft);

  function saveProfileName(): void {
    if (!profileNameValid || editingDisabled || !renameProfileId) return;
    const targetId = renameProfileId;
    renameQuickProfile(targetId, profileDraft);
    client.play('tap');
    pendingFocusRef.current = { profileId: targetId };
    setScreen('list');
  }

  function openNewTemplate(): void {
    setTemplateDraft({ id: null, label: '', content: '' });
    setScreen('template');
  }

  function openEditTemplate(action: TemplateQuickAction): void {
    setTemplateDraft({
      id: action.id,
      label: resolveQuickText(action.label, lang),
      content: resolveQuickText(action.content, lang),
    });
    setScreen('template');
  }

  function openNewKey(): void {
    setKeyDraft({ id: null, label: '', key: null, modifiers: [] });
    setScreen('key');
  }

  function openEditKey(action: KeyQuickAction): void {
    setKeyDraft({
      id: action.id,
      label: resolveQuickText(action.label, lang),
      key: action.key,
      modifiers: normalizeModifiersForPlatform(platform, action.modifiers),
    });
    setScreen('key');
  }

  function editAction(action: QuickAction): void {
    if (editingDisabled) return;
    client.play('tap');
    if (action.kind === 'key') openEditKey(action);
    else openEditTemplate(action);
  }

  function backToList(): void {
    if (screen === 'profile') {
      pendingFocusRef.current = { profile: true };
      setScreen('list');
      return;
    }
    const id =
      screen === 'template'
        ? templateDraft.id
        : screen === 'key'
          ? keyDraft.id
          : null;
    pendingFocusRef.current = { id: id || undefined };
    setScreen('list');
  }

  const templateValid =
    !editingDisabled &&
    templateDraft.label.trim().length > 0 &&
    templateDraft.content.trim().length > 0 &&
    Array.from(templateDraft.label.trim()).length <= QUICK_LABEL_MAX &&
    Array.from(templateDraft.content).length <= QUICK_CONTENT_MAX;

  function saveTemplate(): void {
    if (!templateValid || editingDisabled) return;
    const label = templateDraft.label.trim();
    const content = templateDraft.content;
    if (templateDraft.id) {
      const id = templateDraft.id;
      pendingFocusRef.current = { id };
      saveQuickActions(
        quickActions.map((action) =>
          action.id === templateDraft.id && action.kind === 'template'
            ? { ...action, label, content }
            : action,
        ),
      );
    } else {
      if (quickActions.length >= QUICK_ACTIONS_MAX) return;
      const created: TemplateQuickAction = {
        id: newQuickActionId(),
        kind: 'template',
        label,
        content,
      };
      pendingFocusRef.current = { id: created.id };
      saveQuickActions(quickActions.concat([created]));
    }
    client.play('tap');
    setScreen('list');
  }

  const keyValid =
    !editingDisabled &&
    keyDraft.key !== null &&
    Array.from(keyDraft.label.trim()).length <= QUICK_LABEL_MAX;

  function saveKey(): void {
    if (editingDisabled) return;
    const key = keyDraft.key;
    if (!key) return;
    const label = keyDraft.label.trim();
    const modifiers = normalizeModifiersForPlatform(platform, keyDraft.modifiers);
    if (keyDraft.id) {
      const id = keyDraft.id;
      pendingFocusRef.current = { id };
      saveQuickActions(
        quickActions.map((action) => {
          if (action.id !== keyDraft.id || action.kind !== 'key') return action;
          const next: KeyQuickAction = { id: action.id, kind: 'key', key, modifiers };
          if (label) next.label = label;
          return next;
        }),
      );
    } else {
      if (quickActions.length >= QUICK_ACTIONS_MAX) return;
      const created: KeyQuickAction = { id: newQuickActionId(), kind: 'key', key, modifiers };
      if (label) created.label = label;
      pendingFocusRef.current = { id: created.id };
      saveQuickActions(quickActions.concat([created]));
    }
    client.play('tap');
    setScreen('list');
  }

  function toggleModifier(id: Modifier): void {
    setKeyDraft((draft) => {
      const exists = draft.modifiers.includes(id);
      const next = exists
        ? draft.modifiers.filter((modifier) => modifier !== id)
        : draft.modifiers.concat(id);
      return { ...draft, modifiers: sortModifiers(next) };
    });
  }

  function pickKey(key: KeyName): void {
    client.play('tap');
    setKeyDraft((draft) => ({ ...draft, key }));
  }

  function updateTemplateLabel(label: string): void {
    setTemplateDraft((draft) => ({ ...draft, label }));
  }

  function updateTemplateContent(content: string): void {
    setTemplateDraft((draft) => ({ ...draft, content }));
  }

  function updateKeyLabel(label: string): void {
    setKeyDraft((draft) => ({ ...draft, label }));
  }

  function rowParts(action: QuickAction): {
    preview: string;
    sub: string;
    plain: string;
    isKey: boolean;
  } {
    if (action.kind === 'key') {
      const glyph = actionComboGlyph(action, platform);
      const label = resolveQuickText(action.label, lang);
      return {
        preview: glyph,
        sub: label,
        plain: label ? glyph + ' ' + label : glyph,
        isKey: true,
      };
    }
    const label = resolveQuickText(action.label, lang);
    const content = resolveQuickText(action.content, lang);
    return {
      preview: label,
      sub: content.trim() !== label.trim() ? content.replace(/\s+/g, ' ') : '',
      plain: label,
      isKey: false,
    };
  }

  function renderSection(kind: 'key' | 'template', group: QuickAction[]) {
    const isKeys = kind === 'key';
    const atCap = quickActions.length >= QUICK_ACTIONS_MAX;
    const addDisabled = atCap || editingDisabled;
    return (
      <section className="quick-section" key={kind}>
        <header className="quick-sec">
          <h3>{isKeys ? qe.secKeys : qe.secTemplates}</h3>
          <span>{isKeys ? qe.secKeysHint : qe.secTemplatesHint}</span>
        </header>
        <div className="quick-rows" data-quick-kind={kind} key={kind + '-' + listEpoch}>
          {group.length === 0 ? (
            <p className="quick-empty">{isKeys ? qe.emptyKeys : qe.emptyTemplates}</p>
          ) : null}
          {group.map((action) => {
            const parts = rowParts(action);
            const handleLabel = qe.dragHandleAria(parts.plain);
            return (
              <div
                key={action.id}
                className="quick-row"
                data-id={action.id}
                data-kind={action.kind}
              >
                <button
                  className="quick-handle"
                  type="button"
                  data-action-id={action.id}
                  aria-label={handleLabel}
                  title={handleLabel}
                  disabled={editingDisabled}
                  onKeyDown={(event) => onHandleKeyDown(event, action)}
                >
                  {SVG_GRIP}
                </button>
                <button
                  className="quick-main"
                  type="button"
                  aria-label={qe.editRowAria(parts.plain)}
                  disabled={editingDisabled}
                  onClick={() => editAction(action)}
                >
                  <span
                    className={'quick-preview' + (parts.isKey ? ' is-key' : '')}
                    lang={parts.isKey ? 'en' : undefined}
                  >
                    {parts.preview}
                  </span>
                  {parts.sub ? <span className="quick-sub">{parts.sub}</span> : null}
                </button>
                <button
                  className="quick-tool danger"
                  type="button"
                  aria-label={qe.deleteRowAria(parts.plain)}
                  disabled={editingDisabled}
                  onClick={() => requestDelete(action)}
                >
                  {SVG_TRASH}
                </button>
              </div>
            );
          })}
        </div>
        <button
          className="quick-add"
          type="button"
          disabled={addDisabled}
          title={atCap ? qe.limitReached : undefined}
          aria-label={atCap ? (isKeys ? qe.addKey : qe.addTemplate) + ' — ' + qe.limitReached : undefined}
          onClick={() => {
            if (addDisabled) return;
            client.play('tap');
            if (isKeys) openNewKey();
            else openNewTemplate();
          }}
        >
          {isKeys ? qe.addKey : qe.addTemplate}
        </button>
      </section>
    );
  }

  function renderList() {
    const keys = quickActions.filter((action): action is KeyQuickAction => action.kind === 'key');
    const templates = quickActions.filter(
      (action): action is TemplateQuickAction => action.kind === 'template',
    );
    const atProfileCap = quickProfiles.length >= QUICK_PROFILES_MAX;
    const lastProfile = quickProfiles.length <= 1;
    return (
      <>
        <div className="modal-head">
          <div>
            <p className="modal-kicker">{qe.kicker}</p>
            <h2 id="quickEditorTitle">{qe.title}</h2>
          </div>
          <button
            className="close-btn"
            type="button"
            aria-label={qe.closeAria}
            onClick={close}
          >
            {SVG_CLOSE}
          </button>
        </div>
        <p className="modal-desc">{qe.desc}</p>
        <section className="quick-profiles" aria-label={qe.secProfiles}>
          <header className="quick-sec">
            <h3>{qe.secProfiles}</h3>
          </header>
          <div className="quick-profile-tabs" role="group" aria-label={qe.secProfiles}>
            {quickProfiles.map((profile) => (
              <button
                key={profile.id}
                className="quick-profile-tab"
                type="button"
                data-profile-id={profile.id}
                aria-pressed={profile.active}
                aria-label={profile.active ? profile.name : qe.switchProfileAria(profile.name)}
                disabled={quickLoading || quickActionsError === 'load'}
                onClick={() => {
                  if (!profile.active) switchQuickProfile(profile.id);
                }}
              >
                {profile.name}
              </button>
            ))}
          </div>
          <div className="quick-profile-tools">
            <button
              className="quick-profile-add"
              type="button"
              disabled={atProfileCap || editingDisabled}
              title={atProfileCap ? qe.profileLimitReached : undefined}
              aria-label={atProfileCap ? qe.newProfile + ' — ' + qe.profileLimitReached : undefined}
              onClick={() => {
                if (atProfileCap || editingDisabled) return;
                client.play('tap');
                createQuickProfile();
              }}
            >
              {qe.newProfile}
            </button>
            <button
              className="quick-profile-tool"
              type="button"
              disabled={editingDisabled}
              onClick={openRenameProfile}
            >
              {qe.renameProfile}
            </button>
            <button
              className="quick-profile-tool danger"
              type="button"
              disabled={editingDisabled || lastProfile}
              title={lastProfile ? qe.lastProfileHint : undefined}
              onClick={requestDeleteProfile}
            >
              {qe.deleteProfile}
            </button>
          </div>
        </section>
        {renderSection('key', keys)}
        {renderSection('template', templates)}
        <div className="quick-foot">
          <button
            className="quick-reset"
            type="button"
            disabled={editingDisabled}
            onClick={requestReset}
          >
            {qe.reset}
          </button>
        </div>
      </>
    );
  }

  function renderProfileForm() {
    return (
      <>
        <div className="quick-form-head">
          <button
            className="quick-back"
            type="button"
            aria-label={qe.backAria}
            onClick={backToList}
          >
            {SVG_BACK}
          </button>
          <h2 id="quickEditorTitle">{qe.renameProfileTitle}</h2>
          <button
            className="quick-save"
            type="button"
            disabled={!profileNameValid || editingDisabled}
            onClick={saveProfileName}
          >
            {qe.save}
          </button>
        </div>
        <label className="quick-field">
          <span>{qe.profileNameField}</span>
          <input
            id="quick-profile-name"
            type="text"
            maxLength={QUICK_PROFILE_NAME_MAX}
            autoComplete="off"
            spellCheck={false}
            value={profileDraft}
            placeholder={qe.profileNamePh}
            onChange={(event) => setProfileDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              saveProfileName();
            }}
          />
        </label>
      </>
    );
  }

  function renderTemplateForm() {
    return (
      <>
        <div className="quick-form-head">
          <button
            className="quick-back"
            type="button"
            aria-label={qe.backAria}
            onClick={backToList}
          >
            {SVG_BACK}
          </button>
          <h2 id="quickEditorTitle">
            {templateDraft.id ? qe.editTemplateTitle : qe.newTemplateTitle}
          </h2>
          <button
            className="quick-save"
            type="button"
            disabled={!templateValid}
            onClick={saveTemplate}
          >
            {qe.save}
          </button>
        </div>
        <label className="quick-field">
          <span>{qe.templateLabelField}</span>
          <input
            id="quick-template-label"
            type="text"
            maxLength={QUICK_LABEL_MAX}
            autoComplete="off"
            spellCheck={false}
            value={templateDraft.label}
            placeholder={qe.templateLabelPh}
            onChange={(event) => updateTemplateLabel(event.target.value)}
          />
        </label>
        <label className="quick-field">
          <span>{qe.contentField}</span>
          <textarea
            id="quick-template-content"
            rows={3}
            maxLength={QUICK_CONTENT_MAX}
            spellCheck={false}
            value={templateDraft.content}
            placeholder={qe.contentPh}
            onChange={(event) => updateTemplateContent(event.target.value)}
          />
        </label>
        <p className="quick-hint">{qe.templateHint}</p>
      </>
    );
  }

  function renderKeyForm() {
    const mods = modifierOptions(platform);
    const selectedKey = keyDraft.key;
    const preview = selectedKey
      ? comboGlyph(keyDraft.modifiers, selectedKey, platform)
      : '';
    return (
      <>
        <div className="quick-form-head">
          <button
            className="quick-back"
            type="button"
            aria-label={qe.backAria}
            onClick={backToList}
          >
            {SVG_BACK}
          </button>
          <h2 id="quickEditorTitle">{keyDraft.id ? qe.editKeyTitle : qe.newKeyTitle}</h2>
          <button className="quick-save" type="button" disabled={!keyValid} onClick={saveKey}>
            {qe.save}
          </button>
        </div>
        <label className="quick-field">
          <span>{qe.keyLabelField}</span>
          <input
            id="quick-key-label"
            type="text"
            maxLength={QUICK_LABEL_MAX}
            autoComplete="off"
            spellCheck={false}
            value={keyDraft.label}
            placeholder={qe.keyLabelPh}
            onChange={(event) => updateKeyLabel(event.target.value)}
          />
        </label>
        <div className="quick-field">
          <span>{qe.modifierCap}</span>
          <div className="quick-mod-row">
            {mods.map((mod) => (
              <button
                key={mod.id}
                className="quick-mod"
                type="button"
                data-mod={mod.id}
                lang="en"
                aria-pressed={keyDraft.modifiers.includes(mod.id)}
                onClick={() => {
                  client.play('tap');
                  toggleModifier(mod.id);
                }}
              >
                {mod.glyph}
                {mod.label ? ' ' + mod.label : ''}
              </button>
            ))}
          </div>
        </div>
        <div className="quick-field">
          <span>{qe.keyCap}</span>
          <div className="quick-key-grid">
            {NAMED_KEYS.map((key) => (
              <button
                key={key}
                className="quick-key"
                type="button"
                data-key={key}
                aria-pressed={selectedKey === key}
                lang={key === 'space' ? undefined : 'en'}
                onClick={() => pickKey(key)}
              >
                {key === 'space' ? qe.spaceName : keyGlyph(key, platform)}
              </button>
            ))}
            {PUNCTUATION_KEYS.map((key) => (
              <button
                key={key}
                className="quick-key"
                type="button"
                data-key={key}
                aria-pressed={selectedKey === key}
                lang="en"
                onClick={() => pickKey(key)}
              >
                {keyGlyph(key, platform)}
              </button>
            ))}
            {FUNCTION_KEYS.map((key) => (
              <button
                key={key}
                className="quick-key"
                type="button"
                data-key={key}
                aria-pressed={selectedKey === key}
                lang="en"
                onClick={() => pickKey(key)}
              >
                {keyGlyph(key, platform)}
              </button>
            ))}
            {LETTER_KEYS.map((key) => (
              <button
                key={key}
                className="quick-key"
                type="button"
                data-key={key}
                aria-pressed={selectedKey === key}
                lang="en"
                onClick={() => pickKey(key)}
              >
                {key.toUpperCase()}
              </button>
            ))}
            {DIGIT_KEYS.map((key) => (
              <button
                key={key}
                className="quick-key"
                type="button"
                data-key={key}
                aria-pressed={selectedKey === key}
                onClick={() => pickKey(key)}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
        <div
          className="quick-preview-box"
          data-empty={selectedKey ? undefined : 'true'}
        >
          <span>{qe.previewCap}</span>
          <strong lang={selectedKey ? 'en' : undefined}>
            {selectedKey ? preview : qe.previewEmpty}
          </strong>
        </div>
      </>
    );
  }

  let confirmTitle = '';
  let confirmDesc = '';
  let confirmConfirmLabel = t.history.deleteConfirm;
  if (confirm) {
    if (confirm.kind === 'reset') {
      confirmTitle = qe.resetConfirmTitle;
      confirmDesc = qe.resetConfirmDesc;
      confirmConfirmLabel = qe.resetConfirmConfirm;
    } else if (confirm.kind === 'delete-profile') {
      confirmTitle = qe.deleteProfileConfirmTitle;
      confirmDesc = qe.deleteProfileConfirmDesc(confirm.name);
    } else {
      confirmTitle = qe.deleteConfirmTitle;
      confirmDesc = qe.deleteConfirmDesc(rowParts(confirm.action).plain);
    }
  }

  return (
    <>
      <Modal
        open={quickEditorOpen}
        id="quickEditor"
        className="modal quick-editor"
        onClose={close}
        labelledBy="quickEditorTitle"
      >
        {quickEditorOpen ? (
          <div
            className="modal-panel quick-panel"
            ref={panelRef}
            onPointerDown={screen === 'list' ? onListPointerDown : undefined}
          >
            {quickActionsError ? (
              <p className="quick-alert" role="alert">
                {quickActionsError === 'load'
                  ? t.quickbar.loadError
                  : t.quickbar.storageError}
              </p>
            ) : null}
            {quickLoading ? (
              <p className="quick-loading" role="status">
                {qe.loading}
              </p>
            ) : null}
            {screen === 'list' ? renderList() : null}
            {screen === 'profile' ? renderProfileForm() : null}
            {screen === 'template' ? renderTemplateForm() : null}
            {screen === 'key' ? renderKeyForm() : null}
          </div>
        ) : null}
      </Modal>
      <Modal
        open={confirm !== null}
        id="quickEditorConfirm"
        className="modal delete-dialog quick-confirm"
        onClose={closeConfirm}
        labelledBy="quickEditorConfirmTitle"
      >
        {confirm ? (
          <div className="modal-panel delete-panel">
            <header className="modal-head">
              <div>
                <h2 id="quickEditorConfirmTitle">{confirmTitle}</h2>
              </div>
              <button
                className="close-btn"
                type="button"
                aria-label={qe.closeAria}
                onClick={closeConfirm}
              >
                {SVG_CLOSE}
              </button>
            </header>
            <p className="modal-desc">{confirmDesc}</p>
            <div className="delete-actions">
              <button className="delete-cancel" type="button" onClick={closeConfirm}>
                {t.history.deleteCancel}
              </button>
              <button className="delete-confirm" type="button" onClick={confirmPending}>
                {confirmConfirmLabel}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
