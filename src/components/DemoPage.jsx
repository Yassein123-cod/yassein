import React, { useState } from 'react';
import { BarChart3, BookOpen, FileText, LayoutDashboard, LockKeyhole } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import LanguageToggle from './LanguageToggle';
import { FloatingWhatsApp } from './PublicSite';
import './DemoPage.css';

const INVOICES = [
  { number: 'INV-1003', date: '2026-12-03', branch: ['الرياض', 'Riyadh'], payment: ['نقدي', 'Cash'], subtotal: 1000 },
  { number: 'INV-1002', date: '2026-12-02', branch: ['الخبر', 'Al Khobar'], payment: ['شبكة', 'Card'], subtotal: 500 },
  { number: 'INV-1001', date: '2026-12-01', branch: ['الرياض', 'Riyadh'], payment: ['نقدي', 'Cash'], subtotal: 200 }
];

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

const REVENUE = INVOICES.reduce((sum, invoice) => sum + invoice.subtotal, 0);
const VAT = REVENUE * 0.15;
const EXPENSES = 700;
const formatAmount = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function InvoiceTable({ onSelect }) {
  const { t } = useLanguage();
  return (
    <div className="demo-table-scroll">
      <table className="demo-table">
        <thead><tr>
          <th>{t('رقم الفاتورة', 'Invoice')}</th><th>{t('التاريخ', 'Date')}</th>
          <th>{t('الفرع', 'Branch')}</th><th>{t('طريقة الدفع', 'Payment')}</th>
          <th>{t('الإجمالي شامل الضريبة', 'Total including VAT')}</th><th><span className="demo-sr-only">{t('التفاصيل', 'Details')}</span></th>
        </tr></thead>
        <tbody>
          {INVOICES.map((invoice) => (
            <tr key={invoice.number}>
              <td dir="ltr">{invoice.number}</td><td dir="ltr">{invoice.date}</td>
              <td>{t(...invoice.branch)}</td><td>{t(...invoice.payment)}</td>
              <td>{formatAmount(invoice.subtotal * 1.15)}</td>
              <td><button type="button" className="demo-text-button" onClick={() => onSelect(invoice)}>{t('عرض', 'View')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DemoPage({ onSignUp, onBack }) {
  const { language, t } = useLanguage();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [accountSearch, setAccountSearch] = useState('');
  const tab = TABS.find((item) => item.id === activeTab);
  const accounts = ACCOUNTS.filter((account) =>
    `${account.code} ${account.name.join(' ')}`.toLowerCase().includes(accountSearch.trim().toLowerCase())
  );
  const money = (value) => `${formatAmount(value)} ${t('ر.س', 'SAR')}`;

  const selectTab = (id) => {
    setActiveTab(id);
    setSelectedInvoice(null);
  };

  return (
    <div className="demo-page" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="demo-banner">
        <div><LockKeyhole size={18} /><span>{t('معاينة تجريبية للقراءة فقط — جميع البيانات افتراضية', 'Read-only demo — all data is fictional')}</span></div>
        <button type="button" onClick={onSignUp}>{t('أنشئ حساب منشأتك الآن مجاناً لمدة 15 يوماً', 'Create your business account — free for 15 days')}</button>
      </div>
      <header className="demo-header">
        <div className="demo-brand"><img src="/logo.png" alt="" /><div><strong>{t('نظام نمط السحابي', 'Namat Cloud ERP')}</strong><span>{t('منشأة تجريبية', 'Demo business')}</span></div></div>
        <div className="demo-header-actions"><LanguageToggle /><button type="button" onClick={onBack}>{t('العودة للرئيسية', 'Back to home')}</button></div>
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
          <div className="demo-title"><div><span>{t('منشأة تجريبية', 'Demo business')}</span><h1>{t(...tab.label)}</h1></div><span>{t('بيانات توضيحية', 'Sample data')}</span></div>
          {activeTab === 'dashboard' && (
            <>
              <div className="demo-metrics">
                <article><span>{t('المبيعات شاملة الضريبة', 'Sales including VAT')}</span><strong>{money(REVENUE + VAT)}</strong></article>
                <article><span>{t('صافي الإيرادات', 'Net revenue')}</span><strong>{money(REVENUE)}</strong></article>
                <article><span>{t('المصروفات', 'Expenses')}</span><strong>{money(EXPENSES)}</strong></article>
                <article><span>{t('الفروع', 'Branches')}</span><strong>2</strong></article>
              </div>
              <section className="demo-card"><div className="demo-card-heading"><h2>{t('أحدث الفواتير', 'Recent invoices')}</h2><button type="button" className="demo-text-button" onClick={() => selectTab('invoices')}>{t('عرض الكل', 'View all')}</button></div><InvoiceTable onSelect={(invoice) => { setActiveTab('invoices'); setSelectedInvoice(invoice); }} /></section>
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
            <section className="demo-card"><h2>{t('سجل الفواتير', 'Invoice register')}</h2><InvoiceTable onSelect={setSelectedInvoice} />
              {selectedInvoice && <div className="demo-invoice-detail" aria-live="polite">
                <h3>{t('تفاصيل الفاتورة', 'Invoice details')} <span dir="ltr">{selectedInvoice.number}</span></h3>
                <p>{t('المبلغ قبل الضريبة', 'Subtotal')}: <strong>{money(selectedInvoice.subtotal)}</strong></p>
                <p>{t('ضريبة القيمة المضافة 15%', 'VAT 15%')}: <strong>{money(selectedInvoice.subtotal * 0.15)}</strong></p>
                <p>{t('الإجمالي', 'Total')}: <strong>{money(selectedInvoice.subtotal * 1.15)}</strong></p>
                <button type="button" className="demo-text-button" onClick={() => setSelectedInvoice(null)}>{t('إغلاق التفاصيل', 'Close details')}</button>
              </div>}
            </section>
          )}
          {activeTab === 'reports' && (
            <section className="demo-card"><h2>{t('ملخص قائمة الدخل', 'Income statement summary')}</h2>
              <p className="demo-muted">{t('فترة افتراضية: ديسمبر 2026', 'Sample period: December 2026')}</p>
              <dl className="demo-report">
                <div><dt>{t('الإيرادات قبل الضريبة', 'Revenue before VAT')}</dt><dd>{money(REVENUE)}</dd></div>
                <div><dt>{t('المصروفات التشغيلية', 'Operating expenses')}</dt><dd>{money(EXPENSES)}</dd></div>
                <div><dt>{t('صافي الربح', 'Net profit')}</dt><dd>{money(REVENUE - EXPENSES)}</dd></div>
                <div><dt>{t('ضريبة القيمة المضافة على المبيعات', 'VAT on sales')}</dt><dd>{money(VAT)}</dd></div>
              </dl>
            </section>
          )}
        </main>
      </div>
      <FloatingWhatsApp />
    </div>
  );
}
