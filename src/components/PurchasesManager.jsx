import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Copy, ExternalLink, Eye, FilePlus2, Loader2, Paperclip, Pencil, Plus, Printer, Receipt, ShoppingBag, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatCurrency as formatLocalizedCurrency, formatDate, formatNumber } from '../utils/formatters';
import { currencyLabel, organizationRegion } from '../config/regions';
import InvoiceOcrCapture from './InvoiceOcrCapture';
import AnomalyWarnings from './AnomalyWarnings';
import AnomalyAlertsPanel from './AnomalyAlertsPanel';
import PurchasePrintModal from './PurchasePrintModal';
import DeleteInvoiceDialog from './DeleteInvoiceDialog';
import { alertsSignature } from '../services/anomalyDetection';
import { canDuplicatePurchaseAtRate, loadPurchaseRegister, mutatePurchaseInvoice } from '../services/purchaseRegister';
import { matchSupplier, suggestExpenseAccount, summarizeItems } from '../services/invoiceOcrService';
import {
  getAttachmentUrl,
  recordAnomalyAlerts,
  runInvoiceChecks,
  uploadInvoiceAttachment
} from '../services/invoiceReviewService';

function localDateString() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function AttachmentLink({ path, label }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { t } = useLanguage();
  const open = async () => {
    setBusy(true);
    setFailed(false);
    try {
      window.open(await getAttachmentUrl(path), '_blank', 'noopener,noreferrer');
    } catch (error) {
      console.error('Purchase attachment:', error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span>
    <button type="button" onClick={open} disabled={busy} className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline disabled:opacity-50">
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
      {label}
    </button>
    {failed && <span role="alert" className="block text-xs text-rose-700">{t('تعذر فتح المرفق.', 'Unable to open the attachment.')}</span>}
    </span>
  );
}

export default function PurchasesManager({ org, branches = [], activeBranch, isOwner = false, canManagePurchase = false, onOpenSettings, mode = 'list', onOpenCreate, onOpenEdit, onBackToList, successMessage = '', duplicateInvoice = null, editInvoice = null }) {
  const isCreateMode = mode === 'create';
  const isEditing = Boolean(editInvoice);
  const sourceInvoice = editInvoice || duplicateInvoice;
  const { language, t } = useLanguage();
  const region = organizationRegion(org);
  const currency = currencyLabel(org, language);
  const formatCurrency = (value) => formatLocalizedCurrency(value, language, { currency: region.currency_code, currencySymbol: region.currency_symbol });
  const [suppliers, setSuppliers] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [invoiceSuppliers, setInvoiceSuppliers] = useState({});
  const [printSelection, setPrintSelection] = useState(null);
  const [deletingInvoice, setDeletingInvoice] = useState(null);
  const [duplicateNotice, setDuplicateNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [branchId, setBranchId] = useState(sourceInvoice?.branch_id || activeBranch?.id || '');
  const [supplierId, setSupplierId] = useState(sourceInvoice?.supplier_id || '');
  const [invoiceNumber, setInvoiceNumber] = useState(editInvoice?.invoice_number || '');
  const [invoiceDate, setInvoiceDate] = useState(editInvoice?.invoice_date || localDateString);
  const [description, setDescription] = useState(sourceInvoice?.description || '');
  const [netAmount, setNetAmount] = useState(sourceInvoice ? String(sourceInvoice.subtotal) : '');
  const [editedVat, setEditedVat] = useState(editInvoice ? String(editInvoice.vat_amount) : '');
  const [keepAttachment, setKeepAttachment] = useState(Boolean(editInvoice?.attachment_url));
  const [expenseAccountId, setExpenseAccountId] = useState(sourceInvoice?.expense_account_id || '');
  const [paymentAccountId, setPaymentAccountId] = useState(sourceInvoice?.payment_account_id || '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [ocrData, setOcrData] = useState(null);
  const [ocrReview, setOcrReview] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [unavailableChecks, setUnavailableChecks] = useState([]);
  const [pendingSignature, setPendingSignature] = useState('');
  const [alertsRefresh, setAlertsRefresh] = useState(0);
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
  const vatAmount = isEditing ? Number(editedVat) : Math.round(net * region.tax_rate) / 100;
  const totalAmount = Math.round((net + vatAmount) * 100) / 100;

  const loadInvoices = useCallback(async () => {
    return loadPurchaseRegister(supabase, org.id);
  }, [org.id]);

  const loadFormData = useCallback(async () => {
    const [accountsResult, suppliersResult] = await Promise.all([
      supabase.from('accounts')
        .select('id, code, name_ar, account_type')
        .eq('org_id', org.id)
        .eq('is_active', true)
        .eq('is_group', false)
        .order('code'),
      supabase.from('business_partners').select('id, name, tax_number').eq('org_id', org.id).eq('partner_type', 'supplier').order('name')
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
    setLoading(true);
    const request = isCreateMode
      ? loadFormData().then((formData) => ({ formData }))
      : loadInvoices().then((invoiceData) => ({ invoiceData }));
    request
      .then(({ formData, invoiceData }) => {
        if (active) {
          if (formData) {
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
          }
          if (invoiceData) {
            setInvoices(invoiceData.rows);
            setInvoiceSuppliers(invoiceData.suppliers);
          }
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
  }, [isCreateMode, activeCashAccountId, loadFormData, loadInvoices, t]);

  const buildCheckInput = (values) => {
    const supplier = suppliers.find((item) => item.id === values.supplierId);
    const netValue = Number(values.netAmount);
    const validNet = Number.isFinite(netValue) && netValue > 0;
    return {
      orgId: org.id,
      branchId: values.branchId,
      supplier: {
        id: values.supplierId || '',
        name: supplier?.name || values.ocr?.supplierName || '',
        taxNumber: supplier?.tax_number || values.ocr?.supplierTaxNumber || ''
      },
      invoiceNumber: values.invoiceNumber,
      invoiceDate: values.invoiceDate,
      expenseAccountId: values.expenseAccountId,
      netAmount: validNet ? netValue : null,
      ocr: values.ocr,
      excludePurchaseId: editInvoice?.id,
      postedTotal: validNet && Number.isFinite(vatAmount) ? Math.round((netValue + vatAmount) * 100) / 100 : null
    };
  };

  const runChecks = async (values) => {
    const result = await runInvoiceChecks(buildCheckInput(values));
    setAlerts(result.alerts);
    setUnavailableChecks(result.unavailable);
    return result;
  };

  const purchaseMutationError = (failure) => {
    const message = String(failure?.message || '');
    if (/PURCHASE_RECONCILED/.test(message)) return t('لا يمكن تغيير أو حذف فاتورة مرتبطة بتسوية بنكية.', 'A bank-reconciled purchase cannot be changed or deleted.');
    if (/PURCHASE_CHANGED/.test(message)) return t('تغيرت الفاتورة؛ أعد تحميل السجل ثم حاول مجدداً.', 'The invoice changed; reload the register and try again.');
    if (/PURCHASE_ENTRY_INVALID/.test(message)) return t('القيد المرتبط غير مطابق للفاتورة؛ راجع المسؤول قبل المتابعة.', 'The linked journal entry does not match the invoice; contact an administrator.');
    if (/PURCHASE_PERMISSION_DENIED/.test(message)) return t('لا تملك صلاحية تعديل أو حذف الفاتورة.', 'You do not have permission to change or delete this invoice.');
    if (/PURCHASE_NOT_FOUND/.test(message)) return t('الفاتورة غير موجودة؛ أعد تحميل السجل.', 'The invoice was not found; reload the register.');
    if (/PURCHASE_ATTACHMENT_UNAVAILABLE/.test(message)) return t('إرفاق الملفات غير متاح في قاعدة البيانات الحالية؛ راجع المسؤول.', 'Attachments are unavailable in the current database; contact an administrator.');
    if (/PURCHASE_VAT_ACCOUNT_MISSING|INVALID_PURCHASE_ACCOUNT/.test(message)) return t('تحقق من حسابات المصروف والدفع وضريبة المدخلات النشطة.', 'Check the active expense, payment, and input VAT accounts.');
    if (failure?.code === 'PGRST202' || /mutate_purchase_invoice/.test(message)) return t('تحديث المشتريات غير متاح؛ يلزم تطبيق ترحيل قاعدة البيانات بعد تأمين الصلاحيات.', 'Purchase changes are unavailable; the database migration must be applied after securing permissions.');
    return '';
  };

  const applyOcrResult = async ({ prepared, extracted }) => {
    setAttachment(prepared);
    setAlerts([]);
    setUnavailableChecks([]);
    setPendingSignature('');
    setError('');
    setSuccess('');
    if (!extracted) {
      setOcrData(null);
      setOcrReview(null);
      return;
    }

    const supplierMatch = matchSupplier(extracted, suppliers);
    const accountMatch = suggestExpenseAccount(extracted.expenseCategory, expenseAccounts);
    const hasSupplierIdentity = Boolean(extracted.supplierName || extracted.supplierTaxNumber);
    const values = {
      // A read supplier that is not registered must never silently fall back to another supplier.
      supplierId: supplierMatch?.id ?? (hasSupplierIdentity ? '' : supplierId),
      invoiceNumber: extracted.invoiceNumber || invoiceNumber,
      invoiceDate: extracted.invoiceDate || invoiceDate,
      netAmount: extracted.netAmount !== null ? String(extracted.netAmount) : netAmount,
      expenseAccountId: accountMatch?.id || expenseAccountId,
      description: extracted.description || summarizeItems(extracted.items) || description,
      branchId,
      ocr: extracted
    };
    setSupplierId(values.supplierId);
    setInvoiceNumber(values.invoiceNumber);
    setInvoiceDate(values.invoiceDate);
    setNetAmount(values.netAmount);
    setExpenseAccountId(values.expenseAccountId);
    setDescription(values.description);
    setOcrData(extracted);
    setOcrReview({ supplierMatched: Boolean(supplierMatch), accountMatched: Boolean(accountMatch) });
    try {
      await runChecks(values);
    } catch {
      setUnavailableChecks(['duplicates']);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const parsedAmount = Number(netAmount);
    if (
      !branches.some((branch) => branch.id === branchId) ||
      !suppliers.some((supplier) => supplier.id === supplierId) ||
      !invoiceNumber.trim() ||
      !expenseAccounts.some((account) => account.id === expenseAccountId) ||
      !paymentAccounts.some((account) => account.id === paymentAccountId) ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0 ||
      Math.abs(parsedAmount * 100 - Math.round(parsedAmount * 100)) > 1e-7 ||
      (isEditing && (editedVat.trim() === '' || !Number.isFinite(vatAmount) || vatAmount < 0 ||
        Math.abs(vatAmount * 100 - Math.round(vatAmount * 100)) > 1e-7))
    ) {
      setError(t('أكمل بيانات الفاتورة وأدخل مبلغاً صحيحاً قبل الضريبة.', 'Complete the invoice details and enter a valid pre-tax amount.'));
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      // Smart checks run on every save; warnings must be acknowledged by pressing save a second time.
      const { alerts: found } = await runChecks({
        supplierId, invoiceNumber, invoiceDate, netAmount, expenseAccountId, branchId, ocr: ocrData
      });
      const signature = alertsSignature(found);
      if (found.length && signature !== pendingSignature) {
        setPendingSignature(signature);
        return;
      }

      const attachmentPath = attachment
        ? await uploadInvoiceAttachment({
          orgId: org.id,
          blob: attachment.blob,
          mimeType: attachment.mimeType,
          extension: attachment.extension
        })
        : (isEditing && keepAttachment ? editInvoice.attachment_url : null);

      const payload = {
        p_org_id: org.id,
        p_branch_id: branchId,
        p_supplier_id: supplierId,
        p_invoice_number: invoiceNumber.trim(),
        p_invoice_date: invoiceDate,
        p_description: description.trim(),
        p_net_amount: parsedAmount,
        p_expense_account_id: expenseAccountId,
        p_payment_account_id: paymentAccountId,
        ...(attachmentPath ? { p_attachment_url: attachmentPath } : {})
      };
      let result;
      if (isEditing) {
        result = await mutatePurchaseInvoice(supabase, org.id, editInvoice, {
          p_branch_id: branchId, p_supplier_id: supplierId, p_invoice_number: invoiceNumber.trim(),
          p_invoice_date: invoiceDate, p_description: description.trim(), p_subtotal: parsedAmount,
          p_vat: vatAmount, p_expense_account_id: expenseAccountId, p_payment_account_id: paymentAccountId,
          p_attachment_url: attachmentPath
        });
      } else {
        const { data, error: rpcError } = await supabase.rpc('post_purchase_invoice', payload);
        if (rpcError) throw rpcError;
        result = Array.isArray(data) ? data[0] : data;
      }
      if (!result?.invoice_id || !result?.entry_number) {
        throw new Error(t('لم تُرجع قاعدة البيانات نتيجة ترحيل صالحة.', 'The database did not return a valid posting result.'));
      }

      let alertNote = '';
      if (found.length) {
        try {
          await recordAnomalyAlerts({
            orgId: org.id, branchId, sourceType: 'purchase_invoice', sourceId: result.invoice_id, alerts: found
          });
          setAlertsRefresh((current) => current + 1);
        } catch {
          alertNote = ` ${t('تعذر تسجيل تنبيهات المراجعة للمالك.', 'The review alerts could not be recorded for the owner.')}`;
        }
      }

      const message = t(
        `${isEditing ? 'حُدّثت' : 'رُحّلت'} الفاتورة ${invoiceNumber} بالقيد ${result.entry_number}. الإجمالي ${formatCurrency(result.total_amount, language)}.${alertNote}`,
        `Invoice ${invoiceNumber} ${isEditing ? 'updated' : 'posted'} as entry ${result.entry_number}. Total ${formatCurrency(result.total_amount, language)}.${alertNote}`
      );
      setSuccess(message);
      setInvoiceNumber('');
      setDescription('');
      setNetAmount('');
      setAttachment(null);
      setOcrData(null);
      setOcrReview(null);
      setAlerts([]);
      setUnavailableChecks([]);
      setPendingSignature('');
      if (onBackToList) onBackToList(message);
    } catch (submitError) {
      const message = String(submitError?.message || '');
      const mutationError = purchaseMutationError(submitError);
      setError(/duplicate key|purchase_invoices_org_id_invoice_number/i.test(message)
        ? t('رقم الفاتورة مسجل مسبقاً في المنشأة ولا يمكن تكراره.', 'This invoice number is already recorded for the organization and cannot be repeated.')
        : mutationError
          ? mutationError
        : /bucket|storage|row-level security/i.test(message)
          ? t('تعذر رفع صورة الفاتورة. تأكد من تشغيل آخر ترحيل لقاعدة البيانات أو أزل المرفق.', 'The invoice image could not be uploaded. Make sure the latest database migration was applied, or remove the attachment.')
          : message || t('تعذر ترحيل فاتورة المشتريات.', 'Unable to post the purchase invoice.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteInvoice = async () => {
    if (!canManagePurchase || saving || !deletingInvoice) return;
    setSaving(true);
    setActionError('');
    try {
      await mutatePurchaseInvoice(supabase, org.id, deletingInvoice);
      setInvoices((current) => current.filter((item) => item.id !== deletingInvoice.id));
      setDeletingInvoice(null);
      setAlertsRefresh((current) => current + 1);
      setSuccess(t('حُذفت الفاتورة وقيدها.', 'The invoice and its journal entry were deleted.'));
    } catch (failure) {
      const message = String(failure?.message || '');
      setActionError(purchaseMutationError(failure) || message || t('تعذر حذف الفاتورة.', 'Unable to delete the invoice.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      {!isCreateMode && <AnomalyAlertsPanel org={org} isOwner={isOwner} refreshKey={alertsRefresh} />}
      {isCreateMode && (
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><ShoppingBag className="h-5 w-5" /></span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">{isEditing ? t('تعديل فاتورة المشتريات', 'Edit purchase invoice') : t('فاتورة مشتريات / مصروف مباشر', 'Purchase invoice / direct expense')}</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">{isEditing ? t('تُحفظ الضريبة المسجلة ما لم تعدّلها، ويُحدّث القيد في المعاملة نفسها.', 'The recorded tax is preserved unless edited, and the entry is updated in the same transaction.') : `${t('تُحسب ضريبة المدخلات وتُرحّل الفاتورة والقيد المزدوج معاً.', 'Input VAT is calculated and the invoice and balanced journal entry post atomically.')} (${region.tax_rate}%)`}</p>
            </div>
          </div>
          {onBackToList && (
            <button type="button" onClick={() => onBackToList()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <ArrowRight className="h-4 w-4" />
              {t('العودة إلى سجل فواتير المشتريات', 'Back to purchase invoices')}
            </button>
          )}
        </div>

        {!loading && (
          <div className="mb-5 space-y-3">
            {duplicateInvoice && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t('نُسخ المبلغ والبيان المحفوظان فقط؛ لم تُحفظ بنود تفصيلية للفاتورة الأصلية. راجع المورد والفرع والحسابات قبل الترحيل.', 'Only the recorded amount and description were copied; the original invoice has no saved line items. Review the supplier, branch, and accounts before posting.')}</p>}
            {isEditing && editInvoice.attachment_url && !attachment && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm">
                <AttachmentLink path={editInvoice.attachment_url} label={t('عرض المرفق الحالي', 'View current attachment')} />
                <label className="flex items-center gap-2"><input type="checkbox" checked={keepAttachment} onChange={(event) => setKeepAttachment(event.target.checked)} />{t('الاحتفاظ بالمرفق الحالي', 'Keep current attachment')}</label>
              </div>
            )}
            <InvoiceOcrCapture org={org} disabled={saving} onResult={applyOcrResult} onOpenSettings={onOpenSettings} />
            {ocrData && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs text-slate-700">
                <div className="mb-2 font-bold text-emerald-800">{t('نتيجة قراءة الفاتورة — راجعها قبل الاعتماد', 'Invoice reading result — review before approving')}</div>
                <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div><dt className="text-slate-500">{t('المورد', 'Supplier')}</dt><dd className="font-semibold">{ocrData.supplierName || '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('الرقم الضريبي', 'Tax number')}</dt><dd className="font-mono font-semibold" dir="ltr">{ocrData.supplierTaxNumber || '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('رقم الفاتورة', 'Invoice number')}</dt><dd className="font-mono font-semibold" dir="ltr">{ocrData.invoiceNumber || '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('التاريخ', 'Date')}</dt><dd className="font-semibold">{ocrData.invoiceDate ? formatDate(ocrData.invoiceDate, language) : '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('الصافي', 'Net')}</dt><dd className="font-mono font-semibold">{ocrData.netAmount !== null ? formatCurrency(ocrData.netAmount) : '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('الضريبة', 'Tax')}</dt><dd className="font-mono font-semibold">{ocrData.taxAmount !== null ? formatCurrency(ocrData.taxAmount) : '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('الإجمالي', 'Total')}</dt><dd className="font-mono font-semibold">{ocrData.totalAmount !== null ? formatCurrency(ocrData.totalAmount) : '—'}</dd></div>
                  <div><dt className="text-slate-500">{t('نوع المصروف المقترح', 'Suggested expense type')}</dt><dd className="font-semibold">{ocrData.description || ocrData.expenseCategory}</dd></div>
                </dl>
                {Array.isArray(ocrData.items) && ocrData.items.length > 0 && (
                  <ul className="mt-2.5 divide-y divide-emerald-100 overflow-hidden rounded-lg border border-emerald-100 bg-white/70">
                    {ocrData.items.map((item, index) => (
                      <li key={index} className="flex items-center justify-between gap-3 px-2.5 py-1.5">
                        <span className="truncate font-semibold">{item.name || t('صنف غير مسمى', 'Unnamed item')}</span>
                        <span className="shrink-0 font-mono text-slate-500" dir="ltr">
                          {item.quantity !== null ? formatNumber(item.quantity) : '—'}
                          {' × '}
                          {item.unitPrice !== null ? formatCurrency(item.unitPrice) : '—'}
                          {' = '}
                          {item.total !== null ? formatCurrency(item.total) : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {ocrReview && !ocrReview.supplierMatched && (ocrData.supplierName || ocrData.supplierTaxNumber) && (
                  <p className="mt-2 font-semibold text-amber-700">{t(`المورد «${ocrData.supplierName || ocrData.supplierTaxNumber}» غير مسجل. اختر المورد يدوياً أو أضفه من قسم الموردين.`, `Supplier “${ocrData.supplierName || ocrData.supplierTaxNumber}” is not registered. Select a supplier manually or add it under Suppliers.`)}</p>
                )}
                {ocrReview && !ocrReview.accountMatched && <p className="mt-1 text-slate-500">{t('لم يُعثر على حساب مصروف مطابق؛ اختر الحساب المناسب.', 'No matching expense account was found; choose the right account.')}</p>}
              </div>
            )}
            {attachment && (
              <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <Paperclip className="h-4 w-4 text-slate-500" />
                <span className="truncate font-semibold">{attachment.name}</span>
                <span className="text-slate-400">({formatNumber(attachment.blob.size / 1024, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} KB)</span>
                <button type="button" onClick={() => { setAttachment(null); setOcrData(null); setOcrReview(null); setAlerts([]); setPendingSignature(''); }}
                  className="ms-auto inline-flex items-center gap-1 text-rose-600 hover:underline" aria-label={t('إزالة المرفق', 'Remove attachment')}>
                  <X className="h-3.5 w-3.5" />{t('إزالة', 'Remove')}
                </button>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 p-5 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" />{t('جاري تحميل الحسابات والموردين...', 'Loading accounts and suppliers...')}</div>
        ) : (
          <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs font-bold text-slate-700">
              {t('المورد *', 'Supplier *')}
              <select required value={supplierId} onChange={(event) => setSupplierId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر المورد', 'Select supplier')}</option>
                {supplierId && !suppliers.some((supplier) => supplier.id === supplierId) && <option value={supplierId} disabled>{t('المورد الأصلي غير متاح — اختر مورداً', 'Original supplier unavailable — choose a supplier')}</option>}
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
                <option value="">{t('اختر الفرع', 'Select branch')}</option>
                {branchId && !branches.some((branch) => branch.id === branchId) && <option value={branchId} disabled>{t('الفرع الأصلي غير متاح — اختر فرعاً', 'Original branch unavailable — choose a branch')}</option>}
                {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('حساب المصروف / المشتريات *', 'Expense / purchases account *')}
              <select required value={expenseAccountId} onChange={(event) => setExpenseAccountId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر الحساب المدين', 'Select debit account')}</option>
                {expenseAccountId && !expenseAccounts.some((account) => account.id === expenseAccountId) && <option value={expenseAccountId} disabled>{t('الحساب الأصلي غير متاح — اختر حساباً', 'Original account unavailable — choose an account')}</option>}
                {expenseAccounts.map((account) => <option value={account.id} key={account.id}>{account.code} - {account.name_ar}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('الدفع من / حساب الموردين *', 'Paid from / supplier payable *')}
              <select required value={paymentAccountId} onChange={(event) => setPaymentAccountId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر حساب الدائن', 'Select credit account')}</option>
                {paymentAccountId && !paymentAccounts.some((account) => account.id === paymentAccountId) && <option value={paymentAccountId} disabled>{t('الحساب الأصلي غير متاح — اختر حساباً', 'Original account unavailable — choose an account')}</option>}
                {paymentAccounts.map((account) => <option value={account.id} key={account.id}>{account.code} - {account.name_ar}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('المبلغ قبل الضريبة', 'Pre-tax amount')} ({currency}) *
              <input required type="number" min="0.01" step="0.01" value={netAmount} onChange={(event) => setNetAmount(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            {isEditing && <label className="text-xs font-bold text-slate-700">{t('ضريبة المدخلات', 'Input VAT')} ({currency}) *
              <input required type="number" min="0" step="0.01" value={editedVat} onChange={(event) => setEditedVat(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>}
            <label className="text-xs font-bold text-slate-700 md:col-span-2 xl:col-span-2">
              {t('البيان', 'Description')}
              <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('مثال: مشتريات تشغيلية', 'e.g. Operating supplies')} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs md:col-span-2 xl:col-span-3">
              <span>{t('ضريبة المدخلات', 'Input VAT')}{!isEditing && ` ${region.tax_rate}%`}: <strong className="font-mono">{formatNumber(vatAmount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
              <span>{t('الإجمالي', 'Total')}: <strong className="font-mono text-emerald-800">{formatNumber(totalAmount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</strong></span>
              <button type="submit" disabled={saving || !suppliers.length || !expenseAccounts.length || !paymentAccounts.length || !branches.length} className={`ms-auto inline-flex min-h-10 items-center gap-2 rounded-lg px-4 font-bold text-white disabled:opacity-50 ${pendingSignature ? 'bg-amber-600' : 'bg-emerald-700'}`}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}
                {saving
                  ? t('جاري الفحص والترحيل...', 'Checking and posting...')
                  : pendingSignature
                    ? t('حفظ وترحيل رغم التحذيرات', 'Save and post despite warnings')
                    : isEditing ? t('حفظ التعديلات', 'Save changes') : t('حفظ وترحيل الفاتورة', 'Save and post invoice')}
              </button>
            </div>
            {(alerts.length > 0 || unavailableChecks.length > 0) && (
              <div className="md:col-span-2 xl:col-span-3">
                <AnomalyWarnings alerts={alerts} unavailable={unavailableChecks} money={(value) => formatCurrency(Number(value))} confirming={Boolean(pendingSignature)} />
              </div>
            )}
          </form>
        )}
        {!loading && !suppliers.length && (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t('أضف المورد أولاً من قسم المشتريات لبدء تسجيل الفواتير.', 'Add a supplier in Purchases before recording invoices.')}</p>
        )}
        {error && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {success && <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
      </section>

            )}

      {!isCreateMode && (
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-emerald-700" />
            <h3 className="font-bold text-slate-900">{t('سجل فواتير المشتريات', 'Purchase invoice register')}</h3>
          </div>
          <div className="flex flex-wrap gap-2">
          <button type="button" disabled={loading || Boolean(error) || !invoices.length} onClick={() => setPrintSelection({ type: 'register' })} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-50">
            <Printer className="h-4 w-4" />{t('طباعة السجل', 'Print register')}
          </button>
          {onOpenCreate && (
            <button type="button" onClick={() => onOpenCreate()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800">
              <Plus className="h-4 w-4" />
              {t('فاتورة مشتريات جديدة', 'New purchase invoice')}
            </button>
          )}
          </div>
        </div>
        {error && <div role="alert" className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {duplicateNotice && <div role="alert" className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{duplicateNotice}</div>}
        {actionError && !deletingInvoice && <div role="alert" className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{actionError}</div>}
        {success && <div role="status" className="m-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
        {successMessage && <div role="status" className="m-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{successMessage}</div>}
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-9 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" />{t('جاري تحميل فواتير المشتريات...', 'Loading purchase invoices...')}</div>
        ) : !error && invoices.length === 0 ? (
          <p className="p-9 text-center text-sm text-slate-500">{t('لا توجد فواتير مشتريات مسجلة.', 'No purchase invoices have been recorded.')}</p>
        ) : !error && (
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
                  <th className="px-5 py-3">{t('المرفق', 'Attachment')}</th>
                  <th className="px-5 py-3">{t('الإجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td className="px-5 py-3.5 font-mono font-semibold">{invoice.invoice_number}</td>
                    <td className="px-5 py-3.5">{invoiceSuppliers[invoice.supplier_id]?.name || '—'}</td>
                    <td className="px-5 py-3.5">{formatDate(invoice.invoice_date, language)}</td>
                    <td className="px-5 py-3.5 font-mono">{formatCurrency(invoice.subtotal, language)}</td>
                    <td className="px-5 py-3.5 font-mono">{formatCurrency(invoice.vat_amount, language)}</td>
                    <td className="px-5 py-3.5 font-mono font-bold text-emerald-800">{formatCurrency(invoice.total_amount, language)}</td>
                    <td className="px-5 py-3.5">{invoice.attachment_url ? <AttachmentLink path={invoice.attachment_url} label={t('عرض', 'View')} /> : '—'}</td>
                    <td className="px-5 py-3.5"><div className="flex gap-2">
                      <button type="button" title={t('عرض وطباعة', 'View & print')} aria-label={t(`عرض وطباعة ${invoice.invoice_number}`, `View and print ${invoice.invoice_number}`)} onClick={() => setPrintSelection({ type: 'invoice', invoice })} className="rounded-lg border border-slate-200 p-2 text-emerald-700 hover:bg-emerald-50"><Eye className="h-4 w-4" /></button>
                      {canManagePurchase && onOpenEdit && <button type="button" disabled={saving} title={t('تعديل', 'Edit')} aria-label={t(`تعديل ${invoice.invoice_number}`, `Edit ${invoice.invoice_number}`)} onClick={() => onOpenEdit(invoice)} className="rounded-lg border border-slate-200 p-2 text-blue-700 hover:bg-blue-50 disabled:opacity-50"><Pencil className="h-4 w-4" /></button>}
                      {onOpenCreate && <button type="button" title={t('نسخ الفاتورة', 'Duplicate invoice')} aria-label={t(`نسخ ${invoice.invoice_number}`, `Duplicate ${invoice.invoice_number}`)} onClick={() => {
                        if (!canDuplicatePurchaseAtRate(invoice, region.tax_rate)) {
                          setDuplicateNotice(t('تختلف ضريبة الفاتورة عن إعداد الضريبة الحالي؛ لا يمكن نسخها تلقائياً.', 'The invoice tax differs from the current tax setting; it cannot be copied automatically.'));
                        } else {
                          setDuplicateNotice('');
                          onOpenCreate(invoice);
                        }
                      }} className="rounded-lg border border-slate-200 p-2 text-indigo-700 hover:bg-indigo-50"><Copy className="h-4 w-4" /></button>}
                      {canManagePurchase && <button type="button" disabled={saving} title={t('حذف الفاتورة', 'Delete Invoice')} aria-label={t(`حذف الفاتورة ${invoice.invoice_number}`, `Delete Invoice ${invoice.invoice_number}`)} onClick={() => { setActionError(''); setSuccess(''); setDeletingInvoice(invoice); }} className="min-h-10 min-w-10 rounded-lg border border-slate-200 p-2 text-rose-700 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
      {printSelection && <PurchasePrintModal org={org} invoices={invoices} suppliers={invoiceSuppliers} invoice={printSelection.invoice} attachment={printSelection.invoice?.attachment_url ? <AttachmentLink path={printSelection.invoice.attachment_url} label={t('عرض المرفق', 'View attachment')} /> : null} onClose={() => setPrintSelection(null)} />}
      {deletingInvoice && <DeleteInvoiceDialog invoice={deletingInvoice} partyName={invoiceSuppliers[deletingInvoice.supplier_id]?.name} partyLabel={t('المورد', 'Supplier')} total={formatCurrency(deletingInvoice.total_amount)} busy={saving} error={actionError} onCancel={() => { setDeletingInvoice(null); setActionError(''); }} onConfirm={deleteInvoice} />}
    </div>
  );
}
