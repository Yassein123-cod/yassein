import React, { useState } from 'react';
import { ArrowRight, Mail, Lock, User, LogIn, UserPlus, Loader2, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

const SIGNUP_SUCCESS_MESSAGE = 'تم إنشاء الحساب بنجاح! توجه لتسجيل الدخول ببياناتك الآن.';

export default function AuthScreen({
  initialMode = 'login',
  initialEmail = '',
  signupSuccess = false,
  onSignUpSuccess,
  onClearSignupNotice,
  onBackToHome
}) {
  const [isSignUp, setIsSignUp] = useState(initialMode === 'signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [localSuccessMsg, setLocalSuccessMsg] = useState('');

  const clearSignupNotice = () => {
    setLocalSuccessMsg('');
    onClearSignupNotice?.();
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setLocalSuccessMsg('');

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
        setLocalSuccessMsg(SIGNUP_SUCCESS_MESSAGE);
        onSignUpSuccess?.(registeredEmail);
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (error) throw error;
      }
    } catch (err) {
      if (err.message?.includes('Invalid login credentials')) {
        setErrorMsg('البريد الإلكتروني أو كلمة المرور غير صحيحة');
      } else if (err.message?.includes('User already registered')) {
        setErrorMsg('هذا البريد الإلكتروني مسجل مسبقاً، يرجى تسجيل الدخول');
      } else if (err.message?.includes('Password should be at least')) {
        setErrorMsg('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل');
      } else {
        setErrorMsg(err.message || 'تعذر إتمام عملية المصادقة');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-950 flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        {/* الترويسة */}
        <div className="bg-slate-900 p-8 text-center text-white">
          <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mx-auto mb-4 p-2.5 shadow-lg shadow-slate-950/20 ring-1 ring-white/70">
            <img src="/logo.png" alt="شعار نظام نمط" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl font-extrabold">نظام نمط السحابي</h1>
          <p className="text-xs text-slate-400 mt-1">Namat Cloud ERP • المحاسبة ونقاط البيع الذكية</p>
        </div>

        {/* أزرار التبديل */}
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
              تسجيل الدخول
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
              إنشاء حساب جديد
            </button>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {errorMsg}
            </div>
          )}
          {(signupSuccess || localSuccessMsg) && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-800"
            >
              {SIGNUP_SUCCESS_MESSAGE}
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">الاسم الكامل</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                  <input
                    type="text"
                    required
                    placeholder="مثال: ياسين احمد"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">البريد الإلكتروني</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                <input
                  type="email"
                  required
                  dir="ltr"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-left focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">كلمة المرور</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-left focus:ring-2 focus:ring-indigo-500 outline-none"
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
                  <span>جاري التحقق...</span>
                </>
              ) : isSignUp ? (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>إنشاء الحساب والمتابعة</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>دخول إلى النظام</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>اتصال سحابي مشفر وآمن عبر Supabase Auth</span>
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
              <ArrowRight className="h-4 w-4" />
              العودة للصفحة الرئيسية
            </button>
          )}
        </div>
      </div>
    </div>
  );
}