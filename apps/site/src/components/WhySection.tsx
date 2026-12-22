import { useMemo, useState, type CSSProperties } from 'react';

import { useI18n } from '../i18n/hooks';
import {
  VOLUME_BAR_COUNT,
  describeVolume,
  volumeBarLevel,
  volumeBarOpacity,
} from '../lib/volume';

const BAR_INDICES = Array.from({ length: VOLUME_BAR_COUNT }, (_, index) => index);

export function WhySection() {
  const { lang, copy } = useI18n();
  const [value, setValue] = useState(12);
  const reading = useMemo(() => describeVolume(value, lang), [value, lang]);
  const why = copy.why;
  const volume = why.volume;
  const valueJoin = lang === 'zh' ? '，' : ', ';

  return (
    <section className="why" id="why" aria-labelledby="w-why">
      <div className="wrap">
        <div className="sec-head">
          <h2 id="w-why">
            {why.titleLine1}
            <br />
            {why.titleLine2}
          </h2>
          <p>
            {why.leadBefore}
            <b>{why.leadStrong}</b>
          </p>
        </div>
        <div className={`quiet${reading.loud ? ' is-loud' : ''}`} id="quietLab">
          <div className="quiet__control">
            <label className="quiet__label" htmlFor="volRange">
              {volume.label}
            </label>
            <p className="quiet__desc">{volume.desc}</p>
            <div className="quiet__readout">
              <b id="volValue">{reading.value}</b>
              <span id="volWord">{reading.word}</span>
            </div>
            <input
              className="quiet__range"
              id="volRange"
              type="range"
              min="0"
              max="100"
              value={reading.value}
              step="1"
              aria-describedby="volHint"
              aria-valuetext={`${reading.value}${valueJoin}${reading.word}`}
              style={{ '--val': `${reading.value}%` } as CSSProperties}
              onChange={(event) => setValue(Number(event.target.value))}
            />
            <span className="quiet__state" id="volState">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20 14.5A8.2 8.2 0 0 1 9.5 4 8.2 8.2 0 1 0 20 14.5z" />
              </svg>
              <span id="volStateText">{reading.state}</span>
            </span>
          </div>
          <div className="quiet__viz">
            <div className="quiet__bars" id="volBars" aria-hidden="true">
              {BAR_INDICES.map((index) => (
                <i
                  key={index}
                  style={{
                    height: `${volumeBarLevel(index, reading.value).toFixed(1)}%`,
                    opacity: volumeBarOpacity(reading.value),
                  }}
                />
              ))}
            </div>
            <div className="quiet__scale" aria-hidden="true">
              {volume.scale.map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>
            <p className="quiet__desc" id="volHint" style={{ marginTop: 12 }}>
              {volume.hint}
            </p>
          </div>
          <p className="quiet__caption">
            <b>{volume.captionStrong}</b>
            {volume.captionRest}
          </p>
        </div>
      </div>
    </section>
  );
}
