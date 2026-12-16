import { organizationRegion } from '../config/regions.js';
import { createInvoiceQr, createZatcaPayload } from '../utils/invoiceQr.js';
import { formatNumber } from '../utils/formatters.js';

function readInvoiceItems(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readZatcaFields(payload) {
  if (!payload || payload.startsWith('NamatZATCA|')) return {};
  try {
    const bytes = Uint8Array.from(atob(payload), (character) => character.charCodeAt(0));
    const fields = {};
    let offset = 0;
    for (let expectedTag = 1; expectedTag <= 5; expectedTag += 1) {
      if (offset + 2 > bytes.length || bytes[offset] !== expectedTag) return {};
      const length = bytes[offset + 1];
      const valueStart = offset + 2;
      const valueEnd = valueStart + length;
      if (valueEnd > bytes.length) return {};
      fields[expectedTag] = new TextDecoder().decode(bytes.subarray(valueStart, valueEnd));
      offset = valueEnd;
    }
    return offset === bytes.length
      ? { organizationName: fields[1], vatNumber: fields[2], issuedAt: fields[3] }
      : {};
  } catch {
    return {};
  }
}

export function prepareInvoiceReceipt(invoice, org, branchName, t) {
  const region = organizationRegion(org);
  const savedZatcaFields = readZatcaFields(invoice.zatca_qr);
  const isSaudi = (invoice.country_code ?? region.country_code) === 'SA';
  let standardFields = {};
  if (!isSaudi && invoice.invoice_qr) {
    try {
      standardFields = JSON.parse(invoice.invoice_qr);
    } catch {
      throw new Error(t('بيانات رمز الفاتورة المحفوظ غير صالحة.', 'The saved invoice QR data is invalid.'));
    }
  }
  const issuedAt = savedZatcaFields.issuedAt || standardFields.issuedAt || invoice.created_at || invoice.invoice_date || '';
  const hasSavedTlv = Boolean(savedZatcaFields.organizationName && savedZatcaFields.issuedAt);
  let receiptInvoice = invoice;
  let qrReconstructed = false;
  const formatAmount = (value) => formatNumber(value, { useGrouping: false });
  if (isSaudi && !hasSavedTlv && issuedAt) {
    receiptInvoice = {
      ...invoice,
      zatca_qr: createZatcaPayload([
        org.name || t('بيانات المنشأة غير متوفرة', 'Organization details unavailable'),
        org.vat_number || '', issuedAt, formatAmount(invoice.total_amount), formatAmount(invoice.vat_amount)
      ])
    };
    qrReconstructed = true;
  }
  if (!isSaudi && !invoice.invoice_qr && issuedAt) {
    receiptInvoice = {
      ...invoice,
      invoice_qr: createInvoiceQr({
        invoiceNumber: invoice.invoice_number, organizationName: org.name, issuedAt,
        total: formatAmount(invoice.total_amount), tax: formatAmount(invoice.vat_amount),
        currency: invoice.currency_code ?? region.currency_code
      })
    };
    qrReconstructed = true;
  }
  return {
    invoice: receiptInvoice,
    receipt: {
      issuedAt, items: readInvoiceItems(invoice.items),
      organizationName: savedZatcaFields.organizationName || standardFields.organizationName || org.name ||
        t('بيانات المنشأة وقت الإصدار غير متوفرة', 'Organization details were unavailable at the time of issue'),
      branchName, vatNumber: savedZatcaFields.vatNumber || org.vat_number || '',
      customerName: invoice.customer_name || '', customerPhone: invoice.customer_phone || '',
      customerTaxNumber: invoice.customer_tax_number || '', paymentMethod: invoice.payment_method, qrReconstructed
    }
  };
}
