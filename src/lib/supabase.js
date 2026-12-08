import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://udvdpmeaneovsijepbyy.supabase.co';
const supabaseAnonKey = 'sb_publishable_oye5d86PwGGUImGlTnDeHw_Aa7xRWON';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: window.sessionStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  }
});