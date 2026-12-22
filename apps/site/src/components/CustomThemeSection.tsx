import { useEffect, useRef, useState } from 'react';

import { useI18n } from '../i18n/hooks';
import { formatMessage } from '../i18n/messages';
import { copyText } from '../lib/clipboard';
import { getShortThemePrompt } from '../lib/sitePrompt';

type CopyState = 'idle' | 'ok' | 'fail';

export function CustomThemeSection() {
  const { lang, copy } = useI18n();
  const t = copy.custom;
  const prompt = getShortThemePrompt(lang);
  const countLabel = Array.from(prompt).length.toLocaleString('en-US');
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleCopy = async () => {
    const copied = await copyText(prompt);
    setCopyState(copied ? 'ok' : 'fail');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopyState('idle');
    }, 2600);
  };

  return (
    <section className="custom" id="custom" aria-labelledby="w-custom">
      <div className="wrap custom__grid">
        <div>
          <h2 id="w-custom">
            {t.titleLine1}
            <br />
            <em>{t.titleEm}</em>
            {t.titleLine2}
          </h2>
          <p className="custom__lead">
            {t.leadBefore}
            <b>{t.leadStrong}</b>
          </p>
          <ul className="custom__points">
            {t.points.map((point) => (
              <li key={point.title}>
                <b>{point.title}</b>
                <span>{point.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="promptcard">
          <div className="promptcard__bar">
            <span>
              <i aria-hidden="true" /> {t.cardTitle}
            </span>
            <span>{t.cardMeta}</span>
          </div>
          <div className="promptcard__tree" aria-hidden="true">
            <span>
              <b>my-theme/</b>
            </span>
            <span>manifest.json · index.html · preview.png · assets/</span>
          </div>
          <pre className="promptcard__text" id="themePrompt" tabIndex={0} aria-label={t.promptAria}>
            {prompt}
          </pre>
          <div className="promptcard__foot">
            <button
              type="button"
              className="btn btn--glow promptcard__copy"
              id="copyTheme"
              onClick={handleCopy}
            >
              {copyState === 'ok' ? t.copied : copyState === 'fail' ? t.copyFailed : t.copy}
            </button>
            <a className="promptcard__link" href="./prompt.html">
              {t.openPrompt} <span aria-hidden="true">↗</span>
            </a>
            <span
              className="promptcard__state"
              id="copyThemeState"
              role="status"
              aria-live="polite"
            >
              {copyState === 'ok'
                ? formatMessage(t.copyOkState, { count: countLabel })
                : copyState === 'fail'
                  ? t.copyFailState
                  : ''}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
