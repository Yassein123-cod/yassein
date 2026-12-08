import React from 'react';
import { FileSpreadsheet, GitBranch, Languages, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { MARKETING_TRANSLATIONS } from '../i18n/translations';
import { useLanguage } from '../i18n/LanguageContext';
import './MarketingSections.css';

const WHY_ICONS = [Sparkles, Zap, GitBranch, ShieldCheck, FileSpreadsheet, Languages];

export function AnnouncementMarquee({ className = '' }) {
  const { language } = useLanguage();
  const content = MARKETING_TRANSLATIONS[language] || MARKETING_TRANSLATIONS.ar;

  return (
    <div
      className={`marketing-announcement ${className}`.trim()}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      aria-label={content.announcement}
    >
      <span className="marketing-announcement-sr">{content.announcement}</span>
      <div className="marketing-announcement-track" aria-hidden="true">
        <span className="marketing-announcement-copy">{content.announcement}</span>
        <span className="marketing-announcement-copy">{content.announcement}</span>
      </div>
    </div>
  );
}

export function WhyNamat() {
  const { language } = useLanguage();
  const content = MARKETING_TRANSLATIONS[language] || MARKETING_TRANSLATIONS.ar;

  return (
    <section className="why-namat-section" aria-labelledby="why-namat-title">
      <header className="why-namat-heading">
        <span>{language === 'ar' ? 'نمط السحابي' : 'NAMAT CLOUD ERP'}</span>
        <h2 id="why-namat-title">{content.whyTitle}</h2>
        <p>{content.whyDescription}</p>
      </header>
      <div className="why-namat-grid">
        {content.features.map((feature, index) => {
          const FeatureIcon = WHY_ICONS[index];
          return (
            <article className="why-namat-card" key={feature.title}>
              <span className={`why-namat-icon why-namat-icon-${index + 1}`} aria-hidden="true">
                <FeatureIcon size={22} strokeWidth={1.9} />
              </span>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
