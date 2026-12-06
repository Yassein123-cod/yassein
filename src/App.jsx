import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from './lib/supabase';
import { loadUserWorkspace } from './services/onboardingService';
import AuthScreen from './components/AuthScreen';
import LandingPage from './components/LandingPage';
import OnboardingWizard from './components/OnboardingWizard';
import Dashboard from './components/Dashboard';

export default function App() {
  const [session, setSession] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [authMode, setAuthMode] = useState(null);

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
        setSession(newSession);
        if (newSession?.user) {
          setInitializing(true);
          const ws = await loadUserWorkspace(newSession.user);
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
        <AuthScreen
          initialMode={authMode}
          onBackToHome={() => setAuthMode(null)}
        />
      );
    }

    return (
      <LandingPage
        onLogin={() => setAuthMode('login')}
        onSignUp={() => setAuthMode('signup')}
      />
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

  return <Dashboard workspace={workspace} onReset={handleSignOut} />;
}