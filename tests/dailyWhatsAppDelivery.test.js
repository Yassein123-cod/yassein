import test from 'node:test';
import assert from 'node:assert/strict';
import { handleDailySummaryRequest } from '../supabase/functions/send-daily-whatsapp-summary/handler.js';

const secret = 'a'.repeat(32);
const env = {
  DAILY_SUMMARY_CRON_SECRET: secret,
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  WHATSAPP_API_URL: 'https://graph.facebook.com/v20.0/123/messages',
  WHATSAPP_API_TOKEN: 'test-api-token',
  WHATSAPP_TEMPLATE_NAME: 'daily_summary',
  WHATSAPP_TEMPLATE_LANGUAGE_AR: 'ar',
  WHATSAPP_TEMPLATE_LANGUAGE_EN: 'en'
};

function fakeDatabase(secondary = null) {
  const logs = [];
  const settings = [{
    org_id: 'org', enabled: true, primary_phone: '+966512345678', secondary_phone: secondary,
    send_time: '22:00:00', language: 'en',
    organizations: { name: 'Test', country_code: 'SA', currency_code: 'SAR', currency_symbol: 'ر.س' }
  }];
  const tables = {
    daily_whatsapp_summary_settings: settings, daily_whatsapp_summary_logs: logs,
    branches: [], accounts: [], journal_entries: [], journal_lines: [], invoices: []
  };
  return {
    logs,
    async rpc() { return { data: true, error: null }; },
    from(table) {
      let action = 'select';
      let values;
      const filters = [];
      const query = {
        select() { return this; },
        order() { return this; },
        eq(field, expected) {
          filters.push((row) => field.split('.').reduce((value, part) => value?.[part], row) === expected);
          return this;
        },
        in(field, expected) { filters.push((row) => expected.includes(row[field])); return this; },
        insert(row) { action = 'insert'; values = row; return this; },
        update(row) { action = 'update'; values = row; return this; },
        async range(start, end) {
          return { data: tables[table].filter((row) => filters.every((filter) => filter(row))).slice(start, end + 1), error: null };
        },
        then(resolve, reject) {
          let result;
          if (action === 'insert') {
            const duplicate = logs.some((row) => row.org_id === values.org_id &&
              row.summary_date === values.summary_date && row.recipient_slot === values.recipient_slot);
            if (duplicate) result = { error: { code: '23505' } };
            else { logs.push({ ...values }); result = { error: null }; }
          } else if (action === 'update') {
            logs.filter((row) => filters.every((filter) => filter(row))).forEach((row) => Object.assign(row, values));
            result = { error: null };
          } else {
            result = { data: tables[table].filter((row) => filters.every((filter) => filter(row))), error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        }
      };
      return query;
    }
  };
}

function request(key = secret) {
  return new Request('https://example.invalid', { method: 'POST', headers: { 'x-cron-secret': key } });
}

function options(database, fetchApi) {
  return {
    getEnv: (name) => env[name], createClient: () => database, fetchApi,
    now: new Date('2025-01-01T19:00:00Z')
  };
}

test('sends an approved template to each configured recipient once per date', async () => {
  const database = fakeDatabase('+201012345678');
  const calls = [];
  const fetchApi = async (url, init) => {
    calls.push({ url: String(url), ...init, body: JSON.parse(init.body) });
    return Response.json({ messages: [{ id: `message-${calls.length}` }] });
  };
  const first = await handleDailySummaryRequest(request(), options(database, fetchApi));
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { sent: 2, failed: 0, skipped: 0 });
  assert.deepEqual(database.logs.map((log) => log.status), ['sent', 'sent']);
  assert.equal(calls[0].body.to, '966512345678');
  assert.equal(calls[0].body.template.name, 'daily_summary');
  assert.equal(calls[0].body.template.language.code, 'en');
  assert.match(calls[0].body.template.components[0].parameters[0].text, /Organization total/);
  assert.equal(calls[0].redirect, 'error');
  const second = await handleDailySummaryRequest(request(), options(database, fetchApi));
  assert.deepEqual(await second.json(), { sent: 0, failed: 0, skipped: 2 });
  assert.equal(calls.length, 2);
});

test('does not retry after an uncertain network outcome', async () => {
  const database = fakeDatabase();
  let calls = 0;
  const fetchApi = async () => { calls += 1; throw new Error('timeout'); };
  const first = await handleDailySummaryRequest(request(), options(database, fetchApi));
  assert.equal(first.status, 500);
  assert.equal(database.logs[0].status, 'unknown');
  assert.equal(database.logs[0].error_code, 'NETWORK_OR_RESPONSE_ERROR');
  const second = await handleDailySummaryRequest(request(), options(database, fetchApi));
  assert.deepEqual(await second.json(), { sent: 0, failed: 0, skipped: 1 });
  assert.equal(calls, 1);
});

test('rejects unauthorized and unconfigured scheduler calls before accessing data', async () => {
  const database = fakeDatabase();
  const opts = options(database, async () => { throw new Error('must not send'); });
  assert.equal((await handleDailySummaryRequest(request('incorrect'), opts)).status, 401);
  assert.equal((await handleDailySummaryRequest(request(), { ...opts, getEnv: () => '' })).status, 503);
  assert.equal(database.logs.length, 0);
});
