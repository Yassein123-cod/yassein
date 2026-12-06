import React, { useEffect, useState, useCallback } from 'react';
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

export default function AccountStatement({ org }) {
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [transactions, setTransactions] = useState(null);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [loadingLedger, setLoadingLedger] = useState(false);

  // 1. جلب شجرة الحسابات التشغيلية
  useEffect(() => {
    async function loadAccounts() {
      setLoadingAccounts(true);
      const { data } = await supabase
        .from('accounts')
        .select('id, code, name_ar, account_type')
        .eq('org_id', org.id)
        .order('code', { ascending: true });

      if (data) {
        const subAccounts = data.filter((a) => a.code.length > 1);
        setAccounts(subAccounts);
        const defaultAcc =
          subAccounts.find((a) => a.code === '110101') || subAccounts[0];
        if (defaultAcc) setSelectedAccountId(defaultAcc.id);
      }
      setLoadingAccounts(false);
    }
    loadAccounts();
  }, [org.id]);

  // 2. جلب حركات الحساب المختار وحساب الرصيد التراكمي
  const fetchStatement = useCallback(async () => {
    if (!selectedAccountId) return;
    setLoadingLedger(true);

    try {
      const selectedAcc = accounts.find((a) => a.id === selectedAccountId);
      const isDebitNature =
        selectedAcc?.account_type === 'asset' ||
        selectedAcc?.account_type === 'expense';

      const [entriesRes, linesRes, branchesRes] = await Promise.all([
        supabase
          .from('journal_entries')
          .select('id, entry_number, entry_date, description, branch_id, created_at')
          .eq('org_id', org.id)
          .eq('status', 'posted'),
        supabase
          .from('journal_lines')
          .select('id, entry_id, debit, credit, memo')
          .eq('account_id', selectedAccountId),
        supabase.from('branches').select('id, name').eq('org_id', org.id)
      ]);

      const entriesMap = {};
      (entriesRes.data || []).forEach((e) => {
        entriesMap[e.id] = e;
      });

      const branchesMap = {};
      (branchesRes.data || []).forEach((b) => {
        branchesMap[b.id] = b.name;
      });

      let rows = (linesRes.data || [])
        .map((line) => {
          const entry = entriesMap[line.entry_id];
          if (!entry) return null;
          return {
            id: line.id,
            entryNumber: entry.entry_number,
            entryDate: entry.entry_date,
            createdAt: entry.created_at,
            branchName: branchesMap[entry.branch_id] || 'الفرع الرئيسي',
            memo: line.memo || entry.description,
            debit: Number(line.debit || 0),
            credit: Number(line.credit || 0)
          };
        })
        .filter(Boolean);

      rows.sort((a, b) => {
        if (a.entryDate !== b.entryDate) {
          return a.entryDate.localeCompare(b.entryDate);
        }
        return new Date(a.createdAt) - new Date(b.createdAt);
      });

      let openingBalance = 0;
      const filteredRows = [];

      rows.forEach((r) => {
        const delta = isDebitNature ? r.debit - r.credit : r.credit - r.debit;

        if (dateFrom && r.entryDate < dateFrom) {
          openingBalance += delta;
          return;
        }
        if (dateTo && r.entryDate > dateTo) {
          return;
        }

        filteredRows.push(r);
      });

      let runningBalance = openingBalance;
      const finalRows = filteredRows.map((r) => {
        const delta = isDebitNature ? r.debit - r.credit : r.credit - r.debit;
        runningBalance += delta;
        return {
          ...r,
          runningBalance
        };
      });

      setTransactions({
        account: selectedAcc,
        isDebitNature,
        openingBalance,
        closingBalance: runningBalance,
        totalDebit: filteredRows.reduce((s, r) => s + r.debit, 0),
        totalCredit: filteredRows.reduce((s, r) => s + r.credit, 0),
        rows: finalRows
      });
    } finally {
      setLoadingLedger(false);
    }
  }, [selectedAccountId, accounts, org.id, dateFrom, dateTo]);

  useEffect(() => {
    if (accounts.length > 0 && selectedAccountId) {
      fetchStatement();
    }
  }, [accounts, selectedAccountId, fetchStatement]);

  // 3. دالة تصدير كشف الحساب إلى ملف Excel (CSV) بدعم كامل للعربية
  const handleExportCSV = () => {
    if (!transactions?.account || !transactions?.rows?.length) return;

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    const headers = [
      'التاريخ',
      'رقم القيد',
      'الفرع',
      'البيان التفصيلي',
      'مدين (ر.س)',
      'دائن (ر.س)',
      'الرصيد التراكمي (ر.س)'
    ];

    const openingRow = [
      dateFrom || '-',
      '-',
      '-',
      'الرصيد الافتتاحي للفترة',
      '0.00',
      '0.00',
      transactions.openingBalance.toFixed(2)
    ];

    const dataRows = transactions.rows.map((r) => [
      r.entryDate,
      r.entryNumber,
      r.branchName,
      r.memo,
      r.debit.toFixed(2),
      r.credit.toFixed(2),
      r.runningBalance.toFixed(2)
    ]);

    const closingRow = [
      dateTo || new Date().toISOString().split('T')[0],
      '-',
      '-',
      'الإجمالي والرصيد الختامي',
      transactions.totalDebit.toFixed(2),
      transactions.totalCredit.toFixed(2),
      transactions.closingBalance.toFixed(2)
    ];

    const csvContent = [
      [`كشف حساب: ${transactions.account.code} - ${transactions.account.name_ar}`, `المنشأة: ${org.name}`]
        .map(escapeCsv)
        .join(','),
      [],
      headers.map(escapeCsv).join(','),
      openingRow.map(escapeCsv).join(','),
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
      `كشف_حساب_${transactions.account.code}_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* الترويسة وأدوات الفلترة */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-800">
              دفتر الأستاذ العام وكشف الحساب التفصيلي
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              تتبع حركة كل صندوق وحساب مالي بالرصيد التراكمي المتحرك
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
              <span>تصدير Excel (CSV)</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة كشف الحساب</span>
            </button>
          </div>
        </div>

        {/* شريط اختيار الحساب والفترة */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-3 border-t border-slate-100">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              اختر الحساب أو الصندوق
            </label>
            {loadingAccounts ? (
              <div className="text-xs text-slate-400 py-2">جاري تحميل الحسابات...</div>
            ) : (
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name_ar}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              من تاريخ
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
              إلى تاريخ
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

      {/* ملخص أرصدة الحساب المختار */}
      {transactions?.account && !loadingLedger && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 mb-1">الرصيد الافتتاحي للفترة</div>
            <div className="text-xl font-extrabold font-mono text-slate-800">
              {transactions.openingBalance.toFixed(2)} <span className="text-xs font-sans">ر.س</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>إجمالي الحركات المدينة</span>
              <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-emerald-700">
              {transactions.totalDebit.toFixed(2)} <span className="text-xs font-sans">ر.س</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>إجمالي الحركات الدائنة</span>
              <ArrowUpRight className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-xl font-extrabold font-mono text-rose-700">
              {transactions.totalCredit.toFixed(2)} <span className="text-xs font-sans">ر.س</span>
            </div>
          </div>

          <div className="bg-indigo-600 rounded-2xl p-5 text-white shadow-sm">
            <div className="text-xs font-semibold text-indigo-100 mb-1">الرصيد الختامي الحالي</div>
            <div className="text-xl font-extrabold font-mono">
              {transactions.closingBalance.toFixed(2)}{' '}
              <span className="text-xs font-sans text-indigo-200">ر.س</span>
            </div>
          </div>
        </div>
      )}

      {/* جدول حركات كشف الحساب */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800 text-sm">
              سجل الحركات التفصيلي:{' '}
              <span className="text-indigo-700">
                {transactions?.account
                  ? `${transactions.account.code} - ${transactions.account.name_ar}`
                  : ''}
              </span>
            </h3>
          </div>
          <span className="text-xs text-slate-500 font-semibold">
            عدد الحركات: {transactions?.rows?.length || 0}
          </span>
        </div>

        {loadingLedger ? (
          <div className="p-12 flex items-center justify-center text-slate-500 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <span>جاري استخراج كشف الحساب...</span>
          </div>
        ) : !transactions?.rows || transactions.rows.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
            <Search className="w-6 h-6 text-slate-300" />
            <span>لا توجد حركات مسجلة على هذا الحساب في الفترة المحددة.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-xs">
                <tr>
                  <th className="py-3.5 px-5">التاريخ</th>
                  <th className="py-3.5 px-5">رقم القيد</th>
                  <th className="py-3.5 px-5">الفرع</th>
                  <th className="py-3.5 px-5">البيان التفصيلي</th>
                  <th className="py-3.5 px-5">مدين (+)</th>
                  <th className="py-3.5 px-5">دائن (-)</th>
                  <th className="py-3.5 px-5">الرصيد التراكمي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5 font-mono text-xs text-slate-600">
                      {row.entryDate}
                    </td>
                    <td className="py-3 px-5 font-mono text-xs font-bold text-indigo-700">
                      {row.entryNumber}
                    </td>
                    <td className="py-3 px-5 text-xs text-slate-600">{row.branchName}</td>
                    <td className="py-3 px-5 text-slate-800">{row.memo}</td>
                    <td className="py-3 px-5 font-mono text-emerald-700 font-semibold">
                      {row.debit > 0 ? row.debit.toFixed(2) : '0.00'}
                    </td>
                    <td className="py-3 px-5 font-mono text-rose-700 font-semibold">
                      {row.credit > 0 ? row.credit.toFixed(2) : '0.00'}
                    </td>
                    <td className="py-3 px-5 font-mono font-extrabold text-slate-900 bg-slate-50/60">
                      {row.runningBalance.toFixed(2)} ر.س
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}