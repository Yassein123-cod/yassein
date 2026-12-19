import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDateTime, formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';
import { isZatcaPayload } from '../utils/invoiceQr';
import InvoiceWhatsAppButton from './InvoiceWhatsAppButton';
import LanguageToggle from './LanguageToggle';
import { printReport } from './printReport';
import PrintButton from './PrintButton';
import ReportPrintHeader from './ReportPrintHeader';
import { useModalPrintTarget } from './useModalPrintTarget';
import './PosReceiptModal.css';

export default function PosReceiptModal({ receipt, invoice, org, onClose, publicView = false }) {
  useModalPrintTarget('sales-document');
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const formatAmount = (value) => formatNumber(value);
  const paymentMethods = {
    cash: t('نقدي (كاش)', 'Cash'),
    card: t('شبكة / مدى', 'Card / Mada'),
    bnpl: t('تابي / تمارا', 'Tabby / Tamara'),
    customer: t('آجل - ذمم العملاء', 'Credit - customer receivable')
  };
  const [qrImage, setQrImage] = useState('');
  const [qrError, setQrError] = useState('');
  const [paperSize, setPaperSize] = useState(publicView ? 'A4' : '80mm');
  const [logoSrc, setLogoSrc] = useState(org.logo_url || '/logo.png');
  const barcodeRef = useRef(null);
  const canRenderBarcode = /^[\x20-\x7e]+$/.test(String(invoice.invoice_number || ''));
  const barcodeError = canRenderBarcode ? '' : t('رقم الفاتورة غير صالح لإنشاء الباركود.', 'Invoice number is invalid for barcode generation.');
  const isSaudi = (invoice.country_code ?? org.country_code ?? 'SA') === 'SA';
  const qrPayload = isSaudi ? invoice.zatca_qr : invoice.invoice_qr;
  const qrPayloadValid = isSaudi ? isZatcaPayload(qrPayload) : Boolean(qrPayload);
  const currency = currencyLabel({ ...org, currency_code: invoice.currency_code ?? org.currency_code, currency_symbol: invoice.currency_symbol ?? org.currency_symbol }, language);
  const organizationName = receipt.organizationName || org.name || t('المنشأة', 'Organization');
  const address = org.address || t('غير متوفر', 'Unavailable');
  const vatNumber = receipt.vatNumber || org.vat_number || '';
  const isValidVatNumber = isSaudi ? /^\d{15}$/.test(String(vatNumber)) : Boolean(vatNumber);

  useEffect(() => {
    let active = true;

    if (!qrPayloadValid) return () => { active = false; };

    QRCode.toDataURL(qrPayload, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 192
    })
      .then((dataUrl) => {
        if (active) setQrImage(dataUrl);
      })
      .catch(() => {
        if (active) setQrError(t('تعذر إنشاء رمز QR لهذه الفاتورة.', 'Unable to generate a QR code for this invoice.'));
      });

    return () => {
      active = false;
    };
  }, [qrPayload, qrPayloadValid, t]);

  useEffect(() => {
    if (!barcodeRef.current || !canRenderBarcode) return;
    JsBarcode(barcodeRef.current, invoice.invoice_number, {
      format: 'CODE128',
      lineColor: '#0b2545',
      width: 2,
      height: 54,
      displayValue: false,
      margin: 3
    });
  }, [invoice.invoice_number, canRenderBarcode]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const issuedDate = receipt.issuedAt ? new Date(receipt.issuedAt) : null;
  const formattedDate =
    issuedDate && !Number.isNaN(issuedDate.getTime())
      ? formatDateTime(issuedDate, language, { dateStyle: 'short' })
      : t('غير متوفر', 'Unavailable');
  const paymentMethod = paymentMethods[receipt.paymentMethod] || receipt.paymentMethod || t('غير محدد', 'Unspecified');

  return createPortal(
    <div className={`pos-receipt-overlay${publicView ? ' pos-receipt-public' : ''}`} role="presentation">
      <section
        className="pos-receipt-dialog"
        role={publicView ? undefined : 'dialog'}
        aria-modal={publicView ? undefined : 'true'}
        aria-labelledby="pos-receipt-title"
        dir={dir}
      >
        <div className="pos-receipt-actions">
          {publicView && <LanguageToggle />}
          <label className="pos-receipt-paper-selector">
            <span>{t('مقاس الورق', 'Paper Size')}</span>
            <select value={paperSize} onChange={(event) => setPaperSize(event.target.value)}>
              <option value="80mm">{t('إيصال حراري 80 مم', '80 mm Thermal Receipt')}</option>
              <option value="A4">A4</option>
            </select>
          </label>
          <PrintButton onClick={() => printReport('sales-document')}
            disabled={publicView ? Boolean(qrPayloadValid && !qrImage && !qrError) : !qrImage}
            label={t('طباعة الفاتورة', 'Print invoice')} />
          {!publicView && <InvoiceWhatsAppButton invoice={invoice} org={org} />}
          {!publicView && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
            {t('إغلاق', 'Close')}
          </button>
          )}
        </div>

        <article className="pos-receipt-paper" data-paper-size={paperSize}>
          <ReportPrintHeader org={{ ...org, logo_url: logoSrc, name: organizationName, vat_number: isValidVatNumber ? vatNumber : '' }}
            title={t('فاتورة ضريبية مبسطة', 'Simplified Tax Invoice')} period={formattedDate}
            branch={receipt.branchName || t('الفرع الرئيسي', 'Main branch')} brandDetail={`${t('العنوان:', 'Address:')} ${address}`}
            detail={`${t('رقم الفاتورة:', 'Invoice number:')} ${invoice.invoice_number}`} />
          <header className="pos-receipt-header">
            <img
              className="pos-receipt-logo"
              src={logoSrc}
              referrerPolicy="no-referrer"
              alt={t('شعار المنشأة', 'Organization Logo')}
              onError={() => {
                if (logoSrc !== '/logo.png') setLogoSrc('/logo.png');
              }}
            />
            <h2>{organizationName}</h2>
            <div className="pos-receipt-organization-details">
              <p>{t('الفرع:', 'Branch:')} {receipt.branchName || t('الفرع الرئيسي', 'Main Branch')}</p>
              <p>{t('العنوان:', 'Address:')} {address}</p>
            </div>
            {isValidVatNumber ? (
              <div className="pos-receipt-vat-number">
                <span>{t('الرقم الضريبي', 'VAT Number')}</span>
                <strong dir="ltr">{vatNumber}</strong>
              </div>
            ) : (
              <p className="pos-receipt-vat-warning">
                {t('لم يُسجّل رقم ضريبي صالح للمنشأة.', 'No valid VAT number is registered for this organization.')}
              </p>
            )}
          </header>

          <div className="pos-receipt-document-title">
            <h1 id="pos-receipt-title">{t('فاتورة ضريبية مبسطة', 'Simplified Tax Invoice')}</h1>
            <span>{t('Simplified Tax Invoice', 'فاتورة ضريبية مبسطة')}</span>
          </div>

          <div className="pos-receipt-meta">
            <div>
              <span>{t('رقم الفاتورة', 'Invoice Number')}</span>
              <strong dir="ltr">{invoice.invoice_number}</strong>
            </div>
            <div>
              <span>{t('التاريخ والوقت', 'Date and Time')}</span>
              <strong>{formattedDate}</strong>
            </div>
            <div>
              <span>{t('طريقة الدفع', 'Payment Method')}</span>
              <strong>{paymentMethod}</strong>
            </div>
            {receipt.customerName && (
              <div>
                <span>{t('العميل', 'Customer')}</span>
                <strong>{receipt.customerName}</strong>
                {receipt.customerPhone && <small>{receipt.customerPhone}</small>}
                {receipt.customerTaxNumber && <small>{t('الرقم الضريبي:', 'Tax number:')} {receipt.customerTaxNumber}</small>}
              </div>
            )}
            {receipt.qrReconstructed && (
              <p className="pos-receipt-vat-warning">
                {t('أُعيد إنشاء رمز QR لهذه الفاتورة القديمة باستخدام بيانات المنشأة المتاحة حالياً.', 'The QR code for this older invoice was reconstructed using the organization details currently available.')}
              </p>
            )}
          </div>

          <table className="pos-receipt-items">
            <thead>
              <tr>
                <th>{t('الصنف / الخدمة', 'Item / Service')}</th>
                <th>{t('الكمية', 'Quantity')}</th>
                <th>{t('سعر الوحدة', 'Unit Price')}</th>
                <th>{t('الإجمالي', 'Total')}</th>
              </tr>
            </thead>
            <tbody>
              {receipt.items.length > 0 ? (
                receipt.items.map((item, index) => (
                  <tr key={`${item.name}-${index}`}>
                    <td>{item.name}</td>
                    <td>{formatNumber(item.qty, { minimumFractionDigits: 0, maximumFractionDigits: 3 })}</td>
                    <td>{formatAmount(item.price)}</td>
                    <td>{formatAmount(Number(item.price) * Number(item.qty))}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="4" className="pos-receipt-vat-warning">
                    {t('تفاصيل الأصناف غير محفوظة في سجل هذه الفاتورة القديمة.', 'Item details were not saved in this older invoice record.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <div className="pos-receipt-totals">
            <div className="flex justify-between gap-2">
              <span>{t('المجموع قبل الضريبة', 'Subtotal')}</span>
              <span>{formatAmount(invoice.subtotal)} {currency}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{t('ضريبة القيمة المضافة', 'VAT')}</span>
              <span>{formatAmount(invoice.vat_amount)} {currency}</span>
            </div>
            <div className="pos-receipt-grand-total">
              <span>{t('الإجمالي شامل الضريبة', 'Total incl. tax')}</span>
              <span>{formatAmount(invoice.total_amount)} {currency}</span>
            </div>
          </div>

          <div className="pos-receipt-codes">
            {qrImage ? (
              <img src={qrImage} alt={isSaudi ? t('رمز QR للفوترة الإلكترونية السعودية', 'Saudi e-invoicing QR code') : t('رمز QR لبيانات الفاتورة', 'Invoice information QR code')} />
            ) : (
              <p role="status">
                {qrError || (qrPayloadValid
                  ? t('جاري إنشاء رمز QR...', 'Generating QR code...')
                  : t('رمز QR غير متوفر لهذه الفاتورة.', 'A QR code is unavailable for this invoice.'))}
              </p>
            )}
            <div className="pos-receipt-barcode">
              {barcodeError ? (
                <p role="status">{barcodeError}</p>
              ) : (
                <svg ref={barcodeRef} role="img" aria-label={t(`باركود الفاتورة ${invoice.invoice_number}`, `Barcode for invoice ${invoice.invoice_number}`)} />
              )}
              <span dir="ltr">{invoice.invoice_number}</span>
            </div>
            <p className="pos-receipt-thanks">{t('شكراً لزيارتكم', 'Thank you for your visit')}</p>
          </div>
        </article>
      </section>
    </div>, document.body
  );
}
