import { supabase } from '../lib/supabase';

function createVoucherDetails({
  type,
  journalEntry,
  branch,
  amount,
  paymentAccount,
  counterparty,
  description,
  vatAmount = 0
}) {
  return {
    type,
    voucherNumber: journalEntry.entry_number,
    entryDate: journalEntry.entry_date,
    branchName: branch.name,
    amount,
    paymentAccount,
    counterparty,
    description,
    vatAmount
  };
}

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
  taxRate,
  description,
  entryDate,
  attachmentUrl = null,
  vendorName = '',
  vendorInvoiceNumber = ''
}) {
  const rawAmount = Number(Number(amount).toFixed(2));
  if (!Number.isFinite(Number(taxRate)) || Number(taxRate) < 0 || Number(taxRate) > 100) {
    throw new Error('نسبة الضريبة غير صالحة');
  }
  if (rawAmount <= 0) {
    throw new Error('يجب أن يكون مبلغ المصروف أكبر من صفر');
  }

  let netExpense = rawAmount;
  let vatAmount = 0;

  if (hasVat) {
    netExpense = Number((rawAmount / (1 + Number(taxRate) / 100)).toFixed(2));
    vatAmount = Number((rawAmount - netExpense).toFixed(2));
  }

  // جلب الحسابات المطلوبة للتحقق وجلب حساب الضريبة 2101
  const { data: orgAccounts, error: accErr } = await supabase
    .from('accounts')
    .select('id, code, name_ar')
    .eq('org_id', orgId)
    .eq('is_active', true)
    .eq('is_group', false);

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
        status: 'posted',
        // Only sent when used, so the voucher keeps working before the attachment migration is applied.
        ...(attachmentUrl ? { attachment_url: attachmentUrl } : {}),
        ...(String(vendorName).trim() ? { vendor_name: String(vendorName).trim().slice(0, 120) } : {}),
        ...(String(vendorInvoiceNumber).trim() ? { vendor_invoice_number: String(vendorInvoiceNumber).trim().slice(0, 60) } : {})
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
      memo: `ضريبة مدخلات ${taxRate}% - ${entryNumber}`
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
    paymentAccountName: `${paymentAccount.code} - ${paymentAccount.name_ar}`,
    voucher: createVoucherDetails({
      type: 'expense',
      journalEntry,
      branch,
      amount: rawAmount,
      paymentAccount: `${paymentAccount.code} - ${paymentAccount.name_ar}`,
      counterparty: `${expenseAccount.code} - ${expenseAccount.name_ar}`,
      description: description || expenseAccount.name_ar,
      vatAmount
    })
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
    .eq('org_id', orgId)
    .eq('is_active', true)
    .eq('is_group', false);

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
    amount: transferAmount,
    voucher: createVoucherDetails({
      type: 'transfer',
      journalEntry,
      branch,
      amount: transferAmount,
      paymentAccount: `${fromAcc.code} - ${fromAcc.name_ar}`,
      counterparty: `${toAcc.code} - ${toAcc.name_ar}`,
      description: notes || journalEntry.description
    })
  };
}

export async function listOrganizationVouchers(orgId) {
  const [entriesRes, accountsRes, branchesRes] = await Promise.all([
    supabase
      .from('journal_entries')
      .select('id, entry_number, entry_date, description, branch_id, reference_type')
      .eq('org_id', orgId)
      .eq('status', 'posted')
      .in('reference_type', ['payment_voucher', 'cash_transfer'])
      .order('entry_date', { ascending: false }),
    supabase.from('accounts').select('id, code, name_ar').eq('org_id', orgId),
    supabase.from('branches').select('id, name').eq('org_id', orgId)
  ]);

  if (entriesRes.error) throw entriesRes.error;
  if (accountsRes.error) throw accountsRes.error;
  if (branchesRes.error) throw branchesRes.error;

  const entries = entriesRes.data || [];
  if (!entries.length) return [];

  const linesRes = await supabase
    .from('journal_lines')
    .select('entry_id, account_id, debit, credit, memo')
    .in('entry_id', entries.map((entry) => entry.id));
  if (linesRes.error) throw linesRes.error;

  const accountsById = new Map((accountsRes.data || []).map((account) => [account.id, account]));
  const branchesById = new Map((branchesRes.data || []).map((branch) => [branch.id, branch]));
  const accountLabel = (accountId) => {
    const account = accountsById.get(accountId);
    return account ? `${account.code} - ${account.name_ar}` : 'غير محدد';
  };
  const linesByEntry = new Map();
  (linesRes.data || []).forEach((line) => {
    const lines = linesByEntry.get(line.entry_id) || [];
    lines.push(line);
    linesByEntry.set(line.entry_id, lines);
  });

  return entries.map((entry) => {
    const branchName = branchesById.get(entry.branch_id)?.name || 'الفرع الرئيسي';
    const lines = linesByEntry.get(entry.id) || [];
    if (entry.reference_type === 'payment_voucher') {
      const paymentLine = lines.find((line) => Number(line.credit) > 0);
      const vatLine = lines.find((line) => accountsById.get(line.account_id)?.code === '2101');
      const expenseLine = lines.find(
        (line) => Number(line.debit) > 0 && accountsById.get(line.account_id)?.code !== '2101'
      );
      return {
        type: 'expense',
        voucherNumber: entry.entry_number,
        entryDate: entry.entry_date,
        branchName,
        amount: Number(paymentLine?.credit || 0),
        paymentAccount: accountLabel(paymentLine?.account_id),
        counterparty: accountLabel(expenseLine?.account_id),
        description: expenseLine?.memo || entry.description,
        vatAmount: Number(vatLine?.debit || 0)
      };
    }

    const receivingLine = lines.find((line) => Number(line.debit) > 0);
    const sendingLine = lines.find((line) => Number(line.credit) > 0);
    return {
      type: 'transfer',
      voucherNumber: entry.entry_number,
      entryDate: entry.entry_date,
      branchName,
      amount: Number(receivingLine?.debit || sendingLine?.credit || 0),
      paymentAccount: accountLabel(sendingLine?.account_id),
      counterparty: accountLabel(receivingLine?.account_id),
      description: entry.description,
      vatAmount: 0
    };
  });
}