export async function fetchFinancialReportPages(query) {
  const rows = [];
  for (let offset = 0; ;) {
    const { data, error } = await query().range(offset, offset + 999);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('INVALID_FINANCIAL_REPORT_RESPONSE');
    if (!data.length) return rows;
    rows.push(...data);
    offset += data.length;
  }
}

export function calculateFinancialReport(accounts, entries, lines, branchId) {
  const selectedEntries = branchId ? entries.filter((entry) => entry.branch_id === branchId) : entries;
  const entryIds = new Set(selectedEntries.map((entry) => entry.id));
  const totalsByAccount = {};
  const totalsByEntry = {};

  for (const line of lines) {
    if (!entryIds.has(line.entry_id)) continue;
    const debit = Number(line.debit || 0);
    const credit = Number(line.credit || 0);
    const account = totalsByAccount[line.account_id] ||= { debit: 0, credit: 0 };
    const entry = totalsByEntry[line.entry_id] ||= { debit: 0, credit: 0 };
    account.debit += debit;
    account.credit += credit;
    entry.debit += debit;
    entry.credit += credit;
  }

  const summary = { totalRevenue: 0, totalVat: 0, totalExpenses: 0, netProfit: 0, totalDebit: 0, totalCredit: 0 };
  const trialBalance = accounts
    .filter((account) => typeof account.code === 'string' && account.code.length > 1)
    .map((account) => {
      const { debit, credit } = totalsByAccount[account.id] || { debit: 0, credit: 0 };
      summary.totalDebit += debit;
      summary.totalCredit += credit;
      const isDebitNature = account.account_type === 'asset' || account.account_type === 'expense';
      const netBalance = isDebitNature ? debit - credit : credit - debit;
      if (account.account_type === 'revenue') summary.totalRevenue += netBalance;
      else if (account.account_type === 'expense') summary.totalExpenses += netBalance;
      else if (account.code === '2101') summary.totalVat += netBalance;
      return { ...account, debit, credit, netBalance, isDebitNature };
    });
  summary.netProfit = summary.totalRevenue - summary.totalExpenses;

  return {
    trialBalance,
    summary,
    cashAccounts: trialBalance.filter((account) =>
      (account.code.startsWith('1101') && account.code.length >= 6) ||
      account.code === '1102' || account.code === '1103'),
    latestMovements: [...selectedEntries]
      .sort((a, b) => String(b.entry_date || '').localeCompare(String(a.entry_date || '')))
      .slice(0, 5)
      .map((entry) => ({ ...entry, ...(totalsByEntry[entry.id] || { debit: 0, credit: 0 }) })),
    entryDates: selectedEntries.map((entry) => entry.entry_date).filter(Boolean).sort()
  };
}
