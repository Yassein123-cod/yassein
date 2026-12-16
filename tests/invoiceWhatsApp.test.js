import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInvoiceShareUrl, formatInvoiceWhatsAppMessage, isInvoicePaymentReminder,
  normalizeInvoiceWhatsAppPhone, validInvoiceShareToken
} from '../src/services/invoiceWhatsAppService.js';
import { prepareInvoiceReceipt } from '../src/services/invoiceReceipt.js';
import { createZatcaPayload } from '../src/utils/invoiceQr.js';

const invoice = {
  id: 'invoice-id', invoice_number: 'INV-1001', created_at: '2026-12-16T08:00:00Z',
  total_amount: 115, subtotal: 100, vat_amount: 15, payment_status: 'paid',
  country_code: 'SA', currency_code: 'SAR', currency_symbol: 'ر.س',
  items: [{ name: 'خدمة', qty: 1, price: 115 }]
};
const organization = { name: 'نمط', country_code: 'SA', currency_code: 'SAR', currency_symbol: 'ر.س', vat_number: '300000000000003' };
const url = 'https://example.test/invoice/123e4567-e89b-42d3-a456-426614174000?lang=en';

test('normalizes Saudi and Egyptian local and international mobile numbers', () => {
  assert.equal(normalizeInvoiceWhatsAppPhone('٠٥٠ ١٢٣ ٤٥٦٧', 'SA'), '966501234567');
  assert.equal(normalizeInvoiceWhatsAppPhone('01012345678', 'EG'), '201012345678');
  assert.equal(normalizeInvoiceWhatsAppPhone('+20 (10) 1234-5678', 'SA'), '201012345678');
  assert.equal(normalizeInvoiceWhatsAppPhone('00966501234567', 'EG'), '966501234567');
  for (const phone of ['0501234567 ext 4', '0012345', '+966401234567', '01012345678']) {
    assert.throws(() => normalizeInvoiceWhatsAppPhone(phone, 'SA'), /INVALID_PHONE/);
  }
});

test('formats paid invoices and separately requires confirmed reminder data', () => {
  const paid = formatInvoiceWhatsAppMessage({ invoice, organization, shareUrl: url, language: 'en' });
  assert.match(paid, /INV-1001/);
  assert.match(paid, /115\.00 SAR/);
  assert.match(paid, /View or save the invoice as a PDF/);
  assert.match(paid, /Payment status: Paid/);
  assert.doesNotMatch(paid, /outstanding/i);
  const credit = { ...invoice, payment_status: 'unpaid' };
  assert.equal(isInvoicePaymentReminder(credit), true);
  assert.equal(isInvoicePaymentReminder({ ...invoice, payment_method: 'customer' }), false);
  assert.equal(isInvoicePaymentReminder({ ...invoice, payment_status: 'partially_paid' }), true);
  assert.throws(() => formatInvoiceWhatsAppMessage({ invoice: credit, organization, shareUrl: url }), /INVALID_REMAINING_AMOUNT/);
  assert.throws(() => formatInvoiceWhatsAppMessage({ invoice: credit, organization, shareUrl: url, remainingAmount: '116', dueDate: '2026-12-25' }), /INVALID_REMAINING_AMOUNT/);
  assert.throws(() => formatInvoiceWhatsAppMessage({ invoice: credit, organization, shareUrl: url, remainingAmount: '60', dueDate: '2026-02-30' }), /INVALID_DUE_DATE/);
  const reminder = formatInvoiceWhatsAppMessage({
    invoice: credit, organization, shareUrl: url, language: 'ar', remainingAmount: '60.25', dueDate: '2026-12-25'
  });
  assert.match(reminder, /المبلغ المتبقي: 60\.25 ر\.س/);
  assert.match(reminder, /تاريخ الاستحقاق/);
  assert.ok(reminder.includes(url));
});

test('formats paid invoices and reminders without a public link in both languages', () => {
  for (const language of ['ar', 'en']) {
    const paid = formatInvoiceWhatsAppMessage({ invoice, organization, language });
    assert.ok(paid.includes('INV-1001'));
    assert.ok(paid.includes(organization.name));
    assert.doesNotMatch(paid, /https?:|undefined|PDF/);
    assert.match(paid, language === 'ar' ? /حالة الدفع: مدفوعة/ : /Payment status: Paid/);
    const reminder = formatInvoiceWhatsAppMessage({
      invoice: { ...invoice, payment_status: 'partial' }, organization, language,
      remainingAmount: '60.25', dueDate: '2026-12-25', shareUrl: ''
    });
    assert.match(reminder, language === 'ar' ? /المبلغ المتبقي/ : /outstanding balance/);
    assert.match(reminder, language === 'ar' ? /تاريخ الاستحقاق/ : /Due date/);
    assert.doesNotMatch(reminder, /https?:|undefined|PDF/);
  }
  assert.throws(() => formatInvoiceWhatsAppMessage({
    invoice: { ...invoice, payment_status: 'unpaid' }, organization
  }), /INVALID_REMAINING_AMOUNT/);
});

test('creates a language-specific link and falls back when token issuance fails', async () => {
  const calls = [];
  const client = { rpc: async (...args) => { calls.push(args); return { data: '123e4567-e89b-42d3-a456-426614174000', error: null }; } };
  assert.equal(await createInvoiceShareUrl(client, 'invoice-id', 'https://example.test', 'en'), url);
  assert.deepEqual(calls, [['issue_invoice_share_token', { p_invoice_id: 'invoice-id' }]]);
  assert.equal(validInvoiceShareToken('not-a-token'), false);
  for (const client of [
    { rpc: async () => ({ error: new Error('missing column') }) },
    { rpc: async () => { throw new Error('network error'); } },
    { rpc: async () => ({ data: 'bad', error: null }) }
  ]) {
    assert.equal(await createInvoiceShareUrl(client, 'id', 'https://example.test'), '');
  }
  await assert.rejects(createInvoiceShareUrl(client, 'id', 'invalid origin'), /Invalid URL/);
});

test('prepares the existing tax QR and reconstructs old missing QR with a warning', () => {
  const issued = '2026-12-16T08:00:00Z';
  const saved = createZatcaPayload([organization.name, organization.vat_number, issued, '115.00', '15.00']);
  const t = (ar) => ar;
  const result = prepareInvoiceReceipt({ ...invoice, zatca_qr: saved }, organization, 'الرياض', t);
  assert.equal(result.invoice.zatca_qr, saved);
  assert.equal(result.receipt.qrReconstructed, false);
  assert.equal(result.receipt.items[0].name, 'خدمة');
  const old = prepareInvoiceReceipt(invoice, organization, 'الرياض', t);
  assert.equal(old.receipt.qrReconstructed, true);
  assert.ok(old.invoice.zatca_qr);
});
