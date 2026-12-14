import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Plus, X, Trash2, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import {
  createManualJournalEntry,
  updateManualJournalEntry
} from '../services/journalService';
import { formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';

const createLine = (id) => ({
  id,
  accountId: '',
  debit: '',
  credit: '',
  memo: ''
});

function toCents(value) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : 0;
}

export default function ManualJournalEntryModal({ org, initialEntry, onClose, onCreated, variant = 'modal' }) {
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
  const formatCurrency = (cents) => formatNumber(cents / 100);
  const [accounts, setAccounts] = useState([]);
  const [branches, setBranches] = useState([]);
  const [entryDate, setEntryDate] = useState(initialEntry?.entryDate || '');
  const [description, setDescription] = useState(initialEntry?.description || '');
  const [branchId, setBranchId] = useState(initialEntry?.branchId || '');
  const [lines, setLines] = useState(() => initialEntry?.lines?.length
    ? initialEntry.lines.map((line, index) => ({
      id: `line-${index + 1}`,
      accountId: line.accountId,
      debit: String(line.debit ?? ''),
      credit: String(line.credit ?? ''),
      memo: line.memo || ''
    }))
    : [createLine('line-1'), createLine('line-2')]);
  const nextLineId = useRef((initialEntry?.lines?.length || 2) + 1);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const isEditing = Boolean(initialEntry?.entryId);

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase.from('accounts')
        .select('id, code, name_ar')
        .eq('org_id', org.id)
        .eq('is_active', true)
        .eq('is_group', false)
        .order('code'),
      supabase.from('branches').select('id, name').eq('org_id', org.id).order('name')
    ])
      .then(([accountsResult, branchesResult]) => {
        if (accountsResult.error) throw accountsResult.error;
        if (branchesResult.error) throw branchesResult.error;
        if (!active) return;
        const loadedBranches = branchesResult.data || [];
        setAccounts(accountsResult.data || []);
        setBranches(loadedBranches);
        setBranchId((current) => current || loadedBranches[0]?.id || '');
      })
      .catch((error) => {
        if (active) setErrorMsg(error.message || t('تعذر تحميل الحسابات والفروع.', 'Unable to load accounts and branches.'));
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });

    return () => {
      active = false;
    };
  }, [org.id, t]);

  const totals = useMemo(() => {
    return lines.reduce(
      (sum, line) => ({
        debit: sum.debit + toCents(line.debit),
        credit: sum.credit + toCents(line.credit)
      }),
      { debit: 0, credit: 0 }
    );
  }, [lines]);

  const validLines = lines.length >= 2 && lines.every((line) => {
    const debit = toCents(line.debit);
    const credit = toCents(line.credit);
    return line.accountId && ((debit > 0 && credit === 0) || (credit > 0 && debit === 0));
  });
  const balanced = validLines && totals.debit > 0 && totals.debit === totals.credit;

  const updateLine = (id, field, value) => {
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      const updated = { ...line, [field]: value };
      if (field === 'debit' && Number(value) > 0) updated.credit = '';
      if (field === 'credit' && Number(value) > 0) updated.debit = '';
      return updated;
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!balanced || !branchId || !description.trim()) return;

    setSubmitting(true);
    setErrorMsg('');
    try {
      const entryData = { orgId: org.id, branchId, entryDate, description, lines };
      if (isEditing) {
        await updateManualJournalEntry({ ...entryData, entryId: initialEntry.entryId });
      } else {
        await createManualJournalEntry({
          ...entryData,
          entryNumber: initialEntry?.entryNumber
        });
      }
      await onCreated();
    } catch (error) {
      setErrorMsg(error.message || t('تعذر حفظ القيد اليومي.', 'Unable to save journal entry.'));
    } finally {
      setSubmitting(false);
    }
  };

  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const titleText = isEditing
    ? t('تعديل القيد اليومي', 'Edit journal entry')
    : initialEntry?.entryNumber
      ? t('نسخ قيد يومي', 'Duplicate journal entry')
      : t('إضافة قيد يومي يدوي', 'Add manual journal entry');
  const subtitleText = t('لن يُرحّل القيد إلا بعد توازن المدين والدائن.', 'The entry can only be posted when debits and credits balance.');

  if (variant === 'page') {
    return (
      <div className="space-y-5" dir={dir}>
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-lg font-extrabold text-[#0B2545]">{titleText}</h2>
              <p className="mt-1 text-xs text-slate-500">{subtitleText}</p>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <ArrowRight className="h-4 w-4" />
                {t('العودة إلى دفتر القيود اليومية', 'Back to journal entries')}
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 p-6">
            {errorMsg && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {errorMsg}
              </div>
            )}

            {loadingOptions ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin" />
                {t('جاري تحميل الحسابات والفروع...', 'Loading accounts and branches...')}
              </div>
            ) : (
              <>
                {(accounts.length === 0 || branches.length === 0) && (
                  <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                    {t('يلزم إعداد دليل حسابات وفرع للمنشأة قبل إنشاء قيد يدوي.', 'Set up an account chart and a branch for the organization before creating a manual entry.')}
                  </p>
                )}
                <div className="grid gap-4 md:grid-cols-3">
                  <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                    {t('تاريخ القيد', 'Entry date')}
                    <input
                      type="date"
                      required
                      value={entryDate}
                      onChange={(event) => setEntryDate(event.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#15803D]"
                    />
                  </label>
                  <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                    {t('الفرع', 'Branch')}
                    <select
                      required
                      value={branchId}
                      onChange={(event) => setBranchId(event.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#15803D]"
                    >
                      <option value="">{t('اختر الفرع', 'Select branch')}</option>
                      {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-sm font-semibold text-slate-700 md:col-span-1">
                    {t('بيان القيد', 'Entry description')}
                    <input
                      required
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder={t('مثال: تسوية مصروفات شهرية', 'e.g. Monthly expense adjustment')}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#15803D]"
                    />
                  </label>
                  {initialEntry?.entryNumber && (
                    <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                      {t('الرقم المرجعي الجديد', 'New reference number')}
                      <input
                        readOnly
                        value={initialEntry.entryNumber}
                        className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm font-normal text-slate-600"
                      />
                    </label>
                  )}
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[980px] text-right text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr>
                        <th className="px-3 py-3">{t('الحساب', 'Account')}</th>
                        <th className="px-3 py-3">{t('البيان', 'Description')}</th>
                        <th className="px-3 py-3">{t('مدين', 'Debit')} ({currency})</th>
                        <th className="px-3 py-3">{t('دائن', 'Credit')} ({currency})</th>
                        <th className="w-14 px-3 py-3"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lines.map((line) => (
                        <tr key={line.id}>
                          <td className="p-2">
                            <select
                              required
                              value={line.accountId}
                              onChange={(event) => updateLine(line.id, 'accountId', event.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-[#15803D]"
                            >
                              <option value="">{t('اختر الحساب', 'Select account')}</option>
                              {accounts.map((account) => (
                                <option key={account.id} value={account.id}>
                                  {account.code ? `${account.code} - ` : ''}{account.name_ar}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              value={line.memo}
                              onChange={(event) => updateLine(line.id, 'memo', event.target.value)}
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-[#15803D]"
                              placeholder={t('بيان السطر', 'Line description')}
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.debit}
                              onChange={(event) => updateLine(line.id, 'debit', event.target.value)}
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono outline-none focus:border-[#15803D]"
                              placeholder={formatCurrency(0, language)}
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.credit}
                              onChange={(event) => updateLine(line.id, 'credit', event.target.value)}
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono outline-none focus:border-[#15803D]"
                              placeholder={formatCurrency(0, language)}
                            />
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              aria-label={t('حذف السطر', 'Delete line')}
                              disabled={lines.length <= 2}
                              onClick={() => setLines((current) => current.filter((entryLine) => entryLine.id !== line.id))}
                              className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 font-bold">
                      <tr>
                        <td colSpan="2" className="px-3 py-3 text-left">{t('الإجمالي', 'Total')}</td>
                        <td className="px-3 py-3 font-mono text-[#0B2545]">{formatCurrency(totals.debit, language)}</td>
                        <td className="px-3 py-3 font-mono text-[#0B2545]">{formatCurrency(totals.credit, language)}</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setLines((current) => [...current, createLine(`line-${nextLineId.current++}`)])}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-4 w-4" />
                    {t('إضافة سطر', 'Add line')}
                  </button>
                  <p className={`text-sm font-bold ${balanced ? 'text-emerald-700' : 'text-amber-700'}`} role="status">
                    {balanced
                      ? t('القيد متوازن وجاهز للترحيل', 'Entry is balanced and ready to post')
                      : `${t('فرق القيد:', 'Difference:')} ${formatNumber(Math.abs(totals.debit - totals.credit) / 100)} ${currency}`}
                  </p>
                </div>
              </>
            )}

            <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
              <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={loadingOptions || submitting || !balanced || !branchId || !description.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-5 py-2.5 text-sm font-bold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {isEditing ? t('حفظ التعديلات', 'Save changes') : t('ترحيل القيد', 'Post entry')}
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" role="presentation" dir={dir}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-entry-title"
        dir={dir}
        className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="manual-entry-title" className="text-lg font-extrabold text-[#0B2545]">
              {titleText}
            </h2>
            <p className="mt-1 text-xs text-slate-500">{subtitleText}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('إغلاق', 'Close')} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {errorMsg && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              {errorMsg}
            </div>
          )}

          {loadingOptions ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" />
              {t('جاري تحميل الحسابات والفروع...', 'Loading accounts and branches...')}
            </div>
          ) : (
            <>
              {(accounts.length === 0 || branches.length === 0) && (
                <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  {t('يلزم إعداد دليل حسابات وفرع للمنشأة قبل إنشاء قيد يدوي.', 'Set up an account chart and a branch for the organization before creating a manual entry.')}
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-3">
                <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                  {t('تاريخ القيد', 'Entry date')}
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(event) => setEntryDate(event.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#15803D]"
                  />
                </label>
                <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                  {t('الفرع', 'Branch')}
                  <select
                    required
                    value={branchId}
                    onChange={(event) => setBranchId(event.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#15803D]"
                  >
                    <option value="">{t('اختر الفرع', 'Select branch')}</option>
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm font-semibold text-slate-700 md:col-span-1">
                  {t('بيان القيد', 'Entry description')}
                  <input
                    required
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder={t('مثال: تسوية مصروفات شهرية', 'e.g. Monthly expense adjustment')}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#15803D]"
                  />
                </label>
                {initialEntry?.entryNumber && (
                  <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                    {t('الرقم المرجعي الجديد', 'New reference number')}
                    <input
                      readOnly
                      value={initialEntry.entryNumber}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm font-normal text-slate-600"
                    />
                  </label>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[980px] text-right text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th className="px-3 py-3">{t('الحساب', 'Account')}</th>
                      <th className="px-3 py-3">{t('البيان', 'Description')}</th>
                      <th className="px-3 py-3">{t('مدين', 'Debit')} ({currency})</th>
                      <th className="px-3 py-3">{t('دائن', 'Credit')} ({currency})</th>
                      <th className="w-14 px-3 py-3"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.map((line) => (
                      <tr key={line.id}>
                        <td className="p-2">
                          <select
                            required
                            value={line.accountId}
                            onChange={(event) => updateLine(line.id, 'accountId', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-[#15803D]"
                          >
                            <option value="">{t('اختر الحساب', 'Select account')}</option>
                            {accounts.map((account) => (
                              <option key={account.id} value={account.id}>
                                {account.code ? `${account.code} - ` : ''}{account.name_ar}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            value={line.memo}
                            onChange={(event) => updateLine(line.id, 'memo', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-[#15803D]"
                            placeholder={t('بيان السطر', 'Line description')}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.debit}
                            onChange={(event) => updateLine(line.id, 'debit', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono outline-none focus:border-[#15803D]"
                            placeholder={formatCurrency(0, language)}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.credit}
                            onChange={(event) => updateLine(line.id, 'credit', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono outline-none focus:border-[#15803D]"
                            placeholder={formatCurrency(0, language)}
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            aria-label={t('حذف السطر', 'Delete line')}
                            disabled={lines.length <= 2}
                            onClick={() => setLines((current) => current.filter((entryLine) => entryLine.id !== line.id))}
                            className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td colSpan="2" className="px-3 py-3 text-left">{t('الإجمالي', 'Total')}</td>
                      <td className="px-3 py-3 font-mono text-[#0B2545]">{formatCurrency(totals.debit, language)}</td>
                      <td className="px-3 py-3 font-mono text-[#0B2545]">{formatCurrency(totals.credit, language)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setLines((current) => [...current, createLine(`line-${nextLineId.current++}`)])}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-4 w-4" />
                  {t('إضافة سطر', 'Add line')}
                </button>
                <p className={`text-sm font-bold ${balanced ? 'text-emerald-700' : 'text-amber-700'}`} role="status">
                  {balanced
                    ? t('القيد متوازن وجاهز للترحيل', 'Entry is balanced and ready to post')
                    : `${t('فرق القيد:', 'Difference:')} ${formatNumber(Math.abs(totals.debit - totals.credit) / 100)} ${currency}`}
                </p>
              </div>
            </>
          )}

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
              {t('إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={loadingOptions || submitting || !balanced || !branchId || !description.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-5 py-2.5 text-sm font-bold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isEditing ? t('حفظ التعديلات', 'Save changes') : t('ترحيل القيد', 'Post entry')}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
