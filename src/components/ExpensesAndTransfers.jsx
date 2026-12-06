import React, { useEffect, useState, useCallback } from 'react';
import {
  Receipt,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  Banknote,
  Building
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  createExpenseVoucherAndEntry,
  createCashTransferEntry
} from '../services/voucherService';

export default function ExpensesAndTransfers({ org, activeBranch }) {
  const [mode, setMode] = useState('expense'); // 'expense' | 'transfer'
  const [expenseAccounts, setExpenseAccounts] = useState([]);
  const [liquidityAccounts, setLiquidityAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  // حقول سند الصرف
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [hasVat, setHasVat] = useState(true);
  const [description, setDescription] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().split('T')[0]);

  // حقول التحويل النقدي
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNotes, setTransferNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [successInfo, setSuccessInfo] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    const { data } = await supabase
      .from('accounts')
      .select('id, code, name_ar, account_type')
      .eq('org_id', org.id)
      .order('code', { ascending: true });

    if (data) {
      const expenses = data.filter((a) => a.account_type === 'expense' && a.code.length >= 4);
      const liquidity = data.filter(
        (a) =>
          (a.code.startsWith('1101') && a.code.length >= 6) ||
          a.code === '1102'
      );

      setExpenseAccounts(expenses);
      setLiquidityAccounts(liquidity);

      if (expenses.length > 0 && !expenseAccountId) {
        setExpenseAccountId(expenses[0].id);
      }

      // اختيار صندوق الفرع النشط افتراضياً للدفع أو التحويل منه
      const defaultBranchCash =
        liquidity.find((a) => a.id === activeBranch.cash_account_id) || liquidity[0];

      if (defaultBranchCash) {
        setPaymentAccountId(defaultBranchCash.id);
        setFromAccountId(defaultBranchCash.id);
      }

      const bankAcc = liquidity.find((a) => a.code === '1102');
      if (bankAcc) {
        setToAccountId(bankAcc.id);
      } else if (liquidity.length > 1) {
        setToAccountId(liquidity[1].id);
      }
    }
    setLoadingAccounts(false);
  }, [org.id, activeBranch.cash_account_id]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const handleExpenseSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setSuccessInfo(null);

    try {
      const res = await createExpenseVoucherAndEntry({
        orgId: org.id,
        branch: activeBranch,
        expenseAccountId,
        paymentAccountId,
        amount,
        hasVat,
        description,
        entryDate
      });

      setSuccessInfo({
        type: 'expense',
        title: `تم إصدار سند الصرف ${res.journalEntry.entry_number} وترحيل القيد المزدوج تلقائياً!`,
        line1: `• الطرف المدين: ${res.expenseAccountName} بصافي ${res.netExpense.toFixed(2)} ر.س ${
          res.vatAmount > 0 ? `+ ضريبة مدخلات ${res.vatAmount.toFixed(2)} ر.س` : '(بدون ضريبة)'
        }`,
        line2: `• الطرف الدائن (الصرف من): ${res.paymentAccountName} بإجمالي ${res.totalAmount.toFixed(2)} ر.س`
      });

      setAmount('');
      setDescription('');
    } catch (err) {
      setErrorMsg(err.message || 'حدث خطأ أثناء تسجيل سند الصرف');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransferSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setSuccessInfo(null);

    try {
      const res = await createCashTransferEntry({
        orgId: org.id,
        branch: activeBranch,
        fromAccountId,
        toAccountId,
        amount: transferAmount,
        notes: transferNotes,
        entryDate
      });

      setSuccessInfo({
        type: 'transfer',
        title: `تم تنفيذ التحويل النقدي ${res.journalEntry.entry_number} وترحيله إلى دفتر الأستاذ!`,
        line1: `• الحساب المستلِم (مدين): ${res.toAccName} بمبلغ ${res.amount.toFixed(2)} ر.س`,
        line2: `• الحساب المحوِّل (دائن): ${res.fromAccName} بمبلغ ${res.amount.toFixed(2)} ر.س`
      });

      setTransferAmount('');
      setTransferNotes('');
    } catch (err) {
      setErrorMsg(err.message || 'حدث خطأ أثناء تسجيل التحويل النقدي');
    } finally {
      setSubmitting(false);
    }
  };

  const numericAmount = parseFloat(amount) || 0;
  const previewNet = hasVat ? numericAmount / 1.15 : numericAmount;
  const previewVat = hasVat ? numericAmount - previewNet : 0;

  return (
    <div className="space-y-6">
      {/* الترويسة وأزرار التبديل */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">سندات الصرف والتحويلات النقدية</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            إثبات المصروفات التشغيلية وتوريد الكاش بين الصناديق والبنوك بقيود مزدوجة آلية • الفرع النشط:{' '}
            <span className="font-bold text-indigo-600">{activeBranch.name}</span>
          </p>
        </div>

        <div className="flex bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('expense');
              setSuccessInfo(null);
              setErrorMsg('');
            }}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              mode === 'expense'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>سند صرف / مصروف</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('transfer');
              setSuccessInfo(null);
              setErrorMsg('');
            }}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              mode === 'transfer'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>تحويل نقدي / توريد للبنك</span>
          </button>
        </div>
      </div>

      {/* إشعار النجاح */}
      {successInfo && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex items-start gap-4">
          <div className="bg-emerald-600 text-white p-2.5 rounded-xl shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1 text-sm">
            <div className="font-bold text-emerald-900 text-base">{successInfo.title}</div>
            <div className="text-emerald-800">{successInfo.line1}</div>
            <div className="text-emerald-700 text-xs">{successInfo.line2}</div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {loadingAccounts ? (
        <div className="bg-white rounded-2xl p-12 flex items-center justify-center text-slate-500 gap-2 text-sm border border-slate-200/80">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          <span>جاري تحميل الحسابات المالية...</span>
        </div>
      ) : mode === 'expense' ? (
        /* نموذج سند الصرف */
        <form
          onSubmit={handleExpenseSubmit}
          className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                بند المصروف (الطرف المدين)
              </label>
              <select
                required
                value={expenseAccountId}
                onChange={(e) => setExpenseAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {expenseAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                حساب السداد (الصندوق أو البنك - الطرف الدائن)
              </label>
              <select
                required
                value={paymentAccountId}
                onChange={(e) => setPaymentAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {liquidityAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                المبلغ المدفوع (ر.س)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="مثال: 1150.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                تاريخ السند
              </label>
              <input
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                البيان / تفاصيل المصروف
              </label>
              <input
                type="text"
                required
                placeholder="مثال: سداد فاتورة كهرباء شهر نوفمبر / شراء مستلزمات تشغيلية..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          {/* خيار الضريبة ومعاينة الحسبة */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hasVat}
                onChange={(e) => setHasVat(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-xs font-bold text-slate-700">
                المبلغ شامل ضريبة القيمة المضافة (15% ضريبة مدخلات قابلة للاسترداد)
              </span>
            </label>

            {numericAmount > 0 && (
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="text-slate-600">
                  صافي المصروف: <strong className="text-slate-900">{previewNet.toFixed(2)} ر.س</strong>
                </span>
                <span className="text-amber-700">
                  الضريبة (15%): <strong>{previewVat.toFixed(2)} ر.س</strong>
                </span>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer"
            >
              <Banknote className="w-4 h-4" />
              <span>{submitting ? 'جاري الترحيل...' : 'حفظ سند الصرف وترحيل القيد'}</span>
            </button>
          </div>
        </form>
      ) : (
        /* نموذج التحويل النقدي */
        <form
          onSubmit={handleTransferSubmit}
          className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                من حساب (الصندوق المحوِّل - دائن)
              </label>
              <select
                required
                value={fromAccountId}
                onChange={(e) => setFromAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {liquidityAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                إلى حساب (البنك أو الصندوق المستلِم - مدين)
              </label>
              <select
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {liquidityAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                مبلغ التحويل / الإيداع (ر.س)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="مثال: 200.00"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                تاريخ التحويل
              </label>
              <input
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ملاحظات / رقم إيصال الإيداع البنكي
              </label>
              <input
                type="text"
                placeholder="مثال: إيداع مبيعات الكاش اليومية في حساب البنك..."
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-bold rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer"
            >
              <Building className="w-4 h-4" />
              <span>{submitting ? 'جاري التنفيذ...' : 'تنفيذ التحويل وترحيل القيد'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}