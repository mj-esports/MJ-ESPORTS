// Supabase Edge Function: verify-famgateway-payment
// Server-side verification of FamGateway payments for tournament entry fees

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { enforceRateLimit, buildRateLimitResponse } from '../_shared/rateLimit.ts'
import {
  extractFamGatewayFields,
  extractFamGatewayStatus,
  getFamGatewaySettlementReference,
  isFamGatewaySuccessfulStatus,
} from '../_shared/famgateway-payment.mjs'

const FAMGATEWAY_EXPIRED_STATUSES = new Set(['EXPIRED'])
const FAMGATEWAY_FAILED_STATUSES = new Set(['FAILED', 'CANCELLED'])
const GATEWAY_FETCH_TIMEOUT_MS = 4000
const PENDING_BANK_CONFIRMATION_MESSAGE =
  'Bank confirmation is still in progress. Please wait a few seconds and check again.'

// Explicitly protected historical test payments: MUST NOT be auto-refunded, consumed, or modified
const PROTECTED_TEST_ORDERS = new Set(['fg_ICKBHUB9', 'fg_KFDWBO2J'])

function logStructuredVerifyEvent(
  level: 'warn' | 'error',
  payload: {
    error_code: string
    message: string
    details?: unknown
    order_id?: string | null
    payment_id?: string | null
  }
) {
  const safePayload = {
    error_code: payload.error_code,
    message: payload.message,
    details: payload.details ?? null,
    order_id: payload.order_id ?? null,
    payment_id: payload.payment_id ?? null,
  }
  if (level === 'error') {
    console.error('[verify-famgateway-payment]', JSON.stringify(safePayload))
  } else {
    console.warn('[verify-famgateway-payment]', JSON.stringify(safePayload))
  }
}

function buildPendingConfirmationResponse(headers: Record<string, string>) {
  return new Response(
    JSON.stringify({
      success: false,
      status: 'PENDING',
      message: PENDING_BANK_CONFIRMATION_MESSAGE,
    }),
    { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
  )
}

function parseTournamentDeadline(startDateStr?: string | null, startTimeStr?: string | null): Date | null {
  if (!startDateStr || typeof startDateStr !== 'string') return null
  const trimmedDate = startDateStr.trim()
  if (!trimmedDate) return null

  if (trimmedDate.includes('T') || trimmedDate.includes('Z')) {
    const d = new Date(trimmedDate)
    return isNaN(d.getTime()) ? null : d
  }

  const dateMatch = trimmedDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (!dateMatch) {
    const fallbackDate = new Date(trimmedDate)
    return isNaN(fallbackDate.getTime()) ? null : fallbackDate
  }

  const [, yearStr, monthStr, dayStr] = dateMatch
  const year = yearStr
  const month = monthStr.padStart(2, '0')
  const day = dayStr.padStart(2, '0')

  let hours = 23
  let minutes = 59
  let seconds = 59

  if (startTimeStr && typeof startTimeStr === 'string' && startTimeStr.trim()) {
    const rawTime = startTimeStr.trim().toUpperCase()
    const isPm = rawTime.includes('PM')
    const isAm = rawTime.includes('AM')

    const timeMatch = rawTime.match(/(\d{1,2}):(\d{2})/)
    if (timeMatch) {
      let parsedHours = parseInt(timeMatch[1], 10)
      const parsedMinutes = parseInt(timeMatch[2], 10)

      if (isPm || isAm) {
        if (isPm && parsedHours < 12) parsedHours += 12
        if (isAm && parsedHours === 12) parsedHours = 0
      }

      if (!isNaN(parsedHours) && parsedHours >= 0 && parsedHours <= 23) {
        hours = parsedHours
      }
      if (!isNaN(parsedMinutes) && parsedMinutes >= 0 && parsedMinutes <= 59) {
        minutes = parsedMinutes
        seconds = 0
      }
    }
  }

  const hoursStr = String(hours).padStart(2, '0')
  const minutesStr = String(minutes).padStart(2, '0')
  const secondsStr = String(seconds).padStart(2, '0')

  const istIsoString = `${year}-${month}-${day}T${hoursStr}:${minutesStr}:${secondsStr}+05:30`
  const parsedDate = new Date(istIsoString)
  return isNaN(parsedDate.getTime()) ? null : parsedDate
}

function isTournamentDeadlinePassed(startDateStr?: string | null, startTimeStr?: string | null): boolean {
  const deadline = parseTournamentDeadline(startDateStr, startTimeStr)
  if (!deadline) return false
  return deadline.getTime() < Date.now()
}

interface TournamentRegistrationStatus {
  id?: string
  status?: string | null
  registration_end?: string | null
  start_date?: string | null
  start_time?: string | null
}

interface GatewayCaptureInfo {
  capturedAt: Date | null
  isTrusted: boolean
  raw: string | number | null
}

function parseGatewayCaptureTime(payload: any, verifyData?: any): GatewayCaptureInfo {
  const pData = (typeof payload?.data === 'object' && payload?.data !== null) ? payload.data : {}
  const vData = (typeof verifyData?.data === 'object' && verifyData?.data !== null) ? verifyData.data : (typeof verifyData === 'object' && verifyData !== null ? verifyData : {})

  const rawCandidate =
    vData?.captured_at ??
    vData?.paid_at ??
    vData?.payment_time ??
    vData?.txn_time ??
    vData?.timestamp ??
    pData?.captured_at ??
    pData?.paid_at ??
    pData?.payment_time ??
    pData?.timestamp ??
    payload?.captured_at ??
    payload?.paid_at ??
    payload?.payment_time ??
    payload?.timestamp ??
    null

  if (rawCandidate === null || rawCandidate === undefined || rawCandidate === '') {
    return { capturedAt: null, isTrusted: false, raw: null }
  }

  let parsedDate: Date | null = null

  // 1. Numeric timestamp (Unix epoch in seconds or milliseconds)
  if (typeof rawCandidate === 'number' || (typeof rawCandidate === 'string' && /^\d+$/.test(rawCandidate.trim()))) {
    const num = typeof rawCandidate === 'number' ? rawCandidate : parseInt(rawCandidate.trim(), 10)
    if (!isNaN(num) && num > 0) {
      const ms = num < 10000000000 ? num * 1000 : num
      const d = new Date(ms)
      if (!isNaN(d.getTime())) {
        parsedDate = d
      }
    }
  }

  // 2. String timestamp (ISO, DD-MM-YYYY HH:mm:ss, or YYYY-MM-DD HH:mm:ss in IST)
  if (!parsedDate && typeof rawCandidate === 'string') {
    const trimmed = rawCandidate.trim()
    if (trimmed.includes('T') || trimmed.includes('Z')) {
      const candidate = new Date(trimmed)
      if (!isNaN(candidate.getTime())) parsedDate = candidate
    }

    if (!parsedDate) {
      const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
      const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)

      if (ymdMatch) {
        const [, y, m, d, hh = '00', mm = '00', ss = '00'] = ymdMatch
        const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}+05:30`
        const candidate = new Date(iso)
        if (!isNaN(candidate.getTime())) parsedDate = candidate
      } else if (dmyMatch) {
        const [, d, m, y, hh = '00', mm = '00', ss = '00'] = dmyMatch
        const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}+05:30`
        const candidate = new Date(iso)
        if (!isNaN(candidate.getTime())) parsedDate = candidate
      } else {
        const candidate = new Date(trimmed)
        if (!isNaN(candidate.getTime())) parsedDate = candidate
      }
    }
  }

  if (!parsedDate) {
    return { capturedAt: null, isTrusted: false, raw: rawCandidate }
  }

  // Trust / Sanity Verification:
  // - Cannot be in future beyond clock skew tolerance (5 mins)
  const now = Date.now()
  if (parsedDate.getTime() > now + 5 * 60 * 1000) {
    return { capturedAt: null, isTrusted: false, raw: rawCandidate }
  }

  // - Cannot be before 2024
  if (parsedDate.getFullYear() < 2024) {
    return { capturedAt: null, isTrusted: false, raw: rawCandidate }
  }

  return { capturedAt: parsedDate, isTrusted: true, raw: rawCandidate }
}

function isTournamentRegistrationClosed(
  tourney?: TournamentRegistrationStatus | null,
  referenceTime?: Date | null
): boolean {
  if (!tourney) return false

  const evalTime = referenceTime ? referenceTime.getTime() : Date.now()

  // 1. Authoritative lifecycle status check (matches frontend TournamentContext & SQL rules)
  if (tourney.status && typeof tourney.status === 'string') {
    const normStatus = tourney.status.trim().toLowerCase()
    if (normStatus !== 'registration open') {
      return true
    }
  }

  // 2. Dedicated registration deadline timestamp check (if configured in schema)
  if (tourney.registration_end && typeof tourney.registration_end === 'string') {
    const regEnd = new Date(tourney.registration_end.trim())
    if (!isNaN(regEnd.getTime()) && evalTime >= regEnd.getTime()) {
      return true
    }
  }

  // 3. Match kickoff fallback check (IST parse)
  if (tourney.start_date && typeof tourney.start_date === 'string') {
    const deadline = parseTournamentDeadline(tourney.start_date, tourney.start_time)
    if (deadline && evalTime >= deadline.getTime()) {
      return true
    }
  }

  return false
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim()
    const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim()
    const supabaseServiceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim()
    const famgatewayApiKey = (Deno.env.get('FAMGATEWAY_API_KEY') || '').trim()
    const famgatewayApiUrl = (Deno.env.get('FAMGATEWAY_API_URL') || 'https://famgateway.in/api').trim()

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      logStructuredVerifyEvent('error', {
        error_code: 'SUPABASE_CONFIG_INVALID',
        message: 'Required Supabase runtime environment variables are missing.',
      })
      return new Response(
        JSON.stringify({
          error: 'Payment verification service configuration is incomplete. Please contact support.',
          error_code: 'SUPABASE_CONFIG_INVALID',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 1. Parse and validate request payload before issuing concurrent network calls
    let body: any
    try {
      body = await req.json()
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON request payload' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { order_id, tournament_id } = body || {}

    if (!order_id || !tournament_id) {
      return new Response(
        JSON.stringify({ error: 'order_id and tournament_id are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const cleanOrderId = String(order_id).trim()
    const cleanTournamentId = String(tournament_id).trim()

    // Reject mock order identifiers as invalid/unverifiable payment references
    if (!cleanOrderId || !cleanTournamentId || cleanOrderId.startsWith('ORD_MOCK_') || /^TEST[-_]/i.test(cleanOrderId)) {
      return new Response(
        JSON.stringify({
          error: 'Invalid order reference: mock orders cannot be verified.',
          error_code: 'INVALID_ORDER_ID',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 2. Parallelize caller JWT authentication and DB-first payment row lookup
    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    const [
      { data: { user }, error: authError },
      { data: paymentRecord, error: fetchError },
    ] = await Promise.all([
      supabaseClient.auth.getUser(),
      supabaseAdmin
        .from('tournament_payments')
        .select('*')
        .eq('provider_order_id', cleanOrderId)
        .eq('tournament_id', cleanTournamentId)
        .maybeSingle(),
    ])

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: invalid or expired session' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const rateCheck = await enforceRateLimit(
      supabaseAdmin,
      `verify-famgateway-payment:user:${user.id}`,
      15,
      60
    )
    if (!rateCheck.allowed) {
      return buildRateLimitResponse(
        rateCheck.retryAfterSeconds,
        corsHeaders,
        'Too many payment verification attempts. Please wait a few seconds before checking again.'
      )
    }

    // Strict auth check FIRST before exposing any payment record outcome
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: invalid or expired session' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 3. Enforce ownership (user_id === user.id), tournament scope, and order ID match in memory
    if (
      fetchError ||
      !paymentRecord ||
      paymentRecord.user_id !== user.id ||
      String(paymentRecord.tournament_id) !== cleanTournamentId ||
      paymentRecord.provider_order_id !== cleanOrderId
    ) {
      return new Response(
        JSON.stringify({ error: 'Payment order record not found for this tournament and user' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 4. DB-first fast path & idempotency guards (short-circuits before calling FamGateway)
    if (paymentRecord.status === 'CONSUMED' && paymentRecord.registration_id) {
      const { data: existingRegistration } = await supabaseAdmin
        .from('tournament_registrations')
        .select('id, tournament_id, team_name, captain_name, free_fire_uid, captain_phone, email, mode, teammates, teammate_igns, status, payment_status, payment_id, transaction_id, registered_at')
        .eq('id', paymentRecord.registration_id)
        .eq('tournament_id', cleanTournamentId)
        .maybeSingle()

      return new Response(
        JSON.stringify({
          success: true,
          status: 'CONSUMED',
          already_consumed: true,
          registration_id: paymentRecord.registration_id,
          teamRecord: existingRegistration || null,
          payment_id: paymentRecord.id,
          order_id: paymentRecord.provider_order_id,
          utr: paymentRecord.metadata?.verified_utr || paymentRecord.metadata?.bank_utr || null,
          provider_payment_id: paymentRecord.provider_payment_id,
          payment_reference: paymentRecord.provider_payment_id,
          amount: paymentRecord.amount,
          currency: paymentRecord.currency || 'INR',
          message: 'Payment has already been confirmed and consumed for registration.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (paymentRecord.status === 'VERIFIED' || paymentRecord.status === 'CONSUMED') {
      // Historical test payments protection: Preserve in VERIFIED state for operator review
      if (PROTECTED_TEST_ORDERS.has(cleanOrderId) || PROTECTED_TEST_ORDERS.has(paymentRecord.provider_order_id)) {
        return new Response(
          JSON.stringify({
            success: true,
            status: 'VERIFIED',
            payment_id: paymentRecord.id,
            order_id: paymentRecord.provider_order_id,
            utr: paymentRecord.metadata?.bank_utr || null,
            provider_payment_id: paymentRecord.provider_payment_id,
            payment_reference: paymentRecord.provider_payment_id,
            amount: paymentRecord.amount,
            currency: paymentRecord.currency,
            message: 'Historical test payment preserved in VERIFIED state for operator review.',
            protected_historical_payment: true,
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const { data: tourney } = await supabaseAdmin
        .from('tournaments')
        .select('id, status, registration_end, start_date, start_time')
        .eq('id', paymentRecord.tournament_id)
        .maybeSingle()

      const captureInfo = parseGatewayCaptureTime(paymentRecord.metadata)
      const captureTimeIso = captureInfo.capturedAt ? captureInfo.capturedAt.toISOString() : null

      const isClosedAtPayment = isTournamentRegistrationClosed(
        tourney,
        captureInfo.isTrusted ? captureInfo.capturedAt : null
      )

      if (isClosedAtPayment) {
        console.log(`[verify-famgateway-payment] Payment ${paymentRecord.id} verified but captured after deadline. Preserving in VERIFIED state for admin review/refund.`)
        await supabaseAdmin
          .from('tournament_payments')
          .update({
            metadata: {
              ...(paymentRecord.metadata || {}),
              flagged_for_review: true,
              review_reason: 'CAPTURED_AFTER_DEADLINE',
              review_status: 'PENDING_ADMIN_REVIEW',
              deadline_details: {
                registration_end: tourney?.registration_end || null,
                captured_at: captureTimeIso,
                capture_time_trusted: captureInfo.isTrusted,
                evaluated_at: new Date().toISOString(),
              },
            },
            updated_at: new Date().toISOString(),
          })
          .eq('id', paymentRecord.id)

        return new Response(
          JSON.stringify({
            success: true,
            status: 'VERIFIED',
            flagged_for_review: true,
            review_reason: 'CAPTURED_AFTER_DEADLINE',
            payment_id: paymentRecord.id,
            order_id: paymentRecord.provider_order_id,
            utr: paymentRecord.metadata?.bank_utr || null,
            provider_payment_id: paymentRecord.provider_payment_id,
            payment_reference: paymentRecord.provider_payment_id,
            amount: paymentRecord.amount,
            currency: paymentRecord.currency,
            message: 'Payment verified. Because payment was captured after the registration deadline, registration could not be completed automatically. Your payment has been preserved in verified status for administrative review and refund.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // If already VERIFIED, attempt headless registration recovery if not consumed yet
      const { data: recoveryRes, error: recoveryErr } = await supabaseAdmin.rpc(
        'recover_tournament_registration_from_payment',
        { p_payment_id: paymentRecord.id }
      )

      if (recoveryErr) {
        logStructuredVerifyEvent('warn', {
          error_code: recoveryErr.code || 'RECOVERY_RPC_ERROR',
          message: recoveryErr.message || 'Registration recovery RPC returned an error',
          details: recoveryErr.details || recoveryErr.hint || null,
          order_id: cleanOrderId,
          payment_id: paymentRecord.id,
        })
      }

      if (recoveryRes?.recovered || recoveryRes?.status === 'CONSUMED') {
        return new Response(
          JSON.stringify({
            success: true,
            status: 'CONSUMED',
            already_consumed: true,
            registration_id: recoveryRes.registration_id,
            teamRecord: recoveryRes.teamRecord,
            payment_id: paymentRecord.id,
            order_id: paymentRecord.provider_order_id,
            utr: paymentRecord.metadata?.bank_utr || null,
            provider_payment_id: paymentRecord.provider_payment_id,
            payment_reference: paymentRecord.provider_payment_id,
            amount: paymentRecord.amount,
            currency: paymentRecord.currency,
            message: 'Payment confirmed and tournament registration completed.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: 'VERIFIED',
          payment_id: paymentRecord.id,
          order_id: paymentRecord.provider_order_id,
          utr: paymentRecord.metadata?.bank_utr || null,
          provider_payment_id: paymentRecord.provider_payment_id,
          payment_reference: paymentRecord.provider_payment_id,
          amount: paymentRecord.amount,
          currency: paymentRecord.currency,
          message: 'Payment already verified.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (paymentRecord.status === 'REFUNDED') {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'REFUNDED',
          already_refunded: true,
          payment_id: paymentRecord.id,
          order_id: paymentRecord.provider_order_id,
          utr: paymentRecord.metadata?.bank_utr || null,
          provider_payment_id: paymentRecord.provider_payment_id,
          payment_reference: paymentRecord.provider_payment_id,
          amount: paymentRecord.amount,
          currency: paymentRecord.currency,
          message: 'Payment was refunded to user wallet balance.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Notice: If paymentRecord.status === 'FAILED', we do NOT abort immediately.
    // We proceed to query FamGateway to verify whether the bank captured the payment late.
    if (paymentRecord.status === 'FAILED') {
      console.log(`[verify-famgateway-payment] Order ${cleanOrderId} is locally marked FAILED. Querying FamGateway for late capture confirmation...`)
    }

    // Fail-closed gateway credential check right before external FamGateway API verification
    if (!famgatewayApiKey) {
      console.error('[verify-famgateway-payment] FAMGATEWAY_API_KEY is not configured in Supabase Edge Function Secrets')
      return new Response(
        JSON.stringify({
          error: 'Payment verification service is misconfigured. Please contact support.',
          error_code: 'GATEWAY_SECRET_NOT_CONFIGURED',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    try {
      const parsedApiUrl = new URL(famgatewayApiUrl)
      if (parsedApiUrl.protocol !== 'http:' && parsedApiUrl.protocol !== 'https:') {
        throw new Error('Invalid protocol')
      }
    } catch {
      console.error('[verify-famgateway-payment] FAMGATEWAY_API_URL is invalid:', famgatewayApiUrl)
      return new Response(
        JSON.stringify({
          error: 'Payment verification service configuration is invalid. Please contact support.',
          error_code: 'GATEWAY_CONFIG_INVALID',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5. Query FamGateway API v2: GET /api/verify-order.php?order_id={order_id}
    let isPaymentVerified = false
    let verifiedUtr: string | null = null
    let verifiedPaymentReference: string | null = null
    let gatewayStatus = 'pending'

    const verifyEndpoint = `${famgatewayApiUrl.replace(/\/+$/, '')}/verify-order.php?order_id=${encodeURIComponent(cleanOrderId)}`
    const verifyController = new AbortController()
    const verifyTimeoutId = setTimeout(() => verifyController.abort(), GATEWAY_FETCH_TIMEOUT_MS)

    let verifyRes: Response
    let rawVerifyText = ''
    try {
      verifyRes = await fetch(verifyEndpoint, {
        method: 'GET',
        headers: {
          'X-Api-Key': famgatewayApiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'MJ-Esports-Backend/1.0',
        },
        signal: verifyController.signal,
      })
      rawVerifyText = await verifyRes.text()
    } catch (fetchErr: any) {
      const isTimeout = fetchErr?.name === 'AbortError' || fetchErr?.name === 'TimeoutError'
      logStructuredVerifyEvent('warn', {
        error_code: isTimeout ? 'GATEWAY_TIMEOUT' : 'GATEWAY_FETCH_ERROR',
        message: isTimeout
          ? `FamGateway verify-order request timed out after ${GATEWAY_FETCH_TIMEOUT_MS}ms`
          : fetchErr?.message || 'Upstream FamGateway fetch failed',
        details: {
          error_name: fetchErr?.name || 'Error',
          timeout_ms: isTimeout ? GATEWAY_FETCH_TIMEOUT_MS : null,
        },
        order_id: cleanOrderId,
        payment_id: paymentRecord.id,
      })
      return buildPendingConfirmationResponse(corsHeaders)
    } finally {
      clearTimeout(verifyTimeoutId)
    }

    if (!verifyRes.ok) {
      logStructuredVerifyEvent('warn', {
        error_code: 'GATEWAY_HTTP_ERROR',
        message: `FamGateway verify-order returned HTTP ${verifyRes.status}`,
        details: {
          http_status: verifyRes.status,
          body_preview: rawVerifyText.replace(/\s+/g, ' ').trim().slice(0, 300),
        },
        order_id: cleanOrderId,
        payment_id: paymentRecord.id,
      })
      return buildPendingConfirmationResponse(corsHeaders)
    }

    let verifyData: any
    try {
      verifyData = rawVerifyText ? JSON.parse(rawVerifyText) : null
      if (!verifyData || typeof verifyData !== 'object' || Array.isArray(verifyData)) {
        throw new Error('Gateway response payload is not a JSON object')
      }
    } catch (parseErr: any) {
      logStructuredVerifyEvent('warn', {
        error_code: 'GATEWAY_NON_JSON_RESPONSE',
        message: parseErr?.message || 'Upstream FamGateway returned non-JSON payload',
        details: {
          http_status: verifyRes.status,
          body_preview: rawVerifyText.replace(/\s+/g, ' ').trim().slice(0, 300),
        },
        order_id: cleanOrderId,
        payment_id: paymentRecord.id,
      })
      return buildPendingConfirmationResponse(corsHeaders)
    }

    const gatewayFields = extractFamGatewayFields(verifyData)
    gatewayStatus = extractFamGatewayStatus(verifyData) || 'pending'

    if (gatewayFields.orderId && gatewayFields.orderId !== cleanOrderId) {
      logStructuredVerifyEvent('error', {
        error_code: 'ORDER_ID_MISMATCH',
        message: 'Provider response returned a mismatched order ID',
        details: { returned_order_id: gatewayFields.orderId },
        order_id: cleanOrderId,
        payment_id: paymentRecord.id,
      })
      return buildPendingConfirmationResponse(corsHeaders)
    }

    if (isFamGatewaySuccessfulStatus(gatewayStatus)) {
      const rawGatewayAmount = gatewayFields.amount

      // 1. Reject missing, empty, or undefined amounts
      if (rawGatewayAmount === undefined || rawGatewayAmount === null || rawGatewayAmount === '') {
        return new Response(
          JSON.stringify({
            error: 'Payment gateway returned missing or empty payment amount',
            error_code: 'INVALID_AMOUNT',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const verifiedAmount = Number(rawGatewayAmount)
      const expectedAmount = Number(paymentRecord.amount)

      // 2. Reject malformed, non-finite, NaN, or non-positive amounts
      if (!Number.isFinite(verifiedAmount) || isNaN(verifiedAmount) || verifiedAmount <= 0) {
        return new Response(
          JSON.stringify({
            error: 'Payment gateway returned malformed or non-finite payment amount',
            error_code: 'INVALID_AMOUNT',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // 3. Enforce exact monetary equality in integer paise to eliminate floating-point precision error
      const verifiedPaise = Math.round(verifiedAmount * 100)
      const expectedPaise = Math.round(expectedAmount * 100)

      // Reject both underpayment and overpayment
      if (verifiedPaise !== expectedPaise) {
        const isUnderpayment = verifiedPaise < expectedPaise
        return new Response(
          JSON.stringify({
            error: isUnderpayment
              ? `Paid amount (â‚¹${verifiedAmount.toFixed(2)}) is less than required fee (â‚¹${expectedAmount.toFixed(2)})`
              : `Paid amount (â‚¹${verifiedAmount.toFixed(2)}) exceeds required fee (â‚¹${expectedAmount.toFixed(2)})`,
            error_code: 'AMOUNT_MISMATCH',
            expected_amount: expectedAmount,
            verified_amount: verifiedAmount,
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // 4. Validate currency consistency (preserves INR constraint)
      const gatewayCurrency = gatewayFields.currency || 'INR'
      const expectedCurrency = String(paymentRecord.currency || 'INR').trim().toUpperCase()
      if (gatewayCurrency !== expectedCurrency) {
        return new Response(
          JSON.stringify({
            error: `Payment currency mismatch: expected ${expectedCurrency}, received ${gatewayCurrency}`,
            error_code: 'CURRENCY_MISMATCH',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const paymentReference = getFamGatewaySettlementReference(gatewayFields)
      if (!paymentReference) {
        console.warn(`[verify-famgateway-payment] Captured status for ${cleanOrderId} has no provider payment ID, transaction ID, or UTR; keeping payment pending.`)
        return new Response(
          JSON.stringify({ success: false, status: 'PENDING', error_code: 'MISSING_PAYMENT_REFERENCE', message: 'Payment confirmation is delayed. We are checking again; do not pay twice.' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      isPaymentVerified = true
      verifiedUtr = gatewayFields.utr
      verifiedPaymentReference = paymentReference
    } else if (FAMGATEWAY_EXPIRED_STATUSES.has(gatewayStatus)) {
      await supabaseAdmin
        .from('tournament_payments')
        .update({ status: 'FAILED', updated_at: new Date().toISOString() })
        .eq('id', paymentRecord.id)

      return new Response(
        JSON.stringify({
          success: false,
          status: 'EXPIRED',
          error: 'Payment session has expired. Please initiate a new registration.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else if (FAMGATEWAY_FAILED_STATUSES.has(gatewayStatus)) {
      await supabaseAdmin
        .from('tournament_payments')
        .update({ status: 'FAILED', updated_at: new Date().toISOString() })
        .eq('id', paymentRecord.id)

      return new Response(
        JSON.stringify({
          success: false,
          status: 'FAILED',
          error: 'Payment failed or was declined by the bank/provider.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!isPaymentVerified) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'PENDING',
          message: 'Payment is pending. Please complete the transfer in your UPI app.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 6. Settle payment atomically via verify_and_settle_tournament_payment RPC (Fix SEC-8K-01)
    // Enforces global UTR registration in public.payment_settlements, locks payment row FOR UPDATE,
    // and synchronizes public.payment_orders to prevent cross-order and cross-category replay.
    const captureInfo = parseGatewayCaptureTime(verifyData)
    const captureTimeIso = captureInfo.capturedAt ? captureInfo.capturedAt.toISOString() : null

    const { data: settleResult, error: settleRpcError } = await supabaseAdmin.rpc(
      'verify_and_settle_tournament_payment',
      {
        p_payment_id: paymentRecord.id,
        p_provider_order_id: cleanOrderId,
        p_provider_payment_id: verifiedPaymentReference,
        p_amount: paymentRecord.amount,
        p_currency: paymentRecord.currency || 'INR',
        p_metadata: {
          source: 'verify-famgateway-payment',
          gateway_status: gatewayStatus,
          verified_utr: verifiedUtr,
          provider_payment_reference: verifiedPaymentReference,
          gateway_payment_id: extractFamGatewayFields(verifyData).gatewayPaymentId,
          gateway_transaction_id: extractFamGatewayFields(verifyData).transactionId,
          captured_at: captureTimeIso,
          capture_time_trusted: captureInfo.isTrusted,
          raw_capture_time: captureInfo.raw,
        },
      }
    )

    if (settleRpcError) {
      logStructuredVerifyEvent('error', {
        error_code: settleRpcError.code || 'DATABASE_SETTLEMENT_ERROR',
        message: settleRpcError.message || 'Failed to execute verify_and_settle_tournament_payment RPC',
        details: {
          pg_details: settleRpcError.details || null,
          hint: settleRpcError.hint || null,
        },
        order_id: cleanOrderId,
        payment_id: paymentRecord.id,
      })
      return new Response(
        JSON.stringify({
          error: 'Failed to record tournament payment settlement in database',
          error_code: 'DATABASE_SETTLEMENT_ERROR',
          details: settleRpcError.message,
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!settleResult || !settleResult.success) {
      console.warn('[verify-famgateway-payment Settle Rejected]:', settleResult)
      const errorCode = settleResult?.error_code || 'SETTLEMENT_FAILED'
      const status = errorCode === 'PAYMENT_ALREADY_USED' ? 409 : 400
      return new Response(
        JSON.stringify({
          error: settleResult?.message || 'Payment settlement failed',
          error_code: errorCode,
        }),
        { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 7. Tournament Registration Deadline & Status Protection (Safe Handling for Post-Deadline Captures):
    // If payment was captured after registration closed or deadline passed:
    // DO NOT create an invalid registration; preserve the captured-payment in VERIFIED state and flag for review.
    // Zero automatic refunds are issued.
    const { data: tourney } = await supabaseAdmin
      .from('tournaments')
      .select('id, status, registration_end, start_date, start_time')
      .eq('id', paymentRecord.tournament_id)
      .maybeSingle()

    const isClosedAtPayment = !PROTECTED_TEST_ORDERS.has(cleanOrderId) && isTournamentRegistrationClosed(
      tourney,
      captureInfo.isTrusted ? captureInfo.capturedAt : null
    )

    if (isClosedAtPayment) {
      console.log(`[verify-famgateway-payment] Tournament ${paymentRecord.tournament_id} registration was closed at payment capture time. Preserving in VERIFIED state for administrator review/refund.`)
      await supabaseAdmin
        .from('tournament_payments')
        .update({
          metadata: {
            ...(paymentRecord.metadata || {}),
            flagged_for_review: true,
            review_reason: 'CAPTURED_AFTER_DEADLINE',
            review_status: 'PENDING_ADMIN_REVIEW',
            deadline_details: {
              registration_end: tourney?.registration_end || null,
              captured_at: captureTimeIso,
              capture_time_trusted: captureInfo.isTrusted,
              evaluated_at: new Date().toISOString(),
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', settleResult.payment_id || paymentRecord.id)

      return new Response(
        JSON.stringify({
          success: true,
          status: 'VERIFIED',
          flagged_for_review: true,
          review_reason: 'CAPTURED_AFTER_DEADLINE',
          payment_id: settleResult.payment_id || paymentRecord.id,
          order_id: settleResult.order_id || cleanOrderId,
          utr: verifiedUtr,
          provider_payment_id: verifiedPaymentReference,
          payment_reference: verifiedPaymentReference,
          amount: settleResult.amount || paymentRecord.amount,
          currency: settleResult.currency || paymentRecord.currency,
          message: 'Payment verified. Because payment was captured after the registration deadline, registration could not be completed automatically. Your payment has been preserved in verified status for administrative review and refund.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if match has already started physically
    const matchStart = parseTournamentDeadline(tourney?.start_date, tourney?.start_time)
    const isMatchStarted = matchStart ? Date.now() >= matchStart.getTime() : false

    if (isMatchStarted || tourney?.status === 'Live' || tourney?.status === 'Completed') {
      console.log(`[verify-famgateway-payment] Payment captured on time, but tournament match has already started. Preserving in VERIFIED state for operator review.`)
      await supabaseAdmin
        .from('tournament_payments')
        .update({
          metadata: {
            ...(paymentRecord.metadata || {}),
            flagged_for_review: true,
            review_reason: 'TOURNAMENT_STARTED_BEFORE_DELIVERY',
            review_status: 'PENDING_ADMIN_REVIEW',
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', settleResult.payment_id || paymentRecord.id)

      return new Response(
        JSON.stringify({
          success: true,
          status: 'VERIFIED',
          flagged_for_review: true,
          review_reason: 'TOURNAMENT_STARTED_BEFORE_DELIVERY',
          payment_id: settleResult.payment_id || paymentRecord.id,
          order_id: settleResult.order_id || cleanOrderId,
          utr: verifiedUtr,
          provider_payment_id: verifiedPaymentReference,
          payment_reference: verifiedPaymentReference,
          amount: settleResult.amount || paymentRecord.amount,
          currency: settleResult.currency || paymentRecord.currency,
          message: 'Payment verified. However, tournament match has already started. Your entry fee has been preserved in verified status for administrative review.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 8. Automatic Headless Registration Recovery:
    // Atomically convert verified payment into tournament slot registration using stored registration_data
    const { data: recoveryRes, error: recoveryErr } = await supabaseAdmin.rpc(
      'recover_tournament_registration_from_payment',
      { p_payment_id: settleResult.payment_id || paymentRecord.id }
    )

    if (recoveryErr) {
      logStructuredVerifyEvent('warn', {
        error_code: recoveryErr.code || 'RECOVERY_RPC_ERROR',
        message: recoveryErr.message || 'Headless registration recovery RPC returned an error',
        details: recoveryErr.details || recoveryErr.hint || null,
        order_id: cleanOrderId,
        payment_id: settleResult.payment_id || paymentRecord.id,
      })
    }

    if (recoveryRes?.recovered || recoveryRes?.status === 'CONSUMED') {
      return new Response(
        JSON.stringify({
          success: true,
          status: 'CONSUMED',
          already_consumed: true,
          registration_id: recoveryRes.registration_id,
          teamRecord: recoveryRes.teamRecord,
          payment_id: settleResult.payment_id || paymentRecord.id,
          order_id: settleResult.order_id || cleanOrderId,
          utr: verifiedUtr,
          provider_payment_id: verifiedPaymentReference,
          payment_reference: verifiedPaymentReference,
          amount: settleResult.amount || paymentRecord.amount,
          currency: settleResult.currency || paymentRecord.currency,
          message: 'Payment verified and tournament slot confirmed!',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({
        success: true,
        payment_id: settleResult.payment_id || paymentRecord.id,
        order_id: settleResult.order_id || cleanOrderId,
        utr: verifiedUtr,
        provider_payment_id: verifiedPaymentReference,
        payment_reference: verifiedPaymentReference,
        status: settleResult.status || 'VERIFIED',
        amount: settleResult.amount || paymentRecord.amount,
        currency: settleResult.currency || paymentRecord.currency,
        already_settled: Boolean(settleResult.already_settled),
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    logStructuredVerifyEvent('error', {
      error_code: err?.code || 'UNHANDLED_VERIFICATION_ERROR',
      message: err?.message || 'Internal server error',
      details: err?.details || err?.name || null,
    })
    return new Response(
      JSON.stringify({
        error: 'Unable to verify payment status right now. Please try again in a few seconds.',
        error_code: err?.code || 'UNHANDLED_VERIFICATION_ERROR',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})


