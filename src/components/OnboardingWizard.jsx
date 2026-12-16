import React, { useState } from 'react';
import { Building2, Sparkles, ArrowLeft, ArrowRight, Loader2, LogOut } from 'lucide-react';
import { createWorkspaceTenant } from '../services/onboardingService';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { useMarket } from '../i18n/MarketContext';
import LanguageToggle from './LanguageToggle';
import RegionFields from './RegionFields';
import { regionDefaults, validRegion } from '../config/regions';

export default function OnboardingWizard({ authUser, onComplete }) {
  const { language, t } = useLanguage();
  const { market } = useMarket();
  const ContinueArrow = language === 'ar' ? ArrowLeft : ArrowRight;
  const [orgName, setOrgName] = useState('');
  const [businessType, setBusinessType] = useState('salon_spa');
  const [ownerName, setOwnerName] = useState(authUser?.user_metadata?.full_name || '');
  const [city, setCity] = useState('');
  const [region, setRegion] = useState(() => regionDefaults(market));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validRegion(region)) {
      setErrorMsg(t('تحقق من رمز العملة واختصارها ونسبة الضريبة.', 'Check the currency code, symbol and tax rate.'));
      return;
    }
    setLoading(true);
    setErrorMsg('');

    try {
      const workspace = await createWorkspaceTenant({
        orgName,
        businessType,
        ownerName,
        city,
        region,
        authUser
      });
      onComplete(workspace);
    } catch (err) {
      setErrorMsg(err.message || t('حدث خطأ أثناء تأسيس المنشأة', 'An error occurred while setting up the business'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="relative min-h-screen bg-slate-950 flex items-center justify-center p-6 font-sans">
      <div className="absolute top-5" style={{ insetInlineEnd: '1.25rem' }}>
        <LanguageToggle className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm" />
      </div>
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl p-8 border border-slate-200">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-600 p-2.5 rounded-2xl text-white">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">{t('تأسيس منشأتك في نمط', 'Set up your business with Namat')}</h1>
              <p className="text-xs text-slate-500" dir="ltr">{authUser?.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="text-xs text-slate-400 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('خروج', 'Log out')}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <RegionFields idPrefix="onboarding" value={region} onChange={setRegion} />
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('اسم المنشأة / العلامة التجارية', 'Business or brand name')}</label>
            <input
              type="text"
              required
              placeholder={t('مثال: صالون الجمال / مؤسسة الرياض التجارية', 'Example: Beauty Salon / Riyadh Trading Company')}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('طبيعة النشاط التجاري', 'Business type')}</label>
            <select
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            >
              <option value="salon_spa">{t('مراكز العناية والسبا', 'Salons and spas')}</option>
              <option value="medical_clinics">{t('العيادات والمراكز الطبية', 'Medical clinics')}</option>
              <option value="restaurant_cafe">{t('المطاعم والكافيهات', 'Restaurants and cafes')}</option>
              <option value="retail">{t('التجارة والتجزئة', 'Retail')}</option>
              <option value="services">{t('الخدمات والمؤسسات', 'Services and organizations')}</option>
              <option value="custom">{t('نشاط مخصص', 'Custom business')}</option>
            </select>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {t('بعد إنشاء المنشأة يمكنك اختيار قالب جاهز ومعاينة عناصره أو تخطيه.', 'After creating your business, you can preview a preset or skip it.')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('اسم المدير / المالك', 'Manager / owner name')}</label>
              <input
                type="text"
                required
                placeholder={t('ياسين احمد', 'Yaseen Ahmad')}
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('مدينة الفرع الرئيسي', 'Main branch city')}</label>
              <input
                type="text"
                required
                placeholder={t('مدينة الفرع', 'Branch city')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold rounded-xl shadow-lg flex items-center justify-center gap-2 transition cursor-pointer mt-4"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('جاري تجهيز الحسابات والفرع...', 'Setting up accounts and branch...')}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{t('تجهيز المنشأة والدخول', 'Set up business and continue')}</span>
                <ContinueArrow className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}