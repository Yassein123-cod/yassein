import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FilePlus2, Loader2, Receipt, ShoppingBag } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatCurrency as formatLocalizedCurrency, formatDate, formatNumber } from '../utils/formatters';
import { currencyLabel, organizationRegion } from '../config/regions';

function localDateString() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function PurchasesManager({ org, branches = [], activeBranch }) {
  const { language, t } = useLanguage();
  const region = organizationRegion(org);
  const currency = currencyLabel(org, language);
  const formatCurrency = (value) => formatLocalizedCurrency(value, language, { currency: region.currency_code, currencySymbol: region.currency_symbol });
  const [suppliers, setSuppliers] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [supplierNames, setSupplierNames] = useState({});
  const [branchId, setBranchId] = useState(activeBranch?.id || '');
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(localDateString);
  const [description, setDescription] = useState('');
  const [netAmount, setNetAmount] = useState('');
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const activeCashAccountId = activeBranch?.cash_account_id;

  const expenseAccounts = useMemo(
    () => accounts.filter((account) => account.account_type === 'expense' || account.code === '1104'),
    [accounts]
  );
  const paymentAccounts = useMemo(
    () => accounts.filter((account) =>
      account.code === '2102' ||
      (account.account_type === 'asset' && (
        (account.code.startsWith('1101') && account.code.length >= 6) ||
        account.code === '1102'
      ))
    ),
    [accounts]
  );
  const net = Number(netAmount) || 0;
  const vatAmount = Math.round(net * region.tax_rate) / 100;
  const totalAmount = Math.round((net + vatAmount) * 100) / 100;

  const loadInvoices = useCallback(async () => {
    const { data, error: invoiceError } = await supabase
      .from('purchase_invoices')
      .select('id, supplier_id, invoice_number, invoice_date, description, subtotal, vat_amount, total_amount, journal_entry_id')
      .eq('org_id', org.id)
      .order('invoice_date', { ascending: false })
      .limit(100);
    if (invoiceError) throw invoiceError;
    const rows = data || [];
    const supplierIds = [...new Set(rows.map((row) => row.supplier_id))];
    let names = {};
    if (supplierIds.length) {
      const { data: partners, error: partnerError } = await supabase
        .from('business_partners')
        .select('id, name')
        .eq('org_id', org.id)
        .in('id', supplierIds);
      if (partnerError) throw partnerError;
      names = Object.fromEntries((partners || []).map((partner) => [partner.id, partner.name]));
    }
    return { rows, supplierNames: names };
  }, [org.id]);

  const loadFormData = useCallback(async () => {
    const [accountsResult, suppliersResult] = await Promise.all([
      supabase.from('accounts').select('id, code, name_ar, account_type').eq('org_id', org.id).order('code'),
      supabase.from('business_partners').select('id, name').eq('org_id', org.id).eq('partner_type', 'supplier').order('name')
    ]);
    if (accountsResult.error) throw accountsResult.error;
    if (suppliersResult.error) throw suppliersResult.error;
    return {
      accounts: accountsResult.data || [],
      suppliers: suppliersResult.data || []
    };
  }, [org.id]);

  useEffect(() => {
    let active = true;
    Promise.all([loadFormData(), loadInvoices()])
      .then(([formData, invoiceData]) => {
        if (active) {
          const loadedAccounts = formData.accounts;
          setAccounts(loadedAccounts);
          setSuppliers(formData.suppliers);
          setExpenseAccountId((current) =>
            current ||
            loadedAccounts.find((account) => account.account_type === 'expense')?.id ||
            loadedAccounts.find((account) => account.code === '1104')?.id ||
            ''
          );
          setPaymentAccountId((current) =>
            current ||
            loadedAccounts.find((account) => account.id === activeCashAccountId)?.id ||
            loadedAccounts.find((account) => account.code === '1102')?.id ||
            loadedAccounts.find((account) => account.code === '2102')?.id ||
            ''
          );
          if (formData.suppliers[0]) {
            setSupplierId((current) => current || formData.suppliers[0].id);
          }
          setInvoices(invoiceData.rows);
          setSupplierNames(invoiceData.supplierNames);
          setError('');
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || t('تعذر تحميل بيانات المشتريات.', 'Unable to load purchase data.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeCashAccountId, loadFormData, loadInvoices, t]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const parsedAmount = Number(netAmount);
    if (
      !branchId ||
      !supplierId ||
      !invoiceNumber.trim() ||
      !expenseAccountId ||
      !paymentAccountId ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0 ||
      Math.abs(parsedAmount * 100 - Math.round(parsedAmount * 100)) > 1e-7
    ) {
      setError(t('أكمل بيانات الفاتورة وأدخل مبلغاً صحيحاً قبل الضريبة.', 'Complete the invoice details and enter a valid pre-tax amount.'));
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: rpcError } = await supabase.rpc('post_purchase_invoice', {
        p_org_id: org.id,
        p_branch_id: branchId,
        p_supplier_id: supplierId,
        p_invoice_number: invoiceNumber.trim(),
        p_invoice_date: invoiceDate,
        p_description: description.trim(),
        p_net_amount: parsedAmount,
        p_expense_account_id: expenseAccountId,
        p_payment_account_id: paymentAccountId
      });
      if (rpcError) throw rpcError;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.invoice_id || !result?.entry_number) {
        throw new Error(t('لم تُرجع قاعدة البيانات نتيجة ترحيل صالحة.', 'The database did not return a valid posting result.'));
      }
      setSuccess(t(
        `رُحّلت الفاتورة ${invoiceNumber} بالقيد ${result.entry_number}. الإجمالي ${formatCurrency(result.total_amount, language)}.`,
        `Invoice ${invoiceNumber} posted as entry ${result.entry_number}. Total ${formatCurrency(result.total_amount, language)}.`
      ));
      setInvoiceNumber('');
      setDescription('');
      setNetAmount('');
      const invoiceData = await loadInvoices();
      setInvoices(invoiceData.rows);
      setSupplierNames(invoiceData.supplierNames);
    } catch (submitError) {
      setError(submitError.message || t('تعذر ترحيل فاتورة المشتريات.', 'Unable to post the purchase invoice.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><ShoppingBag className="h-5 w-5" /></span>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{t('فاتورة مشتريات / مصروف مباشر', 'Purchase invoice / direct expense')}</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">{t('تُحسب ضريبة المدخلات وتُرحّل الفاتورة والقيد المزدوج معاً.', 'Input VAT is calculated and the invoice and balanced journal entry post atomically.')} ({region.tax_rate}%)</p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-5 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" />{t('جاري تحميل الحسابات والموردين...', 'Loading accounts and suppliers...')}</div>
        ) : (
          <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs font-bold text-slate-700">
              {t('المورد *', 'Supplier *')}
              <select required value={supplierId} onChange={(event) => setSupplierId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر المورد', 'Select supplier')}</option>
                {suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('رقم فاتورة المورد *', 'Supplier invoice number *')}
              <input required value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('تاريخ الفاتورة *', 'Invoice date *')}
              <input required type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('الفرع *', 'Branch *')}
              <select required value={branchId} onChange={(event) => setBranchId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('حساب المصروف / المشتريات *', 'Expense / purchases account *')}
              <select required value={expenseAccountId} onChange={(event) => setExpenseAccountId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر الحساب المدين', 'Select debit account')}</option>
                {expenseAccounts.map((account) => <option value={account.id} key={account.id}>{account.code} - {account.name_ar}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('الدفع من / حساب الموردين *', 'Paid from / supplier payable *')}
              <select required value={paymentAccountId} onChange={(event) => setPaymentAccountId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر حساب الدائن', 'Select credit account')}</option>
                {paymentAccounts.map((account) => <option value={account.id} key={account.id}>{account.code} - {account.name_ar}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('المبلغ قبل الضريبة', 'Pre-tax amount')} ({currency}) *
              <input required type="number" min="0.01" step="0.01" value={netAmount} onChange={(event) => setNetAmount(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-700 md:col-span-2 xl:col-span-2">
              {t('البيان', 'Description')}
              <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('مثال: مشتريات تشغيلية', 'e.g. Operating supplies')} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs md:col-span-2 xl:col-span-3">
              <span>{t('ضريبة المدخلات', 'Input VAT')} {region.tax_rate}%: <strong className="font-mono">{formatNumber(vatAmount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
              <span>{t('الإجمالي', 'Total')}: <strong className="font-mono text-emerald-800">{formatNumber(totalAmount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</strong></span>
              <button type="submit" disabled={saving || !suppliers.length || !expenseAccounts.length || !paymentAccounts.length || !branches.length} className="ms-auto inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 font-bold text-white disabled:opacity-50">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}
                {saving ? t('جاري الترحيل...', 'Posting...') : t('حفظ وترحيل الفاتورة', 'Save and post invoice')}
              </button>
            </div>
          </form>
        )}
        {!loading && !suppliers.length && (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t('أضف المورد أولاً من قسم المشتريات لبدء تسجيل الفواتير.', 'Add a supplier in Purchases before recording invoices.')}</p>
        )}
        {error && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {success && <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-100 p-5">
          <Receipt className="h-4 w-4 text-emerald-700" />
          <h3 className="font-bold text-slate-900">{t('سجل فواتير المشتريات', 'Purchase invoice register')}</h3>
        </div>
        {invoices.length === 0 ? (
          <p className="p-9 text-center text-sm text-slate-500">{t('لا توجد فواتير مشتريات مسجلة.', 'No purchase invoices have been recorded.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-start text-sm">
              <thead className="bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3">{t('رقم الفاتورة', 'Invoice number')}</th>
                  <th className="px-5 py-3">{t('المورد', 'Supplier')}</th>
                  <th className="px-5 py-3">{t('التاريخ', 'Date')}</th>
                  <th className="px-5 py-3">{t('قبل الضريبة', 'Pre-tax')}</th>
                  <th className="px-5 py-3">{t('ضريبة المدخلات', 'Input VAT')}</th>
                  <th className="px-5 py-3">{t('الإجمالي', 'Total')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td className="px-5 py-3.5 font-mono font-semibold">{invoice.invoice_number}</td>
                    <td className="px-5 py-3.5">{supplierNames[invoice.supplier_id] || '—'}</td>
                    <td className="px-5 py-3.5">{formatDate(invoice.invoice_date, language)}</td>
                    <td className="px-5 py-3.5 font-mono">{formatCurrency(invoice.subtotal, language)}</td>
                    <td className="px-5 py-3.5 font-mono">{formatCurrency(invoice.vat_amount, language)}</td>
                    <td className="px-5 py-3.5 font-mono font-bold text-emerald-800">{formatCurrency(invoice.total_amount, language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
