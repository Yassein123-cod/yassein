import React, { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function DeleteInvoiceDialog({ invoice, partyName, partyLabel, total, busy, error, onCancel, onConfirm }) {
  const { language, t } = useLanguage();
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      aria-labelledby="delete-invoice-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/60"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <h2 id="delete-invoice-title" className="text-lg font-bold">{t('حذف الفاتورة', 'Delete Invoice')}</h2>
        <p className="text-sm">{t('سيتم حذف الفاتورة وقيدها المحاسبي نهائياً. لا يمكن التراجع عن هذا الإجراء.', 'The invoice and its journal entry will be permanently deleted. This cannot be undone.')}</p>
        <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
          <div className="flex justify-between gap-4"><dt>{t('رقم الفاتورة', 'Invoice number')}</dt><dd className="break-all font-bold">{invoice.invoice_number}</dd></div>
          <div className="flex justify-between gap-4"><dt>{partyLabel}</dt><dd className="break-words text-end font-bold">{partyName || '—'}</dd></div>
          <div className="flex justify-between gap-4"><dt>{t('الإجمالي', 'Total')}</dt><dd className="font-bold">{total}</dd></div>
        </dl>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {t('للفواتير الضريبية المرسلة أو المرتبطة، يُنصح بالحذف للفواتير التجريبية أو غير المرحلة فقط؛ وإلا يُفضّل إصدار إشعار دائن وفق المتطلبات المعمول بها.', 'For submitted or linked tax invoices, deletion is recommended only for test or unposted invoices; otherwise, prefer issuing a credit note in accordance with applicable requirements.')}
        </p>
        {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus disabled={busy} onClick={onCancel} className="min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold disabled:opacity-50">{t('إلغاء', 'Cancel')}</button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('تأكيد الحذف', 'Confirm deletion')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
