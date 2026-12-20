export const FATOORA_URLS = Object.freeze({
  sandbox: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal',
  simulation: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
  production: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core'
});

export function base64Bytes(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return btoa(binary);
}

export const base64Utf8 = (text) => base64Bytes(new TextEncoder().encode(text));

export async function sha256Base64(text) {
  return base64Bytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

export function nextInvoiceCounter(lastIcv) {
  if (!/^\d+$/.test(String(lastIcv))) throw new Error('INVALID_ICV');
  const next = BigInt(lastIcv) + 1n;
  if (next > 9223372036854775807n) throw new Error('ICV_EXHAUSTED');
  return next.toString();
}

export function escapeXml(value) {
  const text = String(value);
  for (const character of text) {
    const code = character.codePointAt(0);
    if ((code < 32 && ![9, 10, 13].includes(code)) || (code >= 0xD800 && code <= 0xDFFF) || code >= 0xFFFE && code <= 0xFFFF) {
      throw new Error('INVALID_XML_TEXT');
    }
  }
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[character]);
}

export function normalizePublicCsr(value) {
  if (typeof value !== 'string' || value.length > 20000 || /PRIVATE KEY/.test(value)) throw new Error('INVALID_PUBLIC_CSR');
  const csr = value.replace(/-----BEGIN (?:NEW )?CERTIFICATE REQUEST-----|-----END (?:NEW )?CERTIFICATE REQUEST-----|\s/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(csr) || csr.length % 4 !== 0) throw new Error('INVALID_PUBLIC_CSR');
  let decoded;
  try {
    decoded = atob(csr);
  } catch {
    throw new Error('INVALID_PUBLIC_CSR');
  }
  if (decoded.length < 100 || decoded.charCodeAt(0) !== 0x30) throw new Error('INVALID_PUBLIC_CSR');
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  const readDer = (offset) => {
    const tag = bytes[offset++];
    let length = bytes[offset++];
    if (length & 0x80) {
      const size = length & 0x7F;
      if (size < 1 || size > 4) throw new Error('INVALID_PUBLIC_CSR');
      length = 0;
      for (let index = 0; index < size; index++) length = length * 256 + bytes[offset++];
    }
    if (!Number.isInteger(length) || offset + length > bytes.length) throw new Error('INVALID_PUBLIC_CSR');
    return { tag, start: offset, end: offset + length };
  };
  const children = (node) => {
    const result = [];
    for (let offset = node.start; offset < node.end;) {
      const child = readDer(offset);
      if (child.end > node.end) throw new Error('INVALID_PUBLIC_CSR');
      result.push(child);
      offset = child.end;
    }
    return result;
  };
  const root = readDer(0);
  const parts = children(root);
  // PKCS#10 is SEQUENCE(info SEQUENCE, algorithm SEQUENCE, signature BIT STRING).
  // PKCS#8/SEC1 private keys start with an INTEGER instead and must never be forwarded.
  if (root.end !== bytes.length || parts.length !== 3 || parts[0].tag !== 0x30 ||
      parts[1].tag !== 0x30 || parts[2].tag !== 0x03 || bytes[parts[2].start] !== 0) {
    throw new Error('INVALID_PUBLIC_CSR');
  }
  const info = children(parts[0]);
  if (info.length !== 4 || info[0].tag !== 0x02 || info[0].end - info[0].start !== 1 ||
      bytes[info[0].start] !== 0 || info[1].tag !== 0x30 || info[2].tag !== 0x30 || info[3].tag !== 0xA0) {
    throw new Error('INVALID_PUBLIC_CSR');
  }
  return csr;
}

function amount(value) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' ||
      !Number.isFinite(Number(value)) || Number(value) < 0) throw new Error('INVALID_INVOICE_AMOUNT');
  return Number(value);
}

function required(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('INCOMPLETE_UBL_DETAILS');
  return escapeXml(value.trim());
}

export function buildUblInvoice({ invoice, organization, chain }) {
  if (!['simplified', 'standard'].includes(invoice.invoice_type) ||
      (invoice.country_code || 'SA') !== 'SA' || (invoice.currency_code || 'SAR') !== 'SAR') {
    throw new Error('UNSUPPORTED_ZATCA_INVOICE');
  }
  if (!/^[1-9]\d*$/.test(String(chain.icv)) || !/^[A-Za-z0-9+/]{43}=$/.test(chain.pih) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chain.uuid)) {
    throw new Error('INVALID_INVOICE_CHAIN');
  }
  const issuedAt = new Date(invoice.created_at);
  if (!invoice.created_at || !Number.isFinite(issuedAt.getTime())) throw new Error('INVALID_ISSUE_DATE');
  if (!/^3\d{13}3$/.test(organization.vat_number || '')) throw new Error('INVALID_SELLER_VAT');
  if (!Array.isArray(invoice.items) || invoice.items.length < 1 || invoice.items.length > 200) throw new Error('INVALID_INVOICE_ITEMS');
  const groups = new Map();
  let calculatedSubtotal = 0;
  let calculatedTax = 0;
  const lines = invoice.items.map((item, index) => {
    const price = amount(item.price);
    const quantity = amount(item.qty);
    const rate = amount(item.tax_rate ?? organization.tax_rate ?? 15);
    if (quantity <= 0 || rate <= 0 || rate > 100) throw new Error('UNSUPPORTED_TAX_CATEGORY');
    if (!Number.isSafeInteger(Math.round(price * 1000000)) ||
        Math.abs(price * 1000000 - Math.round(price * 1000000)) > 0.00001) throw new Error('INVALID_UNIT_PRICE_PRECISION');
    const net = Math.round(price * quantity * 100) / 100;
    const tax = Math.round(net * rate) / 100;
    calculatedSubtotal += net;
    calculatedTax += tax;
    const group = groups.get(rate) || { net: 0, tax: 0 };
    group.net += net;
    group.tax += tax;
    groups.set(rate, group);
    return `<cac:InvoiceLine><cbc:ID>${index + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="PCE">${quantity}</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="SAR">${net.toFixed(2)}</cbc:LineExtensionAmount><cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${tax.toFixed(2)}</cbc:TaxAmount><cbc:RoundingAmount currencyID="SAR">${(net + tax).toFixed(2)}</cbc:RoundingAmount></cac:TaxTotal><cac:Item><cbc:Name>${required(item.name)}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="SAR">${price.toFixed(6)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`;
  }).join('');
  const subtotal = amount(invoice.subtotal);
  const vat = amount(invoice.vat_amount);
  const total = amount(invoice.total_amount);
  if (Math.abs(subtotal - calculatedSubtotal) > 0.011 || Math.abs(vat - calculatedTax) > 0.011 ||
      Math.abs(total - subtotal - vat) > 0.011) throw new Error('INVOICE_TOTALS_MISMATCH');
  const standard = invoice.invoice_type === 'standard';
  if (standard && !/^3\d{13}3$/.test(invoice.customer_tax_number || '')) throw new Error('INVALID_BUYER_VAT');
  const buyer = standard
    ? `<cac:AccountingCustomerParty><cac:Party><cac:PartyTaxScheme><cbc:CompanyID>${invoice.customer_tax_number}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>${required(invoice.customer_name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>`
    : '<cac:AccountingCustomerParty><cac:Party/></cac:AccountingCustomerParty>';
  const taxSubtotals = [...groups].map(([rate, group]) =>
    `<cac:TaxSubtotal><cbc:TaxableAmount currencyID="SAR">${group.net.toFixed(2)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="SAR">${group.tax.toFixed(2)}</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`).join('');
  // Draft only: the trusted signer must complete/validate UBL, C14N, XAdES and QR tags 6-9.
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
<cbc:ProfileID>reporting:1.0</cbc:ProfileID><cbc:ID>${required(invoice.invoice_number)}</cbc:ID><cbc:UUID>${chain.uuid}</cbc:UUID><cbc:IssueDate>${issuedAt.toISOString().slice(0, 10)}</cbc:IssueDate><cbc:IssueTime>${issuedAt.toISOString().slice(11, 19)}Z</cbc:IssueTime><cbc:InvoiceTypeCode name="${standard ? '0100000' : '0200000'}">388</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>
<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${chain.icv}</cbc:UUID></cac:AdditionalDocumentReference>
<cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${chain.pih}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>
<cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="CRN">${required(organization.commercial_registration_number)}</cbc:ID></cac:PartyIdentification><cac:PostalAddress><cbc:StreetName>${required(organization.address)}</cbc:StreetName><cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>${organization.vat_number}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>${required(organization.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
${buyer}<cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${vat.toFixed(2)}</cbc:TaxAmount></cac:TaxTotal><cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${vat.toFixed(2)}</cbc:TaxAmount>${taxSubtotals}</cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="SAR">${subtotal.toFixed(2)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="SAR">${subtotal.toFixed(2)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="SAR">${total.toFixed(2)}</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="SAR">${total.toFixed(2)}</cbc:PayableAmount></cac:LegalMonetaryTotal>
${lines}</Invoice>`;
}

export function classifyZatcaResponse(submissionType, response, httpStatus) {
  const accepted = submissionType === 'reporting' ? response?.reportingStatus === 'REPORTED' : response?.clearanceStatus === 'CLEARED';
  if (httpStatus >= 200 && httpStatus < 300 && accepted) {
    return response.validationResults?.warningMessages?.length ? 'warning' : submissionType === 'reporting' ? 'reported' : 'cleared';
  }
  if (httpStatus >= 500 || [408, 409].includes(httpStatus)) return 'pending';
  if (httpStatus >= 400 || response?.validationResults?.status === 'ERROR' ||
      response?.reportingStatus === 'NOT_REPORTED' || response?.clearanceStatus === 'NOT_CLEARED') return 'rejected';
  return 'pending';
}

export function safeZatcaMessage(response, sensitiveValues = []) {
  const messages = response?.validationResults?.errorMessages ?? response?.errors;
  const message = Array.isArray(messages)
    ? messages.map((item) => typeof item === 'string' ? item : item?.message || item?.code || '').join('; ')
    : typeof response?.message === 'string' ? response.message : typeof response?.error === 'string' ? response.error : 'ZATCA_REQUEST_FAILED';
  let safe = message || 'ZATCA_REQUEST_FAILED';
  for (const value of sensitiveValues) if (value) safe = safe.split(String(value)).join('[redacted]');
  return safe.replace(/\b\d{6}\b/g, '[redacted]').replace(/[A-Za-z0-9+/=]{40,}/g, '[redacted]').slice(0, 1000);
}
