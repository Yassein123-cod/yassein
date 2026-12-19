import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalAssistantIntent, normalizeArabic, selectAssistantIntent } from '../src/services/namatAssistantParser.js';

test('questions are answered or clarified rather than turned into service actions, even with an AI misclassification', () => {
  const accounting = parseLocalAssistantIntent('يعني اي محاسبة');
  assert.equal(accounting.type, 'knowledge');
  assert.match(accounting.reply, /تسجيل.*العمليات المالية/);
  for (const question of ['ما هي خدمة المساج؟', 'اشرح خدمة جديدة', 'وضح خدمة غامضة', 'كيف اضيف خدمة 150', 'ازاي اضيف خدمة 150', 'عايز اعرف إضافة خدمة 150', 'ليه 150', 'كم سعر الخدمة', 'الفرق بين خدمة وصنف', 'هل أسجل خدمة 150؟', 'خدمة عادية؟']) {
    const result = selectAssistantIntent(question, { type: 'add-item', itemName: 'service', salePrice: 150 });
    assert.notEqual(result.type, 'add-item', question);
    assert.notEqual(result.type, 'free-item-candidate', question);
  }
  assert.equal(parseLocalAssistantIntent('يعني اي شيء غير معروف').type, 'unknown-question');
  assert.equal(selectAssistantIntent('ما هو شيء غير معروف؟', { type: 'unknown' }).type, 'unknown-question');
  assert.equal(selectAssistantIntent('ما هو شيء غير معروف؟', { type: 'chat-reply', reply: 'توضيح' }).reply, 'توضيح');
});

test('item creation requires an explicit request or a short name with a price', () => {
  assert.deepEqual(parseLocalAssistantIntent('حمام مغربي 150'), { type: 'free-item-candidate', itemName: 'حمام مغربي', salePrice: 150 });
  assert.deepEqual(parseLocalAssistantIntent('حمام مغربي ١٥٠'), { type: 'free-item-candidate', itemName: 'حمام مغربي', salePrice: 150 });
  assert.deepEqual(parseLocalAssistantIntent('ضيف خدمة'), { type: 'add-item', itemName: '', salePrice: null, itemType: 'service' });
  assert.equal(parseLocalAssistantIntent('أضف خدمة مساج 150 ريال').type, 'add-item');
  assert.equal(parseLocalAssistantIntent('أضف مساج').type, 'free-item-candidate');
  for (const text of ['حمام مغربي', 'الخدمات المتاحة', 'مساعدة عامة']) {
    const result = selectAssistantIntent(text, { type: 'add-item', itemName: text, salePrice: null });
    assert.notEqual(result.type, 'add-item', text);
    assert.notEqual(result.type, 'free-item-candidate', text);
  }
});

test('accounting answers, system guides, live financial queries and expense entry remain distinct', () => {
  for (const question of ['ما هو القيد المزدوج', 'اشرح المدين والدائن', 'ما هو ميزان المراجعة', 'ما هي قائمة الدخل', 'ما هي الميزانية العمومية', 'كم ضريبة القيمة المضافة في السعودية', 'ما هي الزكاة', 'اشرح الفوترة الإلكترونية']) {
    assert.equal(parseLocalAssistantIntent(question).type, 'knowledge', question);
  }
  assert.match(parseLocalAssistantIntent('كم ضريبة القيمة المضافة في السعودية').reply, /15%/);
  assert.match(parseLocalAssistantIntent('ما هي الزكاة').reply, /2\.5%/);
  for (const question of ['كيف استخدم الفواتير؟', 'كيف اسجل المصروفات؟', 'كيف استخدم التقارير؟', 'اشرح التقارير', 'ازاي استخدم نقاط البيع؟']) {
    assert.equal(parseLocalAssistantIntent(question).type, 'guide', question);
  }
  assert.equal(parseLocalAssistantIntent('ما إجمالي الإيرادات والمصروفات؟').type, 'financial-query');
  assert.equal(parseLocalAssistantIntent('كم الإيرادات؟').type, 'financial-query');
  assert.equal(parseLocalAssistantIntent('سجل مصروف كهرباء 500 ريال').type, 'add-expense');
  assert.equal(parseLocalAssistantIntent('افتح قائمة الدخل').type, 'report-navigation');
  assert.deepEqual(parseLocalAssistantIntent('افتح التقارير'), { type: 'screen-navigation', target: 'reports' });
});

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
