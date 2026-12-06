import { supabase } from '../lib/supabase';

/**
 * إصدار فاتورة مبيعات وتوليد القيد المحاسبي المزدوج لها تلقائياً
 */
export async function createPosInvoiceAndEntry({
  orgId,
  org,
  branch,
  items,
  paymentMethod, // 'cash' | 'card' | 'bnpl'
  taxIncluded = true
}) {
  // 1. حساب المبالغ (صافي، ضريبة 15%، إجمالي)
  const rawTotal = items.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);

  let subtotal = 0;
  let vatAmount = 0;
  let totalAmount = 0;

  if (taxIncluded) {
    totalAmount = Number(rawTotal.toFixed(2));
    subtotal = Number((totalAmount / 1.15).toFixed(2));
    vatAmount = Number((totalAmount - subtotal).toFixed(2));
  } else {
    subtotal = Number(rawTotal.toFixed(2));
    vatAmount = Number((subtotal * 0.15).toFixed(2));
    totalAmount = Number((subtotal + vatAmount).toFixed(2));
  }

  // 2. جلب الحسابات المطلوبة للقيد من شجرة المنشأة
  const { data: orgAccounts, error: accErr } = await supabase
    .from('accounts')
    .select('id, code, name_ar, account_type')
    .eq('org_id', orgId);

  if (accErr || !orgAccounts) {
    throw new Error('تعذر قراءة دليل حسابات المنشأة');
  }

  // تحديد الحساب المدين (حسب وسيلة الدفع والفرع)
  let debitAccount = null;
  if (paymentMethod === 'cash') {
    debitAccount =
      orgAccounts.find((a) => a.id === branch.cash_account_id) ||
      orgAccounts.find((a) => a.code === '110101');
  } else if (paymentMethod === 'card') {
    debitAccount = orgAccounts.find((a) => a.code === '1102');
  } else if (paymentMethod === 'bnpl') {
    debitAccount = orgAccounts.find((a) => a.code === '1103');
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
  const zatcaUuid = crypto.randomUUID();
  const issuedAt = new Date().toISOString();
  const vatNumber = org.vat_number || org.vat_registration_number || org.tax_number || '';
  const invoiceItems = items.map(({ name, price, qty }) => ({ name, price, qty }));
  const tlvBytes = [];
  [org.name, vatNumber, issuedAt, totalAmount.toFixed(2), vatAmount.toFixed(2)].forEach(
    (value, index) => {
      const valueBytes = new TextEncoder().encode(String(value));
      if (valueBytes.length > 255) {
        throw new Error('تعذر إنشاء رمز QR: طول إحدى بيانات الفاتورة يتجاوز الحد المسموح');
      }
      tlvBytes.push(index + 1, valueBytes.length, ...valueBytes);
    }
  );
  const zatcaQr = btoa(String.fromCharCode(...tlvBytes));
  const itemsSummary = items.map((i) => `${i.name} (×${i.qty})`).join('، ');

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
        payment_status: 'paid',
        zatca_uuid: zatcaUuid,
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
      memo: `تحصيل فاتورة ${invoiceNumber} (${paymentMethod === 'cash' ? 'نقدي' : paymentMethod === 'card' ? 'شبكة' : 'تقسيط'})`
    },
    {
      entry_id: journalEntry.id,
      account_id: revenueAccount.id,
      debit: 0,
      credit: subtotal,
      memo: `إيراد مبيعات فاتورة ${invoiceNumber}`
    },
    {
      entry_id: journalEntry.id,
      account_id: vatAccount.id,
      debit: 0,
      credit: vatAmount,
      memo: `ضريبة القيمة المضافة 15% - فاتورة ${invoiceNumber}`
    }
  ];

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
