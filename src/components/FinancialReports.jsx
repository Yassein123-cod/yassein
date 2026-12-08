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
import { useLanguage } from '../i18n/LanguageContext';
import ReportPrintHeader from './ReportPrintHeader';
import { formatDate, formatNumber } from '../utils/formatters';

export default function FinancialReports({
  org,
  onPrintReport,
  activeReport = 'summary',
  onReportChange
}) {
  const { language, t } = useLanguage();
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
  const [reportPeriod, setReportPeriod] = useState('');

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
          ? `${formatDate(entryDates[0], language)} — ${formatDate(entryDates[entryDates.length - 1], language)}`
          : t('لا توجد حركات مسجلة', 'No transactions recorded')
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
  }, [org.id, t, language]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const isBalanced = Math.abs(summary.totalDebit - summary.totalCredit) < 0.01;
  const reportTabs = [
    { id: 'summary', label: 'ملخص المؤشرات والسيولة', labelEn: 'KPI & liquidity summary', icon: Wallet },
    { id: 'income-statement', label: 'قائمة الدخل (Income Statement)', labelEn: 'Income statement', icon: BarChart3 },
    { id: 'trial-balance', label: 'ميزان المراجعة (Trial Balance)', labelEn: 'Trial balance', icon: Scale }
  ];

  return (
    <div className="financial-reports-screen space-y-6" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      {/* شريط العنوان */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">{t('التقارير المالية وأرصدة الصناديق', 'Financial reports and cash balances')}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('قراءة لحظية من دفتر الأستاذ العام • تحديث فوري بعد كل فاتورة أو قيد', 'Live general ledger data • Updates after every invoice or journal entry')}
          </p>
        </div>
        <button
          onClick={loadReports}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('تحديث الأرصدة', 'Refresh balances')}</span>
        </button>
      </div>

      <nav className="report-selector-tabs report-print-controls" role="tablist" aria-label={t('اختيار التقرير', 'Report selector')}>
        {reportTabs.map((tab) => {
          const TabIcon = tab.icon;
          const isActive = activeReport === tab.id;
          const panelId = tab.id === 'trial-balance' ? 'trial-balance' : `financial-report-${tab.id}`;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`financial-report-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={panelId}
              onClick={() => onReportChange(tab.id)}
              className={`report-selector-tab${isActive ? ' is-active' : ''}`}
            >
              <TabIcon className="h-4 w-4 shrink-0" />
              <span>{t(tab.label, tab.labelEn)}</span>
            </button>
          );
        })}
      </nav>

      {loading ? (
        <div className="bg-white rounded-2xl p-12 flex items-center justify-center text-slate-500 gap-2 text-sm border border-slate-200/80">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          <span>{t('جاري احتساب الأرصدة وميزان المراجعة...', 'Calculating balances and trial balance...')}</span>
        </div>
      ) : (
        <>
          {activeReport === 'summary' && (
            <section
              id="financial-report-summary"
              role="tabpanel"
              aria-labelledby="financial-report-tab-summary"
              className="financial-summary-report print-report-area space-y-6"
            >
              <ReportPrintHeader
                org={org}
                title={t('ملخص المؤشرات والسيولة', 'KPI and liquidity summary')}
                period={reportPeriod}
                branch={t('جميع الفروع', 'All branches')}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-bold text-slate-800">{t('ملخص المؤشرات والسيولة', 'KPI and liquidity summary')}</h3>
                <button
                  type="button"
                  onClick={() => onPrintReport('financial-summary')}
                  className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
                >
                  <Printer className="h-4 w-4" />
                  <span>{t('طباعة التقرير', 'Print report')}</span>
                </button>
              </div>

          {/* بطاقات الملخص المالي والضريبي */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-2">
                <span>{t('صافي الإيرادات (بدون الضريبة)', 'Net revenue (excluding tax)')}</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-slate-900">
                {formatNumber(summary.totalRevenue)} <span className="text-xs font-sans text-slate-500">{t('ر.س', 'SAR')}</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-2">
                <span>{t('ضريبة القيمة المضافة المستحقة (15%)', 'VAT payable (15%)')}</span>
                <Receipt className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-amber-700">
                {formatNumber(summary.totalVat)} <span className="text-xs font-sans text-slate-500">{t('ر.س', 'SAR')}</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-2">
                <span>{t('إجمالي المصروفات', 'Total expenses')}</span>
                <BarChart3 className="w-4 h-4 text-rose-600" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-slate-900">
                {formatNumber(summary.totalExpenses)} <span className="text-xs font-sans text-slate-500">{t('ر.س', 'SAR')}</span>
              </div>
            </div>

            <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
              <div className="flex items-center justify-between text-indigo-100 text-xs font-semibold mb-2">
                <span>{t('صافي الربح التشغيلي', 'Net operating profit')}</span>
                <Scale className="w-4 h-4 text-white" />
              </div>
              <div className="text-2xl font-extrabold font-mono">
                {formatNumber(summary.netProfit)} <span className="text-xs font-sans text-indigo-200">{t('ر.س', 'SAR')}</span>
              </div>
            </div>
          </div>
            </section>
          )}

          {activeReport === 'income-statement' && (
          <section
            id="financial-report-income-statement"
            role="tabpanel"
            aria-labelledby="financial-report-tab-income-statement"
            className="income-statement-report print-report-area bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden"
          >
            <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800">{t('قائمة الدخل', 'Income statement')}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('ملخص الإيرادات والمصروفات وصافي الربح من القيود المرحلة', 'Summary of revenue, expenses, and net profit from posted journal entries')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPrintReport('income-statement')}
                className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" />
                <span>{t('طباعة التقرير', 'Print report')}</span>
              </button>
            </div>
            <div className="p-6">
              <ReportPrintHeader
                org={org}
                title={t('قائمة الدخل', 'Income statement')}
                period={reportPeriod}
                branch={t('جميع الفروع', 'All branches')}
              />
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-xs">
                  <tr>
                    <th className="py-3 px-5">{t('البند', 'Item')}</th>
                    <th className="py-3 px-5">{t('المبلغ (ر.س)', 'Amount (SAR)')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="py-3 px-5">{t('إجمالي الإيرادات', 'Total revenue')}</td>
                    <td className="py-3 px-5 font-mono">{formatNumber(summary.totalRevenue)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5">{t('إجمالي المصروفات', 'Total expenses')}</td>
                    <td className="py-3 px-5 font-mono">{formatNumber(summary.totalExpenses)}</td>
                  </tr>
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold">
                  <tr>
                    <td className="py-3 px-5">{t('صافي الربح', 'Net profit')}</td>
                    <td className="py-3 px-5 font-mono">{formatNumber(summary.netProfit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
          )}

          {/* أرصدة صناديق الفروع والبنوك المستقلة */}
          {activeReport === 'summary' && (
          <div className="financial-summary-report print-report-area">
          <div id="cash-balances" className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 scroll-mt-24">
            <div className="flex items-center gap-2 mb-4">
              <Wallet className="w-5 h-5 text-indigo-600" />
              <h3 className="font-bold text-slate-800">{t('أرصدة الصناديق المستقلة والبنوك (السيولة اللحظية)', 'Independent cash and bank balances (live liquidity)')}</h3>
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
                      {formatNumber(acc.netBalance)}
                    </div>
                    <div className="text-[11px] text-slate-500">{t('ر.س', 'SAR')}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          </div>
          )}

          {/* ميزان المراجعة */}
          {activeReport === 'trial-balance' && (
          <div
            id="trial-balance"
            role="tabpanel"
            aria-labelledby="financial-report-tab-trial-balance"
            className="trial-balance-report print-report-area bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden scroll-mt-24"
          >
            <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800">{t('ميزان المراجعة (Trial Balance)', 'Trial balance')}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('ملخص إجمالي الحركات المدينة والدائنة والأرصدة الختامية لجميع الحسابات', 'Summary of total debits, credits, and closing balances for all accounts')}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onPrintReport('trial-balance')}
                className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" />
                <span>{t('طباعة التقرير', 'Print report')}</span>
              </button>

              {isBalanced ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t('ميزان المراجعة متوازن 100%', 'Trial balance is fully balanced')}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 px-3 py-1.5 rounded-xl">
                  <AlertCircle className="w-4 h-4" />
                  <span>{t('يوجد فرق في الميزان', 'Trial balance is out of balance')}</span>
                </span>
              )}
            </div>

            <div className="px-6 pt-5">
              <ReportPrintHeader
                org={org}
                title={t('ميزان المراجعة', 'Trial balance')}
                period={reportPeriod}
                branch={t('جميع الفروع', 'All branches')}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-xs">
                  <tr>
                    <th className="py-3.5 px-6">{t('رمز الحساب', 'Account code')}</th>
                    <th className="py-3.5 px-6">{t('اسم الحساب', 'Account name')}</th>
                    <th className="py-3.5 px-6">{t('إجمالي مدين', 'Total debit')}</th>
                    <th className="py-3.5 px-6">{t('إجمالي دائن', 'Total credit')}</th>
                    <th className="py-3.5 px-6">{t('الرصيد الختامي', 'Closing balance')}</th>
                    <th className="py-3.5 px-6">{t('طبيعة الرصيد', 'Balance type')}</th>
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
                        <td className="py-3 px-6 font-mono">{formatNumber(row.debit)}</td>
                        <td className="py-3 px-6 font-mono">{formatNumber(row.credit)}</td>
                        <td className="py-3 px-6 font-mono font-bold text-slate-900">
                          {formatNumber(Math.abs(row.netBalance))}
                        </td>
                        <td className="py-3 px-6 text-xs">
                          {row.netBalance === 0
                            ? t('متوازن', 'Balanced')
                            : row.isDebitNature
                            ? row.netBalance > 0
                              ? t('مدين', 'Debit')
                              : t('دائن', 'Credit')
                            : row.netBalance > 0
                            ? t('دائن', 'Credit')
                            : t('مدين', 'Debit')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold text-xs">
                  <tr>
                    <td colSpan="2" className="py-3.5 px-6">{t('الإجمالي العام لميزان المراجعة', 'Trial balance grand total')}</td>
                    <td className="py-3.5 px-6 font-mono text-emerald-400">
                      {formatNumber(summary.totalDebit)} {t('ر.س', 'SAR')}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-emerald-400">
                      {formatNumber(summary.totalCredit)} {t('ر.س', 'SAR')}
                    </td>
                    <td colSpan="2" className="py-3.5 px-6 text-slate-300">
                      {t('الفرق:', 'Difference:')} {formatNumber(summary.totalDebit - summary.totalCredit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          )}
        </>
      )}
    </div>
  );
}