import React from 'react';
import { FileSpreadsheet, GitBranch, Languages, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { MARKETING_TRANSLATIONS } from '../i18n/translations';
import { useLanguage } from '../i18n/LanguageContext';
import { useMarket } from '../i18n/MarketContext';
import './MarketingSections.css';

const WHY_ICONS = [Sparkles, Zap, GitBranch, ShieldCheck, FileSpreadsheet, Languages];

export function AnnouncementMarquee({ className = '' }) {
  const { language } = useLanguage();
  const { market } = useMarket();
  const content = MARKETING_TRANSLATIONS[language] || MARKETING_TRANSLATIONS.ar;
  const announcement = market === 'EG'
    ? language === 'ar'
      ? '✨ نمط لإدارة الحسابات والمبيعات والفروع والفواتير في مصر • 🎁 تجربة مجانية لمدة 15 يوماً بدون بطاقة بنكية'
      : '✨ Namat for accounting, sales, branches and invoices in Egypt • 🎁 15-day free trial with no credit card'
    : content.announcement;

  return (
    <div
      className={`marketing-announcement ${className}`.trim()}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      aria-label={announcement}
    >
      <span className="marketing-announcement-sr">{announcement}</span>
      <div className="marketing-announcement-track" aria-hidden="true">
        <span className="marketing-announcement-copy">{announcement}</span>
        <span className="marketing-announcement-copy">{announcement}</span>
      </div>
    </div>
  );
}

export function WhyNamat() {
  const { language } = useLanguage();
  const { market } = useMarket();
  const content = MARKETING_TRANSLATIONS[language] || MARKETING_TRANSLATIONS.ar;

  return (
    <section className="why-namat-section" aria-labelledby="why-namat-title">
      <header className="why-namat-heading">
        <span>{language === 'ar' ? 'نمط السحابي' : 'NAMAT CLOUD ERP'}</span>
        <h2 id="why-namat-title">{content.whyTitle}</h2>
        <p>{content.whyDescription}</p>
      </header>
      <div className="why-namat-grid">
        {content.features.map((item, index) => {
          const feature = market === 'EG' && index === 3
            ? language === 'ar'
              ? { title: 'فواتير وضريبة قابلة للإعداد', description: 'فواتير وتقارير مع ضريبة قابلة للإعداد، والافتراضي لمصر 14%.' }
              : { title: 'Invoices with configurable tax', description: 'Invoices and reports with configurable tax, defaulting to 14% for Egypt.' }
            : item;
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
