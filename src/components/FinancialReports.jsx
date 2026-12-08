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

function SafeDonutChart({ title, items }) {
  const safeItems = (Array.isArray(items) ? items : [])
    .filter((item) => item && typeof item === 'object' && typeof item.label === 'string')
    .map((item) => {
      const amount = Math.max(0, Number(item.value) || 0);
      return {
        label: item.label,
        value: Number.isFinite(amount) ? amount : 0,
        color: typeof item.color === 'string' ? item.color : '#94a3b8'
      };
    });
  const rawTotal = safeItems.reduce((total, item) => total + item.value, 0);
  const total = Number.isFinite(rawTotal) ? rawTotal : 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const arcs = total > 0
    ? safeItems.map((item, index) => {
      const previousValue = safeItems
        .slice(0, index)
        .reduce((sum, previousItem) => sum + previousItem.value, 0);
      const length = (item.value / total) * circumference;
      return {
        ...item,
        length,
        offset: -(previousValue / total) * circumference
      };
    })
    : [];

  return (
    <section className="executive-chart-card safe-donut-card">
      <h3>{title}</h3>
      {total === 0 ? (
        <p className="safe-donut-empty">لا توجد بيانات كافية للعرض</p>
      ) : (
        <div className="safe-donut-content">
          <div className="safe-donut-visual">
            <svg viewBox="0 0 120 120" role="img" aria-label={title}>
              <circle cx="60" cy="60" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="16" />
              {arcs.map((arc) => arc.length > 0 && (
                <circle
                  key={arc.label}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth="16"
                  strokeDasharray={`${arc.length} ${circumference - arc.length}`}
                  strokeDashoffset={arc.offset}
                  transform="rotate(-90 60 60)"
                />
              ))}
            </svg>
            <div className="safe-donut-center">
              <strong>{Number(total || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
              <small>SAR</small>
            </div>
          </div>
          <ul className="safe-donut-legend">
            {safeItems.map((item) => (
              <li key={item.label}>
                <span className="executive-legend-label">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <circle cx="5" cy="5" r="5" fill={item.color} />
                  </svg>
                  {item.label}
                </span>
                <span>
                  <strong>{Number(item.value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                  <small>{Number(((item.value / total) * 100) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function SummaryDonutCharts({ summary, cashList, language, t }) {
  const safeCashList = Array.isArray(cashList) ? cashList.filter(Boolean) : [];
  const sumPositiveBalances = (accounts) => accounts.reduce((total, account) => {
    const amount = Math.max(0, Number(account?.netBalance) || 0);
    const nextTotal = total + (Number.isFinite(amount) ? amount : 0);
    return Number.isFinite(nextTotal) ? nextTotal : Number.MAX_SAFE_INTEGER;
  }, 0);
  const cashBalance = sumPositiveBalances(
    safeCashList.filter((account) => typeof account?.code === 'string' && account.code.startsWith('1101'))
  );
  const bankBalance = sumPositiveBalances(
    safeCashList.filter((account) => typeof account?.code === 'string' && account.code.startsWith('1102'))
  );
  const installmentBalance = sumPositiveBalances(
    safeCashList.filter((account) => typeof account?.code === 'string' && account.code.startsWith('1103'))
  );

  return (
    <div className="executive-summary-donut-grid" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <SafeDonutChart
        title={t('هيكل الإيرادات والمصروفات', 'Revenue and expense structure')}
        items={[
          {
            label: t('صافي الإيرادات', 'Net revenue'),
            value: Math.max(0, Number(summary?.totalRevenue) || 0),
            color: '#10b981'
          },
          {
            label: t('إجمالي المصروفات', 'Total expenses'),
            value: Math.max(0, Number(summary?.totalExpenses) || 0),
            color: '#f43f5e'
          }
        ]}
      />
      <SafeDonutChart
        title={t('توزيع السيولة النقدية', 'Cash liquidity breakdown')}
        items={[
          { label: t('الصناديق', 'Cash registers'), value: cashBalance, color: '#10b981' },
          { label: t('البنوك ونقاط البيع', 'Banks & POS'), value: bankBalance, color: '#6366f1' },
          { label: t('شركات التقسيط', 'Installment providers'), value: installmentBalance, color: '#f59e0b' }
        ]}
      />
    </div>
  );
}

function ExecutiveSummaryCharts({ summary, latestMovements, language, t }) {
  const bars = [
    { key: 'revenue', label: t('الإيرادات', 'Revenue'), value: Number(summary?.totalRevenue) || 0 },
    { key: 'expenses', label: t('المصروفات', 'Expenses'), value: Number(summary?.totalExpenses) || 0 },
    { key: 'profit', label: t('صافي الربح', 'Net profit'), value: Number(summary?.netProfit) || 0 }
  ];
  const barScale = Math.max(1, ...bars.map((bar) => Math.abs(bar.value)));
  const baseY = 178;
  const maxBarHeight = 120;
  const barCenters = [120, 300, 480];
  const barGeometry = bars.map((bar, index) => {
    const center = barCenters[index];
    const calculatedHeight = (Math.abs(bar.value) / barScale) * maxBarHeight;
    const height = Math.max(2, bar.value < 0 ? Math.min(calculatedHeight, 34) : calculatedHeight);
    const y = bar.value < 0 ? baseY : baseY - height;
    const valueLabelY = bar.value < 0
      ? (bar.key === 'profit' ? 224 : y + height + 17)
      : y - 9;
    const labelY = bar.key === 'profit' && bar.value < 0 ? 276 : 238;
    return { bar, center, height, y, valueLabelY, labelY };
  });
  return (
    <div className="executive-dashboard-charts" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="executive-chart-card">
        <h3>{t('مقارنة الإيرادات والمصروفات وصافي الربح', 'Revenue, expenses & net profit')}</h3>
        <p className="executive-chart-caption">{t('القيم حسب الحركات المرحلة في دفتر الأستاذ', 'Based on posted general-ledger transactions')}</p>
        <svg
          className="executive-bar-chart"
          viewBox="0 0 600 300"
          role="img"
          aria-label={t('رسم أعمدة للإيرادات والمصروفات وصافي الربح', 'Bar chart comparing revenue, expenses and net profit')}
        >
          {[58, 118, baseY].map((y) => (
            <line key={y} x1="42" x2="558" y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={y === baseY ? '0' : '4 5'} />
          ))}
          <rect x={barGeometry[0].center - 30} y={barGeometry[0].y} width="60" height={barGeometry[0].height} rx="8" fill="#10b981" />
          <rect x={barGeometry[1].center - 30} y={barGeometry[1].y} width="60" height={barGeometry[1].height} rx="8" fill="#e11d48" />
          <rect x={barGeometry[2].center - 30} y={barGeometry[2].y} width="60" height={barGeometry[2].height} rx="8" fill="#2563eb" />
          {barGeometry.map(({ bar, center, valueLabelY, labelY }) => (
            <g key={bar.key}>
              <text x={center} y={valueLabelY} textAnchor="middle" className="executive-chart-value">
                {formatNumber(bar.value)}
              </text>
              <text x={center} y={labelY} textAnchor="middle" className="executive-chart-label">
                {bar.label}
              </text>
            </g>
          ))}
        </svg>
      </section>

      <section className="executive-chart-card executive-recent-activity">
        <div className="executive-activity-heading">
          <h3>{t('أحدث الحركات المالية', 'Recent financial activity')}</h3>
          <span>{t('آخر 5 قيود مرحلة', 'Latest 5 posted entries')}</span>
        </div>
        {latestMovements.length === 0 ? (
          <p className="executive-chart-empty">{t('لا توجد حركات مالية مرحلة بعد.', 'No posted financial activity yet.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="executive-activity-table">
              <thead>
                <tr>
                  <th>{t('التاريخ', 'Date')}</th>
                  <th>{t('رقم القيد', 'Entry number')}</th>
                  <th>{t('البيان', 'Description')}</th>
                  <th>{t('مدين', 'Debit')}</th>
                  <th>{t('دائن', 'Credit')}</th>
                </tr>
              </thead>
              <tbody>
                {latestMovements.map((movement) => (
                  <tr key={movement.id}>
                    <td>{formatDate(movement.entry_date, language)}</td>
                    <td className="font-mono">{movement.entry_number || movement.id.slice(0, 8)}</td>
                    <td>{movement.description || '—'}</td>
                    <td className="font-mono">{formatNumber(movement.debit)}</td>
                    <td className="font-mono">{formatNumber(movement.credit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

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
  const [latestMovements, setLatestMovements] = useState([]);
  const [loadError, setLoadError] = useState('');

  const loadReports = useCallback(async () => {
    try {
      const [accountsRes, entriesRes, linesRes] = await Promise.all([
        supabase
          .from('accounts')
          .select('*')
          .eq('org_id', org.id)
          .order('code', { ascending: true }),
        supabase
          .from('journal_entries')
          .select('id, entry_date, entry_number, description')
          .eq('org_id', org.id)
          .eq('status', 'posted'),
        supabase.from('journal_lines').select('entry_id, account_id, debit, credit')
      ]);

      if (accountsRes.error) throw accountsRes.error;
      if (entriesRes.error) throw entriesRes.error;
      if (linesRes.error) throw linesRes.error;
      setLoadError('');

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
      const totalsByEntry = {};
      validLines.forEach((line) => {
        if (!totalsByAccount[line.account_id]) {
          totalsByAccount[line.account_id] = { debit: 0, credit: 0 };
        }
        const debit = Number(line.debit || 0);
        const credit = Number(line.credit || 0);
        totalsByAccount[line.account_id].debit += debit;
        totalsByAccount[line.account_id].credit += credit;
        if (!totalsByEntry[line.entry_id]) {
          totalsByEntry[line.entry_id] = { debit: 0, credit: 0 };
        }
        totalsByEntry[line.entry_id].debit += debit;
        totalsByEntry[line.entry_id].credit += credit;
      });

      let grandDebit = 0;
      let grandCredit = 0;
      let totalRevenue = 0;
      let totalExpenses = 0;
      let totalVat = 0;

      const tbRows = accounts
        .filter((acc) => typeof acc.code === 'string' && acc.code.length > 1) // الحسابات الفرعية التشغيلية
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
          (typeof r.code === 'string' && r.code.startsWith('1101') && r.code.length >= 6) ||
          r.code === '1102' ||
          r.code === '1103'
      );

      setLatestMovements(
        postedEntries
          .slice()
          .sort((a, b) => String(b.entry_date || '').localeCompare(String(a.entry_date || '')))
          .slice(0, 5)
          .map((entry) => ({
            ...entry,
            debit: totalsByEntry[entry.id]?.debit || 0,
            credit: totalsByEntry[entry.id]?.credit || 0
          }))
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
    } catch (error) {
      setLoadError(error.message || t('تعذر تحميل بيانات التقارير.', 'Unable to load report data.'));
    } finally {
      setLoading(false);
    }
  }, [org.id, t, language]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    const printTargets = {
      summary: 'financial-summary',
      'income-statement': 'income-statement',
      'trial-balance': 'trial-balance'
    };
    const printTarget = printTargets[activeReport];
    let setPrintTarget = false;

    const handleBeforePrint = () => {
      if (!document.body.dataset.printTarget && printTarget) {
        document.body.dataset.printTarget = printTarget;
        setPrintTarget = true;
      }
    };

    const handleAfterPrint = () => {
      if (setPrintTarget && document.body.dataset.printTarget === printTarget) {
        delete document.body.dataset.printTarget;
        setPrintTarget = false;
      }
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      handleAfterPrint();
    };
  }, [activeReport]);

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
        <div className="flex flex-wrap items-center gap-2">
          {activeReport === 'summary' && (
            <button
              type="button"
              onClick={() => onPrintReport('financial-summary')}
              className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" />
              <span>{t('طباعة لوحة التحكم', 'Print dashboard')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError('');
              loadReports();
            }}
            className="report-print-controls inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('تحديث الأرصدة', 'Refresh balances')}</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {loadError}
        </div>
      )}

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
          <div className="financial-summary-chart-layout" dir="ltr">
            <SummaryDonutCharts
              summary={summary}
              cashList={cashAccounts}
              language={language}
              t={t}
            />
            <div className="financial-summary-balance-layout" dir={language === 'ar' ? 'rtl' : 'ltr'}>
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
            <ExecutiveSummaryCharts
              summary={summary}
              latestMovements={latestMovements}
              language={language}
              t={t}
            />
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