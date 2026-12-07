import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Printer, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import './PosReceiptModal.css';

function isZatcaTlvPayload(payload) {
  if (typeof payload !== 'string' || !payload || payload.startsWith('NamatZATCA|')) {
    return false;
  }

  try {
    const bytes = atob(payload);
    let offset = 0;
    for (let expectedTag = 1; expectedTag <= 5; expectedTag += 1) {
      if (offset + 2 > bytes.length || bytes.charCodeAt(offset) !== expectedTag) return false;
      const length = bytes.charCodeAt(offset + 1);
      offset += 2 + length;
      if (offset > bytes.length) return false;
    }
    return offset === bytes.length;
  } catch {
    return false;
  }
}

export default function PosReceiptModal({ receipt, invoice, org, onClose }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const locale = language === 'ar' ? 'ar-SA' : 'en-US';
  const formatAmount = (value) => new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value || 0));
  const paymentMethods = {
    cash: t('نقدي (كاش)', 'Cash'),
    card: t('شبكة / مدى', 'Card / Mada'),
    bnpl: t('تابي / تمارا', 'Tabby / Tamara')
  };
  const [qrImage, setQrImage] = useState('');
  const [qrError, setQrError] = useState('');
  const [paperSize, setPaperSize] = useState('80mm');
  const [logoSrc, setLogoSrc] = useState(org.logo_url || '/logo.png');
  const barcodeRef = useRef(null);
  const canRenderBarcode = /^[\x20-\x7e]+$/.test(String(invoice.invoice_number || ''));
  const barcodeError = canRenderBarcode ? '' : t('رقم الفاتورة غير صالح لإنشاء الباركود.', 'Invoice number is invalid for barcode generation.');
  const qrPayloadValid = isZatcaTlvPayload(invoice.zatca_qr);
  const organizationName = org.name || receipt.organizationName || t('المنشأة', 'Organization');
  const address = org.national_address || t('المملكة العربية السعودية', 'Saudi Arabia');
  const vatNumber = receipt.vatNumber || org.vat_number || '';
  const isValidVatNumber = /^\d{15}$/.test(String(vatNumber));

  useEffect(() => {
    let active = true;

    if (!qrPayloadValid) return () => { active = false; };

    QRCode.toDataURL(invoice.zatca_qr, {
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
  }, [invoice.zatca_qr, qrPayloadValid, t]);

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
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const issuedDate = receipt.issuedAt ? new Date(receipt.issuedAt) : null;
  const formattedDate =
    issuedDate && !Number.isNaN(issuedDate.getTime())
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: 'short',
          timeStyle: 'short',
          timeZone: 'Asia/Riyadh'
        }).format(issuedDate)
      : t('غير متوفر', 'Unavailable');
  const paymentMethod = paymentMethods[receipt.paymentMethod] || receipt.paymentMethod || t('غير محدد', 'Unspecified');

  return (
    <div className="pos-receipt-overlay" role="presentation">
      <section
        className="pos-receipt-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-receipt-title"
        dir={dir}
      >
        <div className="pos-receipt-actions">
          <label className="pos-receipt-paper-selector">
            <span>{t('مقاس الورق', 'Paper Size')}</span>
            <select value={paperSize} onChange={(event) => setPaperSize(event.target.value)}>
              <option value="80mm">{t('إيصال حراري 80 مم', '80 mm Thermal Receipt')}</option>
              <option value="A4">A4</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!qrImage}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60"
          >
            <Printer className="h-4 w-4" />
            {t('طباعة الفاتورة', 'Print Invoice')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
            {t('إغلاق', 'Close')}
          </button>
        </div>

        <article className="pos-receipt-paper" data-paper-size={paperSize}>
          <header className="pos-receipt-header">
            <img
              className="pos-receipt-logo"
              src={logoSrc}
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
                    <td>{item.qty}</td>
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
              <span>{formatAmount(invoice.subtotal)} {t('ر.س', 'SAR')}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{t('ضريبة القيمة المضافة (15%)', 'VAT (15%)')}</span>
              <span>{formatAmount(invoice.vat_amount)} {t('ر.س', 'SAR')}</span>
            </div>
            <div className="pos-receipt-grand-total">
              <span>{t('الإجمالي شامل الضريبة', 'Total incl. tax')}</span>
              <span>{formatAmount(invoice.total_amount)} {t('ر.س', 'SAR')}</span>
            </div>
          </div>

          <div className="pos-receipt-codes">
            {qrImage ? (
              <img src={qrImage} alt={t('رمز QR للفوترة الإلكترونية السعودية', 'Saudi e-invoicing QR code')} />
            ) : (
              <p role="status">
                {qrError || (qrPayloadValid
                  ? t('جاري إنشاء رمز QR...', 'Generating QR code...')
                  : t('رمز QR غير متوفر بصيغة ZATCA TLV لهذه الفاتورة.', 'A ZATCA TLV QR code is unavailable for this invoice.'))}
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
    </div>
  );
}
