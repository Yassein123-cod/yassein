import test from 'node:test';
import assert from 'node:assert/strict';
import { checkJournalDeletion, deleteManualJournalEntry, journalDeletionRestriction, journalDeletionSnapshot } from '../src/services/journalEntryDeletion.js';

const entry = {
  id: 'entry', entry_number: 'MJE-1', entry_date: '2026-12-17', branch_id: 'branch',
  description: 'Manual', reference_type: 'manual', reference_id: null,
  lines: [
    { id: 'b', account_id: 'account-b', debit: '0.00', credit: '20.00', memo: null },
    { id: 'a', account_id: 'account-a', debit: '20.00', credit: '0.00', memo: 'memo' }
  ]
};

function reconciliationClient(result) {
  const calls = [];
  return {
    calls,
    from(table) {
      calls.push(['from', table]);
      return {
        select(value) { calls.push(['select', value]); return this; },
        eq(column, value) { calls.push(['eq', column, value]); return this; },
        in(column, value) { calls.push(['in', column, value]); return this; },
        async limit(value) { calls.push(['limit', value]); return result; }
      };
    }
  };
}

test('identifies the linked document or other restriction for the delete action', () => {
  assert.equal(journalDeletionRestriction(entry), null);
  assert.equal(journalDeletionRestriction({ ...entry, reference_type: 'invoice' }), 'sales');
  assert.equal(journalDeletionRestriction({ ...entry, reference_type: 'purchase_invoice' }), 'purchase');
  assert.equal(journalDeletionRestriction({ ...entry, reference_type: 'payment_voucher' }), 'payment_voucher');
  assert.equal(journalDeletionRestriction({ ...entry, reference_type: 'cash_transfer' }), 'other');
  assert.equal(journalDeletionRestriction({ ...entry, reference_id: 'linked' }), 'other');
});

test('preflight rejects invoice and non-manual entries without database writes', async () => {
  const client = reconciliationClient({ data: [], error: null });
  for (const reference_type of ['invoice', 'purchase_invoice']) {
    await assert.rejects(checkJournalDeletion(client, 'org', { ...entry, reference_type }), /JOURNAL_INVOICE_LINKED/);
  }
  await assert.rejects(checkJournalDeletion(client, 'org', { ...entry, reference_type: 'payment_voucher' }), /JOURNAL_NOT_MANUAL/);
  await assert.rejects(checkJournalDeletion(client, 'org', { ...entry, reference_id: 'linked' }), /JOURNAL_NOT_MANUAL/);
  await assert.rejects(checkJournalDeletion(client, 'org', { ...entry, lines: [] }), /JOURNAL_NO_LINES/);
  assert.deepEqual(client.calls, []);
});

test('preflight checks the organization and all journal lines for reconciliation', async () => {
  const client = reconciliationClient({ data: [], error: null });
  await checkJournalDeletion(client, 'org', entry);
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'org_id' && call[2] === 'org'));
  assert.ok(client.calls.some((call) => call[0] === 'in' && call[1] === 'journal_line_id' && call[2].length === 2));
  await assert.rejects(checkJournalDeletion(reconciliationClient({ data: [{ id: 'match' }] }), 'org', entry), /JOURNAL_RECONCILED/);
  await assert.rejects(checkJournalDeletion(reconciliationClient({ error: new Error('permission denied') }), 'org', entry), /permission denied/);
  await assert.rejects(checkJournalDeletion(reconciliationClient({ data: null }), 'org', entry), /JOURNAL_CHECK_INVALID/);
});

test('deletion submits a stable snapshot and propagates errors or invalid responses', async () => {
  let call;
  const client = { rpc: async (name, args) => {
    call = { name, args };
    return { data: { entry_id: entry.id }, error: null };
  } };
  await deleteManualJournalEntry(client, 'org', entry);
  assert.equal(call.name, 'delete_manual_journal_entry');
  assert.deepEqual(call.args, { p_org_id: 'org', p_entry_id: entry.id, p_expected: journalDeletionSnapshot(entry) });
  assert.deepEqual(call.args.p_expected.lines.map((line) => line.id), ['a', 'b']);
  assert.equal(call.args.p_expected.lines[0].debit, 20);
  await assert.rejects(deleteManualJournalEntry({ rpc: async () => ({ error: new Error('JOURNAL_CHANGED') }) }, 'org', entry), /JOURNAL_CHANGED/);
  await assert.rejects(deleteManualJournalEntry({ rpc: async () => ({ data: { entry_id: 'other' } }) }, 'org', entry), /JOURNAL_DELETE_INVALID_RESULT/);
});
