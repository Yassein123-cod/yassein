import test from 'node:test';
import assert from 'node:assert/strict';
import { branchReportCsv, buildBranchProfitLoss, periodBounds, UNASSIGNED_BRANCH } from '../src/services/branchProfitLoss.js';

const branches = [{ id: 'a', name: 'Riyadh' }, { id: 'b', name: 'Jeddah' }];
const accounts = [
  { id: 'r', code: '4101', account_type: 'revenue' },
  { id: 'root', code: '5', account_type: 'expense' },
  { id: 'salaries', code: '5101', name_ar: 'رواتب', account_type: 'expense', parent_id: 'root' },
  { id: 'staff', code: '510101', account_type: 'expense', parent_id: 'salaries' },
  { id: 'other', code: '5201', account_type: 'expense', parent_id: 'root' },
  { id: 'vat', code: '2101', account_type: 'liability' }
];
const line = (account_id, branch_id, debit, credit, status = 'posted') => ({
  account_id, debit, credit, journal_entries: { status, branch_id }
});
const lines = [
  line('r', 'a', 0, '100.10'),
  line('r', 'a', '5.10', 0),
  line('staff', 'a', '40.00', 0),
  line('staff', 'a', 0, '2.25'),
  line('r', 'b', 0, 40),
  line('other', 'b', 50, 0),
  line('r', null, 0, 10),
  line('other', 'deleted', 3, 0),
  line('vat', 'a', 0, 15),
  line('r', 'a', 0, 1000, 'draft')
];

test('aggregates posted net movements by branch and expense parent without VAT or drafts', () => {
  const result = buildBranchProfitLoss({ branches, accounts, lines });
  assert.deepEqual(result.columns.map(({ id, revenue, expenses, profit }) => ({ id, revenue, expenses, profit })), [
    { id: 'a', revenue: 9500, expenses: 3775, profit: 5725 },
    { id: 'b', revenue: 4000, expenses: 5000, profit: -1000 },
    { id: UNASSIGNED_BRANCH, revenue: 1000, expenses: 300, profit: 700 }
  ]);
  assert.deepEqual(result.totals, { revenue: 14500, expenses: 9075, profit: 5425 });
  assert.equal(result.topBranch.id, 'a');
  assert.equal(result.expenseRows.find((row) => row.account.id === 'salaries').amounts.a, 3775);
  assert.equal(result.expenseRows.find((row) => row.account.id === 'other').amounts[UNASSIGNED_BRANCH], 300);
});

test('selected branches exclude unassigned amounts and report losses accurately', () => {
  const result = buildBranchProfitLoss({ branches, accounts, lines, selectedIds: ['b'] });
  assert.deepEqual(result.totals, { revenue: 4000, expenses: 5000, profit: -1000 });
  assert.equal(result.topBranch, null);
  assert.deepEqual(result.columns.map((branch) => branch.id), ['b']);
});

test('empty data and invalid journal references are explicit', () => {
  const empty = buildBranchProfitLoss({ branches: [], accounts, lines: [] });
  assert.equal(empty.includedLines, 0);
  assert.deepEqual(empty.columns, []);
  assert.throws(() => buildBranchProfitLoss({ branches, accounts, lines: [line('missing', 'a', 1, 0)] }), /UNKNOWN_JOURNAL_ACCOUNT/);
  assert.throws(() => buildBranchProfitLoss({ branches, accounts, lines: [line('r', 'a', 'bad', 0)] }), /INVALID_JOURNAL_AMOUNT/);
});

test('calendar periods include correct boundaries including leap years', () => {
  const date = new Date(2024, 1, 29, 12);
  assert.deepEqual(periodBounds('today', date), { from: '2024-02-29', to: '2024-02-29' });
  assert.deepEqual(periodBounds('month', date), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(periodBounds('quarter', date), { from: '2024-01-01', to: '2024-03-31' });
  assert.deepEqual(periodBounds('year', date), { from: '2024-01-01', to: '2024-12-31' });
});

test('CSV uses a BOM, escapes cells and neutralizes spreadsheet formulas', () => {
  const csv = branchReportCsv([['فرع, جدة', '=1+1', ' "quoted"', -12.5], [' @cmd', 'سليم']]);
  assert.equal(csv, '\uFEFF"فرع, جدة","\'=1+1"," ""quoted""","-12.5"\r\n"\' @cmd","سليم"');
});
