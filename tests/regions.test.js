import test from 'node:test';
import assert from 'node:assert/strict';
import { currencyLabel, organizationRegion, regionDefaults, validRegion } from '../src/config/regions.js';
import { calculatePosTotals } from '../src/services/posCalculations.js';
import { createInvoiceQr, createZatcaPayload, isZatcaPayload } from '../src/utils/invoiceQr.js';
import { formatCurrency } from '../src/utils/formatters.js';
import { amountInWords } from '../src/lib/arabicAmountWords.js';

test('regional defaults, custom currency and zero tax are valid', () => {
  for (const [country, code, tax] of [['SA', 'SAR', 15], ['EG', 'EGP', 14], ['AE', 'AED', 5], ['KW', 'KWD', 0]]) {
    const region = regionDefaults(country);
    assert.equal(region.currency_code, code);
    assert.equal(region.tax_rate, tax);
    assert.equal(validRegion(region), true);
  }
  const custom = { ...regionDefaults('OTHER'), currency_code: 'XYZ', currency_symbol: 'X', tax_rate: 0 };
  assert.equal(validRegion(custom), true);
  assert.equal(validRegion({ ...custom, tax_rate: '' }), false);
  assert.equal(validRegion({ ...custom, currency_code: 'XX' }), false);
  assert.equal(organizationRegion({ tax_rate: 0 }).tax_rate, 0);
});

test('POS preserves item tax overrides and uses the organization default otherwise', () => {
  const items = [{ sale_price: 114, qty: 1 }, { sale_price: 100, qty: 1, tax_rate: 0 }];
  assert.deepEqual(calculatePosTotals(items, 14), { subtotal: 200, vatAmount: 14, totalAmount: 214 });
  assert.deepEqual(calculatePosTotals([{ sale_price: 100, qty: 1 }], 0), { subtotal: 100, vatAmount: 0, totalAmount: 100 });
  assert.throws(() => calculatePosTotals(items), /tax rate/);
  assert.throws(() => calculatePosTotals([{ sale_price: 100, qty: 1, tax_rate: 101 }], 14), /Invalid POS/);
});

test('Saudi TLV and standard invoice QR retain their respective payloads', () => {
  const payload = createZatcaPayload(['منشأة', '123456789012345', '2026-01-01T00:00:00Z', '115.00', '15.00']);
  assert.equal(isZatcaPayload(payload), true);
  const bytes = Uint8Array.from(atob(payload), (character) => character.charCodeAt(0));
  assert.equal(new TextDecoder().decode(bytes.slice(2, 2 + bytes[1])), 'منشأة');
  const standard = createInvoiceQr({ invoiceNumber: 'INV-1', organizationName: 'منشأة', issuedAt: '2026-01-01', total: '114.00', tax: '14.00', currency: 'EGP' });
  assert.equal(isZatcaPayload(standard), false);
  assert.equal(JSON.parse(standard).currency, 'EGP');
  assert.equal(JSON.parse(standard).organizationName, 'منشأة');
});

test('currency formatting supports custom codes and non-Saudi amount words', () => {
  const org = regionDefaults('EG');
  assert.equal(currencyLabel(org, 'ar'), 'ج.م');
  assert.equal(formatCurrency(12.5, 'en', { currency: 'XYZ', currencySymbol: 'X' }), '12.50 XYZ');
  assert.match(amountInWords(12.5, 'ar', org), /ج\.م/);
  assert.doesNotMatch(amountInWords(12.5, 'ar', org), /سعود/);
});
