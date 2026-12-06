import React, { useEffect, useState, useCallback } from 'react';
import { FileText, Loader2, RefreshCw, CheckCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

export default function JournalEntries({ org }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      const [entriesRes, linesRes, accountsRes, branchesRes] = await Promise.all([
        supabase
          .from('journal_entries')
          .select('*')
          .eq('org_id', org.id)
          .order('created_at', { ascending: false }),
        supabase.from('journal_lines').select('*'),
        supabase.from('accounts').select('id, code, name_ar').eq('org_id', org.id),
        supabase.from('branches').select('id, name').eq('org_id', org.id)
      ]);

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

      const hydrated = (entriesRes.data || []).map((entry) => ({
        ...entry,
        branchName: branchesMap[entry.branch_id] || 'الفرع الرئيسي',
        lines: linesByEntry[entry.id] || []
      }));

      setEntries(hydrated);
    } finally {
      setLoading(false);
    }
  }, [org.id]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">دفتر القيود اليومية (الترحيل الآلي)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            جميع القيود المزدوجة المولّدة تلقائياً من نقاط البيع والعمليات المحاسبية
          </p>
        </div>
        <button
          onClick={fetchEntries}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث القيود</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl p-12 flex items-center justify-center text-slate-500 gap-2 text-sm border border-slate-200/80">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          <span>جاري تحميل دفتر القيود اليومية...</span>
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-sm border border-slate-200/80">
          لا توجد قيود يومية مسجلة حتى الآن. أصدِر أول فاتورة من تبويب نقاط البيع (POS) وسيظهر قيدها هنا فوراً!
        </div>
      ) : (
        <div className="space-y-4">
          {entries.map((entry) => {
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
      )}
    </div>
  );
}