import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteSalesInvoice, salesInvoiceDeletionSnapshot } from '../src/services/salesInvoiceDeletion.js';

const invoice = {
  id: 'invoice', branch_id: 'branch', invoice_number: 'INV-1', customer_id: null,
  customer_name: 'Customer', subtotal: '100.00', vat_amount: '15.00',
  total_amount: '115.00', items: [{ name: 'Item', qty: 1, price: 115 }]
};

test('sales deletion submits the displayed invoice snapshot to the atomic RPC', async () => {
  let call;
  const client = { rpc: async (name, args) => {
    call = { name, args };
    return { data: { invoice_id: invoice.id }, error: null };
  } };
  await deleteSalesInvoice(client, 'org', invoice);
  assert.equal(call.name, 'delete_sales_invoice');
  assert.deepEqual(call.args, {
    p_org_id: 'org', p_invoice_id: invoice.id, p_expected: salesInvoiceDeletionSnapshot(invoice)
  });
  assert.equal(call.args.p_expected.total_amount, 115);
  assert.deepEqual(call.args.p_expected.items, invoice.items);
});

test('sales deletion propagates RPC failures and rejects invalid responses', async () => {
  const failure = new Error('SALES_RECONCILED');
  await assert.rejects(deleteSalesInvoice({ rpc: async () => ({ error: failure }) }, 'org', invoice), failure);
  await assert.rejects(deleteSalesInvoice({ rpc: async () => ({ data: { invoice_id: 'other' } }) }, 'org', invoice), /INVALID_SALES_DELETE_RESULT/);
});
