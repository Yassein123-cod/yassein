import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { amountInArabicWords } from '../lib/arabicAmountWords';
import './VoucherPrintModal.css';

function formatAmount(value) {
  return Number(value || 0).toLocaleString('ar-SA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'long',
    calendar: 'gregory',
    numberingSystem: 'latn'
  }).format(date);
}

export default function VoucherPrintModal({ voucher, org, onClose }) {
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

  return (
    <div className="voucher-print-overlay" role="presentation">
      <section
        className="voucher-print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="voucher-print-title"
        dir="rtl"
      >
        <div className="voucher-print-actions">
          <label className="voucher-paper-selector">
            <span>مقاس الورق</span>
            <select value={paperSize} onChange={(event) => setPaperSize(event.target.value)}>
              <option value="A4">A4</option>
              <option value="A5">A5</option>
            </select>
          </label>
          <button type="button" onClick={() => window.print()} className="voucher-action-primary">
            <Printer className="h-4 w-4" />
            طباعة السند
          </button>
          <button type="button" onClick={onClose} className="voucher-action-secondary">
            <X className="h-4 w-4" />
            إغلاق
          </button>
        </div>

        <article className="voucher-print-paper" data-paper-size={paperSize}>
          <header className="voucher-print-header">
            <div className="voucher-organization">
              <img
                src={logoSrc}
                alt="شعار المنشأة"
                onError={() => {
                  if (logoSrc !== '/logo.png') setLogoSrc('/logo.png');
                }}
              />
              <div>
                <h2>{org.name || 'المنشأة'}</h2>
                <p>الرقم الضريبي: {org.vat_number || 'غير مسجل'}</p>
                <p>الفرع: {voucher.branchName || 'الفرع الرئيسي'}</p>
              </div>
            </div>
            <div className="voucher-reference">
              <span>رقم السند / القيد</span>
              <strong dir="ltr">{voucher.voucherNumber}</strong>
            </div>
          </header>

          <h1 id="voucher-print-title" className="voucher-print-title">
            {isTransfer ? 'إشعار تحويل نقدي' : 'سند صرف نقدي / بنكي'}
          </h1>

          <table className="voucher-details-table">
            <tbody>
              <tr>
                <th>التاريخ</th>
                <td>{formatDate(voucher.entryDate)}</td>
                <th>المبلغ</th>
                <td className="voucher-amount">{formatAmount(voucher.amount)} ر.س</td>
              </tr>
              <tr>
                <th>المبلغ كتابةً</th>
                <td colSpan="3">{amountInArabicWords(voucher.amount)}</td>
              </tr>
              <tr>
                <th>{isTransfer ? 'حساب التحويل منه' : 'حساب السداد'}</th>
                <td>{voucher.paymentAccount || '—'}</td>
                <th>{isTransfer ? 'الحساب المستلم' : 'بند المصروف'}</th>
                <td>{voucher.counterparty || '—'}</td>
              </tr>
              {!isTransfer && (
                <tr>
                  <th>الضريبة المستردة</th>
                  <td colSpan="3">{formatAmount(voucher.vatAmount)} ر.س</td>
                </tr>
              )}
              <tr>
                <th>البيان التفصيلي</th>
                <td colSpan="3" className="voucher-description">
                  {voucher.description || '—'}
                </td>
              </tr>
            </tbody>
          </table>

          <footer className="voucher-signatures">
            <div><span>إعداد المحاسب / أمين الصندوق</span><i /></div>
            <div><span>اعتماد الإدارة</span><i /></div>
            <div><span>توقيع المستلم</span><i /></div>
          </footer>
        </article>
      </section>
    </div>
  );
}
