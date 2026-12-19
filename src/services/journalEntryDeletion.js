export function journalDeletionRestriction(entry) {
  if (entry.reference_type === 'invoice') return 'sales';
  if (entry.reference_type === 'purchase_invoice') return 'purchase';
  if (entry.reference_type === 'payment_voucher') return 'payment_voucher';
  if (entry.reference_type !== 'manual' || entry.reference_id) return 'other';
  return null;
}

export function journalDeletionSnapshot(entry) {
  return {
    entry_number: entry.entry_number,
    entry_date: entry.entry_date,
    description: entry.description ?? null,
    branch_id: entry.branch_id ?? null,
    lines: entry.lines.map((line) => ({
      id: line.id,
      account_id: line.account_id,
      debit: Number(line.debit),
      credit: Number(line.credit),
      memo: line.memo ?? null
    })).sort((a, b) => a.id.localeCompare(b.id))
  };
}

export async function checkJournalDeletion(client, orgId, entry) {
  const restriction = journalDeletionRestriction(entry);
  if (restriction === 'sales' || restriction === 'purchase') throw new Error('JOURNAL_INVOICE_LINKED');
  if (restriction) throw new Error('JOURNAL_NOT_MANUAL');
  if (!entry.lines.length) throw new Error('JOURNAL_NO_LINES');
  const { data, error } = await client.from('bank_reconciliation_items')
    .select('id')
    .eq('org_id', orgId)
    .in('journal_line_id', entry.lines.map((line) => line.id))
    .limit(1);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('JOURNAL_CHECK_INVALID');
  if (data.length) throw new Error('JOURNAL_RECONCILED');
}

export async function deleteManualJournalEntry(client, orgId, entry) {
  const { data, error } = await client.rpc('delete_manual_journal_entry', {
    p_org_id: orgId,
    p_entry_id: entry.id,
    p_expected: journalDeletionSnapshot(entry)
  });
  if (error) throw error;
  if (!data || data.entry_id !== entry.id) throw new Error('JOURNAL_DELETE_INVALID_RESULT');
  return data;
}
