import React, { useState } from 'react';
import { KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { getGeminiKey, getGeminiKeySource, isValidGeminiKey, removeGeminiKey, saveGeminiKey } from '../services/geminiKey';

export default function GeminiKeySettings({ orgId }) {
  const { t } = useLanguage();
  const [input, setInput] = useState('');
  const [source, setSource] = useState(() => getGeminiKeySource(orgId));
  const [message, setMessage] = useState(null);

  const refresh = () => setSource(getGeminiKeySource(orgId));

  const handleSave = (event) => {
    event.preventDefault();
    if (!isValidGeminiKey(input)) {
      setMessage({ tone: 'error', text: t('صيغة المفتاح غير صحيحة. انسخه كاملاً من Google AI Studio.', 'The key format is invalid. Copy it in full from Google AI Studio.') });
      return;
    }
    try {
      saveGeminiKey(orgId, input);
      setInput('');
      refresh();
      setMessage({ tone: 'ok', text: t('تم حفظ المفتاح في هذا المتصفح.', 'The key was saved in this browser.') });
    } catch {
      setMessage({ tone: 'error', text: t('تعذر حفظ المفتاح (التخزين المحلي غير متاح).', 'Unable to save the key (local storage is unavailable).') });
    }
  };

  const handleRemove = () => {
    removeGeminiKey(orgId);
    refresh();
    setMessage({ tone: 'ok', text: t('تم حذف المفتاح من هذا المتصفح.', 'The key was removed from this browser.') });
  };

  const stored = source === 'browser' ? getGeminiKey(orgId) : '';
  const statusText = source === 'browser'
    ? t(`مفتاح محفوظ في هذا المتصفح (…${stored.slice(-4)})`, `Key saved in this browser (…${stored.slice(-4)})`)
    : source === 'env'
      ? t('يُستخدم مفتاح متغير البيئة VITE_GEMINI_API_KEY (وضع التطوير فقط).', 'Using the VITE_GEMINI_API_KEY environment key (development mode only).')
      : t('لا يوجد مفتاح. قراءة الفواتير بالذكاء الاصطناعي غير مفعّلة.', 'No key. AI invoice reading is not enabled.');

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
          <KeyRound className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">{t('قراءة الفواتير بالذكاء الاصطناعي (Gemini)', 'AI invoice reading (Gemini)')}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {t('أضف مفتاح Gemini API لاستخراج بيانات الفواتير المصوّرة تلقائياً بنموذج gemini-2.5-flash.', 'Add a Gemini API key to extract data from photographed invoices automatically with gemini-2.5-flash.')}
          </p>
        </div>
      </div>

      <p className={`mb-3 text-sm font-semibold ${source ? 'text-emerald-700' : 'text-slate-500'}`}>{statusText}</p>

      <form onSubmit={handleSave} className="flex flex-wrap items-end gap-3">
        <label htmlFor="gemini-key" className="min-w-[240px] flex-1 text-xs font-bold text-slate-700">
          {t('مفتاح Gemini API', 'Gemini API key')}
          <input
            id="gemini-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="AIza..."
            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm font-normal outline-none focus:border-[#15803D] focus:ring-2 focus:ring-green-100"
          />
        </label>
        <button type="submit" disabled={!input.trim()} className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-sm font-bold text-white transition hover:bg-green-800 disabled:opacity-50">
          {t('حفظ المفتاح', 'Save key')}
        </button>
        {source === 'browser' && (
          <button type="button" onClick={handleRemove} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700 hover:bg-rose-50">
            <Trash2 className="h-4 w-4" />
            {t('حذف المفتاح', 'Remove key')}
          </button>
        )}
      </form>

      {message && <p role="status" className={`mt-3 text-sm font-semibold ${message.tone === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}

      <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3.5 text-xs leading-5 text-amber-900">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <ul className="list-disc space-y-1 ps-4">
          <li>{t('يُحفظ المفتاح في هذا المتصفح فقط ولا يُرسل إلى قاعدة البيانات، ويستطيع استخدامه كل من يفتح النظام على هذا الجهاز.', 'The key is stored in this browser only and is never sent to the database; anyone using this device can use it.')}</li>
          <li>{t('استخدم مفتاحاً مقيّداً بحد إنفاق وبنطاق موقعك من Google AI Studio.', 'Use a key restricted by quota and to your site domain in Google AI Studio.')}</li>
          <li>{t('عند القراءة تُرسل صورة الفاتورة إلى Google للتحليل؛ لا تستخدم الميزة مع مستندات لا يجوز مشاركتها.', 'When reading, the invoice image is sent to Google for analysis; do not use it with documents that must not be shared.')}</li>
        </ul>
      </div>
    </div>
  );
}
