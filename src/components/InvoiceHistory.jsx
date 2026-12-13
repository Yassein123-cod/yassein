import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Eye, Loader2, Receipt, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import PosReceiptModal from './PosReceiptModal';
import InvoiceEditModal from './InvoiceEditModal';
import { useLanguage } from '../i18n/LanguageContext';
import { organizationRegion } from '../config/regions';
import { createInvoiceQr, createZatcaPayload } from '../utils/invoiceQr';
import {
  formatCurrency as formatLocalizedCurrency,
  formatDate,
  formatDateTime,
  formatNumber
} from '../utils/formatters';

const formatAmount = (value) => formatNumber(value, { useGrouping: false });

function readInvoiceItems(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readZatcaFields(payload) {
  if (!payload || payload.startsWith('NamatZATCA|')) return {};

  try {
    const bytes = Uint8Array.from(atob(payload), (character) => character.charCodeAt(0));
    const fields = {};
    let offset = 0;
    for (let expectedTag = 1; expectedTag <= 5; expectedTag += 1) {
      if (offset + 2 > bytes.length || bytes[offset] !== expectedTag) return {};
      const length = bytes[offset + 1];
      const valueStart = offset + 2;
      const valueEnd = valueStart + length;
      if (valueEnd > bytes.length) return {};
      fields[expectedTag] = new TextDecoder().decode(bytes.subarray(valueStart, valueEnd));
      offset = valueEnd;
    }
    return offset === bytes.length
      ? { organizationName: fields[1], vatNumber: fields[2], issuedAt: fields[3] }
      : {};
  } catch {
    return {};
  }
}

export default function InvoiceHistory({ org }) {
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
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const queryInvoices = useCallback(async () => {
    const [invoiceResult, branchResult] = await Promise.all([
      supabase
        .from('invoices')
        .select('*')
        .eq('org_id', org.id)
        .order('created_at', { ascending: false }),
      supabase.from('branches').select('id, name').eq('org_id', org.id)
    ]);

    if (invoiceResult.error) throw invoiceResult.error;
    if (branchResult.error) throw branchResult.error;

    const branches = {};
    (branchResult.data || []).forEach((branch) => {
      branches[branch.id] = branch.name;
    });

    return { branches, invoices: invoiceResult.data || [] };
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
    const branchName = branchesById[invoice.branch_id] || t('الفرع', 'Branch');
    const savedItems = readInvoiceItems(invoice.items);
    const savedZatcaFields = readZatcaFields(invoice.zatca_qr);
    const isSaudi = (invoice.country_code ?? region.country_code) === 'SA';
    let standardFields = {};
    if (!isSaudi && invoice.invoice_qr) {
      try {
        standardFields = JSON.parse(invoice.invoice_qr);
      } catch {
        setErrorMsg(t('بيانات رمز الفاتورة المحفوظ غير صالحة.', 'The saved invoice QR data is invalid.'));
        return;
      }
    }
    const issuedAt = savedZatcaFields.issuedAt || standardFields.issuedAt || invoice.created_at || invoice.invoice_date || '';
    const hasSavedTlv = Boolean(savedZatcaFields.organizationName && savedZatcaFields.issuedAt);
    let receiptInvoice = invoice;
    let qrReconstructed = false;

    if (isSaudi && !hasSavedTlv && issuedAt) {
      try {
        receiptInvoice = {
          ...invoice,
          zatca_qr: createZatcaPayload([
            org.name || t('بيانات المنشأة غير متوفرة', 'Organization details unavailable'),
            org.vat_number || '',
            issuedAt,
            formatAmount(invoice.total_amount),
            formatAmount(invoice.vat_amount)
          ])
        };
        qrReconstructed = true;
      } catch (error) {
        setErrorMsg(error.message);
        return;
      }
    }
    if (!isSaudi && !invoice.invoice_qr && issuedAt) {
      receiptInvoice = {
        ...invoice,
        invoice_qr: createInvoiceQr({
          invoiceNumber: invoice.invoice_number, organizationName: org.name, issuedAt,
          total: formatAmount(invoice.total_amount), tax: formatAmount(invoice.vat_amount),
          currency: invoice.currency_code ?? region.currency_code
        })
      };
      qrReconstructed = true;
    }

    setSelectedInvoice({
      invoice: receiptInvoice,
      receipt: {
        issuedAt,
        items: savedItems,
        organizationName:
          savedZatcaFields.organizationName || standardFields.organizationName ||
          org.name ||
          t('بيانات المنشأة وقت الإصدار غير متوفرة', 'Organization details were unavailable at the time of issue'),
        branchName,
        vatNumber: savedZatcaFields.vatNumber || org.vat_number || '',
        customerName: invoice.customer_name || '',
        customerPhone: invoice.customer_phone || '',
        customerTaxNumber: invoice.customer_tax_number || '',
        paymentMethod: invoice.payment_method,
        qrReconstructed
      }
    });
  };

  return (
    <section className="invoice-history-screen print-report-area overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 p-6">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-[#15803D]" />
            <h2 className="text-lg font-bold text-slate-900">{t('سجل الفواتير الصادرة', 'Issued Invoices')}</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {t('معاينة الفاتورة ورمزها الضريبي أو طباعتها من سجل المنشأة.', 'Preview or print invoices and their tax QR codes from the organization history.')}
          </p>
        </div>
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

      {errorMsg && (
        <div role="alert" className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}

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
    </section>
  );
}
