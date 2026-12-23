import { useEffect, useRef, useState } from 'react';
import { siteContent } from '../content';

import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { useI18n, usePageMeta } from '../i18n/hooks';
import { formatMessage } from '../i18n/messages';
import { copyText } from '../lib/clipboard';
import { getShortThemePrompt, themePromptRawUrl } from '../lib/sitePrompt';

type CopyState = 'idle' | 'ok' | 'fail';

export function PromptPage() {
  const { lang, copy } = useI18n();
  const t = copy.prompt;
  usePageMeta(copy.meta.promptTitle, copy.meta.promptDescription, lang, 'prompt');

  const { schemaRows } = siteContent;
  const prompt = getShortThemePrompt(lang);
  const rawUrl = themePromptRawUrl();
  const countLabel = Array.from(prompt).length.toLocaleString('en-US');

  const [copyState, setCopyState] = useState<CopyState>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const copyPrompt = async () => {
    const copied = await copyText(prompt);
    setCopyState(copied ? 'ok' : 'fail');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopyState('idle');
    }, 2600);
  };

  const copyLabel = copyState === 'ok' ? t.copied : copyState === 'fail' ? t.copyFailed : t.copy;
  const copyStatus =
    copyState === 'ok'
      ? formatMessage(t.copyOk, { count: countLabel })
      : copyState === 'fail'
        ? t.copyFail
        : '';

  return (
    <>
      <a className="skip-link" href="#main">
        {copy.common.skipToMain}
      </a>
      <SiteHeader variant="prompt" />
      <main id="main" tabIndex={-1}>
        <section className="prompt-hero" aria-labelledby="prompt-hero-title">
          <div className="wrap prompt-hero-grid">
            <div className="prompt-hero-copy">
              <h1 id="prompt-hero-title" className="prompt-title">
                {t.heroTitleBefore}
                <br />
                <span className="glow">{t.heroTitleGlow}</span>
              </h1>
              <p className="prompt-lede">{t.lede}</p>
              <div className="prompt-actions">
                <button type="button" className="btn btn--glow" onClick={copyPrompt}>
                  {copyLabel}
                </button>
                <a className="btn btn--line" href={rawUrl} target="_blank" rel="noreferrer">
                  {t.rawLink} <span aria-hidden="true">↗</span>
                </a>
              </div>
              <p className="action-status" id="copy-status" role="status" aria-live="polite">
                {copyStatus}
              </p>
              <p className="prompt-facts">{formatMessage(t.facts, { count: countLabel })}</p>
            </div>
            <aside className="prompt-shortcard" aria-label={t.cardTitle}>
              <div className="specimen-head">
                <span>{t.cardHead}</span>
                <span>{t.cardBadge}</span>
              </div>
              <pre>{prompt}</pre>
            </aside>
          </div>
        </section>

        <section id="manifest-ref" className="manifest-ref" aria-labelledby="manifest-ref-title">
          <div className="wrap">
            <div className="sec-head">
              <h2 id="manifest-ref-title">{t.manifestTitle}</h2>
              <p dangerouslySetInnerHTML={{ __html: t.manifestLead }} />
            </div>
            <div className="ref-table-wrap" role="region" aria-label={t.tableAria}>
              <table className="ref-table" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">{t.colField}</th>
                    <th role="columnheader" scope="col">{t.colRequired}</th>
                    <th role="columnheader" scope="col">{t.colConstraint}</th>
                    <th role="columnheader" scope="col">{t.colNote}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {schemaRows.map((row) => (
                    <tr key={row.name} role="row">
                      <td role="cell" data-label={t.colField}>
                        <code>{row.name}</code>
                      </td>
                      <td role="cell" data-label={t.colRequired}>
                        {row.required ? t.yes : t.no}
                      </td>
                      <td role="cell" data-label={t.colConstraint} className="ref-constraint">
                        {row.constraint[lang]}
                      </td>
                      <td role="cell" data-label={t.colNote}>
                        {row.note[lang]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter variant="prompt" />
    </>
  );
}
