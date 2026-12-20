export class ZatcaHttpError extends Error {
  constructor(code, status, message = code) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export function preflight(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  return null;
}

export async function readJsonBody(request, maxBytes) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new ZatcaHttpError('JSON_REQUIRED', 415);
  const reader = request.body?.getReader();
  if (!reader) throw new ZatcaHttpError('INVALID_JSON', 400);
  const chunks = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > maxBytes) {
      await reader.cancel();
      throw new ZatcaHttpError('REQUEST_TOO_LARGE', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let body;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new ZatcaHttpError('INVALID_JSON', 400); }
  if (!body || Array.isArray(body) || typeof body !== 'object') throw new ZatcaHttpError('INVALID_JSON', 400);
  return body;
}

export function requireUuid(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new ZatcaHttpError('INVALID_ID', 400);
  }
  return value;
}

export async function authenticate(request, { getEnv, createClient }) {
  const url = getEnv('SUPABASE_URL');
  const key = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new ZatcaHttpError('SERVER_CONFIGURATION_REQUIRED', 503);
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new ZatcaHttpError('UNAUTHORIZED', 401);
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) throw new ZatcaHttpError('UNAUTHORIZED', 401);
  return { client, userId: data.user.id };
}

export async function requireMembership(client, userId, orgId, branchId, adminOnly = false) {
  const { data, error } = await client.from('org_users').select('role,branch_id,is_active')
    .eq('org_id', orgId).eq('auth_user_id', userId).maybeSingle();
  if (error) throw new ZatcaHttpError('MEMBERSHIP_LOOKUP_FAILED', 500);
  if (!data || data.is_active === false || (adminOnly && !['owner', 'admin'].includes(data.role)) ||
      (!['owner', 'admin'].includes(data.role) && data.branch_id && data.branch_id !== branchId)) {
    throw new ZatcaHttpError('FORBIDDEN', 403);
  }
}

export function errorResponse(error, operation) {
  if (error instanceof ZatcaHttpError) {
    console.error(`ZATCA ${operation}: ${error.code}`);
    return jsonResponse({ code: error.code, message: error.message }, error.status);
  }
  console.error(`ZATCA ${operation}: INTERNAL_ERROR`);
  return jsonResponse({ code: 'INTERNAL_ERROR', message: 'تعذر إكمال العملية. راجع مسؤول النظام.' }, 500);
}
