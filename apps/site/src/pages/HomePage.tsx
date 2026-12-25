import { siteContent } from '../content';
import { useI18n, usePageMeta } from '../i18n/hooks';

import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Hero } from '../components/Hero';
import { WhySection } from '../components/WhySection';
import { ImeSection } from '../components/ImeSection';
import { CustomThemeSection } from '../components/CustomThemeSection';
import { ThemesSection } from '../components/ThemesSection';
import { ControlSection } from '../components/ControlSection';
import { MiniSection } from '../components/MiniSection';
import { FlowSection } from '../components/FlowSection';
import { HonestSection } from '../components/HonestSection';
import { LocalSection } from '../components/LocalSection';
import { FaqSection } from '../components/FaqSection';
import { GetSection } from '../components/GetSection';

export function HomePage() {
  const { lang, copy } = useI18n();
  usePageMeta(copy.meta.homeTitle, copy.meta.homeDescription, lang, 'home');

  return (
    <>
      <a className="skip-link" href="#main">
        {copy.common.skipToMain}
      </a>
      <span id="top" />
      <SiteHeader variant="home" />
      <main id="main" tabIndex={-1}>
        <Hero />
        <WhySection />
        <ImeSection />
        <CustomThemeSection />
        <ThemesSection themes={siteContent.themes} defaultThemeId={siteContent.defaultThemeId} />
        <ControlSection />
        <MiniSection />
        <FlowSection />
        <HonestSection />
        <LocalSection />
        <FaqSection />
        <GetSection />
      </main>
      <SiteFooter variant="home" />
    </>
  );
}
