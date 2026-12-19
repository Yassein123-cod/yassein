import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { MarketSwitcher } from '../i18n/MarketContext';
import { ARTICLES } from '../seo/articles';
import { publicPath } from '../seo/metadata';
import { FeatureSection, PricingSection } from './LandingPage';
import FaqAccordion from './FaqAccordion';
import { FloatingWhatsApp, PublicFooter, PublicLanguageToggle } from './PublicSite';
import './LandingPage.css';

export default function SeoPage({ path, onSignUp }) {
  const { language, t } = useLanguage();
  const article = ARTICLES.find((item) => item.path === path);
  return (
    <div className="landing-page" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <header className="seo-header">
        <div className="legal-header">
          <a className="landing-brand" href={publicPath('/', language)}><span className="landing-brand-mark"><img src="/logo.png" alt="" /></span><strong>{t('نظام نمط السحابي', 'Namat Cloud ERP')}</strong></a>
          <div className="public-header-actions"><MarketSwitcher /><PublicLanguageToggle path={path} /></div>
        </div>
        <nav className="seo-nav" aria-label={t('التنقل الرئيسي', 'Main navigation')}>
          <a href={publicPath('/features', language)}>{t('المميزات', 'Features')}</a>
          <a href={publicPath('/pricing', language)}>{t('الباقات والأسعار', 'Plans and pricing')}</a>
          <a href={publicPath('/faq', language)}>{t('الأسئلة الشائعة', 'FAQ')}</a>
          <a href={publicPath('/blog', language)}>{t('المدونة', 'Blog')}</a>
        </nav>
      </header>
      <main>
        {path === '/features' && <><h1 className="seo-page-title">{t('مميزات نظام نمط', 'Namat features')}</h1><FeatureSection /></>}
        {path === '/pricing' && <><h1 className="seo-page-title">{t('الباقات والأسعار', 'Plans and pricing')}</h1><PricingSection onSignUp={onSignUp} /></>}
        {path === '/faq' && <div className="seo-faq"><h1 className="seo-page-title">{t('الأسئلة الشائعة', 'Frequently asked questions')}</h1><FaqAccordion /></div>}
        {path === '/blog' && <div className="legal-content seo-blog">
          <h1>{t('مدونة نمط', 'Namat blog')}</h1>
          <p>{t('أدلة عملية لإدارة حسابات منشأتك وفواتيرها وفروعها.', 'Practical guides to accounting, invoices and branch management.')}</p>
          <div className="seo-blog-grid">{ARTICLES.map((item) => <article key={item.path}><h2><a href={publicPath(item.path, language)}>{t(item.title, item.titleEn)}</a></h2><p>{t(item.intro, item.introEn)}</p><a href={publicPath(item.path, language)}>{t('اقرأ المقال كاملاً', 'Read the full article')}</a></article>)}</div>
        </div>}
        {article && <article className="legal-content seo-article">
          <a href={publicPath('/blog', language)}>{t('العودة إلى المدونة', 'Back to the blog')}</a><h1>{t(article.title, article.titleEn)}</h1><p>{t(article.intro, article.introEn)}</p>
          {(language === 'en' ? article.sectionsEn : article.sections).map(([title, text]) => <section key={title}><h2>{title}</h2><p>{text}</p></section>)}
          {article.path === '/blog/zatca-small-business' && <p><a href="https://zatca.gov.sa/" target="_blank" rel="noopener noreferrer">{t('موقع هيئة الزكاة والضريبة والجمارك', 'ZATCA website')}</a></p>}
        </article>}
      </main>
      <PublicFooter /><FloatingWhatsApp />
    </div>
  );
}
