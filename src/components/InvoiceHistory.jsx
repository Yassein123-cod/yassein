import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Eye, Loader2, Plus, Receipt, RefreshCw, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import PosReceiptModal from './PosReceiptModal';
import InvoiceEditModal from './InvoiceEditModal';
import InvoiceWhatsAppButton from './InvoiceWhatsAppButton';
import DeleteInvoiceDialog from './DeleteInvoiceDialog';
import PrintButton from './PrintButton';
import ReportPrintHeader from './ReportPrintHeader';
import { useLanguage } from '../i18n/LanguageContext';
import { organizationRegion } from '../config/regions';
import { prepareInvoiceReceipt } from '../services/invoiceReceipt';
import { deleteSalesInvoice } from '../services/salesInvoiceDeletion';
import {
  formatCurrency as formatLocalizedCurrency,
  formatDate,
  formatDateTime
} from '../utils/formatters';

export default function InvoiceHistory({ org, onOpenCreate, onPrintReport, branches, restrictedBranchId, canDeleteInvoice = false }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const region = organizationRegion(org);
  const formatCurrency = (value, invoice) => formatLocalizedCurrency(value, language, {
    currency: invoice.currency_code ?? region.currency_code,
    currencySymbol: invoice.currency_symbol ?? region.currency_symbol
  });
  const [invoices, setInvoices] = useState([]);
  const [branchesById, setBranchesById] = useState({});
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [deletingInvoice, setDeletingInvoice] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const invoiceDates = invoices.map((invoice) => invoice.invoice_date || invoice.created_at?.slice(0, 10)).filter(Boolean).sort();
  const period = invoiceDates.length ? `${formatDate(invoiceDates[0], language)} — ${formatDate(invoiceDates[invoiceDates.length - 1], language)}` : t('لا توجد فواتير', 'No invoices');
  const branch = restrictedBranchId ? branches.find((item) => item.id === restrictedBranchId)?.name || t('فرع غير متاح', 'Unavailable branch') : t('جميع الفروع', 'All branches');

  const queryInvoices = useCallback(async () => {
    const [invoiceResult, branchResult, customerResult] = await Promise.all([
      supabase
        .from('invoices')
        .select('*')
        .eq('org_id', org.id)
        .order('created_at', { ascending: false }),
      supabase.from('branches').select('id, name').eq('org_id', org.id),
      supabase.from('business_partners').select('id, name, phone').eq('org_id', org.id).eq('partner_type', 'customer')
    ]);

    if (invoiceResult.error) throw invoiceResult.error;
    if (branchResult.error) throw branchResult.error;
    if (customerResult.error) throw customerResult.error;

    const branches = {};
    (branchResult.data || []).forEach((branch) => {
      branches[branch.id] = branch.name;
    });

    const customers = new Map((customerResult.data || []).map((customer) => [customer.id, customer]));
    return { branches, invoices: (invoiceResult.data || []).map((invoice) => ({
      ...invoice,
      customer_phone: invoice.customer_phone || customers.get(invoice.customer_id)?.phone || null,
      customer_display_name: invoice.customer_name || customers.get(invoice.customer_id)?.name || null
    })) };
  }, [org.id]);

  useEffect(() => {
    let active = true;
    queryInvoices()
      .then(({ branches, invoices: loadedInvoices }) => {
        if (!active) return;
        setBranchesById(branches);
        setInvoices(loadedInvoices);
        setErrorMsg('');
      })
      .catch((error) => {
        if (active) setErrorMsg(error.message || t('تعذر تحميل سجل الفواتير.', 'Unable to load invoice history.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [queryInvoices, t]);

  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const { branches, invoices: loadedInvoices } = await queryInvoices();
      setBranchesById(branches);
      setInvoices(loadedInvoices);
      setErrorMsg('');
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحميل سجل الفواتير.', 'Unable to load invoice history.'));
    } finally {
      setLoading(false);
    }
  };

  const openReceipt = (invoice) => {
    try {
      setSelectedInvoice(prepareInvoiceReceipt(invoice, org, branchesById[invoice.branch_id] || t('الفرع', 'Branch'), t));
    } catch (error) {
      setErrorMsg(error.message);
    }
  };

  const confirmDelete = async () => {
    if (!canDeleteInvoice || deleting || !deletingInvoice) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteSalesInvoice(supabase, org.id, deletingInvoice);
      setInvoices((current) => current.filter((invoice) => invoice.id !== deletingInvoice.id));
      setDeletingInvoice(null);
      setErrorMsg('');
      setSuccessMsg(t('حُذفت الفاتورة وقيدها المحاسبي.', 'The invoice and its journal entry were deleted.'));
    } catch (error) {
      const message = String(error?.message || '');
      setDeleteError(
        /SALES_CHANGED/.test(message) ? t('تغيرت الفاتورة؛ أعد تحميل السجل ثم حاول مجدداً.', 'The invoice changed; refresh the history and try again.') :
        /SALES_RECONCILED/.test(message) ? t('لا يمكن حذف فاتورة مرتبطة بتسوية بنكية.', 'A bank-reconciled invoice cannot be deleted.') :
        /SALES_ENTRY_INVALID/.test(message) ? t('القيد المرتبط غير مطابق للفاتورة؛ راجع المسؤول.', 'The linked journal entry does not match the invoice; contact an administrator.') :
        /SALES_PERMISSION_DENIED/.test(message) ? t('لا تملك صلاحية حذف الفاتورة.', 'You do not have permission to delete this invoice.') :
        /SALES_NOT_FOUND/.test(message) ? t('الفاتورة غير موجودة؛ أعد تحميل السجل.', 'The invoice was not found; refresh the history.') :
        error?.code === 'PGRST202' ? t('الحذف غير متاح؛ يلزم تطبيق ترحيل قاعدة البيانات.', 'Deletion is unavailable; the database migration must be applied.') :
        message || t('تعذر حذف الفاتورة.', 'Unable to delete the invoice.')
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="invoice-history-screen print-report-area overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" dir={dir}>
      <ReportPrintHeader org={org} title={t('سجل الفواتير الصادرة', 'Issued invoices')} period={period} branch={branch} />
      <div className="invoice-history-controls flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 p-6">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-[#15803D]" />
            <h2 className="text-lg font-bold text-slate-900">{t('سجل الفواتير الصادرة', 'Issued Invoices')}</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {t('معاينة الفاتورة ورمزها الضريبي أو طباعتها من سجل المنشأة.', 'Preview or print invoices and their tax QR codes from the organization history.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <PrintButton onClick={() => onPrintReport('invoice-history')} disabled={loading || Boolean(errorMsg)} />
        {onOpenCreate && <button type="button" onClick={onOpenCreate} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white"><Plus className="h-4 w-4" />{t('فاتورة مبيعات جديدة', 'New sales invoice')}</button>}
        <button
          type="button"
          onClick={fetchInvoices}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60"
        >
          <RefreshCw className="h-4 w-4" />
          {t('تحديث السجل', 'Refresh History')}
        </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}
      {successMsg && <div role="status" className="m-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{successMsg}</div>}

      {loading ? (
        <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-[#15803D]" />
          {t('جاري تحميل الفواتير...', 'Loading invoices...')}
        </div>
      ) : errorMsg ? null : invoices.length === 0 ? (
        <div className="p-12 text-center text-sm text-slate-400">
          {t('لا توجد فواتير صادرة لهذه المنشأة حتى الآن.', 'No invoices have been issued for this organization yet.')}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-5 py-3.5">{t('رقم الفاتورة', 'Invoice Number')}</th>
                <th className="px-5 py-3.5">{t('التاريخ', 'Date')}</th>
                <th className="px-5 py-3.5">{t('الفرع', 'Branch')}</th>
                <th className="px-5 py-3.5">{t('طريقة الدفع', 'Payment Method')}</th>
                <th className="px-5 py-3.5">{t('قبل الضريبة', 'Subtotal')}</th>
                <th className="px-5 py-3.5">{t('الضريبة', 'VAT')}</th>
                <th className="px-5 py-3.5">{t('الإجمالي', 'Total')}</th>
                <th className="px-5 py-3.5">{t('الإجراء', 'Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((invoice) => (
                <tr key={invoice.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 font-mono font-bold text-[#0B2545]" dir="ltr">
                    {invoice.invoice_number}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {invoice.created_at
                      ? formatDateTime(invoice.created_at, language)
                      : formatDate(invoice.invoice_date, language)}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {branchesById[invoice.branch_id] || '—'}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {invoice.payment_method === 'cash'
                      ? t('نقدي', 'Cash')
                      : invoice.payment_method === 'card'
                      ? t('شبكة / مدى', 'Card / Mada')
                      : invoice.payment_method === 'bnpl'
                      ? t('تابي / تمارا', 'Tabby / Tamara')
                      : invoice.payment_method === 'customer'
                      ? t('آجل - ذمم العملاء', 'Credit - customer receivable')
                      : invoice.payment_method || '—'}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-slate-700">
                    {formatCurrency(invoice.subtotal, invoice)}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-slate-700">
                    {formatCurrency(invoice.vat_amount, invoice)}
                  </td>
                  <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                    {formatCurrency(invoice.total_amount, invoice)}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvoice(null);
                          setEditingInvoice(invoice);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                      >
                        <Edit3 className="h-4 w-4" />
                        {t('تعديل', 'Edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openReceipt(invoice)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#15803D]/25 px-3 py-2 text-xs font-bold text-[#15803D] transition hover:bg-green-50"
                      >
                        <Eye className="h-4 w-4" />
                        {t('معاينة / طباعة', 'Preview / Print')}
                      </button>
                      <InvoiceWhatsAppButton invoice={invoice} org={org} />
                      {canDeleteInvoice && <button type="button" title={t('حذف الفاتورة', 'Delete Invoice')} aria-label={t(`حذف الفاتورة ${invoice.invoice_number}`, `Delete Invoice ${invoice.invoice_number}`)} onClick={() => {
                        setDeleteError('');
                        setSuccessMsg('');
                        setDeletingInvoice(invoice);
                      }} className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedInvoice && (
        <PosReceiptModal
          key={selectedInvoice.invoice.id}
          invoice={selectedInvoice.invoice}
          receipt={selectedInvoice.receipt}
          org={org}
          onClose={() => setSelectedInvoice(null)}
        />
      )}
      {editingInvoice && (
        <InvoiceEditModal
          key={editingInvoice.id}
          invoice={editingInvoice}
          org={org}
          onClose={() => setEditingInvoice(null)}
          onSaved={fetchInvoices}
        />
      )}
      {deletingInvoice && <DeleteInvoiceDialog invoice={deletingInvoice} partyName={deletingInvoice.customer_display_name} partyLabel={t('العميل', 'Customer')} total={formatCurrency(deletingInvoice.total_amount, deletingInvoice)} busy={deleting} error={deleteError} onCancel={() => setDeletingInvoice(null)} onConfirm={confirmDelete} />}
    </section>
  );
}
