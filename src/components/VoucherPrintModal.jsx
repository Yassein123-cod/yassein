import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { amountInWords } from '../lib/arabicAmountWords';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDate as formatLocalizedDate, formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';
import { printReport } from './printReport';
import PrintButton from './PrintButton';
import ReportPrintHeader from './ReportPrintHeader';
import { useModalPrintTarget } from './useModalPrintTarget';
import './VoucherPrintModal.css';

function formatAmount(value) {
  return formatNumber(value);
}

export default function VoucherPrintModal({ voucher, org, onClose }) {
  useModalPrintTarget('voucher-document');
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
  const [paperSize, setPaperSize] = useState('A4');
  const [logoSrc, setLogoSrc] = useState(org.logo_url || '/logo.png');
  const isTransfer = voucher.type === 'transfer';

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div className="voucher-print-overlay" role="presentation">
      <section
        className="voucher-print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="voucher-print-title"
        dir={language === 'ar' ? 'rtl' : 'ltr'}
      >
        <div className="voucher-print-actions">
          <label className="voucher-paper-selector">
            <span>{t('مقاس الورق', 'Paper size')}</span>
            <select value={paperSize} onChange={(event) => setPaperSize(event.target.value)}>
              <option value="A4">A4</option>
              <option value="A5">A5</option>
            </select>
          </label>
          <PrintButton onClick={() => printReport('voucher-document')} label={t('طباعة السند', 'Print voucher')} />
          <button type="button" onClick={onClose} className="voucher-action-secondary">
            <X className="h-4 w-4" />
            {t('إغلاق', 'Close')}
          </button>
        </div>

        <article className="voucher-print-paper" data-paper-size={paperSize} dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <ReportPrintHeader org={{ ...org, logo_url: logoSrc }} title={isTransfer ? t('إشعار تحويل نقدي', 'Cash transfer notice') : t('سند صرف نقدي / بنكي', 'Cash / bank payment voucher')}
            period={formatLocalizedDate(voucher.entryDate, language, { dateStyle: 'long' })} branch={voucher.branchName || t('الفرع الرئيسي', 'Main branch')}
            detail={`${t('رقم السند / القيد:', 'Voucher / entry number:')} ${voucher.voucherNumber}`} />
          <header className="voucher-print-header">
            <div className="voucher-organization">
              <img
                src={logoSrc}
                alt={t('شعار المنشأة', 'Organization logo')}
                onError={() => {
                  if (logoSrc !== '/logo.png') setLogoSrc('/logo.png');
                }}
              />
              <div>
                <h2>{org.name || t('المنشأة', 'Organization')}</h2>
                <p>{t('الرقم الضريبي:', 'VAT number:')} {org.vat_number || t('غير مسجل', 'Not registered')}</p>
                <p>{t('الفرع:', 'Branch:')} {voucher.branchName || t('الفرع الرئيسي', 'Main branch')}</p>
              </div>
            </div>
            <div className="voucher-reference">
              <span>{t('رقم السند / القيد', 'Voucher / entry number')}</span>
              <strong dir="ltr">{voucher.voucherNumber}</strong>
            </div>
          </header>

          <h1 id="voucher-print-title" className="voucher-print-title">
            {isTransfer ? t('إشعار تحويل نقدي', 'Cash transfer notice') : t('سند صرف نقدي / بنكي', 'Cash / bank payment voucher')}
          </h1>

          <table className="voucher-details-table">
            <tbody>
              <tr>
                <th>{t('التاريخ', 'Date')}</th>
                <td>{formatLocalizedDate(voucher.entryDate, language, { dateStyle: 'long' })}</td>
                <th>{t('المبلغ', 'Amount')}</th>
                <td className="voucher-amount">{formatAmount(voucher.amount)} {currency}</td>
              </tr>
              <tr>
                <th>{t('المبلغ كتابةً', 'Amount')}</th>
                <td colSpan="3">{amountInWords(voucher.amount, language, org)}</td>
              </tr>
              <tr>
                <th>{isTransfer ? t('حساب التحويل منه', 'Transfer from account') : t('حساب السداد', 'Payment account')}</th>
                <td>{voucher.paymentAccount || '—'}</td>
                <th>{isTransfer ? t('الحساب المستلم', 'Receiving account') : t('بند المصروف', 'Expense item')}</th>
                <td>{voucher.counterparty || '—'}</td>
              </tr>
              {!isTransfer && (
                <tr>
                  <th>{t('الضريبة المستردة', 'Recoverable tax')}</th>
                  <td colSpan="3">{formatAmount(voucher.vatAmount)} {currency}</td>
                </tr>
              )}
              <tr>
                <th>{t('البيان التفصيلي', 'Description')}</th>
                <td colSpan="3" className="voucher-description">
                  {voucher.description || '—'}
                </td>
              </tr>
            </tbody>
          </table>

          <footer className="voucher-signatures">
            <div><span>{t('إعداد المحاسب / أمين الصندوق', 'Prepared by accountant / cashier')}</span><i /></div>
            <div><span>{t('اعتماد الإدارة', 'Management approval')}</span><i /></div>
            <div><span>{t('توقيع المستلم', 'Recipient signature')}</span><i /></div>
          </footer>
        </article>
      </section>
    </div>, document.body
  );
}
