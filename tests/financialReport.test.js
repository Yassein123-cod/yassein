import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFinancialReport, fetchFinancialReportPages } from '../src/services/financialReport.js';

test('report loading reads all pages and propagates errors', async () => {
  const source = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const rows = await fetchFinancialReportPages(() => ({
    range: async (start) => ({ data: source.slice(start, start + 2), error: null })
  }));
  assert.deepEqual(rows, source);
  await assert.rejects(fetchFinancialReportPages(() => ({
    range: async () => ({ error: new Error('permission denied') })
  })), /permission denied/);
});

test('financial report filters revenue, expenses, VAT and profit by journal branch', () => {
  const accounts = [
    { id: 'income', code: '4101', account_type: 'revenue' },
    { id: 'expense', code: '5101', account_type: 'expense' },
    { id: 'vat', code: '2101', account_type: 'liability' }
  ];
  const entries = [
    { id: 'a', branch_id: 'a', entry_date: '2026-01-01' },
    { id: 'b', branch_id: 'b', entry_date: '2026-01-02' },
    { id: 'unassigned', branch_id: null }
  ];
  const lines = [
    { entry_id: 'a', account_id: 'income', credit: 100 },
    { entry_id: 'a', account_id: 'expense', debit: 30 },
    { entry_id: 'a', account_id: 'vat', credit: 15 },
    { entry_id: 'b', account_id: 'income', credit: 200 },
    { entry_id: 'b', account_id: 'expense', debit: 50 },
    { entry_id: 'b', account_id: 'vat', credit: 30 },
    { entry_id: 'unassigned', account_id: 'income', credit: 10 },
    { entry_id: 'other', account_id: 'income', credit: 999 }
  ];
  const branch = calculateFinancialReport(accounts, entries, lines, 'a');
  assert.deepEqual(
    [branch.summary.totalRevenue, branch.summary.totalExpenses, branch.summary.totalVat, branch.summary.netProfit],
    [100, 30, 15, 70]
  );
  assert.deepEqual(branch.latestMovements.map((entry) => entry.id), ['a']);
  const all = calculateFinancialReport(accounts, entries, lines, '');
  assert.deepEqual(
    [all.summary.totalRevenue, all.summary.totalExpenses, all.summary.totalVat, all.summary.netProfit],
    [310, 80, 45, 230]
  );
  assert.equal(calculateFinancialReport(accounts, entries, lines, 'missing').summary.netProfit, 0);
});
