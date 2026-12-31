import { useEffect, useRef, useState } from 'react';

import { useI18n } from '../i18n/hooks';
import { siteAssetUrl, siteRootPrefix } from '../lib/sitePaths';

type HeroState = 'loading' | 'ready' | 'error';

// Wait briefly before showing the loading overlay so fast reloads go straight
// from the static poster to the live film. Once shown, keep it up long enough
// for the fade-in to read as an intentional transition.
const LOADING_DELAY_MS = 320;
const LOADING_MIN_VISIBLE_MS = 600;

export function HeroFilm() {
  const { lang, copy } = useI18n();
  const [state, setState] = useState<HeroState>('loading');
  const [showLoading, setShowLoading] = useState(false);
  const [hideLoading, setHideLoading] = useState(false);
  const shownAtRef = useRef<number | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { source?: string; type?: string } | null;
      if (!data || data.source !== 'cursordrop-hero') return;
      if (data.type === 'hero-ready') {
        setState('ready');
      } else if (data.type === 'hero-error') {
        if (shownAtRef.current === null) shownAtRef.current = performance.now();
        setState('error');
        setShowLoading(true);
        setHideLoading(false);
      }
    };
    window.addEventListener('message', onMessage);

    const section = sectionRef.current;
    let observer: IntersectionObserver | null = null;
    const post = (type: 'hero-play' | 'hero-pause') => {
      frameRef.current?.contentWindow?.postMessage({ source: 'cursordrop-site', type }, '*');
    };
    if (section && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) post(entry.isIntersecting ? 'hero-play' : 'hero-pause');
        },
        { threshold: 0.08 },
      );
      observer.observe(section);
    }
    const onVisibility = () => post(document.hidden ? 'hero-pause' : 'hero-play');
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (state !== 'loading') return undefined;
    const timer = window.setTimeout(() => {
      shownAtRef.current = performance.now();
      setShowLoading(true);
    }, LOADING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    if (state !== 'ready' || !showLoading) return undefined;
    const elapsed = performance.now() - (shownAtRef.current ?? performance.now());
    const remaining = Math.max(0, LOADING_MIN_VISIBLE_MS - elapsed);
    const timer = window.setTimeout(() => setHideLoading(true), remaining);
    return () => window.clearTimeout(timer);
  }, [state, showLoading]);

  const heroSrc = `${siteRootPrefix(lang)}hero.html?embed=1&lang=${lang}`;
  const posterSrc = siteAssetUrl('media/hero-poster.webp', lang);
  const title = `${copy.home.hero.line1}${copy.home.hero.line2Before}${copy.home.hero.line2Hl}${copy.home.hero.line2After}`;
  const loadingVisible = showLoading && !hideLoading;

  return (
    <section className="hero-film" id="top" ref={sectionRef} aria-label={copy.ui.heroAria}>
      <h1 className="sr-only">{title}</h1>
      <p className="sr-only">{copy.home.hero.sub}</p>
      <img
        className={`hero-poster${loadingVisible ? ' is-visible' : ''}`}
        src={posterSrc}
        width="1920"
        height="1080"
        alt=""
        fetchPriority="high"
        decoding="async"
      />
      <iframe
        ref={frameRef}
        className={`hero-frame${state === 'ready' ? ' is-ready' : ''}`}
        src={heroSrc}
        title={copy.ui.heroAria}
        tabIndex={-1}
        loading="eager"
      />
      <div
        className={`hero-loading${loadingVisible ? ' is-visible' : ''}`}
        aria-hidden={!loadingVisible}
      >
        {state === 'error' ? (
          <p className="hero-error" role="status">{copy.ui.heroError}</p>
        ) : (
          <div className="hero-loading-inner">
            <p className="hero-loading-slogan" aria-hidden="true">
              <span>{copy.home.hero.line1}</span>
              <span>{copy.home.hero.line2Before}<em>{copy.home.hero.line2Hl}</em>{copy.home.hero.line2After}</span>
            </p>
            <div className="hero-ink" aria-hidden="true">
              <span className="hero-ink-drop" />
              <span className="hero-ink-ripple" />
              <span className="hero-ink-caret" />
            </div>
            <p className="hero-loading-line" role="status">{copy.ui.loading}</p>
            <small>{copy.ui.loadingSub}</small>
          </div>
        )}
      </div>
      <div className="hero-static">
        <strong>{title}</strong>
        <p>{copy.home.hero.sub}</p>
      </div>
      <div className="hero-scroll" aria-hidden="true">
        <span className="scroll-mouse"><i /></span>
        <span>{copy.ui.scrollHint}</span>
      </div>
    </section>
  );
}
