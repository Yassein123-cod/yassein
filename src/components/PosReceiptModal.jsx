import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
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

export default function PosReceiptModal({ receipt, invoice, onClose }) {
  const [qrImage, setQrImage] = useState('');
  const [qrError, setQrError] = useState('');
  const qrPayloadValid = isZatcaTlvPayload(invoice.zatca_qr);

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

        <article className="pos-receipt-paper">
          <header className="pos-receipt-header">
            <h2 className="text-lg font-extrabold">{receipt.organizationName}</h2>
            <p className="font-semibold">{receipt.branchName}</p>
            <h1 id="pos-receipt-title" className="mt-3 text-base font-bold">
              فاتورة ضريبية مبسطة
            </h1>
          </header>

          <div className="pos-receipt-meta">
            <div className="flex justify-between gap-2">
              <span>رقم الفاتورة</span>
              <strong dir="ltr">{invoice.invoice_number}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span>التاريخ والوقت</span>
              <strong>{formattedDate}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span>طريقة الدفع</span>
              <strong>{PAYMENT_METHODS[receipt.paymentMethod] || receipt.paymentMethod}</strong>
            </div>
            {receipt.vatNumber ? (
              <div className="flex justify-between gap-2">
                <span>الرقم الضريبي</span>
                <strong dir="ltr">{receipt.vatNumber}</strong>
              </div>
            ) : (
              <p className="pos-receipt-vat-warning">
                لم يُسجّل الرقم الضريبي للمنشأة؛ يلزم إضافته لاكتمال بيانات فاتورة ZATCA.
              </p>
            )}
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
                <th>السعر</th>
              </tr>
            </thead>
            <tbody>
              {receipt.items.length > 0 ? (
                receipt.items.map((item, index) => (
                  <tr key={`${item.name}-${index}`}>
                    <td>{item.name}</td>
                    <td>{item.qty}</td>
                    <td>{formatAmount(item.price)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="3" className="pos-receipt-vat-warning">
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
            <div className="flex justify-between gap-2 text-base font-extrabold">
              <span>الإجمالي شامل الضريبة</span>
              <span>{formatAmount(invoice.total_amount)} ر.س</span>
            </div>
          </div>

          <div className="pos-receipt-qr">
            {qrImage ? (
              <img src={qrImage} alt="رمز QR للفوترة الإلكترونية السعودية" />
            ) : (
              <p role="status">
                {qrError || (qrPayloadValid
                  ? 'جاري إنشاء رمز QR...'
                  : 'رمز QR غير متوفر بصيغة ZATCA TLV لهذه الفاتورة.')}
              </p>
            )}
            <p>شكراً لزيارتكم</p>
          </div>
        </article>
      </section>
    </div>
  );
}
