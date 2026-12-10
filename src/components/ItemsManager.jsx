import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatNumber } from '../utils/formatters';
import { currencyLabel, organizationRegion } from '../config/regions';

const EMPTY_FORM = {
  name_ar: '',
  sale_price: '',
  tax_rate: '',
  item_type: 'service',
  opening_stock: '0'
};

export default function ItemsManager({ org, activeBranch, mode = 'list', onOpenCreate, onBackToList }) {
  const { language, t } = useLanguage();
  const orgId = org.id;
  const region = organizationRegion(org);
  const currency = currencyLabel(org, language);
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const isCreateMode = mode === 'create';
  const formatPrice = (price) => formatNumber(price);
  const [items, setItems] = useState([]);
  const [soldQuantities, setSoldQuantities] = useState({});
  const [purchasedQuantities, setPurchasedQuantities] = useState({});
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, tax_rate: String(region.tax_rate) }));
  const [editingItemId, setEditingItemId] = useState(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(!isCreateMode);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const queryItems = useCallback(async () => {
    const { data, error } = await supabase
      .from('items')
      .select('id, name_ar, sale_price, tax_rate, item_type, is_active, opening_stock')
      .eq('org_id', orgId)
      .order('name_ar', { ascending: true });

    if (error) throw error;
    return data || [];
  }, [orgId]);

  const querySoldQuantities = useCallback(async () => {
    let query = supabase.from('invoices').select('items, branch_id').eq('org_id', orgId);
    if (activeBranch?.id) query = query.eq('branch_id', activeBranch.id);
    const { data, error } = await query;
    if (error) return {};

    const totals = {};
    (data || []).forEach((inv) => {
      const list = Array.isArray(inv.items) ? inv.items : [];
      list.forEach((i) => {
        const id = i.id;
        const qty = Number(i.qty) || 0;
        if (id) totals[id] = (totals[id] || 0) + qty;
      });
    });
    return totals;
  }, [orgId, activeBranch?.id]);

  const queryPurchasedQuantities = useCallback(async () => {
    let query = supabase.from('purchase_invoices').select('items, branch_id').eq('org_id', orgId);
    if (activeBranch?.id) query = query.eq('branch_id', activeBranch.id);
    const { data, error } = await query;
    if (error) return {};

    const totals = {};
    (data || []).forEach((inv) => {
      const list = Array.isArray(inv.items) ? inv.items : [];
      list.forEach((i) => {
        const id = i.id || i.item_id;
        const qty = Number(i.qty ?? i.quantity) || 0;
        if (id) totals[id] = (totals[id] || 0) + qty;
      });
    });
    return totals;
  }, [orgId, activeBranch?.id]);

  useEffect(() => {
    if (isCreateMode) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    Promise.all([queryItems(), querySoldQuantities(), queryPurchasedQuantities()])
      .then(([itemsData, soldData, purchasedData]) => {
        if (active) {
          setItems(itemsData);
          setSoldQuantities(soldData);
          setPurchasedQuantities(purchasedData);
        }
      })
      .catch((error) => {
        if (active) setErrorMsg(error.message || t('تعذر تحميل المنتجات والخدمات.', 'Unable to load products and services.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isCreateMode, queryItems, querySoldQuantities, queryPurchasedQuantities, t]);

  const refreshItems = async () => {
    setErrorMsg('');
    try {
      const [itemsData, soldData, purchasedData] = await Promise.all([
        queryItems(),
        querySoldQuantities(),
        queryPurchasedQuantities()
      ]);
      setItems(itemsData);
      setSoldQuantities(soldData);
      setPurchasedQuantities(purchasedData);
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحديث قائمة المنتجات والخدمات.', 'Unable to refresh the product and service list.'));
    }
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    const salePrice = Number(form.sale_price);
    const taxRate = Number(form.tax_rate);
    const openingStock = form.item_type === 'product' ? Number(form.opening_stock || 0) : 0;
    if (
      !form.name_ar.trim() ||
      !Number.isFinite(salePrice) ||
      salePrice <= 0 ||
      !Number.isFinite(taxRate) ||
      taxRate < 0 ||
      taxRate > 100 ||
      !Number.isFinite(openingStock) ||
      openingStock < 0
    ) {
      setErrorMsg(t('أدخل اسم الصنف وسعر بيع صحيحاً ونسبة ضريبة بين 0 و100 ورصيد افتتاحي صحيح.', 'Enter an item name, a valid sale price, a tax rate between 0 and 100, and a valid opening stock.'));
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.from('items').insert([{
        org_id: orgId,
        name_ar: form.name_ar.trim(),
        sale_price: salePrice,
        tax_rate: taxRate,
        item_type: form.item_type,
        opening_stock: openingStock,
        is_active: true
      }]);

      if (error) throw error;
      setForm({ ...EMPTY_FORM, tax_rate: String(region.tax_rate) });
      setSuccessMsg(t('تمت إضافة الصنف إلى قائمة المنشأة.', 'Item added to the organization catalog.'));
      if (onBackToList) {
        onBackToList();
      } else {
        await refreshItems();
      }
    } catch (error) {
      setErrorMsg(error.message || t('تعذر إضافة الصنف.', 'Unable to add the item.'));
    } finally {
      setSaving(false);
    }
  };

  const beginEdit = (item) => {
    setEditingItemId(item.id);
    setEditForm({
      name_ar: item.name_ar || '',
      sale_price: String(item.sale_price ?? ''),
      tax_rate: String(item.tax_rate ?? region.tax_rate),
      item_type: item.item_type || 'service',
      opening_stock: String(item.opening_stock ?? 0)
    });
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleUpdate = async (event, itemId) => {
    event.preventDefault();
    const salePrice = Number(editForm.sale_price);
    const taxRate = Number(editForm.tax_rate);
    const openingStock = editForm.item_type === 'product' ? Number(editForm.opening_stock || 0) : 0;
    if (
      !editForm.name_ar.trim() ||
      !Number.isFinite(salePrice) ||
      salePrice <= 0 ||
      !Number.isFinite(taxRate) ||
      taxRate < 0 ||
      taxRate > 100 ||
      !Number.isFinite(openingStock) ||
      openingStock < 0
    ) {
      setErrorMsg(t('أدخل اسم الصنف وسعر بيع صحيحاً ونسبة ضريبة بين 0 و100 ورصيد افتتاحي صحيح.', 'Enter an item name, a valid sale price, a tax rate between 0 and 100, and a valid opening stock.'));
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const { error } = await supabase
        .from('items')
        .update({
          name_ar: editForm.name_ar.trim(),
          sale_price: salePrice,
          tax_rate: taxRate,
          item_type: editForm.item_type,
          opening_stock: openingStock
        })
        .eq('id', itemId)
        .eq('org_id', orgId);

      if (error) throw error;
      setEditingItemId(null);
      setSuccessMsg(t('تم تحديث بيانات الصنف.', 'Item details updated.'));
      await refreshItems();
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحديث الصنف.', 'Unable to update the item.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleItemStatus = async (item) => {
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase
        .from('items')
        .update({ is_active: !item.is_active })
        .eq('id', item.id)
        .eq('org_id', orgId);

      if (error) throw error;
      setSuccessMsg(item.is_active ? t('تم تعطيل الصنف.', 'Item deactivated.') : t('تم تفعيل الصنف.', 'Item activated.'));
      await refreshItems();
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تغيير حالة الصنف.', 'Unable to change the item status.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteItem = async (item) => {
    if (!window.confirm(t(`هل تريد حذف "${item.name_ar}" نهائياً؟`, `Permanently delete "${item.name_ar}"?`))) return;

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase
        .from('items')
        .delete()
        .eq('id', item.id)
        .eq('org_id', orgId);

      if (error) throw error;
      setSuccessMsg(t('تم حذف الصنف.', 'Item deleted.'));
      await refreshItems();
    } catch (error) {
      setErrorMsg(error.message || t('تعذر حذف الصنف.', 'Unable to delete the item.'));
    } finally {
      setSaving(false);
    }
  };

  const renderItemFields = (values, setValues, prefix) => (
    <>
      <div>
        <label htmlFor={`${prefix}-name`} className="mb-1.5 block text-xs font-bold text-slate-700">
          {t('اسم الصنف أو الخدمة', 'Product or Service Name')}
        </label>
        <input
          id={`${prefix}-name`}
          type="text"
          required
          value={values.name_ar}
          onChange={(event) => setValues((current) => ({ ...current, name_ar: event.target.value }))}
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-price`} className="mb-1.5 block text-xs font-bold text-slate-700">
          {t('سعر البيع شامل الضريبة بحسب النسبة', 'Tax-inclusive Sale Price')} ({currency})
        </label>
        <input
          id={`${prefix}-price`}
          type="number"
          min="0.01"
          step="0.01"
          required
          value={values.sale_price}
          onChange={(event) => setValues((current) => ({ ...current, sale_price: event.target.value }))}
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-tax-rate`} className="mb-1.5 block text-xs font-bold text-slate-700">
          {t('نسبة الضريبة (%)', 'Tax Rate (%)')}
        </label>
        <input
          id={`${prefix}-tax-rate`}
          type="number"
          min="0"
          max="100"
          step="0.01"
          required
          value={values.tax_rate}
          onChange={(event) => setValues((current) => ({ ...current, tax_rate: event.target.value }))}
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-item-type`} className="mb-1.5 block text-xs font-bold text-slate-700">
          {t('نوع الصنف', 'Item Type')}
        </label>
        <select
          id={`${prefix}-item-type`}
          value={values.item_type}
          onChange={(event) => setValues((current) => ({ ...current, item_type: event.target.value }))}
          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
        >
          <option value="service">{t('خدمة', 'Service')}</option>
          <option value="product">{t('منتج', 'Product')}</option>
        </select>
      </div>
      {values.item_type === 'product' && (
        <div>
          <label htmlFor={`${prefix}-opening-stock`} className="mb-1.5 block text-xs font-bold text-slate-700">
            {t('الرصيد الافتتاحي', 'Opening Stock')}
          </label>
          <input
            id={`${prefix}-opening-stock`}
            type="number"
            min="0"
            step="1"
            value={values.opening_stock}
            onChange={(event) => setValues((current) => ({ ...current, opening_stock: event.target.value }))}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
          />
        </div>
      )}
    </>
  );

  if (isCreateMode) {
    return (
      <div className="space-y-5" dir={dir}>
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{t('إضافة منتج أو خدمة', 'Add a Product or Service')}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {t('تُحفظ الأصناف للمنشأة الحالية فقط، وتظهر الأصناف المفعّلة في شاشة نقطة البيع.', 'Items are saved for the current organization only. Active items appear in the point-of-sale screen.')}
              </p>
            </div>
            {onBackToList && (
              <button
                type="button"
                onClick={onBackToList}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <ArrowRight className="h-4 w-4" />
                {t('العودة إلى الأصناف والخدمات', 'Back to items & services')}
              </button>
            )}
          </div>

          <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1fr_150px_110px_130px_140px_auto] xl:items-end">
            {renderItemFields(form, setForm, 'new-item')}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-green-800 disabled:cursor-wait disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ الصنف', 'Save item')}
            </button>
          </form>

          {errorMsg && (
            <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
              <CheckCircle2 className="h-4 w-4" />
              {successMsg}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir={dir}>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('الأصناف والخدمات', 'Items & Services')}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('قائمة المنتجات والخدمات المسجلة للمنشأة وأرصدتها المتوفرة.', 'Registered products and services with their live available quantities.')}
            </p>
          </div>
          {onOpenCreate && (
            <button
              type="button"
              onClick={onOpenCreate}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#15803D] px-4 py-2 text-sm font-bold text-white transition hover:bg-green-800"
            >
              <Plus className="h-4 w-4" />
              {t('إضافة صنف أو خدمة', 'Add item or service')}
            </button>
          )}
        </div>

        {errorMsg && (
          <div role="alert" className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div role="status" className="m-4 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
            <CheckCircle2 className="h-4 w-4" />
            {successMsg}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-[#15803D]" />
            {t('جاري تحميل المنتجات والخدمات...', 'Loading products and services...')}
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            {t('لا توجد منتجات أو خدمات بعد. اضغط على «إضافة صنف أو خدمة» للبدء.', 'No products or services yet. Click “Add item or service” to get started.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">{t('الاسم', 'Name')}</th>
                  <th className="px-5 py-3.5">{t('سعر البيع', 'Sale Price')}</th>
                  <th className="px-5 py-3.5">{t('نسبة الضريبة', 'Tax Rate')}</th>
                  <th className="px-5 py-3.5">{t('النوع', 'Type')}</th>
                  <th className="px-5 py-3.5">{t('الكمية المتوفرة', 'Available Stock')}</th>
                  <th className="px-5 py-3.5">{t('الحالة', 'Status')}</th>
                  <th className="px-5 py-3.5">{t('الإجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const isProduct = item.item_type === 'product';
                  const availableQty = isProduct
                    ? (Number(item.opening_stock) || 0) + (purchasedQuantities[item.id] || 0) - (soldQuantities[item.id] || 0)
                    : null;

                  return (
                    <tr key={item.id} className={!item.is_active ? 'bg-slate-50/70 text-slate-500' : ''}>
                      {editingItemId === item.id ? (
                        <td colSpan="7" className="px-5 py-4">
                          <form
                            onSubmit={(event) => handleUpdate(event, item.id)}
                            className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1fr_190px_130px_150px_140px_auto_auto] xl:items-end"
                          >
                            {renderItemFields(editForm, setEditForm, `edit-${item.id}`)}
                            <button
                              type="submit"
                              disabled={saving}
                              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#15803D] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                            >
                              <Save className="h-4 w-4" />
                              {t('حفظ', 'Save')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingItemId(null)}
                              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600"
                            >
                              <X className="h-4 w-4" />
                              {t('إلغاء', 'Cancel')}
                            </button>
                          </form>
                        </td>
                      ) : (
                        <>
                          <td className="px-5 py-3.5 font-semibold text-slate-800">{item.name_ar}</td>
                          <td className="px-5 py-3.5 font-mono">{formatPrice(item.sale_price)} {currency}</td>
                          <td className="px-5 py-3.5 text-xs">
                            {formatNumber(Number(item.tax_rate ?? region.tax_rate), { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%
                          </td>
                          <td className="px-5 py-3.5 text-xs">
                            {isProduct ? t('منتج', 'Product') : t('خدمة', 'Service')}
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs font-bold">
                            {isProduct ? (
                              <span className={availableQty <= 0 ? 'text-rose-600' : 'text-emerald-700'}>
                                {formatNumber(availableQty, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              item.is_active
                                ? 'bg-green-50 text-green-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}>
                              {item.is_active ? t('مفعّل', 'Active') : t('معطّل', 'Inactive')}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => beginEdit(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                {t('تعديل', 'Edit')}
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => toggleItemStatus(item)}
                                className="rounded-lg border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                              >
                                {item.is_active ? t('تعطيل', 'Deactivate') : t('تفعيل', 'Activate')}
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => deleteItem(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {t('حذف', 'Delete')}
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
