import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { ClientState } from '../core/client';
import { gateKey, gateModel, type GateModel } from '../core/gate';
import { localizeDeviceName } from '../i18n';

import { useApp } from './context';

const BOOT_GRACE_MS = 220;
const PAIR_START_GRACE_MS = 220;
const GATE_EXIT_MS = 200;
const CARD_SWAP_MS = 240;

interface GateView {
  model: GateModel;
  leaving: boolean;
  starting: boolean;
  previous: GateModel | null;
  transitionSeq: number;
}

function isPairingStarting(state: ClientState): boolean {
  return state.phase === 'pairing' && (!state.pairing || state.pairing.status === 'starting');
}

function sameGateModel(a: GateModel, b: GateModel): boolean {
  return (
    a.tone === b.tone &&
    a.kicker === b.kicker &&
    a.title === b.title &&
    a.desc === b.desc &&
    a.device === b.device &&
    a.hint === b.hint &&
    a.actions.length === b.actions.length &&
    a.actions.every((action, index) => {
      const other = b.actions[index];
      return (
        Boolean(other) &&
        action.label === other.label &&
        action.action === other.action &&
        Boolean(action.ghost) === Boolean(other.ghost)
      );
    })
  );
}

export function Gate() {
  const { state, client, lang, t } = useApp();
  const model = state.phase === 'authorized' ? null : gateModel(state, lang);
  const starting = isPairingStarting(state);
  const [view, setView] = useState<GateView | null>(() =>
    model && state.phase !== 'boot' && !starting
      ? {
          model,
          leaving: false,
          starting: false,
          previous: null,
          transitionSeq: 0,
        }
      : null,
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const modelRef = useRef(model);
  modelRef.current = model;
  const viewRef = useRef(view);
  viewRef.current = view;
  const key = model ? gateKey(state) : '';

  const cardRef = useRef<HTMLDivElement | null>(null);
  const oldLayerRef = useRef<HTMLDivElement | null>(null);
  const newLayerRef = useRef<HTMLDivElement | null>(null);
  const pendingFromHeightRef = useRef<number | null>(null);
  const heightAnimRef = useRef<Animation | null>(null);
  const oldFadeAnimRef = useRef<Animation | null>(null);
  const newFadeAnimRef = useRef<Animation | null>(null);

  function commitView(next: GateModel, nextStarting: boolean): void {
    const current = viewRef.current;
    if (
      current &&
      !current.leaving &&
      current.starting === nextStarting &&
      sameGateModel(current.model, next)
    ) {
      return;
    }
    const card = cardRef.current;
    const height = card ? card.getBoundingClientRect().height : 0;
    pendingFromHeightRef.current = height > 0 ? height : null;
    setView((previous) => {
      const keepPrevious = Boolean(previous && !previous.leaving);
      return {
        model: next,
        leaving: false,
        starting: nextStarting,
        previous: keepPrevious && previous ? previous.model : null,
        transitionSeq: (previous ? previous.transitionSeq : 0) + 1,
      };
    });
  }

  useLayoutEffect(() => {
    if (model) {
      if (state.phase === 'boot') {
        if (view) {
          commitView(model, false);
          return;
        }
        const timer = window.setTimeout(() => {
          const latest = modelRef.current;
          if (latest && stateRef.current.phase === 'boot') {
            commitView(latest, false);
          }
        }, BOOT_GRACE_MS);
        return () => window.clearTimeout(timer);
      }
      if (starting) {
        if (view && view.starting && !view.leaving) {
          commitView(model, true);
          return;
        }
        const timer = window.setTimeout(() => {
          const latest = modelRef.current;
          if (latest && isPairingStarting(stateRef.current)) {
            commitView(latest, true);
          }
        }, PAIR_START_GRACE_MS);
        return () => window.clearTimeout(timer);
      }
      commitView(model, false);
      return;
    }
    setView((previous) =>
      previous && !previous.leaving
        ? { ...previous, leaving: true, previous: null }
        : previous,
    );
  }, [state.phase, key, lang, starting]);

  useEffect(() => {
    if (!view || view.leaving || !view.previous) return;
    const timer = window.setTimeout(() => {
      setView((current) =>
        current && !current.leaving && current.previous
          ? { ...current, previous: null }
          : current,
      );
    }, CARD_SWAP_MS + 20);
    return () => window.clearTimeout(timer);
  }, [view?.transitionSeq, view?.leaving]);

  useEffect(() => {
    if (!view || !view.leaving) return;
    const timer = window.setTimeout(() => {
      setView((current) => (current && current.leaving ? null : current));
    }, GATE_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [view?.leaving]);

  const activeView =
    view ??
    (model && state.phase !== 'boot' && !starting
      ? {
          model,
          leaving: false,
          starting: false,
          previous: null,
          transitionSeq: 0,
        }
      : null);
  const leaving = Boolean(activeView?.leaving);
  const shown = activeView ? activeView.model : null;
  const previous = activeView && !leaving ? activeView.previous : null;
  const busy = Boolean(shown && starting && !activeView?.starting && !leaving);

  useLayoutEffect(() => {
    const previousHeightAnim = heightAnimRef.current;
    heightAnimRef.current = null;
    if (previousHeightAnim) previousHeightAnim.cancel();
    const previousOldFade = oldFadeAnimRef.current;
    oldFadeAnimRef.current = null;
    if (previousOldFade) previousOldFade.cancel();
    const previousNewFade = newFadeAnimRef.current;
    newFadeAnimRef.current = null;
    if (previousNewFade) previousNewFade.cancel();

    const card = cardRef.current;
    const from = pendingFromHeightRef.current;
    pendingFromHeightRef.current = null;
    if (!card) return;
    if (leaving) {
      card.style.overflow = '';
      return;
    }
    if (from != null) {
      const to = card.getBoundingClientRect().height;
      if (to > 0 && Math.abs(to - from) > 0.5) {
        card.style.overflow = 'hidden';
        const anim = card.animate(
          [{ height: from + 'px' }, { height: to + 'px' }],
          {
            duration: CARD_SWAP_MS,
            easing: 'cubic-bezier(.22, .8, .24, 1)',
          },
        );
        heightAnimRef.current = anim;
        const finish = () => {
          if (heightAnimRef.current === anim) {
            heightAnimRef.current = null;
            card.style.overflow = '';
          }
        };
        anim.addEventListener('finish', finish);
        anim.addEventListener('cancel', finish);
      } else {
        card.style.overflow = '';
      }
    } else if (!previous) {
      card.style.overflow = '';
    }
    if (previous) {
      const oldLayer = oldLayerRef.current;
      if (oldLayer) {
        oldFadeAnimRef.current = oldLayer.animate(
          [{ opacity: 1 }, { opacity: 0 }],
          { duration: 140, easing: 'ease-out', fill: 'forwards' },
        );
      }
      const newLayer = newLayerRef.current;
      if (newLayer) {
        newFadeAnimRef.current = newLayer.animate(
          [
            { opacity: 0, transform: 'translateY(3px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          {
            duration: CARD_SWAP_MS - 40,
            delay: 32,
            easing: 'cubic-bezier(.22, .8, .24, 1)',
            fill: 'backwards',
          },
        );
      }
    }
  }, [activeView?.transitionSeq, leaving]);

  function cardContent(item: GateModel, disabled: boolean) {
    return (
      <>
        <p className="gate-head">
          <i className="gate-dot" aria-hidden="true"></i>
          <span className="gate-kicker">{item.kicker}</span>
        </p>
        <h2 className="gate-title">{item.title}</h2>
        <p className="gate-desc">{item.desc}</p>
        {item.device ? (
          <p className="gate-device">
            <span>{t.gate.deviceLabel}</span>
            <strong>
              {localizeDeviceName(state.deviceName, lang) || t.gate.fallbackDevice}
            </strong>
          </p>
        ) : null}
        {item.actions.length > 0 ? (
          <div className="gate-actions">
            {item.actions.map((action) => (
              <button
                key={action.action}
                className={'gate-btn' + (action.ghost ? ' gate-btn--ghost' : '')}
                type="button"
                disabled={disabled || undefined}
                data-gate-retry={action.action === 'retry' ? '' : undefined}
                data-gate-reload={action.action === 'reload' ? '' : undefined}
                onClick={() => {
                  if (action.action === 'retry') {
                    client.play('tap');
                    client.retry();
                  } else {
                    client.play('tap');
                    window.location.reload();
                  }
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
        {item.hint ? <p className="gate-hint">{item.hint}</p> : null}
      </>
    );
  }

  return (
    <section
      className="gate"
      data-gate
      data-leaving={leaving ? '' : undefined}
      data-busy={busy ? '' : undefined}
      aria-live="polite"
      aria-atomic="true"
      aria-hidden={leaving ? true : undefined}
      aria-busy={busy ? true : undefined}
      inert={leaving ? true : undefined}
      hidden={!shown}
    >
      {shown ? (
        <div className="gate-card" ref={cardRef} data-tone={shown.tone}>
          <div className="gate-card-body">
            {previous ? (
              <div
                className="gate-card-layer gate-card-layer--old"
                ref={oldLayerRef}
                aria-hidden="true"
                inert
              >
                {cardContent(previous, false)}
              </div>
            ) : null}
            <div className="gate-card-layer gate-card-layer--new" ref={newLayerRef}>
              {cardContent(shown, busy)}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
