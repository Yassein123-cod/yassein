import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Link2, Plus, Save, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import {
  deviceReadiness, draftForDatabase, draftFromDatabase, emptyZatcaDraft, mergeZatcaDrafts,
  organizationReadiness, prepareZatcaRequestDetails, readinessPercent, sanitizeZatcaDraft
} from '../services/zatcaOnboarding';

const fieldClass = 'mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-100 disabled:bg-slate-100';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function readBackup(key) {
  const raw = window.localStorage.getItem(key);
  if (!raw) return { drafts: [], selectedId: '' };
  const parsed = JSON.parse(raw);
  if (parsed.version !== 1 || !Array.isArray(parsed.drafts) || typeof parsed.selectedId !== 'string') {
    throw new Error('INVALID_ZATCA_BACKUP');
  }
  return { drafts: parsed.drafts.map(sanitizeZatcaDraft), selectedId: parsed.selectedId };
}

export default function ZatcaOnboardingWizard({ org, branches, membershipId, marketChanged }) {
  const { t } = useLanguage();
  const key = `namat:zatca-drafts:v1:${org.id}:${membershipId}`;
  const [drafts, setDrafts] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cloudState, setCloudState] = useState('loading');
  const [localError, setLocalError] = useState(false);
  const [message, setMessage] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  const localBlocked = useRef(false);

  const saveBackup = (nextDrafts, nextSelectedId) => {
    if (localBlocked.current) return false;
    try {
      window.localStorage.setItem(key, JSON.stringify({
        version: 1, drafts: nextDrafts.map(sanitizeZatcaDraft), selectedId: nextSelectedId
      }));
      setLocalError(false);
      return true;
    } catch (error) {
      console.error('ZATCA draft local backup:', error);
      setLocalError(true);
      return false;
    }
  };

  useEffect(() => {
    let active = true;
    async function load() {
      let local = { drafts: [], selectedId: '' };
      try {
        local = readBackup(key);
      } catch (error) {
        console.error('ZATCA draft local backup:', error);
        localBlocked.current = true;
        if (active) setLocalError(true);
      }
      let loaded = local.drafts;
      let available = false;
      try {
        const { data, error } = await supabase.from('zatca_onboarding_drafts')
          .select('id, branch_id, device_name, invoice_type, current_step, plan_signature, plan_qr, plan_simplified, plan_standard, updated_at')
          .eq('org_id', org.id).order('updated_at', { ascending: false });
        if (error) throw error;
        loaded = mergeZatcaDrafts(local.drafts, data);
        available = true;
      } catch (error) {
        console.error('ZATCA draft cloud load:', error);
      }
      if (!active) return;
      if (!loaded.length) {
        if (!globalThis.crypto?.randomUUID) {
          setCloudState(available ? 'ready' : 'unavailable');
          setMessage('RANDOM_UNAVAILABLE');
          setLoading(false);
          return;
        }
        loaded = [emptyZatcaDraft(crypto.randomUUID())];
      }
      setDrafts(loaded);
      setSelectedId(loaded.some((draft) => draft.id === local.selectedId) ? local.selectedId : loaded[0].id);
      setCloudState(available ? 'ready' : 'unavailable');
      setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [key, org.id]);

  const draft = drafts.find((item) => item.id === selectedId);
  const tax = useMemo(() => organizationReadiness(org), [org]);
  const device = useMemo(() => draft ? deviceReadiness(draft, branches) : null, [draft, branches]);
  const details = useMemo(() => {
    if (!showDetails || !draft) return '';
    try { return prepareZatcaRequestDetails(org, draft, branches); } catch { return ''; }
  }, [showDetails, org, draft, branches]);
  const percent = draft ? readinessPercent(org, draft, branches) : 0;
  const canEdit = !loading && !saving && !marketChanged && Boolean(draft);
  const step = draft?.current_step || 1;
  const steps = [
    t('البيانات الضريبية', 'Tax details'),
    t('تعريف الجهاز', 'Device setup'),
    t('رمز التفعيل', 'Activation code'),
    t('خطة الامتثال', 'Compliance plan')
  ];

  const updateDraft = (patch) => {
    if (!canEdit) return;
    const updated = drafts.map((item) => item.id === selectedId ? { ...item, ...patch, dirty: true } : item);
    setDrafts(updated);
    saveBackup(updated, selectedId);
    setMessage('');
    setShowDetails(false);
    setCopied(false);
  };
  const selectDraft = (id) => {
    if (saving) return;
    setSelectedId(id);
    saveBackup(drafts, id);
    setMessage('');
    setShowDetails(false);
  };
  const addDraft = () => {
    if (!canEdit) return;
    if (!globalThis.crypto?.randomUUID) {
      setMessage('RANDOM_UNAVAILABLE');
      return;
    }
    const next = emptyZatcaDraft(crypto.randomUUID());
    const updated = [...drafts, next];
    setDrafts(updated);
    setSelectedId(next.id);
    saveBackup(updated, next.id);
    setMessage('');
    setShowDetails(false);
  };
  const saveDraft = async () => {
    if (!canEdit) return;
    if ((draft.branch_id && !device.branch) || draft.device_name.trim().length > 100 ||
        (draft.invoice_type && !device.invoiceType)) {
      setMessage('INVALID_DEVICE');
      return;
    }
    const savedLocally = saveBackup(drafts, selectedId);
    setSaving(true);
    setMessage('');
    try {
      const payload = draftForDatabase(draft, org.id);
      const query = supabase.from('zatca_onboarding_drafts');
      const result = draft.serverVersion
        ? await query.update(payload).eq('id', draft.id).eq('org_id', org.id)
          .eq('updated_at', draft.serverVersion).select().maybeSingle()
        : await query.insert(payload).select().single();
      if (result.error?.code === '23505') {
        setMessage(savedLocally ? 'CONFLICT_LOCAL' : 'CONFLICT_UNSAVED');
        return;
      }
      if (result.error) throw result.error;
      if (!result.data) {
        setMessage(savedLocally ? 'CONFLICT_LOCAL' : 'CONFLICT_UNSAVED');
        return;
      }
      const remote = draftFromDatabase(result.data);
      const updated = drafts.map((item) => item.id === remote.id ? remote : item);
      setDrafts(updated);
      setCloudState('ready');
      setMessage(saveBackup(updated, selectedId) ? 'CLOUD_SAVED' : 'CLOUD_ONLY');
    } catch (error) {
      console.error('ZATCA draft cloud save:', error);
      setCloudState('unavailable');
      setMessage(savedLocally ? 'LOCAL_ONLY' : 'NOT_SAVED');
    } finally {
      setSaving(false);
    }
  };
  const generateDetails = () => {
    try {
      prepareZatcaRequestDetails(org, draft, branches);
      setShowDetails(true);
      setMessage('');
      setCopied(false);
    } catch {
      setMessage('MISSING_DETAILS');
    }
  };
  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setCopied(true);
    } catch {
      setMessage('COPY_FAILED');
    }
  };
  const feedback = {
    INVALID_DEVICE: t('اختر فرعاً وأدخل اسم الجهاز ونوع الفواتير قبل الحفظ.', 'Choose a branch, device name and invoice type before saving.'),
    MISSING_DETAILS: t('أكمل البيانات الضريبية المحفوظة وبيانات الجهاز أولاً.', 'Complete the saved tax and device details first.'),
    CONFLICT_LOCAL: t('تغيّرت المسودة في جهاز آخر. لم تُستبدل النسخة السحابية؛ بياناتك محفوظة محلياً. أنشئ مسودة جديدة أو راجع المسؤول.', 'This draft changed on another device. The cloud copy was not overwritten; your edits remain local. Create a new draft or contact an administrator.'),
    CONFLICT_UNSAVED: t('تغيّرت المسودة في جهاز آخر، وتعذر الحفظ المحلي؛ انسخ بياناتك قبل مغادرة الصفحة.', 'This draft changed elsewhere and local backup failed; copy your details before leaving.'),
    CLOUD_SAVED: t('حُفظت مسودة التجهيز سحابياً ومحلياً؛ لم يُفعّل الربط.', 'The preparation draft was saved to the cloud and locally; integration is not active.'),
    CLOUD_ONLY: t('حُفظت المسودة سحابياً، لكن تعذر تحديث النسخة المحلية.', 'The draft was saved to the cloud, but the local backup could not be updated.'),
    LOCAL_ONLY: t('حُفظت المسودة على هذا الجهاز فقط؛ تعذر الحفظ السحابي. لا تمسح بيانات المتصفح قبل المزامنة.', 'The draft was saved on this device only; cloud saving failed. Do not clear browser data before syncing.'),
    NOT_SAVED: t('تعذر الحفظ السحابي والمحلي. لا تغادر قبل نسخ البيانات.', 'Cloud and local saving failed. Copy your details before leaving.'),
    COPY_FAILED: t('تعذر النسخ تلقائياً؛ حدد البيانات وانسخها يدوياً.', 'Automatic copy failed; select and copy the details manually.'),
    RANDOM_UNAVAILABLE: t('يتطلب إنشاء مسودة اتصالاً آمناً ومتصفحاً يدعم توليد المعرّفات.', 'Creating a draft requires a secure connection and a browser that can generate identifiers.')
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="zatca-wizard-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white"><ShieldCheck className="h-5 w-5" /></div>
          <div>
            <h2 id="zatca-wizard-title" className="text-lg font-bold text-slate-900">{t('معالج ربط فاتورة — المرحلة الثانية', 'Fatoora Phase 2 Onboarding')}</h2>
            <p className="mt-1 text-sm text-slate-500">{t('معالج إرشادي لتجهيز البيانات؛ الربط الفعلي غير متاح بعد.', 'Guided preparation only; live integration is not yet available.')}</p>
          </div>
        </div>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">{draft && (draft.device_name || draft.branch_id) ? t('قيد الإعداد — غير مربوط', 'In preparation — not connected') : t('غير مربوط', 'Not connected')}</span>
      </div>
      <div className="mt-5 rounded-xl bg-slate-50 p-4">
        <div className="mb-2 flex justify-between gap-3 text-sm font-bold text-slate-700"><span>{t('جاهزية التجهيز', 'Preparation readiness')}</span><span>{percent}%</span></div>
        <div role="progressbar" aria-label={t('جاهزية التجهيز', 'Preparation readiness')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${percent}%` }} /></div>
        <p className="mt-2 text-xs text-slate-500">{t('الحد الحالي 75% للتجهيز؛ النسبة المتبقية تتطلب ربطاً وفحوص امتثال حقيقية غير متاحة بعد.', 'Preparation currently reaches at most 75%; the remainder requires real integration and compliance checks that are not yet available.')}</p>
      </div>
      {marketChanged && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{t('احفظ تغيير بلد المنشأة أولاً قبل تعديل مسودات فاتورة.', 'Save the organization country change before editing Fatoora drafts.')}</p>}
      {localError && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{t('تعذر قراءة أو كتابة النسخة المحلية. لم تُستبدل البيانات المحلية غير المقروءة؛ تحقق من إعدادات المتصفح.', 'The local backup could not be read or written. Unreadable local data was not overwritten; check your browser settings.')}</p>}
      {cloudState === 'unavailable' && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{t('التخزين السحابي غير متاح. المسودات المحلية تخص هذا المتصفح فقط؛ راجع المسؤول بشأن قاعدة البيانات والصلاحيات.', 'Cloud storage is unavailable. Local drafts belong to this browser only; ask an administrator to check the database and permissions.')}</p>}
      {message && <p role={['CLOUD_SAVED', 'CLOUD_ONLY'].includes(message) ? 'status' : 'alert'} className={`mt-4 rounded-xl p-3 text-sm ${message === 'CLOUD_SAVED' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}>{feedback[message]}</p>}

      {loading ? <p role="status" className="mt-5 text-sm text-slate-500">{t('جارٍ تحميل المسودات...', 'Loading drafts...')}</p> : draft && (
        <>
          <div className="mt-5 flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 text-sm font-semibold text-slate-700">{t('مسودة الجهاز', 'Device draft')}
              <select value={selectedId} disabled={saving} onChange={(event) => selectDraft(event.target.value)} className={fieldClass}>
                {drafts.map((item) => <option key={item.id} value={item.id}>{item.device_name.trim() || t('مسودة جديدة', 'New draft')}{item.dirty ? ` — ${t('محلي / غير متزامن', 'local / unsynced')}` : ''}</option>)}
              </select>
            </label>
            <button type="button" disabled={!canEdit} onClick={addDraft} className={buttonClass}><Plus className="h-4 w-4" />{t('مسودة جهاز جديدة', 'New device draft')}</button>
          </div>
          <nav aria-label={t('خطوات المعالج', 'Wizard steps')} className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {steps.map((label, index) => <button key={label} type="button" disabled={!canEdit} aria-current={step === index + 1 ? 'step' : undefined} onClick={() => updateDraft({ current_step: index + 1 })} className={`rounded-xl border px-3 py-3 text-start text-xs font-bold ${step === index + 1 ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-600'}`}><span className="mb-1 block text-emerald-700">{index + 1}</span>{label}</button>)}
          </nav>
          <div className="mt-5 rounded-xl border border-slate-200 p-4 sm:p-5">
            {step === 1 && (
              <>
                <h3 className="font-bold text-slate-900">{t('مراجعة البيانات الضريبية المحفوظة', 'Review saved tax details')}</h3>
                <p className="mt-1 text-xs text-slate-500">{t('اكتمال الحقول لا يثبت صحتها أو الامتثال لدى الهيئة.', 'Completing these fields does not verify them with the authority or establish compliance.')}</p>
                <ul className="mt-4 space-y-3">
                  {[
                    [tax.name, t('الاسم التجاري', 'Trading name'), 'organization-name'],
                    [tax.vat, t('الرقم الضريبي: 15 رقماً يبدأ وينتهي بـ 3', 'VAT number: 15 digits, starting and ending with 3'), 'organization-vat'],
                    [tax.commercial, t('السجل التجاري', 'Commercial registration'), 'organization-cr'],
                    [tax.address, t('العنوان الوطني التفصيلي', 'Detailed national address'), 'organization-address']
                  ].map(([complete, label, target]) => <li key={target} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="inline-flex items-center gap-2">{complete ? <CheckCircle2 className="h-4 w-4 text-green-700" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}{label}</span><span className="flex items-center gap-2 text-xs"><strong>{complete ? t('مكتمل', 'Complete') : t('ناقص', 'Missing')}</strong><a href={`#${target}`} className="font-bold text-emerald-700 underline">{t('تعديل', 'Edit')}</a></span></li>)}
                </ul>
              </>
            )}
            {step === 2 && (
              <>
                <h3 className="font-bold text-slate-900">{t('تعريف الجهاز وتجهيز بيانات الطلب', 'Device setup and request details')}</h3>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-semibold text-slate-700">{t('الفرع', 'Branch')}<select disabled={!canEdit} value={draft.branch_id} onChange={(event) => updateDraft({ branch_id: event.target.value })} className={fieldClass}><option value="">{t('اختر الفرع', 'Select a branch')}</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
                  <label className="text-sm font-semibold text-slate-700">{t('اسم الجهاز / نقطة البيع', 'Device / POS name')}<input disabled={!canEdit} maxLength={100} value={draft.device_name} onChange={(event) => updateDraft({ device_name: event.target.value })} placeholder="Namat-POS-01" className={fieldClass} /></label>
                  <label className="text-sm font-semibold text-slate-700 sm:col-span-2">{t('نوع الفواتير', 'Invoice type')}<select disabled={!canEdit} value={draft.invoice_type} onChange={(event) => updateDraft({ invoice_type: event.target.value })} className={fieldClass}><option value="">{t('اختر النوع', 'Select type')}</option><option value="simplified">{t('مبسطة B2C', 'Simplified B2C')}</option><option value="standard">{t('ضريبية B2B', 'Standard B2B')}</option><option value="both">{t('كلاهما', 'Both')}</option></select></label>
                </div>
                {!branches.length && <p className="mt-3 text-sm text-amber-700">{t('لا توجد فروع متاحة؛ أضف فرعاً أولاً.', 'No branches are available; add a branch first.')}</p>}
                <p className="mt-4 text-sm text-amber-800">{t('البيانات التالية للتجهيز فقط، وليست CSR مشفّراً أو طلباً صالحاً للهيئة. توليد CSR ومفتاحه الخاص غير متاح حالياً.', 'These details are preparation only, not a cryptographic CSR or a valid request to the authority. CSR and private-key generation are not available yet.')}</p>
                <button type="button" onClick={generateDetails} disabled={!canEdit} className={`${buttonClass} mt-3`}>{t('تجهيز بيانات طلب CSR', 'Prepare CSR request details')}</button>
                {details && <div className="mt-3"><textarea aria-label={t('بيانات التجهيز، ليست CSR', 'Preparation details, not a CSR')} readOnly dir="ltr" rows={9} value={details} onFocus={(event) => event.target.select()} className={`${fieldClass} font-mono text-xs`} /><button type="button" onClick={copyDetails} className={`${buttonClass} mt-2`}><Copy className="h-4 w-4" />{copied ? t('تم النسخ', 'Copied') : t('نسخ البيانات', 'Copy details')}</button></div>}
              </>
            )}
            {step === 3 && (
              <>
                <h3 className="font-bold text-slate-900">{t('الحصول على رمز التفعيل', 'Get an activation code')}</h3>
                <ol className="mt-3 list-inside list-decimal space-y-2 text-sm leading-7 text-slate-700">
                  <li>{t('عند توفر التكامل الحقيقي، ادخل إلى بوابة فاتورة الرسمية.', 'When real integration is available, open the official Fatoora portal.')}</li>
                  <li>{t('اتبع تعليمات إضافة وحدة أو جهاز جديد في البوابة.', 'Follow the portal instructions to add a new unit or device.')}</li>
                  <li>{t('استخدم رمز التفعيل الصادر من البوابة فقط ضمن عملية ربط آمنة.', 'Use the portal activation code only in a secure onboarding process.')}</li>
                </ol>
                <a href="https://fatoora.zatca.gov.sa/" target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-emerald-700 underline"><Link2 className="h-4 w-4" />{t('فتح بوابة فاتورة', 'Open Fatoora portal')}</a>
                <label className="mt-4 block text-sm font-semibold text-slate-700">{t('رمز التفعيل OTP (6 خانات)', 'Activation OTP (6 digits)')}<input type="text" inputMode="numeric" maxLength={6} disabled placeholder="••••••" className={fieldClass} /></label>
                <button type="button" disabled className={`${buttonClass} mt-3`}>{t('ربط الجهاز وإصدار شهادة الامتثال', 'Connect device and issue compliance certificate')}</button>
                <p className="mt-2 text-xs text-amber-800">{t('الربط غير متاح؛ لا تدخل أو تخزن رمز OTP هنا.', 'Integration is unavailable; do not enter or store an OTP here.')}</p>
              </>
            )}
            {step === 4 && (
              <>
                <h3 className="font-bold text-slate-900">{t('خطة فحوص الامتثال', 'Compliance test plan')}</h3>
                <p className="mt-1 text-sm text-amber-800">{t('اختيار العناصر يضع خطة فقط؛ لا تُنفّذ الاختبارات ولا يثبت الامتثال أو الجاهزية للإنتاج.', 'Selecting items only plans the tests; it does not run them or establish compliance or production readiness.')}</p>
                <div className="mt-4 space-y-3">
                  {[
                    ['plan_signature', t('توقيع الفاتورة رقمياً', 'Digitally sign the invoice')],
                    ['plan_qr', t('فحص رمز QR TLV', 'Check the TLV QR code')],
                    ['plan_simplified', t('فحص الفاتورة المبسطة', 'Test a simplified invoice')],
                    ['plan_standard', t('فحص الفاتورة الضريبية', 'Test a standard tax invoice')]
                  ].map(([field, label]) => <label key={field} className="flex items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><input type="checkbox" checked={draft[field]} disabled={!canEdit} onChange={(event) => updateDraft({ [field]: event.target.checked })} className="h-4 w-4 accent-green-700" /><span>{label} — {t('غير مختبر', 'Not tested')}</span></label>)}
                </div>
                <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">{t('لا توجد شهادة ربط نشطة أو رقم جهاز صادر من الهيئة.', 'No active connection certificate or authority-issued device identifier exists.')}</div>
                <button type="button" disabled className={`${buttonClass} mt-3`}>{t('إتمام الفحص وتفعيل الربط الحي', 'Complete checks and activate live connection')}</button>
              </>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">{draft.dirty ? t('التغييرات غير متزامنة سحابياً.', 'Changes are not synced to the cloud.') : t('المسودة متزامنة سحابياً.', 'Draft synced to the cloud.')}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!canEdit || step === 1} onClick={() => updateDraft({ current_step: step - 1 })} className={buttonClass}>{t('السابق', 'Previous')}</button>
              <button type="button" disabled={!canEdit || step === 4} onClick={() => updateDraft({ current_step: step + 1 })} className={buttonClass}>{t('التالي', 'Next')}</button>
              <button type="button" disabled={!canEdit} onClick={saveDraft} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Save className="h-4 w-4" />{saving ? t('جارٍ الحفظ...', 'Saving...') : t('حفظ المسودة', 'Save draft')}</button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
