import { supabase } from '../lib/supabase';
import { addDaysIso } from './bankReconciliationEngine.js';

const PAGE_SIZE = 1000;
const MAX_PAGES = 30;

// PostgREST caps each response (1000 rows by default), so large periods are read page by page.
async function fetchAllPages(makeQuery) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await makeQuery().range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
  throw new Error('TOO_MANY_ROWS');
}

// Journal movements on the account for the period, padded so late bank deposits can still match.
export async function loadSystemLines({ orgId, accountId, from, to, toleranceDays }) {
  const rows = await fetchAllPages(() => supabase.rpc('get_bank_reconciliation_lines', {
    p_org_id: orgId,
    p_account_id: accountId,
    p_from: addDaysIso(from, -toleranceDays),
    p_to: addDaysIso(to, toleranceDays)
  }));

  return rows.map((row) => ({
    id: row.line_id,
    entryId: row.entry_id,
    entryNumber: row.entry_number,
    date: String(row.entry_date).slice(0, 10),
    description: row.description || '',
    memo: row.memo || '',
    cents: Math.round((Number(row.debit || 0) - Number(row.credit || 0)) * 100),
    reconciled: row.reconciled === true
  }));
}

export async function loadReconciledBankKeys({ orgId, accountId, from, to }) {
  const rows = await fetchAllPages(() => supabase
    .from('bank_reconciliation_items')
    .select('bank_row_key')
    .eq('org_id', orgId)
    .eq('bank_account_id', accountId)
    .not('bank_row_key', 'is', null)
    .gte('bank_date', from)
    .lte('bank_date', to)
    .order('id'));
  return new Set(rows.map((row) => row.bank_row_key));
}

export async function loadReconciliationHistory(orgId) {
  const { data, error } = await supabase
    .from('bank_reconciliations')
    .select('id, bank_account_id, period_from, period_to, statement_name, matched_count, commission_total, journal_entry_number, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) throw error;
  return data || [];
}

export async function postBankReconciliation({
  orgId,
  branchId,
  bankAccountId,
  expenseAccountId,
  periodFrom,
  periodTo,
  statementName,
  items
}) {
  const { data, error } = await supabase.rpc('post_bank_reconciliation', {
    p_org_id: orgId,
    p_branch_id: branchId,
    p_bank_account_id: bankAccountId,
    p_expense_account_id: expenseAccountId || null,
    p_period_from: periodFrom,
    p_period_to: periodTo,
    p_statement_name: statementName || null,
    p_items: items
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.reconciliation_id) throw new Error('INVALID_RESULT');
  return result;
}
