import { useI18n } from '../i18n/hooks';

export function FlowSection() {
  const { copy } = useI18n();
  const t = copy.flow;

  return (
    <section className="flow" id="flow" aria-labelledby="w-flow">
      <div className="wrap">
        <h2 id="w-flow">
          {t.titleLine1}
          <br />
          {t.titleLine2}
        </h2>
        <ol className="flow__list">
          <li>
            <span className="flow__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <rect x="4" y="4" width="6" height="6" rx="1" />
                <rect x="14" y="4" width="6" height="6" rx="1" />
                <rect x="4" y="14" width="6" height="6" rx="1" />
                <path d="M14 14h3v3M20 20h-3M20 14v3M14 20v-2" />
              </svg>
            </span>
            <h3>{t.steps[0]?.title}</h3>
            <p>{t.steps[0]?.text}</p>
          </li>
          <li>
            <span className="flow__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M12 3.5l7 3v5.2c0 4.2-2.8 7.3-7 8.8-4.2-1.5-7-4.6-7-8.8V6.5z" />
                <path d="M8.7 12.1l2.2 2.2 4.4-4.5" />
              </svg>
            </span>
            <h3>{t.steps[1]?.title}</h3>
            <p>{t.steps[1]?.text}</p>
          </li>
          <li>
            <span className="flow__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M5 6.5h14v11H5z" />
                <path d="M8 10.5h8M8 14h5" />
                <path d="M19.5 15.5l2.5 2.5" />
                <path d="M22 18h-4" />
              </svg>
            </span>
            <h3>{t.steps[2]?.title}</h3>
            <p>{t.steps[2]?.text}</p>
          </li>
        </ol>
        <p className="flow__foot">
          <b>{t.footStrong}</b>
          {t.footRest}
        </p>
      </div>
    </section>
  );
}
