import React, { useEffect, useState, useCallback } from 'react';
import {
  Receipt,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  Banknote,
  Building,
  Printer
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import {
  createExpenseVoucherAndEntry,
  createCashTransferEntry,
  listOrganizationVouchers
} from '../services/voucherService';
import VoucherPrintModal from './VoucherPrintModal';
import { currencyLabel, organizationRegion } from '../config/regions';
import {
  formatCurrency as formatLocalizedCurrency,
  formatDate as formatLocalizedDate
} from '../utils/formatters';

export default function ExpensesAndTransfers({ org, activeBranch }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const region = organizationRegion(org);
  const currency = currencyLabel(org, language);
  const formatCurrency = (value) => formatLocalizedCurrency(value, language, { currency: region.currency_code, currencySymbol: region.currency_symbol });
  const formatDate = (value) => formatLocalizedDate(value, language);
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
  const [vouchers, setVouchers] = useState([]);
  const [loadingVouchers, setLoadingVouchers] = useState(true);
  const [voucherError, setVoucherError] = useState('');
  const [printVoucher, setPrintVoucher] = useState(null);

  const loadVouchers = useCallback(async () => {
    try {
      const loadedVouchers = await listOrganizationVouchers(org.id);
      setVouchers(loadedVouchers);
      setVoucherError('');
    } catch (error) {
      setVouchers([]);
      setVoucherError(error.message || t('تعذر تحميل سجل السندات الصادرة.', 'Unable to load issued vouchers.'));
    } finally {
      setLoadingVouchers(false);
    }
  }, [org.id, t]);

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

  useEffect(() => {
    let active = true;
    listOrganizationVouchers(org.id)
      .then((loadedVouchers) => {
        if (!active) return;
        setVouchers(loadedVouchers);
        setVoucherError('');
      })
      .catch((error) => {
        if (!active) return;
        setVouchers([]);
        setVoucherError(error.message || t('تعذر تحميل سجل السندات الصادرة.', 'Unable to load issued vouchers.'));
      })
      .finally(() => {
        if (active) setLoadingVouchers(false);
      });

    return () => {
      active = false;
    };
  }, [org.id, t]);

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
        taxRate: region.tax_rate,
        description,
        entryDate
      });

      setPrintVoucher(res.voucher);
      loadVouchers();
      setSuccessInfo({
        type: 'expense',
        title: t(`تم إصدار سند الصرف ${res.journalEntry.entry_number} وترحيل القيد المزدوج تلقائياً!`, `Expense voucher ${res.journalEntry.entry_number} was issued and the journal entry posted automatically.`),
        line1: t(`• الطرف المدين: ${res.expenseAccountName} بصافي ${formatCurrency(res.netExpense)} ${
          res.vatAmount > 0 ? `+ ضريبة مدخلات ${formatCurrency(res.vatAmount)}` : '(بدون ضريبة)'
        }`, `• Debit: ${res.expenseAccountName}, net ${formatCurrency(res.netExpense)} ${
          res.vatAmount > 0 ? `+ input VAT ${formatCurrency(res.vatAmount)}` : '(no VAT)'
        }`),
        line2: t(`• الطرف الدائن (الصرف من): ${res.paymentAccountName} بإجمالي ${formatCurrency(res.totalAmount)}`, `• Credit (paid from): ${res.paymentAccountName}, total ${formatCurrency(res.totalAmount)}`)
      });

      setAmount('');
      setDescription('');
    } catch (err) {
      setErrorMsg(err.message || t('حدث خطأ أثناء تسجيل سند الصرف', 'An error occurred while recording the expense voucher.'));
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

      setPrintVoucher(res.voucher);
      loadVouchers();
      setSuccessInfo({
        type: 'transfer',
        title: t(`تم تنفيذ التحويل النقدي ${res.journalEntry.entry_number} وترحيله إلى دفتر الأستاذ!`, `Cash transfer ${res.journalEntry.entry_number} was completed and posted to the ledger.`),
        line1: t(`• الحساب المستلِم (مدين): ${res.toAccName} بمبلغ ${formatCurrency(res.amount)}`, `• Receiving account (debit): ${res.toAccName}, amount ${formatCurrency(res.amount)}`),
        line2: t(`• الحساب المحوِّل (دائن): ${res.fromAccName} بمبلغ ${formatCurrency(res.amount)}`, `• Transferring account (credit): ${res.fromAccName}, amount ${formatCurrency(res.amount)}`)
      });

      setTransferAmount('');
      setTransferNotes('');
    } catch (err) {
      setErrorMsg(err.message || t('حدث خطأ أثناء تسجيل التحويل النقدي', 'An error occurred while recording the cash transfer.'));
    } finally {
      setSubmitting(false);
    }
  };

  const numericAmount = parseFloat(amount) || 0;
  const previewNet = hasVat ? numericAmount / (1 + region.tax_rate / 100) : numericAmount;
  const previewVat = hasVat ? numericAmount - previewNet : 0;

  return (
    <div className="space-y-6" dir={dir}>
      {/* الترويسة وأزرار التبديل */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">{t('سندات الصرف والتحويلات النقدية', 'Expenses and Cash Transfers')}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('إثبات المصروفات التشغيلية وتوريد الكاش بين الصناديق والبنوك بقيود مزدوجة آلية • الفرع النشط:', 'Record operating expenses and transfer cash between accounts with automatic double-entry posting • Active branch:')}{' '}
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
            <span>{t('سند صرف / مصروف', 'Expense Voucher')}</span>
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
            <span>{t('تحويل نقدي / توريد للبنك', 'Cash Transfer / Bank Deposit')}</span>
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
          <span>{t('جاري تحميل الحسابات المالية...', 'Loading financial accounts...')}</span>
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
                {t('بند المصروف (الطرف المدين)', 'Expense Category (Debit)')}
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
                {t('حساب السداد (الصندوق أو البنك - الطرف الدائن)', 'Payment Account (Cash or Bank - Credit)')}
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
                {t('المبلغ المدفوع', 'Amount Paid')} ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder={t('مثال: 1150.00', 'e.g. 1150.00')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {t('تاريخ السند', 'Voucher Date')}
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
                {t('البيان / تفاصيل المصروف', 'Description / Expense Details')}
              </label>
              <input
                type="text"
                required
                placeholder={t('مثال: سداد فاتورة كهرباء شهر نوفمبر / شراء مستلزمات تشغيلية...', 'e.g. November electricity bill / operating supplies...')}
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
                {t('المبلغ شامل ضريبة القيمة المضافة', 'Amount includes VAT')} ({region.tax_rate}%)
              </span>
            </label>

            {numericAmount > 0 && (
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="text-slate-600">
                  {t('صافي المصروف:', 'Net expense:')} <strong className="text-slate-900">{formatCurrency(previewNet)}</strong>
                </span>
                <span className="text-amber-700">
                  {t('الضريبة', 'VAT')} ({region.tax_rate}%): <strong>{formatCurrency(previewVat)}</strong>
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
              <span>{submitting ? t('جاري الترحيل...', 'Posting...') : t('حفظ سند الصرف وترحيل القيد', 'Save Expense Voucher and Post Entry')}</span>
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
                {t('من حساب (الصندوق المحوِّل - دائن)', 'From Account (Transferring Account - Credit)')}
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
                {t('إلى حساب (البنك أو الصندوق المستلِم - مدين)', 'To Account (Receiving Bank or Cash - Debit)')}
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
                {t('مبلغ التحويل / الإيداع', 'Transfer / Deposit Amount')} ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder={t('مثال: 200.00', 'e.g. 200.00')}
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {t('تاريخ التحويل', 'Transfer Date')}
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
                {t('ملاحظات / رقم إيصال الإيداع البنكي', 'Notes / Bank Deposit Receipt Number')}
              </label>
              <input
                type="text"
                placeholder={t('مثال: إيداع مبيعات الكاش اليومية في حساب البنك...', 'e.g. Deposit daily cash sales into the bank account...')}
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
              <span>{submitting ? t('جاري التنفيذ...', 'Processing...') : t('تنفيذ التحويل وترحيل القيد', 'Complete Transfer and Post Entry')}</span>
            </button>
          </div>
        </form>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5">
          <h3 className="text-base font-bold text-slate-800">{t('سجل السندات الصادرة', 'Issued Vouchers')}</h3>
          <p className="mt-1 text-xs text-slate-500">{t('سندات الصرف والتحويل المسجلة لهذه المنشأة', 'Expense and transfer vouchers recorded for this organization.')}</p>
        </div>
        {voucherError && (
          <div role="alert" className="border-b border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">
            {voucherError}
          </div>
        )}
        {loadingVouchers ? (
          <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            {t('جاري تحميل السجل...', 'Loading records...')}
          </div>
        ) : vouchers.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-start text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-bold">{t('رقم السند', 'Voucher Number')}</th>
                  <th className="px-5 py-3 font-bold">{t('النوع', 'Type')}</th>
                  <th className="px-5 py-3 font-bold">{t('التاريخ', 'Date')}</th>
                  <th className="px-5 py-3 font-bold">{t('الفرع', 'Branch')}</th>
                  <th className="px-5 py-3 font-bold">{t('المبلغ', 'Amount')}</th>
                  <th className="px-5 py-3 font-bold">{t('الإجراء', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vouchers.map((voucher) => (
                  <tr key={voucher.voucherNumber} className="text-slate-700">
                    <td className="px-5 py-3 font-mono font-semibold" dir="ltr">
                      {voucher.voucherNumber}
                    </td>
                    <td className="px-5 py-3">
                      {voucher.type === 'transfer' ? t('تحويل نقدي', 'Cash Transfer') : t('سند صرف', 'Expense Voucher')}
                    </td>
                    <td className="px-5 py-3">{formatDate(voucher.entryDate)}</td>
                    <td className="px-5 py-3">{voucher.branchName}</td>
                    <td className="px-5 py-3 font-semibold">
                      {formatCurrency(voucher.amount)}
                    </td>
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => setPrintVoucher(voucher)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-50"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        {t('عرض / طباعة', 'View / Print')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-8 text-center text-sm text-slate-500">{t('لا توجد سندات صادرة حتى الآن.', 'No vouchers have been issued yet.')}</p>
        )}
      </section>

      {printVoucher && (
        <VoucherPrintModal
          voucher={printVoucher}
          org={org}
          onClose={() => setPrintVoucher(null)}
        />
      )}
    </div>
  );
}