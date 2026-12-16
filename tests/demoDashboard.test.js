import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoDashboard, createDemoReports, demoRound } from '../src/utils/demoDashboard.js';

for (const [market, rate, currency] of [['SA', 0.15, 'SAR'], ['EG', 0.14, 'EGP']]) {
  test(`demo figures remain consistent for ${market}`, () => {
    const data = createDemoDashboard(market, new Date(2026, 0, 20));
    const sum = (items, key) => demoRound(items.reduce((total, item) => total + item[key], 0));
    assert.equal(data.taxRate, rate);
    assert.equal(data.currency, currency);
    assert.equal(data.invoices.length, 6);
    for (const invoice of data.invoices) {
      assert.ok(invoice.items.length >= 2 && invoice.items.length <= 3);
      const subtotal = demoRound(invoice.items.reduce((sum, item) => sum + item.quantity * item.price, 0));
      const tax = demoRound(invoice.items.reduce((sum, item) => sum + demoRound(item.quantity * item.price * rate), 0));
      assert.equal(subtotal, invoice.subtotal);
      assert.equal(tax, invoice.tax);
      assert.equal(demoRound(subtotal + tax), invoice.total);
    }
    assert.equal(sum(data.invoices, 'subtotal'), data.current.revenue);
    assert.equal(sum(data.invoices, 'tax'), data.outputTax);
    assert.equal(sum(data.invoices, 'total'), data.sales);
    assert.equal(sum(data.branches, 'revenue'), data.current.revenue);
    assert.equal(sum(data.payments, 'value'), data.current.revenue);
    assert.equal(sum(data.services, 'revenue'), data.current.revenue);
    assert.ok(data.services[0].revenue >= data.services[1].revenue);
    assert.equal(data.current.profit, data.current.revenue - data.current.expenses);
    assert.equal(data.taxDue, demoRound(data.outputTax - data.inputTax));
    const reports = createDemoReports(data, market);
    assert.deepEqual(reports.map(({ id }) => id), ['income', 'vat', 'trial', 'branches', 'expenses', 'cashflow']);
    assert.equal(reports[0].highlights[1].text, '66.8%');
    assert.equal(reports[0].rows[2].percentage, 66.8);
    assert.equal(sum(reports[4].rows, 'value'), data.current.expenses);
    const trial = reports[2].rows;
    assert.equal(sum(trial.slice(0, 4), 'value'), data.sales);
    assert.equal(sum(trial.slice(4), 'value'), data.sales);
    assert.equal(sum(reports[3].rows.slice(0, 3), 'value'), data.current.revenue);
    assert.equal(sum(reports[3].rows.slice(3), 'value'), data.current.revenue);
    const cashflow = reports[5].rows;
    assert.equal(demoRound(cashflow[0].value - cashflow[1].value), cashflow[4].value);
    assert.equal(demoRound(cashflow[2].value + cashflow[3].value), cashflow[4].value);
    assert.equal(data.growth.revenue.toFixed(1), '18.4');
    assert.deepEqual(data.months.map(({ date }) => [date.getFullYear(), date.getMonth()]), [
      [2025, 7], [2025, 8], [2025, 9], [2025, 10], [2025, 11], [2026, 0]
    ]);
  });
}

test('demo rejects unsupported markets', () => {
  assert.throws(() => createDemoDashboard('OTHER', new Date()), /Unsupported demo market/);
});
