import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleZatcaSubmitRequest } from './handler.js';

Deno.serve((request: Request) => handleZatcaSubmitRequest(request, {
  getEnv: (name: string) => Deno.env.get(name),
  createClient
}));
