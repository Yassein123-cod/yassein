import React, { useState } from 'react';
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
  Eye
} from 'lucide-react';
import { createPosInvoiceAndEntry } from '../services/posService';
import PosReceiptModal from './PosReceiptModal';

const PRESET_CATALOGS = {
  salon_spa: [
    { id: 's1', name: 'مساج استرخائي شامل (60 دقيقة)', price: 230 },
    { id: 's2', name: 'حمام مغربي ملكي', price: 287.5 },
    { id: 's3', name: 'تنظيف بشرة عميق', price: 172.5 },
    { id: 's4', name: 'قص وتصفيف شعر', price: 92 },
    { id: 's5', name: 'عناية بالأظافر (بديكير ومنيكير)', price: 138 },
    { id: 's6', name: 'باقة العناية المتكاملة VIP', price: 460 },
  ],
  restaurant: [
    { id: 'r1', name: 'وجبة برجر كلاسيك', price: 34.5 },
    { id: 'r2', name: 'بيتزا مارغريتا وسط', price: 46 },
    { id: 'r3', name: 'باستا ألفريدو دجاج', price: 40.25 },
    { id: 'r4', name: 'قهوة مختصة V60', price: 18.4 },
    { id: 'r5', name: 'كروسان زبدة طازج', price: 13.8 },
    { id: 'r6', name: 'عصير برتقال طازج', price: 16.1 },
  ],
  retail: [
    { id: 't1', name: 'سماعة بلوتوث لاسلكية', price: 172.5 },
    { id: 't2', name: 'شاحن جداري سريع 30W', price: 86.25 },
    { id: 't3', name: 'حافظة هاتف حماية', price: 46 },
    { id: 't4', name: 'كابل شحن قماشي', price: 34.5 },
    { id: 't5', name: 'بطارية متنقلة 10000mAh', price: 138 },
    { id: 't6', name: 'حامل سيارة مغناطيسي', price: 57.5 },
  ],
  services: [
    { id: 'v1', name: 'استشارة مالية ومحاسبية', price: 575 },
    { id: 'v2', name: 'إعداد دراسة جدوى مبدئية', price: 2300 },
    { id: 'v3', name: 'مراجعة إقرار ضريبي ربع سنوي', price: 1150 },
    { id: 'v4', name: 'خدمة صيانة وتشغيل', price: 345 },
  ],
};

export default function PosTerminal({ org, activeBranch, onInvoiceCreated }) {
  const catalog = PRESET_CATALOGS[org.business_type] || PRESET_CATALOGS.retail;
  const [cart, setCart] = useState([]);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [submitting, setSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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
      name: customName.trim(),
      price: priceNum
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

  const totalAmount = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const subtotal = totalAmount / 1.15;
  const vatAmount = totalAmount - subtotal;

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
        paymentMethod,
        taxIncluded: true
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
                الأسعار شاملة ضريبة القيمة المضافة (15%) • الفرع النشط:{' '}
                <span className="font-bold text-indigo-600">{activeBranch.name}</span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {catalog.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => addToCart(item)}
                className="p-4 rounded-xl border border-slate-200 hover:border-indigo-600 hover:bg-indigo-50/40 text-right transition flex flex-col justify-between gap-3 cursor-pointer group"
              >
                <div className="font-bold text-sm text-slate-800 group-hover:text-indigo-700">
                  {item.name}
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-indigo-600 text-sm">
                    {item.price.toFixed(2)} ر.س
                  </span>
                  <span className="w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-indigo-600 group-hover:text-white flex items-center justify-center transition">
                    <Plus className="w-4 h-4" />
                  </span>
                </div>
              </button>
            ))}
          </div>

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
              placeholder="السعر شامل الضريبة"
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
                    <div className="font-semibold text-sm text-slate-800 truncate">{item.name}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {item.price.toFixed(2)} × {item.qty}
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
          receipt={lastReceipt.receipt}
          invoice={lastReceipt.invoice}
          onClose={() => setReceiptModalOpen(false)}
        />
      )}
    </div>
  );
}