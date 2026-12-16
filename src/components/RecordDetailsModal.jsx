import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import './PurchasePrintModal.css';

export default function RecordDetailsModal({ title, orgName, fields, values, editable = false, onSave, onClose }) {
  const { language, t } = useLanguage();
  const [form, setForm] = useState(values);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const close = (event) => {
      if (event.key === 'Escape' && !busy) {
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [busy, onClose]);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave(form);
      onClose();
    } catch (failure) {
      setError(failure.message || t('تعذر حفظ البيانات.', 'Unable to save the record.'));
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <div className="purchase-print-overlay">
      <section role="dialog" aria-modal="true" aria-labelledby="record-detail-title" className="purchase-print-dialog" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <div className="purchase-print-actions">
          {!editable && <button type="button" onClick={() => window.print()}>{t('طباعة', 'Print')}</button>}
          <button type="button" disabled={busy} onClick={onClose}>{t('إغلاق', 'Close')}</button>
        </div>
        <article className="purchase-print-paper purchase-print-invoice">
          <header className="purchase-print-header"><strong>{orgName}</strong><h2 id="record-detail-title">{title}</h2></header>
          {editable ? (
            <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
              {fields.map((field) => <label key={field.key} className="text-sm font-bold text-slate-700">{field.label}
                {field.options ? <select required={field.required} value={form[field.key] ?? ''} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2">
                  <option value="">{t('اختر', 'Select')}</option>{field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select> : <input type={field.type || 'text'} required={field.required} min={field.min} step={field.step} value={form[field.key] ?? ''} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2" />}
              </label>)}
              {error && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{error}</p>}
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? t('جارٍ الحفظ...', 'Saving...') : t('حفظ', 'Save')}</button>
            </form>
          ) : <dl className="purchase-print-details">{fields.map((field) => <div key={field.key}><dt>{field.label}</dt><dd><strong>{field.options?.find((option) => option.value === values[field.key])?.label ?? (values[field.key] === '' || values[field.key] == null ? '—' : values[field.key])}</strong></dd></div>)}</dl>}
        </article>
      </section>
    </div>,
    document.body
  );
}
