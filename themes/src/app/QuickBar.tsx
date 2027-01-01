import { useCallback, useEffect, useRef, useState } from 'react';

import {
  actionComboGlyph,
  resolveQuickText,
  type KeyQuickAction,
  type TemplateQuickAction,
} from '../core/quickActions';

import { useApp } from './context';

const PENCIL_SVG = (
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

export function QuickBar() {
  const {
    quickActions,
    lang,
    t,
    platform,
    sendQuickAction,
    insertTemplate,
    openQuickEditor,
    keyboardOpen,
    openKeyboard,
    client,
  } = useApp();
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef(0);
  const [firedId, setFiredId] = useState<string | null>(null);

  const updateFades = useCallback(() => {
    const wrap = wrapRef.current;
    const scroll = scrollRef.current;
    if (!wrap || !scroll) return;
    wrap.classList.toggle('can-left', scroll.scrollLeft > 2);
    wrap.classList.toggle(
      'can-right',
      scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 2,
    );
  }, []);

  useEffect(() => {
    updateFades();
  }, [updateFades, quickActions, lang]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    scroll.addEventListener('scroll', updateFades, { passive: true });
    window.addEventListener('resize', updateFades);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateFades);
      observer.observe(scroll);
    }
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(updateFades);
    }
    return () => {
      scroll.removeEventListener('scroll', updateFades);
      window.removeEventListener('resize', updateFades);
      if (observer) observer.disconnect();
    };
  }, [updateFades]);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
    },
    [],
  );

  const keys = quickActions.filter((action): action is KeyQuickAction => action.kind === 'key');
  const templates = quickActions.filter(
    (action): action is TemplateQuickAction => action.kind === 'template',
  );
  const q = t.quickbar;

  function fireKey(action: KeyQuickAction): void {
    const glyph = actionComboGlyph(action, platform);
    setFiredId(action.id);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setFiredId(null), 340);
    sendQuickAction({ key: action.key, modifiers: action.modifiers }, glyph);
  }

  return (
    <div className="quickbar-wrap" ref={wrapRef}>
      <button
        className={'q-toggle' + (keyboardOpen ? ' is-active' : '')}
        type="button"
        aria-haspopup="dialog"
        aria-controls="keyboard-dialog"
        aria-expanded={keyboardOpen}
        aria-label={t.keyboard.openAria}
        title={t.keyboard.openTitle}
        data-quick-keyboard
        onClick={() => {
          openKeyboard();
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="17"
          height="17"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="6.5" width="18" height="11" rx="2" />
          <path d="M7 10.2h.01M10.3 10.2h.01M13.6 10.2h.01M16.9 10.2h.01M7 13.5h.01M16.9 13.5h.01M9.8 13.5h4.4" />
        </svg>
      </button>
      <div className="quickbar-scroll" id="quickbar-scroll" ref={scrollRef}>
        <div
          className="quickbar"
          role="group"
          aria-label={q.toolbarAria}
          data-quickbar
        >
        {keys.map((action) => {
          const glyph = actionComboGlyph(action, platform);
          const label = resolveQuickText(action.label, lang);
          const title = q.keyTitle(label ? glyph + ' ' + label : glyph);
          return (
            <button
              key={action.id}
              className={'q-chip q-key' + (firedId === action.id ? ' is-fired' : '')}
              type="button"
              data-quick-key
              data-quick-id={action.id}
              title={title}
              aria-label={title}
              onClick={() => fireKey(action)}
            >
              <span className="q-glyph" lang="en">{glyph}</span>
              {label ? <span className="q-key-label">{label}</span> : null}
            </button>
          );
        })}
        {keys.length > 0 && templates.length > 0 ? (
          <span className="q-sep" aria-hidden="true" />
        ) : null}
        {templates.map((action) => {
          const label = resolveQuickText(action.label, lang);
          return (
            <button
              key={action.id}
              className="q-chip q-tpl"
              type="button"
              data-quick-template
              data-quick-id={action.id}
              onClick={() => insertTemplate(action)}
            >
              <span className="q-label">{label}</span>
            </button>
          );
        })}
        {keys.length > 0 || templates.length > 0 ? (
          <span className="q-sep" aria-hidden="true" />
        ) : null}
        <button
          className="q-chip q-edit"
          type="button"
          data-quick-edit
          title={q.editTitle}
          aria-label={q.editTitle}
          onClick={() => {
            client.play('tap');
            openQuickEditor();
          }}
        >
          {PENCIL_SVG}
          <span>{q.edit}</span>
        </button>
        </div>
      </div>
    </div>
  );
}
