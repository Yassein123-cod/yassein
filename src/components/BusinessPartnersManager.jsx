import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Loader2, Pencil, Plus, Printer, UsersRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import RecordDetailsModal from './RecordDetailsModal';

export default function BusinessPartnersManager({ orgId, orgName, partnerType, mode = 'list', onOpenCreate, onBackToList }) {
  const { language, t } = useLanguage();
  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(mode !== 'create');
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedPartner, setSelectedPartner] = useState(null);

  const isCustomer = partnerType === 'customer';
  const isCreateMode = mode === 'create';
  const title = isCustomer ? t('إدارة العملاء', 'Customer management') : t('إدارة الموردين', 'Supplier management');
  const partnerFields = [
    { key: 'name', label: t('الاسم', 'Name'), required: true },
    { key: 'phone', label: t('رقم الجوال', 'Mobile number'), type: 'tel' },
    { key: 'tax_number', label: t('الرقم الضريبي', 'Tax number') }
  ];

  const savePartner = async (form) => {
    if (!form.name.trim()) throw new Error(t('أدخل الاسم.', 'Enter a name.'));
    let query = supabase.from('business_partners').update({
      name: form.name.trim(), phone: form.phone.trim() || null, tax_number: form.tax_number.trim() || null
    }).eq('id', selectedPartner.record.id).eq('org_id', orgId).eq('partner_type', partnerType)
      .eq('name', selectedPartner.record.name);
    query = selectedPartner.record.phone == null ? query.is('phone', null) : query.eq('phone', selectedPartner.record.phone);
    query = selectedPartner.record.tax_number == null ? query.is('tax_number', null) : query.eq('tax_number', selectedPartner.record.tax_number);
    const { data, error: saveError } = await query.select('id, name, partner_type, phone, tax_number, created_at').maybeSingle();
    if (saveError) throw saveError;
    if (!data) throw new Error(t('تغيرت البيانات؛ أعد تحميل القائمة.', 'The record changed; reload the list.'));
    setPartners((current) => current.map((partner) => partner.id === data.id ? data : partner));
  };

  const loadPartners = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from('business_partners')
      .select('id, name, partner_type, phone, tax_number, created_at')
      .eq('org_id', orgId)
      .eq('partner_type', partnerType)
      .order('name', { ascending: true })
      .limit(500);
    if (loadError) throw loadError;
    return data || [];
  }, [orgId, partnerType]);

  useEffect(() => {
    if (isCreateMode) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    loadPartners()
      .then((rows) => {
        if (active) setPartners(rows);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || t('تعذر تحميل القائمة.', 'Unable to load the list.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isCreateMode, loadPartners, t]);

  const handleCreate = async (event) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(t('أدخل الاسم.', 'Enter a name.'));
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { error: insertError } = await supabase.from('business_partners').insert([{
        org_id: orgId,
        name: name.trim(),
        partner_type: partnerType,
        phone: phone.trim() || null,
        tax_number: taxNumber.trim() || null
      }]);
      if (insertError) throw insertError;
      setName('');
      setPhone('');
      setTaxNumber('');
      setSuccess(isCustomer
        ? t('تمت إضافة العميل.', 'Customer added.')
        : t('تمت إضافة المورد.', 'Supplier added.'));
      if (onBackToList) {
        onBackToList();
      } else {
        setPartners(await loadPartners());
      }
    } catch (insertError) {
      setError(insertError.message || t('تعذر حفظ البيانات.', 'Unable to save the record.'));
    } finally {
      setSaving(false);
    }
  };

  if (isCreateMode) {
    return (
      <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <UsersRound className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  {isCustomer ? t('إضافة عميل جديد', 'Add new customer') : t('إضافة مورد جديد', 'Add new supplier')}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t('البيانات مرتبطة بالمنشأة الحالية فقط.', 'Records are scoped to the current organization.')}
                </p>
              </div>
            </div>
            {onBackToList && (
              <button
                type="button"
                onClick={onBackToList}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <ArrowRight className="h-4 w-4" />
                {isCustomer ? t('العودة إلى سجل العملاء', 'Back to customers') : t('العودة إلى الموردين', 'Back to suppliers')}
              </button>
            )}
          </div>

          <form onSubmit={handleCreate} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-bold text-slate-700">
              {t('الاسم *', 'Name *')}
              <input
                autoComplete="organization"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('رقم الجوال', 'Mobile number')}
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('الرقم الضريبي', 'Tax number')}
              <input
                inputMode="numeric"
                dir="ltr"
                value={taxNumber}
                onChange={(event) => setTaxNumber(event.target.value)}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ', 'Save')}
              </button>
            </div>
          </form>

          {error && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          {success && <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <UsersRound className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {t('البيانات مرتبطة بالمنشأة الحالية فقط.', 'Records are scoped to the current organization.')}
              </p>
            </div>
          </div>
          {onOpenCreate && (
            <button
              type="button"
              onClick={onOpenCreate}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              {isCustomer ? t('إضافة عميل', 'Add customer') : t('إضافة مورد', 'Add supplier')}
            </button>
          )}
        </div>

        {error && <div role="alert" className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
            {t('جاري تحميل البيانات...', 'Loading records...')}
          </div>
        ) : partners.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            {isCustomer ? t('لا يوجد عملاء مسجلون بعد.', 'No customers have been added yet.') : t('لا يوجد موردون مسجلون بعد.', 'No suppliers have been added yet.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-start text-sm">
              <thead className="bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3">{t('الاسم', 'Name')}</th>
                  <th className="px-5 py-3">{t('رقم الجوال', 'Mobile')}</th>
                  <th className="px-5 py-3">{t('الرقم الضريبي', 'Tax number')}</th>
                  <th className="px-5 py-3">{t('تاريخ الإضافة', 'Added')}</th>
                  <th className="px-5 py-3">{t('الإجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {partners.map((partner) => (
                  <tr key={partner.id}>
                    <td className="px-5 py-3.5 font-semibold text-slate-800">{partner.name}</td>
                    <td className="px-5 py-3.5 font-mono" dir="ltr">{partner.phone || '—'}</td>
                    <td className="px-5 py-3.5 font-mono" dir="ltr">{partner.tax_number || '—'}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {partner.created_at ? new Date(partner.created_at).toLocaleDateString(language === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US') : '—'}
                    </td>
                    <td className="px-5 py-3.5"><div className="flex gap-2">
                      <button type="button" title={t('تعديل', 'Edit')} aria-label={t(`تعديل ${partner.name}`, `Edit ${partner.name}`)} onClick={() => setSelectedPartner({ record: partner, editable: true })} className="rounded-lg border border-slate-200 p-2 text-blue-700"><Pencil className="h-4 w-4" /></button>
                      <button type="button" title={t('عرض وطباعة', 'View & print')} aria-label={t(`طباعة ${partner.name}`, `Print ${partner.name}`)} onClick={() => setSelectedPartner({ record: partner, editable: false })} className="rounded-lg border border-slate-200 p-2 text-emerald-700"><Printer className="h-4 w-4" /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {selectedPartner && <RecordDetailsModal title={isCustomer ? t('بيانات العميل', 'Customer details') : t('بيانات المورد', 'Supplier details')} orgName={orgName} fields={partnerFields} values={{ name: selectedPartner.record.name || '', phone: selectedPartner.record.phone || '', tax_number: selectedPartner.record.tax_number || '' }} editable={selectedPartner.editable} onSave={savePartner} onClose={() => setSelectedPartner(null)} />}
    </div>
  );
}
