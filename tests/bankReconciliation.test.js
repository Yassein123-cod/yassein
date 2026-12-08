import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignRowKeys,
  buildManualMatch,
  commissionTotalCents,
  convertStatementRows,
  detectHeaderRow,
  detectMapping,
  matchTransactions,
  parseAmountCents,
  parseStatementDate,
  readStatementGrid,
  toReconciliationItems
} from '../src/services/bankReconciliationEngine.js';

const bankRow = (id, date, cents, description = '') => ({ id, date, cents, description, key: `${id}` });
const sysLine = (id, date, cents) => ({ id, date, cents, entryNumber: `JE-${id}`, description: '' });

test('amounts are read from Arabic digits, separators and sign styles', () => {
  assert.equal(parseAmountCents('1,234.50'), 123450);
  assert.equal(parseAmountCents('١٬٢٣٤٫٥٠'), 123450);
  assert.equal(parseAmountCents('1.234,50'), 123450);
  assert.equal(parseAmountCents('12,5'), 1250);
  assert.equal(parseAmountCents('1,234'), 123400);
  assert.equal(parseAmountCents('(250.00)'), -25000);
  assert.equal(parseAmountCents('100.00-'), -10000);
  assert.equal(parseAmountCents('100 DR'), -10000);
  assert.equal(parseAmountCents('SAR 99.9'), 9990);
  assert.equal(parseAmountCents(''), undefined);
  assert.equal(parseAmountCents('abc'), null);
  assert.equal(parseAmountCents(12.345), 1235);
});

test('dates accept ISO, day-first, Excel serials and month names', () => {
  assert.equal(parseStatementDate('2026-12-08'), '2026-12-08');
  assert.equal(parseStatementDate('08/12/2026'), '2026-12-08');
  assert.equal(parseStatementDate('٠٨/١٢/٢٠٢٦ 10:30'), '2026-12-08');
  assert.equal(parseStatementDate('12/25/2026'), '2026-12-25');
  assert.equal(parseStatementDate('8-Dec-2026'), '2026-12-08');
  assert.equal(parseStatementDate(46364), '2026-12-08');
  assert.equal(parseStatementDate(20261208), '2026-12-08');
  assert.equal(parseStatementDate('31/02/2026'), null);
  assert.equal(parseStatementDate('not a date'), null);
});

test('header row and columns are detected for Arabic and English statements', () => {
  const grid = [
    ['كشف حساب', '', '', ''],
    ['التاريخ', 'البيان', 'مدين', 'دائن', 'الرصيد'],
    ['08/12/2026', 'ايداع مدى', '', '985.00', '5000']
  ];
  const headerIndex = detectHeaderRow(grid);
  assert.equal(headerIndex, 1);
  assert.deepEqual(detectMapping(grid[headerIndex]), { date: 0, description: 1, amount: -1, credit: 3, debit: 2, mode: 'split' });
  assert.equal(detectMapping(['Date', 'Details', 'Amount']).mode, 'net');
});

test('rows are converted to signed cents, with reverse direction and bad rows reported', () => {
  const grid = [
    ['Date', 'Details', 'Debit', 'Credit'],
    ['2026-12-01', 'POS settlement', '', '985.00'],
    ['2026-12-02', 'Rent', '500.00', ''],
    ['', 'Opening balance', '', ''],
    ['bad', 'x', '', '10'],
    ['2026-12-03', 'Zero', '0', '']
  ];
  const mapping = detectMapping(grid[0]);
  const { rows, errors, ignored } = convertStatementRows(grid, { headerRowIndex: 0, mapping });
  assert.deepEqual(rows.map((row) => [row.date, row.cents]), [['2026-12-01', 98500], ['2026-12-02', -50000]]);
  assert.deepEqual(errors, [{ rowNumber: 5, reason: 'date' }]);
  assert.equal(ignored, 2);
  const reversed = convertStatementRows(grid, { headerRowIndex: 0, mapping, reverse: true });
  assert.deepEqual(reversed.rows.map((row) => row.cents), [-98500, 50000]);
});

test('identical statement rows get distinct, stable keys', () => {
  const keys = assignRowKeys([bankRow('a', '2026-12-01', 100, ' Same '), bankRow('b', '2026-12-01', 100, 'same')]).map((row) => row.key);
  assert.equal(new Set(keys).size, 2);
  assert.equal(keys[0], '2026-12-01|100|same|1');
});

test('exact matches use amount and a +/-3 day window', () => {
  const result = matchTransactions(
    [bankRow('b1', '2026-12-05', 10000), bankRow('b2', '2026-12-10', 7500)],
    [sysLine('s1', '2026-12-02', 10000), sysLine('s2', '2026-12-05', 7500)],
    { periodFrom: '2026-12-01', periodTo: '2026-12-31' }
  );
  assert.deepEqual(result.matches.map((m) => [m.bank.id, m.system.id, m.kind, m.dayDiff]), [['b1', 's1', 'matched', 3]]);
  assert.deepEqual(result.bankOnly.map((row) => row.id), ['b2']);
  assert.deepEqual(result.systemOnly.map((line) => line.id), ['s2']);
});

test('the closest date wins and each movement is matched only once', () => {
  const result = matchTransactions(
    [bankRow('b1', '2026-12-05', 5000), bankRow('b2', '2026-12-06', 5000)],
    [sysLine('s1', '2026-12-06', 5000)]
  );
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].bank.id, 'b2');
  assert.deepEqual(result.bankOnly.map((row) => row.id), ['b1']);
});

test('a small shortfall on a deposit is a commission difference, not a match', () => {
  const result = matchTransactions(
    [bankRow('b1', '2026-12-04', 98500), bankRow('b2', '2026-12-04', 50000)],
    [sysLine('s1', '2026-12-03', 100000), sysLine('s2', '2026-12-03', 100000)],
    { maxCommissionPercent: 3 }
  );
  const commission = result.matches.find((m) => m.bank.id === 'b1');
  assert.equal(commission.kind, 'commission');
  assert.equal(commission.differenceCents, 1500);
  assert.equal(commissionTotalCents(result.matches), 1500);
  // 50% shortfall is far above the cap and stays unmatched
  assert.deepEqual(result.bankOnly.map((row) => row.id), ['b2']);
});

test('withdrawals never become commissions and extra deposits never match', () => {
  const result = matchTransactions(
    [bankRow('b1', '2026-12-04', -9900), bankRow('b2', '2026-12-04', 10100)],
    [sysLine('s1', '2026-12-04', -10000), sysLine('s2', '2026-12-04', 10000)]
  );
  assert.equal(result.matches.length, 0);
  assert.equal(result.bankOnly.length, 2);
  assert.equal(result.systemOnly.length, 2);
});

test('system lines in the padding window are not reported as pending', () => {
  const result = matchTransactions([], [sysLine('s1', '2026-11-30', 100)], { periodFrom: '2026-12-01', periodTo: '2026-12-31' });
  assert.equal(result.systemOnly.length, 0);
});

test('real xlsx and CSV files are read, keeping day-first text dates and Excel date serials', async () => {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.aoa_to_sheet([
    ['كشف حساب بنكي'],
    ['التاريخ', 'البيان', 'مدين', 'دائن'],
    [46364, 'ايداع نقاط بيع', '', 985],
    ['09/12/2026', 'رسوم', 15, '']
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Statement');
  const xlsx = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  const fromXlsx = await readStatementGrid(xlsx, 'statement.xlsx');
  const headerIndex = detectHeaderRow(fromXlsx.grid);
  const mapping = detectMapping(fromXlsx.grid[headerIndex]);
  const xlsxRows = convertStatementRows(fromXlsx.grid, { headerRowIndex: headerIndex, mapping }).rows;
  assert.deepEqual(xlsxRows.map((row) => [row.date, row.cents]), [['2026-12-08', 98500], ['2026-12-09', -1500]]);

  const csv = new TextEncoder().encode('\uFEFFDate;Details;Debit;Credit\n05/12/2026;POS deposit;;"1.234,50"\n');
  const fromCsv = await readStatementGrid(csv.buffer, 'statement.csv');
  const csvRows = convertStatementRows(fromCsv.grid, {
    headerRowIndex: detectHeaderRow(fromCsv.grid),
    mapping: detectMapping(fromCsv.grid[0])
  }).rows;
  assert.deepEqual(csvRows.map((row) => [row.date, row.cents]), [['2026-12-05', 123450]]);

  await assert.rejects(() => readStatementGrid(new TextEncoder().encode('').buffer, 'empty.csv'), /EMPTY_FILE/);
});

test('manual matching enforces direction, commission cap and exports API items', () => {
  const deposit = bankRow('b1', '2026-12-04', 98000);
  assert.equal(buildManualMatch(deposit, sysLine('s1', '2026-12-01', -98000)).reason, 'direction');
  assert.equal(buildManualMatch(deposit, sysLine('s1', '2026-12-01', 97000)).reason, 'exceeds');
  assert.equal(buildManualMatch(deposit, sysLine('s1', '2026-12-01', 200000)).reason, 'cap');
  assert.equal(buildManualMatch(deposit, sysLine('s1', '2026-12-01', 200000), { maxCommissionPercent: 60 }).match.kind, 'commission');
  assert.equal(buildManualMatch(bankRow('w', '2026-12-04', -500), sysLine('s2', '2026-12-04', -600)).reason, 'withdrawal');

  const ok = buildManualMatch(deposit, sysLine('s1', '2026-12-10', 98000));
  assert.equal(ok.match.kind, 'matched');
  assert.equal(ok.match.dayDiff, 6);
  assert.deepEqual(toReconciliationItems([ok.match]), [{
    journal_line_id: 's1', bank_row_key: 'b1', bank_date: '2026-12-04', bank_description: '', bank_amount: 980, match_type: 'manual'
  }]);
});
