import { supabase } from '../lib/supabase';

const PAGE_SIZE = 1000;
const MAX_PAGES = 30;

async function fetchPages(query) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await query().range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
  throw new Error('TOO_MANY_ROWS');
}

export async function loadBranchProfitLoss(orgId, from, to, restrictedBranchId = null) {
  const [branches, accounts, lines] = await Promise.all([
    fetchPages(() => {
      let query = supabase.from('branches').select('id, name').eq('org_id', orgId);
      if (restrictedBranchId) query = query.eq('id', restrictedBranchId);
      return query.order('id');
    }),
    fetchPages(() => supabase.from('accounts').select('id, code, name_ar, name_en, account_type, parent_id').eq('org_id', orgId).order('id')),
    fetchPages(() => {
      let query = supabase.from('journal_lines')
        .select('id, account_id, debit, credit, journal_entries!inner(id, org_id, branch_id, entry_date, status)')
        .eq('journal_entries.org_id', orgId)
        .eq('journal_entries.status', 'posted')
        .gte('journal_entries.entry_date', from)
        .lte('journal_entries.entry_date', to);
      if (restrictedBranchId) query = query.eq('journal_entries.branch_id', restrictedBranchId);
      return query.order('id');
    })
  ]);
  return { branches, accounts, lines };
}
