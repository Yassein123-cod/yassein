import React, { useLayoutEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Mail, Lock, User, LogIn, UserPlus, Loader2, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import LanguageToggle from './LanguageToggle';
import FaqAccordion from './FaqAccordion';
import { AnnouncementMarquee, WhyNamat } from './MarketingSections';

export default function AuthScreen({
  initialMode = 'login',
  initialEmail = '',
  signupSuccess = false,
  onSignUpSuccess,
  onLoginSuccess,
  onClearSignupNotice,
  onBackToHome,
  onDemo
}) {
  const { language, t } = useLanguage();
  const BackArrow = language === 'ar' ? ArrowRight : ArrowLeft;
  const [isSignUp, setIsSignUp] = useState(initialMode === 'signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [localSuccessMsg, setLocalSuccessMsg] = useState(false);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    // Cancel any anchor scrolling that continues after the screen changes.
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const clearSignupNotice = () => {
    setLocalSuccessMsg(false);
    onClearSignupNotice?.();
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setLocalSuccessMsg(false);

    try {
      if (isSignUp) {
        const registeredEmail = email.trim();
        const { data, error } = await supabase.auth.signUp({
          email: registeredEmail,
          password,
          options: {
            data: { full_name: fullName.trim() }
          }
        });
        if (error) throw error;

        if (data?.session) {
          const { error: signOutError } = await supabase.auth.signOut();
          if (signOutError) throw signOutError;
        }

        setEmail(registeredEmail);
        setPassword('');
        setIsSignUp(false);
        setLocalSuccessMsg(true);
        onSignUpSuccess?.(registeredEmail);
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (error) throw error;
        onLoginSuccess?.();
      }
    } catch (err) {
      if (err.message?.includes('Invalid login credentials')) {
        setErrorMsg('invalid-login');
      } else if (err.message?.includes('User already registered')) {
        setErrorMsg('already-registered');
      } else if (err.message?.includes('Password should be at least')) {
        setErrorMsg('password-too-short');
      } else {
        setErrorMsg(err.message && !/supabase/i.test(err.message)
          ? err.message
          : t('تعذر إتمام عملية المصادقة', 'Authentication could not be completed'));
      }
    } finally {
      setLoading(false);
    }
  };

  const localizedError = {
    'invalid-login': t('البريد الإلكتروني أو كلمة المرور غير صحيحة', 'The email or password is incorrect'),
    'already-registered': t('هذا البريد الإلكتروني مسجل مسبقاً، يرجى تسجيل الدخول', 'This email is already registered. Please log in.'),
    'password-too-short': t('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل', 'Password must be at least 6 characters')
  }[errorMsg] || errorMsg;

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="public-auth-screen relative min-h-screen bg-slate-950 flex flex-col items-center justify-start gap-7 p-6 pt-0 font-sans">
      <AnnouncementMarquee className="auth-announcement" />
      <div className="auth-language-row">
        <LanguageToggle className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm" />
      </div>
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="bg-slate-900 p-8 text-center text-white">
          <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mx-auto mb-4 p-2.5 shadow-lg shadow-slate-950/20 ring-1 ring-white/70">
            <img src="/logo.png" alt={t('شعار نظام نمط', 'Namat system logo')} className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl font-extrabold">{t('نظام نمط السحابي', 'Namat Cloud ERP')}</h1>
          <p className="text-xs text-slate-400 mt-1">{t('المحاسبة ونقاط البيع الذكية', 'Smart accounting and point of sale')}</p>
        </div>

        <div className="p-8">
          <div className="flex bg-slate-100 p-1 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(false);
                setErrorMsg('');
                clearSignupNotice();
              }}
              className={`flex-1 py-2.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                !isSignUp ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('تسجيل الدخول', 'Log in')}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSignUp(true);
                setErrorMsg('');
                clearSignupNotice();
              }}
              className={`flex-1 py-2.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                isSignUp ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('إنشاء حساب جديد', 'Create an account')}
            </button>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {localizedError}
            </div>
          )}
          {(signupSuccess || localSuccessMsg) && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-800"
            >
              {t('تم إنشاء الحساب بنجاح! توجه لتسجيل الدخول ببياناتك الآن.', 'Your account was created successfully! Log in with your credentials.')}
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('الاسم الكامل', 'Full name')}</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute top-3" style={{ insetInlineStart: '.875rem' }} />
                  <input
                    type="text"
                    required
                    placeholder={t('مثال: ياسين احمد', 'Example: Yaseen Ahmad')}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    style={{ paddingInlineStart: '2.5rem', paddingInlineEnd: '.875rem' }}
                    className="w-full py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('البريد الإلكتروني', 'Email')}</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute top-3" style={{ insetInlineStart: '.875rem' }} />
                <input
                  type="email"
                  required
                  dir="ltr"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ paddingInlineStart: '2.5rem', paddingInlineEnd: '.875rem' }}
                  className="w-full py-2.5 rounded-xl border border-slate-300 text-sm text-left focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">{t('كلمة المرور', 'Password')}</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute top-3" style={{ insetInlineStart: '.875rem' }} />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ paddingInlineStart: '2.5rem', paddingInlineEnd: '.875rem' }}
                  className="w-full py-2.5 rounded-xl border border-slate-300 text-sm text-left focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition cursor-pointer mt-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('جاري التحقق...', 'Verifying...')}</span>
                </>
              ) : isSignUp ? (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>{t('إنشاء الحساب والمتابعة', 'Create account and continue')}</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>{t('دخول إلى النظام', 'Log in to the system')}</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>{t('جميع بياناتك مشفّرة بالكامل عبر اتصال سحابي آمن', 'All your data is fully encrypted over a secure cloud connection')}</span>
          </div>
          {onBackToHome && (
            <button
              type="button"
              onClick={() => {
                clearSignupNotice();
                onBackToHome();
              }}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 text-xs font-semibold text-slate-500 transition hover:text-[#15803D]"
            >
              <BackArrow className="h-4 w-4" />
              {t('العودة للصفحة الرئيسية', 'Back to home')}
            </button>
          )}
          {onDemo && (
            <button type="button" onClick={onDemo}
              className="mt-4 w-full rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100">
              {t('استكشف النسخة التجريبية بدون تسجيل', 'Explore the live demo without signing up')}
            </button>
          )}
        </div>
      </div>
      <div className="auth-marketing-panel">
        <WhyNamat />
      </div>
      <div className="auth-marketing-panel mb-8">
        <FaqAccordion />
      </div>
    </div>
  );
}