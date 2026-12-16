import test from 'node:test';
import assert from 'node:assert/strict';
import { canDuplicatePurchaseAtRate, loadPurchaseRegister } from '../src/services/purchaseRegister.js';

function fakeClient(invoices, partners, options = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const state = { table };
      return {
        select(columns) { state.columns = columns; return this; },
        eq(column, value) { state.org = [column, value]; return this; },
        order() { return this; },
        async range(start, end) {
          calls.push({ ...state, start, end });
          if (options.error && state.columns.includes('attachment_url')) return { error: options.error };
          const rows = table === 'purchase_invoices'
            ? invoices
            : partners.filter((partner) => state.ids.includes(partner.id));
          const limit = options.serverLimit || end - start + 1;
          return { data: rows.slice(start, Math.min(end + 1, start + limit)), error: null };
        },
        in(column, ids) { state.column = column; state.ids = ids; return this; }
      };
    }
  };
}

test('loads every purchase page and scopes supplier batches to the organization', async () => {
  const invoices = Array.from({ length: 501 }, (_, i) => ({ id: String(i), supplier_id: `s${i}` }));
  const partners = invoices.map((row) => ({ id: row.supplier_id, name: row.supplier_id, tax_number: '123' }));
  const client = fakeClient(invoices, partners);
  const result = await loadPurchaseRegister(client, 'org');
  assert.equal(result.rows.length, 501);
  assert.equal(result.suppliers.s500.tax_number, '123');
  assert.equal(client.calls.filter((call) => call.table === 'purchase_invoices').length, 3);
  assert.ok(client.calls.every((call) => call.org[1] === 'org'));
  assert.ok(client.calls.filter((call) => call.table === 'business_partners').every((call) => call.ids.length <= 100));
});

test('only falls back when the optional attachment column is missing', async () => {
  const missing = { code: '42703', message: 'column attachment_url does not exist' };
  const client = fakeClient([{ id: 'one' }], [], { error: missing });
  assert.equal((await loadPurchaseRegister(client, 'org')).rows.length, 1);
  assert.equal(client.calls.length, 3);
  const denied = fakeClient([], [], { error: { code: '42501', message: 'permission denied' } });
  await assert.rejects(loadPurchaseRegister(denied, 'org'), (error) => error.code === '42501');
});

test('handles a server row limit smaller than the requested page size', async () => {
  const invoices = Array.from({ length: 5 }, (_, i) => ({ id: String(i), supplier_id: `s${i}` }));
  const partners = invoices.map((row) => ({ id: row.supplier_id, name: row.supplier_id }));
  const result = await loadPurchaseRegister(fakeClient(invoices, partners, { serverLimit: 2 }), 'org');
  assert.equal(result.rows.length, 5);
  assert.equal(Object.keys(result.suppliers).length, 5);
});

test('duplicates only when the current rate reproduces the recorded VAT', () => {
  assert.equal(canDuplicatePurchaseAtRate({ subtotal: '100.00', vat_amount: '15.00' }, 15), true);
  assert.equal(canDuplicatePurchaseAtRate({ subtotal: '100.00', vat_amount: '14.00' }, 15), false);
  assert.equal(canDuplicatePurchaseAtRate({ subtotal: '0.10', vat_amount: '0.02' }, 15), true);
  assert.equal(canDuplicatePurchaseAtRate({ subtotal: null, vat_amount: '0' }, 0), false);
});
