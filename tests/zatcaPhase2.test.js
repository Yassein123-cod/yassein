import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  base64Utf8, buildUblInvoice, classifyZatcaResponse, escapeXml, nextInvoiceCounter,
  normalizePublicCsr, safeZatcaMessage, sha256Base64
} from '../supabase/functions/_shared/zatcaPhase2.js';
import { handleZatcaOnboardRequest } from '../supabase/functions/zatca-onboard/handler.js';
import { handleZatcaSubmitRequest } from '../supabase/functions/zatca-submit-invoice/handler.js';

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const pih = 'X+zrZv/IbzjZUnhsbWlsecLbwjndTpG0ZynXOif7V+k=';
const organization = { id: id(1), name: 'نمَط & Co', address: 'Main <Street>', vat_number: '300000000000003', commercial_registration_number: '1234567890', country_code: 'SA' };
const invoice = { id: id(10), org_id: id(1), branch_id: id(2), invoice_number: 'INV-1', invoice_type: 'simplified', country_code: 'SA', currency_code: 'SAR', created_at: '2026-12-20T01:00:00Z', subtotal: 100, vat_amount: 15, total_amount: 115, items: [{ name: 'خدمة & test', price: 100, qty: 1, tax_rate: 15 }] };
const chain = { id: id(20), org_id: id(1), invoice_id: id(10), egs_unit_id: id(30), uuid: id(40), icv: '1', pih, status: 'pending', submission_type: 'reporting', ubl_xml: null, signed_xml: null, invoice_hash: null };
const keys = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
const der = (tag, content) => Buffer.concat([Buffer.from([tag, ...(content.length < 128 ? [content.length] : [0x81, content.length])]), content]);
const subject = der(0x30, der(0x31, der(0x30, Buffer.concat([Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]), der(0x0C, Buffer.from('EGS-01'))]))));
const csrInfo = der(0x30, Buffer.concat([Buffer.from([0x02, 0x01, 0x00]), subject, keys.publicKey.export({ type: 'spki', format: 'der' }), Buffer.from([0xA0, 0x00])]));
const publicCsr = der(0x30, Buffer.concat([csrInfo, Buffer.from([0x30, 0x0A, 0x06, 0x08, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x04, 0x03, 0x02]), der(0x03, Buffer.concat([Buffer.from([0]), sign('sha256', csrInfo, keys.privateKey)]))])).toString('base64');

test('UBL drafts preserve totals, UUID, ICV/PIH, Arabic and escaping, with explicit invoice routing', async () => {
  assert.equal(await sha256Base64('0'), pih);
  assert.equal(nextInvoiceCounter('9007199254740993'), '9007199254740994');
  assert.throws(() => nextInvoiceCounter('9223372036854775807'), /ICV_EXHAUSTED/);
  assert.throws(() => nextInvoiceCounter('-1'), /INVALID_ICV/);
  const xml = buildUblInvoice({ invoice, organization, chain });
  assert.match(xml, /urn:oasis:names:specification:ubl:schema:xsd:Invoice-2/);
  assert.match(xml, /name="0200000">388/);
  assert.ok(xml.includes(`<cbc:UUID>${chain.uuid}</cbc:UUID>`));
  assert.ok(xml.includes(`<cbc:UUID>1</cbc:UUID>`));
  assert.ok(xml.includes(pih));
  assert.match(xml, /خدمة &amp; test/);
  assert.match(xml, /Main &lt;Street&gt;/);
  assert.match(xml, /TaxInclusiveAmount currencyID="SAR">115.00/);
  assert.match(xml, /IssueTime>01:00:00Z/);
  assert.equal(new TextDecoder().decode(Uint8Array.from(atob(base64Utf8(xml)), (c) => c.charCodeAt(0))), xml);
  const standard = buildUblInvoice({ invoice: { ...invoice, invoice_type: 'standard', customer_name: 'Buyer', customer_tax_number: '300000000000003' }, organization, chain });
  assert.match(standard, /name="0100000">388/);
  assert.match(standard, /AccountingCustomerParty><cac:Party><cac:PartyTaxScheme/);
  assert.throws(() => buildUblInvoice({ invoice: { ...invoice, total_amount: 116 }, organization, chain }), /TOTALS_MISMATCH/);
  assert.throws(() => buildUblInvoice({ invoice: { ...invoice, invoice_type: 'standard' }, organization, chain }), /INVALID_BUYER_VAT/);
  assert.throws(() => buildUblInvoice({ invoice: { ...invoice, items: [{ ...invoice.items[0], tax_rate: 0 }] }, organization, chain }), /UNSUPPORTED_TAX_CATEGORY/);
  assert.throws(() => buildUblInvoice({ invoice: { ...invoice, items: [{ ...invoice.items[0], price: true }] }, organization, chain }), /INVALID_INVOICE_AMOUNT/);
  const precision = buildUblInvoice({ invoice: { ...invoice, subtotal: 24.69, vat_amount: 3.7, total_amount: 28.39, items: [{ name: 'Unit price', price: 12.345, qty: 2, tax_rate: 15 }] }, organization, chain });
  assert.match(precision, /PriceAmount currencyID="SAR">12.345000/);
  assert.throws(() => escapeXml('\u0000'), /INVALID_XML_TEXT/);
});

test('provider responses require explicit acceptance and public errors redact credentials', () => {
  assert.equal(classifyZatcaResponse('reporting', { reportingStatus: 'REPORTED' }, 200), 'reported');
  assert.equal(classifyZatcaResponse('clearance', { clearanceStatus: 'CLEARED', validationResults: { warningMessages: [{}] } }, 200), 'warning');
  assert.equal(classifyZatcaResponse('clearance', { clearanceStatus: 'CLEARED' }, 200), 'cleared');
  assert.equal(classifyZatcaResponse('reporting', {}, 200), 'pending');
  assert.equal(classifyZatcaResponse('reporting', {}, 503), 'pending');
  assert.equal(classifyZatcaResponse('reporting', { validationResults: { status: 'ERROR' } }, 400), 'rejected');
  assert.equal(safeZatcaMessage({ message: 'Invalid OTP 123456 secret private-token' }, ['private-token']), 'Invalid OTP [redacted] secret [redacted]');
  assert.throws(() => normalizePublicCsr('-----BEGIN PRIVATE KEY-----'), /INVALID_PUBLIC_CSR/);
  assert.equal(normalizePublicCsr(`-----BEGIN CERTIFICATE REQUEST-----\n${publicCsr}\n-----END CERTIFICATE REQUEST-----`), publicCsr);
  assert.throws(() => normalizePublicCsr(keys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')), /INVALID_PUBLIC_CSR/);
  assert.throws(() => normalizePublicCsr(publicCsr.slice(0, -8)), /INVALID_PUBLIC_CSR/);
});

function fakeClient({ signed = false, role = 'owner', active = true, claim = true, branchRestriction = null } = {}) {
  const log = { ...chain, ...(signed ? { ubl_xml: '<Invoice/>', signed_xml: '<Invoice>signed Arabic نمط</Invoice>', invoice_hash: pih } : {}) };
  const unit = { id: id(30), status: 'production_active', environment: 'production', production_csid: 'server-csid', production_secret: 'server-secret' };
  const writes = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: id(50) } }, error: null }) },
    from(table) {
      let operation = 'select';
      let values;
      const query = {
        select() { return this; }, eq() { return this; }, is() { return this; },
        insert(value) { operation = 'insert'; values = value; return this; },
        update(value) { operation = 'update'; values = value; return this; },
        result() {
          if (operation !== 'select') {
            writes.push({ table, operation, values });
            if (table === 'zatca_invoice_logs') Object.assign(log, values);
            return { data: table === 'zatca_egs_units' ? { id: id(30), status: 'draft', environment: values.environment || 'simulation' } : null, error: null };
          }
          return { data: table === 'org_users' ? { role, branch_id: branchRestriction, is_active: active } : table === 'organizations' ? organization : table === 'invoices' ? invoice : table === 'zatca_egs_units' ? unit : { id: id(2) }, error: null };
        },
        async single() { return this.result(); }, async maybeSingle() { return this.result(); },
        then(resolve, reject) { return Promise.resolve(this.result()).then(resolve, reject); }
      };
      return query;
    },
    async rpc(name, args) {
      if (name === 'organization_has_active_access') return { data: true, error: null };
      if (name === 'reserve_zatca_invoice') { assert.equal(args.p_user_id, id(50)); return { data: { ...log }, error: null }; }
      if (name === 'get_zatca_invoice_log') return { data: { ...log }, error: null };
      if (name === 'claim_zatca_submission') return { data: claim, error: null };
      throw new Error(`Unexpected RPC ${name}`);
    }
  };
  return { client, writes, log, unit };
}

const request = (body, authorized = true) => new Request('https://namat.cloud/function', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorized ? { Authorization: 'Bearer user-token' } : {}) }, body: JSON.stringify(body)
});
const dependencies = (client, fetchApi) => ({ getEnv: (name) => name === 'SUPABASE_URL' ? 'https://example.supabase.co' : 'service-key', createClient: () => client, fetchApi });

test('onboard verifies admin authentication, calls the official API, and never returns credentials', async () => {
  const body = { org_id: id(1), branch_id: id(2), environment: 'simulation', otp: '123456', csr_data: { common_name: 'EGS', serial_number: 'EGS', csr: publicCsr } };
  const fake = fakeClient();
  let calls = 0;
  const deps = dependencies(fake.client, async (url, options) => {
    calls++;
    assert.equal(url, 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation/compliance');
    assert.equal(options.headers.OTP, '123456');
    assert.equal(options.headers['Accept-Version'], 'V2');
    assert.deepEqual(JSON.parse(options.body), { csr: publicCsr });
    return new Response(JSON.stringify({ binarySecurityToken: 'private-csid', secret: 'private-secret', requestID: 123 }));
  });
  assert.equal((await handleZatcaOnboardRequest(request(body, false), deps)).status, 401);
  const denied = fakeClient({ role: 'employee' });
  assert.equal((await handleZatcaOnboardRequest(request(body), dependencies(denied.client, deps.fetchApi))).status, 403);
  const inactive = fakeClient({ active: false });
  assert.equal((await handleZatcaOnboardRequest(request(body), dependencies(inactive.client, deps.fetchApi))).status, 403);
  assert.equal(calls, 0);
  const response = await handleZatcaOnboardRequest(request(body), deps);
  assert.deepEqual(await response.json(), { status: 'compliance_issued', egs_unit_id: id(30), environment: 'simulation' });
  assert.ok(fake.writes.some((write) => write.values.compliance_secret === 'private-secret'));
  const rejected = fakeClient();
  const failure = await handleZatcaOnboardRequest(request(body), dependencies(rejected.client, async () => new Response(JSON.stringify({ message: 'Invalid OTP 123456' }), { status: 400 })));
  assert.equal(failure.status, 422);
  assert.equal((await failure.json()).message, 'Invalid OTP [redacted]');
  assert.equal(rejected.writes.at(-1).values.onboarding_started_at, null);
});

test('submission prepares unsigned drafts without sending them and submits trusted artifacts exactly once', async () => {
  const restricted = fakeClient({ role: 'employee', branchRestriction: id(4) });
  assert.equal((await handleZatcaSubmitRequest(request({ invoice_id: invoice.id }), dependencies(restricted.client, () => { throw new Error('Forbidden'); }))).status, 403);
  const unsigned = fakeClient();
  const pending = await handleZatcaSubmitRequest(request({ invoice_id: invoice.id }), dependencies(unsigned.client, () => { throw new Error('Unsigned invoice must not reach the API'); }));
  assert.equal(pending.status, 202);
  assert.equal((await pending.json()).code, 'SIGNING_REQUIRED');
  assert.match(unsigned.log.ubl_xml, /<Invoice /);
  assert.equal(unsigned.log.invoice_hash, null);
  const signed = fakeClient({ signed: true });
  const sent = await handleZatcaSubmitRequest(request({ invoice_id: invoice.id }), dependencies(signed.client, async (url, options) => {
    assert.equal(url, 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core/invoices/reporting/single');
    assert.equal(options.headers.Authorization, `Basic ${btoa('server-csid:server-secret')}`);
    assert.equal(JSON.parse(options.body).invoiceHash, pih);
    return new Response(JSON.stringify({ reportingStatus: 'REPORTED', validationResults: { status: 'PASS' } }));
  }));
  assert.equal((await sent.json()).status, 'reported');
  assert.equal(signed.log.zatca_response.reportingStatus, 'REPORTED');
  const standard = fakeClient({ signed: true });
  standard.log.submission_type = 'clearance';
  const cleared = await handleZatcaSubmitRequest(request({ invoice_id: invoice.id }), dependencies(standard.client, async (url, options) => {
    assert.match(url, /invoices\/clearance\/single$/);
    assert.equal(options.headers['Clearance-Status'], '1');
    return new Response(JSON.stringify({ clearanceStatus: 'CLEARED' }));
  }));
  assert.equal((await cleared.json()).status, 'cleared');
  const alreadyClaimed = fakeClient({ signed: true, claim: false });
  const retry = await handleZatcaSubmitRequest(request({ invoice_id: invoice.id }), dependencies(alreadyClaimed.client, () => { throw new Error('Must not resend'); }));
  assert.equal((await retry.json()).code, 'SUBMISSION_IN_PROGRESS_OR_UNKNOWN');
  const unknown = fakeClient({ signed: true });
  const timeout = await handleZatcaSubmitRequest(request({ invoice_id: invoice.id }), dependencies(unknown.client, () => { throw new Error('Timeout'); }));
  assert.equal((await timeout.json()).code, 'SUBMISSION_OUTCOME_UNKNOWN');
  assert.equal(unknown.log.status, 'pending');
});

test('database protects secrets, immutable snapshots, tenant isolation and atomic ICV/PIH reservations', async (context) => {
  const db = new PGlite();
  context.after(() => db.close());
  const user = id(50);
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE TABLE public.organizations (id uuid PRIMARY KEY);
    CREATE TABLE public.branches (id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES public.organizations(id));
    CREATE TABLE public.org_users (org_id uuid, auth_user_id uuid, role text, branch_id uuid, is_active boolean);
    ALTER TABLE public.org_users ENABLE ROW LEVEL SECURITY;
    CREATE TABLE public.invoices (
      id uuid PRIMARY KEY, org_id uuid, branch_id uuid, invoice_type text, country_code text DEFAULT 'SA',
      currency_code text DEFAULT 'SAR', zatca_uuid uuid, invoice_number text, share_token uuid, updated_at timestamptz
    );
    CREATE FUNCTION public.organization_has_active_access(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    CREATE FUNCTION public.can_access_branch(p_org_id uuid, p_branch_id uuid) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.org_users u WHERE u.org_id=p_org_id AND u.auth_user_id=auth.uid()
        AND u.is_active AND (u.role IN ('owner','admin') OR u.branch_id IS NULL OR u.branch_id=p_branch_id))
    $$;
    GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
    GRANT ALL ON public.organizations,public.branches,public.invoices,public.org_users TO service_role;
    INSERT INTO public.organizations VALUES ('${id(1)}'),('${id(3)}');
    INSERT INTO public.branches VALUES ('${id(2)}','${id(1)}'),('${id(4)}','${id(3)}');
    INSERT INTO public.org_users VALUES ('${id(1)}','${user}','owner',NULL,true);
    INSERT INTO public.invoices (id,org_id,branch_id,invoice_type,invoice_number) VALUES
      ('${id(10)}','${id(1)}','${id(2)}','simplified','INV-1'),
      ('${id(11)}','${id(1)}','${id(2)}','standard','INV-2'),
      ('${id(12)}','${id(3)}','${id(4)}','simplified','OTHER');
  `);
  const migration = await readFile(new URL('../supabase/migrations/20261220000022_zatca_phase2_backend.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(`SET ROLE service_role;
    INSERT INTO public.zatca_egs_units (id,org_id,branch_id,common_name,serial_number,environment,status,compliance_csid,compliance_secret,compliance_request_id,production_csid,production_secret)
      VALUES ('${id(30)}','${id(1)}','${id(2)}','EGS','EGS','production','production_active','csid','secret','1','prod','secret');
    INSERT INTO public.zatca_egs_units (org_id,branch_id,common_name,serial_number,environment)
      VALUES ('${id(3)}','${id(4)}','OTHER','OTHER','production');`);
  await assert.rejects(db.exec(`INSERT INTO public.zatca_egs_units (org_id,branch_id,common_name,serial_number,environment)
    VALUES ('${id(1)}','${id(4)}','BAD','BAD','sandbox')`), /ORGANIZATION_MISMATCH/);
  await assert.rejects(db.exec(`UPDATE public.branches SET org_id='${id(3)}' WHERE id='${id(2)}'`), /BRANCH_IDENTITY_LOCKED/);
  await assert.rejects(db.exec(`SELECT public.reserve_zatca_invoice('${id(12)}','${user}')`), /PERMISSION_DENIED/);
  const reserve = async (invoiceId) => (await db.query(`SELECT public.reserve_zatca_invoice('${invoiceId}','${user}') AS log`)).rows[0].log;
  const first = await reserve(id(10));
  assert.equal(first.icv, '1');
  assert.equal(first.pih, pih);
  assert.equal((await reserve(id(10))).id, first.id);
  await assert.rejects(reserve(id(11)), /PREVIOUS_INVOICE_PENDING/);
  await assert.rejects(db.exec(`UPDATE public.invoices SET invoice_number='EDIT' WHERE id='${id(10)}'`), /SNAPSHOT_LOCKED/);
  await db.exec(`UPDATE public.invoices SET share_token=gen_random_uuid() WHERE id='${id(10)}';
    UPDATE public.invoices SET invoice_number='PHASE1-EDIT' WHERE id='${id(12)}';`);
  await assert.rejects(db.exec(`DELETE FROM public.invoices WHERE id='${id(10)}'`), /foreign key/);
  const signedHash = await sha256Base64('canonical-signed-invoice');
  await db.exec(`UPDATE public.zatca_invoice_logs SET ubl_xml='<Invoice/>' WHERE id='${first.id}';
    SELECT public.finalize_zatca_signature('${first.id}','${'<Invoice>trusted-signer</Invoice>'.repeat(5)}','${signedHash}');`);
  assert.equal((await db.query(`SELECT last_pih FROM public.zatca_egs_units WHERE id='${id(30)}'`)).rows[0].last_pih, signedHash);
  await assert.rejects(db.exec(`UPDATE public.zatca_invoice_logs SET signed_xml='changed' WHERE id='${first.id}'`), /IMMUTABLE/);
  assert.equal((await db.query(`SELECT public.claim_zatca_submission('${first.id}') AS claimed`)).rows[0].claimed, true);
  assert.equal((await db.query(`SELECT public.claim_zatca_submission('${first.id}') AS claimed`)).rows[0].claimed, false);
  await db.exec(`UPDATE public.zatca_invoice_logs SET status='rejected' WHERE id='${first.id}'`);
  const second = await reserve(id(11));
  assert.equal(second.icv, '2');
  assert.equal(second.pih, signedHash);
  assert.equal(second.submission_type, 'clearance');
  await db.exec(`RESET ROLE; SET ROLE authenticated; SET request.jwt.claim.sub='${user}'`);
  assert.equal((await db.query('SELECT id,status FROM public.zatca_egs_units')).rows.length, 1);
  assert.equal((await db.query('SELECT id,status FROM public.zatca_invoice_logs')).rows.length, 2);
  for (const column of ['compliance_secret','production_secret','compliance_csid','production_csid']) {
    await assert.rejects(db.exec(`SELECT ${column} FROM public.zatca_egs_units`), /permission denied/);
  }
  await assert.rejects(db.exec('SELECT * FROM public.zatca_egs_units'), /permission denied/);
  await assert.rejects(db.exec('SELECT signed_xml FROM public.zatca_invoice_logs'), /permission denied/);
  await assert.rejects(db.exec(`SELECT public.reserve_zatca_invoice('${id(11)}','${user}')`), /permission denied/);
  await assert.rejects(db.exec(`UPDATE public.zatca_egs_units SET status='production_active'`), /permission denied/);
  await db.exec(`SET request.jwt.claim.sub='${id(51)}'`);
  assert.equal((await db.query('SELECT id FROM public.zatca_egs_units')).rows.length, 0);
  await db.exec(`RESET ROLE; SET ROLE service_role;
    INSERT INTO public.org_users VALUES ('${id(3)}','${user}','owner',NULL,true);
    UPDATE public.zatca_egs_units SET status='production_active',compliance_csid='csid',compliance_secret='secret',
      compliance_request_id='2',production_csid='prod',production_secret='secret',last_icv=9007199254740993
      WHERE org_id='${id(3)}';`);
  assert.equal((await reserve(id(12))).icv, '9007199254740994');
  await db.exec('RESET ROLE; GRANT INSERT ON public.org_users TO authenticated');
  await assert.rejects(db.exec(migration), /secured organization membership/);
});
