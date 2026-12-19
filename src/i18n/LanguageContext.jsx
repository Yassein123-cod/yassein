import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LANGUAGE,
  getLanguageDirection,
  LANGUAGE_STORAGE_KEY,
  translate
} from './translations';
import { SEO_ROUTES, publicRoute } from '../seo/metadata';

const LanguageContext = createContext(null);

export function LanguageProvider({ children, initialLanguage }) {
  const [language, setLanguage] = useState(() => {
    if (initialLanguage) return initialLanguage;
    if (window.location.pathname === '/en' || window.location.pathname.startsWith('/en/')) return 'en';
    if (publicRoute(window.location.pathname) === '/login' || SEO_ROUTES.includes(publicRoute(window.location.pathname))) return 'ar';
    const savedLanguage = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return savedLanguage === 'en' ? 'en' : DEFAULT_LANGUAGE;
  });

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = getLanguageDirection(language);
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  }, [language]);

  const t = useCallback(
    (arabicText, englishText) => translate(language, arabicText, englishText),
    [language]
  );
  const toggleLanguage = useCallback(() => {
    setLanguage((current) => (current === 'ar' ? 'en' : 'ar'));
  }, []);
  const value = useMemo(() => ({ language, setLanguage, toggleLanguage, t }), [
    language,
    setLanguage,
    toggleLanguage,
    t
  ]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used within a LanguageProvider.');
  return context;
}
