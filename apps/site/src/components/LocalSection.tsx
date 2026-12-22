import { useI18n } from '../i18n/hooks';

export function LocalSection() {
  const { copy } = useI18n();
  const t = copy.local;

  return (
    <section className="local" id="local" aria-labelledby="w-local">
      <div className="wrap local__grid">
        <div>
          <h2 id="w-local">
            {t.titleLine1}
            <br />
            {t.titleLine2}
          </h2>
          <p className="local__lead">{t.lead}</p>
          <ul className="local__facts">
            {t.facts.map(([title, detail]) => (
              <li key={title}>
                <b>{title}</b>
                <span>{detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="orbit" role="img" aria-label={t.orbitAria}>
          <span className="orbit__ring orbit__ring--1" aria-hidden="true" />
          <span className="orbit__ring orbit__ring--2" aria-hidden="true" />
          <span className="orbit__ring orbit__ring--3" aria-hidden="true" />
          <span className="orbit__ticks" aria-hidden="true" />
          <div className="orbit__core">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="10" width="14" height="10" rx="2.5" />
              <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
              <path d="M12 14v2.5" />
            </svg>
            <div>
              <span>{t.sameWifi}</span>
              <small>{t.localOnly}</small>
            </div>
          </div>
          <span className="orbit__node orbit__node--phone">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="7" y="3" width="10" height="18" rx="2.6" />
              <path d="M10.5 6.5h3" />
            </svg>
            {t.nodePhone}
          </span>
          <span className="orbit__node orbit__node--mac">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="5" width="16" height="11" rx="2" />
              <path d="M9 20h6M12 16v4" />
            </svg>
            {t.nodeMac}
          </span>
          <span className="orbit__cloud">
            {t.cloud}
            <span className="orbit__cloud-cross">{t.cloudCross}</span>
          </span>
        </div>
      </div>
    </section>
  );
}
