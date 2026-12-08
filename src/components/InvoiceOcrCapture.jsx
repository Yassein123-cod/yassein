import React, { useRef, useState } from 'react';
import { Camera, FileUp, KeyRound, Loader2, ScanLine, Sparkles } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { getGeminiKey } from '../services/geminiKey';
import { OcrError, describeOcrError, readInvoiceDocument } from '../services/invoiceOcrService';

// Calls onResult({ prepared, extracted, noKey }) once the file is prepared. `extracted` is null when no key is set or reading failed;
// the file is still handed over so it can be attached as evidence.
export default function InvoiceOcrCapture({ org, disabled = false, onResult, onOpenSettings }) {
  const { t } = useLanguage();
  const cameraInput = useRef(null);
  const fileInput = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    setNotice(null);
    try {
      const apiKey = getGeminiKey(org.id);
      const { prepared, extracted, error } = await readInvoiceDocument({ file, apiKey });
      onResult({ prepared, extracted, noKey: !apiKey });
      if (!apiKey) {
        setNotice({ tone: 'warn', noKey: true, text: t('أُرفق الملف، لكن لم يُضبط مفتاح Gemini للقراءة التلقائية. أدخل البيانات يدوياً أو أضف المفتاح.', 'The file was attached, but no Gemini key is set for automatic reading. Enter the data manually or add the key.') });
      } else if (error) {
        setNotice({ tone: 'warn', text: `${describeOcrError(error, t)} ${t('أُرفق الملف ويمكنك إكمال الإدخال يدوياً.', 'The file is attached; you can continue manually.')}` });
      } else {
        setNotice({ tone: 'ok', text: t('تمت القراءة وتعبئة الحقول. راجع البيانات قبل الاعتماد.', 'Reading finished and the fields were filled in. Review the data before approving.') });
      }
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof OcrError ? describeOcrError(error, t) : t('تعذر تجهيز الملف.', 'Unable to prepare the file.') });
    } finally {
      setBusy(false);
    }
  };

  const toneClass = { ok: 'text-emerald-700', warn: 'text-amber-700', error: 'text-rose-700' };

  return (
    <div className="rounded-2xl border border-indigo-200 bg-gradient-to-l from-indigo-50 to-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ScanLine className="h-5 w-5" />}
        </span>
        <div className="min-w-[180px] flex-1">
          <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            {t('تصوير / رفع فاتورة بالذكاء الاصطناعي (OCR)', 'Scan / upload an invoice with AI (OCR)')}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {t('صوّر الفاتورة بكاميرا الجوال أو ارفع صورة/PDF؛ تُعبّأ الحقول تلقائياً لتراجعها وتعتمدها.', 'Take a photo with your phone or upload an image/PDF; fields are filled in for you to review and approve.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => cameraInput.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Camera className="h-4 w-4" />
            {busy ? t('جاري القراءة...', 'Reading...') : t('تصوير الفاتورة', 'Take photo')}
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => fileInput.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-indigo-300 bg-white px-4 text-sm font-bold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <FileUp className="h-4 w-4" />
            {t('رفع صورة / PDF', 'Upload image / PDF')}
          </button>
        </div>
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={handleFile} data-testid="ocr-camera-input" />
        <input ref={fileInput} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} onChange={handleFile} data-testid="ocr-file-input" />
      </div>

      {notice && (
        <p role="status" className={`mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold ${toneClass[notice.tone]}`}>
          <span>{notice.text}</span>
          {notice.noKey && onOpenSettings && (
            <button type="button" onClick={onOpenSettings} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-amber-800 hover:bg-amber-50">
              <KeyRound className="h-3.5 w-3.5" />
              {t('إضافة المفتاح في الإعدادات', 'Add the key in settings')}
            </button>
          )}
        </p>
      )}
    </div>
  );
}
