import { supabase } from '../lib/supabase';

/**
 * 1. إصدار سند صرف (مصروف تشغيلي) وتوليد قيده المزدوج تلقائياً
 */
export async function createExpenseVoucherAndEntry({
  orgId,
  branch,
  expenseAccountId,
  paymentAccountId,
  amount,
  hasVat = true,
  description,
  entryDate
}) {
  const rawAmount = Number(Number(amount).toFixed(2));
  if (rawAmount <= 0) {
    throw new Error('يجب أن يكون مبلغ المصروف أكبر من صفر');
  }

  let netExpense = rawAmount;
  let vatAmount = 0;

  if (hasVat) {
    netExpense = Number((rawAmount / 1.15).toFixed(2));
    vatAmount = Number((rawAmount - netExpense).toFixed(2));
  }

  // جلب الحسابات المطلوبة للتحقق وجلب حساب الضريبة 2101
  const { data: orgAccounts, error: accErr } = await supabase
    .from('accounts')
    .select('id, code, name_ar')
    .eq('org_id', orgId);

  if (accErr || !orgAccounts) {
    throw new Error('تعذر قراءة دليل حسابات المنشأة');
  }

  const expenseAccount = orgAccounts.find((a) => a.id === expenseAccountId);
  const paymentAccount = orgAccounts.find((a) => a.id === paymentAccountId);
  const vatAccount = orgAccounts.find((a) => a.code === '2101');

  if (!expenseAccount || !paymentAccount) {
    throw new Error('يرجى تحديد حساب المصروف وحساب الدفع بشكل صحيح');
  }
  if (hasVat && !vatAccount) {
    throw new Error('حساب ضريبة القيمة المضافة (2101) غير موجود في الدليل');
  }

  const timestampSuffix = String(Date.now()).slice(-6);
  const entryNumber = `PV-${timestampSuffix}`; // Payment Voucher
  const finalDate = entryDate || new Date().toISOString().split('T')[0];
  const fullDesc = `سند صرف: ${description || expenseAccount.name_ar} - ${branch.name}`;

  // 1. إنشاء رأس القيد
  const { data: journalEntry, error: jeError } = await supabase
    .from('journal_entries')
    .insert([
      {
        org_id: orgId,
        branch_id: branch.id,
        entry_number: entryNumber,
        entry_date: finalDate,
        description: fullDesc,
        reference_type: 'payment_voucher',
        status: 'posted'
      }
    ])
    .select()
    .single();

  if (jeError) throw jeError;

  // 2. أطراف القيد المزدوج
  const lines = [
    {
      entry_id: journalEntry.id,
      account_id: expenseAccount.id,
      debit: netExpense,
      credit: 0,
      memo: `${description || expenseAccount.name_ar} (${branch.name})`
    }
  ];

  if (hasVat && vatAmount > 0) {
    lines.push({
      entry_id: journalEntry.id,
      account_id: vatAccount.id,
      debit: vatAmount,
      credit: 0,
      memo: `ضريبة مدخلات 15% - ${entryNumber}`
    });
  }

  lines.push({
    entry_id: journalEntry.id,
    account_id: paymentAccount.id,
    debit: 0,
    credit: rawAmount,
    memo: `صرف نقدي/بنكي من ${paymentAccount.name_ar}`
  });

  const { error: linesError } = await supabase.from('journal_lines').insert(lines);
  if (linesError) throw linesError;

  return {
    journalEntry,
    netExpense,
    vatAmount,
    totalAmount: rawAmount,
    expenseAccountName: `${expenseAccount.code} - ${expenseAccount.name_ar}`,
    paymentAccountName: `${paymentAccount.code} - ${paymentAccount.name_ar}`
  };
}

/**
 * 2. تحويل نقدي / توريد كاش بين الصناديق والبنوك
 */
export async function createCashTransferEntry({
  orgId,
  branch,
  fromAccountId,
  toAccountId,
  amount,
  notes,
  entryDate
}) {
  const transferAmount = Number(Number(amount).toFixed(2));
  if (transferAmount <= 0) {
    throw new Error('يجب أن يكون مبلغ التحويل أكبر من صفر');
  }
  if (fromAccountId === toAccountId) {
    throw new Error('لا يمكن التحويل من وإلى نفس الحساب');
  }

  const { data: orgAccounts, error: accErr } = await supabase
    .from('accounts')
    .select('id, code, name_ar')
    .eq('org_id', orgId);

  if (accErr || !orgAccounts) {
    throw new Error('تعذر قراءة دليل الحسابات');
  }

  const fromAcc = orgAccounts.find((a) => a.id === fromAccountId);
  const toAcc = orgAccounts.find((a) => a.id === toAccountId);

  if (!fromAcc || !toAcc) {
    throw new Error('تعذر العثور على الحسابات المحددة للتحويل');
  }

  const timestampSuffix = String(Date.now()).slice(-6);
  const entryNumber = `TR-${timestampSuffix}`; // Cash Transfer
  const finalDate = entryDate || new Date().toISOString().split('T')[0];
  const desc = `تحويل نقدي من (${fromAcc.name_ar}) إلى (${toAcc.name_ar})${notes ? ` - ${notes}` : ''}`;

  const { data: journalEntry, error: jeError } = await supabase
    .from('journal_entries')
    .insert([
      {
        org_id: orgId,
        branch_id: branch.id,
        entry_number: entryNumber,
        entry_date: finalDate,
        description: desc,
        reference_type: 'cash_transfer',
        status: 'posted'
      }
    ])
    .select()
    .single();

  if (jeError) throw jeError;

  const lines = [
    {
      entry_id: journalEntry.id,
      account_id: toAcc.id,
      debit: transferAmount,
      credit: 0,
      memo: `إيداع / استلام تحويل من ${fromAcc.name_ar}`
    },
    {
      entry_id: journalEntry.id,
      account_id: fromAcc.id,
      debit: 0,
      credit: transferAmount,
      memo: `صرف / توريد تحويل إلى ${toAcc.name_ar}`
    }
  ];

  const { error: linesError } = await supabase.from('journal_lines').insert(lines);
  if (linesError) throw linesError;

  return {
    journalEntry,
    fromAccName: `${fromAcc.code} - ${fromAcc.name_ar}`,
    toAccName: `${toAcc.code} - ${toAcc.name_ar}`,
    amount: transferAmount
  };
}