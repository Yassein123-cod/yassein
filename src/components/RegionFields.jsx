import React from 'react';
import { REGIONS, regionDefaults } from '../config/regions';
import { useLanguage } from '../i18n/LanguageContext';

export default function RegionFields({ value, onChange, idPrefix }) {
  const { t } = useLanguage();
  const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-indigo-500';
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-bold text-slate-700">{t('الدولة والعملة والضريبة', 'Country, currency and tax')}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-bold text-slate-700" htmlFor={`${idPrefix}-country`}>
          {t('الدولة', 'Country')}
          <select id={`${idPrefix}-country`} className={inputClass} value={value.country_code}
            onChange={(event) => onChange(regionDefaults(event.target.value))}>
            {Object.entries(REGIONS).map(([code, region]) => (
              <option key={code} value={code}>{t(region.nameAr, region.nameEn)}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold text-slate-700" htmlFor={`${idPrefix}-currency`}>
          {t('رمز العملة', 'Currency code')}
          <input id={`${idPrefix}-currency`} className={inputClass} required maxLength={3}
            pattern="[A-Z]{3}" value={value.currency_code} dir="ltr"
            onChange={(event) => onChange({ ...value, currency_code: event.target.value.toUpperCase() })} />
        </label>
        <label className="block text-xs font-bold text-slate-700" htmlFor={`${idPrefix}-symbol`}>
          {t('اختصار العملة', 'Currency symbol')}
          <input id={`${idPrefix}-symbol`} className={inputClass} required maxLength={20} value={value.currency_symbol}
            onChange={(event) => onChange({ ...value, currency_symbol: event.target.value })} />
        </label>
        <label className="block text-xs font-bold text-slate-700" htmlFor={`${idPrefix}-tax`}>
          {t('نسبة الضريبة %', 'Tax rate %')}
          <input id={`${idPrefix}-tax`} className={inputClass} required type="number" min="0" max="100" step="0.01"
            value={value.tax_rate} onChange={(event) => onChange({ ...value, tax_rate: event.target.value })} />
        </label>
      </div>
      <p className="text-xs text-slate-500">{t('تُحسب المبالغ بمنزلتين عشريتين، بما في ذلك الدينار الكويتي.', 'Amounts use two decimal places, including Kuwaiti dinars.')}</p>
    </fieldset>
  );
}
