import React, { useState } from 'react';
import {
  ArrowLeft,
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
import './LandingPage.css';

const FEATURES = [
  {
    icon: ShoppingCart,
    title: 'نقاط بيع سريعة',
    description: 'أصدر فواتير المبيعات وأدر المنتجات والخدمات وطرق الدفع من شاشة POS بسيطة.'
  },
  {
    icon: FileCheck2,
    title: 'فواتير ضريبية مبسطة',
    description: 'أصدر فاتورة واضحة مع ضريبة القيمة المضافة ورمز QR للفوترة الإلكترونية.'
  },
  {
    icon: BarChart3,
    title: 'ترحيل محاسبي تلقائي',
    description: 'رحّل قيود المبيعات تلقائياً، وتابع الحسابات وميزان المراجعة من لوحة واحدة.'
  },
  {
    icon: GitBranch,
    title: 'فروع وصناديق مستقلة',
    description: 'تابع الفروع والصناديق المرتبطة بها واعرف أرصدة السيولة بسهولة.'
  }
];

const INDUSTRIES = [
  { icon: Store, title: 'مراكز العناية والسبا', description: 'إدارة الخدمات والمواعيد والمبيعات اليومية.' },
  { icon: Wallet, title: 'المطاعم والكافيهات', description: 'نقطة بيع عملية للأصناف والطلبات والتحصيل.' },
  { icon: ShoppingCart, title: 'التجارة والتجزئة', description: 'إصدار الفواتير ومتابعة المبيعات والدفعات.' },
  { icon: Landmark, title: 'الخدمات والمؤسسات', description: 'تنظيم الإيرادات والمصروفات والحسابات.' }
];

const PLANS = [
  {
    name: 'التجريبية',
    price: 'مجانية',
    description: 'ابدأ باكتشاف أدوات نمط وإدارة عمليات منشأتك.',
    features: ['نقطة بيع وفواتير', 'تقارير وأرصدة', 'إدارة فرع'],
    featured: false
  },
  {
    name: 'الأعمال',
    price: 'تواصل معنا',
    description: 'أدوات عملية للمنشآت التي تريد تنظيم حساباتها ومبيعاتها.',
    features: ['كل مميزات التجريبية', 'قيود ومصروفات', 'تقارير مالية'],
    featured: true
  },
  {
    name: 'الفروع المتعددة',
    price: 'تواصل معنا',
    description: 'متابعة مركزية لفروع متعددة وصناديق مستقلة.',
    features: ['كل مميزات الأعمال', 'إدارة عدة فروع', 'أرصدة الصناديق'],
    featured: false
  }
];

export default function LandingPage({ onLogin, onSignUp }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const goToAuth = (mode) => {
    setMobileMenuOpen(false);
    if (mode === 'signup') onSignUp();
    else onLogin();
  };

  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <div dir="rtl" className="landing-page">
      <header className="landing-header">
        <div className="landing-header-inner">
          <a className="landing-brand" href="#home" onClick={closeMobileMenu}>
            <span className="landing-brand-mark">
              <img src="/logo.png" alt="شعار نظام نمط" />
            </span>
            <span className="landing-brand-copy">
              <strong>نظام نمط السحابي</strong>
              <small>Namat ERP</small>
            </span>
          </a>

          <nav className={`landing-nav${mobileMenuOpen ? ' is-open' : ''}`} aria-label="التنقل الرئيسي">
            <a href="#features" onClick={closeMobileMenu}>المزايا</a>
            <a href="#industries" onClick={closeMobileMenu}>مجالات العمل</a>
            <a href="#pricing" onClick={closeMobileMenu}>الباقات والأسعار</a>
            <div className="landing-mobile-actions">
              <button type="button" className="landing-login-link" onClick={() => goToAuth('login')}>
                تسجيل الدخول
              </button>
              <button type="button" className="landing-primary-button" onClick={() => goToAuth('signup')}>
                ابدأ الاستخدام مجاناً
                <ArrowLeft size={16} />
              </button>
            </div>
          </nav>

          <div className="landing-header-actions">
            <button type="button" className="landing-login-link" onClick={() => goToAuth('login')}>
              تسجيل الدخول
            </button>
            <button type="button" className="landing-primary-button" onClick={() => goToAuth('signup')}>
              ابدأ الاستخدام مجاناً
              <ArrowLeft size={16} />
            </button>
          </div>

          <button
            type="button"
            className="landing-menu-toggle"
            aria-label={mobileMenuOpen ? 'إغلاق القائمة' : 'فتح القائمة'}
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
                إدارة أعمالك تبدأ من هنا
              </div>
              <h1>نظام محاسبي وفواتير إلكترونية سحابي للشركات والمحلات</h1>
              <p>
                نظّم مبيعاتك وحساباتك في مكان واحد. ادعم ضريبة القيمة المضافة ورمز QR
                للفوترة الإلكترونية، وأدر فروعك وصناديقك من أي مكان.
              </p>
              <div className="landing-hero-actions">
                <button type="button" className="landing-primary-button landing-primary-large" onClick={() => goToAuth('signup')}>
                  ابدأ الاستخدام مجاناً
                  <ArrowLeft size={18} />
                </button>
                <a className="landing-secondary-button" href="#features">
                  اكتشف المزايا
                </a>
              </div>
              <div className="landing-hero-assurance">
                <ShieldCheck size={17} />
                تجربة سهلة • بياناتك محفوظة بأمان عبر Supabase
              </div>
            </div>

            <div className="landing-hero-visual" aria-label="معاينة لوحة نظام نمط">
              <div className="landing-orbit landing-orbit-one" />
              <div className="landing-orbit landing-orbit-two" />
              <div className="landing-dashboard-preview">
                <div className="landing-preview-top">
                  <div className="landing-preview-brand">
                    <span className="landing-preview-logo"><img src="/logo.png" alt="" /></span>
                    <span><strong>نظام نمط</strong><small>لوحة المنشأة</small></span>
                  </div>
                  <span className="landing-preview-status">متصل</span>
                </div>
                <div className="landing-preview-welcome">
                  <small>مرحباً بك في لوحة التحكم</small>
                  <strong>تابع أعمالك بكل وضوح</strong>
                </div>
                <div className="landing-preview-metrics">
                  <div><span>المبيعات</span><strong>نقطة البيع</strong><ShoppingCart size={17} /></div>
                  <div><span>الحسابات</span><strong>ميزان المراجعة</strong><BarChart3 size={17} /></div>
                </div>
                <div className="landing-preview-invoice">
                  <div className="landing-invoice-icon"><Receipt size={19} /></div>
                  <div><small>فاتورة ضريبية مبسطة</small><strong>مبيعاتك وقيودك في مكان واحد</strong></div>
                  <Check size={18} />
                </div>
                <div className="landing-preview-footer">
                  <span><GitBranch size={14} /> فروع متعددة</span>
                  <span><ShieldCheck size={14} /> رمز QR</span>
                  <span><Wallet size={14} /> صناديق مستقلة</span>
                </div>
              </div>
              <div className="landing-float-card landing-float-card-top">
                <span className="landing-float-icon"><FileCheck2 size={17} /></span>
                <span><strong>فاتورة إلكترونية</strong><small>جاهزة للطباعة</small></span>
              </div>
              <div className="landing-float-card landing-float-card-bottom">
                <span className="landing-float-icon is-gold"><Landmark size={17} /></span>
                <span><strong>ترحيل محاسبي</strong><small>بشكل تلقائي</small></span>
              </div>
            </div>
          </div>

          <div className="landing-trust-strip">
            <div><Check size={17} /> تجربة مجانية</div>
            <span className="landing-trust-separator" />
            <div><Check size={17} /> يدعم متطلبات الفوترة الإلكترونية</div>
            <span className="landing-trust-separator" />
            <div><Check size={17} /> جاهز للعمل فوراً</div>
            <span className="landing-trust-separator" />
            <div><Check size={17} /> تعدد الفروع</div>
          </div>
        </section>

        <section id="features" className="landing-section landing-features-section">
          <div className="landing-section-heading">
            <span className="landing-section-kicker">كل ما تحتاجه لإدارة يومك</span>
            <h2>أدوات عملية، في نظام واحد</h2>
            <p>من أول عملية بيع إلى التقارير المحاسبية، نمط يساعدك على متابعة التفاصيل بثقة.</p>
          </div>
          <div className="landing-feature-grid">
            {FEATURES.map((feature, index) => {
              const FeatureIcon = feature.icon;
              return (
                <article className="landing-feature-card" key={feature.title}>
                  <span className={`landing-feature-icon feature-color-${index + 1}`}>
                    <FeatureIcon size={22} />
                  </span>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                  <span className="landing-feature-arrow"><ArrowLeft size={17} /></span>
                </article>
              );
            })}
          </div>
        </section>

        <section id="industries" className="landing-section landing-industries-section">
          <div className="landing-section-heading">
            <span className="landing-section-kicker">مصمم لأعمالك</span>
            <h2>مجالات عمل متنوعة، وتجربة مرنة</h2>
            <p>اختر نشاطك وابدأ بتنظيم المبيعات والحسابات بما يناسب طبيعة منشأتك.</p>
          </div>
          <div className="landing-industry-grid">
            {INDUSTRIES.map((industry) => {
              const IndustryIcon = industry.icon;
              return (
                <article className="landing-industry-card" key={industry.title}>
                  <span className="landing-industry-icon"><IndustryIcon size={23} /></span>
                  <div>
                    <h3>{industry.title}</h3>
                    <p>{industry.description}</p>
                  </div>
                  <ArrowLeft className="landing-industry-arrow" size={17} />
                </article>
              );
            })}
          </div>
        </section>

        <section id="pricing" className="landing-section landing-pricing-section">
          <div className="landing-section-heading">
            <span className="landing-section-kicker">خطط مرنة لمنشأتك</span>
            <h2>ابدأ مجاناً، واختر ما يناسب نموك</h2>
            <p>ابدأ بالتجربة المجانية، وتواصل معنا لمعرفة تفاصيل باقات الأعمال والفروع المتعددة.</p>
          </div>
          <div className="landing-plan-grid">
            {PLANS.map((plan) => (
              <article className={`landing-plan-card${plan.featured ? ' is-featured' : ''}`} key={plan.name}>
                {plan.featured && <span className="landing-plan-badge">للأعمال</span>}
                <h3>باقة {plan.name}</h3>
                <div className="landing-plan-price">{plan.price}</div>
                <p className="landing-plan-description">{plan.description}</p>
                <ul>
                  {plan.features.map((feature) => (
                    <li key={feature}><Check size={16} />{feature}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  className={plan.featured ? 'landing-primary-button' : 'landing-plan-secondary'}
                  onClick={() => goToAuth('signup')}
                >
                  ابدأ الاستخدام
                  <ArrowLeft size={16} />
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-final-cta">
          <div>
            <span>ابدأ خطوتك التالية</span>
            <h2>اجعل إدارة منشأتك أوضح وأسهل مع نمط</h2>
          </div>
          <button type="button" className="landing-final-button" onClick={() => goToAuth('signup')}>
            ابدأ الاستخدام مجاناً
            <ArrowLeft size={17} />
          </button>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <a className="landing-brand" href="#home">
            <span className="landing-brand-mark"><img src="/logo.png" alt="شعار نظام نمط" /></span>
            <span className="landing-brand-copy">
              <strong>نظام نمط السحابي</strong>
              <small>Namat ERP</small>
            </span>
          </a>
          <p>حلول محاسبية سحابية تساعد منشأتك على النمو.</p>
          <span className="landing-footer-copy">© نظام نمط السحابي - Namat ERP</span>
        </div>
      </footer>
    </div>
  );
}
