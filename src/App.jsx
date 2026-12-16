import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from './lib/supabase';
import { loadUserWorkspace } from './services/onboardingService';
import AuthScreen from './components/AuthScreen';
import LandingPage from './components/LandingPage';
import OnboardingWizard from './components/OnboardingWizard';
import Dashboard from './components/Dashboard';
import { FloatingWhatsApp, LegalPage } from './components/PublicSite';
import DemoPage from './components/DemoPage';
import SeoPage from './components/SeoPage';
import PageHead from './components/PageHead';
import PublicInvoiceViewer from './components/PublicInvoiceViewer';
import { SEO_ROUTES, publicPath, publicRoute } from './seo/metadata';
import { useLanguage } from './i18n/LanguageContext';

export default function App() {
  const { language } = useLanguage();
  const [path, setPath] = useState(() => publicRoute(window.location.pathname));
  const [authMode, setAuthMode] = useState(() => new URLSearchParams(window.location.search).get('auth') === 'signup' ? 'signup' : null);

  useEffect(() => {
    const handleNavigation = () => {
      setAuthMode(null);
      setPath(publicRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handleNavigation);
    return () => window.removeEventListener('popstate', handleNavigation);
  }, []);

  const enterDemo = () => {
    window.history.pushState(null, '', '/demo');
    setPath('/demo');
    window.scrollTo(0, 0);
  };

  const leaveDemo = (mode = null) => {
    window.history.pushState(null, '', publicPath('/', language));
    setAuthMode(mode);
    setPath('/');
    window.scrollTo(0, 0);
  };

  const openSignUp = () => {
    if (path !== '/') {
      window.history.pushState(null, '', publicPath('/', language));
      setPath('/');
    } else if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    setAuthMode('signup');
  };

  const invoiceMatch = path.match(/^\/invoice\/([^/]+)$/);
  if (invoiceMatch) {
    return <PublicInvoiceViewer key={invoiceMatch[1]} token={invoiceMatch[1]} />;
  }
  if (path === '/demo') {
    return <DemoPage onSignUp={openSignUp} onBack={() => leaveDemo()} />;
  }

  if (path !== '/' && SEO_ROUTES.includes(path)) {
    return <><PageHead path={path} />{path === '/privacy' || path === '/terms'
      ? <LegalPage type={path.slice(1)} />
      : <SeoPage path={path} onSignUp={openSignUp} />}</>;
  }

  return <SessionApp onDemo={enterDemo} authMode={authMode} setAuthMode={setAuthMode} onSignUp={openSignUp} />;
}

function SessionApp({ onDemo, authMode, setAuthMode, onSignUp }) {
  const [session, setSession] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [signupEmail, setSignupEmail] = useState('');
  const [signupSuccess, setSignupSuccess] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      const { data } = await supabase.auth.getSession();
      const currentSession = data?.session || null;
      if (!isMounted) return;
      setSession(currentSession);

      if (currentSession?.user) {
        const ws = await loadUserWorkspace(currentSession.user);
        if (isMounted) setWorkspace(ws);
      }
      if (isMounted) setInitializing(false);
    }

    initAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      async (_event, newSession) => {
        if (!isMounted) return;
        setSession(newSession);
        if (newSession?.user) {
          setInitializing(true);
          const ws = await loadUserWorkspace(newSession.user);
          if (!isMounted) return;
          setWorkspace(ws);
          setInitializing(false);
        } else {
          setWorkspace(null);
          setInitializing(false);
        }
      }
    );

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setWorkspace(null);
    setSession(null);
    setAuthMode(null);
    setSignupEmail('');
    setSignupSuccess(false);
  };

  if (initializing) {
    return (
      <div dir="rtl" className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white gap-3 font-sans">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-sm text-slate-300">جاري التحقق من الجلسة وتحميل بيانات المنشأة...</p>
      </div>
    );
  }

  if (!session) {
    if (authMode) {
      return (
        <>
        <AuthScreen
          key={authMode}
          initialMode={authMode}
          initialEmail={signupEmail}
          signupSuccess={signupSuccess}
          onClearSignupNotice={() => setSignupSuccess(false)}
          onDemo={onDemo}
          onSignUpSuccess={(registeredEmail) => {
            setSignupEmail(registeredEmail);
            setSignupSuccess(true);
            setAuthMode('login');
          }}
          onBackToHome={() => {
            setSignupEmail('');
            setSignupSuccess(false);
            setAuthMode(null);
          }}
        />
        <FloatingWhatsApp />
        </>
      );
    }

    return (
      <><PageHead path="/" /><LandingPage
        onDemo={onDemo}
        onLogin={() => {
          setSignupEmail('');
          setSignupSuccess(false);
          setAuthMode('login');
        }}
        onSignUp={() => {
          setSignupEmail('');
          setSignupSuccess(false);
          onSignUp();
        }}
      /></>
    );
  }

  if (!workspace) {
    return (
      <OnboardingWizard
        authUser={session.user}
        onComplete={(ws) => setWorkspace(ws)}
      />
    );
  }

  return <Dashboard workspace={workspace} onSignOut={handleSignOut} />;
}