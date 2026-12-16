import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyWhatsAppSummary, dailySummaryLocalTime, formatWhatsAppSummaryMessage, formatWhatsAppTemplateParameter,
  isValidWhatsAppPhone, previousSummaryDate, scheduledSummaryDate
} from '../src/services/dailyWhatsAppSummaryCore.js';
import { fetchDailyWhatsAppSummary } from '../src/services/dailyWhatsAppSummaryData.js';

const branches = [{ id: 'a', name: 'الرياض' }, { id: 'b', name: 'جدة' }];
const accounts = [
  { id: 'revenue', code: '4101', account_type: 'revenue' },
  { id: 'expense', code: '5101', account_type: 'expense' },
  { id: 'cash', code: '1101', account_type: 'asset' },
  { id: 'tax', code: '2101', account_type: 'liability' }
];
const entries = [
  { id: 'sale1', branch_id: 'a', reference_type: 'invoice', reference_id: 'inv1' },
  { id: 'sale2', branch_id: 'b', reference_type: 'invoice', reference_id: 'inv2' },
  { id: 'cost', branch_id: 'a', reference_type: 'voucher' },
  { id: 'other-income', branch_id: 'a', reference_type: 'manual' }
];
const line = (entry, account_id, debit, credit) => ({
  account_id, debit, credit, journal_entries: { id: entry.id, branch_id: entry.branch_id, status: 'posted' }
});
const lines = [
  line(entries[0], 'cash', 115, 0), line(entries[0], 'revenue', 0, 100), line(entries[0], 'tax', 0, 15),
  line(entries[1], 'cash', 230, 0), line(entries[1], 'revenue', 0, 200), line(entries[1], 'tax', 0, 30),
  line(entries[2], 'expense', 35, 0), line(entries[2], 'cash', 0, 35),
  line(entries[3], 'cash', 25, 0), line(entries[3], 'revenue', 0, 25)
];
const invoices = [
  { id: 'inv1', branch_id: 'a', subtotal: 100, vat_amount: 15, total_amount: 115, payment_method: 'cash' },
  { id: 'inv2', branch_id: 'b', subtotal: 200, vat_amount: 30, total_amount: 230, payment_method: 'bnpl' }
];
const data = { date: '2025-01-02', branches, accounts, entries, lines, invoices };

test('summarizes posted invoice payments and ledger profit without counting invoice revenue twice', () => {
  const result = buildDailyWhatsAppSummary(data);
  assert.equal(result.totals.salesGross, 34500);
  assert.equal(result.totals.salesNet, 30000);
  assert.equal(result.totals.tax, 4500);
  assert.equal(result.totals.payments.cash, 11500);
  assert.equal(result.totals.payments.bnpl, 23000);
  assert.equal(result.totals.payments.transfer, 0);
  assert.equal(result.totals.revenue, 32500);
  assert.equal(result.totals.expenses, 3500);
  assert.equal(result.totals.profit, 29000);
  assert.equal(result.branches[0].profit, 9000);
  assert.equal(result.branches[1].profit, 20000);
  const english = formatWhatsAppSummaryMessage(result, { organizationName: 'Namat', currency: 'SAR', language: 'en' });
  assert.match(english, /Installments: 230\.00 SAR/);
  assert.match(english, /Accounting profit is not cash flow/);
  const arabic = formatWhatsAppSummaryMessage(result, { organizationName: 'نمط', currency: 'ر.س', language: 'ar' });
  assert.match(arabic, /الربح المحاسبي ليس تدفقاً نقدياً/);
  const template = formatWhatsAppTemplateParameter(result, { organizationName: 'Namat', currency: 'SAR', language: 'en' });
  assert.doesNotMatch(template, /[\n\t]/);
  assert.match(template, /الرياض/);
  assert.match(template, /جدة/);
  assert.match(template, /Organization total/);
  assert.ok(template.length < 32768);
});

test('shows unassigned branches and empty periods without inventing sales', () => {
  const empty = buildDailyWhatsAppSummary({ ...data, branches: [], entries: [], lines: [], invoices: [] });
  assert.equal(empty.totals.profit, 0);
  assert.deepEqual(empty.branches, []);
  const result = buildDailyWhatsAppSummary({ ...data, branches: [branches[0]] });
  assert.equal(result.branches.find((branch) => branch.id === '__unassigned__').salesGross, 23000);
});

test('rejects incomplete or inconsistent posted entries and missing invoices', () => {
  assert.throws(() => buildDailyWhatsAppSummary({ ...data, lines: lines.slice(1) }), /UNBALANCED_SUMMARY_ENTRY/);
  assert.throws(() => buildDailyWhatsAppSummary({ ...data, invoices: invoices.slice(1) }), /INVOICE_ENTRY_MISMATCH/);
  assert.throws(() => buildDailyWhatsAppSummary({ ...data, invoices: [{ ...invoices[0], subtotal: 99 }, invoices[1]] }), /INVOICE_ENTRY_AMOUNT_MISMATCH/);
  assert.throws(() => buildDailyWhatsAppSummary({ ...data, entries: [...entries, { ...entries[0], id: 'duplicate' }] }), /UNBALANCED_SUMMARY_ENTRY/);
});

test('uses Riyadh and Cairo local time and validates the previous day and mobile numbers', () => {
  const now = new Date('2025-01-01T21:30:00Z');
  assert.deepEqual(dailySummaryLocalTime('SA', now), { date: '2025-01-02', time: '00:30' });
  assert.deepEqual(dailySummaryLocalTime('EG', now), { date: '2025-01-01', time: '23:30' });
  assert.equal(previousSummaryDate('2024-03-01'), '2024-02-29');
  assert.equal(scheduledSummaryDate('SA', '00:00', new Date('2025-01-01T21:00:00Z')), '2025-01-01');
  assert.equal(scheduledSummaryDate('EG', '00:00', new Date('2025-04-24T22:00:00Z')), '2025-04-24');
  assert.equal(scheduledSummaryDate('EG', '00:00', new Date('2025-04-24T22:01:00Z')), null);
  assert.throws(() => previousSummaryDate('2024-02-30'), /INVALID_SUMMARY_DATE/);
  assert.throws(() => dailySummaryLocalTime('AE', now), /UNSUPPORTED_SUMMARY_COUNTRY/);
  assert.equal(isValidWhatsAppPhone('+966512345678'), true);
  assert.equal(isValidWhatsAppPhone('+201012345678'), true);
  assert.equal(isValidWhatsAppPhone('0512345678'), false);
  assert.equal(isValidWhatsAppPhone('+20121234'), false);
});

test('loads only the requested organization and posting date and propagates database errors', async () => {
  const date = data.date;
  const fixtures = {
    branches: branches.map((branch) => ({ ...branch, org_id: 'org' })),
    accounts: accounts.map((account) => ({ ...account, org_id: 'org' })),
    journal_entries: entries.map((entry) => ({ ...entry, org_id: 'org', status: 'posted', entry_date: date })),
    journal_lines: lines.map((item, index) => ({
      ...item, id: String(index).padStart(2, '0'),
      journal_entries: { ...item.journal_entries, org_id: 'org', entry_date: date }
    })),
    invoices: invoices.map((invoice) => ({ ...invoice, org_id: 'org' }))
  };
  fixtures.journal_entries.push({ id: 'outside', org_id: 'another-org', status: 'posted', entry_date: date });
  const makeClient = (failedTable) => ({
    from(table) {
      const filters = [];
      return {
        select() { return this; },
        eq(field, value) { filters.push((row) => field.split('.').reduce((result, part) => result?.[part], row) === value); return this; },
        in(field, values) { filters.push((row) => values.includes(row[field])); return this; },
        order() { return this; },
        async range(start, end) {
          if (table === failedTable) return { error: new Error('DATABASE_ERROR') };
          return { data: fixtures[table].filter((row) => filters.every((filter) => filter(row))).slice(start, end + 1), error: null };
        }
      };
    }
  });
  const summary = await fetchDailyWhatsAppSummary(makeClient(), 'org', date);
  assert.equal(summary.totals.salesGross, 34500);
  assert.equal(summary.totals.profit, 29000);
  await assert.rejects(fetchDailyWhatsAppSummary(makeClient('journal_lines'), 'org', date), /DATABASE_ERROR/);
});
