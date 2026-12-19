import React, { useEffect, useMemo, useState } from 'react';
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
import './JournalPrintModal.css';

function formatAmount(value) {
  return formatNumber(value);
}

export default function JournalPrintModal({ entry, org, onClose }) {
  useModalPrintTarget('journal-document');
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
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

  return createPortal(
    <div className="journal-print-overlay" role="presentation">
      <section
        className="journal-print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-print-title"
        dir={language === 'ar' ? 'rtl' : 'ltr'}
      >
        <div className="journal-print-actions">
          <PrintButton onClick={() => printReport('journal-document')} label={t('طباعة القيد', 'Print journal entry')} />
          <button type="button" onClick={onClose} className="journal-print-secondary">
            <X className="h-4 w-4" />
            {t('إغلاق', 'Close')}
          </button>
        </div>

        <article className="journal-print-paper" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <ReportPrintHeader org={{ ...org, logo_url: logoSrc }} title={t('سند قيد يومية', 'Journal entry voucher')}
            period={formatLocalizedDate(entry.entry_date, language, { dateStyle: 'long' })} branch={entry.branchName || t('الفرع الرئيسي', 'Main branch')}
            detail={`${t('رقم القيد:', 'Entry number:')} ${entry.entry_number}`} />
          <header className="journal-print-header">
            <div className="journal-print-organization">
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
                <p>{t('الفرع:', 'Branch:')} {entry.branchName || t('الفرع الرئيسي', 'Main branch')}</p>
              </div>
            </div>
            <div className="journal-print-reference">
              <span>{t('رقم القيد', 'Entry number')}</span>
              <strong dir="ltr">{entry.entry_number}</strong>
              <span>{t('التاريخ:', 'Date:')} {formatLocalizedDate(entry.entry_date, language, { dateStyle: 'long' })}</span>
            </div>
          </header>

          <h1 id="journal-print-title" className="journal-print-title">{t('سند قيد يومية', 'Journal entry voucher')}</h1>
          <p className="journal-print-description">{t('البيان العام:', 'Description:')} {entry.description || '—'}</p>

          <table className="journal-print-table">
            <thead>
              <tr>
                <th>{t('رمز الحساب', 'Account code')}</th>
                <th>{t('اسم الحساب', 'Account name')}</th>
                <th>{t('البيان', 'Description')}</th>
                <th>{t('مدين', 'Debit')} ({currency})</th>
                <th>{t('دائن', 'Credit')} ({currency})</th>
              </tr>
            </thead>
            <tbody>
              {entry.lines.map((line) => (
                <tr key={line.id}>
                  <td dir="ltr">{line.account?.code || '—'}</td>
                  <td>{line.account?.name_ar || t('حساب غير معروف', 'Unknown account')}</td>
                  <td>{line.memo || '—'}</td>
                  <td dir="ltr">{formatAmount(line.debit)}</td>
                  <td dir="ltr">{formatAmount(line.credit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan="3">{t('الإجمالي', 'Total')}</th>
                <th dir="ltr">{formatAmount(totals.debit)}</th>
                <th dir="ltr">{formatAmount(totals.credit)}</th>
              </tr>
            </tfoot>
          </table>

          <p className="journal-print-amount-words">
            {t('إجمالي القيد كتابةً:', 'Entry total amount:')} {amountInWords(totals.debit, language, org)}
          </p>

          <footer className="journal-print-signatures">
            <div><span>{t('إعداد المحاسب', 'Prepared by accountant')}</span><i /></div>
            <div><span>{t('المراجع المالي', 'Financial reviewer')}</span><i /></div>
            <div><span>{t('اعتماد المدير العام', 'General manager approval')}</span><i /></div>
          </footer>
        </article>
      </section>
    </div>, document.body
  );
}
