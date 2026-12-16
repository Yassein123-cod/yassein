import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { supabase } from '../lib/supabase';
import { currencyLabel, organizationRegion } from '../config/regions';
import { INDUSTRY_PRESETS, applyIndustryPreset } from '../services/industryPresets';

export default function IndustryPresetWizard({ org, onClose, onApplied, welcome = false }) {
  const { language, t } = useLanguage();
  const [selectedId, setSelectedId] = useState(INDUSTRY_PRESETS.some((preset) => preset.id === org.business_type) ? org.business_type : '');
  const [accounts, setAccounts] = useState(null);
  const [items, setItems] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const preset = INDUSTRY_PRESETS.find((entry) => entry.id === selectedId);
  const region = organizationRegion(org);
  const supportedMarket = (region.country_code === 'SA' && region.currency_code.trim() === 'SAR') ||
    (region.country_code === 'EG' && region.currency_code.trim() === 'EGP');
  const selectedAccounts = accounts ?? preset?.accounts.map((_, index) => index) ?? [];
  const selectedItems = items ?? preset?.items.map((_, index) => index) ?? [];
  const toggle = (current, set, index) => set(current.includes(index) ? current.filter((value) => value !== index) : [...current, index]);

  const apply = async () => {
    if (!preset || saving) return;
    setSaving(true);
    setError('');
    try {
      const applied = await applyIndustryPreset(supabase, org.id, preset, selectedAccounts, selectedItems, region.country_code);
      setResult(applied);
      onApplied(preset.id);
    } catch (failure) {
      const message = String(failure?.message || '');
      setError(failure?.code === 'PGRST202' || message.includes('apply_industry_preset')
        ? t('القوالب غير متاحة بعد؛ يلزم تطبيق ترحيل قاعدة البيانات.', 'Presets are unavailable until the database migration is applied.')
        : message.includes('PRESET_PARENT_ACCOUNT_MISSING')
          ? t('يلزم وجود حسابي الإيرادات والمصروفات الرئيسيين النشطين كمجموعتين قبل إضافة الحسابات.', 'Active revenue and expense root groups are required before adding accounts.')
          : message.includes('PRESET_PERMISSION_DENIED')
            ? t('تطبيق القوالب متاح لمالك المنشأة أو مسؤولها فقط.', 'Only an organization owner or admin can apply presets.')
            : message || t('تعذر تطبيق القالب؛ لم تُحفظ أي تغييرات.', 'Unable to apply the preset; no changes were saved.'));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section role="dialog" aria-modal="true" aria-labelledby="industry-preset-title" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 p-5 sm:p-6">
          <div>
            <div className="mb-1 flex items-center gap-2 text-emerald-700"><Sparkles className="h-5 w-5" /><span className="text-xs font-bold">{t('تهيئة ذكية', 'Smart setup')}</span></div>
            <h2 id="industry-preset-title" className="text-xl font-extrabold text-slate-900">{t('قوالب الأنشطة الجاهزة', 'Industry presets')}</h2>
            <p className="mt-1 text-sm text-slate-500">{t('اختر نشاطك وحدد ما تريد إضافته؛ لن نحذف بياناتك الحالية.', 'Choose an industry and what to add; existing data is never removed.')}</p>
          </div>
          <button type="button" disabled={saving} onClick={onClose} aria-label={t('إغلاق', 'Close')} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
        </header>
        <div className="overflow-y-auto p-5 sm:p-6">
          {result ? (
            <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
              <CheckCircle2 className="mb-3 h-8 w-8" />
              <h3 className="text-lg font-bold">{t('تم تطبيق القالب بنجاح', 'Preset applied successfully')}</h3>
              <p className="mt-2 text-sm">{t(`أضيف ${result.accounts_added} حساب و${result.items_added} صنف/خدمة. تم تجاوز ${result.accounts_skipped} حساب و${result.items_skipped} صنف موجود.`, `Added ${result.accounts_added} accounts and ${result.items_added} items. Skipped ${result.accounts_skipped} existing accounts and ${result.items_skipped} existing items.`)}</p>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {INDUSTRY_PRESETS.map((entry) => (
                  <button key={entry.id} type="button" aria-pressed={selectedId === entry.id} onClick={() => { setSelectedId(entry.id); setAccounts(null); setItems(null); setError(''); }}
                    className={`rounded-2xl border p-4 text-start transition ${selectedId === entry.id ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-100' : 'border-slate-200 hover:border-emerald-400 hover:bg-slate-50'}`}>
                    <span aria-hidden="true" className="text-2xl">{entry.icon}</span>
                    <span className="mt-2 block font-bold text-slate-900">{t(entry.ar, entry.en)}</span>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">{t(entry.descriptionAr, entry.descriptionEn)}</span>
                  </button>
                ))}
              </div>
              {preset && (
                <div className="mt-6 grid gap-5 md:grid-cols-2">
                  <fieldset className="rounded-2xl border border-slate-200 p-4">
                    <legend className="px-1 text-sm font-bold text-slate-900">{t('الحسابات المقترحة', 'Suggested accounts')}</legend>
                    <div className="space-y-3">{preset.accounts.map((entry, index) => (
                      <label key={entry.ar} className="flex cursor-pointer items-start gap-3 text-sm text-slate-700">
                        <input type="checkbox" className="mt-1 accent-emerald-700" checked={selectedAccounts.includes(index)} onChange={() => toggle(selectedAccounts, setAccounts, index)} />
                        <span>{t(entry.ar, entry.en)} <small className="block text-slate-400">{entry.type === 'revenue' ? t('إيرادات', 'Revenue') : t('مصروفات', 'Expense')}</small></span>
                      </label>
                    ))}</div>
                  </fieldset>
                  <fieldset className="rounded-2xl border border-slate-200 p-4">
                    <legend className="px-1 text-sm font-bold text-slate-900">{t('الأصناف والخدمات المقترحة', 'Suggested items and services')}</legend>
                    <p className="mb-3 text-xs text-slate-500">{t('أسعار إرشادية قابلة للتعديل؛ تطبق نسبة الضريبة المحفوظة للمنشأة', 'Indicative prices are editable; the saved organization tax rate applies')}: {region.tax_rate}%. {t('راجع المعاملة الضريبية لكل صنف وعدّلها عند الحاجة.', 'Review each item’s tax treatment and adjust it when needed.')}</p>
                    <div className="space-y-3">{preset.items.map((entry, index) => (
                      <label key={entry.ar} className="flex cursor-pointer items-start justify-between gap-3 text-sm text-slate-700">
                        <span className="flex items-start gap-3"><input type="checkbox" className="mt-1 accent-emerald-700" checked={selectedItems.includes(index)} onChange={() => toggle(selectedItems, setItems, index)} /><span>{t(entry.ar, entry.en)}</span></span>
                        {supportedMarket && <span className="shrink-0 text-xs font-semibold text-slate-500">{entry.prices[region.country_code]} {currencyLabel(org, language)}</span>}
                      </label>
                    ))}</div>
                  </fieldset>
                </div>
              )}
              {!supportedMarket && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{t('أسعار القوالب متاحة حالياً للريال السعودي والجنيه المصري فقط.', 'Preset prices are currently available only in Saudi riyals and Egyptian pounds.')}</p>}
              {error && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
            </>
          )}
        </div>
        <footer className="flex flex-wrap justify-end gap-3 border-t border-slate-100 p-4">
          <button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-50">{result ? t('إغلاق', 'Close') : welcome ? t('تخطي الآن', 'Skip for now') : t('إلغاء', 'Cancel')}</button>
          {!result && <button type="button" disabled={!preset || saving || !supportedMarket} onClick={apply} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? t('جاري التطبيق...', 'Applying...') : t('تطبيق القالب وتجهيز المنشأة', 'Apply preset and set up business')}</button>}
        </footer>
      </section>
    </div>,
    document.body
  );
}
