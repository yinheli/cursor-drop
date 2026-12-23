import { useState, type CSSProperties } from 'react';

import type { SiteTheme } from '../types';
import { getThemeDisplay } from '../data/theme-display';
import { useI18n } from '../i18n/hooks';
import { formatMessage } from '../i18n/messages';
import { siteAssetUrl } from '../lib/sitePaths';

export function ThemesSection({
  themes,
  defaultThemeId,
}: {
  themes: SiteTheme[];
  defaultThemeId: string;
}) {
  const { lang, copy } = useI18n();
  const t = copy.themes;
  const otherLang = lang === 'zh' ? 'en' : 'zh';
  const initial = themes.find((theme) => theme.id === defaultThemeId) ?? themes[0];
  const [selectedId, setSelectedId] = useState(initial?.id ?? '');
  const selected = themes.find((theme) => theme.id === selectedId) ?? initial;
  if (!selected) return null;

  const colors = getThemeDisplay(selected.id);
  const galleryStyle = {
    '--t-bg': colors.bg,
    '--t-accent': colors.accent,
  } as CSSProperties;
  const initialName = initial ? initial.name[lang] : '';

  return (
    <section className="themes" id="themes" aria-labelledby="w-themes">
      <div className="wrap">
        <div className="sec-head">
          <h2 id="w-themes">
            {t.titleLine1}
            <br />
            {t.titleLine2}
          </h2>
          <p>
            {t.leadBefore}
            {initialName}
            {t.leadAfter}
          </p>
        </div>
        <div className="themes__gallery" style={galleryStyle}>
          <div className="themes__stage">
            <div className="themes__phone">
              <img
                key={selected.id}
                src={siteAssetUrl(selected.previewUrl, lang)}
                width={selected.previewWidth}
                height={selected.previewHeight}
                alt={formatMessage(t.previewAlt, {
                  name: selected.name[lang],
                  description: selected.description[lang],
                })}
                loading="lazy"
                decoding="async"
              />
            </div>
          </div>
          <div className="themes__side">
            <div className="themes__picker" role="group" aria-label={t.pickerAria}>
              {themes.map((theme) => {
                const chipColors = getThemeDisplay(theme.id);
                const chipStyle = {
                  '--chip-accent': chipColors.accent,
                } as CSSProperties;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    className="themes__pick"
                    style={chipStyle}
                    aria-pressed={theme.id === selected.id}
                    onClick={() => setSelectedId(theme.id)}
                  >
                    <span className="themes__thumb">
                      <img
                        src={siteAssetUrl(theme.previewUrl, lang)}
                        width={theme.previewWidth}
                        height={theme.previewHeight}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </span>
                    <span className="themes__pick-copy">
                      <b>{theme.name[lang]}</b>
                      <em lang={otherLang}>{theme.name[otherLang]}</em>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="themes__info" aria-live="polite">
              <div className="themes__info-head">
                <h3>
                  {selected.name[lang]}
                  <span lang={otherLang}>{selected.name[otherLang]}</span>
                </h3>
                {selected.featured ? <span className="themes__default">{t.defaultBadge}</span> : null}
              </div>
              <p className="themes__desc">{selected.description[lang]}</p>
              <p className="themes__desc-alt" lang={otherLang}>
                {selected.description[otherLang]}
              </p>
              <ul className="themes__tags" aria-label={t.tagsAria}>
                {selected.tags.map((tag) => (
                  <li key={tag}>{tag}</li>
                ))}
              </ul>
            </div>
            <p className="themes__custom">
              {t.customNoteBefore}
              <code>{t.customNoteCode}</code>
              {t.customNoteAfter}{' '}
              <a href="./prompt.html">{t.customNoteLink}</a>
              {t.customNoteEnd}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
