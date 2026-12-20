import { base64Utf8, buildUblInvoice, classifyZatcaResponse, FATOORA_URLS, safeZatcaMessage } from '../_shared/zatcaPhase2.js';
import { authenticate, errorResponse, jsonResponse, preflight, readJsonBody, requireMembership, requireUuid, ZatcaHttpError } from '../_shared/zatcaHttp.js';

const metadata = (log) => ({ status: log.status, invoice_id: log.invoice_id, log_id: log.id, uuid: log.uuid });
const reservationErrors = ['INVOICE_NOT_FOUND', 'SUBSCRIPTION_EXPIRED', 'UNSUPPORTED_ZATCA_INVOICE', 'ZATCA_EGS_NOT_ACTIVE', 'ZATCA_PREVIOUS_INVOICE_PENDING', 'ZATCA_INVOICE_PERMISSION_DENIED'];

export async function handleZatcaSubmitRequest(request, dependencies) {
  const early = preflight(request);
  if (early) return early;
  const fetchApi = dependencies.fetchApi || fetch;
  try {
    const { client, userId } = await authenticate(request, dependencies);
    const body = await readJsonBody(request, 1024);
    if (Object.keys(body).some((key) => key !== 'invoice_id')) throw new ZatcaHttpError('INVALID_SUBMISSION_FIELDS', 400);
    const invoiceId = requireUuid(body.invoice_id);
    const { data: invoice, error: invoiceError } = await client.from('invoices').select('*').eq('id', invoiceId).maybeSingle();
    if (invoiceError) throw invoiceError;
    if (!invoice) throw new ZatcaHttpError('INVOICE_NOT_FOUND', 404);
    await requireMembership(client, userId, invoice.org_id, invoice.branch_id);
    const { data: access, error: accessError } = await client.rpc('organization_has_active_access', { p_org_id: invoice.org_id });
    if (accessError) throw accessError;
    if (!access) throw new ZatcaHttpError('SUBSCRIPTION_EXPIRED', 403);
    const { data: reserved, error: reserveError } = await client.rpc('reserve_zatca_invoice', { p_invoice_id: invoiceId, p_user_id: userId });
    if (reserveError) {
      const code = reservationErrors.find((value) => reserveError.message?.includes(value));
      if (code) throw new ZatcaHttpError(code, 409);
      throw reserveError;
    }
    // Re-read the immutable invoice after reservation, not the earlier unlocked snapshot.
    const { data: snapshot, error: snapshotError } = await client.from('invoices').select('*').eq('id', invoiceId).single();
    if (snapshotError) throw snapshotError;
    const { data: organization, error: orgError } = await client.from('organizations').select('*').eq('id', snapshot.org_id).single();
    if (orgError) throw orgError;
    const { data: log, error: logError } = await client.rpc('get_zatca_invoice_log', { p_log_id: reserved.id });
    if (logError) throw logError;
    if (!log) throw new ZatcaHttpError('ZATCA_LOG_NOT_FOUND', 500);
    if (log.status !== 'pending') return jsonResponse(metadata(log));
    if (!log.ubl_xml) {
      let xml;
      try { xml = buildUblInvoice({ invoice: snapshot, organization, chain: log }); }
      catch (error) {
        const { error: saveError } = await client.from('zatca_invoice_logs')
          .update({ error_message: error.message }).eq('id', log.id).is('ubl_xml', null);
        if (saveError) throw saveError;
        throw new ZatcaHttpError('UBL_PREPARATION_FAILED', 422, error.message);
      }
      const { error: xmlError } = await client.from('zatca_invoice_logs')
        .update({ ubl_xml: xml, error_message: 'SIGNING_REQUIRED' }).eq('id', log.id).is('ubl_xml', null);
      if (xmlError) throw xmlError;
    }
    if (!log.signed_xml || !log.invoice_hash) {
      return jsonResponse({ ...metadata(log), code: 'SIGNING_REQUIRED', message: 'تم تجهيز مسودة XML. يلزم توقيع خادم موثوق والتحقق من متطلبات زاتكا قبل الإرسال.' }, 202);
    }
    const { data: unit, error: unitError } = await client.from('zatca_egs_units').select('*').eq('id', log.egs_unit_id).single();
    if (unitError) throw unitError;
    if (unit.status !== 'production_active' || unit.environment !== 'production' || !unit.production_csid || !unit.production_secret) {
      throw new ZatcaHttpError('ZATCA_EGS_NOT_ACTIVE', 409);
    }
    const { data: claimed, error: claimError } = await client.rpc('claim_zatca_submission', { p_log_id: log.id });
    if (claimError) throw claimError;
    if (!claimed) return jsonResponse({ ...metadata(log), code: 'SUBMISSION_IN_PROGRESS_OR_UNKNOWN', message: 'طلب سابق قيد التنفيذ أو بنتيجة غير مؤكدة. لا تعِد الإرسال قبل مطابقة النتيجة.' }, 202);
    let result = null;
    let status = 'pending';
    let errorMessage = 'SUBMISSION_OUTCOME_UNKNOWN';
    try {
      const response = await fetchApi(`${FATOORA_URLS[unit.environment]}/invoices/${log.submission_type}/single`, {
        method: 'POST', headers: {
          Accept: 'application/json', 'Accept-Version': 'V2', 'Content-Type': 'application/json',
          Authorization: `Basic ${btoa(`${unit.production_csid}:${unit.production_secret}`)}`,
          ...(log.submission_type === 'clearance' ? { 'Clearance-Status': '1' } : {})
        },
        body: JSON.stringify({ invoiceHash: log.invoice_hash, uuid: log.uuid, invoice: base64Utf8(log.signed_xml) }),
        redirect: 'error', signal: AbortSignal.timeout(20000)
      });
      result = await response.json();
      status = classifyZatcaResponse(log.submission_type, result, response.status);
      errorMessage = status === 'pending' ? 'SUBMISSION_OUTCOME_UNKNOWN' : status === 'rejected'
        ? safeZatcaMessage(result, [unit.production_csid, unit.production_secret]) : null;
    } catch {
      console.error('ZATCA submit: SUBMISSION_OUTCOME_UNKNOWN');
    }
    const { error: saveError } = await client.from('zatca_invoice_logs')
      .update({ status, zatca_response: result, error_message: errorMessage }).eq('id', log.id);
    if (saveError) throw saveError;
    return jsonResponse({ ...metadata({ ...log, status }), ...(errorMessage ? { code: status === 'pending' ? 'SUBMISSION_OUTCOME_UNKNOWN' : 'ZATCA_REJECTED', message: errorMessage } : {}) }, status === 'pending' ? 202 : 200);
  } catch (error) {
    return errorResponse(error, 'submit');
  }
}
