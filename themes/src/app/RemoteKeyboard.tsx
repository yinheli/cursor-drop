import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { describeError } from '../i18n';
import {
  ARROW_KEYS,
  BACKSPACE_REPEAT_DELAY_MS,
  INITIAL_KEYBOARD_STATE,
  KEYBOARD_UTILITY_ROW,
  applyKeyboardAction,
  charLegend,
  clearBeforeCursorShortcut,
  isBackspaceSwipeUp,
  isPendingChord,
  keyboardPlatform,
  keyboardRows,
  modifierDef,
  modifierLabel,
  outputGlyph,
  pendingChordGlyph,
  platformLabel,
  repeatDelayMs,
  type KeyboardAction,
  type KeyboardChord,
  type KeyboardItem,
  type KeyboardState,
} from '../core/keyboard';
import {
  actionComboGlyph,
  resolveQuickText,
  type KeyQuickAction,
  type TemplateQuickAction,
} from '../core/quickActions';

import { TargetStrip } from './TargetStrip';
import { useApp } from './context';

const EDIT_SVG = (
  <svg
    viewBox="0 0 24 24"
    width="11"
    height="11"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4.5 19.5l4.2-1 9.2-9.2-3.2-3.2-9.2 9.2z" />
    <path d="M12.8 7.9l3.2 3.2" />
  </svg>
);

interface RepeatState {
  key: string;
  button: HTMLButtonElement;
  timer: number | null;
  startedAt: number;
  fired: boolean;
  pointerId: number | null;
  startX: number;
  startY: number;
  swipeArmed: boolean;
}

function pulseKey(button: HTMLButtonElement): void {
  button.classList.remove('is-pressed');
  void button.offsetWidth;
  button.classList.add('is-pressed');
  window.setTimeout(() => button.classList.remove('is-pressed'), 130);
}

export function RemoteKeyboard() {
  const {
    lang,
    t,
    platform,
    client,
    quickProfiles,
    activeQuickProfileId,
    quickActions,
    quickLoading,
    quickActionsError,
    keyboardOpen,
    closeKeyboard,
    openQuickEditor,
    switchQuickProfile,
    sendKeyChord,
    insertTemplate,
  } = useApp();
  const k = t.keyboard;
  const kp = keyboardPlatform(platform);
  const kpRef = useRef(kp);
  kpRef.current = kp;

  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const pendingTemplateRef = useRef<TemplateQuickAction | null>(null);
  const insertTemplateRef = useRef(insertTemplate);
  insertTemplateRef.current = insertTemplate;
  const trayScrollRef = useRef<HTMLDivElement>(null);
  const echoRef = useRef<HTMLDivElement>(null);
  const pulseTimerRef = useRef(0);

  const [kbState, setKbState] = useState<KeyboardState>(INITIAL_KEYBOARD_STATE);
  const kbStateRef = useRef(kbState);
  const [latestGlyph, setLatestGlyph] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [firedId, setFiredId] = useState<string | null>(null);
  const firedTimerRef = useRef(0);

  const repeatRef = useRef<RepeatState | null>(null);
  const suppressClickKeyRef = useRef<string | null>(null);
  const suppressTimerRef = useRef(0);
  const clearBusyRef = useRef(false);
  const clearBeforeCursorRef = useRef<() => void>(() => {});

  const setComposition = useCallback((next: KeyboardState) => {
    kbStateRef.current = next;
    setKbState(next);
  }, []);

  const stopRepeat = useCallback(() => {
    const repeat = repeatRef.current;
    if (!repeat) return;
    if (repeat.timer !== null) window.clearTimeout(repeat.timer);
    repeat.button.classList.remove('is-swiping', 'is-swipe-clear');
    repeatRef.current = null;
  }, []);

  const pulseEcho = useCallback(() => {
    const echo = echoRef.current;
    if (!echo) return;
    echo.classList.remove('is-pulse');
    void echo.offsetWidth;
    echo.classList.add('is-pulse');
    window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => echo.classList.remove('is-pulse'), 320);
  }, []);

  const triggerSend = useCallback(
    (chord: KeyboardChord, quiet = false): Promise<boolean> => {
      if (!quiet) {
        setErrorText(null);
        setLatestGlyph(chord.glyph);
        pulseEcho();
      }
      return sendKeyChord(
        { key: chord.key, modifiers: chord.modifiers },
        chord.glyph,
        { quiet },
      ).then((result) => {
        if (result.ok) return true;
        const code = result.code || result.reason || 'internal';
        if (code === 'unauthorized' || code === 'stale') return false;
        setErrorText(describeError(code, null, lang));
        return false;
      });
    },
    [lang, pulseEcho, sendKeyChord],
  );

  const pressKey = useCallback(
    (
      key: KeyboardChord['key'],
      button: HTMLButtonElement | null,
      quiet = false,
    ): Promise<boolean> | undefined => {
      const current = kbStateRef.current;
      const result = applyKeyboardAction(current, { type: 'press', key }, kpRef.current);
      if (!quiet) setErrorText(null);
      const next: KeyboardState = {
        mods: result.mods,
        capsLock: result.capsLock,
        selectedKey: result.selectedKey,
        layer: result.layer,
      };
      const sameMods =
        current.mods.length === next.mods.length &&
        current.mods.every((mod, index) => mod === next.mods[index]);
      const changed =
        !sameMods ||
        current.capsLock !== next.capsLock ||
        current.selectedKey !== next.selectedKey ||
        current.layer !== next.layer;
      if (changed) setComposition(next);
      else kbStateRef.current = next;
      if (button && !quiet) pulseKey(button);
      if (result.send) return triggerSend(result.send, quiet);
      return undefined;
    },
    [setComposition, triggerSend],
  );

  const pressKeyRef = useRef(pressKey);
  pressKeyRef.current = pressKey;

  const runAction = useCallback(
    (action: KeyboardAction) => {
      const current = kbStateRef.current;
      const result = applyKeyboardAction(current, action, kpRef.current);
      setErrorText(null);
      setComposition({
        mods: result.mods,
        capsLock: result.capsLock,
        selectedKey: result.selectedKey,
        layer: result.layer,
      });
      if (result.send) triggerSend(result.send);
    },
    [setComposition, triggerSend],
  );

  const handleKeyClick = useCallback(
    (key: KeyboardChord['key'], button: HTMLButtonElement) => {
      if (suppressClickKeyRef.current === key) {
        suppressClickKeyRef.current = null;
        window.clearTimeout(suppressTimerRef.current);
        return;
      }
      suppressClickKeyRef.current = null;
      window.clearTimeout(suppressTimerRef.current);
      stopRepeat();
      pressKey(key, button);
    },
    [pressKey, stopRepeat],
  );

  const armSuppressClick = useCallback((key: string) => {
    suppressClickKeyRef.current = key;
    window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => {
      if (suppressClickKeyRef.current === key) suppressClickKeyRef.current = null;
    }, 450);
  }, []);

  const endRepeat = useCallback(() => {
    const repeat = repeatRef.current;
    if (!repeat) return;
    const { fired, swipeArmed, key } = repeat;
    stopRepeat();
    if (swipeArmed) {
      armSuppressClick(key);
      clearBeforeCursorRef.current();
      return;
    }
    if (fired) armSuppressClick(key);
  }, [armSuppressClick, stopRepeat]);

  const beginRepeat = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, key: KeyboardChord['key']) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (isPendingChord(kbStateRef.current)) return;
      stopRepeat();
      suppressClickKeyRef.current = null;
      window.clearTimeout(suppressTimerRef.current);
      const button = event.currentTarget;
      if (key === 'backspace') {
        try {
          button.setPointerCapture(event.pointerId);
        } catch {}
      }
      const repeat: RepeatState = {
        key,
        button,
        timer: null,
        startedAt: performance.now(),
        fired: false,
        pointerId: key === 'backspace' ? event.pointerId : null,
        startX: event.clientX,
        startY: event.clientY,
        swipeArmed: false,
      };
      repeatRef.current = repeat;

      const runStep = async (quiet: boolean): Promise<void> => {
        if (repeatRef.current !== repeat || repeat.swipeArmed) return;
        if (!button.isConnected) {
          stopRepeat();
          return;
        }
        if (isPendingChord(kbStateRef.current)) return;
        const started = performance.now();
        const pendingResult = pressKeyRef.current(key, button, quiet);
        let ok = true;
        if (pendingResult) ok = await pendingResult;
        if (repeatRef.current !== repeat || repeat.swipeArmed) return;
        if (!ok) return;
        const elapsed = Math.max(
          0,
          performance.now() - repeat.startedAt - BACKSPACE_REPEAT_DELAY_MS,
        );
        const target = repeatDelayMs(key, elapsed);
        const spent = performance.now() - started;
        const wait = Math.max(0, target - spent);
        repeat.timer = window.setTimeout(() => {
          repeat.timer = null;
          if (repeatRef.current !== repeat) return;
          void runStep(true);
        }, wait);
      };

      repeat.timer = window.setTimeout(() => {
        repeat.timer = null;
        if (repeatRef.current !== repeat) return;
        repeat.fired = true;
        void runStep(false);
      }, BACKSPACE_REPEAT_DELAY_MS);
    },
    [stopRepeat],
  );

  const handleRepeatPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const repeat = repeatRef.current;
      if (!repeat || repeat.key !== 'backspace' || repeat.pointerId !== event.pointerId) {
        return;
      }
      if (repeat.swipeArmed) return;
      const dx = event.clientX - repeat.startX;
      const dy = event.clientY - repeat.startY;
      const up = -dy;
      if (up > 10 && up > Math.abs(dx) * 0.8) {
        repeat.button.classList.add('is-swiping');
      } else {
        repeat.button.classList.remove('is-swiping');
      }
      if (isBackspaceSwipeUp(dx, dy)) {
        repeat.swipeArmed = true;
        if (repeat.timer !== null) {
          window.clearTimeout(repeat.timer);
          repeat.timer = null;
        }
        repeat.button.classList.add('is-swiping', 'is-swipe-clear');
      }
    },
    [],
  );

  const clearBeforeCursor = useCallback(() => {
    if (clearBusyRef.current) return;
    clearBusyRef.current = true;
    const shortcut = clearBeforeCursorShortcut(kpRef.current);
    setErrorText(null);
    setLatestGlyph(shortcut.glyph);
    pulseEcho();
    client.play('tap');
    void (async () => {
      try {
        for (let index = 0; index < shortcut.chords.length; index += 1) {
          const chord = shortcut.chords[index];
          const result = await sendKeyChord(
            { key: chord.key, modifiers: chord.modifiers },
            chord.glyph,
            { quiet: true },
          );
          if (!result.ok) {
            const code = result.code || result.reason || 'internal';
            if (code !== 'unauthorized' && code !== 'stale') {
              setErrorText(describeError(code, null, lang));
            }
            return;
          }
          if (index < shortcut.chords.length - 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 25));
          }
        }
        client.play('delivered');
      } finally {
        clearBusyRef.current = false;
      }
    })();
  }, [client, lang, pulseEcho, sendKeyChord]);
  clearBeforeCursorRef.current = clearBeforeCursor;

  const updateTrayFade = useCallback(() => {
    const scroller = trayScrollRef.current;
    if (!scroller) return;
    const overflow = scroller.scrollWidth > scroller.clientWidth + 2;
    const atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 2;
    scroller.classList.toggle('can-right', overflow && !atEnd);
  }, []);

  // Open/close the native modal dialog, reset transient input, and hand focus back.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (keyboardOpen) {
      if (!dialog.open) {
        openerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      }
      stopRepeat();
      repeatRef.current = null;
      suppressClickKeyRef.current = null;
      setComposition(INITIAL_KEYBOARD_STATE);
      setErrorText(null);
      window.requestAnimationFrame(() => {
        updateTrayFade();
        closeButtonRef.current?.focus({ preventScroll: true });
      });
      return;
    }
    stopRepeat();
    repeatRef.current = null;
    suppressClickKeyRef.current = null;
    setComposition(INITIAL_KEYBOARD_STATE);
    setErrorText(null);
    if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    const pendingTemplate = pendingTemplateRef.current;
    pendingTemplateRef.current = null;
    const opener = openerRef.current;
    openerRef.current = null;
    if (pendingTemplate) {
      insertTemplateRef.current(pendingTemplate);
    } else if (opener && opener.isConnected) {
      opener.focus({ preventScroll: true });
    }
  }, [keyboardOpen, setComposition, stopRepeat, updateTrayFade]);

  // Platform switches invalidate any latched composition.
  useEffect(() => {
    stopRepeat();
    setComposition(INITIAL_KEYBOARD_STATE);
    setErrorText(null);
  }, [kp, setComposition, stopRepeat]);

  // Stop repeating when the pointer is released anywhere or the page loses focus.
  useEffect(() => {
    if (!keyboardOpen) return;
    const onPointerUp = () => endRepeat();
    const onCancel = () => stopRepeat();
    const onBlur = () => stopRepeat();
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
    };
  }, [endRepeat, keyboardOpen, stopRepeat]);

  useEffect(
    () => () => {
      window.clearTimeout(pulseTimerRef.current);
      window.clearTimeout(firedTimerRef.current);
      window.clearTimeout(suppressTimerRef.current);
      stopRepeat();
      const dialog = dialogRef.current;
      if (dialog && dialog.open) dialog.close();
    },
    [stopRepeat],
  );

  // Tray scroll state: reset when the group changes, keep the right fade current.
  useEffect(() => {
    const scroller = trayScrollRef.current;
    if (!scroller) return;
    if (keyboardOpen) scroller.scrollLeft = 0;
    updateTrayFade();
    if (!keyboardOpen) return;
    scroller.addEventListener('scroll', updateTrayFade, { passive: true });
    window.addEventListener('resize', updateTrayFade);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateTrayFade);
      observer.observe(scroller);
    }
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(updateTrayFade);
    }
    return () => {
      scroller.removeEventListener('scroll', updateTrayFade);
      window.removeEventListener('resize', updateTrayFade);
      if (observer) observer.disconnect();
    };
  }, [
    activeQuickProfileId,
    keyboardOpen,
    lang,
    platform,
    quickActions,
    quickActionsError,
    quickLoading,
    updateTrayFade,
  ]);

  function fireTrayKey(action: KeyQuickAction, button: HTMLButtonElement): void {
    const glyph = actionComboGlyph(action, platform);
    setFiredId(action.id);
    window.clearTimeout(firedTimerRef.current);
    firedTimerRef.current = window.setTimeout(() => setFiredId(null), 340);
    pulseKey(button);
    triggerSend({ key: action.key, modifiers: action.modifiers, glyph });
  }

  function fireTrayTemplate(action: TemplateQuickAction): void {
    pendingTemplateRef.current = action;
    closeKeyboard();
  }

  const shiftLatched = kbState.mods.includes('shift');
  const pending = isPendingChord(kbState);
  const pendingGlyph = pendingChordGlyph(kbState, kp);
  const heldLabel = modifierLabel(kbState.mods, kp);
  const selectedKey = kbState.selectedKey;
  const keys = quickActions.filter((action): action is KeyQuickAction => action.kind === 'key');
  const templates = quickActions.filter(
    (action): action is TemplateQuickAction => action.kind === 'template',
  );
  const hasActions = keys.length > 0 || templates.length > 0;
  const trayMessage = quickLoading && !hasActions
    ? t.quickEditor.loading
    : quickActionsError === 'load' && !hasActions
      ? t.quickbar.loadError
      : k.trayEmpty;

  const echoText = pending
    ? selectedKey
      ? pendingGlyph
      : heldLabel + '…'
    : errorText
      ? errorText
      : latestGlyph || k.echoIdle;
  const echoIdle = !pending && !errorText && !latestGlyph;
  const echoLong = !echoIdle && Array.from(echoText).length > 8;
  const echoTone = pending
    ? selectedKey
      ? 'mint'
      : 'amber'
    : errorText
      ? 'fail'
      : latestGlyph
        ? 'mint'
        : 'idle';

  const selectedClass = (key: string) => (selectedKey === key ? ' is-selected' : '');

  const fnAria = (key: string): string => {
    if (key === 'esc') return k.keys.esc;
    if (key === 'tab') return k.keys.tab;
    if (key === 'backspace') return k.keys.backspace;
    if (key === 'enter') return k.keys.enter;
    if (key === 'space') return k.keys.space;
    if (key in k.keys) return k.keys[key as keyof typeof k.keys];
    return key;
  };

  const renderItem = (item: KeyboardItem, index: number) => {
    if (item.kind === 'char') {
      const display =
        charLegend(item.key, shiftLatched) ||
        outputGlyph(item.key, [], kp);
      return (
        <button
          key={item.key + '-' + index}
          type="button"
          className={'kb-key kb-key--char' + selectedClass(item.key)}
          style={{ flexGrow: item.units, flexBasis: 0 }}
          data-key={item.key}
          aria-pressed={pending ? selectedKey === item.key : undefined}
          aria-label={k.sendCharAria(display)}
          title={k.sendCharAria(display)}
          onClick={(event) => handleKeyClick(item.key, event.currentTarget)}
        >
          <span className="kb-key-glyph" lang="en">{display}</span>
        </button>
      );
    }
    if (item.kind === 'fn') {
      const cls =
        'kb-key kb-key--fn' +
        (item.key === 'backspace' ? ' kb-key--backspace' : '') +
        selectedClass(item.key);
      return (
        <button
          key={item.key + '-' + index}
          type="button"
          className={cls}
          style={{ flexGrow: item.units, flexBasis: 0 }}
          data-key={item.key}
          aria-pressed={pending ? selectedKey === item.key : undefined}
          aria-label={fnAria(item.key)}
          title={fnAria(item.key)}
          onPointerDown={
            item.repeat ? (event) => beginRepeat(event, item.key) : undefined
          }
          onPointerMove={item.repeat ? handleRepeatPointerMove : undefined}
          onPointerUp={item.repeat ? endRepeat : undefined}
          onPointerCancel={item.repeat ? stopRepeat : undefined}
          onClick={(event) => handleKeyClick(item.key, event.currentTarget)}
        >
          <span className="kb-key-glyph" lang="en">{item.glyph}</span>
        </button>
      );
    }
    if (item.kind === 'caps') {
      return (
        <button
          key={'caps-' + index}
          type="button"
          className={'kb-key kb-key--fn kb-key--caps' + (kbState.capsLock ? ' is-latched' : '')}
          style={{ flexGrow: item.units, flexBasis: 0 }}
          data-caps
          aria-label={k.keys.caps}
          aria-pressed={kbState.capsLock}
          title={k.keys.caps}
          onClick={() => {
            stopRepeat();
            runAction({ type: 'toggleCaps' });
          }}
        >
          <span className="kb-key-glyph" lang="en">Caps</span>
        </button>
      );
    }
    if (item.kind === 'enter') {
      return (
        <button
          key={'enter-' + index}
          type="button"
          className={'kb-key kb-key--enter' + selectedClass('enter')}
          style={{ flexGrow: item.units, flexBasis: 0 }}
          data-key="enter"
          aria-pressed={pending ? selectedKey === 'enter' : undefined}
          aria-label={k.keys.enter}
          title={k.keys.enter}
          onClick={(event) => handleKeyClick('enter', event.currentTarget)}
        >
          <span className="kb-key-glyph" lang="en">⏎</span>
        </button>
      );
    }
    if (item.kind === 'mod') {
      const def = modifierDef(kp, item.mod);
      const latched = kbState.mods.includes(item.mod);
      const ariaName = def.aria;
      return (
        <button
          key={'mod-' + item.mod + '-' + index}
          type="button"
          className={
            'kb-key kb-key--mod' +
            (def.text ? ' is-text' : '') +
            (latched ? ' is-latched' : '')
          }
          style={{ flexGrow: item.units, flexBasis: 0 }}
          data-mod={item.mod}
          aria-label={k.modifierAria(ariaName)}
          aria-pressed={latched}
          title={k.modifierTitle(ariaName)}
          onClick={() => {
            stopRepeat();
            runAction({ type: 'toggleMod', mod: item.mod });
          }}
        >
          <span className="kb-key-glyph" lang="en">{def.glyph}</span>
        </button>
      );
    }
    if (item.kind === 'layer') {
      const toSymbols = item.target === 'symbols';
      const label = toSymbols ? '123' : 'ABC';
      const aria = toSymbols ? k.layerToSymbolsAria : k.layerToLettersAria;
      return (
        <button
          key={'layer-' + index}
          type="button"
          className="kb-key kb-key--fn kb-key--layer"
          style={{ flexGrow: item.units, flexBasis: 0 }}
          aria-label={aria}
          title={aria}
          onClick={() => {
            stopRepeat();
            runAction({ type: 'toggleLayer' });
          }}
        >
          <span className="kb-key-glyph" lang="en">{label}</span>
        </button>
      );
    }
    return (
      <button
        key={'space-' + index}
        type="button"
        className={'kb-key kb-key--space' + selectedClass('space')}
        style={{ flexGrow: item.units, flexBasis: 0 }}
        data-key="space"
        aria-pressed={pending ? selectedKey === 'space' : undefined}
        aria-label={k.keys.space}
        title={k.keys.space}
        onClick={(event) => handleKeyClick('space', event.currentTarget)}
      />
    );
  };

  const renderRow = (items: KeyboardItem[], prefix: string, extraClass?: string) => (
    <div className={'kb-row' + (extraClass ? ' ' + extraClass : '')} key={prefix}>
      {items.map(renderItem)}
    </div>
  );

  const rows = keyboardRows(kbState.layer, kp);

  return (
    <dialog
      ref={dialogRef}
      id="keyboard-dialog"
      className="keyboard-layer"
      aria-labelledby="keyboardTitle"
      onCancel={(event) => {
        event.preventDefault();
        closeKeyboard();
      }}
      onClose={() => {
        if (keyboardOpen) closeKeyboard();
      }}
    >
      <div className="kb-sheet">
        <header className="kb-head">
          <button
            ref={closeButtonRef}
            className="kb-close"
            type="button"
            aria-label={k.closeAria}
            title={k.closeAria}
            onClick={() => closeKeyboard()}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9.5l6 6 6-6" />
            </svg>
          </button>
          <div className="kb-heading">
            <h2 id="keyboardTitle">{k.title}</h2>
          </div>
          <span className="kb-platform" lang="en" aria-label={k.platformAria}>
            {platformLabel(platform)}
          </span>
        </header>

        <div className="kb-target">
          <TargetStrip detailsId="keyboard-target-strip-details" />
        </div>

        <div className="kb-tray">
          <div className="tray-head">
            <div className="tray-tabs" role="group" aria-label={k.groupsAria}>
              {quickProfiles.map((profile) => {
                const active = profile.id === activeQuickProfileId;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    className="tray-tab"
                    aria-pressed={active}
                    aria-label={active ? profile.name : k.switchGroupAria(profile.name)}
                    onClick={() => {
                      if (!active) switchQuickProfile(profile.id);
                    }}
                  >
                    {profile.name}
                  </button>
                );
              })}
            </div>
            <button
              className="q-chip q-edit tray-edit"
              type="button"
              title={k.editTitle}
              aria-label={k.editTitle}
              onClick={() => {
                client.play('tap');
                openQuickEditor();
              }}
            >
              {EDIT_SVG}
              <span>{k.edit}</span>
            </button>
          </div>
          {quickActionsError ? (
            <p className="tray-error" role="alert">
              {quickActionsError === 'load' ? t.quickbar.loadError : t.quickbar.storageError}
            </p>
          ) : null}
          {hasActions ? (
            <div className="tray-actions" ref={trayScrollRef}>
              {keys.length > 0 ? (
                <div className="tray-row">
                  {keys.map((action) => {
                    const glyph = actionComboGlyph(action, platform);
                    const label = resolveQuickText(action.label, lang);
                    const title = t.quickbar.keyTitle(label ? glyph + ' ' + label : glyph);
                    return (
                      <button
                        key={action.id}
                        className={'q-chip q-key' + (firedId === action.id ? ' is-fired' : '')}
                        type="button"
                        title={title}
                        aria-label={title}
                        onClick={(event) => fireTrayKey(action, event.currentTarget)}
                      >
                        <span className="q-glyph" lang="en">{glyph}</span>
                        {label ? <span className="q-key-label">{label}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {templates.length > 0 ? (
                <div className="tray-row">
                  {templates.map((action) => {
                    const label = resolveQuickText(action.label, lang);
                    return (
                      <button
                        key={action.id}
                        className="q-chip q-tpl"
                        type="button"
                        onClick={() => fireTrayTemplate(action)}
                      >
                        <span className="q-label">{label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="tray-empty">{trayMessage}</p>
          )}
        </div>

        <div className="kb-stage">
          <div
            className="kb-echo"
            ref={echoRef}
            data-pending={pending ? 'true' : 'false'}
          >
            <span className="kb-echo-label">
              {pending
                ? selectedKey
                  ? k.echoPending
                  : k.echoHeld(heldLabel)
                : errorText
                  ? k.echoError
                  : k.echoRecent}
            </span>
            <strong
              className={'kb-echo-chord' + (echoLong ? ' is-long' : '')}
              data-tone={echoTone}
              title={errorText ?? undefined}
            >
              {echoText}
            </strong>
            {pending && errorText ? (
              <p className="kb-echo-error" role="alert">
                {errorText}
              </p>
            ) : null}
            {!pending && errorText ? (
              <p className="sr-only" role="alert">
                {errorText}
              </p>
            ) : null}
            <div className="kb-echo-actions" hidden={!pending}>
              <button
                className="kb-send-pending"
                type="button"
                disabled={!selectedKey}
                onClick={() => {
                  stopRepeat();
                  runAction({ type: 'sendPending' });
                }}
              >
                {k.send}
              </button>
              <button
                className="kb-clear-pending"
                type="button"
                onClick={() => {
                  stopRepeat();
                  runAction({ type: 'clear' });
                }}
              >
                {k.clear}
              </button>
            </div>
          </div>
        </div>

        <div className="kb-body">
          <div className="kb-keys">
            {renderRow(KEYBOARD_UTILITY_ROW, 'utility', 'kb-row--utility')}
            {renderRow(rows.top, 'top')}
            {renderRow(rows.home, 'home', kbState.layer === 'letters' ? 'kb-row--home' : undefined)}
            <div className="kb-lower">
              <div className="kb-lower-main">
                {renderRow(rows.lower, 'lower')}
                {renderRow(rows.bottom, 'bottom', 'kb-row--bottom')}
              </div>
              <div className="kb-arrow-cluster" role="group" aria-label={k.arrowsAria}>
                {ARROW_KEYS.map((arrow) => {
                  const cls =
                    'kb-key kb-key--fn kb-key--arrow kb-arrow-' +
                    arrow.key +
                    selectedClass(arrow.key);
                  return (
                    <button
                      key={arrow.key}
                      type="button"
                      className={cls}
                      data-key={arrow.key}
                      aria-pressed={pending ? selectedKey === arrow.key : undefined}
                      aria-label={fnAria(arrow.key)}
                      title={fnAria(arrow.key)}
                      onPointerDown={(event) => beginRepeat(event, arrow.key)}
                      onPointerMove={handleRepeatPointerMove}
                      onPointerUp={endRepeat}
                      onPointerCancel={stopRepeat}
                      onClick={(event) => handleKeyClick(arrow.key, event.currentTarget)}
                    >
                      <span className="kb-key-glyph" lang="en">{arrow.glyph}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
