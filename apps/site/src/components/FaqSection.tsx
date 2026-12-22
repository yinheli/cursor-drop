import { useI18n } from '../i18n/hooks';

export function FaqSection() {
  const { copy } = useI18n();
  const t = copy.faq;

  return (
    <section className="faq" id="faq" aria-labelledby="w-faq">
      <div className="wrap">
        <div className="sec-head">
          <h2 id="w-faq">
            {t.titleLine1}
            <br />
            {t.titleLine2}
          </h2>
          <p>{t.lead}</p>
        </div>
        <div className="faq__list">
          {t.items.map((item) => (
            <details key={item.q} className="faq__item">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
