import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { validInvoiceShareToken } from '../services/invoiceWhatsAppService';
import { prepareInvoiceReceipt } from '../services/invoiceReceipt';
import PosReceiptModal from './PosReceiptModal';
import LanguageToggle from './LanguageToggle';

export default function PublicInvoiceViewer({ token }) {
  const { language, setLanguage, t } = useLanguage();
  const [result, setResult] = useState({ loading: true, data: null, error: false });
  const valid = validInvoiceShareToken(token);
  useEffect(() => {
    const requestedLanguage = new URLSearchParams(window.location.search).get('lang');
    if (requestedLanguage === 'ar' || requestedLanguage === 'en') setLanguage(requestedLanguage);
  }, [setLanguage, token]);
  useEffect(() => {
    if (!valid) return undefined;
    let active = true;
    supabase.rpc('get_shared_invoice', { p_share_token: token }).then(({ data, error }) => {
      if (active) setResult({ loading: false, data: data || null, error: Boolean(error) });
    }).catch(() => {
      if (active) setResult({ loading: false, data: null, error: true });
    });
    return () => { active = false; };
  }, [token, valid]);
  useEffect(() => {
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow, noarchive';
    document.head.appendChild(robots);
    return () => robots.remove();
  }, []);
  const prepared = useMemo(() => {
    if (!result.data) return null;
    try {
      return prepareInvoiceReceipt(
        result.data.invoice, result.data.organization,
        result.data.branch_name || t('الفرع', 'Branch'), t
      );
    } catch {
      return null;
    }
  }, [result.data, t]);
  if (!valid || (!result.loading && !result.error && !result.data)) {
    return <main dir={language === 'ar' ? 'rtl' : 'ltr'} className="grid min-h-screen place-items-center bg-slate-50 p-6 text-center"><div><LanguageToggle /><p role="alert" className="mt-4 font-bold text-slate-700">{t('رابط الفاتورة غير صالح أو لم تعد الفاتورة متاحة.', 'This invoice link is invalid or the invoice is no longer available.')}</p></div></main>;
  }
  if (result.error || (result.data && !prepared)) {
    return <main dir={language === 'ar' ? 'rtl' : 'ltr'} className="grid min-h-screen place-items-center bg-slate-50 p-6 text-center"><div><LanguageToggle /><p role="alert" className="mt-4 font-bold text-rose-700">{t('تعذر تحميل الفاتورة. حاول مرة أخرى أو تواصل مع المنشأة.', 'Unable to load the invoice. Try again or contact the organization.')}</p></div></main>;
  }
  if (result.loading || !prepared) {
    return <main className="grid min-h-screen place-items-center bg-slate-50 p-6 text-slate-600" role="status">{t('جارٍ تحميل الفاتورة...', 'Loading invoice...')}</main>;
  }
  return <PosReceiptModal publicView invoice={prepared.invoice} receipt={prepared.receipt} org={result.data.organization} />;
}
