export const SITE_URL = 'https://www.namat.cloud';
export const MARKET_PRICES = {
  SA: { currency: 'SAR', basic: 49, standard: 99, comprehensive: 149 },
  EG: { currency: 'EGP', individual: 499, professional: 999, business: 1499 }
};

export function annualPrice(monthlyPrice) {
  return Math.round(monthlyPrice * 12 * 0.9);
}

export function publicPath(path, language) {
  return language === 'en' ? `/en${path === '/' ? '/' : path}` : path;
}

export function publicRoute(pathname) {
  const path = pathname.replace(/^\/en(?=\/|$)/, '') || '/';
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

export function publicAuthMode(pathname, search = '') {
  if (publicRoute(pathname) === '/login') return 'login';
  return new URLSearchParams(search).get('auth') === 'signup' ? 'signup' : null;
}

const PAGES = {
  '/': ['نظام نمط السحابي | محاسبة ونقاط بيع', 'Namat Cloud ERP | Accounting and POS', 'نظام نمط السحابي لإدارة الحسابات والمبيعات والفواتير والفروع.', 'Namat Cloud ERP for accounting, sales, invoices and branches.'],
  '/features': ['مميزات نظام نمط', 'Namat features', 'اكتشف مميزات نمط للمحاسبة ونقاط البيع والفواتير وإدارة الفروع.', 'Explore Namat accounting, POS, invoicing and branch management features.'],
  '/pricing': ['باقات وأسعار نمط', 'Namat plans and pricing', 'تعرف على باقات نمط والتجربة المجانية لمدة 15 يوماً.', 'Explore Namat plans and the 15-day free trial.'],
  '/faq': ['الأسئلة الشائعة | نمط', 'Namat FAQ', 'إجابات عن نظام نمط والاشتراك والتجربة المجانية.', 'Answers about Namat, subscriptions and the free trial.'],
  '/blog': ['مدونة نمط المحاسبية', 'Namat accounting blog', 'مقالات عملية عن برامج المحاسبة والفوترة الإلكترونية وإدارة الفروع.', 'Practical articles on accounting software, e-invoicing and branch management.'],
  '/privacy': ['سياسة الخصوصية | نمط', 'Namat privacy policy', 'تعرف على معالجة البيانات الشخصية وحقوق المستخدم في نمط.', 'Learn how Namat processes personal data and about your rights.'],
  '/terms': ['شروط الاستخدام | نمط', 'Namat terms of use', 'شروط الاشتراك وملكية البيانات والدعم الفني في نمط.', 'Namat subscription terms, customer data ownership and support.'],
  '/blog/restaurant-accounting-pos': ['دليل اختيار برنامج محاسبة للمطاعم والكافيهات | نمط', 'Restaurant accounting and POS guide | Namat', 'دليل عملي لمقارنة المحاسبة ونقاط البيع والمخزون والتقارير للمطاعم.', 'Compare accounting, point-of-sale, inventory and reporting for restaurants.'],
  '/blog/zatca-small-business': ['متطلبات الفوترة الإلكترونية للمنشآت الصغيرة | نمط', 'ZATCA e-invoicing for small businesses | Namat', 'شرح مبسط للفوترة الإلكترونية السعودية وخطوات الاستعداد.', 'An introduction to Saudi e-invoicing requirements and preparation.'],
  '/blog/chart-of-accounts-branches': ['شجرة الحسابات وتقارير الفروع اليومية | نمط', 'Chart of accounts and branch reports | Namat', 'خطوات تنظيم شجرة الحسابات ومطابقة تقارير الفروع اليومية.', 'Organize your chart of accounts and reconcile daily branch reports.']
};

export const SEO_ROUTES = Object.keys(PAGES);

export function getPageMetadata(path, language) {
  const entry = PAGES[path];
  if (!entry) return null;
  const isEnglish = language === 'en' && Boolean(entry[1]);
  return {
    title: entry[isEnglish ? 1 : 0],
    description: entry[isEnglish ? 3 : 2],
    canonical: SITE_URL + publicPath(path, isEnglish ? 'en' : 'ar'),
    bilingual: Boolean(entry[1])
  };
}

export function softwareSchema(market) {
  const prices = MARKET_PRICES[market];
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'نظام نمط السحابي - Namat ERP',
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Accounting',
    operatingSystem: 'Web, Cloud',
    url: SITE_URL,
    offers: [
      { '@type': 'Offer', name: '15-day free trial', price: 0, priceCurrency: prices.currency, description: 'Full-featured free trial for 15 days, no credit card required.' },
      ...(market === 'SA'
        ? [['Individual', prices.basic], ['Professional', prices.standard], ['Business', prices.comprehensive]]
        : [['Individual', prices.individual], ['Professional', prices.professional], ['Business', prices.business]]).flatMap(([name, monthlyPrice], index) =>
        [[name, monthlyPrice, 'MON'], [`${name} - annual`, annualPrice(monthlyPrice), 'ANN']].map(([offerName, price, unitCode]) => ({
          '@type': 'Offer', name: offerName, price, priceCurrency: prices.currency,
          ...(market === 'SA' ? { description: [
            '1 branch only. ZATCA Phase 1 (QR).',
            'Up to 5 branches. ZATCA Phase 1 & 2 (integration planned).',
            'Up to 15 branches (expandable). ZATCA Phase 1 & 2 (integration planned).'
          ][index] } : {}),
          priceSpecification: { '@type': 'UnitPriceSpecification', price, priceCurrency: prices.currency, unitCode }
        })))
    ]
  };
}
