import React from 'react';
import { Printer } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function PrintButton({ onClick, disabled = false, label }) {
  const { t } = useLanguage();
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label || t('طباعة', 'Print')}
      className="report-print-controls inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">
      <Printer className="h-4 w-4" />
      {t('طباعة', 'Print')}
    </button>
  );
}
