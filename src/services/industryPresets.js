const account = (type, ar, en) => ({ type, ar, en });
const item = (ar, en, type, sa, eg) => ({ ar, en, type, prices: { SA: sa, EG: eg }, taxRate: 15 });

export const INDUSTRY_PRESETS = [
  {
    id: 'salon_spa', icon: '💆', ar: 'مراكز التجميل والسبا', en: 'Spas, Salons & Wellness',
    descriptionAr: 'خدمات العناية والاسترخاء والباقات.', descriptionEn: 'Wellness, beauty and subscription services.',
    accounts: [
      account('revenue', 'إيرادات جلسات العناية والاسترخاء', 'Wellness service revenue'),
      account('revenue', 'إيرادات باقات الاشتراك', 'Subscription package revenue'),
      account('expense', 'مصروفات الزيوت ومستلزمات العناية', 'Oils and beauty supplies'),
      account('expense', 'عمولات أخصائيي العناية', 'Wellness specialist commissions')
    ],
    items: [
      item('جلسة مساج استرخائي', 'Relaxation massage', 'service', 230, 900),
      item('جلسة مساج الأحجار الساخنة', 'Hot stone massage', 'service', 280, 1100),
      item('حمام مغربي', 'Moroccan bath', 'service', 250, 950),
      item('تنظيف بشرة عميق', 'Deep facial cleansing', 'service', 175, 700),
      item('جلسة عناية بالقدمين', 'Foot care session', 'service', 120, 450),
      item('باقة اشتراك العناية الشهرية', 'Monthly wellness package', 'service', 800, 3000)
    ]
  },
  {
    id: 'medical_clinics', icon: '🩺', ar: 'العيادات والمراكز الطبية', en: 'Medical Clinics',
    descriptionAr: 'خدمات الكشف والعلاج والفحوصات.', descriptionEn: 'Consultations, therapy and diagnostics.',
    accounts: [
      account('revenue', 'إيرادات خدمات العيادات', 'Clinic service revenue'),
      account('revenue', 'إيرادات الفحوصات الطبية', 'Diagnostic revenue'),
      account('expense', 'مصروفات المستلزمات الطبية', 'Medical supplies'),
      account('expense', 'عمولات الأطباء', 'Doctor commissions')
    ],
    items: [
      item('كشف استشاري', 'Consultant consultation', 'service', 300, 900),
      item('كشف أخصائي', 'Specialist consultation', 'service', 200, 600),
      item('جلسة علاج طبيعي', 'Physiotherapy session', 'service', 180, 500),
      item('تحليل مخبري', 'Laboratory test', 'service', 120, 350),
      item('فحص أشعة', 'Imaging examination', 'service', 250, 750),
      item('مراجعة طبية', 'Follow-up consultation', 'service', 100, 300)
    ]
  },
  {
    id: 'retail', icon: '🛒', ar: 'المتاجر والتجزئة', en: 'Retail & Mini-Markets',
    descriptionAr: 'منتجات استهلاكية ومبيعات التجزئة والجملة.', descriptionEn: 'Everyday products, retail and wholesale sales.',
    accounts: [
      account('revenue', 'إيرادات مبيعات التجزئة', 'Retail sales revenue'),
      account('revenue', 'إيرادات مبيعات الجملة', 'Wholesale sales revenue'),
      account('expense', 'تكلفة مبيعات التجزئة', 'Retail cost of goods sold'),
      account('expense', 'مصروفات توالف المخزون', 'Inventory spoilage expense')
    ],
    items: [
      item('مياه شرب معبأة', 'Bottled drinking water', 'product', 2, 8),
      item('حليب طويل الأجل', 'Long-life milk', 'product', 7, 45),
      item('أرز معبأ', 'Packaged rice', 'product', 18, 85),
      item('زيت طعام', 'Cooking oil', 'product', 15, 95),
      item('مناديل ورقية', 'Paper tissues', 'product', 8, 35),
      item('قهوة مطحونة', 'Ground coffee', 'product', 25, 150)
    ]
  },
  {
    id: 'restaurant_cafe', icon: '☕', ar: 'المطاعم والكافيهات', en: 'Restaurants & Cafes',
    descriptionAr: 'وجبات ومشروبات وحلويات.', descriptionEn: 'Meals, drinks and desserts.',
    accounts: [
      account('revenue', 'إيرادات الوجبات والمشروبات', 'Food and beverage revenue'),
      account('expense', 'مصروفات المواد الخام للمطعم', 'Restaurant ingredients'),
      account('expense', 'مصروفات التغليف', 'Packaging expense'),
      account('expense', 'مصروفات التوصيل', 'Delivery expense')
    ],
    items: [
      item('وجبة برجر كلاسيك', 'Classic burger meal', 'product', 35, 180),
      item('وجبة دجاج مشوي', 'Grilled chicken meal', 'product', 40, 220),
      item('قهوة ساخنة', 'Hot coffee', 'product', 16, 75),
      item('عصير فواكه بارد', 'Cold fruit juice', 'product', 18, 85),
      item('قطعة كيك', 'Cake slice', 'product', 20, 95),
      item('سلطة خضراء', 'Green salad', 'product', 22, 100)
    ]
  },
  {
    id: 'services', icon: '🛠️', ar: 'الخدمات والمقاولات', en: 'Services & Contracting',
    descriptionAr: 'استشارات وصيانة وتوريد وتركيب.', descriptionEn: 'Consulting, maintenance, supply and installation.',
    accounts: [
      account('revenue', 'إيرادات الاستشارات والعقود', 'Consulting and contract revenue'),
      account('revenue', 'إيرادات التوريد والتركيب', 'Supply and installation revenue'),
      account('expense', 'مصروفات مقاولي الباطن', 'Subcontractor expense'),
      account('expense', 'مصروفات المواد والمعدات', 'Materials and equipment expense')
    ],
    items: [
      item('استشارة مهنية', 'Professional consultation', 'service', 500, 2000),
      item('عقد صيانة شهري', 'Monthly maintenance contract', 'service', 1200, 5000),
      item('زيارة فنية', 'Technical site visit', 'service', 250, 1000),
      item('توريد وتركيب معدات', 'Equipment supply and installation', 'service', 2500, 10000),
      item('خدمة إصلاح', 'Repair service', 'service', 350, 1500),
      item('إدارة مشروع', 'Project management', 'service', 3000, 12000)
    ]
  }
];

export function presetPayload(preset, accountIndexes, itemIndexes, countryCode) {
  if (!INDUSTRY_PRESETS.includes(preset)) throw new Error('INVALID_INDUSTRY_PRESET');
  if (!['SA', 'EG'].includes(countryCode)) throw new Error('UNSUPPORTED_PRESET_MARKET');
  const pick = (entries, indexes) => entries.filter((_, index) => indexes.includes(index));
  return {
    p_preset_id: preset.id,
    p_accounts: pick(preset.accounts, accountIndexes).map(({ type, ar, en }) => ({ type, name_ar: ar, name_en: en })),
    p_items: pick(preset.items, itemIndexes).map(({ ar, en, type, prices }) => ({
      name_ar: ar, name_en: en, item_type: type, sale_price: prices[countryCode]
    }))
  };
}

export async function applyIndustryPreset(client, orgId, preset, accountIndexes, itemIndexes, countryCode) {
  const { data, error } = await client.rpc('apply_industry_preset', {
    p_org_id: orgId, ...presetPayload(preset, accountIndexes, itemIndexes, countryCode)
  });
  if (error) throw error;
  return data;
}
