import { useI18n } from '../i18n/hooks';
import { ClaudeLogo } from './ClaudeLogo';

const WAVE_BARS = [0, 1, 2, 3, 4];

export function MiniSection() {
  const { copy } = useI18n();
  const t = copy.mini;

  return (
    <section className="mini" id="mini" aria-labelledby="w-mini">
      <div className="wrap mini__grid">
        <div>
          <h2 id="w-mini">
            {t.titleLine1}
            <br />
            {t.titleLine2}
          </h2>
          <p className="mini__lead">
            {t.leadBefore}
            <b>{t.leadStrong}</b>
            {t.leadAfter}
          </p>
          <ul className="mini__list">
            <li>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="9" y="3.5" width="6" height="11" rx="3" />
                <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
              </svg>
              <div>
                <b>{t.points[0]?.title}</b>
                <span>{t.points[0]?.text}</span>
              </div>
            </li>
            <li>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 6.5h16v11H4z" />
                <path d="M7.5 10.5l2.5 2.2-2.5 2.2M12.5 15h4" />
              </svg>
              <div>
                <b>{t.points[1]?.title}</b>
                <span>{t.points[1]?.text}</span>
              </div>
            </li>
            <li>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="6.5" y="2.5" width="11" height="19" rx="3" />
                <path d="M10 6h4M11 18h2" />
              </svg>
              <div>
                <b>{t.points[2]?.title}</b>
                <span>{t.points[2]?.text}</span>
              </div>
            </li>
          </ul>
        </div>
        <div className="deskart" aria-hidden="true">
          <div className="deskart__glow" />
          <div className="deskart__phone">
            <div className="deskart__phone-screen">
              <small>
                <span>{t.mock.label}</span>
                <i />
              </small>
              <p>{t.mock.inputLine}</p>
              <div className="deskart__phone-wave">
                <span>
                  {WAVE_BARS.map((index) => (
                    <i key={index} />
                  ))}
                </span>
                <em>{t.mock.waveLabel}</em>
              </div>
            </div>
          </div>
          <div className="deskart__term">
            <div className="term__bar">
              <span className="term__dots">
                <i />
                <i />
                <i />
              </span>
              <span className="term__tab">
                <ClaudeLogo />
                Claude Code
              </span>
              <span className="term__host">
                <i />
                Mac mini
              </span>
            </div>
            <div className="term__body">
              <div className="cc-head">
                <ClaudeLogo className="cc-logo" />
                <div className="cc-meta">
                  <p className="cc-name">Claude Code</p>
                  <p>~/projects/site</p>
                </div>
              </div>
              <div className="cc-transcript">
                <p className="cc-line cc-line--user">
                  <span className="sig">&gt;</span>
                  <span>{t.mock.promptLine}</span>
                </p>
                <p className="cc-line cc-line--tool">
                  <span className="sig">⏺</span>
                  <span className="tool">Read(src/app/page.tsx)</span>
                </p>
                <p className="cc-line cc-line--dim">⎿ Read 48 lines</p>
              </div>
              <div className="cc-inputbox">
                <span className="cc-chev">❯</span>
                <p className="cc-input">
                  {t.mock.inputLine}
                  <i className="cc-caret" />
                </p>
              </div>
              <div className="cc-foot">
                <span>? for shortcuts</span>
                <span>~/projects/site</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
