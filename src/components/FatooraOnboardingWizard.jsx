import React, { useState } from 'react';
import { AlertTriangle, FileText, QrCode, ReceiptText, Save, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { emptyFatooraWizardDraft, fatooraStepComplete, sanitizeFatooraWizardDraft } from '../services/fatooraWizard';
import { organizationReadiness } from '../services/zatcaOnboarding';
import ZatcaOnboardingWizard from './ZatcaOnboardingWizard';

const fieldClass = 'mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-100 disabled:bg-slate-100';
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const primaryClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50';

function readDraft(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return { draft: raw ? sanitizeFatooraWizardDraft(JSON.parse(raw)) : emptyFatooraWizardDraft(), blocked: false };
  } catch (error) {
    console.error('Fatoora wizard draft load:', error);
    return { draft: emptyFatooraWizardDraft(), blocked: true };
  }
}

export default function FatooraOnboardingWizard({ org, branches, branchesLoading = false, branchesError = '', membershipId, marketChanged }) {
  const { language, t } = useLanguage();
  const storageKey = `namat:fatoora-wizard:v1:${org.id}:${membershipId}`;
  const [initial] = useState(() => readDraft(storageKey));
  const [draft, setDraft] = useState(initial.draft);
  const [storageError, setStorageError] = useState(initial.blocked);
  const [open, setOpen] = useState(true);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const canEdit = !marketChanged;
  const branchesReady = !branchesLoading && !branchesError;
  const step = draft.step;
  const readiness = organizationReadiness(org);
  const steps = [
    t('المرحلة', 'Phase'), t('البيئة', 'Environment'), t('المنشأة', 'Organization'),
    t('الفروع', 'Branches'), t('القالب', 'Template'), t('المراجعة', 'Review'), t('الربط', 'Connection')
  ];
  const phaseLabel = draft.phase === 'phase1' ? t('المرحلة الأولى · الإصدار', 'Phase 1 · Issuance') : t('المرحلة الثانية · الربط والتكامل', 'Phase 2 · Integration');
  const environmentLabel = draft.environment === 'simulation' ? t('بيئة الاختبار (Simulation)', 'Simulation') : t('البيئة الفعلية (Production)', 'Production');
  const templateLabel = draft.template === 'a4' ? t('فاتورة ضريبية A4', 'A4 tax invoice') : t('إيصال حراري مبسّط 80mm', '80 mm simplified thermal receipt');

  const persist = (next) => {
    if (initial.blocked) return false;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(sanitizeFatooraWizardDraft(next)));
      setStorageError(false);
      return true;
    } catch (error) {
      console.error('Fatoora wizard draft save:', error);
      setStorageError(true);
      return false;
    }
  };
  const update = (patch) => {
    if (!canEdit) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    persist(next);
  };
  const saveAndExit = () => {
    if (persist(draft)) setOpen(false);
  };
  const toggleBranch = (id, checked) => {
    update({ branches: checked ? [...draft.branches, { id, egs: '' }] : draft.branches.filter((item) => item.id !== id) });
  };
  const selectCard = (name, value, title, description, selected, onChange) => (
    <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${selected ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white'} ${!canEdit ? 'cursor-not-allowed opacity-60' : ''}`}>
      <input type="radio" name={name} value={value} checked={selected} disabled={!canEdit} onChange={onChange} className="mt-1 h-4 w-4 accent-green-700" />
      <span><strong className="block text-sm text-slate-900">{title}</strong><span className="mt-1 block text-xs leading-6 text-slate-600">{description}</span></span>
    </label>
  );
  const orgFields = [
    ['name', t('اسم المنشأة', 'Organization name'), org.name, 'organization-name'],
    ['vat', t('الرقم الضريبي', 'VAT number'), org.vat_number, 'organization-vat'],
    ['commercial', t('السجل التجاري', 'Commercial registration'), org.commercial_registration_number, 'organization-cr'],
    ['address', t('العنوان الوطني', 'National address'), org.address, 'organization-address']
  ];
  const staleBranches = branchesReady ? draft.branches.filter((selected) => !branches.some((branch) => branch.id === selected.id)) : [];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6" dir={language === 'ar' ? 'rtl' : 'ltr'} aria-labelledby="fatoora-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white"><ShieldCheck className="h-5 w-5" /></div>
          <div><h2 id="fatoora-title" className="text-lg font-bold text-slate-900">{t('معالج إعداد الفوترة الإلكترونية', 'E-invoicing setup wizard')}</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">{t('إعداد تحضيري من سبع خطوات؛ الربط الفعلي مع فاتورة غير متاح حالياً.', 'Seven-step preparation; live Fatoora integration is not yet available.')}</p>
          </div>
        </div>
        {open && <button type="button" onClick={saveAndExit} className={buttonClass}><Save className="h-4 w-4" />{t('حفظ وخروج', 'Save and exit')}</button>}
      </div>

      {storageError && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{initial.blocked
        ? t('تعذرت قراءة المسودة المحلية؛ لم تُستبدل البيانات الموجودة. تحقق من إعدادات المتصفح أو راجع المسؤول قبل الحفظ.', 'The local draft could not be read; existing data was not overwritten. Check browser settings or contact an administrator before saving.')
        : t('تعذر حفظ المسودة على هذا الجهاز. تبقى التغييرات في الصفحة فقط؛ تحقق من تخزين المتصفح قبل الخروج.', 'The draft could not be saved on this device. Changes remain on this page only; check browser storage before exiting.')}</p>}
      {marketChanged && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{t('احفظ تغيير بلد المنشأة أولاً قبل تعديل المسودة.', 'Save the organization country change before editing the draft.')}</p>}

      {!open ? (
        <div className="mt-5 rounded-xl bg-emerald-50 p-4">
          <p role="status" className="text-sm text-emerald-800">{t('حُفظت المسودة على هذا الجهاز فقط. لم يُفعّل الربط.', 'The draft was saved on this device only. Integration is not active.')}</p>
          <button type="button" onClick={() => setOpen(true)} className={`${buttonClass} mt-3 bg-white`}>{t('استئناف الإعداد', 'Resume setup')}</button>
        </div>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">{t('مسودة · غير متصل', 'Draft · Not connected')}</span>
            <span className="text-xs text-slate-500">{t('الحفظ على هذا المتصفح فقط، دون رمز OTP أو مفاتيح.', 'Saved only in this browser, without OTPs or keys.')}</span>
          </div>
          <nav aria-label={t('خطوات إعداد فاتورة', 'Fatoora setup steps')} className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {steps.map((label, index) => <button key={label} type="button" disabled={!canEdit || index + 1 > step} aria-current={step === index + 1 ? 'step' : undefined} onClick={() => update({ step: index + 1 })} className={`min-w-0 rounded-xl border px-2 py-3 text-start text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60 ${step === index + 1 ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-600'}`}><span className="mb-1 block text-emerald-700">{index + 1}</span>{label}</button>)}
          </nav>

          <div className="mt-5 rounded-xl border border-slate-200 p-4 sm:p-5">
            {step === 1 && <fieldset><legend className="font-bold text-slate-900">{t('اختر المرحلة', 'Choose the phase')}</legend>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {selectCard('fatoora-phase', 'phase1', t('المرحلة الأولى · الإصدار', 'Phase 1 · Issuance'), t('إصدار الفواتير مع رمز QR، دون إرسال لحظي للهيئة.', 'Issue invoices with a QR code without real-time submission.'), draft.phase === 'phase1', () => update({ phase: 'phase1' }))}
                {selectCard('fatoora-phase', 'phase2', t('المرحلة الثانية · الربط والتكامل', 'Phase 2 · Integration'), t('توقيع الفواتير وربطها بالهيئة؛ هذه الإمكانات غير متاحة حالياً.', 'Invoice signing and authority integration are not available yet.'), draft.phase === 'phase2', () => update({ phase: 'phase2' }))}
              </div>
            </fieldset>}
            {step === 2 && <fieldset><legend className="font-bold text-slate-900">{t('اختر البيئة', 'Choose the environment')}</legend>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {selectCard('fatoora-environment', 'simulation', t('بيئة الاختبار (Simulation)', 'Simulation'), t('تجهيز إعدادات الاختبار دون إرسال بيانات.', 'Prepare test settings without submitting data.'), draft.environment === 'simulation', () => update({ environment: 'simulation' }))}
                {selectCard('fatoora-environment', 'production', t('البيئة الفعلية (Production)', 'Production'), t('اختيار تحضيري فقط ولا يفعّل الإنتاج.', 'A preparation choice only; production is not activated.'), draft.environment === 'production', () => update({ environment: 'production' }))}
              </div>
            </fieldset>}
            {step === 3 && <>
              <h3 className="font-bold text-slate-900">{t('راجع بيانات المنشأة المحفوظة', 'Review saved organization details')}</h3>
              <p className="mt-1 text-xs leading-6 text-slate-600">{t('لتعديل البيانات، استخدم إعدادات المنشأة أعلاه واحفظها؛ المعالج يعرض البيانات المحفوظة فقط.', 'Edit and save the organization settings above; the wizard displays saved data only.')}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">{orgFields.map(([key, label, value, target]) => <div key={key}>
                <label htmlFor={`fatoora-${key}`} className="text-sm font-semibold text-slate-700">{label}</label>
                <input id={`fatoora-${key}`} readOnly value={value || ''} placeholder={t('غير مكتمل', 'Missing')} dir={key === 'vat' ? 'ltr' : undefined} aria-invalid={!readiness[key]} className={`${fieldClass} bg-slate-50`} />
                <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs"><span className={readiness[key] ? 'text-emerald-700' : 'text-rose-700'}>{readiness[key] ? t('مكتمل', 'Complete') : t('يرجى الإكمال', 'Required')}</span><a href={`#${target}`} className="font-bold text-emerald-700 underline">{t('تعديل', 'Edit')}</a></div>
              </div>)}</div>
              <p className="mt-3 text-xs text-slate-600">{t('الرقم الضريبي السعودي 15 رقماً ويبدأ وينتهي بالرقم 3. لا يؤكد ذلك صحة التسجيل لدى الهيئة.', 'A Saudi VAT number has 15 digits and starts and ends with 3. This does not verify registration with the authority.')}</p>
            </>}
            {step === 4 && <>
              <h3 className="font-bold text-slate-900">{t('اختر الفروع وأدخل معرّف EGS لكل فرع', 'Select branches and enter an EGS identifier for each')}</h3>
              <p className="mt-1 text-xs leading-6 text-slate-600">{t('المعرّفات للتجهيز فقط؛ لا يعني إدخالها تسجيل وحدات لدى الهيئة.', 'Identifiers are preparation only; entering them does not register devices with the authority.')}</p>
              {branchesLoading && <p role="status" className="mt-3 text-sm text-slate-600">{t('جارٍ تحميل الفروع...', 'Loading branches...')}</p>}
              {branchesError && <p role="alert" className="mt-3 text-sm text-rose-700">{t('تعذر تحميل الفروع:', 'Could not load branches:')} {branchesError}</p>}
              <div className="mt-4 space-y-3">{branches.map((branch) => {
                const selected = draft.branches.find((item) => item.id === branch.id);
                return <div key={branch.id} className="rounded-xl border border-slate-200 p-3">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-800"><input type="checkbox" checked={Boolean(selected)} disabled={!canEdit || !branchesReady} onChange={(event) => toggleBranch(branch.id, event.target.checked)} className="h-4 w-4 accent-green-700" />{branch.name}</label>
                  {selected && <label className="mt-3 block text-xs font-semibold text-slate-600">{t('معرّف وحدة EGS', 'EGS unit identifier')}<input value={selected.egs} disabled={!canEdit || !branchesReady} maxLength={100} onChange={(event) => update({ branches: draft.branches.map((item) => item.id === branch.id ? { ...item, egs: event.target.value } : item) })} placeholder="EGS-01" className={fieldClass} /></label>}
                </div>;
              })}</div>
              {branchesReady && !branches.length && <p role="alert" className="mt-3 text-sm text-amber-800">{t('لا توجد فروع متاحة؛ أضف فرعاً أولاً.', 'No branches are available; add a branch first.')}</p>}
              {staleBranches.map((item) => <div key={item.id} role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><span>{t('فرع محفوظ لم يعد متاحاً:', 'A saved branch is no longer available:')} {item.id}</span><button type="button" disabled={!canEdit} onClick={() => toggleBranch(item.id, false)} className="font-bold underline">{t('إزالة من المسودة', 'Remove from draft')}</button></div>)}
            </>}
            {step === 5 && <fieldset><legend className="font-bold text-slate-900">{t('اختر القالب الافتراضي', 'Choose the default template')}</legend>
              <p className="mt-1 text-xs leading-6 text-slate-600">{t('الاختيار محفوظ في المسودة فقط ولا يغيّر إعدادات الطباعة الحالية.', 'This choice is saved in the draft only and does not change current print settings.')}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {selectCard('fatoora-template', 'a4', t('فاتورة ضريبية A4', 'A4 tax invoice'), t('تنسيق صفحة كامل.', 'Full-page layout.'), draft.template === 'a4', () => update({ template: 'a4' }))}
                {selectCard('fatoora-template', 'thermal', t('إيصال حراري مبسّط 80mm', '80 mm simplified thermal receipt'), t('تنسيق مناسب لطابعة الإيصالات.', 'Receipt-printer layout.'), draft.template === 'thermal', () => update({ template: 'thermal' }))}
              </div>
              {draft.template && <div className="mt-4 rounded-xl bg-slate-50 p-4"><p className="mb-3 text-xs font-bold text-slate-600">{t('معاينة توضيحية لموضع رمز QR', 'Illustrative QR placement preview')}</p>
                <div className={`mx-auto rounded-lg border border-slate-300 bg-white p-4 ${draft.template === 'a4' ? 'max-w-64' : 'max-w-40'}`}>
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700">{draft.template === 'a4' ? <FileText size={17} /> : <ReceiptText size={17} />}{templateLabel}</div>
                  <div className="my-4 space-y-2" aria-hidden="true"><div className="h-2 rounded bg-slate-200" /><div className="h-2 w-3/4 rounded bg-slate-200" /><div className="h-2 w-1/2 rounded bg-slate-200" /></div>
                  <div className="flex justify-end"><div className="rounded border border-dashed border-slate-400 p-2 text-center text-slate-600"><QrCode size={36} aria-hidden="true" /><span className="block text-[10px]">QR</span></div></div>
                </div>
              </div>}
            </fieldset>}
            {step === 6 && <>
              <h3 className="font-bold text-slate-900">{t('مراجعة الاختيارات', 'Review your choices')}</h3>
              {!branchesReady && <p role={branchesError ? 'alert' : 'status'} className="mt-2 text-sm text-amber-800">{branchesError ? t('تعذر تحميل الفروع؛ تحقق من الاتصال قبل المتابعة.', 'Could not load branches; check the connection before continuing.') : t('جارٍ تحميل الفروع...', 'Loading branches...')}</p>}
              {branchesReady && !fatooraStepComplete(6, draft, org, branches) && <p role="alert" className="mt-2 text-sm text-amber-800">{t('تغيّرت بعض البيانات أو الفروع؛ راجع الخطوات وأكملها قبل المتابعة.', 'Some details or branches changed; review and complete the steps before continuing.')}</p>}
              <div className="mt-4 space-y-3">{[
                [1, steps[0], draft.phase ? phaseLabel : t('غير محدد', 'Not selected')],
                [2, steps[1], draft.environment ? environmentLabel : t('غير محدد', 'Not selected')],
                [3, steps[2], orgFields.map(([, label, value]) => `${label}: ${value || '—'}`).join(' · ')],
                [4, steps[3], draft.branches.map((item) => `${branches.find((branch) => branch.id === item.id)?.name || item.id}: ${item.egs || '—'}`).join(' · ') || t('لا توجد فروع محددة', 'No branches selected')],
                [5, steps[4], draft.template ? templateLabel : t('غير محدد', 'Not selected')]
              ].map(([target, label, value]) => <div key={target} className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm"><div className="min-w-0 flex-1"><strong className="block text-slate-800">{label}</strong><p className="mt-1 break-words leading-6 text-slate-600">{value}</p></div><button type="button" disabled={!canEdit} onClick={() => update({ step: target })} className="font-bold text-emerald-700 underline disabled:opacity-50">{t('تعديل', 'Edit')}</button></div>)}</div>
            </>}
            {step === 7 && <>
              <h3 className="font-bold text-slate-900">{t('الربط مع فاتورة', 'Connect to Fatoora')}</h3>
              <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold"><span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800">{t('مسودة', 'Draft')}</span><span className="rounded-full bg-slate-100 px-3 py-1 text-slate-500">{t('جاري الربط — غير متاح', 'Connecting — unavailable')}</span><span className="rounded-full bg-slate-100 px-3 py-1 text-slate-500">{t('متصل — غير متاح', 'Connected — unavailable')}</span></div>
              <p role="status" className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-800"><AlertTriangle className="mt-1 h-4 w-4 shrink-0" />{t('الربط وإصدار الشهادات وإرسال الفواتير غير متاح حالياً. لا تدخل رمز OTP؛ لن تصبح الحالة متصلة حتى يتوفر تكامل فعلي ويؤكد نجاحه.', 'Connection, certificate issuance and invoice submission are unavailable. Do not enter an OTP; the status cannot become connected without a real, confirmed integration.')}</p>
              <label className="mt-4 block text-sm font-semibold text-slate-700">{t('رمز OTP من بوابة فاتورة', 'OTP from the Fatoora portal')}<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled placeholder="••••••" className={fieldClass} /></label>
              <button type="button" disabled className={`${primaryClass} mt-3`}>{t('إتمام الربط', 'Complete connection')}</button>
            </>}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">{t(`الخطوة ${step} من 7`, `Step ${step} of 7`)}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!canEdit || step === 1} onClick={() => update({ step: step - 1 })} className={buttonClass}>{t('السابق', 'Previous')}</button>
              <button type="button" disabled={!canEdit || step === 7 || ((step === 4 || step === 6) && !branchesReady) || !fatooraStepComplete(step, draft, org, branches)} onClick={() => update({ step: step + 1 })} className={primaryClass}>{t('متابعة', 'Continue')}</button>
            </div>
          </div>
        </>
      )}
      <details className="mt-5 border-t border-slate-200 pt-4" onToggle={(event) => setLegacyOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-bold text-slate-700">{t('المسودات وأدوات التجهيز السابقة', 'Previous drafts and preparation tools')}</summary>
        {legacyOpen && <div className="mt-4"><ZatcaOnboardingWizard org={org} branches={branches} membershipId={membershipId} marketChanged={marketChanged} /></div>}
      </details>
    </section>
  );
}
