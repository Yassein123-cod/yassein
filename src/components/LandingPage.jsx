import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  FileCheck2,
  GitBranch,
  Landmark,
  Menu,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Store,
  Wallet,
  X
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { MarketSwitcher, useMarket } from '../i18n/MarketContext';
import { annualPrice, MARKET_PRICES, publicPath } from '../seo/metadata';
import FaqAccordion from './FaqAccordion';
import InteractiveGuide from './InteractiveGuide';
import { AnnouncementMarquee, WhyNamat } from './MarketingSections';
import { ContactSection, FloatingWhatsApp, PublicFooter, PublicLanguageToggle } from './PublicSite';
import './LandingPage.css';

const FEATURES = [
  {
    icon: ShoppingCart,
    title: 'نقاط بيع سريعة',
    titleEn: 'Fast point of sale',
    description: 'أصدر فواتير المبيعات وأدر المنتجات والخدمات وطرق الدفع من شاشة POS بسيطة.',
    descriptionEn: 'Create sales invoices and manage products, services, and payment methods from a simple POS screen.'
  },
  {
    icon: FileCheck2,
    title: 'فواتير ضريبية مبسطة',
    titleEn: 'Simple tax invoices',
    description: 'أصدر فواتير ضريبية مبسطة متوافقة مع متطلبات الفوترة الإلكترونية لهيئة الزكاة والضريبة والجمارك (ZATCA) مع ضريبة القيمة المضافة 15% ورمز QR.',
    descriptionEn: 'Create clear invoices with VAT and a QR code for e-invoicing.'
  },
  {
    icon: BarChart3,
    title: 'ترحيل محاسبي تلقائي',
    titleEn: 'Automatic accounting entries',
    description: 'رحّل قيود المبيعات تلقائياً، وتابع الحسابات وميزان المراجعة من لوحة واحدة.',
    descriptionEn: 'Post sales entries automatically and track accounts and the trial balance from one dashboard.'
  },
  {
    icon: GitBranch,
    title: 'فروع وصناديق مستقلة',
    titleEn: 'Independent branches and cash drawers',
    description: 'أدر الفروع المتعددة ومراكز التكلفة والصناديق النقدية المستقلة لكل فرع مع تقارير الأرباح والخسائر اللحظية.',
    descriptionEn: 'Track branches and their cash drawers, and check balances with ease.'
  }
];

const INDUSTRIES = [
  { icon: Store, title: 'مراكز العناية والسبا', titleEn: 'Salons and spas', description: 'إدارة الخدمات والمواعيد والمبيعات اليومية.', descriptionEn: 'Manage services, appointments, and daily sales.' },
  { icon: Wallet, title: 'المطاعم والكافيهات', titleEn: 'Restaurants and cafes', description: 'نقطة بيع عملية للأصناف والطلبات والتحصيل.', descriptionEn: 'A practical POS for items, orders, and payments.', },
  { icon: ShoppingCart, title: 'التجارة والتجزئة', titleEn: 'Retail and commerce', description: 'إصدار الفواتير ومتابعة المبيعات والدفعات.', descriptionEn: 'Issue invoices and track sales and payments.' },
  { icon: Landmark, title: 'الخدمات والمؤسسات', titleEn: 'Services and organizations', description: 'تنظيم الإيرادات والمصروفات والحسابات.', descriptionEn: 'Organize revenue, expenses, and accounts.' }
];

const SCENARIOS = [
  {
    title: 'سلسلة مراكز تجميل وسبا — الرياض',
    titleEn: 'Beauty and spa chain — Riyadh',
    description: 'مثال على متابعة مبيعات نقاط البيع والصناديق عبر الفروع من مكان واحد.',
    descriptionEn: 'An example of tracking point-of-sale and cash drawer activity across branches in one place.'
  },
  {
    title: 'مجمع عيادات طبية — الخبر',
    titleEn: 'Medical clinic group — Al Khobar',
    description: 'مثال على تنظيم الإيرادات والفواتير الضريبية وتسجيل مصروفات العمولات.',
    descriptionEn: 'An example of organizing revenue and tax invoices and recording commission expenses.'
  },
  {
    title: 'مؤسسة تجارية — جدة',
    titleEn: 'Trading business — Jeddah',
    description: 'مثال على تنظيم الحسابات ومراجعة كشوفها بوضوح.',
    descriptionEn: 'An example of organizing accounts and reviewing clear account statements.'
  }
];

const EGYPT_PAID_FEATURES = [['نقطة بيع وفواتير', 'POS and invoices'], ['قيود ومصروفات', 'Journal entries and expenses'], ['تقارير مالية', 'Financial reports']];

const EGYPT_PLANS = [
  {
    id: 'trial',
    name: 'التجريبية',
    nameEn: 'Trial',
    price: 'مجانية لمدة 15 يوماً',
    priceEn: 'Free for 15 days',
    description: 'تجربة كاملة المميزات بدون بطاقة ائتمان.',
    descriptionEn: 'A full-featured trial with no credit card required.',
    features: [['نقطة بيع وفواتير', 'POS and invoices'], ['تقارير وأرصدة', 'Reports and balances'], ['إدارة الفروع', 'Branch management']],
    featured: false
  },
  {
    id: 'individual',
    name: 'الفردية',
    nameEn: 'Individual',
    description: 'باقة للأعمال الفردية.',
    descriptionEn: 'A plan for individual businesses.',
    features: EGYPT_PAID_FEATURES,
    featured: false
  },
  {
    id: 'professional',
    name: 'الاحترافية',
    nameEn: 'Professional',
    description: 'باقة للأعمال المتنامية.',
    descriptionEn: 'A plan for growing businesses.',
    features: EGYPT_PAID_FEATURES,
    featured: false
  },
  {
    id: 'business',
    name: 'الأعمال',
    nameEn: 'Business',
    description: 'أدوات عملية لتنظيم حسابات منشأتك ومبيعاتها.',
    descriptionEn: 'Practical tools to organize your business accounts and sales.',
    features: EGYPT_PAID_FEATURES,
    featured: true
  }
];

const SAUDI_PLANS = [
  {
    id: 'basic', name: 'الفردية', nameEn: 'Individual',
    description: 'باقة للأعمال الناشئة.', descriptionEn: 'A plan for starting businesses.',
    features: [['1 نقطة بيع فقط', '1 POS terminal only'], ['الفوترة الإلكترونية: المرحلة الأولى (QR)', 'E-invoicing: Phase 1 (QR)'], ['تقارير المبيعات', 'Sales reports']]
  },
  {
    id: 'standard', name: 'الاحترافية', nameEn: 'Professional',
    description: 'أدوات إضافية لتنمية أعمالك.', descriptionEn: 'More tools to grow your business.',
    features: [['حتى 5 نقاط بيع', 'Up to 5 POS terminals'], ['تقارير المبيعات', 'Sales reports'], ['قوائم الأسعار والعروض', 'Price lists and promotions']]
  },
  {
    id: 'comprehensive', name: 'الأعمال', nameEn: 'Business', featured: true,
    description: 'أدوات متكاملة للأعمال المتنامية.', descriptionEn: 'Comprehensive tools for growing businesses.',
    features: [['حتى 15 نقطة بيع (قابلة للزيادة)', 'Up to 15 POS terminals (expandable)'], ['تقارير المبيعات', 'Sales reports'], ['قوائم الأسعار والعروض', 'Price lists and promotions']]
  }
];

// Replace these placeholders with the published limits for each paid plan.
const USAGE_LIMITS = {
  basic: ['—', '—', '—', '—'],
  standard: ['—', '—', '—', '—'],
  comprehensive: ['—', '—', '—', '—'],
  individual: ['—', '—', '—', '—'],
  professional: ['—', '—', '—', '—'],
  business: ['—', '—', '—', '—']
};
const USAGE_LABELS = [['الفواتير', 'Invoices'], ['المنتجات', 'Products'], ['المستخدمون', 'Users'], ['الفروع', 'Branches']];

const COMPARISON_ROWS = [
  { label: ['نقاط البيع السحابية', 'Cloud POS'], limitsPlanned: true, values: [['1 نقطة بيع فقط', '1 terminal'], ['حتى 5 نقاط بيع', 'Up to 5 terminals'], ['حتى 15 نقطة بيع (قابلة للزيادة)', 'Up to 15 terminals, expandable']] },
  { label: ['الفوترة الإلكترونية', 'E-invoicing (ZATCA)'], values: [['المرحلة الأولى (QR)', 'Phase 1 (QR)'], ['المرحلة الأولى والثانية (الربط مخطط له)', 'Phase 1 & 2 (integration planned)'], ['المرحلة الأولى والثانية (الربط مخطط له)', 'Phase 1 & 2 (integration planned)']] },
  { label: ['تقارير المبيعات', 'Sales Reports'], values: [true, true, true] },
  { label: ['المدفوعات عبر الإنترنت', 'Online Payments'], planned: true, values: [true, true, true] },
  { label: ['خدمات الدفع من تابي وتمارا', 'Tabby & Tamara'], planned: true, values: [false, true, true] },
  { label: ['العروض على المبيعات', 'Sales Promotions'], planned: true, values: [false, true, true] },
  { label: ['قوائم الأسعار', 'Price Lists'], planned: true, values: [false, true, true] }
];

export function FeatureSection() {
  const { language, t } = useLanguage();
  const { market } = useMarket();
  const DirectionArrow = language === 'ar' ? ArrowLeft : ArrowRight;
  return (
    <section id="features" className="landing-section landing-features-section">
      <div className="landing-section-heading">
        <span className="landing-section-kicker">{t('كل ما تحتاجه لإدارة يومك', 'Everything you need to run your day')}</span>
        <h2>{t('أدوات عملية، في نظام واحد', 'Practical tools, all in one system')}</h2>
        <p>{t('من أول عملية بيع إلى التقارير المحاسبية، نمط يساعدك على متابعة التفاصيل بثقة.', 'From the first sale to accounting reports, Namat helps you confidently track every detail.')}</p>
      </div>
      <div className="landing-feature-grid">
        {FEATURES.map((feature, index) => {
          const FeatureIcon = feature.icon;
          const description = index === 1 && market === 'EG'
            ? t('أصدر فواتير مع ضريبة قابلة للإعداد، وتُضبط النسبة الافتراضية لمصر على 14%. لا يتضمن النظام حالياً تكاملاً مع منظومة الفاتورة الإلكترونية المصرية.', 'Create invoices with configurable tax, defaulting to 14% for Egypt. The system does not currently integrate with the Egyptian e-invoicing platform.')
            : t(feature.description, feature.descriptionEn);
          return (
            <article className="landing-feature-card" key={feature.title}>
              <span className={`landing-feature-icon feature-color-${index + 1}`}><FeatureIcon size={22} /></span>
              <h3>{t(feature.title, feature.titleEn)}</h3><p>{description}</p>
              <span className="landing-feature-arrow"><DirectionArrow size={17} /></span>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function PricingSection({ onSignUp }) {
  const { language, t } = useLanguage();
  const { market } = useMarket();
  const DirectionArrow = language === 'ar' ? ArrowLeft : ArrowRight;
  const plans = market === 'SA' ? [EGYPT_PLANS[0], ...SAUDI_PLANS] : EGYPT_PLANS;
  return (
    <section id="pricing" className="landing-section landing-pricing-section">
      <div className="landing-section-heading">
        <span className="landing-section-kicker">{t('خطط مرنة لمنشأتك', 'Flexible plans for your business')}</span>
        <h2>{t('ابدأ مجاناً، واختر ما يناسب نموك', 'Start free and choose what fits your growth')}</h2>
        <p>{t('تجربة مجانية كاملة المميزات لمدة 15 يوماً بدون بطاقة ائتمان. بعد انتهاء اليوم الـ 15 تظل بياناتك محفوظة بالكامل، ويمكنك الترقية لأي باقة مدفوعة للاستمرار في إصدار الفواتير والقيود.', 'Enjoy a full-featured 15-day free trial with no credit card. After day 15, your data remains saved and you can upgrade to any paid plan to continue issuing invoices and journal entries.')}</p>
      </div>
      <div className="landing-plan-grid">
        {plans.map((plan) => (
          <article className={`landing-plan-card${plan.featured ? ' is-featured' : ''}`} key={plan.name}>
            {plan.featured && <span className="landing-plan-badge">{market === 'SA' ? t('الأكثر مبيعاً', 'Most Popular') : t('للأعمال', 'Popular')}</span>}
            <h3>{t(`باقة ${plan.name}`, `${plan.nameEn} plan`)}</h3>
            <div className="landing-plan-price">{plan.id === 'trial'
              ? t(plan.price, plan.priceEn)
              : market === 'EG'
                ? t(`يبدأ من ${MARKET_PRICES.EG[plan.id]} جنيه / شهرياً`, `From EGP ${MARKET_PRICES.EG[plan.id]} / month`)
                : t(`${MARKET_PRICES.SA[plan.id]} ريال / شهرياً`, `${MARKET_PRICES.SA[plan.id]} SAR / month`)}</div>
            {plan.id !== 'trial' && <div className="landing-plan-annual">
              <strong>{t('وفّر 10% مع الدفع السنوي', 'Save 10% with annual billing')}</strong>
              <div>
                <bdi>{t(
                  `${market === 'EG' ? 'يبدأ من ' : ''}${annualPrice(MARKET_PRICES[market][plan.id]).toLocaleString('en-US')} ${market === 'EG' ? 'جنيه' : 'ريال'} / سنوياً`,
                  `${market === 'EG' ? 'From ' : ''}${annualPrice(MARKET_PRICES[market][plan.id]).toLocaleString('en-US')} ${MARKET_PRICES[market].currency} / year`
                )}</bdi>{' '}
                <del aria-label={t(
                  `السعر السنوي قبل الخصم: ${(MARKET_PRICES[market][plan.id] * 12).toLocaleString('en-US')} ${market === 'EG' ? 'جنيه' : 'ريال'}`,
                  `Original annual price: ${(MARKET_PRICES[market][plan.id] * 12).toLocaleString('en-US')} ${MARKET_PRICES[market].currency}`
                )}><bdi>{(MARKET_PRICES[market][plan.id] * 12).toLocaleString('en-US')} {t(market === 'EG' ? 'جنيه' : 'ريال', MARKET_PRICES[market].currency)}</bdi></del>
              </div>
            </div>}
            <p className="landing-plan-description">{t(plan.description, plan.descriptionEn)}</p>
            <ul>{plan.features.map(([feature, featureEn], index) => <li key={feature}>
              <Check size={16} /><span>{t(feature, featureEn)}
                {market === 'SA' && plan.id !== 'trial' && index === 0 && <small className="landing-planned">{t('حد مخطط؛ غير مطبّق حالياً', 'Planned limit; not enforced yet')}</small>}
                {market === 'SA' && (plan.id === 'standard' || plan.id === 'comprehensive') && index === 2 && <small className="landing-planned">{t('مخطط لها', 'Planned')}</small>}
              </span>
            </li>)}</ul>
            {plan.id !== 'trial' && <p className="landing-plan-limits">
              <strong>{t('حدود الاستخدام (تُحدد لاحقاً):', 'Usage limits (to be confirmed):')}</strong>{' '}
              {USAGE_LABELS.map(([ar, en], index) => `${t(ar, en)}: ${USAGE_LIMITS[plan.id][index]}`).join(' · ')}
            </p>}
            <button type="button" className={plan.featured ? 'landing-primary-button' : 'landing-plan-secondary'} onClick={onSignUp}>
              {plan.id === 'trial' ? t('ابدأ تجربتك المجانية', 'Start your free trial') : t('اشترك الآن', 'Subscribe now')}<DirectionArrow size={16} />
            </button>
            {plan.id !== 'trial' && <p className="landing-plan-trial-note">{t('تشمل 15 يوم تجربة مجانية', 'Includes a 15-day free trial')}</p>}
          </article>
        ))}
      </div>
      {market === 'SA' && <div className="landing-comparison">
        <h3>{t('مقارنة الباقات', 'Compare plans')}</h3>
        <div className="landing-comparison-scroll" role="region" aria-label={t('جدول مقارنة الباقات، قابل للتمرير أفقياً', 'Plan comparison table, scroll horizontally')} tabIndex={0}>
          <table>
            <thead><tr>
              <th scope="col">{t('الميزة', 'Feature')}</th>
              {SAUDI_PLANS.map((plan) => <th scope="col" key={plan.id}>{t(plan.name, plan.nameEn)}<br />{MARKET_PRICES.SA[plan.id]} {t('ريال / شهر', 'SAR / month')}</th>)}
            </tr></thead>
            <tbody>{COMPARISON_ROWS.map((row) => <tr key={row.label[0]}>
              <th scope="row">{t(...row.label)}</th>
              {row.values.map((value, index) => <td key={SAUDI_PLANS[index].id}>
                {typeof value === 'boolean'
                  ? <span role="img" aria-label={value ? t('مشمول', 'Included') : t('غير مشمول', 'Excluded')}>{value ? '✓' : '×'}</span>
                  : t(...value)}
                {row.planned && value === true && <small className="landing-planned">{t('مخطط لها', 'Planned')}</small>}
                {row.limitsPlanned && <small className="landing-planned">{t('حد مخطط؛ غير مطبّق حالياً', 'Planned limit; not enforced yet')}</small>}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <p className="landing-comparison-note">{t(
          'يسجّل نمط تابي وتمارا كطريقة دفع؛ الربط المباشر معهما والمدفوعات عبر الإنترنت غير متاحين حالياً.',
          'Namat records Tabby and Tamara as a payment method; direct integrations and online payments are not currently available.'
        )}</p>
      </div>}
    </section>
  );
}

export default function LandingPage({ onLogin, onSignUp, onDemo }) {
  const { language, t } = useLanguage();
  const { market } = useMarket();
  const DirectionArrow = language === 'ar' ? ArrowLeft : ArrowRight;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  const goToAuth = (mode) => {
    setMobileMenuOpen(false);
    if (mode === 'signup') onSignUp();
    else onLogin();
  };

  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="landing-page">
      <header className="landing-header">
        <AnnouncementMarquee />
        <div className="landing-header-inner">
          <a className="landing-brand" href={publicPath('/', language)} onClick={closeMobileMenu}>
            <span className="landing-brand-mark">
              <img src="/logo.png" alt={t('شعار نظام نمط', 'Namat system logo')} />
            </span>
            <span className="landing-brand-copy">
              <strong>{t('نظام نمط السحابي', 'Namat Cloud ERP')}</strong>
              <small>{t('نمط ERP', 'Namat ERP')}</small>
            </span>
          </a>

          <nav className={`landing-nav${mobileMenuOpen ? ' is-open' : ''}`} aria-label={t('التنقل الرئيسي', 'Main navigation')}>
            <a href={publicPath('/features', language)} onClick={closeMobileMenu}>{t('المزايا', 'Features')}</a>
            <a href="#industries" onClick={closeMobileMenu}>{t('مجالات العمل', 'Industries')}</a>
            <a href={publicPath('/pricing', language)} onClick={closeMobileMenu}>{t('الباقات والأسعار', 'Plans and pricing')}</a>
            <a href="#why-namat" onClick={closeMobileMenu}>{t('لماذا نمط؟', 'Why Namat?')}</a>
            <a href={publicPath('/faq', language)} onClick={closeMobileMenu}>{t('الأسئلة الشائعة', 'FAQ')}</a>
            <a href={publicPath('/blog', language)} onClick={closeMobileMenu}>{t('المدونة', 'Blog')}</a>
            <a href="#contact" onClick={closeMobileMenu}>{t('تواصل معنا', 'Contact')}</a>
            <div className="landing-mobile-actions">
              <button type="button" className="landing-login-link" onClick={() => goToAuth('login')}>
                {t('تسجيل الدخول', 'Log in')}
              </button>
              <button type="button" className="landing-primary-button" onClick={() => goToAuth('signup')}>
                {t('ابدأ الاستخدام مجاناً', 'Get started for free')}
                <DirectionArrow size={16} />
              </button>
            </div>
          </nav>

          <div className="landing-header-actions">
            <button type="button" className="landing-login-link" onClick={() => goToAuth('login')}>
              {t('تسجيل الدخول', 'Log in')}
            </button>
            <button type="button" className="landing-primary-button" onClick={() => goToAuth('signup')}>
              {t('ابدأ الاستخدام مجاناً', 'Get started for free')}
              <DirectionArrow size={16} />
            </button>
          </div>

          <MarketSwitcher />
          <PublicLanguageToggle path="/" />
          <button
            type="button"
            className="landing-menu-toggle"
            aria-label={mobileMenuOpen ? t('إغلاق القائمة', 'Close menu') : t('فتح القائمة', 'Open menu')}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </header>

      <main>
        <section id="home" className="landing-hero">
          <div className="landing-hero-pattern" aria-hidden="true" />
          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <div className="landing-eyebrow">
                <span className="landing-eyebrow-dot" />
                {t('إدارة أعمالك تبدأ من هنا', 'Manage your business from here')}
              </div>
              <h1>{market === 'EG' ? t('نظام نمط السحابي — برنامج محاسبة ونقاط بيع وفواتير للمنشآت في مصر', 'Namat Cloud ERP — Accounting, POS and invoicing for businesses in Egypt') : t('نظام نمط السحابي (Namat ERP) — برنامج محاسبة ونقاط بيع POS وفوترة إلكترونية ZATCA في السعودية', 'Namat Cloud ERP — Cloud Accounting, POS & ZATCA E-Invoicing System in Saudi Arabia')}</h1>
              <p>
                {market === 'EG' ? t('أدر الحسابات والفواتير ونقاط البيع والمخزون والفروع، مع إعداد افتراضي لضريبة القيمة المضافة بنسبة 14% في مصر.', 'Manage accounting, invoices, POS, inventory and branches, with a default 14% VAT setting for Egypt.') : t('نظام ERP سحابي متكامل لإدارة الحسابات، الفوترة الإلكترونية المتوافقة مع هيئة الزكاة والضريبة والجمارك (ZATCA)، نقاط البيع السريعة POS، المخزون، القيود المحاسبية التلقائية، وإدارة الفروع والصناديق المستقلة.', 'All-in-one cloud ERP system for accounting, ZATCA-compliant e-invoicing, fast POS, inventory, automatic journal entries, and multi-branch cash management.')}
              </p>
              <div className="landing-hero-actions">
                <button type="button" className="landing-primary-button landing-primary-large" onClick={() => goToAuth('signup')}>
                  {t('ابدأ الاستخدام مجاناً', 'Get started for free')}
                  <DirectionArrow size={18} />
                </button>
                <button type="button" className="landing-secondary-button" onClick={onDemo}>
                  {t('استكشف النسخة التجريبية (بدون تسجيل)', 'Live Demo')}
                </button>
                <a className="landing-secondary-button" href="#features">
                  {t('اكتشف المزايا', 'Explore features')}
                </a>
              </div>
              <div className="landing-hero-assurance">
                <ShieldCheck size={17} />
                {t('تشفير كامل للبيانات (SSL/TLS)، نسخ احتياطي يومي تلقائي، واستضافة سحابية عالية الاعتمادية', 'Encrypted data connections (SSL/TLS), automatic daily backups, and highly reliable cloud hosting')}
              </div>
            </div>

            <div className="landing-hero-visual" aria-label={t('معاينة لوحة نظام نمط', 'Namat dashboard preview')}>
              <div className="landing-orbit landing-orbit-one" />
              <div className="landing-orbit landing-orbit-two" />
              <div className="landing-dashboard-preview">
                <div className="landing-preview-top">
                  <div className="landing-preview-brand">
                    <span className="landing-preview-logo"><img src="/logo.png" alt="" /></span>
                    <span><strong>{t('نظام نمط', 'Namat')}</strong><small>{t('لوحة المنشأة', 'Business dashboard')}</small></span>
                  </div>
                  <span className="landing-preview-status">{t('متصل', 'Connected')}</span>
                </div>
                <div className="landing-preview-welcome">
                  <small>{t('مرحباً بك في لوحة التحكم', 'Welcome to your dashboard')}</small>
                  <strong>{t('تابع أعمالك بكل وضوح', 'Keep track of your business')}</strong>
                </div>
                <div className="landing-preview-metrics">
                  <div><span>{t('المبيعات', 'Sales')}</span><strong>{t('نقطة البيع', 'Point of sale')}</strong><ShoppingCart size={17} /></div>
                  <div><span>{t('الحسابات', 'Accounts')}</span><strong>{t('ميزان المراجعة', 'Trial balance')}</strong><BarChart3 size={17} /></div>
                </div>
                <div className="landing-preview-invoice">
                  <div className="landing-invoice-icon"><Receipt size={19} /></div>
                  <div><small>{t('فاتورة ضريبية مبسطة', 'Simple tax invoice')}</small><strong>{t('مبيعاتك وقيودك في مكان واحد', 'Sales and entries in one place')}</strong></div>
                  <Check size={18} />
                </div>
                <div className="landing-preview-footer">
                  <span><GitBranch size={14} /> {t('فروع متعددة', 'Multiple branches')}</span>
                  <span><ShieldCheck size={14} /> {t('رمز QR', 'QR code')}</span>
                  <span><Wallet size={14} /> {t('صناديق مستقلة', 'Independent cash drawers')}</span>
                </div>
              </div>
              <div className="landing-float-card landing-float-card-top">
                <span className="landing-float-icon"><FileCheck2 size={17} /></span>
                <span><strong>{t('فاتورة إلكترونية', 'E-invoice')}</strong><small>{t('جاهزة للطباعة', 'Ready to print')}</small></span>
              </div>
              <div className="landing-float-card landing-float-card-bottom">
                <span className="landing-float-icon is-gold"><Landmark size={17} /></span>
                <span><strong>{t('ترحيل محاسبي', 'Accounting entries')}</strong><small>{t('بشكل تلقائي', 'Automatically')}</small></span>
              </div>
            </div>
          </div>

          <div className="landing-trust-strip">
            <div><Check size={17} /> {t('تجربة مجانية', 'Free trial')}</div>
            <span className="landing-trust-separator" />
            <div><Check size={17} /> {market === 'EG' ? t('فواتير وضريبة قابلة للإعداد', 'Invoices with configurable tax') : t('يدعم متطلبات الفوترة الإلكترونية', 'Supports e-invoicing requirements')}</div>
            <span className="landing-trust-separator" />
            <div><Check size={17} /> {t('جاهز للعمل فوراً', 'Ready to use right away')}</div>
            <span className="landing-trust-separator" />
            <div><Check size={17} /> {t('تعدد الفروع', 'Multiple branches')}</div>
          </div>
        </section>

        <FeatureSection />

        {market === 'SA' && <section id="product-tour" className="landing-section landing-guide-section">
          <InteractiveGuide />
        </section>}

        <section id="industries" className="landing-section landing-industries-section">
          <div className="landing-section-heading">
            <span className="landing-section-kicker">{t('مصمم لأعمالك', 'Designed for your business')}</span>
            <h2>{t('مجالات عمل متنوعة، وتجربة مرنة', 'Versatile industries, a flexible experience')}</h2>
            <p>{t('اختر نشاطك وابدأ بتنظيم المبيعات والحسابات بما يناسب طبيعة منشأتك.', 'Choose your industry and organize sales and accounts to suit your business.')}</p>
          </div>
          <div className="landing-industry-grid">
            {INDUSTRIES.map((industry) => {
              const IndustryIcon = industry.icon;
              return (
                <article className="landing-industry-card" key={industry.title}>
                  <span className="landing-industry-icon"><IndustryIcon size={23} /></span>
                  <div>
                    <h3>{t(industry.title, industry.titleEn)}</h3>
                    <p>{t(industry.description, industry.descriptionEn)}</p>
                  </div>
                  <DirectionArrow className="landing-industry-arrow" size={17} />
                </article>
              );
            })}
          </div>
        </section>

        <section className="landing-section landing-scenarios-section" aria-labelledby="landing-scenarios-title">
          <div className="landing-section-heading">
            <span className="landing-section-kicker">{t('نمط لمختلف المنشآت', 'Namat for different businesses')}</span>
            <h2 id="landing-scenarios-title">{t('نماذج لاحتياجات أصحاب المنشآت', 'Examples of business needs')}</h2>
            <p>{t('سيناريوهات توضيحية افتراضية، وليست شهادات أو آراء عملاء فعلية.', 'Illustrative scenarios, not actual customer testimonials or reviews.')}</p>
          </div>
          <div className="landing-readiness-strip">
            <div><GitBranch size={21} />{t('إدارة متعددة الفروع', 'Multi-branch management')}</div>
            <div><FileCheck2 size={21} />{market === 'EG' ? t('فواتير مع ضريبة قابلة للإعداد', 'Invoices with configurable tax') : t('فواتير إلكترونية متوافقة مع متطلبات ZATCA', 'ZATCA-compliant e-invoicing')}</div>
            <div><BarChart3 size={21} />{t('تقارير مالية لحظية', 'Live financial reports')}</div>
          </div>
          <div className="landing-scenarios-grid">
            {SCENARIOS.map((scenario) => (
              <article className="landing-scenario-card" key={scenario.title}>
                <span>{t('سيناريو توضيحي', 'Illustrative scenario')}</span>
                <h3>{t(scenario.title, scenario.titleEn)}</h3>
                <p>{t(scenario.description, scenario.descriptionEn)}</p>
              </article>
            ))}
          </div>
        </section>

        <PricingSection onSignUp={() => goToAuth('signup')} />

        <section id="why-namat" className="landing-section landing-why-section">
          <WhyNamat />
        </section>

        <section id="faq" className="landing-section landing-faq-section">
          <div className="landing-faq-inner">
            <FaqAccordion />
          </div>
        </section>

        <ContactSection />

        <section className="landing-final-cta">
          <div>
            <span>{t('ابدأ خطوتك التالية', 'Take your next step')}</span>
            <h2>{t('اجعل إدارة منشأتك أوضح وأسهل مع نمط', 'Make managing your business clearer and easier with Namat')}</h2>
          </div>
          <button type="button" className="landing-final-button" onClick={() => goToAuth('signup')}>
            {t('ابدأ الاستخدام مجاناً', 'Get started for free')}
            <DirectionArrow size={17} />
          </button>
        </section>
      </main>

      <PublicFooter />
      <FloatingWhatsApp />
    </div>
  );
}
