import React, { useEffect, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import {
  createInvoiceShareUrl, formatInvoiceWhatsAppMessage, isInvoicePaymentReminder, normalizeInvoiceWhatsAppPhone
} from '../services/invoiceWhatsAppService';

export default function InvoiceWhatsAppButton({ invoice, org }) {
  const { language, t } = useLanguage();
  const reminder = isInvoicePaymentReminder(invoice);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [phone, setPhone] = useState(invoice.customer_phone || '');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [open]);

  const message = (url) => formatInvoiceWhatsAppMessage({
    invoice, organization: org, shareUrl: url, language, remainingAmount: amount, dueDate
  });
  const showError = (reason) => {
    const labels = {
      INVALID_PHONE: t('أدخل رقم جوال سعودي أو مصري صحيحاً.', 'Enter a valid Saudi or Egyptian mobile number.'),
      INVALID_REMAINING_AMOUNT: t('أدخل المبلغ المتبقي بدقة، بحيث يكون أكبر من صفر ولا يتجاوز إجمالي الفاتورة.', 'Enter an outstanding amount greater than zero and no more than the invoice total.'),
      INVALID_DUE_DATE: t('أدخل تاريخ استحقاق صحيحاً.', 'Enter a valid due date.')
    };
    setError(labels[reason] || t('تعذر تجهيز رابط الفاتورة أو الرسالة. تحقق من الصلاحيات وتطبيق ترحيل قاعدة البيانات.', 'Unable to prepare the invoice link or message. Check permissions and the database migration.'));
  };
  const start = async () => {
    setError('');
    setCopied(false);
    setLink('');
    let number = '';
    try { number = normalizeInvoiceWhatsAppPhone(phone, invoice.country_code || org.country_code); } catch { /* The dialog collects a valid number. */ }
    const direct = Boolean(number && !reminder);
    const popup = direct ? window.open('', '_blank') : null;
    if (popup) popup.opener = null;
    if (!direct || !popup) setOpen(true);
    setBusy(true);
    try {
      const url = await createInvoiceShareUrl(supabase, invoice.id, window.location.origin, language);
      setLink(url);
      if (popup) popup.location.replace(`https://wa.me/${number}?text=${encodeURIComponent(message(url))}`);
    } catch (failure) {
      if (popup) popup.close();
      setOpen(true);
      showError(failure.message);
    } finally {
      setBusy(false);
    }
  };
  const send = () => {
    setError('');
    try {
      const number = normalizeInvoiceWhatsAppPhone(phone, invoice.country_code || org.country_code);
      const text = message(link);
      window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } catch (failure) {
      showError(failure.message);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setError('');
    } catch {
      setError(t('تعذر النسخ تلقائياً؛ يمكنك تحديد الرابط ونسخه يدوياً.', 'Automatic copy failed; select and copy the link manually.'));
    }
  };

  return (
    <>
      <button type="button" onClick={start} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-green-700 px-3 py-2 text-xs font-bold text-green-700 transition hover:bg-green-50 disabled:opacity-50">
        <MessageCircle className="h-4 w-4" />
        {reminder ? t('تذكير بالسداد', 'Payment reminder') : t('إرسال واتساب', 'Send WhatsApp')}
      </button>
      {open && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby={`invoice-share-${invoice.id}`} dir={language === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 text-start shadow-xl" style={{ maxHeight: '90vh' }}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id={`invoice-share-${invoice.id}`} className="text-lg font-bold text-slate-900">{reminder ? t('تذكير العميل بالسداد', 'Remind customer to pay') : t('مشاركة الفاتورة', 'Share invoice')}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label={t('إغلاق', 'Close')} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <p className="mb-4 text-sm text-slate-600">{link ? t('الرابط يتيح لمن يملكه عرض الفاتورة. شاركه مع العميل المقصود فقط.', 'Anyone with the link can view this invoice. Share it only with the intended customer.') : !busy ? t('الرابط غير متاح حالياً؛ يمكنك إرسال تفاصيل الفاتورة بدونه.', 'The link is currently unavailable; you can send the invoice details without it.') : t('يمكنك إرسال تفاصيل الفاتورة حتى قبل تجهيز الرابط.', 'You can send the invoice details before the link is ready.')}</p>
            {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
            <label className="mb-3 block text-sm font-semibold text-slate-700">
              {t('رقم واتساب العميل', 'Customer WhatsApp number')}
              <input type="tel" dir="ltr" autoFocus value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="05xxxxxxxx / 01xxxxxxxxx" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-left" />
            </label>
            {reminder && (
              <>
                <p className="mb-3 text-xs text-slate-500">{t('أدخل المبلغ المتبقي وتاريخ الاستحقاق بعد التحقق منهما؛ لن يُحفظا أو يُرحّلا محاسبياً.', 'Confirm the outstanding amount and due date; they are used only for this message and are not saved or posted.')}</p>
                <div className="mb-3 grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-semibold text-slate-700">{t('المبلغ المتبقي', 'Outstanding amount')}<input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
                  <label className="block text-sm font-semibold text-slate-700">{t('تاريخ الاستحقاق', 'Due date')}<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
                </div>
              </>
            )}
            <label className="block text-sm font-semibold text-slate-700">{t('رابط الفاتورة', 'Invoice link')}
              <input readOnly dir="ltr" value={link} placeholder={busy ? t('جارٍ إنشاء الرابط...', 'Preparing link...') : ''} onFocus={(event) => event.target.select()} className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-left text-xs" />
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={send} className="rounded-lg bg-green-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{t('فتح واتساب', 'Open WhatsApp')}</button>
              <button type="button" disabled={!link || busy} onClick={copy} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-50">{copied ? t('تم النسخ', 'Copied') : t('نسخ الرابط', 'Copy link')}</button>
              {!link && !busy && <button type="button" onClick={start} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700">{t('إعادة المحاولة', 'Retry')}</button>}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
