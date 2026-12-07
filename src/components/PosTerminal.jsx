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

export default function PosTerminal({ org, activeBranch, onInvoiceCreated }) {
  const [catalog, setCatalog] = useState([]);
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
      .select('id, name_ar, sale_price, tax_rate, item_type, is_active')
      .eq('org_id', org.id)
      .eq('is_active', true)
      .order('name_ar', { ascending: true });

    if (error) throw error;
    return (data || []).map((item) => ({
      ...item,
      sale_price: Number(item.sale_price),
      tax_rate: Number(item.tax_rate ?? 15)
    }));
  }, [org.id]);

  useEffect(() => {
    let active = true;
    queryCatalog()
      .then((items) => {
        if (active) setCatalog(items);
      })
      .catch((error) => {
        if (active) setCatalogError(error.message || 'تعذر تحميل أصناف نقطة البيع.');
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
    };
  }, [queryCatalog]);

  const refreshCatalog = async () => {
    setLoadingCatalog(true);
    setCatalogError('');
    try {
      setCatalog(await queryCatalog());
    } catch (error) {
      setCatalogError(error.message || 'تعذر تحميل أصناف نقطة البيع.');
    } finally {
      setLoadingCatalog(false);
    }
  };

  const addToCart = (item) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.id === item.id);
      if (existing) {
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
      tax_rate: 15,
      item_type: 'service'
    });
    setCustomName('');
    setCustomPrice('');
  };

  const updateQty = (id, delta) => {
    setCart((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const { subtotal, vatAmount, totalAmount } = calculatePosTotals(cart);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setErrorMsg('');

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
      if (onInvoiceCreated) onInvoiceCreated();
    } catch (err) {
      setErrorMsg(err.message || 'حدث خطأ أثناء إصدار الفاتورة والقيد');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* القسم الأيمن: الأصناف والخدمات */}
      <div className="lg:col-span-2 space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-800">نقطة البيع السريعة (POS)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                الأسعار حسب إعداد الضريبة لكل صنف • الفرع النشط:{' '}
                <span className="font-bold text-indigo-600">{activeBranch.name}</span>
              </p>
            </div>
          </div>

          {catalogError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              <p>{catalogError}</p>
              <button
                type="button"
                onClick={refreshCatalog}
                className="mt-2 font-bold underline"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : loadingCatalog ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
              جاري تحميل أصناف المنشأة...
            </div>
          ) : catalog.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500">
              لا توجد أصناف مفعّلة. أضف المنتجات والخدمات من قائمة الإدارة أولاً.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {catalog.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => addToCart(item)}
                  className="group flex cursor-pointer flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 text-right transition hover:border-indigo-600 hover:bg-indigo-50/40"
                >
                  <div className="font-bold text-sm text-slate-800 group-hover:text-indigo-700">
                    {item.name_ar}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      <span className="block font-mono text-sm font-bold text-indigo-600">
                        {item.sale_price.toFixed(2)} ر.س
                      </span>
                      <span className="mt-1 block text-[10px] text-slate-500">
                        {item.tax_rate > 0 ? `شامل ضريبة ${item.tax_rate}%` : 'معفى من الضريبة'}
                      </span>
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 transition group-hover:bg-indigo-600 group-hover:text-white">
                      <Plus className="h-4 w-4" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* إضافة بند مخصص */}
          <form onSubmit={handleAddCustomItem} className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap gap-3">
            <input
              type="text"
              placeholder="إضافة خدمة أو صنف مخصص..."
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <input
              type="number"
              step="0.01"
              min="1"
              placeholder="سعر البيع شامل الضريبة"
              value={customPrice}
              onChange={(e) => setCustomPrice(e.target.value)}
              className="w-40 px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition cursor-pointer"
            >
              إضافة للفاتورة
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
                  تم إصدار الفاتورة {lastReceipt.invoice.invoice_number} وترحيل القيد المحاسبي {lastReceipt.journalEntry.entry_number} تلقائياً!
                </div>
                <div className="text-emerald-800">
                  • الحساب المدين (التحصيل): <span className="font-bold">{lastReceipt.debitAccountName}</span> بمبلغ{' '}
                  <span className="font-mono font-bold">{Number(lastReceipt.invoice.total_amount).toFixed(2)} ر.س</span>
                </div>
                <div className="text-emerald-700 text-xs">
                  • تم إثبات الإيراد الصافي ({Number(lastReceipt.invoice.subtotal).toFixed(2)} ر.س) وضريبة القيمة المضافة ({Number(lastReceipt.invoice.vat_amount).toFixed(2)} ر.س) في دفتر الأستاذ.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReceiptModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2.5 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Eye className="h-4 w-4" />
              معاينة آخر فاتورة
            </button>
          </div>
        )}
      </div>

      {/* القسم الأيسر: سلة الفاتورة والدفع */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2 pb-4 border-b border-slate-100">
            <ShoppingCart className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800">فاتورة ضريبية مبسطة</h3>
          </div>

          {errorMsg && (
            <div className="mt-3 p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs">
              {errorMsg}
            </div>
          )}

          {cart.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              اختر خدمة أو منتجاً من القائمة لبدء الفاتورة
            </div>
          ) : (
            <div className="divide-y divide-slate-100 my-3 max-h-64 overflow-y-auto">
              {cart.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-800 truncate">{item.name_ar}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {item.sale_price.toFixed(2)} × {item.qty}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">
                      {item.tax_rate > 0 ? `شامل ضريبة ${item.tax_rate}%` : 'معفى من الضريبة'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, -1)}
                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-bold">{item.qty}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, 1)}
                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, -item.qty)}
                      className="w-7 h-7 rounded-lg text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-4">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>المجموع قبل الضريبة:</span>
              <span className="font-mono">{subtotal.toFixed(2)} ر.س</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>ضريبة القيمة المضافة (15%):</span>
              <span className="font-mono">{vatAmount.toFixed(2)} ر.س</span>
            </div>
            <div className="flex justify-between font-extrabold text-base text-slate-900 pt-2 border-t border-slate-100">
              <span>الإجمالي شامل الضريبة:</span>
              <span className="font-mono text-indigo-600">{totalAmount.toFixed(2)} ر.س</span>
            </div>
          </div>

          {/* وسيلة الدفع */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">وسيلة الدفع (توجيه القيد الآلي)</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Banknote className="w-4 h-4" />
                <span>نقدي (كاش)</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                  paymentMethod === 'card'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>شبكة / مدى</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('bnpl')}
                className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                  paymentMethod === 'bnpl'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>تابي / تمارا</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={handleCheckout}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Receipt className="w-5 h-5" />
            <span>{submitting ? 'جاري إصدار الفاتورة والقيد...' : 'إصدار الفاتورة وترحيل القيد'}</span>
          </button>
        </div>
      </div>
      {receiptModalOpen && lastReceipt && (
        <PosReceiptModal
          key={lastReceipt.invoice.id}
          receipt={lastReceipt.receipt}
          invoice={lastReceipt.invoice}
          org={org}
          onClose={() => setReceiptModalOpen(false)}
        />
      )}
    </div>
  );
}