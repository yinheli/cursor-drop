import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { SITE } from '../data/site';
import { useI18n } from '../i18n/hooks';
import { copyText, selectElementText } from '../lib/clipboard';
import { detectNavigatorOs, osNoteText, type OsKind } from '../lib/os';

type CopyState = 'idle' | 'ok' | 'fail';

const subscribeOs = () => () => {};
function clientOs(): OsKind {
  return detectNavigatorOs();
}
function serverOs(): OsKind {
  return 'other';
}

export function GetSection() {
  const { lang, copy } = useI18n();
  const t = copy.get;
  const os = useSyncExternalStore(subscribeOs, clientOs, serverOs);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const codeRef = useRef<HTMLElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const copyBrew = async () => {
    const copied = await copyText(SITE.downloads.brew);
    if (!copied) selectElementText(codeRef.current);
    setCopyState(copied ? 'ok' : 'fail');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopyState('idle');
    }, 2200);
  };

  const copyLabel = copyState === 'ok' ? t.brewCopied : copyState === 'fail' ? t.brewSelected : t.brewCopy;
  const copyMessage = copyState === 'ok' ? t.brewOk : copyState === 'fail' ? t.brewFail : '';

  return (
    <section className="get" id="get" aria-labelledby="w-get">
      <div className="wrap get__grid">
        <div>
          <h2 id="w-get">
            {t.titleLine1}
            <br />
            {t.titleLine2}
          </h2>
          <p className="get__lead">{t.lead}</p>
        </div>
        <div className="get__card" data-download data-os={os}>
          <div className="get__head">
            <span className="get__ver">
              <i aria-hidden="true" /> {t.latest}
            </span>
            <span className="get__os" id="osNote">
              {osNoteText(os, lang)}
            </span>
          </div>
          <h3>{t.cardTitle}</h3>
          <p className="get__soon">{t.soon}</p>
          <div className="dlopts">
            <div className={`dlopt${os === 'mac' ? ' is-picked' : ''}`} id="dlMac">
              <div className="dlopt__top">
                <span className="dlopt__os">macOS</span>
                <span className="dlopt__badge" id="badgeMac" hidden={os !== 'mac'}>
                  {t.macBadge}
                </span>
              </div>
              <a
                className="dlbtn"
                href={SITE.downloads.macos}
                target="_blank"
                rel="noreferrer"
                aria-label={t.macAria}
              >
                <span>{t.macDownload}</span>
                <em>.dmg</em>
              </a>
              {SITE.features.homebrew ? (
                <div className="brew">
                  <div className="brew__top">
                    <span>{t.brewTop}</span>
                    <span>macOS</span>
                  </div>
                  <div className="brew__row">
                    <code ref={codeRef} id="brewCmd">
                      {SITE.downloads.brew}
                    </code>
                    <button type="button" className="brew__copy" id="brewCopy" onClick={copyBrew}>
                      {copyLabel}
                    </button>
                  </div>
                  <p className="brew__state" id="brewState" role="status" aria-live="polite">
                    {copyMessage}
                  </p>
                </div>
              ) : null}
            </div>
            <div className={`dlopt${os === 'windows' ? ' is-picked' : ''}`} id="dlWin">
              <div className="dlopt__top">
                <span className="dlopt__os">Windows</span>
                <span className="dlopt__badge" id="badgeWin" hidden={os !== 'windows'}>
                  {t.winBadge}
                </span>
              </div>
              <a
                className="dlbtn dlbtn--win"
                href={SITE.downloads.windows}
                target="_blank"
                rel="noreferrer"
                aria-label={t.winAria}
              >
                <span>{t.winDownload}</span>
                <em>.msi</em>
              </a>
              <p className="dlopt__note">{t.winNote}</p>
            </div>
          </div>
          <a className="get__gh" href={SITE.repo} target="_blank" rel="noreferrer">
            {t.github} <span aria-hidden="true">↗</span>
          </a>
          <ul className="get__facts">
            {t.facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
