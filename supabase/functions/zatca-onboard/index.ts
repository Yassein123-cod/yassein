import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleZatcaOnboardRequest } from './handler.js';

Deno.serve((request: Request) => handleZatcaOnboardRequest(request, {
  getEnv: (name: string) => Deno.env.get(name),
  createClient
}));
