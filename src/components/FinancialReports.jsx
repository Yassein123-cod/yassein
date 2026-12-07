import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3,
  Wallet,
  Scale,
  Receipt,
  TrendingUp,
  Loader2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Printer
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import ReportPrintHeader from './ReportPrintHeader';

export default function FinancialReports({ org, onPrintReport }) {
  const [trialBalance, setTrialBalance] = useState([]);
  const [cashAccounts, setCashAccounts] = useState([]);
  const [summary, setSummary] = useState({
    totalRevenue: 0,
    totalVat: 0,
    totalExpenses: 0,
    netProfit: 0,
    totalDebit: 0,
    totalCredit: 0
  });
  const [loading, setLoading] = useState(true);
  const [reportPeriod, setReportPeriod] = useState('جميع الحركات المسجلة');

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [accountsRes, entriesRes, linesRes] = await Promise.all([
        supabase
          .from('accounts')
          .select('*')
          .eq('org_id', org.id)
          .order('code', { ascending: true }),
        supabase
          .from('journal_entries')
          .select('id, entry_date')
          .eq('org_id', org.id)
          .eq('status', 'posted'),
        supabase.from('journal_lines').select('entry_id, account_id, debit, credit')
      ]);

      const accounts = accountsRes.data || [];
      const postedEntries = entriesRes.data || [];
      const validEntryIds = new Set(postedEntries.map((e) => e.id));
      const validLines = (linesRes.data || []).filter((l) => validEntryIds.has(l.entry_id));
      const entryDates = postedEntries
        .map((entry) => entry.entry_date)
        .filter(Boolean)
        .sort();
      setReportPeriod(
        entryDates.length
          ? `${entryDates[0]} — ${entryDates[entryDates.length - 1]}`
          : 'لا توجد حركات مسجلة'
      );

      // تجميع الحركات المدينة والدائنة لكل حساب
      const totalsByAccount = {};
      validLines.forEach((line) => {
        if (!totalsByAccount[line.account_id]) {
          totalsByAccount[line.account_id] = { debit: 0, credit: 0 };
        }
        totalsByAccount[line.account_id].debit += Number(line.debit || 0);
        totalsByAccount[line.account_id].credit += Number(line.credit || 0);
      });

      let grandDebit = 0;
      let grandCredit = 0;
      let totalRevenue = 0;
      let totalExpenses = 0;
      let totalVat = 0;

      const tbRows = accounts
        .filter((acc) => acc.code.length > 1) // الحسابات الفرعية التشغيلية
        .map((acc) => {
          const mov = totalsByAccount[acc.id] || { debit: 0, credit: 0 };
          grandDebit += mov.debit;
          grandCredit += mov.credit;

          // الطبيعة المحاسبية للحساب
          const isDebitNature = acc.account_type === 'asset' || acc.account_type === 'expense';
          const netBalance = isDebitNature ? mov.debit - mov.credit : mov.credit - mov.debit;

          if (acc.account_type === 'revenue') {
            totalRevenue += netBalance;
          } else if (acc.account_type === 'expense') {
            totalExpenses += netBalance;
          } else if (acc.code === '2101') {
            totalVat += netBalance;
          }

          return {
            ...acc,
            debit: mov.debit,
            credit: mov.credit,
            netBalance,
            isDebitNature
          };
        });

      // استخراج حسابات النقدية والبنوك والتقسيط (1101xx, 1102, 1103)
      const cashList = tbRows.filter(
        (r) =>
          (r.code.startsWith('1101') && r.code.length >= 6) ||
          r.code === '1102' ||
          r.code === '1103'
      );

      setTrialBalance(tbRows);
      setCashAccounts(cashList);
      setSummary({
        totalRevenue,
        totalVat,
        totalExpenses,
        netProfit: totalRevenue - totalExpenses,
        totalDebit: grandDebit,
        totalCredit: grandCredit
      });
    } finally {
      setLoading(false);
    }
  }, [org.id]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const isBalanced = Math.abs(summary.totalDebit - summary.totalCredit) < 0.01;

  return (
    <div className="financial-reports-screen space-y-6">
      {/* شريط العنوان */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">التقارير المالية وأرصدة الصناديق</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            قراءة لحظية من دفتر الأستاذ العام • تحديث فوري بعد كل فاتورة أو قيد
          </p>
        </div>
        <button
          onClick={loadReports}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث الأرصدة</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl p-12 flex items-center justify-center text-slate-500 gap-2 text-sm border border-slate-200/80">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          <span>جاري احتساب الأرصدة وميزان المراجعة...</span>
        </div>
      ) : (
        <>
          {/* بطاقات الملخص المالي والضريبي */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-2">
                <span>صافي الإيرادات (بدون الضريبة)</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-slate-900">
                {summary.totalRevenue.toFixed(2)} <span className="text-xs font-sans text-slate-500">ر.س</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-2">
                <span>ضريبة القيمة المضافة المستحقة (15%)</span>
                <Receipt className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-amber-700">
                {summary.totalVat.toFixed(2)} <span className="text-xs font-sans text-slate-500">ر.س</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-2">
                <span>إجمالي المصروفات</span>
                <BarChart3 className="w-4 h-4 text-rose-600" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-slate-900">
                {summary.totalExpenses.toFixed(2)} <span className="text-xs font-sans text-slate-500">ر.س</span>
              </div>
            </div>

            <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
              <div className="flex items-center justify-between text-indigo-100 text-xs font-semibold mb-2">
                <span>صافي الربح التشغيلي</span>
                <Scale className="w-4 h-4 text-white" />
              </div>
              <div className="text-2xl font-extrabold font-mono">
                {summary.netProfit.toFixed(2)} <span className="text-xs font-sans text-indigo-200">ر.س</span>
              </div>
            </div>
          </div>

          <section className="income-statement-report print-report-area bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800">قائمة الدخل</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ملخص الإيرادات والمصروفات وصافي الربح من القيود المرحلة
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPrintReport('income-statement')}
                className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة التقرير</span>
              </button>
            </div>
            <div className="p-6">
              <ReportPrintHeader
                org={org}
                title="قائمة الدخل"
                period={reportPeriod}
                branch="جميع الفروع"
              />
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-xs">
                  <tr>
                    <th className="py-3 px-5">البند</th>
                    <th className="py-3 px-5">المبلغ (ر.س)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="py-3 px-5">إجمالي الإيرادات</td>
                    <td className="py-3 px-5 font-mono">{summary.totalRevenue.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5">إجمالي المصروفات</td>
                    <td className="py-3 px-5 font-mono">{summary.totalExpenses.toFixed(2)}</td>
                  </tr>
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold">
                  <tr>
                    <td className="py-3 px-5">صافي الربح</td>
                    <td className="py-3 px-5 font-mono">{summary.netProfit.toFixed(2)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* أرصدة صناديق الفروع والبنوك المستقلة */}
          <div id="cash-balances" className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 scroll-mt-24">
            <div className="flex items-center gap-2 mb-4">
              <Wallet className="w-5 h-5 text-indigo-600" />
              <h3 className="font-bold text-slate-800">أرصدة الصناديق المستقلة والبنوك (السيولة اللحظية)</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {cashAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-mono text-xs font-bold text-indigo-600">{acc.code}</div>
                    <div className="font-bold text-sm text-slate-800 mt-0.5">{acc.name_ar}</div>
                  </div>
                  <div className="text-left">
                    <div className="font-mono font-extrabold text-base text-slate-900">
                      {acc.netBalance.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-slate-500">ر.س</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ميزان المراجعة */}
          <div id="trial-balance" className="trial-balance-report print-report-area bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden scroll-mt-24">
            <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800">ميزان المراجعة (Trial Balance)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ملخص إجمالي الحركات المدينة والدائنة والأرصدة الختامية لجميع الحسابات
                </p>
              </div>

              <button
                type="button"
                onClick={() => onPrintReport('trial-balance')}
                className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة التقرير</span>
              </button>

              {isBalanced ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>ميزان المراجعة متوازن 100%</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 px-3 py-1.5 rounded-xl">
                  <AlertCircle className="w-4 h-4" />
                  <span>يوجد فرق في الميزان</span>
                </span>
              )}
            </div>

            <div className="px-6 pt-5">
              <ReportPrintHeader
                org={org}
                title="ميزان المراجعة"
                period={reportPeriod}
                branch="جميع الفروع"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-xs">
                  <tr>
                    <th className="py-3.5 px-6">رمز الحساب</th>
                    <th className="py-3.5 px-6">اسم الحساب</th>
                    <th className="py-3.5 px-6">إجمالي مدين</th>
                    <th className="py-3.5 px-6">إجمالي دائن</th>
                    <th className="py-3.5 px-6">الرصيد الختامي</th>
                    <th className="py-3.5 px-6">طبيعة الرصيد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trialBalance.map((row) => {
                    const hasMovement = row.debit > 0 || row.credit > 0;
                    return (
                      <tr
                        key={row.id}
                        className={hasMovement ? 'bg-white font-medium' : 'text-slate-400'}
                      >
                        <td className="py-3 px-6 font-mono text-xs text-indigo-700">{row.code}</td>
                        <td className="py-3 px-6 text-slate-800">{row.name_ar}</td>
                        <td className="py-3 px-6 font-mono">{row.debit.toFixed(2)}</td>
                        <td className="py-3 px-6 font-mono">{row.credit.toFixed(2)}</td>
                        <td className="py-3 px-6 font-mono font-bold text-slate-900">
                          {Math.abs(row.netBalance).toFixed(2)}
                        </td>
                        <td className="py-3 px-6 text-xs">
                          {row.netBalance === 0
                            ? 'متوازن'
                            : row.isDebitNature
                            ? row.netBalance > 0
                              ? 'مدين'
                              : 'دائن'
                            : row.netBalance > 0
                            ? 'دائن'
                            : 'مدين'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold text-xs">
                  <tr>
                    <td colSpan="2" className="py-3.5 px-6">الإجمالي العام لميزان المراجعة</td>
                    <td className="py-3.5 px-6 font-mono text-emerald-400">
                      {summary.totalDebit.toFixed(2)} ر.س
                    </td>
                    <td className="py-3.5 px-6 font-mono text-emerald-400">
                      {summary.totalCredit.toFixed(2)} ر.س
                    </td>
                    <td colSpan="2" className="py-3.5 px-6 text-slate-300">
                      الفرق: {(summary.totalDebit - summary.totalCredit).toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}