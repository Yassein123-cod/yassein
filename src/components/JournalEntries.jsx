import React, { useEffect, useState, useCallback } from 'react';
import {
  FileText,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Plus,
  Printer,
  Pencil,
  Copy
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import ManualJournalEntryModal from './ManualJournalEntryModal';
import JournalPrintModal from './JournalPrintModal';
import ReportPrintHeader from './ReportPrintHeader';
import { createManualEntryNumber } from '../services/journalService';
import { formatDate, formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';

export default function JournalEntries({ org, onPrintReport, mode = 'list', onOpenCreate, onBackToList }) {
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
  const isCreateMode = mode === 'create';
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(!isCreateMode);
  const [errorMsg, setErrorMsg] = useState('');
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [entryDraft, setEntryDraft] = useState(null);
  const [printEntry, setPrintEntry] = useState(null);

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
        <div role="alert" className="journal-entries-error rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}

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
    </div>
  );
}