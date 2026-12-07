import React, { useEffect, useState, useCallback } from 'react';
import { FileText, Loader2, RefreshCw, CheckCircle2, Plus, Printer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import ManualJournalEntryModal from './ManualJournalEntryModal';
import ReportPrintHeader from './ReportPrintHeader';

export default function JournalEntries({ org, onPrintReport }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [showManualEntry, setShowManualEntry] = useState(false);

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
        branchName: branchesMap[entry.branch_id] || 'الفرع الرئيسي',
        lines: linesByEntry[entry.id] || []
      }));

      setEntries(hydrated);
    } catch (error) {
      setEntries([]);
      setErrorMsg(error.message || 'تعذر تحميل دفتر القيود اليومية.');
    } finally {
      setLoading(false);
    }
  }, [org.id]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  const entryDates = entries
    .map((entry) => entry.entry_date)
    .filter(Boolean)
    .sort();
  const reportPeriod = entryDates.length
    ? `${entryDates[0]} — ${entryDates[entryDates.length - 1]}`
    : 'لا توجد قيود مسجلة';

  return (
    <div className="journal-entries-screen space-y-6">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">دفتر القيود اليومية</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            قيود العمليات الآلية والقيود اليدوية المرحلة
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowManualEntry(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-4 py-2 text-xs font-bold text-white transition hover:bg-green-800"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة قيد يومي يدوي</span>
          </button>
          <button
            type="button"
            onClick={fetchEntries}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>تحديث القيود</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintReport('journal-entries')}
            className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة التقرير</span>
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
          title="دفتر القيود اليومية"
          period={reportPeriod}
          branch="جميع الفروع"
        />
        {loading ? (
          <div className="bg-white rounded-2xl p-12 flex items-center justify-center text-slate-500 gap-2 text-sm border border-slate-200/80">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <span>جاري تحميل دفتر القيود اليومية...</span>
          </div>
        ) : errorMsg ? null : entries.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-sm border border-slate-200/80">
            لا توجد قيود يومية مرحلة حتى الآن.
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
                        التاريخ: {entry.entry_date} • الفرع: <span className="font-semibold text-slate-700">{entry.branchName}</span>
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>قيد مرحّل ومتوازن</span>
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-sm">
                    <thead className="bg-white text-slate-500 text-xs border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-5">رمز الحساب</th>
                        <th className="py-2.5 px-5">اسم الحساب</th>
                        <th className="py-2.5 px-5">البيان</th>
                        <th className="py-2.5 px-5">مدين (ر.س)</th>
                        <th className="py-2.5 px-5">دائن (ر.س)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {entry.lines.map((line) => (
                        <tr key={line.id} className="hover:bg-slate-50/50">
                          <td className="py-2.5 px-5 font-mono text-xs text-indigo-700">
                            {line.account?.code || '---'}
                          </td>
                          <td className="py-2.5 px-5 font-semibold text-slate-800">
                            {line.account?.name_ar || 'حساب غير معروف'}
                          </td>
                          <td className="py-2.5 px-5 text-xs text-slate-500">{line.memo}</td>
                          <td className="py-2.5 px-5 font-mono font-semibold text-slate-900">
                            {Number(line.debit) > 0 ? Number(line.debit).toFixed(2) : '0.00'}
                          </td>
                          <td className="py-2.5 px-5 font-mono font-semibold text-slate-900">
                            {Number(line.credit) > 0 ? Number(line.credit).toFixed(2) : '0.00'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 font-bold text-xs text-slate-800 border-t border-slate-200">
                      <tr>
                        <td colSpan="3" className="py-2.5 px-5 text-left">إجمالي القيد:</td>
                        <td className="py-2.5 px-5 font-mono text-indigo-700">{totalDebit.toFixed(2)}</td>
                        <td className="py-2.5 px-5 font-mono text-indigo-700">{totalCredit.toFixed(2)}</td>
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
          onClose={() => setShowManualEntry(false)}
          onCreated={async () => {
            setShowManualEntry(false);
            await fetchEntries();
          }}
        />
      )}
    </div>
  );
}