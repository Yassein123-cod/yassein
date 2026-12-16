import { useEffect } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { useMarket } from '../i18n/MarketContext';
import { getPageMetadata, publicPath, SITE_URL, softwareSchema } from '../seo/metadata';

export default function PageHead({ path }) {
  const { language } = useLanguage();
  const { market } = useMarket();
  useEffect(() => {
    const meta = getPageMetadata(path, language);
    if (!meta) return;
    document.title = meta.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', meta.description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', meta.canonical);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', meta.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', meta.description);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', meta.canonical);
    document.querySelectorAll('link[data-namat-alternate], script[data-namat-schema]').forEach((element) => element.remove());
    if (meta.bilingual) {
      for (const locale of ['ar', 'en']) {
        const link = document.createElement('link');
        link.rel = 'alternate';
        link.hreflang = locale;
        link.href = SITE_URL + publicPath(path, locale);
        link.dataset.namatAlternate = 'true';
        document.head.appendChild(link);
      }
    }
    if (path === '/' || path === '/pricing') {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.namatSchema = 'true';
      script.textContent = JSON.stringify(softwareSchema(market));
      document.head.appendChild(script);
    }
  }, [path, language, market]);
  return null;
}
