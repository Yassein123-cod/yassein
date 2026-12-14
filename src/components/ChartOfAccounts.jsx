import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import {
  ACCOUNT_TYPES,
  buildAccountTree,
  defaultNormalBalance,
  filterAccountTree,
  generateAccountCode,
  getDescendantIds
} from '../services/accountTree';

const EMPTY_FORM = {
  code: '',
  name_ar: '',
  name_en: '',
  parent_id: '',
  account_type: 'asset',
  normal_balance: 'debit',
  is_group: false,
  is_active: true
};

const USAGE_REFERENCES = [
  { table: 'journal_lines', column: 'account_id', key: 'journalLines' },
  { table: 'accounts', column: 'parent_id', key: 'children' },
  { table: 'branches', column: 'cash_account_id', key: 'otherReferences' },
  { table: 'bank_reconciliation_items', column: 'bank_account_id', key: 'otherReferences' },
  { table: 'bank_reconciliations', column: 'bank_account_id', key: 'otherReferences' },
  { table: 'bank_reconciliations', column: 'expense_account_id', key: 'otherReferences' },
  { table: 'payroll_runs', column: 'payment_account_id', key: 'otherReferences' },
  { table: 'purchase_invoices', column: 'expense_account_id', key: 'otherReferences' },
  { table: 'purchase_invoices', column: 'payment_account_id', key: 'otherReferences' }
];

async function getAccountUsage(accountId) {
  const results = await Promise.all(USAGE_REFERENCES.map(({ table, column }) =>
    supabase.from(table).select('id', { count: 'exact', head: true }).eq(column, accountId)
  ));
  const failedResult = results.find((result) => result.error);
  if (failedResult) throw failedResult.error;

  return results.reduce((usage, result, index) => {
    const key = USAGE_REFERENCES[index].key;
    usage[key] += result.count || 0;
    return usage;
  }, { journalLines: 0, children: 0, otherReferences: 0 });
}

function isUsed(usage) {
  return usage.journalLines > 0 || usage.children > 0 || usage.otherReferences > 0;
}

export default function ChartOfAccounts({
  org,
  accounts,
  loading,
  error,
  onAccountsUpdated
}) {
  const { language, t } = useLanguage();
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [editingAccount, setEditingAccount] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [codeEdited, setCodeEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [workingAccountId, setWorkingAccountId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const tree = useMemo(() => buildAccountTree(accounts), [accounts]);
  const defaultExpandedIds = useMemo(
    () => new Set(accounts.filter((account) => account.is_group).map((account) => account.id)),
    [accounts]
  );
  const activeExpandedIds = expandedIds || defaultExpandedIds;
  const visibleTree = useMemo(
    () => filterAccountTree(tree, searchTerm),
    [tree, searchTerm]
  );
  const descendants = useMemo(
    () => editingAccount ? getDescendantIds(accounts, editingAccount.id) : new Set(),
    [accounts, editingAccount]
  );
  const parentOptions = useMemo(
    () => accounts
      .filter((account) =>
        account.is_group &&
        account.is_active !== false &&
        account.account_type === form.account_type &&
        account.id !== editingAccount?.id &&
        !descendants.has(account.id)
      )
      .sort((left, right) => String(left.code).localeCompare(String(right.code), undefined, { numeric: true })),
    [accounts, descendants, editingAccount?.id, form.account_type]
  );
  const dir = language === 'ar' ? 'rtl' : 'ltr';

  const openCreate = () => {
    setEditingAccount(null);
    setIsFormOpen(true);
    setForm({
      ...EMPTY_FORM,
      code: generateAccountCode(accounts, null, EMPTY_FORM.account_type)
    });
    setCodeEdited(false);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const openEdit = (account) => {
    setEditingAccount(account);
    setIsFormOpen(true);
    setForm({
      code: account.code || '',
      name_ar: account.name_ar || '',
      name_en: account.name_en || '',
      parent_id: account.parent_id || '',
      account_type: account.account_type || 'asset',
      normal_balance: account.normal_balance || defaultNormalBalance(account.account_type),
      is_group: Boolean(account.is_group),
      is_active: account.is_active !== false
    });
    setCodeEdited(true);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const changeParent = (parentId) => {
    let nextCode = form.code;
    if (!editingAccount && !codeEdited) {
      try {
        nextCode = generateAccountCode(accounts, parentId || null, form.account_type);
      } catch (generationError) {
        setErrorMsg(generationError.message);
      }
    }
    setForm((current) => ({ ...current, parent_id: parentId, code: nextCode }));
  };

  const changeAccountType = (accountType) => {
    setForm((current) => {
      const currentParent = accounts.find((account) => account.id === current.parent_id);
      const keepParent = currentParent?.account_type === accountType;
      const nextParentId = keepParent ? current.parent_id : '';
      return {
        ...current,
        account_type: accountType,
        normal_balance: defaultNormalBalance(accountType),
        parent_id: nextParentId,
        ...(!editingAccount && !codeEdited
          ? { code: generateAccountCode(accounts, nextParentId || null, accountType) }
          : {})
      };
    });
  };

  const showError = (actionError) => {
    const message = actionError?.message || '';
    if (actionError?.code === '23505') {
      return t('رمز الحساب مستخدم مسبقاً في هذه المنشأة.', 'This account code is already used in this organization.');
    }
    if (actionError?.code === '23503') {
      return t(
        'لا يمكن حذف الحساب لأنه مرتبط بحركات أو سجلات مالية أخرى.',
        'This account is referenced by other financial records and cannot be deleted.'
      );
    }
    if (message.includes('journal lines or child accounts')) {
      return t(
        'لا يمكن تحويل الحساب أو نقله لوجود قيود يومية أو حسابات فرعية مرتبطة به.',
        'This account cannot be reclassified or moved because journal lines or child accounts reference it.'
      );
    }
    if (message.includes('cannot be archived')) {
      return t(
        'لا يمكن أرشفة حساب مرتبط بقيود يومية أو حسابات فرعية.',
        'An account with journal lines or child accounts cannot be archived.'
      );
    }
    return message || t('تعذر تنفيذ العملية على الحساب.', 'Unable to update this account.');
  };

  const usageWarning = (usage, operation) => {
    if (usage.children > 0 && usage.journalLines > 0) {
      return t(
        `لا يمكن ${operation} هذا الحساب: لديه ${usage.children} حسابات فرعية و${usage.journalLines} قيود يومية مرتبطة به.`,
        `Cannot ${operation} this account: it has ${usage.children} child accounts and ${usage.journalLines} journal lines.`
      );
    }
    if (usage.children > 0) {
      return t(
        `لا يمكن ${operation} هذا الحساب: توجد تحته ${usage.children} حسابات فرعية.`,
        `Cannot ${operation} this account: it has ${usage.children} child accounts.`
      );
    }
    if (usage.journalLines > 0) {
      return t(
        `لا يمكن ${operation} هذا الحساب: توجد له ${usage.journalLines} قيود يومية.`,
        `Cannot ${operation} this account: it has ${usage.journalLines} journal lines.`
      );
    }
    return t(
      `لا يمكن ${operation} هذا الحساب لأنه مرتبط بسجلات مالية أخرى.`,
      `Cannot ${operation} this account because it is referenced by other financial records.`
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const code = String(form.code || '').trim();
    const nameAr = String(form.name_ar || '').trim();
    if (!nameAr || !code) {
      setErrorMsg(t('رمز الحساب والاسم العربي مطلوبان.', 'Account code and Arabic name are required.'));
      return;
    }
    if (!/^\d{1,32}$/.test(code)) {
      setErrorMsg(t('يجب أن يتكون رمز الحساب من أرقام فقط وبحد أقصى 32 رقماً.', 'Account codes must contain 1–32 digits.'));
      return;
    }

    const parent = accounts.find((account) => account.id === form.parent_id);
    if (form.parent_id && (
      !parent ||
      !parent.is_group ||
      parent.account_type !== form.account_type ||
      parent.id === editingAccount?.id ||
      descendants.has(parent.id)
    )) {
      setErrorMsg(t('اختر حساباً أباً تجميعياً صالحاً من النوع نفسه.', 'Choose a valid aggregate parent of the same account type.'));
      return;
    }

    const payload = {
      code,
      name_ar: nameAr,
      name_en: String(form.name_en || '').trim() || null,
      parent_id: form.parent_id || null,
      account_type: form.account_type,
      normal_balance: form.normal_balance,
      is_group: Boolean(form.is_group),
      is_active: Boolean(form.is_active)
    };

    setSaving(true);
    try {
      if (editingAccount) {
        const structureChanged =
          payload.parent_id !== (editingAccount.parent_id || null) ||
          payload.account_type !== editingAccount.account_type ||
          payload.normal_balance !== editingAccount.normal_balance ||
          payload.is_group !== Boolean(editingAccount.is_group);
        const archiving = editingAccount.is_active !== false && !payload.is_active;

        if (structureChanged || archiving) {
          const usage = await getAccountUsage(editingAccount.id);
          if (
            (structureChanged && (usage.journalLines > 0 || usage.children > 0)) ||
            (archiving && isUsed(usage))
          ) {
            setErrorMsg(usageWarning(
              usage,
              structureChanged
                ? t('تغيير بنية', 'reclassify or move')
                : t('أرشفة', 'archive')
            ));
            return;
          }
        }

        const { error: updateError } = await supabase
          .from('accounts')
          .update(payload)
          .eq('org_id', org.id)
          .eq('id', editingAccount.id);
        if (updateError) throw updateError;
        setSuccessMsg(t('تم تحديث الحساب بنجاح.', 'Account updated successfully.'));
      } else {
        const { error: insertError } = await supabase
          .from('accounts')
          .insert({ ...payload, org_id: org.id, is_system: false });
        if (insertError) throw insertError;
        setSuccessMsg(t('تمت إضافة الحساب بنجاح.', 'Account added successfully.'));
      }

      setEditingAccount(null);
      setIsFormOpen(false);
      setForm({ ...EMPTY_FORM });
      setCodeEdited(false);
      await onAccountsUpdated();
    } catch (saveError) {
      setErrorMsg(showError(saveError));
    } finally {
      setSaving(false);
    }
  };

  const updateAccountStatus = async (account) => {
    setErrorMsg('');
    setSuccessMsg('');
    setWorkingAccountId(account.id);
    try {
      if (account.is_active !== false) {
        const usage = await getAccountUsage(account.id);
        if (isUsed(usage)) {
          setErrorMsg(usageWarning(usage, t('أرشفة', 'archive')));
          return;
        }
      }
      const { error: updateError } = await supabase
        .from('accounts')
        .update({ is_active: account.is_active === false })
        .eq('org_id', org.id)
        .eq('id', account.id);
      if (updateError) throw updateError;
      setSuccessMsg(account.is_active === false
        ? t('تم تفعيل الحساب.', 'Account activated.')
        : t('تمت أرشفة الحساب.', 'Account archived.'));
      await onAccountsUpdated();
    } catch (statusError) {
      setErrorMsg(showError(statusError));
    } finally {
      setWorkingAccountId('');
    }
  };

  const deleteAccount = async (account) => {
    setErrorMsg('');
    setSuccessMsg('');
    setWorkingAccountId(account.id);
    try {
      const usage = await getAccountUsage(account.id);
      if (isUsed(usage)) {
        setErrorMsg(usageWarning(usage, t('حذف', 'delete')));
        return;
      }

      const confirmed = window.confirm(t(
        `هل تريد حذف الحساب ${account.code} - ${account.name_ar} نهائياً؟`,
        `Permanently delete account ${account.code} - ${account.name_ar}?`
      ));
      if (!confirmed) return;

      const { error: deleteError } = await supabase
        .from('accounts')
        .delete()
        .eq('org_id', org.id)
        .eq('id', account.id);
      if (deleteError) throw deleteError;
      setSuccessMsg(t('تم حذف الحساب.', 'Account deleted.'));
      await onAccountsUpdated();
    } catch (deleteError) {
      setErrorMsg(showError(deleteError));
    } finally {
      setWorkingAccountId('');
    }
  };

  const renderAccount = (account, depth = 0) => {
    const hasChildren = account.children.length > 0;
    const isExpanded = searchTerm.trim() || activeExpandedIds.has(account.id);
    const typeInfo = ACCOUNT_TYPES.find((type) => type.value === account.account_type);
    const typeColor = {
      asset: 'bg-blue-100 text-blue-700',
      liability: 'bg-amber-100 text-amber-700',
      equity: 'bg-purple-100 text-purple-700',
      revenue: 'bg-emerald-100 text-emerald-700',
      expense: 'bg-rose-100 text-rose-700'
    }[account.account_type] || 'bg-slate-100 text-slate-700';

    return (
      <React.Fragment key={account.id}>
        <tr className={`${account.is_group ? 'bg-slate-50/70 font-semibold' : 'hover:bg-slate-50/50'} ${account.is_active === false ? 'text-slate-400' : ''}`}>
          <td className="whitespace-nowrap py-3 px-4 font-mono text-[#0B2545]">
            <span className="inline-flex items-center gap-1">
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={isExpanded
                    ? t('طي الحسابات الفرعية', 'Collapse child accounts')
                    : t('فتح الحسابات الفرعية', 'Expand child accounts')}
                  aria-expanded={Boolean(isExpanded)}
                  onClick={() => setExpandedIds((current) => {
                    const next = new Set(current || defaultExpandedIds);
                    if (next.has(account.id)) next.delete(account.id);
                    else next.add(account.id);
                    return next;
                  })}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200"
                >
                  {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                </button>
              ) : <span className="w-6" />}
              {account.code}
            </span>
          </td>
          <td className="py-3 px-4 text-slate-800">
            <div
              style={{ [language === 'ar' ? 'paddingRight' : 'paddingLeft']: `${depth * 1.15}rem` }}
              className="min-w-40"
            >
              <span>{language === 'en' && account.name_en ? account.name_en : account.name_ar}</span>
              {language === 'en' && account.name_en && (
                <span className="block text-xs font-normal text-slate-400">{account.name_ar}</span>
              )}
            </div>
          </td>
          <td className="whitespace-nowrap py-3 px-4">
            <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${typeColor}`}>
              {typeInfo ? t(typeInfo.label, typeInfo.labelEn) : account.account_type}
            </span>
          </td>
          <td className="whitespace-nowrap py-3 px-4 text-xs text-slate-600">
            {t(account.normal_balance === 'debit' ? 'مدين' : 'دائن', account.normal_balance === 'debit' ? 'Debit' : 'Credit')}
          </td>
          <td className="whitespace-nowrap py-3 px-4 text-xs text-slate-600">
            {account.is_group
              ? t('رئيسي / تجميعي', 'Aggregate')
              : t('فرعي / يقبل القيود', 'Posting')}
          </td>
          <td className="whitespace-nowrap py-3 px-4">
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${account.is_active === false ? 'bg-slate-100 text-slate-500' : 'bg-green-50 text-green-700'}`}>
              {account.is_active === false ? t('غير نشط', 'Inactive') : t('نشط', 'Active')}
            </span>
          </td>
          <td className="whitespace-nowrap py-3 px-4">
            <div className="flex items-center justify-start gap-1">
              <button
                type="button"
                onClick={() => openEdit(account)}
                aria-label={t('تعديل الحساب', 'Edit account')}
                title={t('تعديل الحساب', 'Edit account')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                <Pencil className="h-4 w-4" />
                <span>{t('تعديل', 'Edit')}</span>
              </button>
              <button
                type="button"
                disabled={workingAccountId === account.id}
                onClick={() => updateAccountStatus(account)}
                aria-label={account.is_active === false ? t('تفعيل الحساب', 'Activate account') : t('أرشفة الحساب', 'Archive account')}
                title={account.is_active === false ? t('تفعيل الحساب', 'Activate account') : t('أرشفة الحساب', 'Archive account')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-50"
              >
                {workingAccountId === account.id
                  ? <Loader2 className="h-4 w-4 animate-spin" />
                  : <Archive className="h-4 w-4" />}
                <span>{account.is_active === false ? t('تفعيل', 'Activate') : t('أرشفة', 'Archive')}</span>
              </button>
              <button
                type="button"
                disabled={workingAccountId === account.id}
                onClick={() => deleteAccount(account)}
                aria-label={t('حذف الحساب', 'Delete account')}
                title={t('حذف الحساب', 'Delete account')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{t('حذف', 'Delete')}</span>
              </button>
            </div>
          </td>
        </tr>
        {hasChildren && isExpanded && account.children.map((child) => renderAccount(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm" dir={dir}>
      <div className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h2 className="text-lg font-bold text-slate-800">{t('شجرة الحسابات', 'Chart of Accounts')}</h2>
          <p className="mt-1 text-xs text-slate-500">
            {t('إدارة الحسابات الرئيسية والفرعية المرتبطة مباشرة بقاعدة البيانات.', 'Manage aggregate and posting accounts directly in the database.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700">
            {t(`إجمالي الحسابات: ${accounts.length}`, `Total accounts: ${accounts.length}`)}
          </span>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-green-800"
          >
            <Plus className="h-4 w-4" />
            {t('إضافة حساب جديد', 'Add new account')}
          </button>
        </div>
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>
        )}
        {errorMsg && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{errorMsg}</div>
        )}
        {successMsg && (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {successMsg}
          </div>
        )}

        <label className="relative block max-w-xl">
          <Search className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 ${dir === 'rtl' ? 'right-3' : 'left-3'}`} />
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder={t('ابحث برمز الحساب أو الاسم...', 'Search by account code or name...')}
            className={`w-full rounded-xl border border-slate-300 py-2.5 text-sm outline-none focus:border-green-700 focus:ring-2 focus:ring-green-100 ${dir === 'rtl' ? 'pr-10 pl-3' : 'pl-10 pr-3'}`}
          />
        </label>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            {t('جاري تحميل دليل الحسابات...', 'Loading chart of accounts...')}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-right text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-4">{t('رمز الحساب', 'Code')}</th>
                  <th className="py-3 px-4">{t('اسم الحساب', 'Account name')}</th>
                  <th className="py-3 px-4">{t('التصنيف', 'Category')}</th>
                  <th className="py-3 px-4">{t('الطبيعة', 'Nature')}</th>
                  <th className="py-3 px-4">{t('نوع الحساب', 'Account kind')}</th>
                  <th className="py-3 px-4">{t('الحالة', 'Status')}</th>
                  <th className="py-3 px-4">{t('الإجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleTree.flatMap((account) => [renderAccount(account)])}
                {!visibleTree.length && (
                  <tr>
                    <td colSpan="7" className="py-10 text-center text-sm text-slate-500">
                      {t('لا توجد حسابات مطابقة للبحث.', 'No accounts match your search.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isFormOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <form
            onSubmit={handleSubmit}
            dir={dir}
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-form-title"
            className="my-auto w-full max-w-2xl space-y-4 rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="account-form-title" className="text-lg font-bold text-slate-900">
                  {editingAccount ? t('تعديل الحساب', 'Edit account') : t('إضافة حساب جديد', 'Add account')}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {t('تُحفظ التغييرات مباشرة في حسابات المنشأة.', 'Changes are saved directly to this organization’s accounts.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setEditingAccount(null); setIsFormOpen(false); setForm({ ...EMPTY_FORM }); setErrorMsg(''); }}
                aria-label={t('إغلاق', 'Close')}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{errorMsg}</div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                {t('رمز الحساب', 'Account code')}
                <input
                  required
                  inputMode="numeric"
                  maxLength={32}
                  value={form.code}
                  onChange={(event) => {
                    setCodeEdited(true);
                    setForm((current) => ({ ...current, code: event.target.value }));
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono font-normal outline-none focus:border-green-700"
                />
              </label>
              <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                {t('الحساب الأب', 'Parent account')}
                <select
                  value={form.parent_id}
                  onChange={(event) => changeParent(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-green-700"
                >
                  <option value="">{t('بدون حساب أب (حساب رئيسي)', 'No parent (root account)')}</option>
                  {parentOptions.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.code} - {account.name_ar}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                {t('الاسم بالعربية', 'Arabic name')}
                <input
                  required
                  value={form.name_ar}
                  onChange={(event) => setForm((current) => ({ ...current, name_ar: event.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-green-700"
                />
              </label>
              <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                {t('الاسم بالإنجليزية', 'English name')}
                <input
                  value={form.name_en}
                  onChange={(event) => setForm((current) => ({ ...current, name_en: event.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-green-700"
                />
              </label>
              <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                {t('نوع الحساب', 'Account type')}
                <select
                  value={form.account_type}
                  onChange={(event) => changeAccountType(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-green-700"
                >
                  {ACCOUNT_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>{t(type.label, type.labelEn)}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-semibold text-slate-700">
                {t('طبيعة الحساب', 'Normal balance')}
                <select
                  value={form.normal_balance}
                  onChange={(event) => setForm((current) => ({ ...current, normal_balance: event.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-green-700"
                >
                  <option value="debit">{t('مدين', 'Debit')}</option>
                  <option value="credit">{t('دائن', 'Credit')}</option>
                </select>
              </label>
            </div>

            <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_group}
                  onChange={(event) => setForm((current) => ({ ...current, is_group: event.target.checked }))}
                  className="h-4 w-4 accent-green-700"
                />
                {t('حساب رئيسي تجميعي (لا يقبل القيود)', 'Aggregate account (no journal entries)')}
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))}
                  className="h-4 w-4 accent-green-700"
                />
                {t('الحساب نشط', 'Account is active')}
              </label>
              <p className="text-xs leading-5 text-slate-500 sm:col-span-2">
                {t(
                  'لا يمكن تغيير نوع الحساب أو طبيعته أو أبوه أو تحويله إلى تجميعي عند وجود قيود يومية أو حسابات فرعية.',
                  'Type, nature, parent, or aggregate status cannot be changed while journal lines or child accounts exist.'
                )}
              </p>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => { setEditingAccount(null); setIsFormOpen(false); setForm({ ...EMPTY_FORM }); setErrorMsg(''); }}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-4 py-2.5 text-sm font-bold text-white hover:bg-green-800 disabled:cursor-wait disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ الحساب', 'Save account')}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
