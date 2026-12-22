import { useRef } from 'react';

import { useI18n } from '../i18n/hooks';
import { AuroraCanvas } from './AuroraCanvas';
import { DemoStage } from './DemoStage';

export function Hero() {
  const heroRef = useRef<HTMLElement>(null);
  const { copy } = useI18n();

  return (
    <section className="hero" ref={heroRef} aria-labelledby="w-title">
      <AuroraCanvas heroRef={heroRef} />
      <div className="hero__spot" aria-hidden="true" />
      <div className="wrap">
        <div className="hero__grid">
          <div className="hero__copy">
            <h1 id="w-title">
              {copy.hero.titleLine1}
              <br />
              <span className="glow">{copy.hero.titleGlow}</span>
              {copy.hero.titleLine2}
            </h1>
            <p className="hero__lead">
              {copy.hero.leadBefore}
              <b>{copy.hero.leadStrong}</b>
              {copy.hero.leadAfter}
            </p>
          </div>
          <DemoStage />
        </div>
      </div>
    </section>
  );
}
