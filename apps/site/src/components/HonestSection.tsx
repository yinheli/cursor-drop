import { useI18n } from '../i18n/hooks';

export function HonestSection() {
  const { copy } = useI18n();
  const t = copy.honest;

  return (
    <section className="honest" id="honest" aria-labelledby="w-honest">
      <div className="wrap honest__grid">
        <div>
          <h2 id="w-honest">
            {t.titleLine1}
            <br />
            {t.titleLine2}
          </h2>
          <p className="honest__lead">{t.lead}</p>
        </div>
        <div className="statuslog" role="group" aria-label={t.rowsAria}>
          {t.rows.map((row) => (
            <div key={row.title} className={`statusrow statusrow--${row.tone}`}>
              <span className="statusrow__mark" aria-hidden="true">
                {row.mark}
              </span>
              <div>
                <b>{row.title}</b>
                <em>{row.detail}</em>
              </div>
              <span className="statusrow__tag">{row.tag}</span>
            </div>
          ))}
        </div>
        <ul className="honest__notes">
          {t.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
