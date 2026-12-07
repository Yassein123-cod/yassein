import React, { useEffect, useState, useCallback } from 'react';
import ReportPrintHeader from './ReportPrintHeader';
import {
  FileSpreadsheet,
  Search,
  Printer,
  Download,
  Loader2,
  ArrowUpRight,
  ArrowDownLeft
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';

const ALL_ACCOUNTS = 'ALL';
const toCents = (value) => Math.round(Number(value || 0) * 100);
const fromCents = (value) => value / 100;

function formatNumber(value, language) {
  return Number(value || 0).toLocaleString(language === 'ar' ? 'ar-SA' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatDate(value, language) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
    dateStyle: 'medium',
    calendar: 'gregory',
    numberingSystem: 'latn'
  }).format(date);
}

export default function AccountStatement({ org, onPrintReport }) {
  const { language, t } = useLanguage();
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [transactions, setTransactions] = useState(null);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState('');
  const [accountsError, setAccountsError] = useState('');

  // 1. جلب جميع حسابات المنشأة لتغطية دفتر الأستاذ بالكامل
  useEffect(() => {
    async function loadAccounts() {
      setLoadingAccounts(true);
      const { data, error } = await supabase
        .from('accounts')
        .select('id, code, name_ar, account_type')
        .eq('org_id', org.id)
        .order('code', { ascending: true });

      if (error) {
        setAccountsError(error.message || t('تعذر تحميل حسابات المنشأة.', 'Unable to load organization accounts.'));
        setAccounts([]);
        setSelectedAccountId('');
      } else {
        setAccountsError('');
        const organizationAccounts = data || [];
        setAccounts(organizationAccounts);
        const selectableAccounts = organizationAccounts.filter(
          (account) => String(account.code || '').length > 1
        );
        const defaultAcc =
          selectableAccounts.find((account) => account.code === '110101') ||
          selectableAccounts[0];
        setSelectedAccountId(defaultAcc?.id || ALL_ACCOUNTS);
      }
      setLoadingAccounts(false);
    }
    loadAccounts();
  }, [org.id, t]);

  // 2. جلب حركات الحساب المحدد أو جميع حركات المنشأة وحساب الأرصدة
  const fetchStatement = useCallback(async () => {
    if (!selectedAccountId) return;
    setLoadingLedger(true);
    setLedgerError('');

    try {
      const isAllAccounts = selectedAccountId === ALL_ACCOUNTS;
      const selectedAcc = isAllAccounts
        ? null
        : accounts.find((account) => account.id === selectedAccountId);
      const accountIds = isAllAccounts
        ? accounts.map((account) => account.id)
        : [selectedAccountId];
      const linesQuery = accountIds.length
        ? supabase
            .from('journal_lines')
            .select('id, entry_id, account_id, debit, credit, memo')
            .in('account_id', accountIds)
        : Promise.resolve({ data: [], error: null });

      const [entriesRes, linesRes, branchesRes] = await Promise.all([
        supabase
          .from('journal_entries')
          .select('id, entry_number, entry_date, description, branch_id, created_at')
          .eq('org_id', org.id)
          .eq('status', 'posted'),
        linesQuery,
        supabase.from('branches').select('id, name').eq('org_id', org.id)
      ]);

      if (entriesRes.error) throw entriesRes.error;
      if (linesRes.error) throw linesRes.error;
      if (branchesRes.error) throw branchesRes.error;

      const entriesMap = new Map((entriesRes.data || []).map((entry) => [entry.id, entry]));
      const branchesMap = new Map((branchesRes.data || []).map((branch) => [branch.id, branch.name]));
      const accountsMap = new Map(accounts.map((account) => [account.id, account]));

      const rows = (linesRes.data || [])
        .map((line) => {
          const entry = entriesMap.get(line.entry_id);
          const account = accountsMap.get(line.account_id);
          if (!entry || !account) return null;
          return {
            id: line.id,
            accountId: account.id,
            accountCode: account.code,
            accountName: account.name_ar,
            entryNumber: entry.entry_number,
            entryDate: entry.entry_date,
            createdAt: entry.created_at,
            branchName: branchesMap.get(entry.branch_id) || t('الفرع الرئيسي', 'Main branch'),
            memo: line.memo || entry.description,
            debitCents: toCents(line.debit),
            creditCents: toCents(line.credit)
          };
        })
        .filter(Boolean);

      rows.sort((a, b) => {
        if (a.entryDate !== b.entryDate) {
          return a.entryDate.localeCompare(b.entryDate);
        }
        const createdAtOrder = new Date(a.createdAt) - new Date(b.createdAt);
        return createdAtOrder || String(a.accountCode).localeCompare(String(b.accountCode));
      });

      let openingBalanceCents = 0;
      const openingBalancesByAccount = new Map();
      const filteredRows = [];

      rows.forEach((r) => {
        const account = accountsMap.get(r.accountId);
        const isDebitNature =
          account.account_type === 'asset' || account.account_type === 'expense';
        const deltaCents = isDebitNature
          ? r.debitCents - r.creditCents
          : r.creditCents - r.debitCents;

        if (dateFrom && r.entryDate < dateFrom) {
          if (isAllAccounts) {
            openingBalancesByAccount.set(
              r.accountId,
              (openingBalancesByAccount.get(r.accountId) || 0) + deltaCents
            );
          } else {
            openingBalanceCents += deltaCents;
          }
          return;
        }
        if (dateTo && r.entryDate > dateTo) {
          return;
        }

        filteredRows.push({ ...r, deltaCents, isDebitNature });
      });

      let runningBalanceCents = openingBalanceCents;
      const runningBalancesByAccount = new Map(openingBalancesByAccount);
      const finalRows = filteredRows.map((r) => {
        if (isAllAccounts) {
          runningBalancesByAccount.set(
            r.accountId,
            (runningBalancesByAccount.get(r.accountId) || 0) + r.deltaCents
          );
        } else {
          runningBalanceCents += r.deltaCents;
        }
        return {
          ...r,
          debit: fromCents(r.debitCents),
          credit: fromCents(r.creditCents),
          runningBalance: fromCents(
            isAllAccounts
              ? runningBalancesByAccount.get(r.accountId)
              : runningBalanceCents
          )
        };
      });

      const totalDebitCents = filteredRows.reduce((sum, row) => sum + row.debitCents, 0);
      const totalCreditCents = filteredRows.reduce((sum, row) => sum + row.creditCents, 0);
      setTransactions({
        account: selectedAcc,
        isAllAccounts,
        accountLabel: isAllAccounts
          ? t('جميع الحسابات', 'All accounts')
          : `${selectedAcc?.code || ''} - ${selectedAcc?.name_ar || ''}`,
        openingBalance: isAllAccounts ? null : fromCents(openingBalanceCents),
        closingBalance: isAllAccounts ? null : fromCents(runningBalanceCents),
        totalDebit: fromCents(totalDebitCents),
        totalCredit: fromCents(totalCreditCents),
        netMovement: fromCents(totalDebitCents - totalCreditCents),
        rows: finalRows
      });
    } catch (error) {
      setTransactions(null);
      setLedgerError(error.message || t('تعذر تحميل كشف الحساب.', 'Unable to load account statement.'));
    } finally {
      setLoadingLedger(false);
    }
  }, [selectedAccountId, accounts, org.id, dateFrom, dateTo, t]);

  useEffect(() => {
    if (accounts.length > 0 && selectedAccountId) {
      fetchStatement();
    } else if (selectedAccountId === ALL_ACCOUNTS) {
      fetchStatement();
    }
  }, [accounts, selectedAccountId, fetchStatement]);

  // 3. دالة تصدير كشف الحساب إلى ملف Excel (CSV) بدعم كامل للعربية
  const handleExportCSV = () => {
    if (!transactions?.rows?.length) return;

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    const headers = [
      ...(transactions.isAllAccounts ? [t('رقم الحساب', 'Account code'), t('اسم الحساب', 'Account name')] : []),
      t('التاريخ', 'Date'),
      t('رقم القيد', 'Entry number'),
      t('الفرع', 'Branch'),
      t('البيان التفصيلي', 'Description'),
      t('مدين (ر.س)', 'Debit (SAR)'),
      t('دائن (ر.س)', 'Credit (SAR)'),
      t('الرصيد التراكمي (ر.س)', 'Running balance (SAR)')
    ];

    const openingRow = transactions.isAllAccounts
      ? null
      : [
          dateFrom || '-',
          '-',
          '-',
          t('الرصيد الافتتاحي للفترة', 'Opening balance'),
          '0.00',
          '0.00',
          transactions.openingBalance.toFixed(2)
        ];

    const dataRows = transactions.rows.map((r) => [
      ...(transactions.isAllAccounts ? [r.accountCode, r.accountName] : []),
      r.entryDate,
      r.entryNumber,
      r.branchName,
      r.memo,
      r.debit.toFixed(2),
      r.credit.toFixed(2),
      r.runningBalance.toFixed(2)
    ]);

    const closingRow = [
      ...(transactions.isAllAccounts ? ['-', '-'] : []),
      dateTo || new Date().toISOString().split('T')[0],
      '-',
      '-',
      transactions.isAllAccounts ? t('إجمالي الحركات وصافي الحركة', 'Total transactions and net movement') : t('الإجمالي والرصيد الختامي', 'Total and closing balance'),
      transactions.totalDebit.toFixed(2),
      transactions.totalCredit.toFixed(2),
      transactions.isAllAccounts
        ? transactions.netMovement.toFixed(2)
        : transactions.closingBalance.toFixed(2)
    ];

    const csvContent = [
      [`${t('كشف حساب:', 'Account statement:')} ${transactions.accountLabel}`, `${t('المنشأة:', 'Organization:')} ${org.name}`]
        .map(escapeCsv)
        .join(','),
      [],
      headers.map(escapeCsv).join(','),
      ...(openingRow ? [openingRow.map(escapeCsv).join(',')] : []),
      ...dataRows.map((row) => row.map(escapeCsv).join(',')),
      closingRow.map(escapeCsv).join(',')
    ].join('\n');

    // إضافة UTF-8 BOM ليقرأ Excel الحروف العربية مباشرة بدون تشفير خاطئ
    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `${t('كشف_حساب', 'account_statement')}_${transactions.account?.code || t('جميع_الحسابات', 'all_accounts')}_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="account-statement-screen space-y-6" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      {/* الترويسة وأدوات الفلترة */}
      <div className="account-statement-controls bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-800">
              {t('دفتر الأستاذ العام وكشف الحساب التفصيلي', 'General ledger and detailed account statement')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('تتبع حركة كل صندوق وحساب مالي بالرصيد التراكمي المتحرك', 'Track each cash and financial account with a running balance')}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={!transactions?.rows?.length || loadingLedger}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{t('تصدير Excel (CSV)', 'Export Excel (CSV)')}</span>
            </button>

            <button
              type="button"
              onClick={() => onPrintReport('account-statement')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{t('طباعة كشف الحساب', 'Print account statement')}</span>
            </button>
          </div>
        </div>

        {/* شريط اختيار الحساب والفترة */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-3 border-t border-slate-100">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {t('اختر الحساب أو الصندوق', 'Select account or cash fund')}
            </label>
            {loadingAccounts ? (
              <div className="text-xs text-slate-400 py-2">{t('جاري تحميل الحسابات...', 'Loading accounts...')}</div>
            ) : accountsError ? (
              <p role="alert" className="py-2 text-xs text-rose-700">{accountsError}</p>
            ) : (
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                <option value={ALL_ACCOUNTS}>{t('الكل (جميع الحسابات)', 'All accounts')}</option>
                {accounts
                  .filter((account) => String(account.code || '').length > 1)
                  .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name_ar}
                  </option>
                  ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {t('من تاريخ', 'From date')}
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {t('إلى تاريخ', 'To date')}
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
        </div>
      </div>

      <section className="account-statement-print-area space-y-6">
        <ReportPrintHeader
          org={org}
          title={t('كشف دفتر الأستاذ العام', 'General ledger statement')}
          period={`${dateFrom ? formatDate(dateFrom, language) : t('من بداية السجل', 'From beginning')} — ${dateTo ? formatDate(dateTo, language) : t('حتى تاريخه', 'To date')}`}
          branch={t('جميع الفروع', 'All branches')}
          detail={`${t('الحساب:', 'Account:')} ${transactions?.accountLabel || t('جميع الحسابات', 'All accounts')}`}
        />

      {/* ملخص أرصدة الحساب المختار */}
      {transactions?.account && !loadingLedger && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 mb-1">{t('الرصيد الافتتاحي للفترة', 'Opening balance')}</div>
            <div className="text-xl font-extrabold font-mono text-slate-800">
              {formatNumber(transactions.openingBalance, language)} <span className="text-xs font-sans">{t('ر.س', 'SAR')}</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات المدينة', 'Total debits')}</span>
              <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-emerald-700">
              {formatNumber(transactions.totalDebit, language)} <span className="text-xs font-sans">{t('ر.س', 'SAR')}</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات الدائنة', 'Total credits')}</span>
              <ArrowUpRight className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-rose-700">
              {formatNumber(transactions.totalCredit, language)} <span className="text-xs font-sans">{t('ر.س', 'SAR')}</span>
            </div>
          </div>

          <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
            <div className="text-xs font-semibold text-indigo-100 mb-1">{t('الرصيد الختامي الحالي', 'Current closing balance')}</div>
            <div className="text-xl font-extrabold font-mono">
              {formatNumber(transactions.closingBalance, language)}{' '}
              <span className="text-xs font-sans text-indigo-200">{t('ر.س', 'SAR')}</span>
            </div>
          </div>
        </div>
      )}
      {transactions?.isAllAccounts && !loadingLedger && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات المدينة', 'Total debits')}</span>
              <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-emerald-700">
              {formatNumber(transactions.totalDebit, language)} <span className="text-xs font-sans">{t('ر.س', 'SAR')}</span>
            </div>
          </div>
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات الدائنة', 'Total credits')}</span>
              <ArrowUpRight className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-rose-700">
              {formatNumber(transactions.totalCredit, language)} <span className="text-xs font-sans">{t('ر.س', 'SAR')}</span>
            </div>
          </div>
          <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
            <div className="text-xs font-semibold text-indigo-100 mb-1">
              {t('صافي الحركة (مدين − دائن)', 'Net movement (debit − credit)')}
            </div>
            <div className="text-xl font-extrabold font-mono">
              {formatNumber(transactions.netMovement, language)}{' '}
              <span className="text-xs font-sans text-indigo-200">{t('ر.س', 'SAR')}</span>
            </div>
          </div>
        </div>
      )}

      {/* جدول حركات كشف الحساب */}
      <div className="account-statement-table bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800 text-sm">
              {t('سجل الحركات التفصيلي:', 'Detailed transaction history:')}{' '}
              <span className="text-indigo-700">
                {transactions?.accountLabel || ''}
              </span>
            </h3>
          </div>
          <span className="text-xs text-slate-500 font-semibold">
            {t('عدد الحركات:', 'Transactions:')} {transactions?.rows?.length || 0}
          </span>
        </div>

        {ledgerError ? (
          <div role="alert" className="p-8 text-center text-sm text-rose-700">
            {ledgerError}
          </div>
        ) : loadingLedger ? (
          <div className="p-12 flex items-center justify-center text-slate-500 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <span>{t('جاري استخراج كشف الحساب...', 'Loading account statement...')}</span>
          </div>
        ) : !transactions?.rows || transactions.rows.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
            <Search className="w-6 h-6 text-slate-300" />
            <span>{t('لا توجد حركات مسجلة على هذا الحساب في الفترة المحددة.', 'No transactions found for this account in the selected period.')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-xs">
                <tr>
                  {transactions.isAllAccounts && <th className="py-3.5 px-5">{t('الحساب', 'Account')}</th>}
                  <th className="py-3.5 px-5">{t('التاريخ', 'Date')}</th>
                  <th className="py-3.5 px-5">{t('رقم القيد', 'Entry number')}</th>
                  <th className="py-3.5 px-5">{t('الفرع', 'Branch')}</th>
                  <th className="py-3.5 px-5">{t('البيان التفصيلي', 'Description')}</th>
                  <th className="py-3.5 px-5">{t('مدين (+)', 'Debit (+)')}</th>
                  <th className="py-3.5 px-5">{t('دائن (-)', 'Credit (-)')}</th>
                  <th className="py-3.5 px-5">
                    {transactions.isAllAccounts ? t('الرصيد التراكمي للحساب', 'Account running balance') : t('الرصيد التراكمي', 'Running balance')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    {transactions.isAllAccounts && (
                      <td className="py-3 px-5 text-xs font-semibold text-slate-700">
                        <span dir="ltr">{row.accountCode}</span> - {row.accountName}
                      </td>
                    )}
                    <td className="py-3 px-5 font-mono text-xs text-slate-600">
                      {formatDate(row.entryDate, language)}
                    </td>
                    <td className="py-3 px-5 font-mono text-xs font-bold text-indigo-700">
                      {row.entryNumber}
                    </td>
                    <td className="py-3 px-5 text-xs text-slate-600">{row.branchName}</td>
                    <td className="py-3 px-5 text-slate-800">{row.memo}</td>
                    <td className="py-3 px-5 font-mono text-emerald-700 font-semibold">
                      {formatNumber(row.debit > 0 ? row.debit : 0, language)}
                    </td>
                    <td className="py-3 px-5 font-mono text-rose-700 font-semibold">
                      {formatNumber(row.credit > 0 ? row.credit : 0, language)}
                    </td>
                    <td className="py-3 px-5 font-mono font-extrabold text-slate-900 bg-slate-50/60">
                      {formatNumber(row.runningBalance, language)} {t('ر.س', 'SAR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </section>
    </div>
  );
}