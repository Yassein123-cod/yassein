import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alertsSignature,
  buildAlerts,
  describeAlert,
  detectAmountSpike,
  detectDuplicateInvoices,
  detectPostedTotalMismatch,
  detectTotalMismatch,
  normalizeInvoiceNumber,
  toPersistedAlerts
} from '../src/services/anomalyDetection.js';
import {
  OcrError,
  detectDocumentType,
  extractInvoiceWithGemini,
  matchSupplier,
  normalizeOcrResult,
  suggestExpenseAccount,
  summarizeItems
} from '../src/services/invoiceOcrService.js';

const supplier = { id: 's1', name: 'شركة الأمل للتجارة', taxNumber: '310123456700003' };
const candidate = (overrides) => ({
  source: 'purchase_invoice', id: 'p1', reference: 'INV-1', date: '2026-11-01', total: 115,
  invoiceNumber: 'INV-1', supplier: { id: 's1', name: 'شركة الأمل للتجارة', taxNumber: '' }, ...overrides
});
const t = (ar) => ar;
const money = (value) => String(value);

test('invoice numbers compare regardless of separators, case, Arabic digits and leading zeros', () => {
  assert.equal(normalizeInvoiceNumber('INV-001'), normalizeInvoiceNumber('inv 001'));
  assert.equal(normalizeInvoiceNumber('٠٠١٢٣'), '123');
  assert.equal(normalizeInvoiceNumber('0042'), normalizeInvoiceNumber('42'));
  assert.notEqual(normalizeInvoiceNumber('A-1'), normalizeInvoiceNumber('A-2'));
  assert.equal(normalizeInvoiceNumber(' - '), '');
});

test('duplicate invoice for the same supplier is critical, for another supplier a warning', () => {
  const same = detectDuplicateInvoices({ invoiceNumber: 'inv 1', supplier, candidates: [candidate()] });
  assert.equal(same.severity, 'critical');
  assert.equal(same.details.sameSupplier, true);

  const other = detectDuplicateInvoices({
    invoiceNumber: 'INV-1', supplier,
    candidates: [candidate({ supplier: { id: 's2', name: 'مؤسسة النور', taxNumber: '399999999900003' } })]
  });
  assert.equal(other.severity, 'warning');
  assert.equal(other.details.sameSupplier, false);

  assert.equal(detectDuplicateInvoices({ invoiceNumber: 'INV-9', supplier, candidates: [candidate()] }), null);
  assert.equal(detectDuplicateInvoices({ invoiceNumber: '', supplier, candidates: [candidate()] }), null);
});

test('expense vouchers match the supplier by tax number or by name', () => {
  const voucher = candidate({ source: 'expense_voucher', id: 'v1', supplier: { id: '', name: 'الامل للتجاره', taxNumber: '' } });
  const byName = detectDuplicateInvoices({ invoiceNumber: 'INV-1', supplier: { id: '', name: 'شركة الأمل للتجارة', taxNumber: '' }, candidates: [voucher] });
  assert.equal(byName.details.sameSupplier, true);
  const differentTax = detectDuplicateInvoices({
    invoiceNumber: 'INV-1',
    supplier: { id: '', name: 'شركة الأمل للتجارة', taxNumber: '310123456700003' },
    candidates: [candidate({ supplier: { id: '', name: 'شركة الأمل للتجارة', taxNumber: '399999999900003' } })]
  });
  assert.equal(differentTax.details.sameSupplier, false);
});

test('a spike needs more than 25% above the average and at least three samples', () => {
  const baseline = { averageAmount: 1000, sampleCount: 6 };
  assert.equal(detectAmountSpike({ netAmount: 1250, baseline }), null);
  const spike = detectAmountSpike({ netAmount: 1300, baseline });
  assert.equal(spike.type, 'amount_spike');
  assert.equal(spike.details.percentAbove, 30);
  assert.equal(detectAmountSpike({ netAmount: 5000, baseline: { averageAmount: 1000, sampleCount: 2 } }), null);
  assert.equal(detectAmountSpike({ netAmount: 5000, baseline: { averageAmount: 0, sampleCount: 9 } }), null);
  assert.equal(detectAmountSpike({ netAmount: 500, baseline }), null);
  assert.equal(detectAmountSpike({ netAmount: 1300, baseline: null }), null);
});

test('net + tax must equal the printed total (1 cent tolerance)', () => {
  assert.equal(detectTotalMismatch({ net: 100, tax: 15, total: 115 }), null);
  assert.equal(detectTotalMismatch({ net: 100, tax: 15, total: 115.01 }), null);
  const mismatch = detectTotalMismatch({ net: 100, tax: 15, total: 120 });
  assert.equal(mismatch.details.difference, -5);
  assert.equal(mismatch.details.expectedTotal, 115);
  assert.equal(detectTotalMismatch({ net: 100, tax: null, total: 120 }), null);
});

test('the posted total is compared with the printed invoice total', () => {
  assert.equal(detectPostedTotalMismatch({ invoiceTotal: 115, postedTotal: 115 }), null);
  assert.equal(detectPostedTotalMismatch({ invoiceTotal: 115, postedTotal: 114 }).details.difference, -1);
  assert.equal(detectPostedTotalMismatch({ invoiceTotal: null, postedTotal: 114 }), null);
});

test('buildAlerts orders by severity, skips derived totals and persists only warnings and criticals', () => {
  const ocr = { hasAllThree: true, netAmount: 100, taxAmount: 15, totalAmount: 130 };
  const alerts = buildAlerts({
    invoiceNumber: 'INV-1', supplier, candidates: [candidate()], netAmount: 2000,
    baseline: { averageAmount: 1000, sampleCount: 5 }, ocr, postedTotal: 130
  });
  assert.deepEqual(alerts.map((alert) => alert.type), ['duplicate_invoice', 'amount_spike', 'total_mismatch']);
  assert.equal(alerts[0].severity, 'critical');

  const derived = buildAlerts({ invoiceNumber: '', supplier, netAmount: 10, ocr: { hasAllThree: false, netAmount: 100, taxAmount: 15, totalAmount: 130 }, postedTotal: 130 });
  assert.equal(derived.length, 0);

  assert.equal(alertsSignature(alerts), alertsSignature(JSON.parse(JSON.stringify(alerts))));
  assert.deepEqual(toPersistedAlerts([...alerts, { type: 'duplicate_invoice', severity: 'info', details: {} }]).map((a) => a.alert_type), ['duplicate_invoice', 'amount_spike', 'total_mismatch']);
  alerts.forEach((alert) => assert.ok(describeAlert(alert, t, money).title.length > 0));
});

test('OCR output is normalised: Arabic digits, ISO dates, derived figures and unknown categories', () => {
  const result = normalizeOcrResult({
    supplier_name: '  شركة   الأمل ', supplier_tax_number: '٣١٠ ١٢٣ ٤٥٦ ٧٠٠ ٠٠٣', invoice_number: 'INV-77',
    invoice_date: '08/12/2026', net_amount: '1,000.00', tax_amount: 150, total_amount: null, expense_category: 'weird'
  });
  assert.equal(result.supplierName, 'شركة الأمل');
  assert.equal(result.supplierTaxNumber, '310123456700003');
  assert.equal(result.invoiceDate, '2026-12-08');
  assert.equal(result.totalAmount, 1150);
  assert.equal(result.hasAllThree, false);
  assert.equal(result.expenseCategory, 'other');

  const all = normalizeOcrResult({ net_amount: 100, tax_amount: 15, total_amount: 130, expense_category: 'rent' });
  assert.equal(all.hasAllThree, true);
  assert.equal(all.totalAmount, 130);
  assert.equal(normalizeOcrResult(null).netAmount, null);
  assert.equal(normalizeOcrResult({ net_amount: -5 }).netAmount, null);
  assert.deepEqual(normalizeOcrResult(null).items, []);
});

test('line items are normalised, bounded, and summarised into a short description', () => {
  const result = normalizeOcrResult({
    expense_category: 'inventory_goods',
    items: [
      { name: '  اسمنت  ', quantity: '٢', unit_price: '50.00', line_total: 100 },
      { name: 'حديد تسليح', quantity: 1, unit_price: 200, line_total: 200 },
      { name: '', quantity: null, unit_price: null, line_total: null },
      'not-an-object'
    ]
  });
  assert.deepEqual(result.items, [
    { name: 'اسمنت', quantity: 2, unitPrice: 50, total: 100 },
    { name: 'حديد تسليح', quantity: 1, unitPrice: 200, total: 200 }
  ]);

  const tooMany = normalizeOcrResult({
    expense_category: 'other',
    items: Array.from({ length: 60 }, (_, index) => ({ name: `item ${index}`, quantity: 1, unit_price: 1, line_total: 1 }))
  });
  assert.equal(tooMany.items.length, 50);

  assert.equal(summarizeItems(result.items), 'اسمنت، حديد تسليح');
  assert.equal(summarizeItems(tooMany.items, 2), 'item 0، item 1 +48');
  assert.equal(summarizeItems([]), '');
  assert.equal(summarizeItems(normalizeOcrResult(null).items), '');
});

test('expense account suggestion uses Arabic names first, then the default chart codes', () => {
  const accounts = [
    { id: 'a', code: '5101', name_ar: 'مصروفات الرواتب والأجور' },
    { id: 'b', code: '5102', name_ar: 'مصروفات الإيجارات' },
    { id: 'c', code: '5300', name_ar: 'مصروف الكهرباء والمياه' }
  ];
  assert.equal(suggestExpenseAccount('utilities', accounts).id, 'c');
  assert.equal(suggestExpenseAccount('rent', accounts).id, 'b');
  assert.equal(suggestExpenseAccount('salaries', accounts).id, 'a');
  assert.equal(suggestExpenseAccount('marketing', accounts), null);
  assert.equal(suggestExpenseAccount('other', accounts), null);
});

test('suppliers are matched by tax number, then by name', () => {
  const suppliers = [
    { id: '1', name: 'مؤسسة النور', tax_number: '399999999900003' },
    { id: '2', name: 'شركة الأمل للتجارة', tax_number: '' }
  ];
  assert.equal(matchSupplier({ supplierName: 'x', supplierTaxNumber: '399999999900003' }, suppliers).id, '1');
  assert.equal(matchSupplier({ supplierName: 'الأمل للتجارة', supplierTaxNumber: '' }, suppliers).id, '2');
  assert.equal(matchSupplier({ supplierName: 'غير موجود', supplierTaxNumber: '' }, suppliers), null);
  assert.equal(matchSupplier({ supplierName: '', supplierTaxNumber: '' }, suppliers), null);
});

test('document types come from the MIME type or the extension', () => {
  assert.equal(detectDocumentType({ type: 'image/png', name: 'a' }), 'image/png');
  assert.equal(detectDocumentType({ type: '', name: 'scan.PDF' }), 'application/pdf');
  assert.equal(detectDocumentType({ type: 'application/zip', name: 'a.zip' }), null);
});

test('the Gemini request uses the header key, JSON schema and handles failures', async () => {
  let captured;
  const good = async (url, init) => {
    captured = { url, init };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"invoice_number":"A1","expense_category":"rent"}' }] } }] }) };
  };
  const data = await extractInvoiceWithGemini({ apiKey: 'AIza-test-key-0000000000', mimeType: 'image/jpeg', base64: 'QUJD', fetchImpl: good });
  assert.equal(data.invoice_number, 'A1');
  assert.ok(captured.url.includes('gemini-2.5-flash:generateContent'));
  assert.ok(!captured.url.includes('AIza'), 'the key must not be in the URL');
  assert.equal(captured.init.headers['x-goog-api-key'], 'AIza-test-key-0000000000');
  const body = JSON.parse(captured.init.body);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'image/jpeg');

  const codeOf = async (fetchImpl) => {
    try {
      await extractInvoiceWithGemini({ apiKey: 'k'.repeat(30), mimeType: 'image/png', base64: 'QQ==', fetchImpl });
      return 'ok';
    } catch (error) {
      assert.ok(error instanceof OcrError);
      return error.code;
    }
  };
  assert.equal(await codeOf(async () => ({ ok: false, status: 400 })), 'INVALID_KEY');
  assert.equal(await codeOf(async () => ({ ok: false, status: 429 })), 'RATE_LIMIT');
  assert.equal(await codeOf(async () => { throw new TypeError('offline'); }), 'NETWORK');
  assert.equal(await codeOf(async () => ({ ok: true, json: async () => ({ promptFeedback: { blockReason: 'SAFETY' } }) })), 'BLOCKED');
  assert.equal(await codeOf(async () => ({ ok: true, json: async () => ({ candidates: [] }) })), 'EMPTY');
  assert.equal(await codeOf(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) })), 'BAD_FORMAT');
  await assert.rejects(() => extractInvoiceWithGemini({ apiKey: '', mimeType: 'image/png', base64: 'QQ==' }), /NO_KEY/);
});
