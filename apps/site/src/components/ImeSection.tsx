import { useEffect, useRef, useState } from 'react';

import { useI18n } from '../i18n/hooks';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';

export function ImeSection() {
  const { copy } = useI18n();
  const ime = copy.ime;
  const examples = ime.examples;
  const [selected, setSelected] = useState(0);
  const [swapping, setSwapping] = useState(false);
  const timerRef = useRef<number | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const example = examples[selected] ?? examples[0];

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const selectExample = (index: number) => {
    if (!examples[index]) return;
    if (index === selected) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        setSwapping(false);
      }
      return;
    }
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setSwapping(true);
    timerRef.current = window.setTimeout(
      () => {
        timerRef.current = null;
        setSelected(index);
        setSwapping(false);
      },
      reducedMotion ? 0 : 140,
    );
  };

  return (
    <section className="ime" id="ime" aria-labelledby="w-ime">
      <div className="wrap">
        <div className="sec-head">
          <h2 id="w-ime">
            {ime.titleLine1}
            <br />
            {ime.titleLine2}
          </h2>
          <p>
            {ime.leadBefore}
            <b>{ime.leadStrong}</b>
            {ime.leadAfter}
          </p>
        </div>
        <div className="ime__panel">
          <div className="ime__top">
            <div className="ime__tabs" role="group" aria-label={ime.tabsAria}>
              {examples.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  className="ime__tab"
                  data-ime={index}
                  aria-pressed={index === selected}
                  onClick={() => selectExample(index)}
                >
                  {item.tab}
                </button>
              ))}
            </div>
            <span className="ime__via">
              <i aria-hidden="true" />
              {ime.via}
            </span>
          </div>
          <div className={`ime__body${swapping ? ' is-swapping' : ''}`} id="imeBody">
            <div className="ime__col ime__col--raw">
              <div className="ime__label">
                <span>{ime.rawLabel}</span>
                <em>{ime.rawMeta}</em>
              </div>
              <p className="ime__raw" id="imeRaw">
                {example?.raw}
              </p>
            </div>
            <div className="ime__col">
              <div className="ime__label">
                <span>{ime.cleanLabel}</span>
                <em>{ime.cleanMeta}</em>
              </div>
              <p className="ime__clean" id="imeClean">
                {example?.cleanBefore}
                <mark>{example?.cleanMark}</mark>
                {example?.cleanAfter}
              </p>
            </div>
          </div>
          <div className="ime__foot">
            <span>
              <b>{ime.footStrong}</b>
              {ime.footRest}
            </span>
            <span>{ime.footEnd}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
