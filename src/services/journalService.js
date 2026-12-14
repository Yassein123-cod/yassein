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

export function createManualEntryNumber() {
  return `MJE-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
}

function prepareEntry({ branchId, entryDate, description, lines }) {
  const cleanDescription = description.trim();
  if (!cleanDescription) throw new Error('أدخل بيان القيد.');
  if (!branchId) throw new Error('اختر فرعاً للقيد.');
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
    return {
      accountId: line.accountId,
      debitCents,
      creditCents,
      memo: String(line.memo || cleanDescription).trim() || cleanDescription
    };
  });

  const totalDebitCents = normalizedLines.reduce((sum, line) => sum + line.debitCents, 0);
  const totalCreditCents = normalizedLines.reduce((sum, line) => sum + line.creditCents, 0);
  if (totalDebitCents === 0 || totalDebitCents !== totalCreditCents) {
    throw new Error('إجمالي المدين يجب أن يساوي إجمالي الدائن تماماً.');
  }

  return { cleanDescription, normalizedLines, totalDebitCents, totalCreditCents };
}

async function validateJournalReferences(orgId, branchId, normalizedLines) {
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
      .select('id, is_active, is_group')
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
  if ((accountsResult.data || []).some((account) => !account.is_active || account.is_group)) {
    throw new Error('تتضمن القيود حساباً غير نشط أو حساباً تجميعياً لا يقبل الترحيل.');
  }
}

function makeJournalLines(entryId, normalizedLines) {
  return normalizedLines.map((line) => ({
    entry_id: entryId,
    account_id: line.accountId,
    debit: line.debitCents / 100,
    credit: line.creditCents / 100,
    memo: line.memo
  }));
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
  lines,
  entryNumber,
  referenceType = 'manual'
}) {
  const prepared = prepareEntry({ branchId, entryDate, description, lines });
  const { cleanDescription, normalizedLines, totalDebitCents, totalCreditCents } = prepared;
  await validateJournalReferences(orgId, branchId, normalizedLines);

  const newEntryNumber = entryNumber || createManualEntryNumber();
  const { data: draftEntry, error: entryError } = await supabase
    .from('journal_entries')
    .insert([{
      org_id: orgId,
      branch_id: branchId,
      entry_number: newEntryNumber,
      entry_date: entryDate,
      description: cleanDescription,
      reference_type: referenceType,
      status: 'draft'
    }])
    .select()
    .single();

  if (entryError) throw entryError;

  const journalLines = makeJournalLines(draftEntry.id, normalizedLines);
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

export async function updateManualJournalEntry({
  orgId,
  entryId,
  branchId,
  entryDate,
  description,
  lines
}) {
  const prepared = prepareEntry({ branchId, entryDate, description, lines });
  const { cleanDescription, normalizedLines, totalDebitCents, totalCreditCents } = prepared;
  await validateJournalReferences(orgId, branchId, normalizedLines);

  const { data: originalEntry, error: entryReadError } = await supabase
    .from('journal_entries')
    .select('id, branch_id, entry_date, description, status, reference_type')
    .eq('id', entryId)
    .eq('org_id', orgId)
    .eq('reference_type', 'manual')
    .eq('status', 'posted')
    .maybeSingle();

  if (entryReadError) throw entryReadError;
  if (!originalEntry) throw new Error('القيد غير موجود أو لا يمكن تعديله.');

  const { data: originalLines, error: linesReadError } = await supabase
    .from('journal_lines')
    .select('account_id, debit, credit, memo')
    .eq('entry_id', entryId);

  if (linesReadError) throw linesReadError;
  if (!originalLines?.length) throw new Error('لا يمكن تعديل قيد بلا أسطر محفوظة.');

  const { data: draft, error: draftError } = await supabase
    .from('journal_entries')
    .update({ status: 'draft' })
    .eq('id', entryId)
    .eq('org_id', orgId)
    .eq('reference_type', 'manual')
    .eq('status', 'posted')
    .select('id')
    .maybeSingle();

  if (draftError) throw draftError;
  if (!draft) throw new Error('تغيرت حالة القيد؛ حدّث السجل ثم حاول مجدداً.');

  try {
    const { data: deletedLines, error: deleteError } = await supabase
      .from('journal_lines')
      .delete()
      .eq('entry_id', entryId)
      .select('id');
    if (deleteError) throw deleteError;
    if (deletedLines.length !== originalLines.length) {
      throw new Error('تعذر حذف جميع أسطر القيد الحالية بأمان.');
    }

    const { error: updateError } = await supabase
      .from('journal_entries')
      .update({
        branch_id: branchId,
        entry_date: entryDate,
        description: cleanDescription
      })
      .eq('id', entryId)
      .eq('org_id', orgId)
      .eq('status', 'draft')
      .select('id')
      .single();
    if (updateError) throw updateError;

    const { error: insertError } = await supabase
      .from('journal_lines')
      .insert(makeJournalLines(entryId, normalizedLines));
    if (insertError) throw insertError;

    const { data: postedEntry, error: postError } = await supabase
      .from('journal_entries')
      .update({ status: 'posted' })
      .eq('id', entryId)
      .eq('org_id', orgId)
      .eq('status', 'draft')
      .select()
      .single();
    if (postError) throw postError;

    return {
      journalEntry: postedEntry,
      totalDebit: totalDebitCents / 100,
      totalCredit: totalCreditCents / 100
    };
  } catch (error) {
    const rollbackErrors = [];
    const { data: currentLines, error: currentLinesError } = await supabase
      .from('journal_lines')
      .select('id')
      .eq('entry_id', entryId);

    if (currentLinesError) {
      rollbackErrors.push(currentLinesError);
    } else {
      const { data: clearedLines, error: clearError } = await supabase
        .from('journal_lines')
        .delete()
        .eq('entry_id', entryId)
        .select('id');
      if (clearError) {
        rollbackErrors.push(clearError);
      } else if (clearedLines.length !== currentLines.length) {
        rollbackErrors.push(new Error('تعذر حذف الأسطر المعدلة أثناء الاستعادة.'));
      } else {
        const { error: restoreLinesError } = await supabase
          .from('journal_lines')
          .insert(originalLines.map((line) => ({ ...line, entry_id: entryId })));
        if (restoreLinesError) rollbackErrors.push(restoreLinesError);
      }
    }

    const { error: restoreEntryError } = await supabase
      .from('journal_entries')
      .update({
        branch_id: originalEntry.branch_id,
        entry_date: originalEntry.entry_date,
        description: originalEntry.description,
        status: rollbackErrors.length ? 'draft' : 'posted'
      })
      .eq('id', entryId)
      .eq('org_id', orgId);
    if (restoreEntryError) rollbackErrors.push(restoreEntryError);

    if (rollbackErrors.length) {
      throw new Error(
        `تعذر حفظ التعديلات: ${error.message}. وتعذر استعادة القيد كاملاً: ${rollbackErrors
          .map((rollbackError) => rollbackError.message)
          .join('؛ ')}`
      );
    }
    throw error;
  }
}
