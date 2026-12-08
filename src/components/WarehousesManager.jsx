import React, { useCallback, useEffect, useState } from 'react';
import { Boxes, Loader2, MapPin, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';

export default function WarehousesManager({ org, branches = [] }) {
  const { language, t } = useLanguage();
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [branchId, setBranchId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadWarehouses = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from('warehouses')
      .select('id, name, location, branch_id, is_active, created_at')
      .eq('org_id', org.id)
      .order('name', { ascending: true });
    if (loadError) throw loadError;
    return data || [];
  }, [org.id]);

  useEffect(() => {
    let active = true;
    loadWarehouses()
      .then((rows) => {
        if (active) setWarehouses(rows);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || t('تعذر تحميل المستودعات.', 'Unable to load warehouses.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadWarehouses, t]);

  const createWarehouse = async (event) => {
    event.preventDefault();
    if (!name.trim() || !branchId) {
      setError(t('أدخل اسم المستودع وحدد الفرع.', 'Enter a warehouse name and select its branch.'));
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { error: insertError } = await supabase.from('warehouses').insert([{
        org_id: org.id,
        branch_id: branchId,
        name: name.trim(),
        location: location.trim() || null,
        is_active: true
      }]);
      if (insertError) throw insertError;
      setName('');
      setLocation('');
      setShowForm(false);
      setSuccess(t('تمت إضافة المستودع.', 'Warehouse added.'));
      setWarehouses(await loadWarehouses());
    } catch (insertError) {
      setError(insertError.message || t('تعذر إضافة المستودع.', 'Unable to add warehouse.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><Boxes className="h-5 w-5" /></span>
          <div>
            <h2 className="font-extrabold text-slate-900">{t('إدارة المستودعات', 'Warehouse management')}</h2>
            <p className="mt-1 text-xs text-slate-500">{t('اربط المستودع بفرعه لتسهيل تنظيم المخزون.', 'Assign each warehouse to a branch to organize inventory.')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setBranchId((current) => current || branches[0]?.id || '');
            setShowForm((open) => !open);
            setError('');
          }}
          disabled={!branches.length}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {t('إضافة مستودع', 'Add warehouse')}
        </button>
      </div>

      {showForm && (
        <form onSubmit={createWarehouse} className="grid gap-3 border-b border-slate-100 bg-slate-50 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-xs font-bold text-slate-700">
            {t('اسم المستودع *', 'Warehouse name *')}
            <input required value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
          </label>
          <label className="text-xs font-bold text-slate-700">
            {t('الفرع *', 'Branch *')}
            <select required value={branchId} onChange={(event) => setBranchId(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
              <option value="">{t('اختر الفرع', 'Select a branch')}</option>
              {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-700">
            {t('الموقع / الوصف', 'Location / description')}
            <input value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
          </label>
          <button disabled={saving} className="mt-auto min-h-10 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white disabled:opacity-50">
            {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ المستودع', 'Save warehouse')}
          </button>
        </form>
      )}
      {error && <div role="alert" className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {success && <div role="status" className="m-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

      {loading ? (
        <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" />{t('جاري تحميل المستودعات...', 'Loading warehouses...')}</div>
      ) : warehouses.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">{t('لا توجد مستودعات مسجلة بعد.', 'No warehouses have been added yet.')}</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {warehouses.map((warehouse) => (
            <div key={warehouse.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex items-center gap-3">
                <Boxes className="h-4 w-4 text-amber-700" />
                <div>
                  <strong className="text-sm text-slate-800">{warehouse.name}</strong>
                  <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                    <MapPin className="h-3.5 w-3.5" />
                    {warehouse.location || t('لا يوجد وصف للموقع', 'No location description')}
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                {branches.find((branch) => branch.id === warehouse.branch_id)?.name || '—'}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
