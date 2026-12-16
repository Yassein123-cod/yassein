import React from 'react';
import { LanguageProvider } from '../i18n/LanguageContext';
import { MarketProvider } from '../i18n/MarketContext';
import LandingPage from '../components/LandingPage';
import SeoPage from '../components/SeoPage';
import { LegalPage } from '../components/PublicSite';

export function Prerender({ path, language }) {
  return (
    <LanguageProvider initialLanguage={language}><MarketProvider initialMarket="SA">
      {path === '/' ? <LandingPage /> : path === '/privacy' || path === '/terms'
        ? <LegalPage type={path.slice(1)} />
        : <SeoPage path={path} />}
    </MarketProvider></LanguageProvider>
  );
}
