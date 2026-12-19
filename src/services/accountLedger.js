export const ALL_ACCOUNTS = 'ALL';
const toCents = (value) => Math.round(Number(value || 0) * 100);
const fromCents = (value) => value / 100;

export function calculateAccountLedger({ accounts, entries, lines, branches, accountId, dateFrom, dateTo, branchId }) {
  const isAllAccounts = accountId === ALL_ACCOUNTS;
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const selectedAccount = isAllAccounts ? null : accountsById.get(accountId);
  if (!isAllAccounts && !selectedAccount) throw new Error('ACCOUNT_NOT_FOUND');
  const entriesById = new Map(entries.filter((entry) => !branchId || entry.branch_id === branchId).map((entry) => [entry.id, entry]));
  const branchesById = new Map(branches.map((branch) => [branch.id, branch.name]));
  const rows = lines.flatMap((line) => {
    const entry = entriesById.get(line.entry_id);
    const account = accountsById.get(line.account_id);
    if (!entry || !account || (!isAllAccounts && account.id !== accountId)) return [];
    const debitCents = toCents(line.debit);
    const creditCents = toCents(line.credit);
    const debitNature = account.account_type === 'asset' || account.account_type === 'expense';
    return [{
      id: line.id, accountId: account.id, accountCode: account.code, accountName: account.name_ar,
      entryNumber: entry.entry_number, entryDate: entry.entry_date, createdAt: entry.created_at,
      branchName: branchesById.get(entry.branch_id) || null, memo: line.memo || entry.description,
      debitCents, creditCents, deltaCents: debitNature ? debitCents - creditCents : creditCents - debitCents
    }];
  });
  rows.sort((a, b) => {
    const accountOrder = isAllAccounts ? String(a.accountCode).localeCompare(String(b.accountCode)) : 0;
    return accountOrder || String(a.entryDate).localeCompare(String(b.entryDate)) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id));
  });
  const balances = new Map();
  for (const row of rows) {
    if (dateFrom && row.entryDate < dateFrom) balances.set(row.accountId, (balances.get(row.accountId) || 0) + row.deltaCents);
  }
  const openingBalance = isAllAccounts ? null : fromCents(balances.get(accountId) || 0);
  const movements = rows.filter((row) => (!dateFrom || row.entryDate >= dateFrom) && (!dateTo || row.entryDate <= dateTo));
  const finalRows = movements.map((row) => {
    const balance = (balances.get(row.accountId) || 0) + row.deltaCents;
    balances.set(row.accountId, balance);
    return { ...row, debit: fromCents(row.debitCents), credit: fromCents(row.creditCents), runningBalance: fromCents(balance) };
  });
  const totalDebitCents = movements.reduce((sum, row) => sum + row.debitCents, 0);
  const totalCreditCents = movements.reduce((sum, row) => sum + row.creditCents, 0);
  const totalDebit = fromCents(totalDebitCents);
  const totalCredit = fromCents(totalCreditCents);
  return {
    account: selectedAccount, isAllAccounts, openingBalance,
    closingBalance: isAllAccounts ? null : fromCents(balances.get(accountId) || 0),
    totalDebit, totalCredit, netMovement: fromCents(totalDebitCents - totalCreditCents), rows: finalRows
  };
}
