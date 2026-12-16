import { fetchDailyWhatsAppSummary } from '../../../src/services/dailyWhatsAppSummaryData.js';
import {
  formatWhatsAppTemplateParameter, isValidWhatsAppPhone, scheduledSummaryDate
} from '../../../src/services/dailyWhatsAppSummaryCore.js';

const PAGE_SIZE = 1000;

function equalSecret(actual, expected) {
  const encoder = new TextEncoder();
  const a = encoder.encode(actual);
  const b = encoder.encode(expected);
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] || 0) ^ (b[i] || 0);
  return difference === 0;
}

export async function handleDailySummaryRequest(request, { getEnv, createClient, fetchApi = fetch, now = new Date() }) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = getEnv('DAILY_SUMMARY_CRON_SECRET') || '';
  if (secret.length < 32) return new Response('Scheduler secret is not configured', { status: 503 });
  if (!equalSecret(request.headers.get('x-cron-secret') || '', secret)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const apiUrl = getEnv('WHATSAPP_API_URL');
  const apiToken = getEnv('WHATSAPP_API_TOKEN');
  const templateName = getEnv('WHATSAPP_TEMPLATE_NAME');
  const templateAr = getEnv('WHATSAPP_TEMPLATE_LANGUAGE_AR');
  const templateEn = getEnv('WHATSAPP_TEMPLATE_LANGUAGE_EN');
  if (!supabaseUrl || !serviceKey || !apiUrl || !apiToken || !templateName || !templateAr || !templateEn) {
    return new Response('WhatsApp or Supabase configuration is incomplete', { status: 503 });
  }
  let url;
  try {
    url = new URL(apiUrl);
  } catch {
    return new Response('Invalid WhatsApp API URL', { status: 503 });
  }
  if (url.protocol !== 'https:' || url.hostname !== 'graph.facebook.com' ||
      !url.pathname.endsWith('/messages') || url.search || url.hash || url.username || url.password) {
    return new Response('Invalid WhatsApp API URL', { status: 503 });
  }

  const client = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let offset = 0;
  try {
    while (true) {
      const { data: settings, error } = await client.from('daily_whatsapp_summary_settings')
        .select('org_id, primary_phone, secondary_phone, send_time, language, organizations!inner(name, country_code, currency_code, currency_symbol, currency)')
        .eq('enabled', true).order('org_id').range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;
      for (const setting of settings) {
        const organization = Array.isArray(setting.organizations) ? setting.organizations[0] : setting.organizations;
        if (!organization || !['SA', 'EG'].includes(organization.country_code || 'SA')) {
          console.error('Daily WhatsApp summary: unsupported organization country', { orgId: setting.org_id });
          failed += 1;
          continue;
        }
        const sendTime = setting.send_time.slice(0, 5);
        const summaryDate = scheduledSummaryDate(organization.country_code || 'SA', sendTime, now);
        if (!summaryDate) continue;
        const { data: active, error: accessError } = await client.rpc('organization_has_active_access', { p_org_id: setting.org_id });
        if (accessError) {
          console.error('Daily WhatsApp summary: subscription check failed', { orgId: setting.org_id });
          failed += 1;
          continue;
        }
        if (!active) {
          skipped += 1;
          continue;
        }
        let message;
        try {
          const summary = await fetchDailyWhatsAppSummary(client, setting.org_id, summaryDate);
          message = formatWhatsAppTemplateParameter(summary, {
            organizationName: organization.name,
            currency: setting.language === 'ar' ? (organization.currency_symbol || 'ر.س') :
              (organization.currency_code || organization.currency || 'SAR'),
            language: setting.language
          });
        } catch {
          console.error('Daily WhatsApp summary: preparation failed', { orgId: setting.org_id, date: summaryDate });
          failed += 1;
          continue;
        }
        for (const [slot, phone] of [['primary', setting.primary_phone], ['secondary', setting.secondary_phone]]) {
          if (!phone) continue;
          const key = { org_id: setting.org_id, summary_date: summaryDate, recipient_slot: slot };
          const { error: claimError } = await client.from('daily_whatsapp_summary_logs')
            .insert({ ...key, status: 'sending' });
          if (claimError?.code === '23505') {
            skipped += 1;
            continue;
          }
          if (claimError) {
            console.error('Daily WhatsApp summary: claim failed', { orgId: setting.org_id, date: summaryDate, slot });
            failed += 1;
            continue;
          }
          let status = 'failed';
          let errorCode = null;
          let providerMessageId = null;
          if (!isValidWhatsAppPhone(phone)) {
            errorCode = 'INVALID_PHONE';
          } else if (message.length > 32768) {
            errorCode = 'MESSAGE_TOO_LONG';
          } else {
            try {
              const response = await fetchApi(url, {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  messaging_product: 'whatsapp', to: phone.slice(1), type: 'template',
                  template: {
                    name: templateName, language: { code: setting.language === 'ar' ? templateAr : templateEn },
                    components: [{ type: 'body', parameters: [{ type: 'text', text: message }] }]
                  }
                }),
                redirect: 'error',
                signal: AbortSignal.timeout(15000)
              });
              if (!response.ok) {
                status = response.status >= 500 || response.status === 408 ? 'unknown' : 'failed';
                errorCode = `HTTP_${response.status}`;
              } else {
                const result = await response.json();
                if (typeof result.messages?.[0]?.id !== 'string') {
                  status = 'unknown';
                  errorCode = 'MISSING_PROVIDER_ID';
                } else {
                  status = 'sent';
                  providerMessageId = result.messages[0].id;
                }
              }
            } catch {
              status = 'unknown';
              errorCode = 'NETWORK_OR_RESPONSE_ERROR';
            }
          }
          const { error: logError } = await client.from('daily_whatsapp_summary_logs')
            .update({ status, error_code: errorCode, provider_message_id: providerMessageId, updated_at: new Date().toISOString() })
            .eq('org_id', key.org_id).eq('summary_date', key.summary_date).eq('recipient_slot', key.recipient_slot);
          if (logError) console.error('Daily WhatsApp summary: log update failed', { orgId: setting.org_id, date: summaryDate, slot });
          if (logError || status !== 'sent') failed += 1;
          else sent += 1;
        }
      }
      if (settings.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
  } catch {
    console.error('Daily WhatsApp summary: settings query or processing failed');
    return Response.json({ error: 'Unable to process daily summaries', sent, failed: failed + 1, skipped }, { status: 500 });
  }
  return Response.json({ sent, failed, skipped }, { status: failed ? 500 : 200 });
}
