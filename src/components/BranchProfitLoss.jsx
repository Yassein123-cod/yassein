import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Printer, RefreshCw } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { currencyLabel } from '../config/regions';
import { formatNumber } from '../utils/formatters';
import { branchReportCsv, buildBranchProfitLoss, periodBounds, UNASSIGNED_BRANCH } from '../services/branchProfitLoss';
import { loadBranchProfitLoss } from '../services/branchProfitLossService';
import ReportPrintHeader from './ReportPrintHeader';
import './BranchProfitLoss.css';

const PRESETS = [
  { id: 'today', label: ['اليوم', 'Today'] },
  { id: 'month', label: ['هذا الشهر', 'This month'] },
  { id: 'quarter', label: ['الربع الحالي', 'This quarter'] },
  { id: 'year', label: ['السنة الحالية', 'This year'] }
];

export default function BranchProfitLoss({ org, restrictedBranchId, onPrintReport, onOpenBranch }) {
  const { language, t } = useLanguage();
  const [period, setPeriod] = useState(() => periodBounds('month'));
  const [preset, setPreset] = useState('month');
  const [selectedIds, setSelectedIds] = useState([]);
  const [source, setSource] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const currency = currencyLabel(org, language);
  const validPeriod = Boolean(period.from && period.to && period.from <= period.to);
  const missingBranchSelection = Boolean(source && selectedIds.some((id) => !source.branches.some((branch) => branch.id === id)));

  useEffect(() => {
    let active = true;
    setSource(null);
    setError('');
    if (!validPeriod) {
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    loadBranchProfitLoss(org.id, period.from, period.to, restrictedBranchId)
      .then((result) => { if (active) setSource({ ...result, orgId: org.id, from: period.from, to: period.to }); })
      .catch((cause) => {
        console.error('Branch P&L loading failed:', cause);
        if (active) setError(cause.message === 'TOO_MANY_ROWS'
          ? t('عدد الحركات كبير جداً. اختر فترة أقصر ثم أعد المحاولة.', 'Too many transactions. Select a shorter period and try again.')
          : t('تعذر تحميل بيانات التقرير. تحقق من الاتصال والصلاحيات ثم أعد المحاولة.', 'Unable to load the report. Check your connection and permissions and try again.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [org.id, restrictedBranchId, period.from, period.to, validPeriod, revision, t]);

  const calculation = useMemo(() => {
    if (!source || !validPeriod || missingBranchSelection || source.orgId !== org.id || source.from !== period.from || source.to !== period.to) return { report: null, error: false };
    try {
      return { report: buildBranchProfitLoss({ ...source, selectedIds }), error: false };
    } catch (cause) {
      console.error('Branch P&L calculation failed:', cause);
      return { report: null, error: true };
    }
  }, [source, selectedIds, org.id, period.from, period.to, validPeriod, missingBranchSelection]);
  const report = calculation.report;
  const amount = (value) => formatNumber(value / 100);
  const signedClass = (value) => value < 0 ? 'is-loss' : value > 0 ? 'is-profit' : '';
  const percentage = (value, revenue) => revenue > 0 ? `${(value / revenue * 100).toFixed(1)}%` : '—';
  const branchName = (branch) => branch.id === UNASSIGNED_BRANCH
    ? t('غير مخصص / فرع غير متاح', 'Unassigned / unavailable branch')
    : branch.name;
  const accountName = (account) => `${account.code} - ${language === 'en' && account.name_en ? account.name_en : account.name_ar}`;
  const expenseTotal = (row) => report.columns.reduce((sum, branch) => sum + (row.amounts[branch.id] || 0), 0);
  const periodLabel = `${period.from} — ${period.to}`;
  const chartMaximum = report ? Math.max(1, ...report.columns.flatMap((branch) => [Math.abs(branch.revenue), Math.abs(branch.expenses), Math.abs(branch.profit)])) : 1;

  const exportCsv = () => {
    if (!report) return;
    const header = [t('البند', 'Item'), ...report.columns.map(branchName), t('الإجمالي الموحد', 'Consolidated total')];
    const rows = [
      [t('تقرير الفروع الموحد', 'Consolidated branch P&L')],
      [t('الفترة', 'Period'), period.from, period.to],
      [t('العملة', 'Currency'), currency],
      [t('المصدر: القيود المرحلة؛ الفواتير والمصروفات تنعكس عبر قيودها فقط.', 'Source: posted journal entries; invoices and expenses are included through their journal entries only.')],
      header,
      [t('الإيرادات قبل الضريبة', 'Revenue before VAT'), ...report.columns.map((branch) => branch.revenue / 100), report.totals.revenue / 100],
      ...report.expenseRows.map((row) => [accountName(row.account), ...report.columns.map((branch) => (row.amounts[branch.id] || 0) / 100), expenseTotal(row) / 100]),
      [t('إجمالي المصروفات', 'Total expenses'), ...report.columns.map((branch) => branch.expenses / 100), report.totals.expenses / 100],
      [t('صافي الربح / الخسارة', 'Net profit / loss'), ...report.columns.map((branch) => branch.profit / 100), report.totals.profit / 100],
      [t('هامش الربح %', 'Profit margin %'), ...report.columns.map((branch) => percentage(branch.profit, branch.revenue)), percentage(report.totals.profit, report.totals.revenue)]
    ];
    const url = URL.createObjectURL(new Blob([branchReportCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `branch-profit-loss-${period.from}-${period.to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="branch-pl-screen" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="branch-pl-controls">
        <div className="branch-pl-heading"><div><h2>{t('تقرير الفروع الموحد', 'Consolidated branch P&L')}</h2><p>{t('مقارنة أداء الفروع من القيود المرحلة', 'Compare branch performance from posted journal entries')}</p></div>
          <div className="branch-pl-actions">
            <button type="button" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={16} />{t('تحديث', 'Refresh')}</button>
            <button type="button" onClick={exportCsv} disabled={!report}><Download size={16} />{t('تصدير CSV / Excel', 'Export CSV / Excel')}</button>
            <button type="button" onClick={() => onPrintReport('branch-profit-loss')} disabled={!report}><Printer size={16} />{t('طباعة التقرير', 'Print report')}</button>
          </div>
        </div>
        <div className="branch-pl-presets" aria-label={t('الفترة الزمنية', 'Reporting period')}>
          {PRESETS.map((item) => <button key={item.id} type="button" className={preset === item.id ? 'is-active' : ''} aria-pressed={preset === item.id} onClick={() => { setPeriod(periodBounds(item.id)); setPreset(item.id); }}>{t(...item.label)}</button>)}
        </div>
        <div className="branch-pl-filters">
          <label>{t('من تاريخ', 'From date')}<input type="date" value={period.from} onChange={(event) => { setPeriod({ ...period, from: event.target.value }); setPreset(''); }} /></label>
          <label>{t('إلى تاريخ', 'To date')}<input type="date" value={period.to} onChange={(event) => { setPeriod({ ...period, to: event.target.value }); setPreset(''); }} /></label>
          <fieldset><legend>{t('الفروع', 'Branches')}</legend>
            <button type="button" className={selectedIds.length === 0 ? 'is-active' : ''} onClick={() => setSelectedIds([])} aria-pressed={selectedIds.length === 0}>{restrictedBranchId ? t('الفروع المتاحة', 'Available branches') : t('جميع الفروع (تقرير موحد)', 'All branches (consolidated)')}</button>
            {source?.branches.map((branch) => <label key={branch.id}><input type="checkbox" checked={selectedIds.includes(branch.id)} onChange={(event) => setSelectedIds((ids) => event.target.checked ? [...ids, branch.id] : ids.filter((id) => id !== branch.id))} />{branch.name}</label>)}
          </fieldset>
        </div>
        {!validPeriod && <p className="branch-pl-error" role="alert">{t('اختر تاريخ بداية ونهاية صحيحين؛ يجب ألا تكون البداية بعد النهاية.', 'Choose valid start and end dates; the start must not be after the end.')}</p>}
        {missingBranchSelection && <p className="branch-pl-error" role="alert">{t('لم يعد أحد الفروع المختارة متاحاً. اختر الفروع مجدداً.', 'A selected branch is no longer available. Select branches again.')}</p>}
      </div>
      {loading && <div className="branch-pl-status" role="status"><Loader2 size={18} className="animate-spin" />{t('جارٍ تحميل التقرير...', 'Loading report...')}</div>}
      {error && <p className="branch-pl-error" role="alert">{error}</p>}
      {calculation.error && <p className="branch-pl-error" role="alert">{t('تعذر احتساب التقرير بسبب بيانات قيد أو حساب غير صالحة.', 'Unable to calculate the report due to invalid journal or account data.')}</p>}
      {report && <div className="branch-pl-report print-report-area">
        <ReportPrintHeader org={org} title={t('تقرير الفروع الموحد', 'Consolidated branch P&L')} period={periodLabel} branch={selectedIds.length || restrictedBranchId ? report.columns.map(branchName).join('، ') : t('جميع الفروع', 'All branches')} />
        <p className="branch-pl-note">{t('يعتمد التقرير على القيود المرحلة فقط؛ تُحتسب الفواتير والمصروفات من قيودها دون تكرار. القيود غير المنسوبة لفرع تظهر في عمود مستقل عند عرض جميع الفروع.', 'Based on posted journal entries only; invoices and expenses are counted through their entries without duplication. Unassigned entries appear in a separate column when all branches are selected.')}</p>
        {source.branches.length === 0 && <p className="branch-pl-empty">{t('لا توجد فروع مسجلة.', 'No branches are registered.')}</p>}
        {report.includedLines === 0 && <p className="branch-pl-empty">{t('لا توجد حركات إيرادات أو مصروفات مرحلة للفترة والفروع المختارة.', 'No posted revenue or expense movements for the selected period and branches.')}</p>}
        <div className="branch-pl-kpis">
          <div><span>{t('إجمالي الإيرادات قبل الضريبة', 'Total revenue before VAT')}</span><strong>{amount(report.totals.revenue)} {currency}</strong></div>
          <div><span>{t('إجمالي المصروفات', 'Total expenses')}</span><strong>{amount(report.totals.expenses)} {currency}</strong></div>
          <div><span>{t('صافي الربح الموحد', 'Consolidated net profit')}</span><strong className={signedClass(report.totals.profit)}>{amount(report.totals.profit)} {currency}</strong></div>
          <div><span>{t('الفرع الأعلى ربحية', 'Most profitable branch')}</span><strong>{report.topBranch ? branchName(report.topBranch) : '—'}</strong><small>{t('المساهمة في الإيرادات', 'Share of revenue')}: {report.topBranch ? percentage(report.topBranch.revenue, report.totals.revenue) : '—'}</small></div>
        </div>
        <section className="branch-pl-panel"><h3>{t('مقارنة قائمة الدخل', 'Income statement comparison')}</h3>
          <div className="branch-pl-table-wrap"><table className="branch-pl-table">
            <thead><tr><th scope="col">{t('البند', 'Item')} ({currency})</th>{report.columns.map((branch) => <th scope="col" key={branch.id}>{branch.id === UNASSIGNED_BRANCH ? branchName(branch) : <><button type="button" onClick={() => onOpenBranch(branch.id)}>{branchName(branch)}</button><span className="branch-pl-print-name">{branchName(branch)}</span></>}</th>)}<th scope="col">{t('الإجمالي الموحد', 'Consolidated total')}</th></tr></thead>
            <tbody>
              <tr><th scope="row">{t('الإيرادات قبل الضريبة', 'Revenue before VAT')}</th>{report.columns.map((branch) => <td key={branch.id}>{amount(branch.revenue)}</td>)}<td>{amount(report.totals.revenue)}</td></tr>
              {report.expenseRows.map((row) => <tr key={row.account.id}><th scope="row">{accountName(row.account)}</th>{report.columns.map((branch) => <td key={branch.id}>{amount(row.amounts[branch.id] || 0)}</td>)}<td>{amount(expenseTotal(row))}</td></tr>)}
              <tr><th scope="row">{t('إجمالي المصروفات', 'Total expenses')}</th>{report.columns.map((branch) => <td key={branch.id}>{amount(branch.expenses)}</td>)}<td>{amount(report.totals.expenses)}</td></tr>
              <tr className="branch-pl-profit-row"><th scope="row">{t('صافي الربح / الخسارة', 'Net profit / loss')}</th>{report.columns.map((branch) => <td key={branch.id} className={signedClass(branch.profit)}>{amount(branch.profit)}</td>)}<td className={signedClass(report.totals.profit)}>{amount(report.totals.profit)}</td></tr>
              <tr><th scope="row">{t('هامش الربح', 'Profit margin')}</th>{report.columns.map((branch) => <td key={branch.id}>{percentage(branch.profit, branch.revenue)}</td>)}<td>{percentage(report.totals.profit, report.totals.revenue)}</td></tr>
            </tbody>
          </table></div>
          <p className="branch-pl-caption">{t('هامش الربح غير متاح عندما تكون الإيرادات صفراً أو سالبة.', 'Profit margin is unavailable when revenue is zero or negative.')}</p>
        </section>
        <section className="branch-pl-panel"><h3>{t('مقارنة أداء الفروع', 'Branch performance comparison')}</h3>
          <div className="branch-pl-legend"><span>{t('الإيرادات', 'Revenue')}</span><span>{t('المصروفات', 'Expenses')}</span><span>{t('صافي الربح / الخسارة', 'Net profit / loss')}</span></div>
          <div className="branch-pl-charts">{report.columns.map((branch) => {
            return <div className="branch-pl-chart" key={branch.id}><strong>{branchName(branch)}</strong>
              {[['revenue', branch.revenue, t('الإيرادات', 'Revenue')], ['expenses', branch.expenses, t('المصروفات', 'Expenses')], ['profit', branch.profit, t('صافي الربح / الخسارة', 'Net profit / loss')]].map(([type, value, label]) => <div className="branch-pl-chart-row" key={type}>
                <span>{label}</span><div className="branch-pl-bar-track"><span className={`branch-pl-bar-${type} ${value < 0 ? 'is-negative' : ''}`} style={{ width: `${Math.abs(value) / chartMaximum * 100}%` }} /></div><b>{amount(value)}</b>
              </div>)}
            </div>;
          })}</div>
          <p className="branch-pl-caption">{t('تستخدم الأعمدة مقياساً موحداً للفروع؛ تُعرض القيم السالبة بالأحمر.', 'Bars share one scale across branches; negative amounts are red.')}</p>
        </section>
      </div>}
    </div>
  );
}
