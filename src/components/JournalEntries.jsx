import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  FileText,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Plus,
  Printer,
  Pencil,
  Copy,
  Trash2,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import ManualJournalEntryModal from './ManualJournalEntryModal';
import JournalPrintModal from './JournalPrintModal';
import ReportPrintHeader from './ReportPrintHeader';
import { createManualEntryNumber } from '../services/journalService';
import { checkJournalDeletion, deleteManualJournalEntry, journalDeletionRestriction } from '../services/journalEntryDeletion';
import { formatDate, formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';

function DeleteJournalDialog({ entry, language, currency, busy, error, onCancel, onConfirm, t }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const debit = entry.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0);
  const credit = entry.lines.reduce((sum, line) => sum + Number(line.credit || 0), 0);
  return (
    <dialog ref={dialogRef} dir={language === 'ar' ? 'rtl' : 'ltr'} aria-labelledby="delete-journal-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/60">
      <div className="space-y-4 p-5 sm:p-6">
        <h2 id="delete-journal-title" className="text-lg font-bold">{t('حذف القيد اليومي', 'Delete Journal Entry')}</h2>
        <p className="text-sm">{t('سيُحذف القيد وبنوده نهائياً. لا يمكن التراجع عن هذا الإجراء.', 'The entry and its lines will be permanently deleted. This cannot be undone.')}</p>
        <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
          <div className="flex justify-between gap-4"><dt>{t('رقم القيد', 'Entry number')}</dt><dd className="break-all font-bold">{entry.entry_number}</dd></div>
          <div className="flex justify-between gap-4"><dt>{t('التاريخ', 'Date')}</dt><dd>{formatDate(entry.entry_date, language)}</dd></div>
          <div className="flex justify-between gap-4"><dt>{t('الوصف', 'Description')}</dt><dd className="break-words text-end">{entry.description || '—'}</dd></div>
          <div className="flex justify-between gap-4"><dt>{t('إجمالي المدين', 'Total debit')}</dt><dd>{formatNumber(debit)} {currency}</dd></div>
          <div className="flex justify-between gap-4"><dt>{t('إجمالي الدائن', 'Total credit')}</dt><dd>{formatNumber(credit)} {currency}</dd></div>
        </dl>
        {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus disabled={busy} onClick={onCancel} className="min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold disabled:opacity-50">{t('إلغاء', 'Cancel')}</button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{t('تأكيد الحذف', 'Confirm deletion')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function JournalEntries({ org, onPrintReport, mode = 'list', onOpenCreate, onBackToList, canDeleteEntry = false }) {
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
  const isCreateMode = mode === 'create';
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(!isCreateMode);
  const [errorMsg, setErrorMsg] = useState('');
  const [loadErrorDismissed, setLoadErrorDismissed] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [entryDraft, setEntryDraft] = useState(null);
  const [printEntry, setPrintEntry] = useState(null);
  const [deleteEntry, setDeleteEntry] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [entriesRes, accountsRes, branchesRes] = await Promise.all([
        supabase
          .from('journal_entries')
          .select('*')
          .eq('org_id', org.id)
          .eq('status', 'posted')
          .order('created_at', { ascending: false }),
        supabase.from('accounts').select('id, code, name_ar').eq('org_id', org.id),
        supabase.from('branches').select('id, name').eq('org_id', org.id)
      ]);

      if (entriesRes.error) throw entriesRes.error;
      if (accountsRes.error) throw accountsRes.error;
      if (branchesRes.error) throw branchesRes.error;

      const loadedEntries = entriesRes.data || [];
      const linesRes = loadedEntries.length
        ? await supabase
            .from('journal_lines')
            .select('*')
            .in('entry_id', loadedEntries.map((entry) => entry.id))
        : { data: [], error: null };
      if (linesRes.error) throw linesRes.error;

      const accountsMap = {};
      (accountsRes.data || []).forEach((a) => {
        accountsMap[a.id] = a;
      });

      const branchesMap = {};
      (branchesRes.data || []).forEach((b) => {
        branchesMap[b.id] = b.name;
      });

      const linesByEntry = {};
      (linesRes.data || []).forEach((line) => {
        if (!linesByEntry[line.entry_id]) linesByEntry[line.entry_id] = [];
        linesByEntry[line.entry_id].push({
          ...line,
          account: accountsMap[line.account_id]
        });
      });

      const hydrated = loadedEntries.map((entry) => ({
        ...entry,
        branchName: branchesMap[entry.branch_id] || t('الفرع الرئيسي', 'Main branch'),
        lines: linesByEntry[entry.id] || []
      }));

      setEntries(hydrated);
    } catch (error) {
      setEntries([]);
      setLoadErrorDismissed(false);
      setErrorMsg(error.message || t('تعذر تحميل دفتر القيود اليومية.', 'Unable to load journal entries.'));
    } finally {
      setLoading(false);
    }
  }, [org.id, t]);

  useEffect(() => {
    if (isCreateMode) {
      setLoading(false);
      return undefined;
    }
    fetchEntries();
  }, [isCreateMode, fetchEntries]);

  const entryDates = entries
    .map((entry) => entry.entry_date)
    .filter(Boolean)
    .sort();
  const reportPeriod = entryDates.length
    ? `${formatDate(entryDates[0], language)} — ${formatDate(entryDates[entryDates.length - 1], language)}`
    : t('لا توجد قيود مسجلة', 'No journal entries recorded');

  const openEditEntry = (entry) => {
    setEntryDraft({
      entryId: entry.id,
      entryDate: entry.entry_date,
      branchId: entry.branch_id,
      description: entry.description,
      lines: entry.lines.map((line) => ({
        accountId: line.account_id,
        debit: line.debit,
        credit: line.credit,
        memo: line.memo
      }))
    });
    setShowManualEntry(true);
  };

  const openDuplicateEntry = (entry) => {
    const now = new Date();
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0')
    ].join('-');

    setEntryDraft({
      entryNumber: createManualEntryNumber(),
      entryDate: today,
      branchId: entry.branch_id,
      description: entry.description,
      lines: entry.lines.map((line) => ({
        accountId: line.account_id,
        debit: line.debit,
        credit: line.credit,
        memo: line.memo
      }))
    });
    setShowManualEntry(true);
  };

  const deletionError = (error) => {
    const message = String(error?.message || '');
    if (/JOURNAL_INVOICE_LINKED/.test(message)) return t('هذا القيد مرتبط بفاتورة؛ يُرجى حذف الفاتورة نفسها أو إصدار إشعار دائن للحفاظ على تطابق التقارير.', 'This entry is linked to an invoice; delete the invoice itself or issue a credit note to keep reports consistent.');
    if (/JOURNAL_RECONCILED/.test(message)) return t('لا يمكن حذف قيد مرتبط بتسوية بنكية.', 'A bank-reconciled entry cannot be deleted.');
    if (/JOURNAL_NOT_MANUAL/.test(message)) return t('يمكن حذف القيود اليدوية غير المرتبطة فقط من هنا.', 'Only unlinked manual entries can be deleted here.');
    if (/JOURNAL_CHANGED|JOURNAL_NOT_FOUND/.test(message)) return t('تغير القيد أو لم يعد موجوداً؛ حدّث السجل وحاول مجدداً.', 'The entry changed or no longer exists; refresh the register and try again.');
    if (/JOURNAL_PERMISSION_DENIED/.test(message)) return t('لا تملك صلاحية حذف القيد.', 'You do not have permission to delete this entry.');
    if (/JOURNAL_NO_LINES/.test(message)) return t('لا يمكن حذف قيد بلا بنود؛ راجع المسؤول.', 'An entry without lines cannot be deleted; contact an administrator.');
    if (error?.code === 'PGRST202') return t('الحذف غير متاح؛ يلزم تطبيق ترحيل قاعدة البيانات.', 'Deletion is unavailable; the database migration must be applied.');
    return message || t('تعذر حذف القيد.', 'Unable to delete the entry.');
  };

  const requestDelete = async (entry) => {
    if (deleteBusy) return;
    setActionError('');
    setSuccess('');
    const restriction = journalDeletionRestriction(entry);
    if (restriction) {
      setActionError(deletionRestrictionMessage(restriction));
      return;
    }
    if (!canDeleteEntry) return;
    setDeleteBusy(true);
    try {
      await checkJournalDeletion(supabase, org.id, entry);
      setDeleteEntry(entry);
    } catch (error) {
      setActionError(deletionError(error));
    } finally {
      setDeleteBusy(false);
    }
  };

  const deletionRestrictionMessage = (restriction) => {
    if (restriction === 'sales') return t('هذا القيد مرتبط بفاتورة مبيعات؛ احذف القيد من فاتورة المبيعات نفسها.', 'This entry is linked to a sales invoice; delete it from the sales invoice itself.');
    if (restriction === 'purchase') return t('هذا القيد مرتبط بفاتورة مشتريات؛ احذف القيد من فاتورة المشتريات نفسها.', 'This entry is linked to a purchase invoice; delete it from the purchase invoice itself.');
    if (restriction === 'payment_voucher') return t('هذا القيد مرتبط بسند صرف؛ احذف القيد من سند الصرف نفسه.', 'This entry is linked to a payment voucher; delete it from the payment voucher itself.');
    return t('يمكن حذف القيود اليدوية غير المرتبطة فقط من هنا.', 'Only unlinked manual entries can be deleted here.');
  };

  const confirmDelete = async () => {
    if (!canDeleteEntry || deleteBusy || !deleteEntry) return;
    setDeleteBusy(true);
    setActionError('');
    try {
      await deleteManualJournalEntry(supabase, org.id, deleteEntry);
      setEntries((current) => current.filter((entry) => entry.id !== deleteEntry.id));
      setDeleteEntry(null);
      setSuccess(t('حُذف القيد وبنوده بنجاح.', 'The entry and its lines were deleted.'));
    } catch (error) {
      setActionError(deletionError(error));
    } finally {
      setDeleteBusy(false);
    }
  };

  if (isCreateMode) {
    return (
      <ManualJournalEntryModal
        org={org}
        initialEntry={null}
        variant="page"
        onClose={onBackToList}
        onCreated={async () => {
          onBackToList?.();
        }}
      />
    );
  }

  return (
    <div className="journal-entries-screen space-y-6" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">{t('دفتر القيود اليومية', 'Journal entries')}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('قيود العمليات الآلية والقيود اليدوية المرحلة', 'Posted automated and manual journal entries')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenCreate && (
            <button
              type="button"
              onClick={onOpenCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-4 py-2 text-xs font-bold text-white transition hover:bg-green-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('إضافة قيد يومي يدوي', 'Add manual journal entry')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={fetchEntries}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('تحديث القيود', 'Refresh entries')}</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintReport('journal-entries')}
            className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" />
            <span>{t('طباعة التقرير', 'Print report')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="journal-entries-error rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}
      {((errorMsg && !loadErrorDismissed) || (actionError && !deleteEntry)) && (
        <div className="fixed bottom-6 left-4 right-4 z-[200] flex max-h-[calc(100vh-3rem)] flex-col gap-2 overflow-y-auto sm:left-auto sm:w-96 print:hidden">
          {errorMsg && !loadErrorDismissed && (
            <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 shadow-xl">
              <span className="min-w-0 flex-1 break-words">{errorMsg}</span>
              <button type="button" onClick={() => setLoadErrorDismissed(true)} aria-label={t('إغلاق التنبيه', 'Dismiss alert')} className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg hover:bg-rose-100"><X className="h-5 w-5" /></button>
            </div>
          )}
          {actionError && !deleteEntry && (
            <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 shadow-xl">
              <span className="min-w-0 flex-1 break-words">{actionError}</span>
              <button type="button" onClick={() => setActionError('')} aria-label={t('إغلاق التنبيه', 'Dismiss alert')} className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg hover:bg-rose-100"><X className="h-5 w-5" /></button>
            </div>
          )}
        </div>
      )}
      {success && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{success}</div>}

      <div className="journal-entries-report print-report-area space-y-4">
        <ReportPrintHeader
          org={org}
          title={t('دفتر القيود اليومية', 'Journal entries')}
          period={reportPeriod}
          branch={t('جميع الفروع', 'All branches')}
        />
        {loading ? (
          <div className="bg-white rounded-2xl p-12 flex items-center justify-center text-slate-500 gap-2 text-sm border border-slate-200/80">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <span>{t('جاري تحميل دفتر القيود اليومية...', 'Loading journal entries...')}</span>
          </div>
        ) : errorMsg ? null : entries.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-sm border border-slate-200/80">
            {t('لا توجد قيود يومية مرحلة حتى الآن.', 'No posted journal entries yet.')}
          </div>
        ) : entries.map((entry) => {
            const totalDebit = entry.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
            const totalCredit = entry.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
            const deletionRestriction = journalDeletionRestriction(entry);

            return (
              <div
                key={entry.id}
                className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden"
              >
                <div className="p-4 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                        <span className="font-mono text-indigo-700">{entry.entry_number}</span>
                        <span>•</span>
                        <span>{entry.description}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {t('التاريخ:', 'Date:')} {formatDate(entry.entry_date, language)} • {t('الفرع:', 'Branch:')} <span className="font-semibold text-slate-700">{entry.branchName}</span>
                      </div>
                    </div>
                  </div>

                  <div className="journal-entry-actions">
                    <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t('قيد مرحّل ومتوازن', 'Posted and balanced')}</span>
                    </span>
                    <div className="journal-entry-action-buttons">
                      <button
                        type="button"
                        aria-label={t('تعديل القيد', 'Edit entry')}
                        title={entry.reference_type === 'manual'
                          ? t('تعديل القيد', 'Edit entry')
                          : t('لا يمكن تعديل القيود المرتبطة بفاتورة أو سند من سجل القيود', 'Entries linked to an invoice or voucher cannot be edited here')}
                        disabled={entry.reference_type !== 'manual'}
                        onClick={() => openEditEntry(entry)}
                      >
                        <Pencil className="h-4 w-4" />
                        <span>{t('تعديل القيد', 'Edit entry')}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t('نسخ القيد', 'Duplicate entry')}
                        title={t('نسخ القيد إلى نموذج قيد جديد', 'Copy entry into a new journal entry')}
                        onClick={() => openDuplicateEntry(entry)}
                      >
                        <Copy className="h-4 w-4" />
                        <span>{t('نسخ القيد', 'Duplicate entry')}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t('طباعة القيد', 'Print entry')}
                        title={t('معاينة وطباعة القيد', 'Preview and print entry')}
                        onClick={() => setPrintEntry(entry)}
                      >
                        <Printer className="h-4 w-4" />
                        <span>{t('طباعة القيد', 'Print entry')}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t(`حذف القيد ${entry.entry_number}`, `Delete entry ${entry.entry_number}`)}
                        title={deletionRestriction ? deletionRestrictionMessage(deletionRestriction) : canDeleteEntry ? t('حذف القيد', 'Delete entry') : t('الحذف متاح للمالك أو المدير فقط', 'Only owners and admins can delete entries')}
                        disabled={deleteBusy || (!canDeleteEntry && !deletionRestriction)}
                        onClick={() => requestDelete(entry)}
                        className={`journal-entry-delete${deletionRestriction ? ' journal-entry-delete-restricted' : ''}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-sm">
                    <thead className="bg-white text-slate-500 text-xs border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-5">{t('رمز الحساب', 'Account code')}</th>
                        <th className="py-2.5 px-5">{t('اسم الحساب', 'Account name')}</th>
                        <th className="py-2.5 px-5">{t('البيان', 'Description')}</th>
                        <th className="py-2.5 px-5">{t('مدين', 'Debit')} ({currency})</th>
                        <th className="py-2.5 px-5">{t('دائن', 'Credit')} ({currency})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {entry.lines.map((line) => (
                        <tr key={line.id} className="hover:bg-slate-50/50">
                          <td className="py-2.5 px-5 font-mono text-xs text-indigo-700">
                            {line.account?.code || '---'}
                          </td>
                          <td className="py-2.5 px-5 font-semibold text-slate-800">
                            {line.account?.name_ar || t('حساب غير معروف', 'Unknown account')}
                          </td>
                          <td className="py-2.5 px-5 text-xs text-slate-500">{line.memo}</td>
                          <td className="py-2.5 px-5 font-mono font-semibold text-slate-900">
                            {formatNumber(Number(line.debit) > 0 ? Number(line.debit) : 0)}
                          </td>
                          <td className="py-2.5 px-5 font-mono font-semibold text-slate-900">
                            {formatNumber(Number(line.credit) > 0 ? Number(line.credit) : 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 font-bold text-xs text-slate-800 border-t border-slate-200">
                      <tr>
                        <td colSpan="3" className="py-2.5 px-5 text-left">{t('إجمالي القيد:', 'Entry total:')}</td>
                        <td className="py-2.5 px-5 font-mono text-indigo-700">{formatNumber(totalDebit)}</td>
                        <td className="py-2.5 px-5 font-mono text-indigo-700">{formatNumber(totalCredit)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            );
          })}
      </div>

      {showManualEntry && (
        <ManualJournalEntryModal
          org={org}
          initialEntry={entryDraft}
          onClose={() => {
            setShowManualEntry(false);
            setEntryDraft(null);
          }}
          onCreated={async () => {
            setShowManualEntry(false);
            setEntryDraft(null);
            await fetchEntries();
          }}
        />
      )}
      {printEntry && (
        <JournalPrintModal
          entry={printEntry}
          org={org}
          onClose={() => setPrintEntry(null)}
        />
      )}
      {deleteEntry && <DeleteJournalDialog entry={deleteEntry} language={language} currency={currency} busy={deleteBusy} error={actionError} onCancel={() => { setDeleteEntry(null); setActionError(''); }} onConfirm={confirmDelete} t={t} />}
    </div>
  );
}