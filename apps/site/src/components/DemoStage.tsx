import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';

import { useI18n } from '../i18n/hooks';
import { countChars } from '../lib/charCount';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { ClaudeLogo } from './ClaudeLogo';

type Phase = 'idle' | 'listening' | 'ready' | 'sending' | 'sent' | 'error';

interface ChatBubble {
  id: number;
  text?: string;
  initial?: boolean;
  delivered?: boolean;
}

type ImeModeKey = 'voice' | 'listening' | 'transcribed' | 'sent';
type HintKey = '' | 'listening' | 'ready' | 'sending' | 'sent' | 'empty' | 'edit';

export interface DemoStageHandle {
  startListening: () => void;
  focusMic: (options?: FocusOptions) => void;
}

const WAVE_BARS = Array.from({ length: 24 }, (_, index) => index);

export const DemoStage = forwardRef<DemoStageHandle>(function DemoStage(_props, ref) {
  const reducedMotion = usePrefersReducedMotion();
  const { lang, copy } = useI18n();
  const demo = copy.demo;
  const samplesRef = useRef(demo.samples);
  samplesRef.current = demo.samples;
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const [text, setText] = useState<string>('');
  const [history, setHistory] = useState<ChatBubble[]>([{ id: 0, initial: true }]);
  const [imeModeKey, setImeModeKey] = useState<ImeModeKey>('voice');
  const [hintKey, setHintKey] = useState<HintKey>('');
  const [terminalText, setTerminalText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);

  const sampleIndexRef = useRef(0);
  const lastSentRef = useRef('');
  const bubbleIdRef = useRef(1);
  const historyRef = useRef<HTMLDivElement>(null);
  const typeTimerRef = useRef<number | null>(null);
  const typeStartTimerRef = useRef<number | null>(null);
  const sendTimerRef = useRef<number | null>(null);
  const autoTimerRef = useRef<number | null>(null);
  const autoRunningRef = useRef(false);
  const autoPlayedRef = useRef(false);
  const startAutoRef = useRef<() => void>(() => {});
  const resetForLanguageRef = useRef<() => void>(() => {});
  const prevLangRef = useRef(lang);
  const termPanelRef = useRef<HTMLDivElement>(null);
  const imeMicRef = useRef<HTMLButtonElement>(null);

  const changePhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const clearTypeTimer = () => {
    if (typeTimerRef.current !== null) {
      window.clearInterval(typeTimerRef.current);
      typeTimerRef.current = null;
    }
    if (typeStartTimerRef.current !== null) {
      window.clearTimeout(typeStartTimerRef.current);
      typeStartTimerRef.current = null;
    }
  };

  const clearSendTimer = () => {
    if (sendTimerRef.current !== null) {
      window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = null;
    }
  };

  const clearAutoTimer = () => {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  };

  const cancelPendingAuto = () => {
    if (!autoRunningRef.current && autoTimerRef.current !== null) {
      clearAutoTimer();
      autoPlayedRef.current = true;
    }
  };

  const scheduleAuto = (run: () => void, delay: number) => {
    clearAutoTimer();
    autoTimerRef.current = window.setTimeout(() => {
      autoTimerRef.current = null;
      run();
    }, delay);
  };

  const finishListen = (sample: string, onDone?: () => void) => {
    clearTypeTimer();
    setText(sample);
    changePhase('ready');
    setImeModeKey('transcribed');
    setHintKey('ready');
    onDone?.();
  };

  const playListen = (sample: string, onDone?: () => void, auto = false) => {
    clearTypeTimer();
    setText('');
    changePhase('listening');
    setImeModeKey('listening');
    setHintKey('listening');

    if (reducedMotion) {
      finishListen(sample, onDone);
      return;
    }

    const cjk = /[\u3400-\u9fff]/.test(sample);
    const interval = auto ? (cjk ? 42 : 22) : cjk ? 26 : 18;
    const startTyping = () => {
      let index = 0;
      typeTimerRef.current = window.setInterval(() => {
        index += 1;
        setText(sample.slice(0, index));
        if (index >= sample.length) finishListen(sample, onDone);
      }, interval);
    };

    if (auto) {
      typeStartTimerRef.current = window.setTimeout(() => {
        typeStartTimerRef.current = null;
        startTyping();
      }, 320);
    } else {
      startTyping();
    }
  };

  const resetDemoState = () => {
    clearTypeTimer();
    clearSendTimer();
    sampleIndexRef.current = 0;
    bubbleIdRef.current = 1;
    lastSentRef.current = '';
    setHistory([{ id: 0, initial: true }]);
    setText('');
    setTerminalText(null);
    termPanelRef.current?.classList.remove('is-fresh');
    setSending(false);
    setImeModeKey('voice');
    setHintKey('');
    changePhase('idle');
  };

  const commitSent = (value: string) => {
    setTerminalText(value);
    const panel = termPanelRef.current;
    if (panel) {
      panel.classList.remove('is-fresh');
      void panel.offsetWidth;
      panel.classList.add('is-fresh');
    }
    lastSentRef.current = value;
    setHistory((items) => [
      ...items,
      { id: bubbleIdRef.current++, text: value, delivered: true },
    ]);
    setText('');
    setSending(false);
    changePhase('sent');
    setImeModeKey('sent');
    setHintKey('sent');
  };

  const deliver = (value: string, onDone?: () => void, duration?: number) => {
    changePhase('sending');
    setSending(true);
    setHintKey('sending');
    clearSendTimer();
    sendTimerRef.current = window.setTimeout(
      () => {
        sendTimerRef.current = null;
        commitSent(value);
        onDone?.();
      },
      duration ?? (reducedMotion ? 130 : 620),
    );
  };

  const listen = () => {
    if (autoRunningRef.current) return;
    cancelPendingAuto();
    if (phaseRef.current === 'sending' || phaseRef.current === 'listening') return;
    clearSendTimer();
    const list = samplesRef.current;
    sampleIndexRef.current = (sampleIndexRef.current + 1) % list.length;
    playListen(list[sampleIndexRef.current] ?? '');
  };

  useImperativeHandle(ref, () => ({
    startListening: listen,
    focusMic: (options) => imeMicRef.current?.focus(options),
  }));

  useEffect(
    () => () => {
      if (typeTimerRef.current !== null) window.clearInterval(typeTimerRef.current);
      if (typeStartTimerRef.current !== null) window.clearTimeout(typeStartTimerRef.current);
      if (sendTimerRef.current !== null) window.clearTimeout(sendTimerRef.current);
      if (autoTimerRef.current !== null) window.clearTimeout(autoTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    const historyEl = historyRef.current;
    if (historyEl) historyEl.scrollTop = historyEl.scrollHeight;
  }, [history, phase]);

  const send = () => {
    if (autoRunningRef.current) return;
    cancelPendingAuto();
    if (phaseRef.current === 'sending') return;
    clearTypeTimer();
    const value = text.trim();
    if (!value) {
      changePhase('error');
      setHintKey('empty');
      return;
    }
    deliver(value);
  };

  const startAutoDemo = () => {
    if (autoRunningRef.current || autoPlayedRef.current) return;
    autoPlayedRef.current = true;
    autoRunningRef.current = true;
    setAutoRunning(true);

    const list = samplesRef.current;
    const autoSample = list[1] ?? list[0] ?? '';
    playListen(
      autoSample,
      () => {
        scheduleAuto(
          () => {
            deliver(
              autoSample,
              () => {
                autoRunningRef.current = false;
                setAutoRunning(false);
              },
              reducedMotion ? 140 : 850,
            );
          },
          reducedMotion ? 90 : 700,
        );
      },
      true,
    );
  };
  startAutoRef.current = startAutoDemo;

  useEffect(() => {
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 120 : 900;
    autoTimerRef.current = window.setTimeout(() => {
      autoTimerRef.current = null;
      startAutoRef.current();
    }, delay);
    return () => {
      if (autoTimerRef.current !== null) {
        window.clearTimeout(autoTimerRef.current);
        autoTimerRef.current = null;
      }
    };
  }, []);

  const retry = () => {
    if (autoRunningRef.current) return;
    cancelPendingAuto();
    resetDemoState();
  };

  resetForLanguageRef.current = () => {
    clearAutoTimer();
    autoRunningRef.current = false;
    setAutoRunning(false);
    autoPlayedRef.current = true;
    resetDemoState();
  };

  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    resetForLanguageRef.current();
  }, [lang]);

  const onTextChange = (value: string) => {
    if (autoRunningRef.current) return;
    cancelPendingAuto();
    setText(value);
    if (phaseRef.current === 'listening' || phaseRef.current === 'sending') return;
    changePhase('idle');
    setImeModeKey('voice');
    setHintKey('edit');
  };

  const onTextKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (autoRunningRef.current) return;
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      send();
    }
  };

  return (
    <form
      className="stage"
      id="demo"
      data-phase={phase}
      aria-busy={autoRunning}
      aria-label={demo.formAria}
      noValidate
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="desk">
        <div className="phone">
          <div className="phone__screen">
            <div className="phone__status">
              <span>{demo.clock}</span>
              <span className="phone__island" aria-hidden="true" />
              <span className="phone__icons" aria-hidden="true">
                <svg viewBox="0 0 18 12" fill="currentColor">
                  <rect x="0" y="7" width="3" height="5" rx=".6" />
                  <rect x="4.5" y="5" width="3" height="7" rx=".6" />
                  <rect x="9" y="2.5" width="3" height="9.5" rx=".6" />
                  <rect x="13.5" y="0" width="3" height="12" rx=".6" opacity=".4" />
                </svg>
                <svg viewBox="0 0 24 12" fill="none" stroke="currentColor" strokeWidth="1.2">
                  <rect x=".8" y="1" width="19" height="10" rx="3" />
                  <rect
                    x="2.4"
                    y="2.6"
                    width="13"
                    height="6.8"
                    rx="1.6"
                    fill="currentColor"
                    stroke="none"
                  />
                  <path d="M21.4 4.2v3.6" strokeLinecap="round" />
                </svg>
              </span>
            </div>
            <div className="phone__browser">
              <svg
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <rect x="2.2" y="5.2" width="7.6" height="5.3" rx="1.4" />
                <path d="M4 5V3.8a2 2 0 0 1 4 0V5" />
              </svg>
              <b>{demo.browserTitle}</b>
              <span>{demo.connected}</span>
            </div>
            <div className="phone__appbar">
              <span className="phone__logo">{demo.phoneLogo}</span>
              <span className="phone__target">
                <i aria-hidden="true" /> {demo.target}
              </span>
            </div>
            <div
              ref={historyRef}
              className="phone__history"
              role="log"
              aria-live="polite"
              aria-label={demo.chatLogAria}
            >
              <div className="phone__chat">
                {history.map((item) => (
                  <div key={item.id} className="phone__bubble">
                    {item.initial ? demo.initialBubble : item.text}
                    {item.delivered ? <small>{demo.delivered}</small> : null}
                  </div>
                ))}
              </div>
            </div>
          <div className="phone__composer">
            <label className="sr-only" htmlFor="phoneText">
              {demo.textareaLabel}
            </label>
            <textarea
              id="phoneText"
              className="phone__text"
              rows={3}
              spellCheck={false}
              value={text}
              onChange={(event) => onTextChange(event.target.value)}
              onKeyDown={onTextKeyDown}
            />
            <div className="phone__composer-foot">
              <span className="phone__count">
                <span id="phoneCount">{countChars(text)}</span> {demo.charUnit}
              </span>
              <button
                type="button"
                className="phone__send"
                id="sendBtn"
                disabled={sending || autoRunning}
                onClick={send}
              >
                <span id="sendLabel">{sending ? demo.sending : demo.send}</span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h13M12.5 6l6 6-6 6" />
                </svg>
              </button>
            </div>
          </div>
          <div className="phone__ime" role="group" aria-label={demo.micGroupAria}>
            <div className="phone__ime-head">
              <span>{demo.inputMethodLabel}</span>
              <span className="phone__ime-mode" id="imeMode">
                {demo.modes[imeModeKey]}
              </span>
            </div>
            <div className="phone__ime-body">
              <div className="imewave" id="imeWave" aria-hidden="true">
                {WAVE_BARS.map((index) => (
                  <i key={index} style={{ '--i': index } as CSSProperties} />
                ))}
              </div>
              <button
                ref={imeMicRef}
                type="button"
                className="imemic"
                id="imeMic"
                aria-label={demo.micAria}
                onClick={listen}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="9" y="3.5" width="6" height="11" rx="3" />
                  <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
                </svg>
              </button>
            </div>
            <p
              className="phone__ime-hint"
              id="imeHint"
              role="status"
              aria-live="polite"
            >
              {hintKey ? demo.hints[hintKey] : ''}
            </p>
          </div>
            <div className="phone__home" aria-hidden="true" />
          </div>
        </div>

        <span className="desk__link" aria-hidden="true">
          <i /> {demo.deskLink}
        </span>

        <div
          ref={termPanelRef}
          className="term"
          id="termPanel"
          role="group"
          aria-label={demo.terminalAria}
        >
          <div className="term__bar">
            <span className="term__dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="term__tab">
              <ClaudeLogo />
              Claude Code
            </span>
            <span className="term__host">
              <i aria-hidden="true" /> Mac mini
            </span>
          </div>
          <div className="term__body">
            <div className="cc-head">
              <ClaudeLogo className="cc-logo" />
              <div className="cc-meta">
                <p className="cc-name">Claude Code</p>
                <p>~/projects/site</p>
              </div>
            </div>
            <div className="cc-transcript">
              <p className="cc-line cc-line--user">
                <span className="sig">&gt;</span>
                <span>{demo.transcriptAsk}</span>
              </p>
              <p className="cc-line cc-line--tool">
                <span className="sig">⏺</span>
                <span>
                  <span className="tool">Read(src/app/page.tsx)</span>
                </span>
              </p>
              <p className="cc-line cc-line--dim">⎿ Read 48 lines</p>
            </div>
            <div className="cc-inputbox">
              <span className="cc-chev" aria-hidden="true">
                ❯
              </span>
              <p className="cc-input">
                {terminalText === null ? (
                  <span id="termText" className="is-placeholder">
                    Try &quot;fix typecheck errors&quot;
                  </span>
                ) : (
                  <span id="termText">{terminalText}</span>
                )}
                <i className="cc-caret" aria-hidden="true" />
              </p>
            </div>
            <div className="cc-foot">
              <span>? for shortcuts</span>
              <span>~/projects/site</span>
            </div>
          </div>
        </div>
        {phase === 'sent' && !autoRunning ? (
          <button type="button" className="desk__replay" id="retryBtn" onClick={retry}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16M4 20v-4h4" />
            </svg>
            {demo.retry}
          </button>
        ) : null}
      </div>
    </form>
  );
});
