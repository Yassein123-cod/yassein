import { FATOORA_URLS, normalizePublicCsr, safeZatcaMessage } from '../_shared/zatcaPhase2.js';
import { authenticate, errorResponse, jsonResponse, preflight, readJsonBody, requireMembership, requireUuid, ZatcaHttpError } from '../_shared/zatcaHttp.js';

const metadata = (unit) => ({ status: unit.status, egs_unit_id: unit.id, environment: unit.environment });

export async function handleZatcaOnboardRequest(request, dependencies) {
  const early = preflight(request);
  if (early) return early;
  const fetchApi = dependencies.fetchApi || fetch;
  try {
    const { client, userId } = await authenticate(request, dependencies);
    const body = await readJsonBody(request, 24000);
    const orgId = requireUuid(body.org_id);
    const branchId = requireUuid(body.branch_id);
    if (!Object.hasOwn(FATOORA_URLS, body.environment) || typeof body.otp !== 'string' || !/^\d{6}$/.test(body.otp)) {
      throw new ZatcaHttpError('INVALID_ENVIRONMENT_OR_OTP', 400, 'اختر بيئة صحيحة وأدخل رمز OTP من 6 أرقام.');
    }
    const csrData = body.csr_data;
    if (!csrData || typeof csrData !== 'object' || Array.isArray(csrData) ||
        Object.keys(csrData).some((key) => !['csr', 'common_name', 'serial_number'].includes(key)) ||
        typeof csrData.common_name !== 'string' || !csrData.common_name.trim() || csrData.common_name.length > 200 ||
        typeof csrData.serial_number !== 'string' || !csrData.serial_number.trim() || csrData.serial_number.length > 200) {
      throw new ZatcaHttpError('INVALID_CSR_DATA', 400);
    }
    let csr;
    try { csr = normalizePublicCsr(csrData.csr); } catch { throw new ZatcaHttpError('INVALID_PUBLIC_CSR', 400, 'أدخل طلب شهادة CSR عام صالحاً، وليس مفتاحاً خاصاً.'); }
    await requireMembership(client, userId, orgId, branchId, true);
    const { data: branch, error: branchError } = await client.from('branches').select('id').eq('id', branchId).eq('org_id', orgId).maybeSingle();
    if (branchError) throw branchError;
    if (!branch) throw new ZatcaHttpError('BRANCH_NOT_FOUND', 404);
    const { data: org, error: orgError } = await client.from('organizations').select('country_code').eq('id', orgId).single();
    if (orgError) throw orgError;
    if ((org.country_code || 'SA') !== 'SA') throw new ZatcaHttpError('SAUDI_ORGANIZATION_REQUIRED', 400);
    const { data: access, error: accessError } = await client.rpc('organization_has_active_access', { p_org_id: orgId });
    if (accessError) throw accessError;
    if (!access) throw new ZatcaHttpError('SUBSCRIPTION_EXPIRED', 403);
    const identity = { org_id: orgId, branch_id: branchId, environment: body.environment };
    const startedAt = new Date().toISOString();
    const { data: inserted, error: insertError } = await client.from('zatca_egs_units')
      .insert({ ...identity, common_name: csrData.common_name.trim(), serial_number: csrData.serial_number.trim(), onboarding_started_at: startedAt })
      .select('id,status,environment').single();
    let unit = inserted;
    if (insertError?.code === '23505') {
      const { data: existing, error } = await client.from('zatca_egs_units')
        .select('id,status,environment,common_name,serial_number,onboarding_started_at,last_icv,compliance_request_id')
        .eq('org_id', orgId).eq('branch_id', branchId).eq('environment', body.environment).single();
      if (error) throw error;
      if (existing.common_name !== csrData.common_name.trim() || existing.serial_number !== csrData.serial_number.trim()) {
        throw new ZatcaHttpError('EGS_IDENTITY_CONFLICT', 409);
      }
      if (['compliance_issued', 'compliance_verified', 'production_active'].includes(existing.status)) return jsonResponse(metadata(existing));
      if (existing.status !== 'error' || existing.onboarding_started_at ||
          String(existing.last_icv) !== '0' || existing.compliance_request_id !== null) {
        throw new ZatcaHttpError('ONBOARDING_RECONCILIATION_REQUIRED', 409, 'يوجد طلب إصدار قيد التنفيذ أو بنتيجة غير مؤكدة. راجع المسؤول قبل إعادة الإرسال.');
      }
      const { data: claimed, error: claimError } = await client.from('zatca_egs_units')
        .update({ status: 'draft', onboarding_started_at: startedAt }).eq('id', existing.id)
        .eq('status', 'error').is('onboarding_started_at', null).select('id,status,environment').maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) throw new ZatcaHttpError('ONBOARDING_IN_PROGRESS', 409);
      unit = claimed;
    } else if (insertError) {
      throw insertError;
    }
    let response;
    let result;
    try {
      response = await fetchApi(`${FATOORA_URLS[body.environment]}/compliance`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Version': 'V2', OTP: body.otp },
        body: JSON.stringify({ csr }), redirect: 'error', signal: AbortSignal.timeout(20000)
      });
      result = await response.json();
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('INVALID_ZATCA_RESPONSE');
    } catch {
      const { error } = await client.from('zatca_egs_units').update({ status: 'error' }).eq('id', unit.id);
      if (error) throw error;
      throw new ZatcaHttpError('ONBOARDING_OUTCOME_UNKNOWN', 502, 'تعذر تأكيد نتيجة إصدار الشهادة. راجع المسؤول قبل إعادة الإرسال.');
    }
    if (!response.ok) {
      const uncertain = response.status >= 500 || [408, 409].includes(response.status);
      const { error } = await client.from('zatca_egs_units')
        .update({ status: 'error', onboarding_started_at: uncertain ? startedAt : null }).eq('id', unit.id);
      if (error) throw error;
      throw new ZatcaHttpError('ZATCA_COMPLIANCE_FAILED', 422, safeZatcaMessage(result, [body.otp, csr, result.secret, result.binarySecurityToken]));
    }
    if (typeof result.binarySecurityToken !== 'string' || !result.binarySecurityToken ||
        typeof result.secret !== 'string' || !result.secret || !['string', 'number'].includes(typeof result.requestID) ||
        !String(result.requestID).trim() || (typeof result.requestID === 'number' && !Number.isSafeInteger(result.requestID))) {
      const { error } = await client.from('zatca_egs_units').update({ status: 'error' }).eq('id', unit.id);
      if (error) throw error;
      throw new ZatcaHttpError('INVALID_ZATCA_COMPLIANCE_RESPONSE', 502);
    }
    const { error: saveError } = await client.from('zatca_egs_units').update({
      compliance_request_id: String(result.requestID), compliance_csid: result.binarySecurityToken,
      compliance_secret: result.secret, status: 'compliance_issued', onboarding_started_at: null
    }).eq('id', unit.id);
    if (saveError) throw saveError;
    return jsonResponse(metadata({ ...unit, status: 'compliance_issued' }));
  } catch (error) {
    return errorResponse(error, 'onboard');
  }
}
