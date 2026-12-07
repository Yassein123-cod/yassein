import React, { useEffect, useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { amountInArabicWords } from '../lib/arabicAmountWords';
import './JournalPrintModal.css';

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

export default function JournalPrintModal({ entry, org, onClose }) {
  const [logoSrc, setLogoSrc] = useState(org.logo_url || '/logo.png');
  const totals = useMemo(
    () => entry.lines.reduce(
      (sum, line) => ({
        debit: sum.debit + Number(line.debit || 0),
        credit: sum.credit + Number(line.credit || 0)
      }),
      { debit: 0, credit: 0 }
    ),
    [entry.lines]
  );

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="journal-print-overlay" role="presentation">
      <section
        className="journal-print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-print-title"
        dir="rtl"
      >
        <div className="journal-print-actions">
          <button type="button" onClick={() => window.print()} className="journal-print-primary">
            <Printer className="h-4 w-4" />
            طباعة القيد
          </button>
          <button type="button" onClick={onClose} className="journal-print-secondary">
            <X className="h-4 w-4" />
            إغلاق
          </button>
        </div>

        <article className="journal-print-paper">
          <header className="journal-print-header">
            <div className="journal-print-organization">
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
                <p>الفرع: {entry.branchName || 'الفرع الرئيسي'}</p>
              </div>
            </div>
            <div className="journal-print-reference">
              <span>رقم القيد</span>
              <strong dir="ltr">{entry.entry_number}</strong>
              <span>التاريخ: {formatDate(entry.entry_date)}</span>
            </div>
          </header>

          <h1 id="journal-print-title" className="journal-print-title">سند قيد يومية</h1>
          <p className="journal-print-description">البيان العام: {entry.description || '—'}</p>

          <table className="journal-print-table">
            <thead>
              <tr>
                <th>رمز الحساب</th>
                <th>اسم الحساب</th>
                <th>البيان</th>
                <th>مدين (ر.س)</th>
                <th>دائن (ر.س)</th>
              </tr>
            </thead>
            <tbody>
              {entry.lines.map((line) => (
                <tr key={line.id}>
                  <td dir="ltr">{line.account?.code || '—'}</td>
                  <td>{line.account?.name_ar || 'حساب غير معروف'}</td>
                  <td>{line.memo || '—'}</td>
                  <td dir="ltr">{formatAmount(line.debit)}</td>
                  <td dir="ltr">{formatAmount(line.credit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan="3">الإجمالي</th>
                <th dir="ltr">{formatAmount(totals.debit)}</th>
                <th dir="ltr">{formatAmount(totals.credit)}</th>
              </tr>
            </tfoot>
          </table>

          <p className="journal-print-amount-words">
            إجمالي القيد كتابةً: {amountInArabicWords(totals.debit)}
          </p>

          <footer className="journal-print-signatures">
            <div><span>إعداد المحاسب</span><i /></div>
            <div><span>المراجع المالي</span><i /></div>
            <div><span>اعتماد المدير العام</span><i /></div>
          </footer>
        </article>
      </section>
    </div>
  );
}
