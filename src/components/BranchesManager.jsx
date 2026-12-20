import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Wallet, MapPin, Loader2, CheckCircle2, Pencil, Printer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import RecordDetailsModal from './RecordDetailsModal';
import { fetchBranchUsage } from '../services/branchLimitService';
import { branchLimitMessage, isBranchLimitError } from '../utils/branchLimits';

export default function BranchesManager({ org, activeBranch, restrictedBranchId, onSelectBranch, onAccountCreated, focusBranchId }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const [branches, setBranches] = useState([]);
  const [accountsMap, setAccountsMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [editingBranch, setEditingBranch] = useState(null);
  const [printBranch, setPrintBranch] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [branchUsage, setBranchUsage] = useState(null);

  const fetchBranches = useCallback(async () => {
    setLoading(true);
    setBranchUsage(null);
    let branchesQuery = supabase
        .from('branches')
        .select('*')
        .eq('org_id', org.id);
    if (restrictedBranchId) branchesQuery = branchesQuery.eq('id', restrictedBranchId);
    const [branchesRes, accountsRes] = await Promise.all([
      branchesQuery.order('created_at', { ascending: true }),
      supabase
        .from('accounts')
        .select('id, code, name_ar')
        .eq('org_id', org.id)
        .like('code', '1101%')
    ]);

    if (branchesRes.error) {
      setErrorMsg(branchesRes.error.message || t('تعذر تحميل الفروع.', 'Unable to load branches.'));
    } else if (branchesRes.data) {
      setBranches(branchesRes.data);
    }

    if (accountsRes.error) {
      setErrorMsg(accountsRes.error.message || t('تعذر تحميل حسابات الصناديق.', 'Unable to load cash accounts.'));
    } else if (accountsRes.data) {
      const map = {};
      accountsRes.data.forEach((acc) => {
        map[acc.id] = acc;
      });
      setAccountsMap(map);
    }

    try {
      setBranchUsage(await fetchBranchUsage(org.id));
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحميل حدود الفروع.', 'Unable to load branch limits.'));
    }
    setLoading(false);
  }, [org.id, restrictedBranchId, t]);

  useEffect(() => {
    fetchBranches();
  }, [fetchBranches]);

  useEffect(() => {
    if (loading || !focusBranchId) return;
    const element = document.getElementById(`branch-detail-${focusBranchId}`);
    if (element) {
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [loading, focusBranchId]);

  const handleAddBranch = async (e) => {
    e.preventDefault();
    if (!branchName.trim() || !city.trim()) return;

    setCreating(true);
    setErrorMsg('');
    let currentUsage = branchUsage;

    try {
      if (editingBranch) {
        const { error: updateError } = await supabase.rpc('update_branch_details', {
          p_branch_id: editingBranch.id,
          p_name: branchName.trim(),
          p_city: city.trim(),
          p_address: address.trim() || null
        });
        if (updateError) throw updateError;

        setBranchName('');
        setCity('');
        setAddress('');
        setEditingBranch(null);
        setShowForm(false);
        await fetchBranches();
        if (onAccountCreated) await onAccountCreated();
        return;
      }

      const usage = await fetchBranchUsage(org.id);
      currentUsage = usage;
      setBranchUsage(usage);
      if (usage.reached) {
        setErrorMsg(branchLimitMessage(usage, t));
        return;
      }
      if (restrictedBranchId) {
        throw new Error(t('لا يمكنك إضافة فروع بهذا الحساب.', 'This account cannot add branches.'));
      }

      // جلب أعلى كود صندوق مسجل فعلياً لتوليد الكود التالي دون تكرار
      const { data: existingCashAccs, error: cashCodesError } = await supabase
        .from('accounts')
        .select('code')
        .eq('org_id', org.id)
        .like('code', '1101__')
        .order('code', { ascending: false })
        .limit(1);
      if (cashCodesError) throw cashCodesError;

      let nextNumber = 1;
      if (existingCashAccs && existingCashAccs.length > 0) {
        const lastCode = existingCashAccs[0].code;
        const lastSuffix = parseInt(lastCode.slice(4), 10);
        if (!isNaN(lastSuffix)) {
          nextNumber = lastSuffix + 1;
        }
      }

      const cashCode = `1101${String(nextNumber).padStart(2, '0')}`;

      const { data: cashParent, error: parentError } = await supabase
        .from('accounts')
        .select('id, is_active, is_group')
        .eq('org_id', org.id)
        .eq('code', '1101')
        .maybeSingle();
      if (parentError) throw parentError;

      // 1. إنشاء حساب صندوق النقدية المستقل في شجرة الحسابات
      const { data: cashAcc, error: accError } = await supabase
        .from('accounts')
        .insert([{
          org_id: org.id,
          code: cashCode,
          name_ar: `صندوق نقدية - ${branchName.trim()}`,
          account_type: 'asset',
          parent_id: cashParent?.is_active && cashParent?.is_group ? cashParent.id : null,
          normal_balance: 'debit',
          is_group: false,
          is_active: true,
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
          address: address.trim() || null,
          is_main: false,
          cash_account_id: cashAcc.id
        }]);

      if (branchError) {
        const { error: cleanupError } = await supabase.from('accounts').delete()
          .eq('org_id', org.id).eq('id', cashAcc.id);
        if (cleanupError) {
          throw new Error(`${isBranchLimitError(branchError) ? branchLimitMessage(usage, t) : branchError.message} ${t('تعذر تنظيف حساب الصندوق:', 'Cash account cleanup failed:')} ${cleanupError.message}`);
        }
        throw branchError;
      }

      setBranchName('');
      setCity('');
      setAddress('');
      setShowForm(false);
      await fetchBranches();
      if (onAccountCreated) onAccountCreated();
    } catch (err) {
      if (isBranchLimitError(err)) {
        await fetchBranches();
        setErrorMsg(branchLimitMessage(currentUsage, t));
      } else {
        setErrorMsg(err.message || t('حدث خطأ أثناء إضافة الفرع', 'An error occurred while adding the branch.'));
      }
    } finally {
      setCreating(false);
    }
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingBranch(null);
    setBranchName('');
    setCity('');
    setAddress('');
  };

  const branchForm = (
    <form onSubmit={handleAddBranch} className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
      <div className="font-bold text-sm text-slate-800">
        {editingBranch ? t('تعديل بيانات الفرع', 'Edit Branch Details') : t('بيانات الفرع الجديد', 'New Branch Details')}
      </div>
      {errorMsg && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{errorMsg}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">{t('اسم الفرع *', 'Branch Name *')}</label>
          <input
            type="text"
            required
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
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 mb-1">{t('العنوان', 'Address')}</label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={creating || (!editingBranch && (!branchUsage || branchUsage.reached || restrictedBranchId))}
          className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-sm font-semibold px-5 py-2 rounded-xl transition cursor-pointer"
        >
          {creating
            ? t('جاري الحفظ...', 'Saving...')
            : editingBranch
            ? t('حفظ التعديلات', 'Save changes')
            : t('حفظ الفرع وتوليد الصندوق', 'Save Branch and Create Cash Account')}
        </button>
        <button
          type="button"
          onClick={closeForm}
          className="text-slate-600 hover:text-slate-800 text-sm font-medium px-3 py-2 cursor-pointer"
        >
          {t('إلغاء', 'Cancel')}
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6" dir={dir}>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-lg font-bold text-slate-800">{t('إدارة الفروع وصناديق النقدية المستقلة', 'Branches and Cash Accounts')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('كل فرع يتم إنشاؤه يحصل تلقائياً على حساب صندوق نقدية مستقل في دليل الحسابات', 'Each new branch automatically gets an independent cash account in the chart of accounts.')}
            </p>
            {branchUsage && <p className="mt-2 text-sm font-semibold text-indigo-700">
              {t(`الفروع المستخدمة: ${branchUsage.usedBranches} من ${branchUsage.branchLimit}`,
                `Branches used: ${branchUsage.usedBranches} of ${branchUsage.branchLimit}`)}
            </p>}
          </div>
          <button
            disabled={loading || creating || !branchUsage || branchUsage.reached || Boolean(restrictedBranchId)}
            onClick={() => {
              closeForm();
              setShowForm(true);
            }}
            className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('إضافة فرع جديد', 'Add Branch')}</span>
          </button>
        </div>

        {branchUsage?.reached && <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p>{branchLimitMessage(branchUsage, t)}</p>
          <a href="mailto:support@namat.cloud" className="mt-2 inline-block font-semibold underline">
            {t('تواصل للترقية', 'Contact us to upgrade')}
          </a>
        </div>}

        {errorMsg && (
          <div className="mb-4 p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">
            {errorMsg}
          </div>
        )}

        {showForm && !editingBranch && <div className="mb-6">{branchForm}</div>}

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
                  id={`branch-detail-${br.id}`}
                  tabIndex={focusBranchId === br.id ? -1 : undefined}
                  className={`rounded-xl p-5 border-2 transition flex flex-col justify-between gap-4 ${
                    isSelected || focusBranchId === br.id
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
                        {br.address && <div className="mt-1 text-xs text-slate-500">{br.address}</div>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        aria-label={t(`طباعة ${br.name}`, `Print ${br.name}`)}
                        onClick={() => setPrintBranch(br)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Printer className="h-3.5 w-3.5" />{t('طباعة', 'Print')}
                      </button>
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 bg-indigo-100 px-2.5 py-1 rounded-lg">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('نشط حالياً', 'Currently Active')}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectBranch(br)}
                          className="text-xs font-semibold text-indigo-600 hover:bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-200 transition cursor-pointer"
                        >
                          {t('تفعيل الفرع', 'Activate Branch')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBranch(br);
                          setBranchName(br.name || '');
                          setCity(br.city || '');
                          setAddress(br.address || '');
                          setErrorMsg('');
                          setShowForm(true);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 transition cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {t('تعديل', 'Edit')}
                      </button>
                    </div>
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
      {showForm && editingBranch && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
          <section
            className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label={t('تعديل بيانات الفرع', 'Edit Branch Details')}
            dir={dir}
          >
            {branchForm}
          </section>
        </div>
      )}
      {printBranch && <RecordDetailsModal title={t('بيانات الفرع', 'Branch details')} orgName={org.name} fields={[
        { key: 'name', label: t('الفرع', 'Branch') },
        { key: 'city', label: t('المدينة', 'City') },
        { key: 'address', label: t('العنوان', 'Address') },
        { key: 'cash', label: t('حساب الصندوق المرتبط', 'Linked cash account') }
      ]} values={{ name: printBranch.name, city: printBranch.city, address: printBranch.address, cash: accountsMap[printBranch.cash_account_id] ? `${accountsMap[printBranch.cash_account_id].code} - ${accountsMap[printBranch.cash_account_id].name_ar}` : '' }} onClose={() => setPrintBranch(null)} />}
    </div>
  );
}