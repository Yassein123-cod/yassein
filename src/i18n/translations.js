import { annualPrice, MARKET_PRICES } from '../seo/metadata.js';

export const DEFAULT_LANGUAGE = 'ar';
export const LANGUAGE_STORAGE_KEY = 'namat-language';

export function pricingFaqAnswer(language, market) {
  const prices = MARKET_PRICES[market];
  const yearly = (price) => annualPrice(price).toLocaleString('en-US');
  if (market === 'EG') {
    return language === 'en'
      ? `Individual starts at ${prices.individual} EGP/month or ${yearly(prices.individual)} EGP/year; Professional at ${prices.professional} EGP/month or ${yearly(prices.professional)} EGP/year; and Business at ${prices.business.toLocaleString('en-US')} EGP/month or ${yearly(prices.business)} EGP/year. Annual prices include the 10% discount, rounded to whole pounds. Each includes a 15-day free trial.`
      : `تبدأ الفردية من ${prices.individual} جنيه شهرياً أو ${yearly(prices.individual)} جنيه سنوياً، والاحترافية من ${prices.professional} جنيه شهرياً أو ${yearly(prices.professional)} جنيه سنوياً، والأعمال من ${prices.business.toLocaleString('en-US')} جنيه شهرياً أو ${yearly(prices.business)} جنيه سنوياً. تشمل الأسعار السنوية خصم 10% مع التقريب لأقرب جنيه، وتشمل كل باقة تجربة مجانية لمدة 15 يوماً.`;
  }
  return language === 'en'
    ? `Individual is ${prices.basic} SAR/month or ${yearly(prices.basic)} SAR/year: 1 branch only; Professional is ${prices.standard} SAR/month or ${yearly(prices.standard)} SAR/year: Up to 5 branches; and Business is ${prices.comprehensive} SAR/month or ${yearly(prices.comprehensive)} SAR/year: Up to 15 branches (expandable). Basic includes ZATCA Phase 1 (QR); Standard and Comprehensive include Phase 1 & 2 (integration planned). Annual prices include the 10% discount, rounded to whole riyals. Each includes a 15-day free trial.`
    : `الفردية ${prices.basic} ريال شهرياً أو ${yearly(prices.basic)} ريال سنوياً: 1 فرع فقط، والاحترافية ${prices.standard} ريال شهرياً أو ${yearly(prices.standard)} ريال سنوياً: حتى 5 فروع، والأعمال ${prices.comprehensive} ريال شهرياً أو ${yearly(prices.comprehensive)} ريال سنوياً: حتى 15 فرعاً (قابلة للزيادة). تشمل الفردية الفوترة الإلكترونية ZATCA المرحلة الأولى (QR)، والاحترافية والأعمال المرحلة الأولى والثانية (الربط مخطط له). تشمل الأسعار السنوية خصم 10% مع التقريب لأقرب ريال، وتشمل كل باقة تجربة مجانية لمدة 15 يوماً.`;
}

export const FAQ_TRANSLATIONS = {
  ar: {
    title: 'الأسئلة الشائعة',
    description: 'إجابات سريعة عن استخدام نظام نمط السحابي.',
    questions: [
      {
        question: 'هل نظام نمط مناسب لحجم منشأتي؟',
        answer: 'نعم، صُمم نظام نمط السحابي ليناسب المنشآت الصغيرة والمتوسطة ومراكز الخدمات والمحلات التجارية ومتعددة الفروع، مع إمكانية التوسع وإضافة فروع ومستخدمين في أي وقت.'
      },
      {
        question: 'هل الانتقال إلى نمط صعب؟',
        answer: 'لا على الإطلاق؛ بمجرد اختيار نشاطك التجاري يقوم النظام بتجهيز شجرة الحسابات والأصناف الافتراضية تلقائياً في ثوانٍ، مع وجود مساعد نمط الذكي لإرشادك خطوة بخطوة.'
      },
      {
        question: 'هل يستمر الدعم الفني بعد الاشتراك؟',
        answer: 'نعم، يحصل جميع المشتركين على دعم فني خلال ساعات العمل الرسمية وتحديثات دورية مجانية للنظام دون أي تكاليف إضافية.'
      },
      {
        question: 'هل نمط متوافق مع متطلبات الفوترة الإلكترونية (ZATCA)؟',
        answer: 'نعم، يدعم النظام الفواتير الضريبية المبسطة متضمنة رمز الاستجابة السريعة QR والرقم الضريبي والباركود وفق اشتراطات هيئة الزكاة والضريبة والجمارك.'
      },
      {
        question: 'هل يمكنني استخدام نمط لنقاط البيع (POS)؟',
        answer: 'نعم، يتضمن النظام شاشة نقاط بيع سريعة تدعم الدفع النقدي والشبكة وتصدر القيود المحاسبية والفواتير تلقائياً.'
      },
      {
        question: 'كم تكلفة الاشتراك في نمط؟',
        answer: pricingFaqAnswer('ar', 'SA')
      }
    ]
  },
  en: {
    title: 'Frequently asked questions',
    description: 'Quick answers about using Namat Cloud ERP.',
    questions: [
      {
        question: 'Is Namat suitable for the size of my business?',
        answer: 'Yes. Namat Cloud ERP is designed for small and medium businesses, service centers, retail stores, and multi-branch organizations. You can expand and add branches or users at any time.'
      },
      {
        question: 'Is it difficult to switch to Namat?',
        answer: 'Not at all. Once you select your business activity, the system automatically prepares a chart of accounts and default items in seconds. Namat AI Assistant is also available to guide you step by step.'
      },
      {
        question: 'Is technical support available after subscribing?',
        answer: 'Support during official business hours is available to all subscribers, with regular system updates at no additional cost.'
      },
      {
        question: 'Does Namat comply with ZATCA e-invoicing requirements?',
        answer: 'Yes. The system supports simplified tax invoices with a QR code, tax registration number, and barcode in line with the requirements of the Zakat, Tax and Customs Authority.'
      },
      {
        question: 'Can I use Namat as a point-of-sale (POS) system?',
        answer: 'Yes. Namat includes a fast POS screen that supports cash and card payments and automatically creates accounting entries and invoices.'
      },
      {
        question: 'How much does a Namat subscription cost?',
        answer: pricingFaqAnswer('en', 'SA')
      }
    ]
  }
};

export const MARKETING_TRANSLATIONS = {
  ar: {
    announcement: '✨ نمط وجهتك المحاسبية الذكية — أدر مبيعاتك، فروعك، وفواتيرك الضريبية (ZATCA) بذكاء وسهولة في مكان واحد  •  🎁 ابدأ تجربتك المجانية الآن لمدة 15 يوماً بدون بطاقة بنكية  •  🤖 مدعوم بمساعد نمط الذكي لإنجاز قيودك وخدماتك في ثوانٍ',
    whyTitle: 'لماذا يختار أصحاب المنشآت نمط؟',
    whyDescription: 'أدوات عملية تجمع الإدارة المالية والمبيعات في تجربة واحدة واضحة.',
    features: [
      {
        title: 'مساعد نمط الذكي',
        description: 'نفّذ عملياتك المحاسبية، أضف خدماتك، واستعلم عن أرباحك الفورية بالأوامر المباشرة دون تعقيد.'
      },
      {
        title: 'تأسيس فوري حسب نشاطك',
        description: 'اختر نشاطك التجاري ليولّد النظام شجرة الحسابات والخدمات الافتراضية تلقائياً في ثوانٍ.'
      },
      {
        title: 'عزل مالي دقيق للفروع',
        description: 'صندوق نقدية مستقل وحركة نقاط بيع منفصلة لكل فرع تمنع تداخل العهد وتسهّل المطابقة.'
      },
      {
        title: 'متوافق مع متطلبات الزكاة والضريبة (ZATCA)',
        description: 'فواتير ضريبية مبسطة متضمنة رمز QR والباركود الخطي وتقارير ضريبية جاهزة.'
      },
      {
        title: 'انتقال سلس من البرامج القديمة',
        description: 'مركز استيراد من Excel لنقل الأصناف والعملاء والأرصدة الافتتاحية بضغطة زر.'
      },
      {
        title: 'واجهة ثنائية اللغة وأرقام قياسية',
        description: 'تبديل فوري بين العربية والإنجليزية مع توحيد الأرقام الإنجليزية (0-9) لوضوح القراءة المحاسبية.'
      }
    ]
  },
  en: {
    announcement: '✨ Namat: Your Smart Accounting Destination — Manage sales, branches & ZATCA e-invoices effortlessly  •  🎁 Start your 15-day free trial today with no credit card required  •  🤖 Powered by Namat AI Assistant to automate entries & items in seconds',
    whyTitle: 'Why do business owners choose Namat?',
    whyDescription: 'Practical tools that bring financial management and sales together in one clear experience.',
    features: [
      {
        title: 'Namat AI Copilot',
        description: 'Run accounting tasks, add services, and check live profits using simple direct commands.'
      },
      {
        title: 'Instant setup for your industry',
        description: 'Choose your business activity and Namat creates a tailored chart of accounts and default services in seconds.'
      },
      {
        title: 'Clear financial separation by branch',
        description: 'Each branch gets an independent cash drawer and POS activity to prevent commingling and simplify reconciliation.'
      },
      {
        title: 'ZATCA-ready tax invoicing',
        description: 'Create simplified tax invoices with QR codes, linear barcodes, and ready-to-use tax reports.'
      },
      {
        title: 'A smooth move from legacy systems',
        description: 'Use the Excel import center to bring in items, customers, and opening balances in a few clicks.'
      },
      {
        title: 'Bilingual interface and clear numbers',
        description: 'Switch instantly between Arabic and English, with consistent Western digits (0–9) for clear accounting.'
      }
    ]
  }
};

export function getLanguageDirection(language) {
  return language === 'ar' ? 'rtl' : 'ltr';
}

export function translate(language, arabicText, englishText = arabicText) {
  return language === 'en' ? englishText : arabicText;
}
