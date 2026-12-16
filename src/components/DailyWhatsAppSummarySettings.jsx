import React, { useEffect, useMemo, useState } from 'react';
import { MessageCircle, RefreshCw, Save } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import {
  dailySummaryLocalTime, formatWhatsAppSummaryMessage, isValidWhatsAppPhone, loadDailyWhatsAppSummary
} from '../services/dailyWhatsAppSummaryService';

const initialSettings = {
  enabled: false, primary_phone: '', secondary_phone: '', send_time: '22:00', language: 'ar'
};
const inputClass = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-100';
const normalizePhone = (value) => value.replace(/[\s()-]/g, '');

export default function DailyWhatsAppSummarySettings({ org }) {
  const { t } = useLanguage();
  const [settings, setSettings] = useState(initialSettings);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState(null);
  const [settingsError, setSettingsError] = useState('');
  const [summaryError, setSummaryError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [lastLog, setLastLog] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadSettings() {
      try {
        const [settingsResult, logsResult] = await Promise.all([
          supabase.from('daily_whatsapp_summary_settings').select('*').eq('org_id', org.id).maybeSingle(),
          supabase.from('daily_whatsapp_summary_logs').select('summary_date, recipient_slot, status, error_code')
            .eq('org_id', org.id).order('created_at', { ascending: false }).limit(1)
        ]);
        if (settingsResult.error) throw settingsResult.error;
        if (logsResult.error) throw logsResult.error;
        if (!active) return;
        const data = settingsResult.data;
        setSettings(data ? {
          enabled: data.enabled, primary_phone: data.primary_phone || '', secondary_phone: data.secondary_phone || '',
          send_time: data.send_time.slice(0, 5), language: data.language
        } : initialSettings);
        setLastLog(logsResult.data[0] || null);
        setReady(true);
      } catch (error) {
        console.error('Loading daily WhatsApp settings:', error);
        if (active) setSettingsError('LOAD_FAILED');
      }
    }
    loadSettings();
    return () => { active = false; };
  }, [org.id]);

  useEffect(() => {
    let active = true;
    let requestId = 0;
    async function loadSummary() {
      const currentRequest = ++requestId;
      try {
        const { date } = dailySummaryLocalTime(org.country_code || 'SA');
        const result = await loadDailyWhatsAppSummary(org.id, date);
        if (active && currentRequest === requestId) {
          setSummary(result);
          setSummaryError(false);
        }
      } catch (error) {
        console.error('Daily WhatsApp summary:', error);
        if (active && currentRequest === requestId) {
          setSummary(null);
          setSummaryError(true);
        }
      }
    }
    loadSummary();
    const timer = window.setInterval(loadSummary, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [org.id, org.country_code, refresh]);

  const message = useMemo(() => summary ? formatWhatsAppSummaryMessage(summary, {
    organizationName: org.name,
    currency: settings.language === 'ar' ? (org.currency_symbol || 'ر.س') : (org.currency_code || org.currency || 'SAR'),
    language: settings.language
  }) : '', [summary, org.name, org.currency_symbol, org.currency_code, org.currency, settings.language]);
  const change = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setSaved(false);
  };
  const save = async (event) => {
    event.preventDefault();
    setSaved(false);
    setSettingsError('');
    const primary = normalizePhone(settings.primary_phone);
    const secondary = normalizePhone(settings.secondary_phone);
    if (settings.enabled && !['SA', 'EG'].includes(org.country_code || 'SA')) {
      setSettingsError('UNSUPPORTED_COUNTRY');
      return;
    }
    if ((settings.enabled && !primary) || (primary && !isValidWhatsAppPhone(primary)) ||
      (secondary && !isValidWhatsAppPhone(secondary)) || (secondary && primary === secondary)) {
      setSettingsError('INVALID_PHONE');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('daily_whatsapp_summary_settings').upsert({
        org_id: org.id, enabled: settings.enabled, primary_phone: primary || null,
        secondary_phone: secondary || null, send_time: settings.send_time,
        language: settings.language, updated_at: new Date().toISOString()
      });
      if (error) throw error;
      setSettings((current) => ({ ...current, primary_phone: primary, secondary_phone: secondary }));
      setSaved(true);
    } catch (error) {
      console.error('Saving daily WhatsApp settings:', error);
      setSettingsError('SAVE_FAILED');
    } finally {
      setSaving(false);
    }
  };
  const send = (phone) => {
    const number = normalizePhone(phone);
    if (!isValidWhatsAppPhone(number)) {
      setSettingsError('INVALID_PHONE');
      return;
    }
    setSettingsError('');
    window.open(`https://wa.me/${number.slice(1)}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green-700 text-white"><MessageCircle className="h-5 w-5" /></div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">{t('الملخص اليومي على واتساب', 'Daily WhatsApp Summary')}</h2>
          <p className="mt-1 text-sm text-slate-500">{t('للإرسال التلقائي يلزم إعداد الجدولة وقالب Meta معتمد من مسؤول النظام.', 'Automatic delivery requires a scheduler and an approved Meta template configured by an administrator.')}</p>
        </div>
      </div>
      {settingsError && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{{
        LOAD_FAILED: t('تعذر تحميل إعدادات واتساب أو سجل الإرسال. تحقق من تطبيق ترحيل قاعدة البيانات وصلاحياتك.', 'Unable to load WhatsApp settings or delivery log. Check the database migration and your permissions.'),
        SAVE_FAILED: t('تعذر حفظ إعدادات واتساب. تحقق من الصلاحيات وترحيل قاعدة البيانات.', 'Unable to save WhatsApp settings. Check permissions and the database migration.'),
        INVALID_PHONE: t('أدخل رقم جوال سعودي أو مصري بالصيغة الدولية، واستخدم رقمين مختلفين.', 'Enter Saudi or Egyptian mobile numbers in international format, using two different numbers.'),
        UNSUPPORTED_COUNTRY: t('الإرسال التلقائي متاح حالياً للمنشآت في السعودية ومصر فقط.', 'Automatic delivery is currently available only for organizations in Saudi Arabia and Egypt.')
      }[settingsError]}</p>}
      {saved && <p role="status" className="mb-4 rounded-xl bg-green-50 p-3 text-sm text-green-800">{t('حُفظت الإعدادات. تحقق من تهيئة الإرسال التلقائي لدى مسؤول النظام.', 'Settings saved. Check automatic delivery configuration with your administrator.')}</p>}
      <form onSubmit={save} className="space-y-4">
        <label className="flex items-center gap-3 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={settings.enabled} disabled={!ready} onChange={(event) => change('enabled', event.target.checked)} className="h-4 w-4 accent-green-700" />
          {t('تفعيل الإرسال التلقائي اليومي', 'Enable automatic daily delivery')}
        </label>
        <div className="grid gap-4 md:grid-cols-2">
          {[['primary_phone', t('رقم واتساب المدير', 'Manager WhatsApp number')], ['secondary_phone', t('رقم إضافي (اختياري)', 'Additional number (optional)')]].map(([key, label]) => (
            <label key={key} className="block text-sm font-semibold text-slate-700">
              <span className="mb-1.5 block">{label}</span>
              <input type="tel" dir="ltr" disabled={!ready} value={settings[key]} placeholder="+9665XXXXXXXX / +201XXXXXXXXX"
                onChange={(event) => change(key, event.target.value)} className={inputClass} />
            </label>
          ))}
          <label className="block text-sm font-semibold text-slate-700">
            <span className="mb-1.5 block">{t('وقت الإرسال المحلي', 'Local delivery time')}</span>
            <select disabled={!ready} value={settings.send_time} onChange={(event) => change('send_time', event.target.value)} className={inputClass}>
              {['22:00', '23:00', '23:30', '00:00'].map((time) => <option key={time} value={time}>{time}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            <span className="mb-1.5 block">{t('لغة الرسالة', 'Message language')}</span>
            <select disabled={!ready} value={settings.language} onChange={(event) => change('language', event.target.value)} className={inputClass}>
              <option value="ar">العربية</option><option value="en">English</option>
            </select>
          </label>
        </div>
        <p className="text-xs text-slate-500">{t('توقيت الرياض أو القاهرة حسب بلد المنشأة. إرسال 00:00 يلخص اليوم السابق؛ الأوقات الأخرى تلخص اليوم الحالي. الملخص حسب تاريخ القيد المرحّل.', 'Riyadh or Cairo time according to the organization country. 00:00 summarizes the previous day; other times summarize the current day. The summary uses the posted entry date.')}</p>
        <p className="text-xs text-slate-500">{t('تُسجّل قيود نقاط البيع حالياً بتاريخ UTC؛ قد تظهر مبيعات قرب منتصف الليل في يوم محاسبي مجاور.', 'POS entries currently use a UTC date, so sales near local midnight may appear on an adjacent accounting date.')}</p>
        <div className="flex justify-end"><button type="submit" disabled={!ready || saving} className="inline-flex items-center gap-2 rounded-xl bg-green-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Save className="h-4 w-4" />{saving ? t('جارٍ الحفظ...', 'Saving...') : t('حفظ الإعدادات', 'Save settings')}</button></div>
      </form>
      {lastLog && <p className="mt-4 text-xs text-slate-600">{t('آخر حالة مسجلة', 'Latest logged status')}: {lastLog.summary_date} — {lastLog.recipient_slot === 'primary' ? t('المدير', 'Manager') : t('الإضافي', 'Additional')} — {({ sent: t('أُرسلت إلى مزود الخدمة', 'Accepted by provider'), failed: t('فشل الإرسال', 'Delivery failed'), unknown: t('نتيجة غير مؤكدة', 'Outcome unknown'), sending: t('قيد المعالجة أو النتيجة غير مؤكدة', 'Processing or outcome unknown') })[lastLog.status]}{lastLog.error_code ? ` (${lastLog.error_code})` : ''}</p>}
      <div className="mt-5 border-t border-slate-100 pt-5">
        <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-bold text-slate-800">{t('معاينة ملخص اليوم', 'Today’s summary preview')}</h3><button type="button" onClick={() => setRefresh((value) => value + 1)} className="inline-flex items-center gap-1 text-sm font-semibold text-green-700"><RefreshCw className="h-4 w-4" />{t('تحديث', 'Refresh')}</button></div>
        {summaryError ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{t('تعذر إعداد الملخص. تحقق من بلد المنشأة والقيود والفواتير المرتبطة وصلاحيات الوصول.', 'Unable to prepare the summary. Check the organization country, linked invoices and entries, and access permissions.')}</p> :
          <pre dir={settings.language === 'ar' ? 'rtl' : 'ltr'} className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-sans text-sm leading-7 text-slate-700">{message || t('جارٍ تحميل الملخص...', 'Loading summary...')}</pre>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={!message || !ready} onClick={() => send(settings.primary_phone)} className="rounded-xl bg-green-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{t('إرسال ملخص اليوم الآن عبر واتساب', 'Send today’s summary via WhatsApp')}</button>
          {settings.secondary_phone && <button type="button" disabled={!message || !ready} onClick={() => send(settings.secondary_phone)} className="rounded-xl border border-green-700 px-4 py-2.5 text-sm font-semibold text-green-700 disabled:opacity-50">{t('إرسال للرقم الإضافي', 'Send to additional number')}</button>}
        </div>
      </div>
    </div>
  );
}
