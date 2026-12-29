import { useEffect, useRef, useState } from 'react';

import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { siteContent } from '../content';
import { useI18n, usePageMeta } from '../i18n/hooks';
import { formatMessage } from '../i18n/messages';
import { countChars } from '../lib/charCount';
import { copyText, selectElementText } from '../lib/clipboard';
import { getShortThemePrompt, themePromptRawUrl } from '../lib/sitePrompt';

type CopyState = 'idle' | 'ok' | 'fail';

export function PromptPage() {
  const { lang, copy } = useI18n();
  const t = copy.promptPage;
  usePageMeta(copy.meta.promptTitle, copy.meta.promptDescription, lang, 'prompt');

  const { schemaRows } = siteContent;
  const prompt = getShortThemePrompt(lang);
  const rawUrl = themePromptRawUrl();
  const count = countChars(prompt).toLocaleString('en-US');
  const promptRef = useRef<HTMLPreElement>(null);
  const timerRef = useRef<number | null>(null);
  const [copyState, setCopyState] = useState<CopyState>('idle');

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.reveal'));
    if (!reduced && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add('is-in');
            io.unobserve(entry.target);
          }
        },
        { rootMargin: '0px 0px -7% 0px', threshold: 0.06 },
      );
      els.forEach((el) => io.observe(el));
      return () => io.disconnect();
    }
    els.forEach((el) => el.classList.add('is-in'));
    return undefined;
  }, []);

  const copyPrompt = async () => {
    const ok = await copyText(prompt);
    setCopyState(ok ? 'ok' : 'fail');
    if (!ok) selectElementText(promptRef.current);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopyState('idle');
    }, 2600);
  };

  const copyLabel = copyState === 'ok' ? t.copied : copyState === 'fail' ? t.copyFailed : t.copy;
  const status = copyState === 'ok' ? formatMessage(t.copyOk, { count }) : copyState === 'fail' ? t.copyFail : '';

  return (
    <>
      <a className="skip" href="#main">{copy.common.skipToMain}</a>
      <SiteHeader page="prompt" />
      <main id="main" className="prompt-main" tabIndex={-1}>
        <div className="paper prompt-paper">
          <section className="prompt-hero wrap" aria-labelledby="prompt-title">
            <div className="prompt-hero-copy reveal">
              <h1 id="prompt-title">
                {t.heroTitleBefore}
                <br />
                <em>{t.heroTitleGlow}</em>
              </h1>
              <p className="lead">{t.lede}</p>
              <div className="prompt-actions">
                <button type="button" className="btn btn-dark" onClick={copyPrompt} aria-describedby="copy-status">
                  {copyLabel}
                </button>
                <a className="text-link" href={rawUrl} target="_blank" rel="noreferrer">{t.rawLink} ↗</a>
              </div>
              <p className="prompt-status" id="copy-status" role="status" aria-live="polite">{status}</p>
              <p className="prompt-facts">{formatMessage(t.facts, { count })}</p>
            </div>
            <aside className="prompt-slip reveal reveal--right" aria-label={t.cardTitle}>
              <div className="prompt-slip-head"><span>{t.cardHead}</span><span>{t.cardBadge}</span></div>
              <pre ref={promptRef}>{prompt}</pre>
            </aside>
          </section>

          <section className="manifest-ref" id="manifest-ref" aria-labelledby="manifest-title">
            <div className="wrap">
              <div className="manifest-head reveal">
                <h2 className="display" id="manifest-title">{t.manifestTitle}</h2>
                <p className="lead" dangerouslySetInnerHTML={{ __html: t.manifestLead }} />
              </div>
              <div className="ref-table-wrap reveal" role="region" aria-label={t.tableAria} tabIndex={0}>
                <table className="ref-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.colField}</th>
                      <th scope="col">{t.colRequired}</th>
                      <th scope="col">{t.colConstraint}</th>
                      <th scope="col">{t.colNote}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schemaRows.map((row) => (
                      <tr key={row.name}>
                        <td><code>{row.name}</code></td>
                        <td>{row.required ? t.yes : t.no}</td>
                        <td>{row.constraint[lang]}</td>
                        <td>{row.note[lang]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter page="prompt" />
    </>
  );
}
