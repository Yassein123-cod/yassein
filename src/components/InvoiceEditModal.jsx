import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { currencyLabel, organizationRegion } from '../config/regions';
import { calculatePosTotals } from '../services/posCalculations';
import { createInvoiceQr, createZatcaPayload } from '../utils/invoiceQr';
import { formatNumber } from '../utils/formatters';

function parseItems(value) {
  let items = value;
  if (typeof value === 'string') {
    try {
      items = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(items)) return [];
  return items.filter(Boolean).map((item) => ({
    id: item.id || `custom-${Date.now()}-${Math.random()}`,
    name: String(item.name || item.name_ar || ''),
    price: String(item.price ?? item.sale_price ?? ''),
    qty: String(item.qty ?? item.quantity ?? 1)
  }));
}

export default function InvoiceEditModal({ invoice, org, onClose, onSaved }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const region = organizationRegion(org);
  const currency = currencyLabel(org, language);
  const [items, setItems] = useState(() => parseItems(invoice.items));
  const [catalog, setCatalog] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState(invoice.customer_id || '');
  const [customerName, setCustomerName] = useState(invoice.customer_name || '');
  const [customerPhone, setCustomerPhone] = useState(invoice.customer_phone || '');
  const [customerTaxNumber, setCustomerTaxNumber] = useState(invoice.customer_tax_number || '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const taxRate = 15;

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase
        .from('items')
        .select('id, name_ar, sale_price, item_type, is_active')
        .eq('org_id', org.id)
        .eq('is_active', true)
        .order('name_ar', { ascending: true }),
      supabase
        .from('business_partners')
        .select('id, name, phone, tax_number')
        .eq('org_id', org.id)
        .eq('partner_type', 'customer')
        .order('name', { ascending: true })
    ]).then(([itemsResult, customersResult]) => {
      if (!active) return;
      if (itemsResult.error) throw itemsResult.error;
      if (customersResult.error) throw customersResult.error;
      setCatalog(itemsResult.data || []);
      setCustomers(customersResult.data || []);
    }).catch((loadError) => {
      if (active) setError(loadError.message || t('تعذر تحميل الأصناف والعملاء.', 'Unable to load items and customers.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [org.id, t]);

  const totals = useMemo(() => {
    try {
      if (!items.length) return null;
      return calculatePosTotals(items.map((item) => ({
        sale_price: Number(item.price),
        qty: Number(item.qty),
        tax_rate: taxRate
      })), taxRate);
    } catch {
      return null;
    }
  }, [items]);

  const updateItem = (index, field, value) => {
    setItems((current) => current.map((item, itemIndex) =>
      itemIndex === index ? { ...item, [field]: value } : item
    ));
  };

  const addCatalogItem = (event) => {
    const item = catalog.find((catalogItem) => catalogItem.id === event.target.value);
    if (!item) return;
    setItems((current) => [...current, {
      id: item.id,
      name: item.name_ar || '',
      price: String(item.sale_price ?? ''),
      qty: '1'
    }]);
    event.target.value = '';
  };

  const selectCustomer = (event) => {
    const selectedId = event.target.value;
    setCustomerId(selectedId);
    const customer = customers.find((entry) => entry.id === selectedId);
    if (customer) {
      setCustomerName(customer.name || '');
      setCustomerPhone(customer.phone || '');
      setCustomerTaxNumber(customer.tax_number || '');
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    if (!totals || !items.length || items.some((item) =>
      !item.name.trim() ||
      !Number.isFinite(Number(item.price)) ||
      Number(item.price) < 0 ||
      Math.abs(Number(item.price) * 100 - Math.round(Number(item.price) * 100)) > 1e-7 ||
      !Number.isFinite(Number(item.qty)) ||
      Number(item.qty) <= 0
    )) {
      setError(t('تحقق من أسماء الأصناف وأسعارها وكمياتها.', 'Check item names, prices, and quantities.'));
      return;
    }

    setSaving(true);
    try {
      const savedItems = items.map((item) => ({
        id: item.id,
        name: item.name.trim(),
        price: Number(item.price),
        qty: Number(item.qty),
        tax_rate: taxRate
      }));
      const isSaudi = (invoice.country_code ?? region.country_code) === 'SA';
      const issuedAt = invoice.created_at ||
        (invoice.invoice_date ? new Date(`${invoice.invoice_date}T00:00:00`).toISOString() : new Date().toISOString());
      const vatNumber = org.vat_number || org.vat_registration_number || org.tax_number || '';
      let zatcaQr = null;
      const invoiceQr = isSaudi
        ? (zatcaQr = createZatcaPayload([
          org.name || '',
          vatNumber,
          issuedAt,
          totals.totalAmount.toFixed(2),
          totals.vatAmount.toFixed(2)
        ]))
        : createInvoiceQr({
          invoiceNumber: invoice.invoice_number,
          organizationName: org.name || '',
          issuedAt,
          total: totals.totalAmount.toFixed(2),
          tax: totals.vatAmount.toFixed(2),
          currency: invoice.currency_code ?? region.currency_code
        });

      const { error: saveError } = await supabase.rpc('update_sales_invoice', {
        p_org_id: org.id,
        p_invoice_id: invoice.id,
        p_items: savedItems,
        p_customer_id: customerId || null,
        p_customer_name: customerName.trim() || null,
        p_customer_phone: customerPhone.trim() || null,
        p_customer_tax_number: customerTaxNumber.trim() || null,
        p_subtotal: totals.subtotal,
        p_vat_amount: totals.vatAmount,
        p_total_amount: totals.totalAmount,
        p_invoice_qr: invoiceQr,
        p_zatca_qr: zatcaQr
      });
      if (saveError) throw saveError;
      await onSaved();
      onClose();
    } catch (saveError) {
      setError(saveError.message || t('تعذر حفظ تعديلات الفاتورة.', 'Unable to save invoice changes.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" role="presentation">
      <section
        className="max-h-[95vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-edit-title"
        dir={dir}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="invoice-edit-title" className="text-lg font-extrabold text-slate-900">
              {t('تعديل الفاتورة', 'Edit invoice')} {invoice.invoice_number}
            </h2>
            <p className="mt-1 text-sm text-slate-500">{t('سيُعاد احتساب الضريبة والإجمالي وتحديث القيد ورمز QR عند الحفظ.', 'Tax, totals, accounting entry, and QR will be recalculated on save.')}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50" aria-label={t('إغلاق', 'Close')}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <fieldset disabled={saving}>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <label className="text-xs font-bold text-slate-700 xl:col-span-2">
                {t('العميل المسجل', 'Registered customer')}
                <select value={customerId} onChange={selectCustomer} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                  <option value="">{t('عميل غير مرتبط / بيانات يدوية', 'Unlinked customer / manual details')}</option>
                  {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700 xl:col-span-2">
                {t('اسم العميل', 'Customer name')}
                <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={200} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                {t('رقم الجوال', 'Mobile number')}
                <input type="tel" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} maxLength={40} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                {t('الرقم الضريبي للعميل', 'Customer tax number')}
                <input value={customerTaxNumber} onChange={(event) => setCustomerTaxNumber(event.target.value)} maxLength={80} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
              <h3 className="text-sm font-extrabold text-slate-800">{t('الأصناف والكميات والأسعار', 'Items, quantities, and prices')}</h3>
              <label className="text-xs font-bold text-slate-700">
                {t('إضافة صنف من الدليل', 'Add catalog item')}
                <select defaultValue="" onChange={addCatalogItem} disabled={loading || !catalog.length} className="mt-1 min-h-10 min-w-56 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                  <option value="">{loading ? t('جاري التحميل...', 'Loading...') : t('اختر صنفاً', 'Select an item')}</option>
                  {catalog.map((item) => <option value={item.id} key={item.id}>{item.name_ar}</option>)}
                </select>
              </label>
            </div>

            <div className="mt-3 space-y-3">
              {items.map((item, index) => (
                <div key={`${item.id}-${index}`} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-[minmax(0,1fr)_140px_120px_auto]">
                  <label className="text-xs font-bold text-slate-700">
                    {t('الصنف / الخدمة', 'Item / service')}
                    <input value={item.name} onChange={(event) => updateItem(index, 'name', event.target.value)} maxLength={200} required className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
                  </label>
                  <label className="text-xs font-bold text-slate-700">
                    {t('سعر الوحدة شامل الضريبة', 'Unit price incl. VAT')}
                    <input type="number" min="0" step="0.01" value={item.price} onChange={(event) => updateItem(index, 'price', event.target.value)} required className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
                  </label>
                  <label className="text-xs font-bold text-slate-700">
                    {t('الكمية', 'Quantity')}
                    <input type="number" min="0.001" step="any" value={item.qty} onChange={(event) => updateItem(index, 'qty', event.target.value)} required className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
                  </label>
                  <button type="button" onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="self-end rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50" aria-label={t('حذف الصنف', 'Remove item')}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {items.length === 0 && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">{t('أضف صنفاً من الدليل لإكمال الفاتورة.', 'Add a catalog item to complete the invoice.')}</p>}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-600">{t('تُحسب ضريبة القيمة المضافة بنسبة 15% من السعر الشامل.', 'VAT is calculated at 15% from the tax-inclusive price.')}</p>
              <div className="grid gap-2 text-sm sm:grid-cols-3 sm:gap-6">
                <span>{t('قبل الضريبة:', 'Subtotal:')} <strong>{formatNumber(totals?.subtotal ?? 0)} {currency}</strong></span>
                <span>{t('الضريبة:', 'VAT:')} <strong>{formatNumber(totals?.vatAmount ?? 0)} {currency}</strong></span>
                <span>{t('الإجمالي:', 'Total:')} <strong>{formatNumber(totals?.totalAmount ?? 0)} {currency}</strong></span>
              </div>
            </div>
          </fieldset>

          {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {t('إلغاء', 'Cancel')}
            </button>
            <button type="submit" disabled={saving || loading} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ الفاتورة', 'Save invoice')}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
