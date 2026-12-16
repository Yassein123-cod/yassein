import React, { useMemo, useState } from 'react';
import { ArrowUpRight, BarChart3, CheckCircle2, FileSpreadsheet, Landmark, PieChart, Printer, Receipt, Scale, Wallet } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { createDemoReports } from '../utils/demoDashboard';

const REPORT_ICONS = {
  income: PieChart,
  vat: Receipt,
  trial: Scale,
  branches: BarChart3,
  expenses: Wallet,
  cashflow: Landmark
};

const rowPercentage = (row) => row.percentage ?? Number((row.value / row.base * 100).toFixed(1));

export default function DemoReportsHub({ data, market, money, period }) {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState('income');
  const [exportError, setExportError] = useState('');
  const reports = useMemo(() => createDemoReports(data, market), [data, market]);
  const selected = reports.find((report) => report.id === selectedId);
  const maxValue = Math.max(...selected.rows.map((row) => row.value));
  const summary = [
    { name: ['الإيرادات قبل الضريبة', 'Revenue before VAT'], value: data.current.revenue, color: 'green' },
    { name: ['المصروفات التشغيلية', 'Operating expenses'], value: data.current.expenses, color: 'orange' },
    { name: ['صافي الربح', 'Net profit'], value: data.current.profit, color: 'blue' },
    { name: ['ضريبة المخرجات', 'Output VAT'], value: data.outputTax, color: 'purple' }
  ];

  const exportExcel = async () => {
    setExportError('');
    try {
      const XLSX = await import('xlsx');
      const rows = [
        [t('تقرير تجريبي توضيحي (DEMO)', 'Illustrative demo report (DEMO)')],
        [t(...selected.title), selected.subtitle || ''],
        [t('الفترة', 'Period'), period],
        [t('العملة', 'Currency'), data.currency],
        [t(...selected.basis)],
        ...(selected.note ? [[t(...selected.note)]] : []),
        [],
        [t('المجموعة', 'Group'), t('البند', 'Item'), t('المبلغ', 'Amount'), t('النسبة %', 'Percentage %')],
        ...selected.rows.map((row) => [row.group ? t(...row.group) : '', t(...row.name), row.value, rowPercentage(row)])
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Demo');
      XLSX.writeFile(workbook, `demo-${selected.id}-${market}.xlsx`);
    } catch (error) {
      console.error('Demo report export failed:', error);
      setExportError(t('تعذر تصدير التقرير. حاول مرة أخرى.', 'Could not export the report. Please try again.'));
    }
  };

  return (
    <div className="demo-reports-hub">
      <div className="demo-reports-intro">
        <div><h2>{t('مركز التقارير المالية', 'Financial reports hub')}</h2><p>{t('اختر تقريراً لاستعراض بيانات المنشأة التجريبية.', 'Choose a report to explore the demo business data.')}</p></div>
        <span>{t('بيانات توضيحية فقط', 'Sample data only')}</span>
      </div>
      <div className="demo-reports-grid" aria-label={t('التقارير الجاهزة', 'Available reports')}>
        {reports.map((report) => {
          const Icon = REPORT_ICONS[report.id];
          return <button type="button" className={`demo-report-card demo-report-card-${report.id} ${selectedId === report.id ? 'is-selected' : ''}`} key={report.id}
            aria-pressed={selectedId === report.id} aria-controls="demo-report-preview"
            onClick={() => { setSelectedId(report.id); setExportError(''); }}>
            <span className="demo-report-card-top"><span className="demo-report-card-icon"><Icon size={21} /></span><span className="demo-report-ready"><CheckCircle2 size={13} />{t('جاهز للتصدير', 'Ready to export')}</span></span>
            <strong className="demo-report-card-title">{t(...report.title)}{report.subtitle && <span> ({report.subtitle})</span>}</strong>
            <span className="demo-report-highlights">{report.highlights.map((highlight) => <span key={highlight.name[1]}><span>{t(...highlight.name)}</span><b>{highlight.text || money(highlight.value)}</b></span>)}</span>
            <span className="demo-report-card-link">{t('معاينة التقرير', 'Preview report')} <ArrowUpRight size={15} /></span>
          </button>;
        })}
      </div>
      <section id="demo-report-preview" className="demo-report-preview" aria-labelledby="demo-report-preview-title">
        <div className="demo-report-heading">
          <div><span className="demo-report-eyebrow">{t('معاينة التقرير • DEMO', 'Report preview • DEMO')}</span><h2 id="demo-report-preview-title">{t(...selected.title)}{selected.subtitle && ` (${selected.subtitle})`}</h2><p>{t('فترة افتراضية', 'Sample period')}: {period}</p></div>
          <div className="demo-report-actions">
            <button type="button" onClick={() => window.print()}><Printer size={16} />{t('تصدير PDF / طباعة', 'Export PDF / Print')}</button>
            <button type="button" onClick={exportExcel}><FileSpreadsheet size={16} />{t('تصدير Excel (تجريبي)', 'Export Excel (demo)')}</button>
          </div>
        </div>
        {exportError && <p className="demo-report-error" role="alert">{exportError}</p>}
        <div className="demo-report-summary">
          {summary.map((item) => <div className={`demo-report-summary-${item.color}`} key={item.color}><span>{t(...item.name)}</span><strong>{money(item.value)}</strong></div>)}
        </div>
        {selected.note && <p className="demo-report-note">{t(...selected.note)}</p>}
        <div className="demo-report-visuals">
          <div className="demo-report-chart">
            <h3>{t('مقارنة البنود', 'Item comparison')}</h3>
            <p>{t('كل شريط يمثل قيمة البند على حدة.', 'Each bar represents the individual item value.')}</p>
            <div className="demo-report-bars">{selected.rows.map((row, index) => <div key={`${row.group?.[1] || ''}-${row.name[1]}`}>
              <div><span>{row.group && `${t(...row.group)} · `}{t(...row.name)}</span><strong>{money(row.value)}</strong></div>
              <div className="demo-report-bar-track"><span className={`demo-report-bar-${index % 4}`} style={{ width: `${row.value / maxValue * 100}%` }} /></div>
            </div>)}</div>
          </div>
          <div className="demo-report-details">
            <h3>{t('تفاصيل التقرير', 'Report details')}</h3>
            <p>{t(...selected.basis)}</p>
            <div className="demo-report-table-wrap"><table>
              <thead><tr><th>{t('البند', 'Item')}</th><th>{t('المبلغ', 'Amount')}</th><th>{t('النسبة', 'Share')}</th></tr></thead>
              <tbody>{selected.rows.map((row) => <tr key={`${row.group?.[1] || ''}-${row.name[1]}`}><td>{row.group && <small>{t(...row.group)} · </small>}{t(...row.name)}</td><td>{money(row.value)}</td><td>{rowPercentage(row).toFixed(1)}%</td></tr>)}</tbody>
            </table></div>
          </div>
        </div>
      </section>
    </div>
  );
}
