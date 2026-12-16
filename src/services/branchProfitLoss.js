export const UNASSIGNED_BRANCH = '__unassigned__';

const cents = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('INVALID_JOURNAL_AMOUNT');
  return Math.round(number * 100);
};

function expenseGroup(account, accountsById) {
  let current = account;
  const visited = new Set();
  while (current.parent_id && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = accountsById.get(current.parent_id);
    if (!parent || !String(parent.code).startsWith('5') || String(parent.code) === '5') break;
    current = parent;
  }
  return current;
}

export function buildBranchProfitLoss({ branches, accounts, lines, selectedIds = [] }) {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const branchesById = new Map(branches.map((branch) => [branch.id, branch]));
  const selected = new Set(selectedIds);
  const includeAll = selected.size === 0;
  const columns = branches.filter((branch) => includeAll || selected.has(branch.id))
    .map((branch) => ({ ...branch, revenue: 0, expenses: 0, count: 0 }));
  const columnsById = new Map(columns.map((branch) => [branch.id, branch]));
  const expensesById = new Map();
  let includedLines = 0;

  for (const line of lines) {
    const account = accountsById.get(line.account_id);
    if (!account) throw new Error('UNKNOWN_JOURNAL_ACCOUNT');
    const entry = line.journal_entries;
    if (!entry || entry.status !== 'posted') continue;
    const isRevenue = account.account_type === 'revenue';
    const isExpense = account.account_type === 'expense' && String(account.code).startsWith('5');
    if (!isRevenue && !isExpense) continue;

    const branchId = branchesById.has(entry.branch_id) ? entry.branch_id : UNASSIGNED_BRANCH;
    if (!includeAll && !selected.has(branchId)) continue;
    if (branchId === UNASSIGNED_BRANCH && !columnsById.has(branchId)) {
      const unassigned = { id: branchId, name: null, revenue: 0, expenses: 0, count: 0 };
      columns.push(unassigned);
      columnsById.set(branchId, unassigned);
    }
    const column = columnsById.get(branchId);
    const debit = cents(line.debit);
    const credit = cents(line.credit);
    includedLines += 1;
    column.count += 1;
    if (isRevenue) {
      column.revenue += credit - debit;
    } else {
      const amount = debit - credit;
      column.expenses += amount;
      const group = expenseGroup(account, accountsById);
      if (!expensesById.has(group.id)) expensesById.set(group.id, { account: group, amounts: {} });
      const amounts = expensesById.get(group.id).amounts;
      amounts[branchId] = (amounts[branchId] || 0) + amount;
    }
  }

  const totals = columns.reduce((result, column) => ({
    revenue: result.revenue + column.revenue,
    expenses: result.expenses + column.expenses
  }), { revenue: 0, expenses: 0 });
  totals.profit = totals.revenue - totals.expenses;
  for (const column of columns) column.profit = column.revenue - column.expenses;
  const topBranch = columns.filter((branch) => branch.id !== UNASSIGNED_BRANCH && branch.profit > 0)
    .sort((a, b) => b.profit - a.profit || String(a.name || '').localeCompare(String(b.name || '')))[0] || null;
  return {
    columns, totals, topBranch, includedLines,
    expenseRows: [...expensesById.values()].sort((a, b) => String(a.account.code).localeCompare(String(b.account.code)))
  };
}

export function periodBounds(period, now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const format = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  if (period === 'today') return { from: format(now), to: format(now) };
  if (period === 'month') return { from: format(new Date(year, month, 1)), to: format(new Date(year, month + 1, 0)) };
  if (period === 'quarter') {
    const start = Math.floor(month / 3) * 3;
    return { from: format(new Date(year, start, 1)), to: format(new Date(year, start + 3, 0)) };
  }
  if (period === 'year') return { from: format(new Date(year, 0, 1)), to: format(new Date(year, 11, 31)) };
  throw new Error('INVALID_PERIOD');
}

export function branchReportCsv(rows) {
  return '\uFEFF' + rows.map((row) => row.map((value) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(',')).join('\r\n');
}
