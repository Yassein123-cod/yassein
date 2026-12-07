import React, { useState } from 'react';
import { Building2, CheckCircle2, Save } from 'lucide-react';
import { supabase } from '../lib/supabase';

const DEFAULT_ORGANIZATION_ADDRESS = 'المملكة العربية السعودية';

export default function OrganizationSettings({ org, onOrganizationUpdated }) {
  const [name, setName] = useState(org.name || '');
  const [vatNumber, setVatNumber] = useState(org.vat_number || '');
  const [commercialRegistration, setCommercialRegistration] = useState(
    org.commercial_registration_number || ''
  );
  const [nationalAddress, setNationalAddress] = useState(
    org.national_address || DEFAULT_ORGANIZATION_ADDRESS
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    setSaved(false);

    const normalizedVat = vatNumber.trim();
    if (normalizedVat && !/^\d{15}$/.test(normalizedVat)) {
      setErrorMsg('يجب أن يتكون الرقم الضريبي من 15 رقماً بالضبط.');
      return;
    }

    if (!name.trim()) {
      setErrorMsg('اسم المنشأة مطلوب.');
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('organizations')
        .update({
          name: name.trim(),
          vat_number: normalizedVat || null,
          commercial_registration_number: commercialRegistration.trim() || null,
          national_address: nationalAddress.trim() || DEFAULT_ORGANIZATION_ADDRESS
        })
        .eq('id', org.id)
        .select('*')
        .single();

      if (error) throw error;
      onOrganizationUpdated(data);
      setSaved(true);
    } catch (error) {
      setErrorMsg(error.message || 'تعذر حفظ بيانات المنشأة.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B2545] text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">إعدادات المنشأة والضريبة</h2>
            <p className="mt-1 text-sm text-slate-500">
              تُحفظ البيانات مباشرة في سجل المنشأة وتُستخدم في الفواتير ورمز QR.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
        {saved && (
          <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm font-semibold text-green-800">
            <CheckCircle2 className="h-4 w-4" />
            تم حفظ بيانات المنشأة بنجاح.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="organization-name" className="mb-1.5 block text-sm font-semibold text-slate-700">
              الاسم التجاري للمنشأة
            </label>
            <input
              id="organization-name"
              type="text"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
            />
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="organization-vat" className="mb-1.5 block text-sm font-semibold text-slate-700">
                الرقم الضريبي (15 رقماً)
              </label>
              <input
                id="organization-vat"
                type="text"
                inputMode="numeric"
                maxLength={15}
                pattern="[0-9]{15}"
                dir="ltr"
                placeholder="310000000000003"
                value={vatNumber}
                onChange={(event) => setVatNumber(event.target.value.replace(/\D/g, ''))}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-left text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
              />
            </div>

            <div>
              <label htmlFor="organization-cr" className="mb-1.5 block text-sm font-semibold text-slate-700">
                رقم السجل التجاري
              </label>
              <input
                id="organization-cr"
                type="text"
                value={commercialRegistration}
                onChange={(event) => setCommercialRegistration(event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="organization-address" className="mb-1.5 block text-sm font-semibold text-slate-700">
              عنوان المنشأة / الفرع
            </label>
            <textarea
              id="organization-address"
              rows={3}
              value={nationalAddress}
              onChange={(event) => setNationalAddress(event.target.value)}
              placeholder={DEFAULT_ORGANIZATION_ADDRESS}
              className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              أدخل العنوان التفصيلي للمنشأة أو الفرع؛ سيُحفظ العنوان الافتراضي إذا تُرك الحقل فارغاً.
            </p>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-5">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-sm font-bold text-white transition hover:bg-green-800 disabled:cursor-wait disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'جاري الحفظ...' : 'حفظ بيانات المنشأة'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
