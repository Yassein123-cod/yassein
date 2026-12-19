import React, { useState } from 'react';
import { Building2, CheckCircle2, Save, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import RegionFields from './RegionFields';
import GeminiKeySettings from './GeminiKeySettings';
import DailyWhatsAppSummarySettings from './DailyWhatsAppSummarySettings';
import FatooraOnboardingWizard from './FatooraOnboardingWizard';
import { organizationRegion, validRegion } from '../config/regions';
import UserBranchSettings from './UserBranchSettings';

const DEFAULT_ORGANIZATION_ADDRESS = 'المملكة العربية السعودية';

export default function OrganizationSettings({ org, userRole, membershipId, branches, branchesLoading, branchesError, onOrganizationUpdated, onOpenIndustryPresets }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const [name, setName] = useState(org.name || '');
  const [region, setRegion] = useState(() => organizationRegion(org));
  const [vatNumber, setVatNumber] = useState(org.vat_number || '');
  const [commercialRegistration, setCommercialRegistration] = useState(
    org.commercial_registration_number || ''
  );
  const [nationalAddress, setNationalAddress] = useState(
    org.address || ''
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    setSaved(false);

    const normalizedVat = vatNumber.trim();
    if (region.country_code === 'SA' && normalizedVat && !/^\d{15}$/.test(normalizedVat)) {
      setErrorMsg(t('يجب أن يتكون الرقم الضريبي من 15 رقماً بالضبط.', 'The VAT number must contain exactly 15 digits.'));
      return;
    }

    if (!validRegion(region)) {
      setErrorMsg(t('تحقق من رمز العملة واختصارها ونسبة الضريبة.', 'Check the currency code, symbol and tax rate.'));
      return;
    }

    if (!name.trim()) {
      setErrorMsg(t('اسم المنشأة مطلوب.', 'Organization name is required.'));
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('organizations')
        .update({
          name: name.trim(),
          country_code: region.country_code,
          currency_code: region.currency_code.trim(),
          currency_symbol: region.currency_symbol.trim(),
          currency: region.currency_code.trim(),
          tax_rate: Number(region.tax_rate),
          vat_number: normalizedVat || null,
          commercial_registration_number: commercialRegistration.trim() || null,
          address: nationalAddress.trim() || (region.country_code === 'SA' ? DEFAULT_ORGANIZATION_ADDRESS : null)
        })
        .eq('id', org.id)
        .select('*')
        .single();

      if (error) throw error;
      onOrganizationUpdated(data);
      setSaved(true);
    } catch (error) {
      setErrorMsg(error.message || t('تعذر حفظ بيانات المنشأة.', 'Unable to save organization details.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-3xl space-y-5" dir={dir}>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B2545] text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('إعدادات المنشأة والضريبة', 'Organization and Tax Settings')}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {t('تُحفظ البيانات مباشرة في سجل المنشأة وتُستخدم في الفواتير ورمز QR.', 'These details are saved to the organization record and used on invoices and QR codes.')}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
        {saved && (
          <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm font-semibold text-green-800">
            <CheckCircle2 className="h-4 w-4" />
            {t('تم حفظ بيانات المنشأة بنجاح.', 'Organization details saved successfully.')}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <RegionFields idPrefix="settings" value={region} onChange={setRegion} />
          <p className="text-xs text-slate-500">{t('لا تتغير نسب ضرائب الأصناف الحالية، ولا يمكن تغيير العملة بعد تسجيل حركات مالية.', 'Existing item tax rates remain unchanged, and currency cannot be changed after financial activity.')}</p>
          <div>
            <label htmlFor="organization-name" className="mb-1.5 block text-sm font-semibold text-slate-700">
              {t('الاسم التجاري للمنشأة', 'Organization Trading Name')}
            </label>
            <input
              id="organization-name"
              type="text"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
            />
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="organization-vat" className="mb-1.5 block text-sm font-semibold text-slate-700">
                {region.country_code === 'SA' ? t('الرقم الضريبي (15 رقماً)', 'VAT Number (15 digits)') : t('الرقم الضريبي', 'Tax number')}
              </label>
              <input
                id="organization-vat"
                type="text"
                inputMode="numeric"
                maxLength={region.country_code === 'SA' ? 15 : 50}
                pattern={region.country_code === 'SA' ? '[0-9]{15}' : undefined}
                dir="ltr"
                placeholder="310000000000003"
                value={vatNumber}
                onChange={(event) => setVatNumber(region.country_code === 'SA' ? event.target.value.replace(/\D/g, '') : event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-left text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
              />
            </div>

            <div>
              <label htmlFor="organization-cr" className="mb-1.5 block text-sm font-semibold text-slate-700">
                {t('رقم السجل التجاري', 'Commercial Registration Number')}
              </label>
              <input
                id="organization-cr"
                type="text"
                value={commercialRegistration}
                onChange={(event) => setCommercialRegistration(event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="organization-address" className="mb-1.5 block text-sm font-semibold text-slate-700">
              {t('عنوان المنشأة / الفرع', 'Organization / Branch Address')}
            </label>
            <textarea
              id="organization-address"
              rows={3}
              value={nationalAddress}
              onChange={(event) => setNationalAddress(event.target.value)}
              placeholder={region.country_code === 'SA' ? t(DEFAULT_ORGANIZATION_ADDRESS, 'Kingdom of Saudi Arabia') : t('عنوان المنشأة', 'Organization address')}
              className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              {t('أدخل العنوان التفصيلي للمنشأة أو الفرع.', 'Enter the full organization or branch address.')}
            </p>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-5">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-sm font-bold text-white transition hover:bg-green-800 disabled:cursor-wait disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ بيانات المنشأة', 'Save Organization Details')}
            </button>
          </div>
        </form>
      </div>
      {['owner', 'admin'].includes(userRole) && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <div>
            <h2 className="font-bold text-slate-900">{t('قوالب الأنشطة الجاهزة', 'Industry presets')}</h2>
            <p className="mt-1 text-sm text-slate-600">{t('أضف حسابات وأصنافاً مقترحة دون حذف بياناتك الحالية.', 'Add suggested accounts and items without removing existing data.')}</p>
          </div>
          <button type="button" onClick={onOpenIndustryPresets} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800">
            <Sparkles className="h-4 w-4" />{t('قوالب الأنشطة الجاهزة', 'Industry presets')}
          </button>
        </div>
      )}
      {['owner', 'admin'].includes(userRole) && <UserBranchSettings key={org.id} orgId={org.id} branches={branches} />}
      {region.country_code === 'SA' && (['owner', 'admin'].includes(userRole) && membershipId ? (
        <FatooraOnboardingWizard key={`${org.id}:${membershipId}`} org={org} branches={branches} branchesLoading={branchesLoading} branchesError={branchesError} membershipId={membershipId}
          marketChanged={region.country_code !== (org.country_code ?? 'SA')} />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">{t('معالج فاتورة متاح لمالك المنشأة أو مسؤولها.', 'The Fatoora onboarding wizard is available to organization owners and admins.')}</div>
      ))}
      {region.country_code === 'EG' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
          <h2 className="mb-2 text-base font-bold text-slate-900">{t('الفوترة الإلكترونية المصرية (ETA)', 'Egyptian e-invoicing (ETA)')}</h2>
          <p>{t('تستخدم مصر منظومتي الفاتورة والإيصال الإلكتروني التابعتين لمصلحة الضرائب المصرية. إعداد ضريبة 14% لا يعني تفعيل الربط؛ التكامل مع ETA غير متاح حالياً.', 'Egypt uses the Egyptian Tax Authority e-invoice and e-receipt systems. Configuring 14% VAT does not activate integration; ETA integration is not yet available.')}</p>
          <a href="https://sdk.invoicing.eta.gov.eg/start/" target="_blank" rel="noopener noreferrer" className="mt-3 inline-block font-bold text-emerald-700 underline">{t('دليل البدء الرسمي لمنظومة ETA', 'Official ETA getting-started guide')}</a>
        </div>
      )}
      <GeminiKeySettings orgId={org.id} />
      {['owner', 'admin'].includes(userRole) && <DailyWhatsAppSummarySettings key={org.id} org={org} />}
    </section>
  );
}
