import { supabase } from '../lib/supabase';
import { calculatePosTotals } from './posCalculations.js';
import { organizationRegion } from '../config/regions.js';
import { createInvoiceQr, createZatcaPayload } from '../utils/invoiceQr.js';

/**
 * إصدار فاتورة مبيعات وتوليد القيد المحاسبي المزدوج لها تلقائياً
 */
export async function createPosInvoiceAndEntry({
  orgId,
  org,
  branch,
  items,
  paymentMethod, // 'cash' | 'card' | 'bnpl' | 'customer'
  debitAccountId = null
}) {
  const region = organizationRegion(org);
  const invoiceItems = items.map((item) => ({
    id: item.id,
    name: item.name_ar,
    price: Number(item.sale_price),
    qty: Number(item.qty),
    tax_rate: Number(item.tax_rate ?? region.tax_rate)
  }));
  const { subtotal, vatAmount, totalAmount } = calculatePosTotals(items, region.tax_rate);

  // 2. جلب الحسابات المطلوبة للقيد من شجرة المنشأة
  const { data: orgAccounts, error: accErr } = await supabase
    .from('accounts')
    .select('id, code, name_ar, account_type')
    .eq('org_id', orgId)
    .eq('is_active', true)
    .eq('is_group', false);

  if (accErr || !orgAccounts) {
    throw new Error('تعذر قراءة دليل حسابات المنشأة');
  }

  // تحديد الحساب المدين (حسب وسيلة الدفع والفرع)
  let debitAccount = debitAccountId
    ? orgAccounts.find((account) => account.id === debitAccountId && account.account_type === 'asset')
    : null;
  if (!debitAccount && paymentMethod === 'cash') {
    debitAccount =
      orgAccounts.find((a) => a.id === branch.cash_account_id) ||
      orgAccounts.find((a) => a.code === '110101');
  } else if (!debitAccount && paymentMethod === 'card') {
    debitAccount = orgAccounts.find((a) => a.code === '1102');
  } else if (!debitAccount && paymentMethod === 'bnpl') {
    debitAccount = orgAccounts.find((a) => a.code === '1103');
  } else if (!debitAccount && paymentMethod === 'customer') {
    debitAccount = orgAccounts.find(
      (account) => account.account_type === 'asset' &&
        /(?:ذمم\s*العملاء|حسابات\s*العملاء|عملاء)/i.test(account.name_ar || '')
    );
  }

  // تحديد حساب الإيرادات وحساب الضريبة (الطرف الدائن)
  const revenueAccount = orgAccounts.find(
    (a) => a.account_type === 'revenue' && a.code.length >= 4
  );
  const vatAccount = orgAccounts.find((a) => a.code === '2101');

  if (!debitAccount || !revenueAccount || !vatAccount) {
    throw new Error('بعض الحسابات الأساسية للقيد (الصندوق أو الإيرادات أو الضريبة) غير مكتملة');
  }

  // 3. توليد رقم فاتورة ورقم قيد تسلسلي
  const timestampSuffix = String(Date.now()).slice(-6);
  const invoiceNumber = `INV-${timestampSuffix}`;
  const entryNumber = `JE-${timestampSuffix}`;
  const issuedAt = new Date().toISOString();
  const vatNumber = org.vat_number || org.vat_registration_number || org.tax_number || '';
  const zatcaQr = region.country_code === 'SA'
    ? createZatcaPayload([org.name, vatNumber, issuedAt, totalAmount.toFixed(2), vatAmount.toFixed(2)])
    : null;
  const invoiceQr = zatcaQr || createInvoiceQr({
    invoiceNumber, organizationName: org.name, issuedAt,
    total: totalAmount.toFixed(2), tax: vatAmount.toFixed(2), currency: region.currency_code
  });
  const itemsSummary = invoiceItems.map((item) => `${item.name} (×${item.qty})`).join('، ');

  // 4. حفظ الفاتورة في جدول invoices
  const { data: invoice, error: invError } = await supabase
    .from('invoices')
    .insert([
      {
        org_id: orgId,
        branch_id: branch.id,
        invoice_number: invoiceNumber,
        invoice_type: 'simplified',
        subtotal,
        vat_amount: vatAmount,
        total_amount: totalAmount,
        payment_method: paymentMethod,
        payment_status: paymentMethod === 'customer' ? 'unpaid' : 'paid',
        country_code: region.country_code,
        currency_code: region.currency_code,
        currency_symbol: region.currency_symbol,
        invoice_qr: invoiceQr,
        zatca_uuid: region.country_code === 'SA' ? crypto.randomUUID() : null,
        zatca_qr: zatcaQr,
        items: invoiceItems
      }
    ])
    .select()
    .single();

  if (invError) throw invError;

  // 5. إنشاء رأس القيد المحاسبي في جدول journal_entries
  const today = new Date().toISOString().split('T')[0];
  const { data: journalEntry, error: jeError } = await supabase
    .from('journal_entries')
    .insert([
      {
        org_id: orgId,
        branch_id: branch.id,
        entry_number: entryNumber,
        entry_date: today,
        description: `إثبات مبيعات فاتورة رقم ${invoiceNumber} - ${branch.name} (${itemsSummary})`,
        reference_type: 'invoice',
        reference_id: invoice.id,
        status: 'posted'
      }
    ])
    .select()
    .single();

  if (jeError) throw jeError;

  // 6. إنشاء أطراف القيد المزدوج في جدول journal_lines
  const lines = [
    {
      entry_id: journalEntry.id,
      account_id: debitAccount.id,
      debit: totalAmount,
      credit: 0,
      memo: `فاتورة ${invoiceNumber} (${paymentMethod === 'cash' ? 'نقدي' : paymentMethod === 'card' ? 'شبكة' : paymentMethod === 'customer' ? 'آجل - ذمم العملاء' : 'تقسيط'})`
    },
    {
      entry_id: journalEntry.id,
      account_id: revenueAccount.id,
      debit: 0,
      credit: subtotal,
      memo: `إيراد مبيعات فاتورة ${invoiceNumber}`
    }
  ];
  if (vatAmount > 0) {
    lines.push({
      entry_id: journalEntry.id,
      account_id: vatAccount.id,
      debit: 0,
      credit: vatAmount,
      memo: `ضريبة القيمة المضافة - فاتورة ${invoiceNumber}`
    });
  }

  const { error: linesError } = await supabase.from('journal_lines').insert(lines);
  if (linesError) throw linesError;

  return {
    invoice,
    journalEntry,
    debitAccountName: `${debitAccount.code} - ${debitAccount.name_ar}`,
    receipt: {
      issuedAt,
      items: invoiceItems,
      organizationName: org.name,
      branchName: branch.name,
      vatNumber,
      paymentMethod
    }
  };
}
