import { formatCurrency, formatDate } from '../utils/formatters.js';

const TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeInvoiceWhatsAppPhone(value, countryCode) {
  const raw = String(value || '').trim().replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x6f0 ? code - 0x6f0 : code - 0x660);
  });
  if (!/^\+?[\d\s().-]+$/.test(raw)) throw new Error('INVALID_PHONE');
  let digits = raw.replace(/[\s().-]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (countryCode === 'SA' && /^05\d{8}$/.test(digits)) digits = `966${digits.slice(1)}`;
  else if (countryCode === 'EG' && /^01[0125]\d{8}$/.test(digits)) digits = `20${digits.slice(1)}`;
  if (!/^(9665\d{8}|201[0125]\d{8})$/.test(digits)) throw new Error('INVALID_PHONE');
  return digits;
}

export function isInvoicePaymentReminder(invoice) {
  const status = String(invoice.payment_status || '').toLowerCase().replace(/[-\s]/g, '_');
  if (['unpaid', 'partial', 'partially_paid', 'overdue', 'pending'].includes(status)) return true;
  return !status && invoice.payment_method === 'customer';
}

export function formatInvoiceWhatsAppMessage({ invoice, organization, shareUrl, language = 'ar', remainingAmount, dueDate }) {
  if (!invoice.invoice_number || !organization.name || !invoice.created_at) throw new Error('MISSING_INVOICE_DETAILS');
  const total = Number(invoice.total_amount);
  if (invoice.total_amount == null || !Number.isFinite(total) || total < 0) throw new Error('INVALID_INVOICE_TOTAL');
  const ar = language === 'ar';
  const currency = {
    currency: invoice.currency_code || organization.currency_code || organization.currency || 'SAR',
    currencySymbol: invoice.currency_symbol || organization.currency_symbol
  };
  const money = (value) => formatCurrency(value, language, currency);
  const date = formatDate(invoice.created_at, language);
  const lines = ar
    ? [`مرحباً، من ${organization.name}،`, `رقم الفاتورة: ${invoice.invoice_number}`, `التاريخ: ${date}`, `الإجمالي شامل الضريبة: ${money(total)}`]
    : [`Hello from ${organization.name},`, `Invoice: ${invoice.invoice_number}`, `Date: ${date}`, `Total including tax: ${money(total)}`];
  if (isInvoicePaymentReminder(invoice)) {
    const amountText = String(remainingAmount ?? '').trim();
    const amount = Number(amountText);
    if (!/^\d+(?:\.\d{1,2})?$/.test(amountText) || !Number.isFinite(amount) ||
        amount <= 0 || Math.round(amount * 100) > Math.round(total * 100)) throw new Error('INVALID_REMAINING_AMOUNT');
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate || '')) ? new Date(`${dueDate}T00:00:00Z`) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dueDate) throw new Error('INVALID_DUE_DATE');
    lines.push(ar ? `نود تذكيركم بلطف بالمبلغ المتبقي: ${money(amount)}` : `A friendly reminder that the outstanding balance is ${money(amount)}.`);
    lines.push(ar ? `تاريخ الاستحقاق: ${formatDate(dueDate, language)}` : `Due date: ${formatDate(dueDate, language)}`);
  } else if (String(invoice.payment_status || '').toLowerCase() === 'paid') {
    lines.push(ar ? 'حالة الدفع: مدفوعة' : 'Payment status: Paid');
  }
  if (shareUrl) lines.push(ar ? `عرض الفاتورة أو حفظها PDF: ${shareUrl}` : `View or save the invoice as a PDF: ${shareUrl}`);
  lines.push(ar ? 'شكراً لتعاملكم معنا.' : 'Thank you for your business.');
  return lines.join('\n');
}

export async function createInvoiceShareUrl(client, invoiceId, origin, language = 'ar') {
  let token;
  try {
    const result = await client.rpc('issue_invoice_share_token', { p_invoice_id: invoiceId });
    if (result.error) throw result.error;
    if (typeof result.data !== 'string' || !TOKEN_PATTERN.test(result.data)) throw new Error('INVALID_SHARE_TOKEN');
    token = result.data;
  } catch (error) {
    console.warn('Invoice share link unavailable:', error);
    return '';
  }
  const url = new URL(`/invoice/${token}`, origin);
  url.searchParams.set('lang', language === 'en' ? 'en' : 'ar');
  return url.toString();
}

export function validInvoiceShareToken(token) {
  return TOKEN_PATTERN.test(String(token || ''));
}
