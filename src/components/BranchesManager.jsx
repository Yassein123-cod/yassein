import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Wallet, MapPin, Loader2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';

export default function BranchesManager({ org, activeBranch, onSelectBranch, onAccountCreated }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const [branches, setBranches] = useState([]);
  const [accountsMap, setAccountsMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [city, setCity] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const fetchBranches = useCallback(async () => {
    setLoading(true);
    const [branchesRes, accountsRes] = await Promise.all([
      supabase
        .from('branches')
        .select('*')
        .eq('org_id', org.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('accounts')
        .select('id, code, name_ar')
        .eq('org_id', org.id)
        .like('code', '1101%')
    ]);

    if (!branchesRes.error && branchesRes.data) {
      setBranches(branchesRes.data);
    }

    if (!accountsRes.error && accountsRes.data) {
      const map = {};
      accountsRes.data.forEach((acc) => {
        map[acc.id] = acc;
      });
      setAccountsMap(map);
    }

    setLoading(false);
  }, [org.id]);

  useEffect(() => {
    fetchBranches();
  }, [fetchBranches]);

  const handleAddBranch = async (e) => {
    e.preventDefault();
    if (!branchName.trim() || !city.trim()) return;

    setCreating(true);
    setErrorMsg('');

    try {
      // جلب أعلى كود صندوق مسجل فعلياً لتوليد الكود التالي دون تكرار
      const { data: existingCashAccs } = await supabase
        .from('accounts')
        .select('code')
        .eq('org_id', org.id)
        .like('code', '1101__')
        .order('code', { ascending: false })
        .limit(1);

      let nextNumber = 1;
      if (existingCashAccs && existingCashAccs.length > 0) {
        const lastCode = existingCashAccs[0].code;
        const lastSuffix = parseInt(lastCode.slice(4), 10);
        if (!isNaN(lastSuffix)) {
          nextNumber = lastSuffix + 1;
        }
      }

      const cashCode = `1101${String(nextNumber).padStart(2, '0')}`;

      // 1. إنشاء حساب صندوق النقدية المستقل في شجرة الحسابات
      const { data: cashAcc, error: accError } = await supabase
        .from('accounts')
        .insert([{
          org_id: org.id,
          code: cashCode,
          name_ar: `صندوق نقدية - ${branchName.trim()}`,
          account_type: 'asset',
          is_system: true
        }])
        .select()
        .single();

      if (accError) throw accError;

      // 2. إنشاء الفرع وربطه بحساب الصندوق
      const { error: branchError } = await supabase
        .from('branches')
        .insert([{
          org_id: org.id,
          name: branchName.trim(),
          city: city.trim(),
          is_main: false,
          cash_account_id: cashAcc.id
        }]);

      if (branchError) throw branchError;

      setBranchName('');
      setCity('');
      setShowForm(false);
      await fetchBranches();
      if (onAccountCreated) onAccountCreated();
    } catch (err) {
      setErrorMsg(err.message || t('حدث خطأ أثناء إضافة الفرع', 'An error occurred while adding the branch.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6" dir={dir}>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-lg font-bold text-slate-800">{t('إدارة الفروع وصناديق النقدية المستقلة', 'Branches and Cash Accounts')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('كل فرع يتم إنشاؤه يحصل تلقائياً على حساب صندوق نقدية مستقل في دليل الحسابات', 'Each new branch automatically gets an independent cash account in the chart of accounts.')}
            </p>
          </div>
          <button
            onClick={() => setShowForm(!showForm)}
            className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('إضافة فرع جديد', 'Add Branch')}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">
            {errorMsg}
          </div>
        )}

        {showForm && (
          <form onSubmit={handleAddBranch} className="mb-6 p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
            <div className="font-bold text-sm text-slate-800">{t('بيانات الفرع الجديد', 'New Branch Details')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('اسم الفرع *', 'Branch Name *')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('مثال: فرع النرجس', 'e.g. North Branch')}
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('المدينة *', 'City *')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('مثال: الرياض', 'e.g. Riyadh')}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={creating}
                className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-sm font-semibold px-5 py-2 rounded-xl transition cursor-pointer"
              >
                {creating ? t('جاري إنشاء الفرع والصندوق...', 'Creating branch and cash account...') : t('حفظ الفرع وتوليد الصندوق', 'Save Branch and Create Cash Account')}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-slate-600 hover:text-slate-800 text-sm font-medium px-3 py-2 cursor-pointer"
              >
                {t('إلغاء', 'Cancel')}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="py-10 flex items-center justify-center text-slate-500 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <span>{t('جاري تحميل الفروع...', 'Loading branches...')}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {branches.map((br) => {
              const isSelected = activeBranch?.id === br.id;
              const cashAcc = accountsMap[br.cash_account_id];
              return (
                <div
                  key={br.id}
                  className={`rounded-xl p-5 border-2 transition flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/30'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                        isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        <Wallet className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>{br.name}</span>
                          {br.is_main && (
                            <span className="text-[11px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md font-semibold">
                              {t('رئيسي', 'Main')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>{br.city}</span>
                        </div>
                      </div>
                    </div>

                    {isSelected ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 bg-indigo-100 px-2.5 py-1 rounded-lg">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{t('نشط حالياً', 'Currently Active')}</span>
                      </span>
                    ) : (
                      <button
                        onClick={() => onSelectBranch(br)}
                        className="text-xs font-semibold text-indigo-600 hover:bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-200 transition cursor-pointer"
                      >
                        {t('تفعيل الفرع', 'Activate Branch')}
                      </button>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">{t('حساب الصندوق المرتبط:', 'Linked Cash Account:')}</span>
                    <span className="font-mono font-semibold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-md">
                      {cashAcc ? `${cashAcc.code} - ${cashAcc.name_ar}` : '110101'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}