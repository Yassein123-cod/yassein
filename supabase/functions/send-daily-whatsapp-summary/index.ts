import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleDailySummaryRequest } from './handler.js';

Deno.serve((request: Request) => handleDailySummaryRequest(request, {
  getEnv: (name: string) => Deno.env.get(name),
  createClient
}));
