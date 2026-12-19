import React, { useEffect, useState, useCallback, useRef } from 'react';
import ReportPrintHeader from './ReportPrintHeader';
import {
  FileSpreadsheet,
  Search,
  Download,
  Loader2,
  ArrowUpRight,
  ArrowDownLeft
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDate, formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';
import { fetchFinancialReportPages } from '../services/financialReport';
import { ALL_ACCOUNTS, calculateAccountLedger } from '../services/accountLedger';
import PrintButton from './PrintButton';

export default function AccountStatement({ org, onPrintReport, mode = 'statement', branches = [], restrictedBranchId = null }) {
  const { language, t } = useLanguage();
  const isLedger = mode === 'ledger';
  const reportTitle = isLedger ? t('دفتر الأستاذ العام', 'General ledger') : t('كشف حساب', 'Account statement');
  const printTarget = isLedger ? 'general-ledger' : 'account-statement';
  const currency = currencyLabel(org, language);
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchId, setBranchId] = useState(restrictedBranchId || '');
  const [transactions, setTransactions] = useState(null);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState('');
  const [accountsError, setAccountsError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    let active = true;
    async function loadAccounts() {
      setLoadingAccounts(true);
      try {
        const organizationAccounts = await fetchFinancialReportPages(() => supabase.from('accounts')
          .select('id, code, name_ar, account_type').eq('org_id', org.id).order('code').order('id'));
        if (!active) return;
        setAccountsError('');
        setAccounts(organizationAccounts);
        const selectableAccounts = organizationAccounts.filter((account) => String(account.code || '').length > 1);
        const defaultAcc = selectableAccounts.find((account) => account.code === '110101') || selectableAccounts[0];
        setSelectedAccountId(isLedger ? ALL_ACCOUNTS : defaultAcc?.id || '');
      } catch (error) {
        if (!active) return;
        setAccountsError(error.message || t('تعذر تحميل حسابات المنشأة.', 'Unable to load organization accounts.'));
        setAccounts([]);
        setSelectedAccountId('');
      } finally {
        if (active) setLoadingAccounts(false);
      }
    }
    loadAccounts();
    return () => { active = false; };
  }, [org.id, t, isLedger]);

  const fetchStatement = useCallback(async () => {
    if (!selectedAccountId) return;
    const currentRequest = ++requestId.current;
    setLoadingLedger(true);
    setLedgerError('');
    try {
      if (dateFrom && dateTo && dateFrom > dateTo) throw new Error(t('تاريخ البداية يجب أن يسبق تاريخ النهاية.', 'The start date must not be after the end date.'));
      const [entries, lines] = await Promise.all([
        fetchFinancialReportPages(() => {
          let query = supabase.from('journal_entries').select('id, entry_number, entry_date, description, branch_id, created_at').eq('org_id', org.id).eq('status', 'posted');
          if (branchId) query = query.eq('branch_id', branchId);
          return query.order('id');
        }),
        fetchFinancialReportPages(() => {
          let query = supabase.from('journal_lines').select('id, entry_id, account_id, debit, credit, memo, journal_entries!inner(org_id, branch_id, status)')
            .eq('journal_entries.org_id', org.id).eq('journal_entries.status', 'posted');
          if (branchId) query = query.eq('journal_entries.branch_id', branchId);
          if (selectedAccountId !== ALL_ACCOUNTS) query = query.eq('account_id', selectedAccountId);
          return query.order('id');
        })
      ]);
      if (currentRequest !== requestId.current) return;
      const result = calculateAccountLedger({ accounts, entries, lines, branches, accountId: selectedAccountId, dateFrom, dateTo, branchId });
      setTransactions({ ...result, accountLabel: result.isAllAccounts ? t('جميع الحسابات', 'All accounts') : `${result.account.code} - ${result.account.name_ar}` });
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setTransactions(null);
      setLedgerError(error.message || t('تعذر تحميل التقرير.', 'Unable to load the report.'));
    } finally {
      if (currentRequest === requestId.current) setLoadingLedger(false);
    }
  }, [selectedAccountId, accounts, org.id, dateFrom, dateTo, branchId, branches, t]);

  useEffect(() => {
    if (selectedAccountId) fetchStatement();
    return () => { requestId.current += 1; };
  }, [selectedAccountId, fetchStatement]);

  const changeFilter = (setter, value) => {
    requestId.current += 1;
    setTransactions(null);
    setLoadingLedger(true);
    setter(value);
  };
  const branchName = branchId ? branches.find((branch) => branch.id === branchId)?.name || t('فرع غير متاح', 'Unavailable branch') : t('جميع الفروع', 'All branches');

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
      `${t('مدين', 'Debit')} (${currency})`,
      `${t('دائن', 'Credit')} (${currency})`,
      `${t('الرصيد التراكمي', 'Running balance')} (${currency})`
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
          formatNumber(transactions.openingBalance, { useGrouping: false })
        ];

    const dataRows = transactions.rows.map((r) => [
      ...(transactions.isAllAccounts ? [r.accountCode, r.accountName] : []),
      r.entryDate,
      r.entryNumber,
      r.branchName,
      r.memo,
      formatNumber(r.debit, { useGrouping: false }),
      formatNumber(r.credit, { useGrouping: false }),
      formatNumber(r.runningBalance, { useGrouping: false })
    ]);

    const closingRow = [
      ...(transactions.isAllAccounts ? ['-', '-'] : []),
      dateTo || new Date().toISOString().split('T')[0],
      '-',
      '-',
      transactions.isAllAccounts ? t('إجمالي الحركات وصافي الحركة', 'Total transactions and net movement') : t('الإجمالي والرصيد الختامي', 'Total and closing balance'),
      formatNumber(transactions.totalDebit, { useGrouping: false }),
      formatNumber(transactions.totalCredit, { useGrouping: false }),
      transactions.isAllAccounts
        ? formatNumber(transactions.netMovement, { useGrouping: false })
        : formatNumber(transactions.closingBalance, { useGrouping: false })
    ];

    const csvContent = [
      [`${reportTitle}: ${transactions.accountLabel}`, `${t('المنشأة:', 'Organization:')} ${org.name}`, `${t('الفرع:', 'Branch:')} ${branchName}`]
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
      `${isLedger ? t('دفتر_الأستاذ', 'general_ledger') : t('كشف_حساب', 'account_statement')}_${transactions.account?.code || t('جميع_الحسابات', 'all_accounts')}_${new Date().toISOString().split('T')[0]}.csv`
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
              {reportTitle}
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

            <PrintButton onClick={() => onPrintReport(printTarget)} disabled={loadingAccounts || loadingLedger || Boolean(accountsError || ledgerError) || !transactions} label={`${t('طباعة', 'Print')} ${reportTitle}`} />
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
                onChange={(e) => changeFilter(setSelectedAccountId, e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {isLedger && <option value={ALL_ACCOUNTS}>{t('الكل (جميع الحسابات)', 'All accounts')}</option>}
                {!selectedAccountId && <option value="">{t('لا توجد حسابات متاحة', 'No accounts available')}</option>}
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
              onChange={(e) => changeFilter(setDateFrom, e.target.value)}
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
              onChange={(e) => changeFilter(setDateTo, e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
          <label className="block text-xs font-bold text-slate-700">
            {t('الفرع', 'Branch')}
            <select value={branchId} onChange={(event) => changeFilter(setBranchId, event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm">
              {!restrictedBranchId && <option value="">{t('جميع الفروع', 'All branches')}</option>}
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
        </div>
      </div>

      <section className={`${isLedger ? 'general-ledger-print-area' : 'account-statement-print-area'} print-report-area space-y-6`}>
        <ReportPrintHeader
          org={org}
          title={reportTitle}
          period={`${dateFrom ? formatDate(dateFrom, language) : t('من بداية السجل', 'From beginning')} — ${dateTo ? formatDate(dateTo, language) : t('حتى تاريخه', 'To date')}`}
          branch={branchName}
          detail={`${t('الحساب:', 'Account:')} ${transactions?.accountLabel || ''}`}
        />

      {/* ملخص أرصدة الحساب المختار */}
      {transactions?.account && !loadingLedger && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 mb-1">{t('الرصيد الافتتاحي للفترة', 'Opening balance')}</div>
            <div className="text-xl font-extrabold font-mono text-slate-800">
              {formatNumber(transactions.openingBalance)} <span className="text-xs font-sans">{currency}</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات المدينة', 'Total debits')}</span>
              <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-emerald-700">
              {formatNumber(transactions.totalDebit)} <span className="text-xs font-sans">{currency}</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات الدائنة', 'Total credits')}</span>
              <ArrowUpRight className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-rose-700">
              {formatNumber(transactions.totalCredit)} <span className="text-xs font-sans">{currency}</span>
            </div>
          </div>

          <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
            <div className="text-xs font-semibold text-indigo-100 mb-1">{t('الرصيد الختامي الحالي', 'Current closing balance')}</div>
            <div className="text-xl font-extrabold font-mono">
              {formatNumber(transactions.closingBalance)}{' '}
              <span className="text-xs font-sans text-indigo-200">{currency}</span>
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
              {formatNumber(transactions.totalDebit)} <span className="text-xs font-sans">{currency}</span>
            </div>
          </div>
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>{t('إجمالي الحركات الدائنة', 'Total credits')}</span>
              <ArrowUpRight className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-rose-700">
              {formatNumber(transactions.totalCredit)} <span className="text-xs font-sans">{currency}</span>
            </div>
          </div>
          <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
            <div className="text-xs font-semibold text-indigo-100 mb-1">
              {t('صافي الحركة (مدين − دائن)', 'Net movement (debit − credit)')}
            </div>
            <div className="text-xl font-extrabold font-mono">
              {formatNumber(transactions.netMovement)}{' '}
              <span className="text-xs font-sans text-indigo-200">{currency}</span>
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
            {t('عدد الحركات:', 'Transactions:')} {formatNumber(transactions?.rows?.length || 0, {
              minimumFractionDigits: 0,
              maximumFractionDigits: 0
            })}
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
                    <td className="py-3 px-5 text-xs text-slate-600">{row.branchName || '—'}</td>
                    <td className="py-3 px-5 text-slate-800">{row.memo}</td>
                    <td className="py-3 px-5 font-mono text-emerald-700 font-semibold">
                      {formatNumber(row.debit > 0 ? row.debit : 0)}
                    </td>
                    <td className="py-3 px-5 font-mono text-rose-700 font-semibold">
                      {formatNumber(row.credit > 0 ? row.credit : 0)}
                    </td>
                    <td className="py-3 px-5 font-mono font-extrabold text-slate-900 bg-slate-50/60">
                      {formatNumber(row.runningBalance)} {currency}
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