import { supabase } from '../lib/supabase';
import { fetchDailyWhatsAppSummary } from './dailyWhatsAppSummaryData.js';

export { dailySummaryLocalTime, formatWhatsAppSummaryMessage, isValidWhatsAppPhone } from './dailyWhatsAppSummaryCore.js';

export function loadDailyWhatsAppSummary(orgId, date) {
  return fetchDailyWhatsAppSummary(supabase, orgId, date);
}
