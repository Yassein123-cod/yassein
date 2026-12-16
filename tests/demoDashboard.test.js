import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoDashboard, demoRound } from '../src/utils/demoDashboard.js';

for (const [market, rate, currency] of [['SA', 0.15, 'SAR'], ['EG', 0.14, 'EGP']]) {
  test(`demo figures remain consistent for ${market}`, () => {
    const data = createDemoDashboard(market, new Date(2026, 0, 20));
    const sum = (items, key) => demoRound(items.reduce((total, item) => total + item[key], 0));
    assert.equal(data.taxRate, rate);
    assert.equal(data.currency, currency);
    assert.equal(data.invoices.length, 6);
    assert.equal(sum(data.invoices, 'subtotal'), data.current.revenue);
    assert.equal(sum(data.invoices, 'tax'), data.outputTax);
    assert.equal(sum(data.invoices, 'total'), data.sales);
    assert.equal(sum(data.branches, 'revenue'), data.current.revenue);
    assert.equal(sum(data.payments, 'value'), data.current.revenue);
    assert.equal(sum(data.services, 'revenue'), data.current.revenue);
    assert.ok(data.services[0].revenue >= data.services[1].revenue);
    assert.equal(data.current.profit, data.current.revenue - data.current.expenses);
    assert.equal(data.taxDue, demoRound(data.outputTax - data.inputTax));
    assert.equal(data.growth.revenue.toFixed(1), '18.4');
    assert.deepEqual(data.months.map(({ date }) => [date.getFullYear(), date.getMonth()]), [
      [2025, 7], [2025, 8], [2025, 9], [2025, 10], [2025, 11], [2026, 0]
    ]);
  });
}

test('demo rejects unsupported markets', () => {
  assert.throws(() => createDemoDashboard('OTHER', new Date()), /Unsupported demo market/);
});
