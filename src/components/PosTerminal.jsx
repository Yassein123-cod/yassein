import React, { useCallback, useEffect, useState } from 'react';
import {
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Banknote,
  CreditCard,
  Clock,
  CheckCircle2,
  Receipt,
  Eye,
  Loader2
} from 'lucide-react';
import { createPosInvoiceAndEntry } from '../services/posService';
import { calculatePosTotals } from '../services/posCalculations';
import { supabase } from '../lib/supabase';
import PosReceiptModal from './PosReceiptModal';
import { useLanguage } from '../i18n/LanguageContext';
import { formatCurrency as formatLocalizedCurrency, formatNumber } from '../utils/formatters';
import { organizationRegion } from '../config/regions';

export default function PosTerminal({ org, activeBranch, onInvoiceCreated }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const region = organizationRegion(org);
  const defaultTaxRate = region.tax_rate;
  const formatCurrency = (value) => formatLocalizedCurrency(value, language, { currency: region.currency_code, currencySymbol: region.currency_symbol });
  const [catalog, setCatalog] = useState([]);
  const [soldQuantities, setSoldQuantities] = useState({});
  const [purchasedQuantities, setPurchasedQuantities] = useState({});
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [cart, setCart] = useState([]);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [submitting, setSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const queryCatalog = useCallback(async () => {
    const { data, error } = await supabase
      .from('items')
      .select('id, name_ar, sale_price, tax_rate, item_type, is_active, opening_stock')
      .eq('org_id', org.id)
      .eq('is_active', true)
      .order('name_ar', { ascending: true });

    if (error) throw error;
    return (data || []).map((item) => ({
      ...item,
      sale_price: Number(item.sale_price),
      tax_rate: Number(item.tax_rate ?? defaultTaxRate),
      opening_stock: Number(item.opening_stock) || 0
    }));
  }, [org.id, defaultTaxRate]);

  const querySoldQuantities = useCallback(async () => {
    let query = supabase.from('invoices').select('items, branch_id').eq('org_id', org.id);
    if (activeBranch?.id) {
      query = query.eq('branch_id', activeBranch.id);
    }
    const { data, error } = await query;
    if (error) return {};

    const totals = {};
    (data || []).forEach((inv) => {
      const list = Array.isArray(inv.items) ? inv.items : [];
      list.forEach((i) => {
        const id = i.id;
        const qty = Number(i.qty) || 0;
        if (id) {
          totals[id] = (totals[id] || 0) + qty;
        }
      });
    });
    return totals;
  }, [org.id, activeBranch?.id]);

  const queryPurchasedQuantities = useCallback(async () => {
    let query = supabase.from('purchase_invoices').select('items, branch_id').eq('org_id', org.id);
    if (activeBranch?.id) {
      query = query.eq('branch_id', activeBranch.id);
    }
    const { data, error } = await query;
    if (error) return {};

    const totals = {};
    (data || []).forEach((inv) => {
      const list = Array.isArray(inv.items) ? inv.items : [];
      list.forEach((i) => {
        const id = i.id || i.item_id;
        const qty = Number(i.qty ?? i.quantity) || 0;
        if (id) {
          totals[id] = (totals[id] || 0) + qty;
        }
      });
    });
    return totals;
  }, [org.id, activeBranch?.id]);

  useEffect(() => {
    let active = true;
    Promise.all([queryCatalog(), querySoldQuantities(), queryPurchasedQuantities()])
      .then(([items, soldData, purchasedData]) => {
        if (active) {
          setCatalog(items);
          setSoldQuantities(soldData);
          setPurchasedQuantities(purchasedData);
        }
      })
      .catch((error) => {
        if (active) setCatalogError(error.message || t('تعذر تحميل أصناف نقطة البيع.', 'Unable to load point-of-sale items.'));
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
    };
  }, [queryCatalog, querySoldQuantities, queryPurchasedQuantities, t]);

  const refreshCatalog = async (showSpinner = true) => {
    if (showSpinner) setLoadingCatalog(true);
    setCatalogError('');
    try {
      const [items, soldData, purchasedData] = await Promise.all([
        queryCatalog(),
        querySoldQuantities(),
        queryPurchasedQuantities()
      ]);
      setCatalog(items);
      setSoldQuantities(soldData);
      setPurchasedQuantities(purchasedData);
    } catch (error) {
      setCatalogError(error.message || t('تعذر تحميل أصناف نقطة البيع.', 'Unable to load point-of-sale items.'));
    } finally {
      if (showSpinner) setLoadingCatalog(false);
    }
  };

  const getAvailableStock = useCallback((item) => {
    if (!item || item.item_type !== 'product') return null;
    return (Number(item.opening_stock) || 0) + (purchasedQuantities[item.id] || 0) - (soldQuantities[item.id] || 0);
  }, [purchasedQuantities, soldQuantities]);

  const addToCart = (item) => {
    setErrorMsg('');
    const available = getAvailableStock(item);
    const existing = cart.find((i) => i.id === item.id);
    const currentQty = existing ? existing.qty : 0;

    if (available !== null && currentQty + 1 > available) {
      setErrorMsg(
        available <= 0
          ? t(`نفدت كمية المنتج "${item.name_ar}" من المخزون.`, `"${item.name_ar}" is out of stock.`)
          : t(`الكمية المتوفرة من "${item.name_ar}" هي ${available} فقط.`, `Only ${available} units of "${item.name_ar}" are available.`)
      );
      return;
    }

    setCart((prev) => {
      const found = prev.find((i) => i.id === item.id);
      if (found) {
        return prev.map((i) => (i.id === item.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { ...item, qty: 1 }];
    });
  };

  const handleAddCustomItem = (e) => {
    e.preventDefault();
    const priceNum = parseFloat(customPrice);
    if (!customName.trim() || isNaN(priceNum) || priceNum <= 0) return;

    addToCart({
      id: `custom-${Date.now()}`,
      name_ar: customName.trim(),
      sale_price: priceNum,
      tax_rate: region.tax_rate,
      item_type: 'service'
    });
    setCustomName('');
    setCustomPrice('');
  };

  const updateQty = (id, delta) => {
    setErrorMsg('');
    const targetItem = cart.find((i) => i.id === id);
    if (!targetItem) return;

    if (delta > 0) {
      const catalogItem = catalog.find((c) => c.id === id) || targetItem;
      const available = getAvailableStock(catalogItem);
      if (available !== null && targetItem.qty + delta > available) {
        setErrorMsg(t(`لا يمكن تجاوز الكمية المتوفرة (${available}) لصنف "${targetItem.name_ar}".`, `Cannot exceed available stock (${available}) for "${targetItem.name_ar}".`));
        return;
      }
    }

    setCart((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const { subtotal, vatAmount, totalAmount } = calculatePosTotals(cart, region.tax_rate);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setErrorMsg('');

    for (const cartItem of cart) {
      const catalogItem = catalog.find((c) => c.id === cartItem.id) || cartItem;
      const available = getAvailableStock(catalogItem);
      if (available !== null && cartItem.qty > available) {
        setErrorMsg(
          available <= 0
            ? t(`نفدت كمية "${cartItem.name_ar}" من المخزون. احذفه من السلة لإتمام الفاتورة.`, `"${cartItem.name_ar}" is out of stock. Remove it from the cart to checkout.`)
            : t(`الكمية المطلوبة من "${cartItem.name_ar}" (${cartItem.qty}) تتجاوز المتوفر (${available}).`, `Requested quantity for "${cartItem.name_ar}" (${cartItem.qty}) exceeds available stock (${available}).`)
        );
        return;
      }
    }

    setSubmitting(true);

    try {
      const result = await createPosInvoiceAndEntry({
        orgId: org.id,
        org,
        branch: activeBranch,
        items: cart,
        paymentMethod
      });

      setLastReceipt(result);
      setReceiptModalOpen(true);
      setCart([]);
      await refreshCatalog(false);
      if (onInvoiceCreated) onInvoiceCreated();
    } catch (err) {
      setErrorMsg(err.message || t('حدث خطأ أثناء إصدار الفاتورة والقيد', 'An error occurred while issuing the invoice and journal entry.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6" dir={dir}>
      {/* القسم الأيمن: الأصناف والخدمات */}
      <div className="lg:col-span-2 space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-800">{t('نقطة البيع السريعة (POS)', 'Point of Sale (POS)')}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('الأسعار حسب إعداد الضريبة لكل صنف • الفرع النشط:', 'Prices reflect each item tax setting • Active branch:')}{' '}
                <span className="font-bold text-indigo-600">{activeBranch.name}</span>
              </p>
            </div>
          </div>

          {catalogError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              <p>{catalogError}</p>
              <button
                type="button"
                onClick={() => refreshCatalog(true)}
                className="mt-2 font-bold underline"
              >
                {t('إعادة المحاولة', 'Retry')}
              </button>
            </div>
          ) : loadingCatalog ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
              {t('جاري تحميل أصناف المنشأة...', 'Loading organization items...')}
            </div>
          ) : catalog.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500">
              {t('لا توجد أصناف مفعّلة. أضف المنتجات والخدمات من قائمة الإدارة أولاً.', 'No active items. Add products and services from the management screen first.')}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {catalog.map((item) => {
                const isProduct = item.item_type === 'product';
                const available = getAvailableStock(item);
                const inCartQty = cart.find((c) => c.id === item.id)?.qty || 0;
                const remainingToAdd = available !== null ? available - inCartQty : null;
                const outOfStock = isProduct && available <= 0;
                const maxedOut = isProduct && remainingToAdd <= 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={maxedOut}
                    onClick={() => addToCart(item)}
                    className={`group flex flex-col justify-between gap-3 rounded-xl border p-4 text-start transition ${
                      outOfStock
                        ? 'cursor-not-allowed border-rose-200 bg-rose-50/40 opacity-75'
                        : maxedOut
                          ? 'cursor-not-allowed border-amber-200 bg-amber-50/40 opacity-85'
                          : 'cursor-pointer border-slate-200 hover:border-indigo-600 hover:bg-indigo-50/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className={`font-bold text-sm ${outOfStock ? 'text-slate-500' : 'text-slate-800 group-hover:text-indigo-700'}`}>
                        {item.name_ar}
                      </div>
                      {isProduct && (
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            outOfStock
                              ? 'bg-rose-100 text-rose-700'
                              : available <= 5
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {outOfStock
                            ? t('نفدت الكمية', 'Out of stock')
                            : t(
                                `متوفر: ${formatNumber(available, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`,
                                `Stock: ${formatNumber(available, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
                              )}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        <span className={`block font-mono text-sm font-bold ${outOfStock ? 'text-slate-400' : 'text-indigo-600'}`}>
                          {formatCurrency(item.sale_price)}
                        </span>
                        <span className="mt-1 block text-[10px] text-slate-500">
                          {item.tax_rate > 0 ? t(
                            `شامل ضريبة ${formatNumber(item.tax_rate, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`,
                            `Includes ${formatNumber(item.tax_rate, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}% tax`
                          ) : t('معفى من الضريبة', 'Tax exempt')}
                        </span>
                      </span>
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                          maxedOut
                            ? 'bg-slate-200 text-slate-400'
                            : 'bg-slate-100 group-hover:bg-indigo-600 group-hover:text-white'
                        }`}
                      >
                        <Plus className="h-4 w-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* إضافة بند مخصص */}
          <form onSubmit={handleAddCustomItem} className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap gap-3">
            <input
              type="text"
              placeholder={t('إضافة خدمة أو صنف مخصص...', 'Add a custom service or item...')}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <input
              type="number"
              step="0.01"
              min="1"
              placeholder={t('سعر البيع شامل الضريبة', 'Tax-inclusive sale price')}
              value={customPrice}
              onChange={(e) => setCustomPrice(e.target.value)}
              className="w-40 px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition cursor-pointer"
            >
              {t('إضافة للفاتورة', 'Add to Invoice')}
            </button>
          </form>
        </div>

        {/* إشعار نجاح الفاتورة والقيد الآلي */}
        {lastReceipt && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-col lg:flex-row items-start gap-4">
            <div className="flex items-start gap-4 flex-1">
              <div className="bg-emerald-600 text-white p-2.5 rounded-xl shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1 text-sm">
                <div className="font-bold text-emerald-900 text-base">
                  {t(`تم إصدار الفاتورة ${lastReceipt.invoice.invoice_number} وترحيل القيد المحاسبي ${lastReceipt.journalEntry.entry_number} تلقائياً!`, `Invoice ${lastReceipt.invoice.invoice_number} was issued and journal entry ${lastReceipt.journalEntry.entry_number} posted automatically!`)}
                </div>
                <div className="text-emerald-800">
                  {t('• الحساب المدين (التحصيل):', '• Debit account (collection):')} <span className="font-bold">{lastReceipt