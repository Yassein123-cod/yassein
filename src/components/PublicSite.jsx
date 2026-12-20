import React from 'react';
import { Mail, MessageCircle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { MarketSwitcher, useMarket } from '../i18n/MarketContext';
import { publicPath } from '../seo/metadata';
import './LandingPage.css';

const SUPPORT_EMAIL = 'support@namat.cloud';

export function PublicLanguageToggle({ path }) {
  const { language } = useLanguage();
  return <a className="landing-language-toggle" href={publicPath(path, language === 'ar' ? 'en' : 'ar')} hrefLang={language === 'ar' ? 'en' : 'ar'}>{language === 'ar' ? 'English' : 'العربية'}</a>;
}

function whatsappUrl(message, market) {
  return `https://wa.me/${market === 'EG' ? '201097725946' : '966566796632'}?text=${encodeURIComponent(message)}`;
}

export function FloatingWhatsApp() {
  const { t } = useLanguage();
  const { market } = useMarket();
  return (
    <a className="public-whatsapp-float" href={whatsappUrl(t('مرحباً، أود الاستفسار عن نظام نمط.', 'Hello, I would like to ask about Namat.'), market)}
      target="_blank" rel="noopener noreferrer" aria-label={t('تواصل معنا عبر واتساب', 'Contact us on WhatsApp')}>
      <MessageCircle size={25} aria-hidden="true" />
    </a>
  );
}

export function PublicFooter() {
  const { t, language } = useLanguage();
  const { market } = useMarket();
  return (
    <footer className="landing-footer">
      <div className="landing-footer-inner">
        <div className="landing-footer-about">
          <a className="landing-brand" href={publicPath('/', language)}>
            <span className="landing-brand-mark"><img src="/logo.png" alt="" /></span>
            <span className="landing-brand-copy"><strong>{t('نظام نمط السحابي', 'Namat Cloud ERP')}</strong><small>{t('نمط ERP', 'Namat ERP')}</small></span>
          </a>
          <p>{t('اسم المنشأة: [الاسم القانوني] - سجل تجاري: [رقم السجل]', 'Legal name: [name] - CR: [number]')}</p>
          <p>{t('حلول محاسبية سحابية تساعد منشأتك على النمو.', 'Cloud accounting solutions to help your business grow.')}</p>
        </div>
        <div className="landing-footer-column">
          <h2>{t('المنتج', 'Product')}</h2>
          <a href={publicPath('/features', language)}>{t('المميزات', 'Features')}</a>
          <a href={publicPath('/pricing', language)}>{t('الباقات والأسعار', 'Plans and pricing')}</a>
          <a href={publicPath('/faq', language)}>{t('الأسئلة الشائعة', 'FAQ')}</a>
          <a href={publicPath('/blog', language)}>{t('المدونة', 'Blog')}</a>
        </div>
        <div className="landing-footer-column">
          <h2>{t('القانوني', 'Legal')}</h2>
          <a href={publicPath('/privacy', language)}>{t('سياسة الخصوصية', 'Privacy policy')}</a>
          <a href={publicPath('/terms', language)}>{t('شروط الاستخدام', 'Terms of use')}</a>
        </div>
        <div className="landing-footer-column">
          <h2>{t('تواصل معنا', 'Contact us')}</h2>
          <a href={whatsappUrl(t('مرحباً، أود الاستفسار عن نظام نمط.', 'Hello, I would like to ask about Namat.'), market)} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> {t('واتساب', 'WhatsApp')}</a>
          <a href={`mailto:${SUPPORT_EMAIL}`}><Mail size={16} /> {SUPPORT_EMAIL}</a>
        </div>
      </div>
      <div className="landing-footer-copy">{t('© نظام نمط السحابي - نمط ERP', '© Namat Cloud ERP')}</div>
    </footer>
  );
}

export function ContactSection() {
  const { t } = useLanguage();
  const { market } = useMarket();
  return (
    <section id="contact" className="landing-contact" aria-labelledby="contact-title">
      <h2 id="contact-title">{t('تواصل معنا', 'Contact us')}</h2>
      <p>{t('يسعدنا الإجابة عن استفساراتك حول نظام نمط.', 'We are happy to answer your questions about Namat.')}</p>
      <div>
        <a className="landing-primary-button" href={whatsappUrl(t('مرحباً، أود الاستفسار عن نظام نمط.', 'Hello, I would like to ask about Namat.'), market)} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} /> {t('تواصل عبر واتساب', 'Chat on WhatsApp')}</a>
        <a className="landing-contact-email" href={`mailto:${SUPPORT_EMAIL}`}><Mail size={18} /> {SUPPORT_EMAIL}</a>
      </div>
    </section>
  );
}

const legalContent = {
  privacy: {
    title: ['سياسة الخصوصية', 'Privacy policy'],
    intro: ['توضح هذه السياسة كيفية معالجة البيانات الشخصية عند استخدام نظام نمط وطرق التواصل بشأنها.', 'This policy explains how personal data is processed when using Namat and how to contact us about it.'],
    sections: [
      ['البيانات التي نجمعها', 'Data we collect', 'قد تشمل بيانات الحساب والتواصل، وبيانات المنشأة والمستخدمين، والبيانات المالية والفواتير التي تدخلها، وبيانات الاستخدام اللازمة لتشغيل الخدمة وحمايتها.', 'Data may include account and contact details, business and user information, financial data and invoices you enter, and usage data needed to operate and protect the service.'],
      ['أغراض المعالجة ومشاركة البيانات', 'Purposes and sharing', 'نستخدم البيانات لتقديم الخدمة وإدارة الحساب والدعم الفني وحماية النظام والوفاء بالالتزامات النظامية. قد تتم معالجتها بواسطة مقدمي خدمات الاستضافة والتقنية بالقدر اللازم لتقديم الخدمة أو مشاركتها عند وجود متطلب نظامي.', 'We use data to provide the service, manage accounts and support, protect the system, and meet legal obligations. Hosting and technology providers may process data as needed to provide the service, or data may be disclosed when legally required.'],
      ['حماية البيانات والاحتفاظ بها', 'Security and retention', 'نستخدم اتصالاً مشفراً وتدابير للتحكم في الوصول ونسخاً احتياطية تلقائية. نحتفظ بالبيانات للمدة اللازمة لتقديم الخدمة والوفاء بالالتزامات النظامية، مع مراعاة مدد الاحتفاظ الواجبة.', 'We use encrypted connections, access controls, and automatic backups. Data is retained as needed to provide the service and meet applicable legal retention obligations.'],
      ['حقوق أصحاب البيانات', 'Your data rights', 'وفق نظام حماية البيانات الشخصية السعودي وضوابطه، يمكنك طلب الاطلاع على بياناتك أو الحصول عليها أو تصحيحها أو إتلافها، وسحب الموافقة حيث تكون أساس المعالجة، وذلك وفق الشروط والاستثناءات النظامية. للتقدم بطلب أو شكوى راسل support@namat.cloud؛ وقد نحتاج للتحقق من هويتك. ولك حق تقديم شكوى إلى الجهة المختصة وفق النظام.', 'Subject to the Saudi Personal Data Protection Law and its regulations, you may request access to, a copy of, correction or destruction of your data, and withdraw consent where consent is the basis for processing, subject to legal conditions and exceptions. To make a request or complaint, email support@namat.cloud; we may need to verify your identity. You may also complain to the competent authority.'],
      ['بيانات عملائك', 'Your customers’ data', 'أنت مسؤول عن وجود الأساس النظامي لإدخال بيانات عملائك وموظفيك واستخدامها، وعن إبلاغهم بحقوقهم وفق الأنظمة ذات الصلة.', 'You are responsible for having a lawful basis to enter and use your customers’ and employees’ data and for informing them of their rights under applicable law.']
    ]
  },
  terms: {
    title: ['شروط الاستخدام', 'Terms of use'],
    intro: ['تنظم هذه الشروط استخدام نظام نمط والخدمات المرتبطة به.', 'These terms govern use of Namat and its related services.'],
    sections: [
      ['الحساب والاستخدام', 'Account and use', 'يلتزم المستخدم بتقديم بيانات صحيحة وحماية بيانات الدخول واستخدام النظام بما يتوافق مع الأنظمة المعمول بها، وهو مسؤول عن صلاحيات مستخدمي منشأته.', 'You agree to provide accurate information, protect your login credentials, and use the service in accordance with applicable laws. You are responsible for your organization’s user permissions.'],
      ['التجربة والاشتراك', 'Trial and subscription', 'تتوفر تجربة مجانية كاملة المميزات لمدة 15 يوماً دون بطاقة ائتمان. بعد انتهائها تبقى بياناتك محفوظة ويمكنك الترقية إلى باقة مدفوعة للاستمرار في إصدار الفواتير والقيود. تخضع الأسعار والتجديد لتفاصيل الباقة المتفق عليها عند الاشتراك.', 'A full-featured 15-day free trial is available without a credit card. After it ends, your data remains saved and you can upgrade to a paid plan to continue issuing invoices and journal entries. Pricing and renewal are subject to the plan agreed at subscription.'],
      ['ملكية بيانات العميل', 'Customer data ownership', 'تبقى بيانات العميل التي يدخلها إلى النظام ملكاً له. يستخدمها نمط بالقدر اللازم لتقديم الخدمة وحمايتها والوفاء بالالتزامات النظامية، وفق سياسة الخصوصية.', 'Customer data entered into the system remains the customer’s property. Namat uses it as necessary to provide and protect the service and meet legal obligations, in accordance with the privacy policy.'],
      ['الدعم الفني', 'Technical support', 'دعم فني خلال ساعات العمل الرسمية عبر support@namat.cloud أو واتساب. تعتمد معالجة الطلبات على طبيعتها وتفاصيل الاشتراك.', 'Support during official business hours is available through support@namat.cloud or WhatsApp. Handling depends on the nature of the request and subscription details.'],
      ['التحديثات', 'Updates', 'قد تُحدّث الخدمة أو هذه الشروط عند الحاجة. يرجى مراجعة الشروط والسياسة دورياً، مع مراعاة أي إشعار تقتضيه الأنظمة المعمول بها.', 'The service or these terms may be updated when needed. Please review these terms and the policy periodically, subject to any notice required by applicable law.']
    ]
  }
};

export function LegalPage({ type }) {
  const { language, t } = useLanguage();
  const content = legalContent[type];
  return (
    <div className="landing-page" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <header className="legal-header">
        <a className="landing-brand" href={publicPath('/', language)}><span className="landing-brand-mark"><img src="/logo.png" alt="" /></span><strong>{t('نظام نمط السحابي', 'Namat Cloud ERP')}</strong></a>
        <div className="public-header-actions"><MarketSwitcher /><PublicLanguageToggle path={`/${type}`} /></div>
      </header>
      <main className="legal-content">
        <a href={publicPath('/', language)}>{t('العودة للرئيسية', 'Back to home')}</a>
        <h1>{t(...content.title)}</h1>
        <p>{t(...content.intro)}</p>
        {content.sections.map(([title, titleEn, text, textEn]) => (
          <section key={title}><h2>{t(title, titleEn)}</h2><p>{t(text, textEn)}</p></section>
        ))}
        <p><a href="mailto:support@namat.cloud">support@namat.cloud</a></p>
      </main>
      <PublicFooter />
      <FloatingWhatsApp />
    </div>
  );
}
