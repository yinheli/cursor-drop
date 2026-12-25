import { useI18n } from '../i18n/hooks';

const POINT_ICONS = [
  <svg key="stand" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="4.5" r="2" />
    <path d="M12 8.2v6.2M8.6 10.8l3.4-1.8 3.4 1.8M9.2 20l2.8-5.6 2.8 5.6" />
  </svg>,
  <svg key="select" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 8.5V6a1.5 1.5 0 0 1 1.5-1.5H9M15 4.5h2.5A1.5 1.5 0 0 1 19 6v2.5M19 15v2.5a1.5 1.5 0 0 1-1.5 1.5H15M9 19H6.5A1.5 1.5 0 0 1 5 17.5V15" />
    <path d="M8.5 9.5h7v5h-7z" />
  </svg>,
  <svg key="agent" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3.5" y="5" width="17" height="12" rx="2" />
    <path d="M8 20h8M12 17v3M7.5 9.5l2.5 2-2.5 2M12.5 13.5h4" />
  </svg>,
];

export function ControlSection() {
  const { copy } = useI18n();
  const t = copy.control;
  const m = t.mock;

  return (
    <section className="control" id="control" aria-labelledby="w-control">
      <div className="wrap">
        <div className="sec-head">
          <div>
            <span className="control__kicker">{t.kicker}</span>
            <h2 id="w-control">
              {t.titleLine1}
              <br />
              {t.titleLine2}
            </h2>
          </div>
          <p>
            {t.leadBefore}
            <b>{t.leadStrong}</b>
            {t.leadAfter}
          </p>
        </div>
        <div className="control__grid">
          <div className="control__visual" role="img" aria-label={m.visualAria}>
            <div className="control__desk" aria-hidden="true">
              <div className="control__desk-bar">
                <span>{m.desktopLabel}</span>
                <em>{m.desktopTitle}</em>
              </div>
              <div className="control__desk-body">
                <p className="control__desk-line">
                  <span>›</span>
                  {m.desktopLine1}
                </p>
                <p className="control__desk-sel">
                  {m.desktopLine2Before}
                  <mark>
                    {m.desktopLine2Mark}
                    <i className="control__caret" />
                  </mark>
                  {m.desktopLine2After}
                </p>
                <svg className="control__cursor" viewBox="0 0 24 24">
                  <path
                    d="M5 3.5l13.8 8.7-6.4 1.4-3.2 5.9z"
                    fill="currentColor"
                    stroke="#06100a"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                </svg>
                <p className="control__desk-hint">{m.desktopHint}</p>
              </div>
            </div>
            <div className="control__phone" aria-hidden="true">
              <div className="control__phone-head">
                <span className="control__phone-brand">{copy.common.brandPrimary}</span>
                <svg viewBox="0 0 24 24">
                  <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </div>
              <div className="control__phone-tabs">
                <span>{m.tabsHistory}</span>
                <span className="is-active">{m.tabsControl}</span>
              </div>
              <div className="control__deck">
                <div className="control__wheel">
                  <span className="control__wheel-name">{m.wheelLabel}</span>
                  <span className="control__wheel-ticks" />
                  <span className="control__wheel-anchor" />
                </div>
                <div className="control__pad">
                  <span className="control__reticle" />
                  <span className="control__pad-actions">
                    <span className="control__pad-action">
                      <svg viewBox="0 0 16 16">
                        <rect x="5.2" y="5.2" width="7" height="7.6" rx="1.4" />
                        <path d="M10.8 5.2v-.8A1.4 1.4 0 0 0 9.4 3H4.6a1.4 1.4 0 0 0-1.4 1.4v5.8a1.4 1.4 0 0 0 1.4 1.4h.6" />
                      </svg>
                    </span>
                    <span className="control__pad-action is-disabled">
                      <svg viewBox="0 0 16 16">
                        <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                      </svg>
                    </span>
                    <span className="control__pad-action">
                      <svg viewBox="0 0 16 16">
                        <rect x="4" y="3.5" width="8" height="9.5" rx="1.4" />
                        <path d="M6 3.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v.5M6 7h4M6 9.5h3" />
                      </svg>
                    </span>
                  </span>
                </div>
              </div>
              <div className="control__clicks">
                <span>{m.clickLeft}</span>
                <span>{m.clickRight}</span>
              </div>
            </div>
            <span className="control__link" aria-hidden="true">
              <i />
              {m.linkLabel}
            </span>
          </div>
          <div className="control__copy">
            <ul className="control__points" aria-label={t.pointsAria}>
              {t.points.map((point, index) => (
                <li key={point.title}>
                  {POINT_ICONS[index]}
                  <div>
                    <b>{point.title}</b>
                    <span>{point.text}</span>
                  </div>
                </li>
              ))}
            </ul>
            <ul className="control__facts">
              {t.facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
