import React, { useState } from 'react';
import { Building2, Sparkles, ArrowLeft, Loader2, LogOut } from 'lucide-react';
import { createWorkspaceTenant } from '../services/onboardingService';
import { supabase } from '../lib/supabase';

export default function OnboardingWizard({ authUser, onComplete }) {
  const [orgName, setOrgName] = useState('');
  const [businessType, setBusinessType] = useState('salon_spa');
  const [ownerName, setOwnerName] = useState(authUser?.user_metadata?.full_name || '');
  const [city, setCity] = useState('الرياض');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');

    try {
      const workspace = await createWorkspaceTenant({
        orgName,
        businessType,
        ownerName,
        city,
        authUser
      });
      onComplete(workspace);
    } catch (err) {
      setErrorMsg(err.message || 'حدث خطأ أثناء تأسيس المنشأة');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-950 flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl p-8 border border-slate-200">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-600 p-2.5 rounded-2xl text-white">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">تأسيس منشأتك في نمط</h1>
              <p className="text-xs text-slate-500">{authUser?.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="text-xs text-slate-400 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">اسم المنشأة / العلامة التجارية</label>
            <input
              type="text"
              required
              placeholder="مثال: صالون الجمال / مؤسسة الرياض التجارية"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">طبيعة النشاط التجاري</label>
            <select
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            >
              <option value="salon_spa">مراكز العناية والسبا</option>
              <option value="restaurant_cafe">المطاعم والكافيهات</option>
              <option value="retail">التجارة والتجزئة</option>
              <option value="services">الخدمات والمؤسسات</option>
              <option value="custom">نشاط مخصص</option>
            </select>
            <p className="mt-1.5 text-[11px] text-slate-500">
              سنجهّز لك ثلاثة أصناف مبدئية مناسبة لنشاطك، ويمكنك تعديلها لاحقاً.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">اسم المدير / المالك</label>
              <input
                type="text"
                required
                placeholder="ياسين احمد"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">مدينة الفرع الرئيسي</label>
              <input
                type="text"
                required
                placeholder="الرياض"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold rounded-xl shadow-lg flex items-center justify-center gap-2 transition cursor-pointer mt-4"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري تجهيز الحسابات والفرع والأصناف...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>تجهيز المنشأة والدخول</span>
                <ArrowLeft className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}