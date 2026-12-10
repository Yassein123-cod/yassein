import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalAssistantIntent, normalizeArabic } from '../src/services/namatAssistantParser.js';

test('customer and supplier requests are understood across dialects, with name and phone extracted', () => {
  const customer = parseLocalAssistantIntent('ضيف عميل اسمه احمد رقمه 0501234567');
  assert.equal(customer.type, 'add-customer');
  assert.equal(customer.name, 'احمد');
  assert.equal(customer.phone, '0501234567');

  const egyptianSupplier = parseLocalAssistantIntent('عايز اضيف مورد شركة النور رقمه 0112223344');
  assert.equal(egyptianSupplier.type, 'add-supplier');
  assert.equal(egyptianSupplier.name, 'شركة النور');
  assert.equal(egyptianSupplier.phone, '0112223344');

  const gulfSupplier = parseLocalAssistantIntent('ابي ضيف مورد بدون رقم');
  assert.equal(gulfSupplier.type, 'add-supplier');
  assert.equal(gulfSupplier.phone, '');
});

test('plural "customers/suppliers" (with hamza) still resolves to screen navigation after normalization', () => {
  // normalizeArabic strips the trailing hamza (عملاء -> عملا); the screen-navigation
  // matcher must be checked against the same normalized form or it silently fails.
  assert.equal(normalizeArabic('العملاء'), 'العملا');

  assert.deepEqual(parseLocalAssistantIntent('افتح العملاء'), { type: 'screen-navigation', target: 'customers' });
  assert.deepEqual(parseLocalAssistantIntent('افتح الموردين'), { type: 'screen-navigation', target: 'suppliers' });
  assert.deepEqual(parseLocalAssistantIntent('افتح المستودعات'), { type: 'screen-navigation', target: 'warehouses' });
  assert.deepEqual(parseLocalAssistantIntent('افتح فواتير مشتريات'), { type: 'screen-navigation', target: 'purchases' });
});

test('a credit sale "to the customer" is still classified correctly after the hamza fix', () => {
  const sale = parseLocalAssistantIntent('بيع 100 ريال للعميل اجل');
  assert.equal(sale.type, 'add-sale');
  assert.equal(sale.paymentMethod, 'customer');
});

test('journal entry navigation opens the creation form when the user wants to add one, the register otherwise', () => {
  assert.deepEqual(parseLocalAssistantIntent('سجل قيد جديد'), { type: 'screen-navigation', target: 'newJournal' });
  assert.deepEqual(parseLocalAssistantIntent('افتح القيود اليومية'), { type: 'screen-navigation', target: 'journal' });
});
