import { useEffect, useRef, useState } from 'react';

import { HeroFilm } from '../components/HeroFilm';
import { PhoneFrame } from '../components/PhoneFrame';
import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { Tilt } from '../components/Tilt';
import { siteContent } from '../content';
import { SITE } from '../data/site';
import { detectNavigatorOs, osNoteText, type OsKind } from '../lib/os';
import { useI18n, usePageMeta } from '../i18n/hooks';
import { formatMessage } from '../i18n/messages';
import { siteAssetUrl, sitePagePath, siteRootPrefix } from '../lib/sitePaths';

function lines(text: string) {
  return text.split('\n').map((line, i) => (
    <span key={i}>{line}</span>
  ));
}

const FAQ_VISIBLE_COUNT = 6;

function SectionPoints({
  items,
  variant = '',
}: {
  items: readonly { title: string; body: string }[];
  variant?: string;
}) {
  return (
    <dl className={`points${variant ? ` ${variant}` : ''}`}>
      {items.map((item) => (
        <div className="point" key={item.title}>
          <dt>{item.title}</dt>
          <dd>{item.body}</dd>
        </div>
      ))}
    </dl>
  );
}

function ThemesReel() {
  const { lang, copy } = useI18n();
  const root = siteRootPrefix(lang);
  const reelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reel = reelRef.current;
    if (!reel) return;
    let down = false;
    let startX = 0;
    let startLeft = 0;
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      down = true;
      startX = event.clientX;
      startLeft = reel.scrollLeft;
      reel.classList.add('is-dragging');
      try { reel.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    };
    const onMove = (event: PointerEvent) => {
      if (!down) return;
      const dx = event.clientX - startX;
      reel.scrollLeft = startLeft - dx;
    };
    const onEnd = () => {
      down = false;
      reel.classList.remove('is-dragging');
    };
    reel.addEventListener('pointerdown', onDown);
    reel.addEventListener('pointermove', onMove);
    reel.addEventListener('pointerup', onEnd);
    reel.addEventListener('pointercancel', onEnd);
    return () => {
      reel.removeEventListener('pointerdown', onDown);
      reel.removeEventListener('pointermove', onMove);
      reel.removeEventListener('pointerup', onEnd);
      reel.removeEventListener('pointercancel', onEnd);
    };
  }, []);

  return (
    <div className="themes" id="themes">
      <div className="wrap themes-head reveal">
        <p className="themes-lead">
          {copy.home.stay.themesIntroBefore}<b>{copy.home.stay.themesNames}</b>{copy.home.stay.themesIntroAfter}
        </p>
        <div className="themes-aside">
          <p>{copy.home.stay.themesBody}</p>
          <a className="text-link" href={`${root}${sitePagePath('prompt', lang)}`}>{copy.ui.themePromptLink}</a>
        </div>
      </div>
      <div
        className="theme-reel"
        ref={reelRef}
        role="region"
        aria-label={copy.ui.themeReelAria}
        tabIndex={0}
      >
        {siteContent.themes.map((theme, i) => (
          <figure className="theme-shot reveal" style={{ transitionDelay: `${i * 70}ms` }} key={theme.id}>
            <PhoneFrame
              src={siteAssetUrl(theme.previewUrl, lang)}
              alt={formatMessage(copy.ui.themeAlt, {
                name: theme.name[lang],
                description: theme.description[lang],
              })}
              className="theme-phone"
              width={theme.previewWidth}
              height={theme.previewHeight}
            />
            <figcaption>
              <b>{theme.name[lang]}</b>
              <span>{theme.name[lang === 'zh' ? 'en' : 'zh']}</span>
              {theme.isDefault ? <em className="badge">{copy.ui.defaultBadge}</em> : null}
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="wrap themes-foot">
        <code>themes/my-theme/</code>
        <span>{copy.home.stay.customCode}</span>
      </div>
    </div>
  );
}

export function HomePage() {
  const { lang, copy } = useI18n();
  const h = copy.home;
  const [os, setOs] = useState<OsKind>('other');
  const [faqExpanded, setFaqExpanded] = useState(false);
  const still = (name: string) => siteAssetUrl(`media/stills/${name}.${lang}.webp`, lang);
  const diagram = siteAssetUrl(`media/diagrams/hardware-float-light.${lang}.svg`, lang);
  const mobileDiagram = siteAssetUrl(`media/diagrams/hardware-mobile-light.${lang}.svg`, lang);
  usePageMeta(copy.meta.homeTitle, copy.meta.homeDescription, lang, 'home');

  useEffect(() => {
    const osTimer = window.setTimeout(() => setOs(detectNavigatorOs()), 0);
    return () => window.clearTimeout(osTimer);
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.reveal, .interlude'));
    if (!reduced && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add('is-in');
            io.unobserve(entry.target);
          }
        },
        { rootMargin: '0px 0px -7% 0px', threshold: 0.06 },
      );
      els.forEach((el) => io.observe(el));
      return () => io.disconnect();
    }
    els.forEach((el) => el.classList.add('is-in'));
    return undefined;
  }, []);

  return (
    <>
      <a className="skip" href="#main">{copy.common.skipToMain}</a>
      <SiteHeader page="home" />
      <main id="main" tabIndex={-1}>
        <HeroFilm key={lang} />

        <div className="paper">
          <section className="intro-line">
            <div className="wrap reveal">
              <p>{h.hero.sub}</p>
            </div>
          </section>

          <section className="chapter calc" id="calc" aria-labelledby="calc-title">
            <div className="wrap calc-layout">
              <div className="calc-copy reveal">
                <h2 className="display" id="calc-title">
                  <span>{h.calc.line1}</span>
                  <span>{h.calc.line2Before}<em>{h.calc.price}</em>{h.calc.line2After}</span>
                </h2>
                <div className="calc-prose">
                  <p>{h.calc.body1}</p>
                  <p>{h.calc.body2}</p>
                </div>
                <p className="calc-close">{h.calc.close}</p>
              </div>
              <Tilt className="calc-tilt reveal reveal--right" max={3.5}>
                <figure className="calc-figure">
                  <picture>
                    <source media="(max-width: 760px)" srcSet={mobileDiagram} />
                    <img src={diagram} width="1200" height="720" alt={h.calc.diagramAlt} loading="lazy" decoding="async" />
                  </picture>
                </figure>
              </Tilt>
            </div>
          </section>

          <section className="interlude" aria-labelledby="interlude-title">
            <div className="wrap interlude-inner">
              <h2 className="interlude-title" id="interlude-title">
                {h.bigtype.h2.split('\n').map((line, i) => (
                  <span className="line-mask" key={line}>
                    <span className={`line${i === 1 ? ' is-outline' : ''}`} style={{ transitionDelay: `${i * 110}ms` }}>
                      {line}
                    </span>
                  </span>
                ))}
              </h2>
              <p className="interlude-sub reveal">{h.bigtype.sub}</p>
            </div>
          </section>

          <section className="chapter feature drop" id="features" aria-labelledby="drop-title">
            <div className="wrap split split--drop">
              <div className="copy reveal">
                <h2 className="display" id="drop-title">{h.drop.h2}</h2>
                <p className="lead">{h.drop.lead}</p>
                <SectionPoints items={h.drop.details} />
              </div>
              <PhoneFrame src={still('history')} alt={h.drop.alt} className="artifact artifact--drop reveal reveal--right" />
            </div>
          </section>

          <section className="chapter feature pad" id="trackpad" aria-labelledby="pad-title">
            <div className="wrap split split--pad">
              <PhoneFrame src={still('control')} alt={h.pad.alt} className="artifact artifact--pad reveal" />
              <div className="copy reveal">
                <h2 className="display" id="pad-title">{lines(h.pad.h2)}</h2>
                <p className="lead">{h.pad.lead}</p>
                <SectionPoints items={h.pad.details} variant="points--grid" />
              </div>
            </div>
          </section>

          <section className="chapter keys" id="keys" aria-labelledby="keys-title">
            <div className="wrap keys-top">
              <h2 className="display reveal" id="keys-title">{lines(h.keys.h2)}</h2>
              <p className="lead reveal">{h.keys.lead}</p>
            </div>
            <Tilt className="keys-tilt reveal" max={2.2}>
              <figure className="quick-stage" role="img" aria-label={h.keys.alt}>
                <div className="quick-stage-inner" aria-hidden="true">
                  <div className="quick-head">
                    <span className="quick-kicker">{h.keys.quick.label}</span>
                  </div>
                  <div className="quick-body">
                    <div className="quick-groups">
                      <div className="quick-group">
                        <div className="quick-group-head">
                          <span className="quick-label">{h.keys.quick.keysLabel}</span>
                          <span className="quick-hint">{h.keys.quick.keysHint}</span>
                        </div>
                        <div className="quick-keys">
                          {['Esc', 'Tab', '↵', '⌥↵', '⌘N'].map((key) => (
                            <span className="quick-key" key={key}>{key}</span>
                          ))}
                        </div>
                      </div>
                      <div className="quick-group">
                        <div className="quick-group-head">
                          <span className="quick-label">{h.keys.quick.phrasesLabel}</span>
                          <span className="quick-hint">{h.keys.quick.phrasesHint}<span className="quick-arrow">→</span></span>
                        </div>
                        <div className="quick-phrases">
                          {h.keys.quick.phrases.map((phrase) => (
                            <span className="quick-phrase" key={phrase}>{phrase}</span>
                          ))}
                          <span className="quick-edit">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4.5 19.5l4.2-1 9.2-9.2-3.2-3.2-9.2 9.2z" />
                              <path d="M12.8 7.9l3.2 3.2" />
                            </svg>
                            {h.keys.quick.edit}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="quick-composer-block">
                      <span className="quick-label">{h.keys.quick.composerLabel}</span>
                      <div className="quick-composer">
                        <div className="quick-target"><span aria-hidden="true">→</span> Claude Code</div>
                        <p className="quick-draft">
                          {h.keys.quick.draft}
                          <span className="quick-caret" />
                        </p>
                        <div className="quick-composer-foot">
                          <span className="quick-suffix">
                            <b>{h.keys.quick.suffixNone}</b>
                            <span>↵</span>
                            <span>⌥↵</span>
                          </span>
                          <span className="quick-send">→</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </figure>
            </Tilt>
            <div className="wrap keys-bottom reveal">
              <SectionPoints items={h.keys.details} variant="points--three" />
            </div>
          </section>

          <section className="chapter feature agents" id="agents" aria-labelledby="agents-title">
            <div className="wrap split split--agents">
              <div className="copy reveal">
                <h2 className="display" id="agents-title">{lines(h.agents.h2)}</h2>
                <p className="lead">{h.agents.lead}</p>
                <SectionPoints items={h.agents.details} />
                <p className="feature-note">{h.agents.note}</p>
              </div>
              <PhoneFrame src={still('agents')} alt={h.agents.alt} className="artifact artifact--agents reveal reveal--right" />
            </div>
          </section>

          <section className="chapter feature windows" id="windows" aria-labelledby="windows-title">
            <div className="wrap split split--windows">
              <div className="copy reveal">
                <h2 className="display" id="windows-title">{lines(h.windows.h2)}</h2>
                <p className="lead">{h.windows.lead}</p>
                <SectionPoints items={h.windows.details} />
                <p className="feature-note">{h.windows.note}</p>
              </div>
              <PhoneFrame src={still('windows')} alt={h.windows.alt} className="artifact artifact--windows reveal reveal--right" />
            </div>
          </section>

          <section className="chapter stay" id="stay" aria-labelledby="stay-title">
            <div className="wrap split split--stay">
              <PhoneFrame src={still('history')} alt={h.stay.historyAlt} className="artifact artifact--stay reveal" />
              <div className="copy reveal">
                <h2 className="display" id="stay-title">{lines(h.stay.h2)}</h2>
                <p className="lead">{h.stay.lead}</p>
                <SectionPoints items={h.stay.details} />
              </div>
            </div>
            <ThemesReel />
          </section>

          <section className="chapter stats" id="stats" aria-labelledby="stats-title">
            <div className="wrap stats-layout">
              <div className="stats-copy reveal">
                <h2 className="display" id="stats-title">{lines(h.stats.h2)}</h2>
                <p className="lead">{h.stats.lead}</p>
                <SectionPoints items={h.stats.details} variant="points--stack" />
              </div>
              <Tilt className="stats-tilt reveal reveal--right" max={3.2}>
                <figure className="stats-figure">
                  <img className="stats-shot" src={still('stats-full')} width="720" height="2153" alt={h.stats.alt} loading="lazy" decoding="async" />
                </figure>
              </Tilt>
            </div>
          </section>

          <section className="chapter trust" id="privacy" aria-labelledby="trust-title">
            <div className="wrap trust-layout">
              <div className="trust-head reveal">
                <h2 className="display" id="trust-title">{lines(h.trust.h2)}</h2>
                <p className="lead">{h.trust.lead}</p>
                <a className="text-link" href={SITE.repo} target="_blank" rel="noreferrer">{h.trust.link}</a>
              </div>
              <ul className="trust-list reveal">
                <li><b>{h.trust.i1a}</b> {h.trust.i1b}</li>
                <li><b>{h.trust.i2}</b></li>
                <li><b>{h.trust.i3}</b></li>
                <li><b>{h.trust.i4}</b></li>
                <li><b>{h.trust.i5a}</b> {h.trust.i5b}</li>
                <li><b>{h.trust.i6a}</b> {h.trust.i6b}</li>
              </ul>
            </div>
          </section>

          <section className="download-band" id="download" aria-label={copy.ui.downloadAria}>
            <div className="wrap">
              <h2>{h.download.h2}</h2>
              <p className="download-lead">{h.download.lead}</p>
              <div className="download-actions">
                <a className={`btn btn-dark${os === 'mac' ? ' is-rec' : ''}`} href={SITE.downloads.macos} target="_blank" rel="noreferrer">
                  {h.download.mac}
                </a>
                <a className={`btn btn-dark-ghost${os === 'windows' ? ' is-rec' : ''}`} href={SITE.downloads.windows} target="_blank" rel="noreferrer">
                  {h.download.win}
                </a>
              </div>
              <p className="download-os-note">{osNoteText(os, lang)}</p>
              <p className="download-first">{h.download.first}</p>
              <p className="download-fine">{h.download.fine}</p>
            </div>
          </section>

          <section className="chapter faq" id="faq" aria-labelledby="faq-title">
            <div className="wrap faq-layout">
              <div className="faq-head reveal">
                <h2 className="display" id="faq-title">{copy.faq.title}</h2>
                <p className="lead">{copy.faq.lead}</p>
              </div>
              <div className="faq-list reveal" id="faq-list">
                {copy.faq.items.map((item, index) => (
                  <details
                    className="faq-item"
                    key={item.q}
                    hidden={!faqExpanded && index >= FAQ_VISIBLE_COUNT}
                  >
                    <summary>{item.q}</summary>
                    <div className="faq-a"><p>{item.a}</p></div>
                  </details>
                ))}
                {copy.faq.items.length > FAQ_VISIBLE_COUNT ? (
                  <div className="faq-more">
                    <button
                      type="button"
                      className="faq-toggle"
                      aria-expanded={faqExpanded}
                      aria-controls="faq-list"
                      aria-label={formatMessage(faqExpanded ? copy.faq.less : copy.faq.more, {
                        count: copy.faq.items.length - FAQ_VISIBLE_COUNT,
                      })}
                      title={formatMessage(faqExpanded ? copy.faq.less : copy.faq.more, {
                        count: copy.faq.items.length - FAQ_VISIBLE_COUNT,
                      })}
                      onClick={() => setFaqExpanded((expanded) => !expanded)}
                    >
                      <span className="faq-chevron" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

        </div>
      </main>
      <SiteFooter page="home" />
    </>
  );
}
