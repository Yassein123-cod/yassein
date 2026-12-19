import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ACCOUNTS, calculateAccountLedger } from '../src/services/accountLedger.js';

const accounts = [
  { id: 'a', code: '110', name_ar: 'Cash', account_type: 'asset' },
  { id: 'b', code: '210', name_ar: 'Payable', account_type: 'liability' }
];
const branches = [{ id: 'x', name: 'Riyadh' }, { id: 'y', name: 'Jeddah' }];
const entries = [
  { id: '1', entry_date: '2026-01-01', entry_number: 'J1', branch_id: 'x' },
  { id: '2', entry_date: '2026-02-01', entry_number: 'J2', branch_id: 'x' },
  { id: '3', entry_date: '2026-02-02', entry_number: 'J3', branch_id: 'y' }
];
const lines = [
  { id: '1a', entry_id: '1', account_id: 'a', debit: 100, credit: 0 },
  { id: '2a', entry_id: '2', account_id: 'a', debit: 0, credit: 30 },
  { id: '3a', entry_id: '3', account_id: 'a', debit: 50, credit: 0 },
  { id: '1b', entry_id: '1', account_id: 'b', debit: 0, credit: 100 },
  { id: '2b', entry_id: '2', account_id: 'b', debit: 30, credit: 0 }
];
const options = { accounts, entries, lines, branches, dateFrom: '2026-02-01', dateTo: '2026-02-28' };

test('statement opening, running and closing balances respect the selected branch and period', () => {
  const report = calculateAccountLedger({ ...options, accountId: 'a', branchId: 'x' });
  assert.equal(report.openingBalance, 100);
  assert.equal(report.closingBalance, 70);
  assert.deepEqual(report.rows.map((row) => [row.entryNumber, row.branchName, row.runningBalance]), [['J2', 'Riyadh', 70]]);
  const other = calculateAccountLedger({ ...options, accountId: 'a', branchId: 'y' });
  assert.equal(other.openingBalance, 0);
  assert.equal(other.closingBalance, 50);
});

test('ledger keeps separate running balances for debit- and credit-nature accounts', () => {
  const report = calculateAccountLedger({ ...options, accountId: ALL_ACCOUNTS, branchId: 'x' });
  assert.deepEqual(report.rows.map((row) => [row.accountCode, row.runningBalance]), [['110', 70], ['210', 70]]);
  assert.equal(report.openingBalance, null);
  assert.equal(report.totalDebit, 30);
  assert.equal(report.totalCredit, 30);
  assert.throws(() => calculateAccountLedger({ ...options, accountId: 'missing' }), /ACCOUNT_NOT_FOUND/);
});
