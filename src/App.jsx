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
import { SEO_ROUTES, publicAuthMode, publicPath, publicRoute } from './seo/metadata';
import { useLanguage } from './i18n/LanguageContext';

export default function App() {
  const { language } = useLanguage();
  const [path, setPath] = useState(() => publicRoute(window.location.pathname));
  const [authMode, setAuthMode] = useState(() => publicAuthMode(window.location.pathname, window.location.search));

  useEffect(() => {
    const handleNavigation = () => {
      setAuthMode(publicAuthMode(window.location.pathname, window.location.search));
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

  const openLogin = () => {
    window.history.pushState(null, '', publicPath('/login', language));
    setPath('/login');
    setAuthMode('login');
    window.scrollTo(0, 0);
  };

  const openHome = () => {
    window.history.pushState(null, '', publicPath('/', language));
    setPath('/');
    setAuthMode(null);
    window.scrollTo(0, 0);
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

  return <SessionApp onDemo={enterDemo} authMode={authMode} setAuthMode={setAuthMode} onSignUp={openSignUp} onLogin={openLogin} onHome={openHome} path={path} />;
}

function SessionApp({ onDemo, authMode, setAuthMode, onSignUp, onLogin, onHome, path }) {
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
    setAuthMode(path === '/login' ? 'login' : null);
    setSignupEmail('');
    setSignupSuccess(false);
  };

  if (path === '/login' || (!initializing && !session && authMode)) {
    return (
        <>
        <AuthScreen
          key={path === '/login' ? 'login' : authMode}
          initialMode={path === '/login' ? 'login' : authMode}
          initialEmail={signupEmail}
          signupSuccess={signupSuccess}
          onClearSignupNotice={() => setSignupSuccess(false)}
          onDemo={onDemo}
          onSignUpSuccess={(registeredEmail) => {
            setSignupEmail(registeredEmail);
            setSignupSuccess(true);
            onLogin();
          }}
          onLoginSuccess={onHome}
          onBackToHome={() => {
            setSignupEmail('');
            setSignupSuccess(false);
            onHome();
          }}
        />
        <FloatingWhatsApp />
        </>
    );
  }

  if (initializing) {
    return (
      <div dir="rtl" className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white gap-3 font-sans">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-sm text-slate-300">جاري التحقق من الجلسة وتحميل بيانات المنشأة...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <><PageHead path="/" /><LandingPage
        onDemo={onDemo}
        onLogin={() => {
          setSignupEmail('');
          setSignupSuccess(false);
          onLogin();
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