import { supabase } from '../lib/supabase';

function amountToCents(value, label) {
  const amount = value === '' || value === null || value === undefined ? 0 : Number(value);
  if (!Number.isFinite(amount) || amount < 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7) {
    throw new Error(`${label}: أدخل مبلغاً صحيحاً بدقتين عشريتين كحد أقصى.`);
  }
  return Math.round(amount * 100);
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function removeDraftEntry(entryId, orgId) {
  const [linesResult, entryResult] = await Promise.all([
    supabase.from('journal_lines').delete().eq('entry_id', entryId),
    supabase.from('journal_entries').delete().eq('id', entryId).eq('org_id', orgId)
  ]);
  return [linesResult.error, entryResult.error].filter(Boolean);
}

export async function createManualJournalEntry({
  orgId,
  branchId,
  entryDate,
  description,
  lines
}) {
  const cleanDescription = description.trim();
  if (!cleanDescription) throw new Error('أدخل بيان القيد.');
  if (!isValidDate(entryDate)) throw new Error('اختر تاريخاً صحيحاً للقيد.');
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('يجب أن يحتوي القيد على سطرين على الأقل.');
  }

  const normalizedLines = lines.map((line, index) => {
    if (!line.accountId) throw new Error(`اختر حساباً للسطر ${index + 1}.`);
    const debitCents = amountToCents(line.debit, `مدين السطر ${index + 1}`);
    const creditCents = amountToCents(line.credit, `دائن السطر ${index + 1}`);
    if ((debitCents > 0) === (creditCents > 0)) {
      throw new Error(`يجب إدخال مبلغ مدين أو دائن واحد فقط في السطر ${index + 1}.`);
    }
    return { accountId: line.accountId, debitCents, creditCents };
  });

  const totalDebitCents = normalizedLines.reduce((sum, line) => sum + line.debitCents, 0);
  const totalCreditCents = normalizedLines.reduce((sum, line) => sum + line.creditCents, 0);
  if (totalDebitCents === 0 || totalDebitCents !== totalCreditCents) {
    throw new Error('إجمالي المدين يجب أن يساوي إجمالي الدائن تماماً.');
  }

  const accountIds = [...new Set(normalizedLines.map((line) => line.accountId))];
  const [branchResult, accountsResult] = await Promise.all([
    supabase
      .from('branches')
      .select('id')
      .eq('org_id', orgId)
      .eq('id', branchId)
      .maybeSingle(),
    supabase
      .from('accounts')
      .select('id')
      .eq('org_id', orgId)
      .in('id', accountIds)
  ]);

  if (branchResult.error) throw branchResult.error;
  if (accountsResult.error) throw accountsResult.error;
  if (!branchResult.data) throw new Error('الفرع المحدد لا يتبع هذه المنشأة.');
  const ownedAccounts = new Set((accountsResult.data || []).map((account) => account.id));
  if (accountIds.some((accountId) => !ownedAccounts.has(accountId))) {
    throw new Error('يتضمن القيد حساباً لا يتبع هذه المنشأة.');
  }

  const entryNumber = `MJE-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const { data: draftEntry, error: entryError } = await supabase
    .from('journal_entries')
    .insert([{
      org_id: orgId,
      branch_id: branchId,
      entry_number: entryNumber,
      entry_date: entryDate,
      description: cleanDescription,
      reference_type: 'manual',
      status: 'draft'
    }])
    .select()
    .single();

  if (entryError) throw entryError;

  const journalLines = normalizedLines.map((line) => ({
    entry_id: draftEntry.id,
    account_id: line.accountId,
    debit: line.debitCents / 100,
    credit: line.creditCents / 100,
    memo: cleanDescription
  }));
  const { error: linesError } = await supabase.from('journal_lines').insert(journalLines);

  if (linesError) {
    const cleanupErrors = await removeDraftEntry(draftEntry.id, orgId);
    if (cleanupErrors.length) {
      throw new Error(
        `تعذر حفظ أسطر القيد: ${linesError.message}. وتعذر تنظيف المسودة: ${cleanupErrors
          .map((error) => error.message)
          .join('؛ ')}`
      );
    }
    throw linesError;
  }

  const { data: postedEntry, error: postError } = await supabase
    .from('journal_entries')
    .update({ status: 'posted' })
    .eq('id', draftEntry.id)
    .eq('org_id', orgId)
    .eq('status', 'draft')
    .select()
    .single();

  if (postError) {
    const cleanupErrors = await removeDraftEntry(draftEntry.id, orgId);
    if (cleanupErrors.length) {
      throw new Error(
        `تعذر ترحيل القيد: ${postError.message}. وتعذر تنظيف المسودة: ${cleanupErrors
          .map((error) => error.message)
          .join('؛ ')}`
      );
    }
    throw postError;
  }

  return {
    journalEntry: postedEntry,
    totalDebit: totalDebitCents / 100,
    totalCredit: totalCreditCents / 100
  };
}
