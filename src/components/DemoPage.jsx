import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BarChart3, BookOpen, CircleDollarSign, FileText, LayoutDashboard, LockKeyhole, Receipt, ShieldCheck, TrendingUp, Wallet } from 'lucide-react';
import QRCode from 'qrcode';
import { useLanguage } from '../i18n/LanguageContext';
import { MarketSwitcher, useMarket } from '../i18n/MarketContext';
import { createDemoDashboard } from '../utils/demoDashboard';
import { formatCurrency, formatDate } from '../utils/formatters';
import LanguageToggle from './LanguageToggle';
import { FloatingWhatsApp } from './PublicSite';
import { DemoPaymentChart, DemoTrendChart } from './DemoCharts';
import './DemoPage.css';

const ACCOUNTS = [
  { code: '1', name: ['الأصول', 'Assets'], group: true },
  { code: '1101', name: ['النقدية بالصناديق', 'Cash on hand'] },
  { code: '1102', name: ['البنوك ونقاط البيع', 'Banks and card payments'] },
  { code: '2', name: ['الخصوم', 'Liabilities'], group: true },
  { code: '2101', name: ['ضريبة القيمة المضافة المستحقة', 'VAT payable'] },
  { code: '4', name: ['الإيرادات', 'Revenue'], group: true },
  { code: '4101', name: ['إيرادات المبيعات والخدمات', 'Sales and service revenue'] },
  { code: '5', name: ['المصروفات', 'Expenses'], group: true },
  { code: '5101', name: ['المصروفات التشغيلية', 'Operating expenses'] }
];

const TABS = [
  { id: 'dashboard', label: ['لوحة التحكم', 'Dashboard'], icon: LayoutDashboard },
  { id: 'accounts', label: ['شجرة الحسابات', 'Chart of accounts'], icon: BookOpen },
  { id: 'invoices', label: ['الفواتير', 'Invoices'], icon: FileText },
  { id: 'reports', label: ['التقارير المالية', 'Financial reports'], icon: BarChart3 }
];

function InvoiceTable({ invoices, onSelect, money, language }) {
  const { t } = useLanguage();
  return (
    <div className="demo-table-scroll">
      <table className="demo-table">
        <thead><tr>
          <th>{t('رقم الفاتورة', 'Invoice')}</th><th>{t('التاريخ', 'Date')}</th>
          <th>{t('الفرع', 'Branch')}</th><th>{t('الحالة وطريقة الدفع', 'Status and payment')}</th>
          <th>{t('الإجمالي شامل الضريبة', 'Total including VAT')}</th><th><span className="demo-sr-only">{t('التفاصيل', 'Details')}</span></th>
        </tr></thead>
        <tbody>
          {invoices.map((invoice) => (
            <tr key={invoice.number}>
              <td><b dir="ltr">{invoice.number}</b></td><td>{formatDate(invoice.date, language)}</td>
              <td>{t(...invoice.branchName)}</td>
              <td><div className="demo-badges">
                <span className="demo-badge demo-badge-paid">{t('مدفوعة', 'Paid')}</span>
                <span className={`demo-badge demo-badge-${invoice.payment}`}>{t(...invoice.paymentName)}</span>
                <span className="demo-badge demo-badge-tax">{t('ضريبية', 'Tax invoice')}</span>
              </div></td>
              <td><b>{money(invoice.total)}</b></td>
              <td><button type="button" className="demo-text-button" onClick={() => onSelect(invoice)} aria-label={`${t('عرض الفاتورة', 'View invoice')} ${invoice.number}`}>{t('عرض', 'View')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InvoiceQr({ invoice, market }) {
  const { t } = useLanguage();
  const [qr, setQr] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const content = `DEMO ONLY - NOT A VALID INVOICE | ${invoice.number} | ${market} | ${invoice.total}`;
    QRCode.toDataURL(content, { width: 150, margin: 1 }).then((url) => {
      if (active) setQr(url);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [invoice, market]);

  return <div className="demo-qr">
    {qr && <img src={qr} alt={t('رمز QR تجريبي للفاتورة', 'Sample invoice QR code')} width="150" height="150" />}
    {error && <span role="alert">{t('تعذر إنشاء الرمز التجريبي.', 'Could not generate the sample code.')}</span>}
    {!qr && !error && <span>{t('جارٍ إنشاء الرمز...', 'Generating code...')}</span>}
    <small>{t('رمز توضيحي فقط، لا يمثل فاتورة نظامية.', 'Illustration only; not a valid tax invoice.')}</small>
  </div>;
}

export default function DemoPage({ onSignUp, onBack }) {
  const { language, t } = useLanguage();
  const { market } = useMarket();
  const [now] = useState(() => new Date());
  const data = useMemo(() => createDemoDashboard(market, now), [market, now]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedInvoiceNumber, setSelectedInvoiceNumber] = useState(null);
  const [accountSearch, setAccountSearch] = useState('');
  const detailRef = useRef(null);
  const selectedInvoice = data.invoices.find((invoice) => invoice.number === selectedInvoiceNumber);
  useEffect(() => {
    if (selectedInvoiceNumber && activeTab === 'invoices' && detailRef.current) {
      detailRef.current.focus({ preventScroll: true });
      detailRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedInvoiceNumber, activeTab]);
  const tab = TABS.find((item) => item.id === activeTab);
  const accounts = ACCOUNTS.filter((account) =>
    `${account.code} ${account.name.join(' ')}`.toLowerCase().includes(accountSearch.trim().toLowerCase())
  );
  const money = (value) => formatCurrency(value, language, { currency: data.currency, currencySymbol: data.currencySymbol, minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const period = new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', { month: 'long', year: 'numeric', calendar: 'gregory', numberingSystem: 'latn' }).format(now);
  const metrics = [
    { label: ['إجمالي المبيعات شامل الضريبة', 'Total sales including VAT'], value: data.sales, growth: data.growth.sales, icon: Receipt, color: 'green' },
    { label: ['صافي الإيرادات قبل الضريبة', 'Net revenue before VAT'], value: data.current.revenue, growth: data.growth.revenue, icon: CircleDollarSign, color: 'blue' },
    { label: ['المصروفات التشغيلية', 'Operating expenses'], value: data.current.expenses, growth: data.growth.expenses, icon: Wallet, color: 'orange', expense: true },
    { label: ['صافي الربح', 'Net profit'], value: data.current.profit, growth: data.growth.profit, icon: TrendingUp, color: 'purple' }
  ];
  const selectTab = (id) => {
    setActiveTab(id);
    setSelectedInvoiceNumber(null);
  };
  const selectInvoice = (invoice) => {
    setActiveTab('invoices');
    setSelectedInvoiceNumber(invoice.number);
  };

  return (
    <div className="demo-page" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="demo-banner">
        <div><LockKeyhole size={18} /><span>{t('معاينة تجريبية للقراءة فقط — جميع البيانات افتراضية', 'Read-only demo — all data is fictional')}</span></div>
        <button type="button" onClick={onSignUp}>{t('ابدأ تجربتك المجانية لمدة 15 يوماً الآن', 'Start your free 15-day trial now')} <ArrowUpRight size={16} /></button>
      </div>
      <header className="demo-header">
        <div className="demo-brand"><img src="/logo.png" alt="" /><div><strong>{t('نظام نمط السحابي', 'Namat Cloud ERP')}</strong><span>{t('منشأة تجريبية', 'Demo business')}</span></div></div>
        <div className="demo-header-actions"><MarketSwitcher /><LanguageToggle /><button type="button" onClick={onBack}>{t('العودة للرئيسية', 'Back to home')}</button></div>
      </header>
      <div className="demo-layout">
        <nav className="demo-nav" aria-label={t('أقسام المعاينة', 'Demo sections')}>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} className={id === activeTab ? 'is-active' : ''} aria-current={id === activeTab ? 'page' : undefined} onClick={() => selectTab(id)}>
              <Icon size={19} /><span>{t(...label)}</span>
            </button>
          ))}
        </nav>
        <main className="demo-main">
          <div className="demo-title"><div><span>{t('منشأة تجريبية', 'Demo business')}</span><h1>{t(...tab.label)}</h1></div><span>{t('بيانات توضيحية', 'Sample data')} • {period}</span></div>
          {activeTab === 'dashboard' && (
            <>
              <div className="demo-metrics">
                {metrics.map(({ label, value, growth, icon: Icon, color, expense }) => <article key={color}>
                  <div className="demo-metric-heading"><span>{t(...label)}</span><div className={`demo-metric-icon demo-icon-${color}`}><Icon size={20} /></div></div>
                  <strong>{money(value)}</strong>
                  <div className={`demo-growth ${expense ? 'is-expense' : ''}`}><ArrowUpRight size={14} /> +{growth.toFixed(1)}% <span>{t('مقارنة بالشهر السابق', 'vs. previous month')}</span></div>
                </article>)}
              </div>
              <div className="demo-charts">
                <DemoTrendChart months={data.months} money={money} />
                <DemoPaymentChart payments={data.payments} taxRate={data.taxRate} money={money} />
              </div>
              <div className="demo-insights">
                <section className="demo-card"><div className="demo-chart-heading"><div><h2>{t('أداء الفروع', 'Branch performance')}</h2><p>{t('الإيرادات قبل الضريبة', 'Revenue before VAT')}</p></div></div>
                  <div className="demo-branches">{data.branches.map((branch, index) => <div key={branch.id}>
                    <div className="demo-branch-label"><strong>{t(...branch.name)}</strong><span>{money(branch.revenue)}</span></div>
                    <div className="demo-progress" role="progressbar" aria-label={t(...branch.name)} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(branch.revenue / data.current.revenue * 100)}>
                      <span className={`demo-progress-${index}`} style={{ width: `${branch.revenue / data.current.revenue * 100}%` }} />
                    </div>
                  </div>)}</div>
                  <div className="demo-services"><h3>{t('الخدمات الأكثر مبيعاً', 'Best-selling services')}</h3>
                    {data.services.map((service) => <div key={service.id}><span>{t(...service.name)}</span><strong>{money(service.revenue)}</strong></div>)}
                  </div>
                </section>
                <section className="demo-card"><div className="demo-chart-heading"><div><h2>{t('الوضع الضريبي والامتثال', 'Tax and compliance overview')}</h2><p>{t('حساب توضيحي بافتراض خصم ضريبة المصروفات بالكامل', 'Illustrative calculation assuming all expense VAT is deductible')}</p></div><ShieldCheck size={23} color="#16a36a" /></div>
                  <dl className="demo-tax-summary">
                    <div><dt>{t('ضريبة المخرجات', 'Output VAT')}</dt><dd>{money(data.outputTax)}</dd></div>
                    <div><dt>{t('ضريبة المدخلات', 'Input VAT')}</dt><dd>{money(data.inputTax)}</dd></div>
                    <div><dt>{t('صافي الضريبة المستحقة', 'Net VAT due')}</dt><dd>{money(data.taxDue)}</dd></div>
                  </dl>
                  <div className="demo-compliance"><span className="demo-status-dot" />{t('الفوترة الإلكترونية: محاكاة توضيحية فقط، دون اتصال فعلي.', 'E-invoicing: simulation only, not connected to a tax authority.')}</div>
                </section>
              </div>
              <section className="demo-card"><div className="demo-card-heading"><h2>{t('أحدث الفواتير', 'Recent invoices')}</h2><button type="button" className="demo-text-button" onClick={() => selectTab('invoices')}>{t('عرض الكل', 'View all')}</button></div><InvoiceTable invoices={data.invoices} onSelect={selectInvoice} money={money} language={language} /></section>
            </>
          )}
          {activeTab === 'accounts' && (
            <section className="demo-card">
              <div className="demo-card-heading"><h2>{t('دليل الحسابات', 'Account directory')}</h2></div>
              <label className="demo-search-label" htmlFor="demo-account-search">{t('البحث في الحسابات', 'Search accounts')}</label>
              <input id="demo-account-search" className="demo-search" value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} placeholder={t('اسم الحساب أو رقمه', 'Account name or code')} />
              <ul className="demo-accounts">{accounts.map((account) => <li className={account.group ? 'is-group' : ''} key={account.code}><span dir="ltr">{account.code}</span><strong>{t(...account.name)}</strong></li>)}</ul>
              {accounts.length === 0 && <p>{t('لا توجد حسابات مطابقة.', 'No matching accounts.')}</p>}
            </section>
          )}
          {activeTab === 'invoices' && (
            <section className="demo-card"><h2>{t('سجل الفواتير', 'Invoice register')}</h2><InvoiceTable invoices={data.invoices} onSelect={selectInvoice} money={money} language={language} />
              {selectedInvoice && <div className="demo-invoice-detail" aria-live="polite" ref={detailRef} tabIndex="-1">
                <div><h3>{t('تفاصيل الفاتورة', 'Invoice details')} <span dir="ltr">{selectedInvoice.number}</span></h3>
                  <p>{t('الفرع', 'Branch')}: <strong>{t(...selectedInvoice.branchName)}</strong></p>
                  <p>{t('طريقة الدفع', 'Payment')}: <strong>{t(...selectedInvoice.paymentName)}</strong></p>
                  <p>{t('المبلغ قبل الضريبة', 'Subtotal')}: <strong>{money(selectedInvoice.subtotal)}</strong></p>
                  <p>{t('ضريبة القيمة المضافة', 'VAT')} {Math.round(data.taxRate * 10000) / 100}%: <strong>{money(selectedInvoice.tax)}</strong></p>
                  <p>{t('الإجمالي', 'Total')}: <strong>{money(selectedInvoice.total)}</strong></p>
                  <button type="button" className="demo-text-button" onClick={() => setSelectedInvoiceNumber(null)}>{t('إغلاق التفاصيل', 'Close details')}</button>
                </div>
                <InvoiceQr key={`${market}-${selectedInvoice.number}`} invoice={selectedInvoice} market={market} />
              </div>}
            </section>
          )}
          {activeTab === 'reports' && (
            <section className="demo-card"><h2>{t('ملخص قائمة الدخل', 'Income statement summary')}</h2>
              <p className="demo-muted">{t('فترة افتراضية', 'Sample period')}: {period}</p>
              <dl className="demo-report">
                <div><dt>{t('الإيرادات قبل الضريبة', 'Revenue before VAT')}</dt><dd>{money(data.current.revenue)}</dd></div>
                <div><dt>{t('المصروفات التشغيلية', 'Operating expenses')}</dt><dd>{money(data.current.expenses)}</dd></div>
                <div><dt>{t('صافي الربح', 'Net profit')}</dt><dd>{money(data.current.profit)}</dd></div>
                <div><dt>{t('ضريبة القيمة المضافة على المبيعات', 'VAT on sales')}</dt><dd>{money(data.outputTax)}</dd></div>
              </dl>
            </section>
          )}
        </main>
      </div>
      <FloatingWhatsApp />
    </div>
  );
}
