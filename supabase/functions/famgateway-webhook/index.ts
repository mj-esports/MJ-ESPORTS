// Supabase Edge Function: famgateway-webhook
// Authoritative server-to-server webhook listener for FamGateway payment clearance & headless recovery (Phase 8J Remediated)

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  extractFamGatewayFields,
  extractFamGatewayStatus,
  getFamGatewaySettlementReference,
  isFamGatewaySuccessfulStatus,
  normalizeFamGatewayStatus,
} from '../_shared/famgateway-payment.mjs'

// Explicitly protected historical test payments: MUST NOT be auto-refunded, consumed, or modified
const PROTECTED_TEST_ORDERS = new Set(['fg_ICKBHUB9', 'fg_KFDWBO2J'])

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
  const now = Date.now()
  if (parsedDate.getTime() > now + 5 * 60 * 1000) {
    return { capturedAt: null, isTrusted: false, raw: rawCandidate }
  }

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

/**
 * Constant-time string comparison to prevent timing attacks.
 */
function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let mismatch = 0
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return mismatch === 0
}

/**
 * Computes HMAC-SHA256 over the raw UTF-8 request body using FamGateway API Key.
 */
async function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  apiKey: string
): Promise<boolean> {
  if (!apiKey || !signature || !rawBody) return false
  try {
    const encoder = new TextEncoder()
    const keyData = encoder.encode(apiKey.trim())
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const signatureBuffer = await crypto.subtle.sign(
      'HMAC',
      cryptoKey,
      encoder.encode(rawBody)
    )
    const hashArray = Array.from(new Uint8Array(signatureBuffer))
    const generatedHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').toLowerCase()
    const providedHex = signature.trim().toLowerCase()

    return constantTimeCompare(generatedHex, providedHex)
  } catch (err) {
    console.error('[verifyWebhookSignature Exception]:', err)
    return false
  }
}

serve(async (req: Request) => {
  try {
    // 1. Only allow POST requests for webhooks
    if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // 2. Read raw request body before JSON parsing
    let rawBody: string
    try {
      rawBody = await req.text()
    } catch (err) {
      console.error('[famgateway-webhook] Failed to read raw body:', err)
      return new Response(JSON.stringify({ error: 'Failed to read request body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // 3. Read FAMGATEWAY_API_KEY and fail closed immediately if missing
    const apiKey = (Deno.env.get('FAMGATEWAY_API_KEY') || '').trim()
    if (!apiKey) {
      console.error('[famgateway-webhook] FAMGATEWAY_API_KEY is not configured in Supabase Edge Function Secrets')
      return new Response(
        JSON.stringify({ error: 'Webhook processing misconfigured (secret missing)' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )
    }

    // 4. Extract signature header and reject missing signature with HTTP 400
    const signature =
      req.headers.get('x-famgateway-signature') ||
      req.headers.get('X-FamGateway-Signature') ||
      req.headers.get('x-signature')

    if (!signature) {
      console.warn('[famgateway-webhook] Missing signature header')
      return new Response(JSON.stringify({ error: 'Missing X-FamGateway-Signature header' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // 5. Verify HMAC-SHA256 signature against raw request body (reject invalid with HTTP 401)
    const isValidSignature = await verifyWebhookSignature(rawBody, signature, apiKey)
    if (!isValidSignature) {
      console.warn('[famgateway-webhook] Cryptographic signature verification failed')
      return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // 6. Parse JSON payload only after verified signature
    let eventPayload: any
    try {
      eventPayload = JSON.parse(rawBody)
    } catch (err) {
      console.error('[famgateway-webhook] Invalid JSON payload:', err)
      return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const gatewayFields = extractFamGatewayFields(eventPayload)
    const orderId = String(eventPayload?.order_id || gatewayFields.orderId || '').trim()
    if (!orderId) {
      return new Response(JSON.stringify({ error: 'Missing order_id in webhook payload' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Detect synthetic test events
    const isTestEvent = Boolean(
      eventPayload?.test === true ||
      eventPayload?.is_test === true ||
      eventPayload?.mode === 'test' ||
      String(eventPayload?.event || '').toLowerCase().includes('test') ||
      orderId.toUpperCase().startsWith('TEST-') ||
      orderId.toUpperCase().startsWith('TEST_') ||
      /^TEST[-_]/i.test(orderId)
    )

    // Blocker 4: Keep Bank UTR and Gateway Transaction ID strictly separate in every reconciliation path!
    // Never silently use order_id as a UTR.
    const rawBankUtr = gatewayFields.utr || ''
    const rawGatewayTxnId = gatewayFields.transactionId || ''
    const legacyPayloadData = (typeof eventPayload?.data === 'object' && eventPayload?.data !== null) ? eventPayload.data : {}
    const legacyBankUtr = String(eventPayload?.utr || legacyPayloadData?.utr || eventPayload?.bank_rrn || legacyPayloadData?.bank_rrn || '').trim()
    const legacyGatewayTxnId = String(eventPayload?.transaction_id || legacyPayloadData?.transaction_id || '').trim()
    const legacyPaymentReference = legacyBankUtr || legacyGatewayTxnId || null

    const isStandard12DigitUtr = /^\d{12}$/.test(rawBankUtr)
    const isUtrFormatValid = rawBankUtr.length > 0 && /^[A-Za-z0-9]{6,35}$/.test(rawBankUtr)
    const bankUtr = isUtrFormatValid ? rawBankUtr : null
    const gatewayTxnId = rawGatewayTxnId.length > 0 ? rawGatewayTxnId : null

    // Determine authoritative payment identifier without conflating or silent substitution
    let providerPaymentId: string | null = null
    let paymentReferenceSource: string

    if (getFamGatewaySettlementReference(gatewayFields)) {
      providerPaymentId = getFamGatewaySettlementReference(gatewayFields)
      if (bankUtr) {
        paymentReferenceSource = isStandard12DigitUtr ? 'BANK_UTR_STANDARD_12' : 'BANK_UTR_ALPHANUMERIC'
      } else if (gatewayFields.gatewayPaymentId) {
        paymentReferenceSource = 'GATEWAY_PAYMENT_ID'
      } else {
        paymentReferenceSource = 'GATEWAY_TRANSACTION_ID'
      }
    } else {
      // REQUIREMENT: Never silently use order_id as a UTR!
      // If neither bank UTR nor gateway transaction ID is provided, flag missing reference
      providerPaymentId = null
      paymentReferenceSource = 'NONE_PROVIDED'
    }

    const utr = legacyBankUtr || ''

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // Phase 8L Remediation: Atomic Webhook Lease Acquisition
    const { data: leaseResult, error: leaseRpcError } = await supabaseAdmin.rpc(
      'acquire_webhook_processing_lease',
      {
        p_order_id: orderId,
        p_event_type: eventPayload?.event || (isTestEvent ? 'provider.test' : 'payment.success'),
        p_utr: utr || null,
        p_payload: eventPayload,
        p_lease_seconds: 30,
      }
    )

    if (leaseRpcError) {
      console.error('[famgateway-webhook] Failed to acquire processing lease:', leaseRpcError)
      return new Response(
        JSON.stringify({ error: 'Database lease acquisition error', details: leaseRpcError.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )
    }

    if (!leaseResult?.acquired) {
      if (leaseResult?.already_processed) {
        console.log(`[famgateway-webhook] Idempotent duplicate event for order: ${orderId}. Returning 200 OK.`)
        return new Response(
          JSON.stringify({
            success: true,
            already_processed: true,
            message: 'Event already processed (idempotent replay)',
            order_id: orderId,
            test_mode: isTestEvent,
            status: isTestEvent ? 'TEST_ACKNOWLEDGED' : 'PROCESSED',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      if (leaseResult?.active_lease) {
        console.warn(`[famgateway-webhook] Event for order ${orderId} is currently processing under active lease.`)
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Concurrent webhook processing in progress. Please retry shortly.',
            order_id: orderId,
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response(
        JSON.stringify({
          error: 'Lease acquisition failed',
          message: leaseResult?.message || 'Unable to acquire processing lease',
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      )
    }

    const leaseToken = leaseResult.lease_token

    // Query Authoritative Shared Payment-Order Registry
    const { data: registryOrder, error: regErr } = await supabaseAdmin
      .from('payment_orders')
      .select('id, provider_order_id, category, user_id, amount, status')
      .eq('provider_order_id', orderId)
      .maybeSingle()

    if (regErr) {
      console.warn('[famgateway-webhook] Error querying payment_orders registry:', regErr.message)
    }

    let detectedCategory = registryOrder?.category || null
    if (!detectedCategory) {
      const { data: fallbackTopup } = await supabaseAdmin
        .from('wallet_topups')
        .select('id')
        .or(`provider_order_id.eq.${orderId},razorpay_order_id.eq.${orderId}`)
        .maybeSingle()

      if (fallbackTopup) {
        detectedCategory = 'WALLET'
      }
    }

    // Keep the shared webhook's wallet callback parsing unchanged. Tournament events
    // use the stricter shared envelope extractor; generic success booleans remain ignored.
    const useTournamentParser = detectedCategory === 'TOURNAMENT'
    if (!useTournamentParser) {
      providerPaymentId = legacyPaymentReference
      paymentReferenceSource = legacyBankUtr
        ? (/^\d{12}$/.test(legacyBankUtr) ? 'BANK_UTR_STANDARD_12' : 'BANK_UTR_ALPHANUMERIC')
        : legacyGatewayTxnId ? 'GATEWAY_TRANSACTION_ID' : 'NONE_PROVIDED'
    }

    const activeFields = useTournamentParser
      ? gatewayFields
      : {
          amount: legacyPayloadData?.amount ?? eventPayload?.amount,
          currency: String(legacyPayloadData?.currency || eventPayload?.currency || '').trim().toUpperCase() || null,
        }
    const eventStatus = useTournamentParser
      ? extractFamGatewayStatus(eventPayload) || ''
      : normalizeFamGatewayStatus(
          eventPayload?.status ?? eventPayload?.payment_status ?? eventPayload?.txn_status ??
          legacyPayloadData?.status ?? legacyPayloadData?.payment_status ?? legacyPayloadData?.txn_status ?? eventPayload?.event
        ) || ''

    // Strict amount/currency checks. Wallet events retain their prior missing-currency
    // behavior; tournament settlement requires explicit INR from the signed event.
    const rawAmount = activeFields.amount
    let paidAmount = 0
    let amountValidationError: string | null = null
    if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
      amountValidationError = 'Payment amount is missing or null in webhook payload'
    } else {
      paidAmount = Number(rawAmount)
      if (!Number.isFinite(paidAmount) || isNaN(paidAmount) || paidAmount <= 0) {
        amountValidationError = `Payment amount must be a positive finite number (received: ${rawAmount})`
      }
    }
    const rawCurrency = useTournamentParser ? activeFields.currency : (activeFields.currency || 'INR')
    if (rawCurrency !== 'INR') {
      amountValidationError = `Currency must be INR (received: ${rawCurrency || 'missing'})`
    }

    let processingStatus = 'PROCESSED'
    let processingError: string | null = amountValidationError

    if (amountValidationError) {
      processingStatus = 'FAILED'
      processingError = amountValidationError
    } else if (!isFamGatewaySuccessfulStatus(eventStatus)) {
      console.log(`[famgateway-webhook] Non-success event status '${eventStatus}' for order ${orderId}. Marking IGNORED.`)
      processingStatus = 'IGNORED'
      processingError = null
    } else if (!providerPaymentId && !isTestEvent && !PROTECTED_TEST_ORDERS.has(orderId)) {
      // Blocker 4: Missing payment reference (neither bank UTR nor gateway transaction ID)
      console.error(`[famgateway-webhook] Order ${orderId} missing valid payment reference (neither bank UTR nor transaction ID provided). Never using order_id as UTR.`)
      processingStatus = 'FAILED'
      processingError = 'Missing payment reference: webhook payload contains neither valid bank UTR nor gateway transaction ID'
    } else if (detectedCategory === 'WALLET') {
      // -----------------------------------------------------------------------
      // WALLET TOP-UP FLOW
      // -----------------------------------------------------------------------
      const { data: topup, error: topupErr } = await supabaseAdmin
        .from('wallet_topups')
        .select('id, user_id, wallet_id, amount, status, provider, provider_order_id, razorpay_order_id')
        .or(`provider_order_id.eq.${orderId},razorpay_order_id.eq.${orderId}`)
        .maybeSingle()

      if (topupErr || !topup) {
        processingStatus = 'FAILED'
        processingError = 'Wallet top-up record not found for registered order'
      } else {
        const expectedAmount = Number(topup.amount)
        const paidPaise = Math.round(paidAmount * 100)
        const expectedPaise = Math.round(expectedAmount * 100)

        if (paidPaise !== expectedPaise) {
          processingStatus = 'FAILED'
          processingError = `Amount mismatch for wallet top-up: expected ₹${expectedAmount.toFixed(2)}, received ₹${paidAmount.toFixed(2)}`
        } else if (topup.status === 'COMPLETED') {
          console.log(`[famgateway-webhook] Wallet top-up ${topup.id} already completed. Idempotent return.`)
          processingStatus = 'PROCESSED'
        } else {
          // Pass clean payment reference (bank UTR or gateway txn ID). Never order_id!
          const cleanPaymentRef = providerPaymentId!
          const { data: settleResult, error: settleRpcError } = await supabaseAdmin.rpc('settle_wallet_topup_v2', {
            p_topup_id: topup.id,
            p_provider_payment_id: cleanPaymentRef,
            p_provider_order_id: orderId,
            p_metadata: {
              source: 'famgateway-webhook',
              bank_utr: legacyBankUtr || null,
              gateway_transaction_id: legacyGatewayTxnId || null,
              payment_reference_source: paymentReferenceSource,
            },
          })

          if (settleRpcError || !settleResult?.success) {
            processingStatus = 'FAILED'
            processingError = settleRpcError?.message || settleResult?.message || 'Wallet settlement failed'
          } else {
            console.log(`[famgateway-webhook] Successfully settled wallet topup ${topup.id} via settle_wallet_topup_v2`)
            processingStatus = 'PROCESSED'
          }
        }
      }
    } else {
      // -----------------------------------------------------------------------
      // TOURNAMENT PAYMENT FLOW
      // -----------------------------------------------------------------------
      const { data: tp, error: tpErr } = await supabaseAdmin
        .from('tournament_payments')
        .select('id, tournament_id, user_id, amount, status, provider_order_id, registration_id, metadata')
        .eq('provider_order_id', orderId)
        .maybeSingle()

      if (tpErr) {
        console.error('[famgateway-webhook] Error querying tournament_payments:', tpErr)
      }

      if (tp) {
        const expectedAmount = Number(tp.amount)
        const paidPaise = Math.round(paidAmount * 100)
        const expectedPaise = Math.round(expectedAmount * 100)

        if (paidPaise !== expectedPaise) {
          processingStatus = 'FAILED'
          processingError = `Amount mismatch for tournament payment: expected ₹${expectedAmount.toFixed(2)}, received ₹${paidAmount.toFixed(2)}`
        } else if (tp.status === 'CONSUMED') {
          console.log(`[famgateway-webhook] Payment ${tp.id} already consumed for registration ${tp.registration_id}.`)
          processingStatus = 'PROCESSED'
        } else if (tp.status === 'VERIFIED') {
          console.log(`[famgateway-webhook] Payment ${tp.id} already verified. Checking registration and deadline status.`)
          const captureInfo = parseGatewayCaptureTime(eventPayload)
          const captureTimeIso = captureInfo.capturedAt ? captureInfo.capturedAt.toISOString() : null

          if (tp.registration_id) {
            console.log(`[famgateway-webhook] Payment ${tp.id} already linked to registration ${tp.registration_id}.`)
            processingStatus = 'PROCESSED'
            processingError = null
          } else if (PROTECTED_TEST_ORDERS.has(orderId)) {
            console.log(`[famgateway-webhook] Order ${orderId} is an explicitly protected historical test payment. Preserving in VERIFIED state without mutation or recovery.`)
            processingStatus = 'PROCESSED'
            processingError = null
          } else {
            const { data: tourney, error: tourneyFetchErr } = await supabaseAdmin
              .from('tournaments')
              .select('id, status, registration_end, start_date, start_time')
              .eq('id', tp.tournament_id)
              .maybeSingle()

            if (tourneyFetchErr) {
              console.error('[famgateway-webhook] Error fetching tournament info:', tourneyFetchErr)
            }

            const isClosedAtPayment = isTournamentRegistrationClosed(
              tourney,
              captureInfo.isTrusted ? captureInfo.capturedAt : null
            )

            if (isClosedAtPayment) {
              console.log(`[famgateway-webhook] Payment ${tp.id} verified but captured after deadline. Preserving in VERIFIED state for admin review/refund.`)
              const { error: deadlineUpdateErr } = await supabaseAdmin
                .from('tournament_payments')
                .update({
                  metadata: {
                    ...(tp.metadata || {}),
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
                .eq('id', tp.id)

              if (deadlineUpdateErr) {
                console.error('[famgateway-webhook] Error updating deadline metadata:', deadlineUpdateErr)
              }

              processingStatus = 'FAILED'
              processingError = 'Tournament registration deadline passed prior to payment capture'
            } else {
              const matchStart = parseTournamentDeadline(tourney?.start_date, tourney?.start_time)
              const isMatchStarted = matchStart ? Date.now() >= matchStart.getTime() : false

              if (isMatchStarted || tourney?.status === 'Live' || tourney?.status === 'Completed') {
                console.log(`[famgateway-webhook] Payment ${tp.id} captured on time, but tournament match has already started. Preserving in VERIFIED state for operator review.`)
                const { error: matchStartUpdateErr } = await supabaseAdmin
                  .from('tournament_payments')
                  .update({
                    metadata: {
                      ...(tp.metadata || {}),
                      flagged_for_review: true,
                      review_reason: 'TOURNAMENT_STARTED_BEFORE_DELIVERY',
                      review_status: 'PENDING_ADMIN_REVIEW',
                    },
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', tp.id)

                if (matchStartUpdateErr) {
                  console.error('[famgateway-webhook] Error updating match started metadata:', matchStartUpdateErr)
                }

                processingStatus = 'FAILED'
                processingError = 'Tournament match already started prior to registration delivery'
              } else {
                const { data: recoveryRes, error: recoveryErr } = await supabaseAdmin.rpc(
                  'recover_tournament_registration_from_payment',
                  { p_payment_id: tp.id }
                )
                if (recoveryErr) {
                  console.warn('[famgateway-webhook] Registration recovery RPC error on verified payment:', recoveryErr.message)
                  const { error: rpcErrUpdate } = await supabaseAdmin
                    .from('tournament_payments')
                    .update({
                      metadata: {
                        ...(tp.metadata || {}),
                        flagged_for_review: true,
                        review_reason: 'REGISTRATION_RECOVERY_RPC_ERROR',
                        review_status: 'PENDING_ADMIN_REVIEW',
                        recovery_error: recoveryErr.message,
                      },
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', tp.id)

                  if (rpcErrUpdate) {
                    console.error('[famgateway-webhook] Error updating recovery RPC error metadata:', rpcErrUpdate)
                  }

                  processingStatus = 'FAILED'
                  processingError = `Registration recovery RPC failed: ${recoveryErr.message}`
                } else if (!recoveryRes?.success) {
                  console.warn('[famgateway-webhook] Registration recovery unsuccessful on verified payment:', recoveryRes)
                  const { error: recFailUpdate } = await supabaseAdmin
                    .from('tournament_payments')
                    .update({
                      metadata: {
                        ...(tp.metadata || {}),
                        flagged_for_review: true,
                        review_reason: recoveryRes?.error_code || 'REGISTRATION_RECOVERY_FAILED',
                        review_status: 'PENDING_ADMIN_REVIEW',
                        recovery_error: recoveryRes?.message,
                        recovery_details: recoveryRes,
                      },
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', tp.id)

                  if (recFailUpdate) {
                    console.error('[famgateway-webhook] Error updating recovery failure metadata:', recFailUpdate)
                  }

                  processingStatus = 'FAILED'
                  processingError = `Registration recovery failed: ${recoveryRes?.message || recoveryRes?.error_code || 'Recovery unsuccessful'}`
                } else if (recoveryRes?.recovered === true || recoveryRes?.status === 'CONSUMED' || recoveryRes?.registration_id || recoveryRes?.idempotent_replay === true) {
                  console.log('[famgateway-webhook] Registration recovery result on verified payment:', recoveryRes)
                  processingStatus = 'PROCESSED'
                  processingError = null
                } else {
                  console.log('[famgateway-webhook] Registration awaiting player submission:', recoveryRes)
                  const { error: noPayloadUpdate } = await supabaseAdmin
                    .from('tournament_payments')
                    .update({
                      metadata: {
                        ...(tp.metadata || {}),
                        flagged_for_review: true,
                        review_reason: 'NO_REGISTRATION_PAYLOAD',
                        review_status: 'PENDING_ADMIN_REVIEW',
                        recovery_details: recoveryRes,
                      },
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', tp.id)

                  if (noPayloadUpdate) {
                    console.error('[famgateway-webhook] Error updating no-payload metadata:', noPayloadUpdate)
                  }

                  processingStatus = 'FAILED'
                  processingError = 'Registration recovery could not be completed automatically: missing registration data'
                }
              }
            }
          }
        } else if (PROTECTED_TEST_ORDERS.has(orderId)) {
          console.log(`[famgateway-webhook] Protected historical order ${orderId} in non-verified state. Preserving without mutation or settlement.`)
          processingStatus = 'PROCESSED'
          processingError = null
        } else {
          const captureInfo = parseGatewayCaptureTime(eventPayload)
          const captureTimeIso = captureInfo.capturedAt ? captureInfo.capturedAt.toISOString() : null

          // Dedicated atomic tournament settlement RPC (enforces global UTR uniqueness in payment_settlements)
          const { data: tourneySettleResult, error: tourneySettleError } = await supabaseAdmin.rpc(
            'verify_and_settle_tournament_payment',
            {
              p_payment_id: tp.id,
              p_provider_order_id: orderId,
              p_provider_payment_id: providerPaymentId!,
              p_amount: tp.amount,
              p_currency: 'INR',
              p_metadata: {
                source: 'famgateway-webhook',
                bank_utr: bankUtr,
                gateway_transaction_id: gatewayTxnId,
                payment_reference_source: paymentReferenceSource,
                utr: bankUtr,
                provider_payment_id: providerPaymentId,
                captured_at: captureTimeIso,
                capture_time_trusted: captureInfo.isTrusted,
                raw_capture_time: captureInfo.raw,
              },
            }
          )

          if (tourneySettleError || !tourneySettleResult?.success) {
            processingStatus = 'FAILED'
            processingError = tourneySettleError?.message || tourneySettleResult?.message || 'Tournament settlement failed'
          } else {
            const { data: tourney, error: tourneyFetchErr } = await supabaseAdmin
              .from('tournaments')
              .select('id, status, registration_end, start_date, start_time')
              .eq('id', tp.tournament_id)
              .maybeSingle()

            if (tourneyFetchErr) {
              console.error('[famgateway-webhook] Error fetching tournament details after settlement:', tourneyFetchErr)
            }

            const isClosedAtPayment = !PROTECTED_TEST_ORDERS.has(orderId) && isTournamentRegistrationClosed(
              tourney,
              captureInfo.isTrusted ? captureInfo.capturedAt : null
            )

            if (isClosedAtPayment) {
              console.log(`[famgateway-webhook] Tournament ${tp.tournament_id} registration was closed at payment capture time. Preserving in VERIFIED state for administrator review/refund.`)
              const { error: closedUpdateErr } = await supabaseAdmin
                .from('tournament_payments')
                .update({
                  metadata: {
                    ...(tp.metadata || {}),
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
                .eq('id', tp.id)

              if (closedUpdateErr) {
                console.error('[famgateway-webhook] Error updating closed deadline metadata:', closedUpdateErr)
              }

              processingStatus = 'FAILED'
              processingError = 'Tournament registration deadline passed prior to payment capture'
            } else {
              const matchStart = parseTournamentDeadline(tourney?.start_date, tourney?.start_time)
              const isMatchStarted = matchStart ? Date.now() >= matchStart.getTime() : false

              if (isMatchStarted || tourney?.status === 'Live' || tourney?.status === 'Completed') {
                console.log(`[famgateway-webhook] Payment ${tp.id} captured on time, but tournament match has already started. Preserving in VERIFIED state for operator review.`)
                const { error: startedUpdateErr } = await supabaseAdmin
                  .from('tournament_payments')
                  .update({
                    metadata: {
                      ...(tp.metadata || {}),
                      flagged_for_review: true,
                      review_reason: 'TOURNAMENT_STARTED_BEFORE_DELIVERY',
                      review_status: 'PENDING_ADMIN_REVIEW',
                    },
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', tp.id)

                if (startedUpdateErr) {
                  console.error('[famgateway-webhook] Error updating match started metadata:', startedUpdateErr)
                }

                processingStatus = 'FAILED'
                processingError = 'Tournament match already started prior to registration delivery'
              } else {
                const { data: recoveryRes, error: recoveryErr } = await supabaseAdmin.rpc(
                  'recover_tournament_registration_from_payment',
                  { p_payment_id: tp.id }
                )

                if (recoveryErr) {
                  console.warn('[famgateway-webhook] Registration recovery RPC error:', recoveryErr.message)
                  const { error: recRpcUpdateErr } = await supabaseAdmin
                    .from('tournament_payments')
                    .update({
                      metadata: {
                        ...(tp.metadata || {}),
                        flagged_for_review: true,
                        review_reason: 'REGISTRATION_RECOVERY_RPC_ERROR',
                        review_status: 'PENDING_ADMIN_REVIEW',
                        recovery_error: recoveryErr.message,
                      },
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', tp.id)

                  if (recRpcUpdateErr) {
                    console.error('[famgateway-webhook] Error updating recovery RPC error metadata:', recRpcUpdateErr)
                  }

                  processingStatus = 'FAILED'
                  processingError = `Registration recovery RPC failed: ${recoveryErr.message}`
                } else if (!recoveryRes?.success) {
                  console.warn('[famgateway-webhook] Headless registration recovery failed:', recoveryRes)
                  const { error: recFailedUpdateErr } = await supabaseAdmin
                    .from('tournament_payments')
                    .update({
                      metadata: {
                        ...(tp.metadata || {}),
                        flagged_for_review: true,
                        review_reason: recoveryRes?.error_code || 'REGISTRATION_RECOVERY_FAILED',
                        review_status: 'PENDING_ADMIN_REVIEW',
                        recovery_error: recoveryRes?.message,
                        recovery_details: recoveryRes,
                      },
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', tp.id)

                  if (recFailedUpdateErr) {
                    console.error('[famgateway-webhook] Error updating recovery failure metadata:', recFailedUpdateErr)
                  }

                  processingStatus = 'FAILED'
                  processingError = `Registration recovery failed: ${recoveryRes?.message || recoveryRes?.error_code || 'Unknown recovery error'}`
                } else if (recoveryRes?.recovered === true || recoveryRes?.status === 'CONSUMED' || recoveryRes?.registration_id || recoveryRes?.idempotent_replay === true) {
                  console.log('[famgateway-webhook] Headless registration recovery result:', recoveryRes)
                  processingStatus = 'PROCESSED'
                  processingError = null
                } else {
                  console.log('[famgateway-webhook] Headless registration awaiting player submission:', recoveryRes)
                  const { error: missingPayloadUpdateErr } = await supabaseAdmin
                    .from('tournament_payments')
                    .update({
                      metadata: {
                        ...(tp.metadata || {}),
                        flagged_for_review: true,
                        review_reason: 'NO_REGISTRATION_PAYLOAD',
                        review_status: 'PENDING_ADMIN_REVIEW',
                        recovery_details: recoveryRes,
                      },
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', tp.id)

                  if (missingPayloadUpdateErr) {
                    console.error('[famgateway-webhook] Error updating missing payload metadata:', missingPayloadUpdateErr)
                  }

                  processingStatus = 'FAILED'
                  processingError = 'Registration recovery could not be completed automatically: missing registration data'
                }
              }
            }
          }
        }
      } else if (isTestEvent) {
        console.log(`[famgateway-webhook] Provider synthetic test event verified for order: ${orderId}.`)
        processingStatus = 'IGNORED'
        processingError = null
      } else if (PROTECTED_TEST_ORDERS.has(orderId)) {
        console.log(`[famgateway-webhook] Protected historical order ${orderId} missing from payment records. Preserved without modification or recreation.`)
        processingStatus = 'PROCESSED'
        processingError = null
      } else {
        // Evidence-preserving atomic insert on orphan events (ON CONFLICT DO NOTHING)
        console.warn(`[famgateway-webhook] Orphaned order ${orderId} received. Recording in public.orphaned_webhook_events.`)
        try {
          const { error: orphanInsertErr } = await supabaseAdmin
            .from('orphaned_webhook_events')
            .upsert(
              {
                order_id: orderId,
                utr: bankUtr,
                provider_payment_id: providerPaymentId,
                amount: isNaN(paidAmount) ? null : paidAmount,
                payload: eventPayload,
                status: 'UNRESOLVED',
                admin_notes: `Webhook received for order reference not found in payment records. Source: ${paymentReferenceSource}, Bank UTR: ${bankUtr || 'none'}, Gateway Txn: ${gatewayTxnId || 'none'}.`,
              },
              { onConflict: 'order_id', ignoreDuplicates: true }
            )

          if (orphanInsertErr) {
            console.error('[famgateway-webhook] Error recording orphaned webhook event:', orphanInsertErr)
          }
        } catch (orphanErr: any) {
          console.error('[famgateway-webhook] Failed to record orphaned webhook event:', orphanErr)
        }

        processingStatus = 'IGNORED'
        processingError = 'Unknown payment order reference recorded as orphaned'
      }
    }

    // 8. Complete Webhook Processing with Lease Fencing Token
    try {
      const { data: completeResult, error: completeRpcError } = await supabaseAdmin.rpc(
        'complete_webhook_processing',
        {
          p_order_id: orderId,
          p_lease_token: leaseToken,
          p_status: processingStatus,
          p_error_message: processingError,
          p_amount: isNaN(paidAmount) ? null : paidAmount,
          p_utr: utr || null,
        }
      )

      if (completeRpcError) {
        console.error('[famgateway-webhook] Failed to complete webhook lease:', completeRpcError)
      } else if (!completeResult?.success) {
        console.warn('[famgateway-webhook] Lease completion notice:', completeResult)
      }
    } catch (completeErr: any) {
      console.error('[famgateway-webhook] Exception completing webhook lease:', completeErr)
    }

    if (processingStatus === 'FAILED') {
      return new Response(
        JSON.stringify({ error: processingError || 'Webhook processing failed', order_id: orderId }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )
    }

    if (isTestEvent) {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Test webhook event acknowledged successfully',
          test_mode: true,
          order_id: orderId,
          status: 'TEST_ACKNOWLEDGED',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }

    if (processingStatus === 'IGNORED') {
      return new Response(
        JSON.stringify({
          success: false,
          ignored: true,
          message: processingError || 'Order reference not found in payment records',
          order_id: orderId,
          status: 'IGNORED',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({ success: true, order_id: orderId, status: processingStatus }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  } catch (fatalErr: any) {
    console.error('[famgateway-webhook] Fatal unhandled exception:', fatalErr)
    return new Response(
      JSON.stringify({
        error: 'Webhook processing encountered an internal error',
        message: fatalErr?.message || String(fatalErr),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }
})
