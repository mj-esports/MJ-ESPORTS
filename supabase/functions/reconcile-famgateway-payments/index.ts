// Supabase Edge Function: reconcile-famgateway-payments
// Secure background & cron reconciliation worker for stale PENDING FamGateway payment orders

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  extractFamGatewayFields,
  extractFamGatewayStatus,
  getFamGatewaySettlementReference,
  isFamGatewaySuccessfulStatus,
} from '../_shared/famgateway-payment.mjs'

const FAMGATEWAY_EXPIRED_STATUSES = new Set(['EXPIRED'])
const FAMGATEWAY_FAILED_STATUSES = new Set(['FAILED'])
const FAMGATEWAY_CANCELLED_STATUSES = new Set(['CANCELLED'])

// Explicitly protected historical test payments: MUST NOT be auto-refunded, cancelled, or modified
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

function constantTimeCompare(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let mismatch = 0
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return mismatch === 0
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const startTime = Date.now()
  const runId = `rec_${Date.now()}`

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || ''
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    const famgatewayApiKey = (Deno.env.get('FAMGATEWAY_API_KEY') || '').trim()
    const famgatewayApiUrl = (Deno.env.get('FAMGATEWAY_API_URL') || 'https://famgateway.in/api').trim()
    const famgatewayEnabled = (Deno.env.get('FAMGATEWAY_ENABLED') || 'false').trim().toLowerCase() === 'true'

    // 1. Authenticate caller strictly (service_role or authenticated Admin)
    const authHeader = req.headers.get('Authorization') || ''
    let isServiceRole = false
    if (supabaseServiceKey && supabaseServiceKey.trim().length > 0) {
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i)
      if (bearerMatch) {
        const token = bearerMatch[1].trim()
        isServiceRole = constantTimeCompare(token, supabaseServiceKey.trim())
      }
    }

    let isAuthorized = isServiceRole

    if (!isAuthorized && authHeader && supabaseServiceKey && supabaseServiceKey.trim().length > 0) {
      const supabaseUserClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      })
      const { data: { user } } = await supabaseUserClient.auth.getUser()
      if (user) {
        const supabaseAdminCheck = createClient(supabaseUrl, supabaseServiceKey.trim())
        const { data: roleRecord, error: roleError } = await supabaseAdminCheck
          .from('user_roles')
          .select('role')
          .eq('user_id', user.id)
          .maybeSingle()

        if (!roleError && roleRecord) {
          const role = String(roleRecord.role || '').toLowerCase().trim()
          const ADMIN_ROLES = ['admin', 'super_admin', 'owner']
          if (ADMIN_ROLES.includes(role)) {
            isAuthorized = true
          }
        }
      }
    }

    if (!isAuthorized) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: Reconciliation execution restricted to service_role or admin.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!famgatewayEnabled || !famgatewayApiKey) {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'FamGateway integration is not enabled or API key is not configured. Reconciliation skipped.',
          famgateway_enabled: famgatewayEnabled,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // 2. Identify stale PENDING orders:
    // Orders between 5 minutes old (let client/webhook finish) and 24 hours old.
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

    const { data: staleOrders, error: fetchError } = await supabaseAdmin
      .from('tournament_payments')
      .select('id, tournament_id, user_id, amount, currency, status, provider, provider_order_id, created_at, metadata')
      .eq('provider', 'FAMGATEWAY')
      .eq('status', 'PENDING')
      .lte('created_at', fiveMinutesAgo)
      .gte('created_at', twentyFourHoursAgo)
      .order('created_at', { ascending: true })
      .limit(20)

    if (fetchError) {
      console.error(`[${runId}] Error fetching stale pending orders:`, fetchError)
      return new Response(
        JSON.stringify({ error: 'Database query error', details: fetchError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const orderList = staleOrders || []
    console.log(`[${runId}] Discovered ${orderList.length} stale PENDING FamGateway order(s) to reconcile.`)

    let verifiedCount = 0
    let recoveredCount = 0
    let capacityRefundedCount = 0
    let failedCount = 0
    let stillPendingCount = 0
    const auditLogs: any[] = []

    for (const order of orderList) {
      const orderId = order.provider_order_id
      if (!orderId || PROTECTED_TEST_ORDERS.has(orderId)) {
        if (orderId && PROTECTED_TEST_ORDERS.has(orderId)) {
          auditLogs.push({ order_id: orderId, action: 'SKIPPED_PROTECTED_HISTORICAL_TEST_PAYMENT' })
        }
        continue
      }

      try {
        // Query official FamGateway verification endpoint with timeout handling
        const abortController = new AbortController()
        const timeoutId = setTimeout(() => abortController.abort(), 15000)

        let verifyRes: Response
        try {
          verifyRes = await fetch(
            `${famgatewayApiUrl}/verify-order.php?order_id=${encodeURIComponent(orderId)}`,
            {
              method: 'GET',
              headers: {
                'X-Api-Key': famgatewayApiKey,
                'Content-Type': 'application/json',
                'User-Agent': 'MJ-Esports-Backend/1.0',
              },
              signal: abortController.signal,
            }
          )
        } catch (fetchErr: any) {
          clearTimeout(timeoutId)
          // REQUIREMENT: Handle uncertain gateway network timeouts without marking potentially captured orders FAILED
          console.warn(`[${runId}] Gateway verify network error/timeout for order ${orderId}:`, fetchErr.message)
          auditLogs.push({ order_id: orderId, action: 'SKIPPED_GATEWAY_TIMEOUT', error: fetchErr.message })
          continue
        } finally {
          clearTimeout(timeoutId)
        }

        if (!verifyRes.ok) {
          console.warn(`[${runId}] Gateway HTTP ${verifyRes.status} for order: ${orderId}`)
          auditLogs.push({ order_id: orderId, action: 'SKIPPED_HTTP_ERROR', status_code: verifyRes.status })
          continue
        }

        const verifyData = await verifyRes.json()
        const gatewayFields = extractFamGatewayFields(verifyData)
        const gatewayStatus = extractFamGatewayStatus(verifyData) || ''
        if (gatewayFields.orderId && gatewayFields.orderId !== orderId) {
          auditLogs.push({ order_id: orderId, action: 'FLAGGED_ORDER_ID_MISMATCH' })
          continue
        }

        // Blocker 4: Keep bank UTR and gateway transaction ID strictly separate in every reconciliation path!
        // Never silently use order_id as a UTR.
        const rawBankUtr = gatewayFields.utr || ''
        const rawGatewayTxnId = gatewayFields.transactionId || ''

        const isBankUtrValid = rawBankUtr.length > 0 && /^[A-Za-z0-9]{6,35}$/.test(rawBankUtr)
        const bankUtr = isBankUtrValid ? rawBankUtr : null
        const gatewayTxnId = rawGatewayTxnId.length > 0 ? rawGatewayTxnId : null

        if (isFamGatewaySuccessfulStatus(gatewayStatus)) {
          const rawAmount = gatewayFields.amount

          if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
            console.warn(`[${runId}] Missing payment amount for order ${orderId}`)
            auditLogs.push({ order_id: orderId, action: 'FLAGGED_INVALID_AMOUNT', reason: 'MISSING_AMOUNT' })
            continue
          }

          const paidAmount = Number(rawAmount)
          const expectedDbAmount = Number(order.amount)

          if (!Number.isFinite(paidAmount) || isNaN(paidAmount) || paidAmount <= 0) {
            console.warn(`[${runId}] Non-finite or non-positive amount for order ${orderId}: ${rawAmount}`)
            auditLogs.push({ order_id: orderId, action: 'FLAGGED_INVALID_AMOUNT', reason: 'NON_FINITE_OR_NEGATIVE', received: rawAmount })
            continue
          }

          const paidPaise = Math.round(paidAmount * 100)
          const expectedPaise = Math.round(expectedDbAmount * 100)

          if (paidPaise !== expectedPaise) {
            console.warn(`[${runId}] Amount mismatch for order ${orderId}: expected ₹${expectedDbAmount.toFixed(2)}, received ₹${paidAmount.toFixed(2)}`)
            auditLogs.push({
              order_id: orderId,
              action: 'FLAGGED_AMOUNT_MISMATCH',
              expected: expectedDbAmount,
              received: paidAmount,
              is_underpayment: paidPaise < expectedPaise,
            })
            continue
          }

          // Blocker 4: Authoritative payment settlement reference
          // NEVER fall back to orderId as a UTR! If neither bank UTR nor gateway transaction ID is provided, do not settle.
          if (gatewayFields.currency && gatewayFields.currency !== 'INR') {
            auditLogs.push({ order_id: orderId, action: 'FLAGGED_CURRENCY_MISMATCH', expected: 'INR', received: gatewayFields.currency })
            continue
          }

          const paymentRef = getFamGatewaySettlementReference(gatewayFields)
          if (!paymentRef) {
            console.warn(`[${runId}] Order ${orderId} verified captured, but missing both bank UTR and gateway transaction ID. Cannot settle with fake reference.`)
            auditLogs.push({ order_id: orderId, action: 'FLAGGED_MISSING_PAYMENT_REF', error: 'No valid bank UTR or gateway transaction ID' })
            continue
          }

          const captureInfo = parseGatewayCaptureTime(verifyData)
          const captureTimeIso = captureInfo.capturedAt ? captureInfo.capturedAt.toISOString() : null

          // Dedicated atomic tournament settlement RPC (enforces global UTR uniqueness in payment_settlements)
          const { data: settleResult, error: settleRpcError } = await supabaseAdmin.rpc(
            'verify_and_settle_tournament_payment',
            {
              p_payment_id: order.id,
              p_provider_order_id: orderId,
              p_provider_payment_id: paymentRef,
              p_amount: expectedDbAmount,
              p_currency: 'INR',
              p_metadata: {
                reconciled_by: runId,
                reconciled_gateway_status: gatewayStatus,
                reconciled_amount: paidAmount,
                gateway_payment_id: gatewayFields.gatewayPaymentId,
                bank_utr: bankUtr,
                gateway_transaction_id: gatewayTxnId,
                payment_reference: paymentRef,
                utr: bankUtr,
                captured_at: captureTimeIso,
                capture_time_trusted: captureInfo.isTrusted,
                raw_capture_time: captureInfo.raw,
              },
            }
          )

          if (settleRpcError || !settleResult?.success) {
            const errCode = settleResult?.error_code || 'SETTLEMENT_FAILED'
            console.error(`[${runId}] Failed to settle payment ${order.id}:`, settleRpcError || settleResult)
            auditLogs.push({
              order_id: orderId,
              action: 'SETTLEMENT_REJECTED',
              error_code: errCode,
              details: settleRpcError?.message || settleResult?.message,
            })
            continue
          }

          if (settleResult?.already_settled) {
            auditLogs.push({ order_id: orderId, action: 'ALREADY_SETTLED_IDEMPOTENT', status: settleResult.status })
          } else {
            verifiedCount++
          }

          const { data: tourney, error: tourneyFetchErr } = await supabaseAdmin
            .from('tournaments')
            .select('id, status, registration_end, start_date, start_time')
            .eq('id', order.tournament_id)
            .maybeSingle()

          if (tourneyFetchErr) {
            console.error(`[${runId}] Error fetching tournament details for order ${orderId}:`, tourneyFetchErr)
          }

          const isClosedAtPayment = !PROTECTED_TEST_ORDERS.has(orderId) && isTournamentRegistrationClosed(
            tourney,
            captureInfo.isTrusted ? captureInfo.capturedAt : null
          )

          if (isClosedAtPayment) {
            console.log(`[${runId}] Order ${orderId} was captured after deadline. Preserving in VERIFIED state for admin review/refund.`)
            const { error: deadlineUpdateErr } = await supabaseAdmin
              .from('tournament_payments')
              .update({
                metadata: {
                  ...(order.metadata || {}),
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
              .eq('id', order.id)

            if (deadlineUpdateErr) {
              console.error(`[${runId}] Error updating deadline metadata for order ${orderId}:`, deadlineUpdateErr)
            }

            auditLogs.push({
              order_id: orderId,
              action: 'FLAGGED_CAPTURED_AFTER_DEADLINE_REVIEW_PENDING',
              registration_end: tourney?.registration_end,
              captured_at: captureTimeIso,
            })
          } else {
            const matchStart = parseTournamentDeadline(tourney?.start_date, tourney?.start_time)
            const isMatchStarted = matchStart ? Date.now() >= matchStart.getTime() : false

            if (isMatchStarted || tourney?.status === 'Live' || tourney?.status === 'Completed') {
              console.log(`[${runId}] Order ${orderId} captured on time, but tournament match has already started. Preserving in VERIFIED state.`)
              const { error: matchStartUpdateErr } = await supabaseAdmin
                .from('tournament_payments')
                .update({
                  metadata: {
                    ...(order.metadata || {}),
                    flagged_for_review: true,
                    review_reason: 'TOURNAMENT_STARTED_BEFORE_DELIVERY',
                    review_status: 'PENDING_ADMIN_REVIEW',
                  },
                  updated_at: new Date().toISOString(),
                })
                .eq('id', order.id)

              if (matchStartUpdateErr) {
                console.error(`[${runId}] Error updating match start metadata for order ${orderId}:`, matchStartUpdateErr)
              }

              auditLogs.push({
                order_id: orderId,
                action: 'FLAGGED_MATCH_STARTED_REVIEW_PENDING',
              })
            } else {
              // Attempt Headless Registration Recovery
              const { data: recoveryRes, error: recoveryErr } = await supabaseAdmin.rpc(
                'recover_tournament_registration_from_payment',
                { p_payment_id: order.id }
              )

              if (recoveryErr) {
                console.error(`[${runId}] Recovery RPC error for order ${orderId}:`, recoveryErr)
                const { error: recoveryFlagErr } = await supabaseAdmin
                  .from('tournament_payments')
                  .update({
                    metadata: {
                      ...(order.metadata || {}),
                      flagged_for_review: true,
                      review_reason: 'REGISTRATION_RECOVERY_RPC_ERROR',
                      review_status: 'PENDING_ADMIN_REVIEW',
                      recovery_error: recoveryErr.message,
                    },
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', order.id)

                if (recoveryFlagErr) {
                  console.error(`[${runId}] Error flagging payment ${order.id} on recovery error:`, recoveryFlagErr)
                }

                auditLogs.push({ order_id: orderId, action: 'VERIFIED_RECOVERY_RPC_ERROR', error: recoveryErr.message })
              } else if (recoveryRes?.recovered || recoveryRes?.status === 'CONSUMED' || recoveryRes?.registration_id) {
                recoveredCount++
                auditLogs.push({ order_id: orderId, action: 'RECOVERED_REGISTRATION', registration_id: recoveryRes.registration_id })
              } else {
                const { error: awaitRegErr } = await supabaseAdmin
                  .from('tournament_payments')
                  .update({
                    metadata: {
                      ...(order.metadata || {}),
                      flagged_for_review: true,
                      review_reason: recoveryRes?.error_code || 'NO_REGISTRATION_PAYLOAD',
                      review_status: 'PENDING_ADMIN_REVIEW',
                      recovery_details: recoveryRes,
                    },
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', order.id)

                if (awaitRegErr) {
                  console.error(`[${runId}] Error updating awaiting registration metadata for order ${orderId}:`, awaitRegErr)
                }

                auditLogs.push({ order_id: orderId, action: 'VERIFIED_AWAITING_REGISTRATION', recovery_res: recoveryRes })
              }
            }
          }
        } else if (FAMGATEWAY_EXPIRED_STATUSES.has(gatewayStatus) || FAMGATEWAY_FAILED_STATUSES.has(gatewayStatus) || FAMGATEWAY_CANCELLED_STATUSES.has(gatewayStatus)) {
          const { error: failUpdateErr } = await supabaseAdmin
            .from('tournament_payments')
            .update({
              status: 'FAILED',
              updated_at: new Date().toISOString(),
              metadata: {
                ...(order.metadata || {}),
                reconciled_by: runId,
                reconciled_at: new Date().toISOString(),
                reconciled_gateway_status: gatewayStatus,
              },
            })
            .eq('id', order.id)
            .eq('status', 'PENDING')

          if (failUpdateErr) {
            console.error(`[${runId}] Error updating payment to FAILED for order ${orderId}:`, failUpdateErr)
          }

          failedCount++
          auditLogs.push({ order_id: orderId, action: 'MARKED_FAILED', gateway_status: gatewayStatus })
        } else {
          const orderAgeMs = Date.now() - new Date(order.created_at).getTime()
          if (orderAgeMs > 15 * 60 * 1000) {
            const { error: expireUpdateErr } = await supabaseAdmin
              .from('tournament_payments')
              .update({
                status: 'FAILED',
                updated_at: new Date().toISOString(),
                metadata: {
                  ...(order.metadata || {}),
                  reconciled_by: runId,
                  reconciled_at: new Date().toISOString(),
                  reconciled_reason: 'ORDER_TTL_EXPIRED',
                },
              })
              .eq('id', order.id)
              .eq('status', 'PENDING')

            if (expireUpdateErr) {
              console.error(`[${runId}] Error expiring order ${orderId}:`, expireUpdateErr)
            }

            failedCount++
            auditLogs.push({ order_id: orderId, action: 'MARKED_EXPIRED_TTL' })
          } else {
            stillPendingCount++
            auditLogs.push({ order_id: orderId, action: 'STILL_PENDING' })
          }
        }
      } catch (orderEx: any) {
        console.error(`[${runId}] Exception reconciling order ${orderId}:`, orderEx)
        auditLogs.push({ order_id: orderId, action: 'EXCEPTION', error: orderEx.message })
      }
    }

    // -------------------------------------------------------------------------
    // Phase 2B: Scope 4 — Ingest & recover legitimate orphaned payment events
    // -------------------------------------------------------------------------
    let orphanScannedCount = 0
    let orphanReconciledCount = 0
    let orphanDismissedCount = 0
    let orphanHeldForReviewCount = 0

    const { data: orphanedEvents, error: orphanFetchError } = await supabaseAdmin
      .from('orphaned_webhook_events')
      .select('id, order_id, utr, amount, payload, status, created_at, admin_notes')
      .eq('status', 'UNRESOLVED')
      .order('created_at', { ascending: true })
      .limit(20)

    if (orphanFetchError) {
      console.warn(`[${runId}] Notice: Failed to query orphaned_webhook_events:`, orphanFetchError.message)
    }

    const orphanList = orphanedEvents || []
    orphanScannedCount = orphanList.length
    if (orphanList.length > 0) {
      console.log(`[${runId}] Discovered ${orphanList.length} UNRESOLVED orphaned webhook event(s) to reconcile.`)
    }

    for (const orphan of orphanList) {
      const orphanOrderId = orphan.order_id
      if (!orphanOrderId || PROTECTED_TEST_ORDERS.has(orphanOrderId)) {
        if (orphanOrderId && PROTECTED_TEST_ORDERS.has(orphanOrderId)) {
          auditLogs.push({ order_id: orphanOrderId, action: 'SKIPPED_PROTECTED_HISTORICAL_TEST_PAYMENT' })
        }
        continue
      }

      try {
        // Check if tournament_payments record exists now
        const { data: existingTp, error: existingTpErr } = await supabaseAdmin
          .from('tournament_payments')
          .select('id, status, registration_id')
          .eq('provider_order_id', orphanOrderId)
          .maybeSingle()

        if (existingTpErr) {
          console.error(`[${runId}] Error checking existing tournament payment for orphan ${orphanOrderId}:`, existingTpErr)
        }

        // Blocker 3: Only mark RECONCILED if registration is CONSUMED or recovery actually succeeds!
        if (existingTp) {
          if (existingTp.status === 'CONSUMED' && existingTp.registration_id) {
            const { error: markReconciledErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                status: 'RECONCILED',
                resolved_at: new Date().toISOString(),
                admin_notes: `Payment record already consumed with registration ${existingTp.registration_id}; reconciled.`,
              })
              .eq('id', orphan.id)

            if (markReconciledErr) {
              console.error(`[${runId}] Error marking orphan ${orphan.id} as RECONCILED:`, markReconciledErr)
            }

            orphanReconciledCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_ALREADY_CONSUMED_RECONCILED' })
            continue
          } else if (existingTp.status === 'VERIFIED') {
            const { data: recRes, error: recErr } = await supabaseAdmin.rpc(
              'recover_tournament_registration_from_payment',
              { p_payment_id: existingTp.id }
            )

            const isRecoveryComplete = !recErr && recRes && (
              recRes.recovered === true ||
              recRes.status === 'CONSUMED' ||
              Boolean(recRes.registration_id) ||
              recRes.idempotent_replay === true
            )

            if (isRecoveryComplete) {
              const { error: markReconciledErr } = await supabaseAdmin
                .from('orphaned_webhook_events')
                .update({
                  status: 'RECONCILED',
                  resolved_at: new Date().toISOString(),
                  admin_notes: `Verified payment registration recovered (${recRes.registration_id}); reconciled.`,
                })
                .eq('id', orphan.id)

              if (markReconciledErr) {
                console.error(`[${runId}] Error marking orphan ${orphan.id} as RECONCILED:`, markReconciledErr)
              }

              orphanReconciledCount++
              recoveredCount++
              auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_EXISTING_VERIFIED_RECOVERED_RECONCILED' })
              continue
            } else {
              // Blocker 3: NEVER mark orphan RECONCILED when recovery fails!
              const failureReason = recErr?.message || recRes?.message || recRes?.error_code || 'Registration recovery incomplete'
              const { error: holdOrphanErr } = await supabaseAdmin
                .from('orphaned_webhook_events')
                .update({
                  admin_notes: `Existing verified payment ${existingTp.id} registration recovery failed: ${failureReason}. Retained in UNRESOLVED status for admin review.`,
                })
                .eq('id', orphan.id)

              if (holdOrphanErr) {
                console.error(`[${runId}] Error holding orphan ${orphan.id} on recovery failure:`, holdOrphanErr)
              }

              orphanHeldForReviewCount++
              auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_EXISTING_VERIFIED_RECOVERY_FAILED_HELD', error: failureReason })
              continue
            }
          }
        }

        // Verify order status directly with official FamGateway endpoint with timeout handling
        const abortController = new AbortController()
        const timeoutId = setTimeout(() => abortController.abort(), 15000)

        let verifyRes: Response
        try {
          verifyRes = await fetch(
            `${famgatewayApiUrl}/verify-order.php?order_id=${encodeURIComponent(orphanOrderId)}`,
            {
              method: 'GET',
              headers: {
                'X-Api-Key': famgatewayApiKey,
                'Content-Type': 'application/json',
                'User-Agent': 'MJ-Esports-Backend/1.0',
              },
              signal: abortController.signal,
            }
          )
        } catch (fetchErr: any) {
          clearTimeout(timeoutId)
          console.warn(`[${runId}] Gateway verify timeout for orphan ${orphanOrderId}:`, fetchErr.message)
          auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_SKIPPED_TIMEOUT', error: fetchErr.message })
          continue
        } finally {
          clearTimeout(timeoutId)
        }

        if (!verifyRes.ok) {
          console.warn(`[${runId}] Gateway HTTP ${verifyRes.status} verifying orphan: ${orphanOrderId}`)
          auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_SKIPPED_HTTP_ERROR', status_code: verifyRes.status })
          continue
        }

        const verifyData = await verifyRes.json()
        const gatewayFields = extractFamGatewayFields(verifyData)
        const gatewayStatus = extractFamGatewayStatus(verifyData) || ''
        if (gatewayFields.orderId && gatewayFields.orderId !== orphanOrderId) {
          auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_FLAGGED_ORDER_ID_MISMATCH' })
          continue
        }

        if (isFamGatewaySuccessfulStatus(gatewayStatus)) {
          // Blocker 2: Never trust orphan webhook payload user_id or tournament_id as authoritative ownership!
          // Require a trusted persisted payment-order or intent association.
          const { data: regOrder, error: regErr } = await supabaseAdmin
            .from('payment_orders')
            .select('user_id, amount, metadata, status')
            .eq('provider', 'FAMGATEWAY')
            .eq('provider_order_id', orphanOrderId)
            .maybeSingle()

          if (regErr) {
            console.error(`[${runId}] Error querying payment_orders for orphan ${orphanOrderId}:`, regErr)
          }

          const { data: existingIntent, error: intentErr } = await supabaseAdmin
            .from('tournament_payments')
            .select('id, user_id, tournament_id, amount, metadata, status')
            .eq('provider', 'FAMGATEWAY')
            .eq('provider_order_id', orphanOrderId)
            .maybeSingle()

          if (intentErr) {
            console.error(`[${runId}] Error querying tournament_payments intent for orphan ${orphanOrderId}:`, intentErr)
          }

          // Authoritative ownership derived ONLY from trusted persisted database records
          const targetUserId = regOrder?.user_id || existingIntent?.user_id || null
          const targetTournamentId = regOrder?.metadata?.tournament_id || existingIntent?.tournament_id || null
          const registrationData = regOrder?.metadata?.registration_data || existingIntent?.metadata?.registration_data || null

          if (!targetUserId || !targetTournamentId) {
            console.warn(`[${runId}] SECURITY: Orphan order ${orphanOrderId} verified captured, but no trusted persisted payment_orders or tournament_payments association found. Untrusted webhook payload user_id/tournament_id rejected.`)
            const { error: holdErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: 'SECURITY: Verified captured at gateway, but no trusted persisted payment_orders or tournament_payments intent association found. Webhook payload user_id/tournament_id rejected. Retained in UNRESOLVED status for admin review.',
              })
              .eq('id', orphan.id)

            if (holdErr) {
              console.error(`[${runId}] Error holding untrusted orphan ${orphan.id}:`, holdErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_UNTRUSTED_CONTEXT_HELD_FOR_REVIEW' })
            continue
          }

          // Validate tournament existence and entry fee
          const { data: tourney, error: tournFetchErr } = await supabaseAdmin
            .from('tournaments')
            .select('id, title, entry_fee, status, max_teams, registered_teams, registration_end, start_date, start_time')
            .eq('id', targetTournamentId)
            .maybeSingle()

          if (tournFetchErr || !tourney) {
            const { error: tournMissErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: `Associated tournament ${targetTournamentId} not found in database. Retained in UNRESOLVED status for admin review.`,
              })
              .eq('id', orphan.id)

            if (tournMissErr) {
              console.error(`[${runId}] Error updating tournament-not-found orphan ${orphan.id}:`, tournMissErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_TOURNAMENT_NOT_FOUND_HELD_FOR_REVIEW' })
            continue
          }

          const rawFee = String(tourney.entry_fee || 'Free').trim()
          const digits = rawFee.replace(/[^0-9.]/g, '')
          const expectedFee = rawFee.toLowerCase() === 'free' || !digits ? 0 : parseFloat(digits)
          const verifiedAmount = Number(gatewayFields.amount)

          if (Math.round(verifiedAmount * 100) !== Math.round(expectedFee * 100)) {
            const { error: amountMismatchErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: `Amount mismatch: expected ₹${expectedFee}, received ₹${verifiedAmount}. Retained in UNRESOLVED status for admin review.`,
              })
              .eq('id', orphan.id)

            if (amountMismatchErr) {
              console.error(`[${runId}] Error updating amount mismatch orphan ${orphan.id}:`, amountMismatchErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_AMOUNT_MISMATCH_HELD_FOR_REVIEW' })
            continue
          }

          // Check if user is already registered to avoid duplicate entry
          const { data: existingUserReg, error: userRegErr } = await supabaseAdmin
            .from('tournament_registrations')
            .select('id')
            .eq('tournament_id', targetTournamentId)
            .eq('user_id', targetUserId)
            .neq('status', 'Rejected')
            .maybeSingle()

          if (userRegErr) {
            console.error(`[${runId}] Error checking user registration for orphan ${orphanOrderId}:`, userRegErr)
          }

          if (existingUserReg) {
            const { error: duplicatePayErr } = await supabaseAdmin
              .from('tournament_payments')
              .insert({
                tournament_id: targetTournamentId,
                user_id: targetUserId,
                provider: 'FAMGATEWAY',
                provider_order_id: orphanOrderId,
                amount: expectedFee,
                currency: 'INR',
                status: 'VERIFIED',
                registration_id: existingUserReg.id,
                metadata: {
                  reconciled_from_orphan: true,
                  flagged_for_review: true,
                  review_reason: 'USER_ALREADY_REGISTERED',
                  review_status: 'PENDING_ADMIN_REVIEW',
                  source: 'reconcile-famgateway-payments',
                },
              })

            if (duplicatePayErr) {
              console.error(`[${runId}] Error inserting duplicate payment row for orphan ${orphanOrderId}:`, duplicatePayErr)
            }

            const { error: orphanDupErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                status: 'RECONCILED',
                resolved_at: new Date().toISOString(),
                upstream_verification: verifyData,
                admin_notes: 'User was already registered; payment preserved in VERIFIED state for admin review/refund.',
              })
              .eq('id', orphan.id)

            if (orphanDupErr) {
              console.error(`[${runId}] Error resolving duplicate registration orphan ${orphan.id}:`, orphanDupErr)
            }

            orphanReconciledCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_USER_ALREADY_REGISTERED_RECONCILED' })
            continue
          }

          // Blocker 4: Keep bank UTR and gateway transaction ID strictly separate in orphan reconciliation!
          // Never silently use orphanOrderId as a UTR.
          const orphanRawBankUtr = String(gatewayFields.utr || orphan.utr || '').trim()
          const orphanRawTxnId = String(gatewayFields.transactionId || '').trim()

          const isOrphanBankUtrValid = orphanRawBankUtr.length > 0 && /^[A-Za-z0-9]{6,35}$/.test(orphanRawBankUtr)
          const orphanBankUtr = isOrphanBankUtrValid ? orphanRawBankUtr : null
          const orphanGatewayTxnId = orphanRawTxnId.length > 0 ? orphanRawTxnId : null

          if (gatewayFields.currency && gatewayFields.currency !== 'INR') {
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_FLAGGED_CURRENCY_MISMATCH', received: gatewayFields.currency })
            continue
          }
          const orphanPaymentRef = getFamGatewaySettlementReference(gatewayFields) || orphanBankUtr || orphanGatewayTxnId
          if (!orphanPaymentRef) {
            console.warn(`[${runId}] Orphan order ${orphanOrderId} missing valid payment reference (neither bank UTR nor transaction ID). Never using order_id as UTR.`)
            const { error: missingRefErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: 'Verified captured at gateway, but missing valid bank UTR and gateway transaction ID. Cannot settle without payment reference. Retained in UNRESOLVED status.',
              })
              .eq('id', orphan.id)

            if (missingRefErr) {
              console.error(`[${runId}] Error updating missing reference orphan ${orphan.id}:`, missingRefErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_MISSING_PAYMENT_REF_HELD_FOR_REVIEW' })
            continue
          }

          // Insert or update tournament_payments record in PENDING state
          const { data: newTp, error: tpInsertErr } = await supabaseAdmin
            .from('tournament_payments')
            .upsert({
              tournament_id: targetTournamentId,
              user_id: targetUserId,
              provider: 'FAMGATEWAY',
              provider_order_id: orphanOrderId,
              amount: expectedFee,
              currency: 'INR',
              status: 'PENDING',
              metadata: {
                reconciled_from_orphan: true,
                reconciled_by: runId,
                registration_data: registrationData || {},
                source: 'reconcile-famgateway-payments',
              },
            }, { onConflict: 'provider_order_id' })
            .select('id, amount')
            .single()

          if (tpInsertErr || !newTp) {
            console.error(`[${runId}] Error inserting recovered payment for orphan ${orphanOrderId}:`, tpInsertErr)
            continue
          }

          const captureInfo = parseGatewayCaptureTime(verifyData)
          const captureTimeIso = captureInfo.capturedAt ? captureInfo.capturedAt.toISOString() : null

          // Dedicated atomic tournament settlement RPC (enforces global UTR uniqueness in payment_settlements)
          const { data: settleResult, error: settleRpcError } = await supabaseAdmin.rpc(
            'verify_and_settle_tournament_payment',
            {
              p_payment_id: newTp.id,
              p_provider_order_id: orphanOrderId,
              p_provider_payment_id: orphanPaymentRef,
              p_amount: expectedFee,
              p_currency: 'INR',
              p_metadata: {
                reconciled_by: runId,
                reconciled_from_orphan: true,
                reconciled_amount: verifiedAmount,
                gateway_payment_id: gatewayFields.gatewayPaymentId,
                bank_utr: orphanBankUtr,
                gateway_transaction_id: orphanGatewayTxnId,
                payment_reference: orphanPaymentRef,
                utr: orphanBankUtr,
                captured_at: captureTimeIso,
                capture_time_trusted: captureInfo.isTrusted,
                raw_capture_time: captureInfo.raw,
              },
            }
          )

          if (settleRpcError || !settleResult?.success) {
            console.error(`[${runId}] Failed to settle orphan payment ${newTp.id}:`, settleRpcError || settleResult)
            const { error: orphanSettleFailErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: `Settlement RPC rejected: ${settleRpcError?.message || settleResult?.message}. Retained in UNRESOLVED status.`,
              })
              .eq('id', orphan.id)

            if (orphanSettleFailErr) {
              console.error(`[${runId}] Error updating settlement rejection for orphan ${orphan.id}:`, orphanSettleFailErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_SETTLEMENT_FAILED', error: settleRpcError?.message || settleResult?.message })
            continue
          }

          // Check deadline & match start
          const isClosedAtPayment = isTournamentRegistrationClosed(
            tourney,
            captureInfo.isTrusted ? captureInfo.capturedAt : null
          )

          if (isClosedAtPayment) {
            const { error: deadlineFlagErr } = await supabaseAdmin
              .from('tournament_payments')
              .update({
                metadata: {
                  reconciled_from_orphan: true,
                  flagged_for_review: true,
                  review_reason: 'CAPTURED_AFTER_DEADLINE',
                  review_status: 'PENDING_ADMIN_REVIEW',
                  deadline_details: {
                    registration_end: tourney?.registration_end || null,
                    captured_at: captureTimeIso,
                    evaluated_at: new Date().toISOString(),
                  },
                },
                updated_at: new Date().toISOString(),
              })
              .eq('id', newTp.id)

            if (deadlineFlagErr) {
              console.error(`[${runId}] Error flagging deadline payment ${newTp.id}:`, deadlineFlagErr)
            }

            // Blocker 3: DO NOT mark orphan RECONCILED when deadline was missed and player is not registered!
            const { error: orphanDeadlineErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: `Payment settled (${newTp.id}), but registration deadline was passed prior to capture. Retained in UNRESOLVED status for admin review/refund.`,
              })
              .eq('id', orphan.id)

            if (orphanDeadlineErr) {
              console.error(`[${runId}] Error updating deadline notes for orphan ${orphan.id}:`, orphanDeadlineErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_SETTLED_DEADLINE_PASSED_HELD_FOR_REVIEW' })
            continue
          }

          const matchStart = parseTournamentDeadline(tourney?.start_date, tourney?.start_time)
          const isMatchStarted = matchStart ? Date.now() >= matchStart.getTime() : false

          if (isMatchStarted || tourney?.status === 'Live' || tourney?.status === 'Completed') {
            const { error: matchStartFlagErr } = await supabaseAdmin
              .from('tournament_payments')
              .update({
                metadata: {
                  reconciled_from_orphan: true,
                  flagged_for_review: true,
                  review_reason: 'TOURNAMENT_STARTED_BEFORE_DELIVERY',
                  review_status: 'PENDING_ADMIN_REVIEW',
                },
                updated_at: new Date().toISOString(),
              })
              .eq('id', newTp.id)

            if (matchStartFlagErr) {
              console.error(`[${runId}] Error flagging match start payment ${newTp.id}:`, matchStartFlagErr)
            }

            // Blocker 3: DO NOT mark orphan RECONCILED when match already started!
            const { error: orphanStartedErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: `Payment settled (${newTp.id}), but match was already started prior to recovery. Retained in UNRESOLVED status for admin review.`,
              })
              .eq('id', orphan.id)

            if (orphanStartedErr) {
              console.error(`[${runId}] Error updating match started notes for orphan ${orphan.id}:`, orphanStartedErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_SETTLED_MATCH_STARTED_HELD_FOR_REVIEW' })
            continue
          }

          // Blocker 3: Trigger headless registration recovery and strictly verify RPC result!
          // NEVER mark an orphan RECONCILED when registration recovery fails!
          const { data: recRes, error: recoveryErr } = await supabaseAdmin.rpc(
            'recover_tournament_registration_from_payment',
            { p_payment_id: newTp.id }
          )

          const isRecoveryComplete = !recoveryErr && recRes && (
            recRes.recovered === true ||
            recRes.status === 'CONSUMED' ||
            Boolean(recRes.registration_id) ||
            recRes.idempotent_replay === true
          )

          if (!isRecoveryComplete) {
            const failureReason = recoveryErr?.message || recRes?.message || recRes?.error_code || 'Registration recovery incomplete'
            console.warn(`[${runId}] Registration recovery incomplete for orphan ${orphanOrderId}: ${failureReason}`)

            const { error: failFlagErr } = await supabaseAdmin
              .from('tournament_payments')
              .update({
                metadata: {
                  reconciled_from_orphan: true,
                  flagged_for_review: true,
                  review_reason: recoveryErr ? 'REGISTRATION_RECOVERY_RPC_ERROR' : (recRes?.error_code || 'REGISTRATION_RECOVERY_FAILED'),
                  review_status: 'PENDING_ADMIN_REVIEW',
                  recovery_error: failureReason,
                  recovery_details: recRes || null,
                },
                updated_at: new Date().toISOString(),
              })
              .eq('id', newTp.id)

            if (failFlagErr) {
              console.error(`[${runId}] Error flagging recovery failure for payment ${newTp.id}:`, failFlagErr)
            }

            // Retain in UNRESOLVED status so administrator can review!
            const { error: orphanHoldErr } = await supabaseAdmin
              .from('orphaned_webhook_events')
              .update({
                upstream_verification: verifyData,
                admin_notes: `Payment settled (${newTp.id}), but registration recovery failed: ${failureReason}. Retained in UNRESOLVED status for admin review.`,
              })
              .eq('id', orphan.id)

            if (orphanHoldErr) {
              console.error(`[${runId}] Error updating recovery failed orphan notes for ${orphan.id}:`, orphanHoldErr)
            }

            orphanHeldForReviewCount++
            auditLogs.push({
              order_id: orphanOrderId,
              action: 'ORPHAN_SETTLED_REGISTRATION_FAILED_HELD_FOR_REVIEW',
              error: failureReason,
            })
            continue // DO NOT proceed to mark RECONCILED!
          }

          // ONLY when recovery genuinely succeeded, mark orphan event as RECONCILED
          recoveredCount++
          const { error: orphanReconcileErr } = await supabaseAdmin
            .from('orphaned_webhook_events')
            .update({
              status: 'RECONCILED',
              resolved_at: new Date().toISOString(),
              upstream_verification: verifyData,
              admin_notes: `Reconciled, settled, and registration recovered successfully (${recRes.registration_id}).`,
            })
            .eq('id', orphan.id)

          if (orphanReconcileErr) {
            console.error(`[${runId}] Error marking orphan ${orphan.id} as RECONCILED:`, orphanReconcileErr)
          }

          orphanReconciledCount++
          verifiedCount++
          auditLogs.push({
            order_id: orphanOrderId,
            action: 'ORPHAN_RECONCILED_AND_SETTLED',
            registration_id: recRes.registration_id,
          })
        } else if (FAMGATEWAY_EXPIRED_STATUSES.has(gatewayStatus) || FAMGATEWAY_FAILED_STATUSES.has(gatewayStatus) || FAMGATEWAY_CANCELLED_STATUSES.has(gatewayStatus)) {
          const { error: orphanDismissErr } = await supabaseAdmin
            .from('orphaned_webhook_events')
            .update({
              status: 'DISMISSED',
              resolved_at: new Date().toISOString(),
              upstream_verification: verifyData,
              admin_notes: `Gateway reported terminal non-success status: ${gatewayStatus}.`,
            })
            .eq('id', orphan.id)

          if (orphanDismissErr) {
            console.error(`[${runId}] Error dismissing orphan ${orphan.id}:`, orphanDismissErr)
          }

          orphanDismissedCount++
          auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_DISMISSED_GATEWAY_TERMINAL', gateway_status: gatewayStatus })
        }
      } catch (orphanEx: any) {
        console.error(`[${runId}] Exception reconciling orphan ${orphanOrderId}:`, orphanEx)
        auditLogs.push({ order_id: orphanOrderId, action: 'ORPHAN_EXCEPTION', error: orphanEx.message })
      }
    }

    // 5. Reconcile stale PENDING wallet top-up orders
    let walletScannedCount = 0
    let walletSettledCount = 0
    let walletFailedCount = 0

    const { data: pendingTopups, error: pendingTopupsErr } = await supabaseAdmin
      .from('wallet_topups')
      .select('id, user_id, wallet_id, amount, currency, provider, provider_order_id, status, created_at')
      .eq('provider', 'FAMGATEWAY')
      .eq('status', 'PENDING')
      .lte('created_at', fiveMinutesAgo)
      .gte('created_at', twentyFourHoursAgo)
      .order('created_at', { ascending: true })
      .limit(50)

    if (pendingTopupsErr) {
      console.error(`[${runId}] Error fetching pending wallet_topups:`, pendingTopupsErr.message)
    } else if (pendingTopups && pendingTopups.length > 0) {
      walletScannedCount = pendingTopups.length
      for (const topup of pendingTopups) {
        const topupOrderId = String(topup.provider_order_id || '').trim()
        if (!topupOrderId || topupOrderId.startsWith('INTENT_')) continue

        try {
          const verifyEndpoint = famgatewayApiUrl.includes('/verify-order.php')
            ? `${famgatewayApiUrl}?order_id=${encodeURIComponent(topupOrderId)}`
            : `${famgatewayApiUrl.replace(/\/+$/, '')}/verify-order.php?order_id=${encodeURIComponent(topupOrderId)}`

          const verifyRes = await fetch(verifyEndpoint, {
            method: 'GET',
            headers: {
              'X-Api-Key': famgatewayApiKey,
              'Content-Type': 'application/json',
              'User-Agent': 'MJ-Esports-Reconciler/1.0',
            },
            signal: AbortSignal.timeout(8000),
          })

          if (!verifyRes.ok) continue
          const verifyData = await verifyRes.json()
          const gatewayStatus = extractFamGatewayStatus(verifyData) || ''
          const gatewayFields = extractFamGatewayFields(verifyData)

          if (isFamGatewaySuccessfulStatus(gatewayStatus)) {
            const paidAmount = Number(gatewayFields.amount)
            const expectedAmount = Number(topup.amount)
            if (!Number.isFinite(paidAmount) || paidAmount <= 0 || Math.round(paidAmount * 100) !== Math.round(expectedAmount * 100)) {
              auditLogs.push({ order_id: topupOrderId, action: 'WALLET_AMOUNT_MISMATCH', expected: expectedAmount, got: paidAmount })
              continue
            }

            const paymentRef = getFamGatewaySettlementReference(gatewayFields)
            if (!paymentRef) {
              auditLogs.push({ order_id: topupOrderId, action: 'WALLET_MISSING_PAYMENT_REF' })
              continue
            }

            const { data: settleRes, error: settleErr } = await supabaseAdmin.rpc('settle_wallet_topup_v2', {
              p_topup_id: topup.id,
              p_provider_payment_id: paymentRef,
              p_provider_order_id: topupOrderId,
              p_metadata: {
                source: 'reconcile-famgateway-payments',
                run_id: runId,
                bank_utr: gatewayFields.bankUtr || null,
                gateway_transaction_id: gatewayFields.gatewayTransactionId || null,
              },
            })

            if (settleErr || !settleRes?.success) {
              auditLogs.push({
                order_id: topupOrderId,
                action: 'WALLET_SETTLEMENT_REJECTED',
                error: settleErr?.message || settleRes?.message,
              })
            } else {
              walletSettledCount++
              verifiedCount++
              auditLogs.push({ order_id: topupOrderId, action: 'WALLET_TOPUP_SETTLED', topup_id: topup.id })
            }
          } else if (
            FAMGATEWAY_EXPIRED_STATUSES.has(gatewayStatus) ||
            FAMGATEWAY_FAILED_STATUSES.has(gatewayStatus) ||
            FAMGATEWAY_CANCELLED_STATUSES.has(gatewayStatus)
          ) {
            await supabaseAdmin
              .from('wallet_topups')
              .update({ status: 'FAILED', updated_at: new Date().toISOString() })
              .eq('id', topup.id)
              .eq('status', 'PENDING')

            await supabaseAdmin
              .from('payment_orders')
              .update({ status: 'FAILED', updated_at: new Date().toISOString() })
              .eq('provider', 'FAMGATEWAY')
              .eq('provider_order_id', topupOrderId)

            walletFailedCount++
            auditLogs.push({ order_id: topupOrderId, action: 'WALLET_TOPUP_FAILED', gateway_status: gatewayStatus })
          }
        } catch (walletEx: any) {
          console.warn(`[${runId}] Exception reconciling wallet top-up ${topupOrderId}:`, walletEx?.message || walletEx)
        }
      }
    }

    const durationMs = Date.now() - startTime

    return new Response(
      JSON.stringify({
        success: true,
        run_id: runId,
        duration_ms: durationMs,
        summary: {
          scanned: orderList.length,
          verified: verifiedCount,
          recovered: recoveredCount,
          capacity_refunded_to_wallet: capacityRefundedCount,
          failed_or_expired: failedCount,
          still_pending: stillPendingCount,
          orphans_scanned: orphanScannedCount,
          orphans_reconciled: orphanReconciledCount,
          orphans_dismissed: orphanDismissedCount,
          orphans_held_for_review: orphanHeldForReviewCount,
          wallet_topups_scanned: walletScannedCount,
          wallet_topups_settled: walletSettledCount,
          wallet_topups_failed: walletFailedCount,
        },
        audit_logs: auditLogs,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error(`[${runId}] Fatal reconciliation exception:`, err)
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error', run_id: runId }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
