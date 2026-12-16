import { buildDailyWhatsAppSummary } from './dailyWhatsAppSummaryCore.js';

const PAGE_SIZE = 1000;
const MAX_PAGES = 30;

async function fetchPages(query) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await query().range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
  throw new Error('TOO_MANY_SUMMARY_ROWS');
}

export async function fetchDailyWhatsAppSummary(client, orgId, date) {
  const [branches, accounts, entries, lines] = await Promise.all([
    fetchPages(() => client.from('branches').select('id, name').eq('org_id', orgId).order('id')),
    fetchPages(() => client.from('accounts').select('id, code, name_ar, name_en, account_type, parent_id').eq('org_id', orgId).order('id')),
    fetchPages(() => client.from('journal_entries').select('id, branch_id, reference_type, reference_id')
      .eq('org_id', orgId).eq('status', 'posted').eq('entry_date', date).order('id')),
    fetchPages(() => client.from('journal_lines')
      .select('id, account_id, debit, credit, journal_entries!inner(id, org_id, branch_id, entry_date, status)')
      .eq('journal_entries.org_id', orgId).eq('journal_entries.status', 'posted')
      .eq('journal_entries.entry_date', date).order('id'))
  ]);
  const ids = [...new Set(entries.filter((entry) => entry.reference_type === 'invoice' && entry.reference_id)
    .map((entry) => entry.reference_id))];
  const invoices = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    invoices.push(...await fetchPages(() => client.from('invoices')
      .select('id, branch_id, subtotal, vat_amount, total_amount, payment_method')
      .eq('org_id', orgId).in('id', batch).order('id')));
  }
  return buildDailyWhatsAppSummary({ branches, accounts, entries, lines, invoices, date });
}
