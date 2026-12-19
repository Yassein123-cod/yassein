import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { formatCurrency, formatDate } from '../utils/formatters';
import { organizationRegion } from '../config/regions';
import { printReport } from './printReport';
import PrintButton from './PrintButton';
import ReportPrintHeader from './ReportPrintHeader';
import { useModalPrintTarget } from './useModalPrintTarget';
import './PurchasePrintModal.css';

export default function PurchasePrintModal({ org, branches = [], restrictedBranchId = null, invoices, suppliers, invoice, attachment, onClose }) {
  useModalPrintTarget('purchase-document');
  const { language, t } = useLanguage();
  const region = organizationRegion(org);
  const money = (value) => formatCurrency(value, language, { currency: region.currency_code, currencySymbol: region.currency_symbol });
  const supplier = invoice && suppliers[invoice.supplier_id];
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onClose]);

  return createPortal(
    <div className="purchase-print-overlay">
      <section className="purchase-print-dialog" role="dialog" aria-modal="true" aria-labelledby="purchase-print-title" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <div className="purchase-print-actions">
          <PrintButton onClick={() => printReport('purchase-document')} />
          <button type="button" onClick={onClose}><X size={16} />{t('إغلاق', 'Close')}</button>
        </div>
        <article className={`purchase-print-paper ${invoice ? 'purchase-print-invoice' : 'purchase-print-register'}`}>
          <ReportPrintHeader org={org} title={invoice ? t('فاتورة مشتريات', 'Purchase invoice') : t('سجل فواتير المشتريات', 'Purchase invoice register')}
            period={invoice ? formatDate(invoice.invoice_date, language) : t('جميع الفترات', 'All periods')}
            branch={invoice || restrictedBranchId ? branches.find((branch) => branch.id === (invoice?.branch_id || restrictedBranchId))?.name || t('فرع غير متاح', 'Unavailable branch') : t('جميع الفروع', 'All branches')}
            brandDetail={org.address} />
          <header className="purchase-print-header">
            <div>
              {org.logo_url && <img className="purchase-print-logo" src={org.logo_url} alt={t('شعار المنشأة', 'Organization logo')} />}
              <strong>{org.name}</strong>
              <p>{t('الرقم الضريبي:', 'Tax number:')} {org.vat_number || '—'}</p>
              <p>{org.address || '—'}</p>
            </div>
            <h2 id="purchase-print-title">{invoice ? t('فاتورة مشتريات', 'Purchase invoice') : t('سجل فواتير المشتريات', 'Purchase invoice register')}</h2>
          </header>
          {invoice ? (
            <>
              <div className="purchase-print-details">
                <p>{t('المورد:', 'Supplier:')} <strong>{supplier?.name || '—'}</strong></p>
                <p>{t('الرقم الضريبي للمورد:', 'Supplier tax number:')} <strong>{supplier?.tax_number || '—'}</strong></p>
                <p>{t('رقم الفاتورة:', 'Invoice number:')} <strong>{invoice.invoice_number}</strong></p>
                <p>{t('التاريخ:', 'Date:')} <strong>{formatDate(invoice.invoice_date, language)}</strong></p>
              </div>
              <p className="purchase-print-note">{t('الفاتورة مسجلة بإجمالي واحد؛ البنود التفصيلية غير محفوظة.', 'This invoice was recorded as one total; detailed line items were not saved.')}</p>
              <table>
                <thead><tr><th>{t('البيان المسجل', 'Recorded description')}</th><th>{t('المبلغ قبل الضريبة', 'Pre-tax amount')}</th></tr></thead>
                <tbody><tr><td>{invoice.description || '—'}</td><td>{money(invoice.subtotal)}</td></tr></tbody>
              </table>
              <dl className="purchase-print-totals">
                <div><dt>{t('قبل الضريبة', 'Pre-tax')}</dt><dd>{money(invoice.subtotal)}</dd></div>
                <div><dt>{t('ضريبة المدخلات', 'Input VAT')}</dt><dd>{money(invoice.vat_amount)}</dd></div>
                <div><dt>{t('الإجمالي', 'Total')}</dt><dd>{money(invoice.total_amount)}</dd></div>
              </dl>
              <p className="purchase-print-attachment">{t('المرفق:', 'Attachment:')} {invoice.attachment_url ? t('مرفق محفوظ مع الفاتورة', 'An attachment is saved with the invoice') : t('لا يوجد', 'None')}</p>
              {attachment && <div className="purchase-print-attachment-link">{attachment}</div>}
            </>
          ) : (
            <table>
              <thead><tr><th>{t('رقم الفاتورة', 'Invoice number')}</th><th>{t('المورد', 'Supplier')}</th><th>{t('التاريخ', 'Date')}</th><th>{t('قبل الضريبة', 'Pre-tax')}</th><th>{t('الضريبة', 'VAT')}</th><th>{t('الإجمالي', 'Total')}</th></tr></thead>
              <tbody>{invoices.map((row) => <tr key={row.id}><td>{row.invoice_number}</td><td>{suppliers[row.supplier_id]?.name || '—'}</td><td>{formatDate(row.invoice_date, language)}</td><td>{money(row.subtotal)}</td><td>{money(row.vat_amount)}</td><td>{money(row.total_amount)}</td></tr>)}</tbody>
            </table>
          )}
        </article>
      </section>
    </div>,
    document.body
  );
}
