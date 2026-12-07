import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Printer, X } from 'lucide-react';
import './PosReceiptModal.css';

const PAYMENT_METHODS = {
  cash: 'نقدي (كاش)',
  card: 'شبكة / مدى',
  bnpl: 'تابي / تمارا'
};

const formatAmount = (value) => Number(value || 0).toFixed(2);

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
  const [qrImage, setQrImage] = useState('');
  const [qrError, setQrError] = useState('');
  const [paperSize, setPaperSize] = useState('80mm');
  const [logoSrc, setLogoSrc] = useState(org.logo_url || '/logo.png');
  const barcodeRef = useRef(null);
  const canRenderBarcode = /^[\x20-\x7e]+$/.test(String(invoice.invoice_number || ''));
  const barcodeError = canRenderBarcode ? '' : 'رقم الفاتورة غير صالح لإنشاء الباركود.';
  const qrPayloadValid = isZatcaTlvPayload(invoice.zatca_qr);
  const organizationName = org.name || receipt.organizationName || 'المنشأة';
  const address = org.national_address || 'المملكة العربية السعودية';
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
        if (active) setQrError('تعذر إنشاء رمز QR لهذه الفاتورة.');
      });

    return () => {
      active = false;
    };
  }, [invoice.zatca_qr, qrPayloadValid]);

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
      ? new Intl.DateTimeFormat('ar-SA', {
          dateStyle: 'short',
          timeStyle: 'short',
          timeZone: 'Asia/Riyadh'
        }).format(issuedDate)
      : 'غير متوفر';
  const paymentMethod = PAYMENT_METHODS[receipt.paymentMethod] || receipt.paymentMethod || 'غير محدد';

  return (
    <div className="pos-receipt-overlay" role="presentation">
      <section
        className="pos-receipt-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-receipt-title"
        dir="rtl"
      >
        <div className="pos-receipt-actions">
          <label className="pos-receipt-paper-selector">
            <span>مقاس الورق</span>
            <select value={paperSize} onChange={(event) => setPaperSize(event.target.value)}>
              <option value="80mm">إيصال حراري 80 مم</option>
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
            طباعة الفاتورة
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
            إغلاق
          </button>
        </div>

        <article className="pos-receipt-paper" data-paper-size={paperSize}>
          <header className="pos-receipt-header">
            <img
              className="pos-receipt-logo"
              src={logoSrc}
              alt="شعار المنشأة"
              onError={() => {
                if (logoSrc !== '/logo.png') setLogoSrc('/logo.png');
              }}
            />
            <h2>{organizationName}</h2>
            <div className="pos-receipt-organization-details">
              <p>الفرع: {receipt.branchName || 'الفرع الرئيسي'}</p>
              <p>العنوان: {address}</p>
            </div>
            {isValidVatNumber ? (
              <div className="pos-receipt-vat-number">
                <span>الرقم الضريبي</span>
                <strong dir="ltr">{vatNumber}</strong>
              </div>
            ) : (
              <p className="pos-receipt-vat-warning">
                لم يُسجّل رقم ضريبي صالح للمنشأة.
              </p>
            )}
          </header>

          <div className="pos-receipt-document-title">
            <h1 id="pos-receipt-title">فاتورة ضريبية مبسطة</h1>
            <span>Simplified Tax Invoice</span>
          </div>

          <div className="pos-receipt-meta">
            <div>
              <span>رقم الفاتورة</span>
              <strong dir="ltr">{invoice.invoice_number}</strong>
            </div>
            <div>
              <span>التاريخ والوقت</span>
              <strong>{formattedDate}</strong>
            </div>
            <div>
              <span>طريقة الدفع</span>
              <strong>{paymentMethod}</strong>
            </div>
            {receipt.qrReconstructed && (
              <p className="pos-receipt-vat-warning">
                أُعيد إنشاء رمز QR لهذه الفاتورة القديمة باستخدام بيانات المنشأة المتاحة حالياً.
              </p>
            )}
          </div>

          <table className="pos-receipt-items">
            <thead>
              <tr>
                <th>الصنف / الخدمة</th>
                <th>الكمية</th>
                <th>سعر الوحدة</th>
                <th>الإجمالي</th>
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
                    تفاصيل الأصناف غير محفوظة في سجل هذه الفاتورة القديمة.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <div className="pos-receipt-totals">
            <div className="flex justify-between gap-2">
              <span>المجموع قبل الضريبة</span>
              <span>{formatAmount(invoice.subtotal)} ر.س</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>ضريبة القيمة المضافة (15%)</span>
              <span>{formatAmount(invoice.vat_amount)} ر.س</span>
            </div>
            <div className="pos-receipt-grand-total">
              <span>الإجمالي شامل الضريبة</span>
              <span>{formatAmount(invoice.total_amount)} ر.س</span>
            </div>
          </div>

          <div className="pos-receipt-codes">
            {qrImage ? (
              <img src={qrImage} alt="رمز QR للفوترة الإلكترونية السعودية" />
            ) : (
              <p role="status">
                {qrError || (qrPayloadValid
                  ? 'جاري إنشاء رمز QR...'
                  : 'رمز QR غير متوفر بصيغة ZATCA TLV لهذه الفاتورة.')}
              </p>
            )}
            <div className="pos-receipt-barcode">
              {barcodeError ? (
                <p role="status">{barcodeError}</p>
              ) : (
                <svg ref={barcodeRef} role="img" aria-label={`باركود الفاتورة ${invoice.invoice_number}`} />
              )}
              <span dir="ltr">{invoice.invoice_number}</span>
            </div>
            <p className="pos-receipt-thanks">شكراً لزيارتكم</p>
          </div>
        </article>
      </section>
    </div>
  );
}
