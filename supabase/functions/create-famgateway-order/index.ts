// Supabase Edge Function: create-famgateway-order
// Authoritative creation of FamGateway API v2 orders for tournament entry fees

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { enforceRateLimit, buildRateLimitResponse } from '../_shared/rateLimit.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, idempotency-key, x-idempotency-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

interface TournamentRegistrationStatus {
  id?: string
  status?: string | null
  registration_end?: string | null
  start_date?: string | null
  start_time?: string | null
}

function isTournamentRegistrationClosed(tourney?: TournamentRegistrationStatus | null): boolean {
  if (!tourney) return false

  // 1. Authoritative lifecycle status check (matches frontend TournamentContext & SQL rules)
  if (tourney.status && typeof tourney.status === 'string') {
    const normStatus = tourney.status.trim()
    if (normStatus && normStatus !== 'Registration Open') {
      return true
    }
  }

  // 2. Dedicated registration deadline timestamp check (if configured in schema)
  if (tourney.registration_end && typeof tourney.registration_end === 'string') {
    const regEnd = new Date(tourney.registration_end.trim())
    if (!isNaN(regEnd.getTime()) && regEnd.getTime() <= Date.now()) {
      return true
    }
  }

  // 3. Match kickoff fallback check (IST parse)
  if (tourney.start_date && typeof tourney.start_date === 'string') {
    const deadline = parseTournamentDeadline(tourney.start_date, tourney.start_time)
    if (deadline && deadline.getTime() <= Date.now()) {
      return true
    }
  }

  return false
}

/**
 * Generates a stable deterministic request idempotency key when the client does not provide one.
 * Binds user ID, tournament ID, and normalized registration parameters.
 */
async function generateStableIdempotencyKey(
  userId: string,
  tournamentId: string,
  registrationData?: any
): Promise<string> {
  const normUserId = String(userId || '').trim()
  const normTournId = String(tournamentId || '').trim()
  const cleanPhone = String(registrationData?.whatsappNumber || '').replace(/[^0-9]/g, '').slice(-10)
  const cleanUid = String(registrationData?.freeFireUid || registrationData?.captainUid || '').trim()
  const cleanTeam = String(registrationData?.teamName || registrationData?.name || '').trim().toLowerCase()

  const seed = `${normUserId}:${normTournId}:${cleanPhone}:${cleanUid}:${cleanTeam}`
  const encoder = new TextEncoder()
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(seed))
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16)
  return `fg_tourn_${normUserId.replace(/-/g, '').slice(0, 8)}_${hashHex}`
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

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || ''
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    const famgatewayApiKey = (Deno.env.get('FAMGATEWAY_API_KEY') || '').trim()
    const famgatewayApiUrl = (Deno.env.get('FAMGATEWAY_API_URL') || 'https://famgateway.in/api').trim()
    const famgatewayEnabled = (Deno.env.get('FAMGATEWAY_ENABLED') || 'false').trim().toLowerCase() === 'true'

    // 1. Authenticate caller strictly
    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser()

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: invalid or expired session' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 2. Parse request payload
    let body: any
    try {
      body = await req.json()
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON request payload' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { tournament_id, registration_data } = body

    if (!tournament_id) {
      return new Response(
        JSON.stringify({ error: 'tournament_id is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 3. Admin client for authoritative DB checks & payment recording
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    const orderRateCheck = await enforceRateLimit(
      supabaseAdmin,
      `create-famgateway-order:user:${user.id}`,
      10,
      60
    )
    if (!orderRateCheck.allowed) {
      return buildRateLimitResponse(
        orderRateCheck.retryAfterSeconds,
        corsHeaders,
        'Too many order creation attempts. Please wait a moment and try again.'
      )
    }

    const { data: tournament, error: tournError } = await supabaseAdmin
      .from('tournaments')
      .select('id, title, entry_fee, status, max_teams, registered_teams, registration_end, start_date, start_time')
      .eq('id', tournament_id)
      .single()

    if (tournError || !tournament) {
      return new Response(
        JSON.stringify({ error: 'Tournament not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (isTournamentRegistrationClosed(tournament)) {
      return new Response(
        JSON.stringify({ error: 'Tournament registration is closed or registration deadline has passed' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if ((tournament.registered_teams || 0) >= (tournament.max_teams || 32)) {
      return new Response(
        JSON.stringify({ error: 'Tournament slots are full' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if user is already registered for this tournament
    const { data: existingReg, error: regCheckErr } = await supabaseAdmin
      .from('tournament_registrations')
      .select('id, status')
      .eq('tournament_id', tournament_id)
      .eq('user_id', user.id)
      .neq('status', 'Rejected')
      .maybeSingle()

    if (regCheckErr) {
      console.error('[create-famgateway-order] Error checking existing registration:', regCheckErr)
    }

    if (existingReg) {
      return new Response(
        JSON.stringify({ error: 'You have already registered for this tournament' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 4. Authoritatively compute required entry fee (Never trust frontend amount)
    const rawFee = String(tournament.entry_fee || 'Free').trim()
    const digits = rawFee.replace(/[^0-9.]/g, '')
    const numericFee = rawFee.toLowerCase() === 'free' || !digits ? 0 : parseFloat(digits)

    if (numericFee <= 0) {
      return new Response(
        JSON.stringify({ error: 'This tournament is free. No payment order required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5. Compliance & Activation check
    if (!famgatewayEnabled) {
      return new Response(
        JSON.stringify({
          error: 'Payment gateway integration is currently undergoing compliance review. Please use wallet balance or contact support.',
          error_code: 'GATEWAY_COMPLIANCE_DISABLED',
        }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5.1 Fail-closed credential check: Reject missing, empty, or whitespace-only API keys
    if (!famgatewayApiKey) {
      console.error('[create-famgateway-order] FAMGATEWAY_API_KEY is not configured in Supabase Edge Function Secrets')
      return new Response(
        JSON.stringify({
          error: 'Payment gateway is temporarily misconfigured. Please contact support or use another payment method.',
          error_code: 'GATEWAY_SECRET_NOT_CONFIGURED',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5.2 Validate gateway API URL format
    try {
      const parsedApiUrl = new URL(famgatewayApiUrl)
      if (parsedApiUrl.protocol !== 'http:' && parsedApiUrl.protocol !== 'https:') {
        throw new Error('Invalid protocol')
      }
    } catch {
      console.error('[create-famgateway-order] FAMGATEWAY_API_URL is invalid:', famgatewayApiUrl)
      return new Response(
        JSON.stringify({
          error: 'Payment gateway service configuration is invalid. Please contact support.',
          error_code: 'GATEWAY_CONFIG_INVALID',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 6. Stable Request Idempotency & Concurrency Protection (Fix Blocker 1)
    // Accept client idempotency key from header or body, or derive deterministic key from request parameters
    const rawHeaderKey = req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key')
    const rawBodyKey = body?.idempotency_key || body?.client_idempotency_key
    let idempotencyKey: string

    if (typeof rawHeaderKey === 'string' && rawHeaderKey.trim().length > 0) {
      idempotencyKey = rawHeaderKey.trim().slice(0, 128)
    } else if (typeof rawBodyKey === 'string' && rawBodyKey.trim().length > 0) {
      idempotencyKey = rawBodyKey.trim().slice(0, 128)
    } else {
      idempotencyKey = await generateStableIdempotencyKey(user.id, tournament.id, registration_data)
    }

    // Check for existing order with this idempotency key OR active unexpired PENDING order (< 10 minutes old)
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const { data: existingPayments, error: existingPaymentErr } = await supabaseAdmin
      .from('tournament_payments')
      .select('id, provider, provider_order_id, amount, currency, status, idempotency_key, metadata, created_at')
      .or(`idempotency_key.eq.${idempotencyKey},and(tournament_id.eq.${tournament.id},user_id.eq.${user.id},provider.eq.FAMGATEWAY,status.eq.PENDING,created_at.gte.${tenMinutesAgo})`)
      .order('created_at', { ascending: false })
      .limit(1)

    if (existingPaymentErr) {
      console.error('[create-famgateway-order] Error checking existing payments:', existingPaymentErr)
    }

    const activePending = existingPayments && existingPayments.length > 0 ? existingPayments[0] : null

    if (activePending) {
      if (activePending.status === 'VERIFIED' || activePending.status === 'CONSUMED') {
        return new Response(
          JSON.stringify({
            error: 'A verified payment or registration already exists for this tournament request.',
            error_code: 'PAYMENT_ALREADY_SETTLED',
            payment_record_id: activePending.id,
            status: activePending.status,
          }),
          { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      if (activePending.status === 'PENDING' && activePending.provider_order_id && !activePending.provider_order_id.startsWith('INTENT_')) {
        const meta = activePending.metadata || {}
        return new Response(
          JSON.stringify({
            success: true,
            order_id: activePending.provider_order_id,
            orderId: activePending.provider_order_id,
            payment_record_id: activePending.id,
            paymentRecordId: activePending.id,
            amount: activePending.amount,
            payable_amount: meta.payable_amount || activePending.amount,
            payableAmount: meta.payable_amount || activePending.amount,
            currency: activePending.currency || 'INR',
            upi_intent: meta.upi_intent || null,
            upiIntent: meta.upi_intent || null,
            qr_url: meta.qr_url || null,
            qrUrl: meta.qr_url || null,
            qrCodeUrl: meta.qr_url || null,
            checkout_url: meta.checkout_url || null,
            checkoutUrl: meta.checkout_url || null,
            idempotent_replay: true,
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // If active intent is currently in flight (created < 30 seconds ago)
      if (activePending.status === 'PENDING' && activePending.provider_order_id?.startsWith('INTENT_')) {
        const intentAgeMs = Date.now() - new Date(activePending.created_at).getTime()
        if (intentAgeMs < 30000) {
          // In flight: wait 1 second to allow parallel request to finish
          await new Promise((resolve) => setTimeout(resolve, 1000))
          const { data: refreshedPayment } = await supabaseAdmin
            .from('tournament_payments')
            .select('id, provider, provider_order_id, amount, currency, status, metadata')
            .eq('id', activePending.id)
            .maybeSingle()

          if (refreshedPayment && refreshedPayment.provider_order_id && !refreshedPayment.provider_order_id.startsWith('INTENT_')) {
            const meta = refreshedPayment.metadata || {}
            return new Response(
              JSON.stringify({
                success: true,
                order_id: refreshedPayment.provider_order_id,
                orderId: refreshedPayment.provider_order_id,
                payment_record_id: refreshedPayment.id,
                paymentRecordId: refreshedPayment.id,
                amount: refreshedPayment.amount,
                payable_amount: meta.payable_amount || refreshedPayment.amount,
                payableAmount: meta.payable_amount || refreshedPayment.amount,
                currency: refreshedPayment.currency || 'INR',
                upi_intent: meta.upi_intent || null,
                upiIntent: meta.upi_intent || null,
                qr_url: meta.qr_url || null,
                qrUrl: meta.qr_url || null,
                qrCodeUrl: meta.qr_url || null,
                checkout_url: meta.checkout_url || null,
                checkoutUrl: meta.checkout_url || null,
                idempotent_replay: true,
              }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }

          return new Response(
            JSON.stringify({
              error: 'A payment order creation request is currently in progress. Please wait a moment.',
              error_code: 'CONCURRENT_ORDER_CREATION',
            }),
            { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
      }
    }

    // 6.1 Persist durable local payment intent in database BEFORE calling external FamGateway API
    // Database unique constraint on idempotency_key guarantees atomic concurrency serialization
    const intentOrderId = `INTENT_${idempotencyKey}`
    const { data: intentPayment, error: intentInsertError } = await supabaseAdmin
      .from('tournament_payments')
      .insert({
        tournament_id: tournament.id,
        user_id: user.id,
        provider: 'FAMGATEWAY',
        provider_order_id: intentOrderId,
        amount: numericFee,
        currency: 'INR',
        status: 'PENDING',
        idempotency_key: idempotencyKey,
        metadata: {
          payable_amount: numericFee,
          registration_data: registration_data || {},
          source: 'create-famgateway-order',
          stage: 'PAYMENT_INTENT_CREATED',
          intent_created_at: new Date().toISOString(),
        },
      })
      .select('id, provider, provider_order_id, amount, currency, status, metadata')
      .single()

    if (intentInsertError || !intentPayment) {
      // Concurrency race: Another concurrent worker inserted this idempotency key simultaneously
      if (intentInsertError && (intentInsertError.code === '23505' || /duplicate key|unique constraint/i.test(intentInsertError.message || ''))) {
        console.warn(`[create-famgateway-order] Database unique constraint prevented duplicate intent for key: ${idempotencyKey}`)
        const { data: concurrentPayment } = await supabaseAdmin
          .from('tournament_payments')
          .select('id, provider, provider_order_id, amount, currency, status, metadata')
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle()

        if (concurrentPayment) {
          if (concurrentPayment.provider_order_id && !concurrentPayment.provider_order_id.startsWith('INTENT_')) {
            const meta = concurrentPayment.metadata || {}
            return new Response(
              JSON.stringify({
                success: true,
                order_id: concurrentPayment.provider_order_id,
                orderId: concurrentPayment.provider_order_id,
                payment_record_id: concurrentPayment.id,
                paymentRecordId: concurrentPayment.id,
                amount: concurrentPayment.amount,
                payable_amount: meta.payable_amount || concurrentPayment.amount,
                payableAmount: meta.payable_amount || concurrentPayment.amount,
                currency: concurrentPayment.currency || 'INR',
                upi_intent: meta.upi_intent || null,
                upiIntent: meta.upi_intent || null,
                qr_url: meta.qr_url || null,
                qrUrl: meta.qr_url || null,
                qrCodeUrl: meta.qr_url || null,
                checkout_url: meta.checkout_url || null,
                checkoutUrl: meta.checkout_url || null,
                idempotent_replay: true,
              }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }

          return new Response(
            JSON.stringify({
              error: 'Concurrent payment order creation in progress. Please wait a moment.',
              error_code: 'CONCURRENT_REQUEST_IN_FLIGHT',
            }),
            { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
      }

      console.error('[create-famgateway-order] Fail-closed: Failed to persist local payment intent in database:', intentInsertError)
      return new Response(
        JSON.stringify({
          error: 'Failed to initialize local payment intent in database. Please try again.',
          error_code: 'DATABASE_INTENT_FAILED',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const markIntentFailed = async (errCode: string, errMsg: string) => {
      try {
        const { error: failUpdateErr } = await supabaseAdmin
          .from('tournament_payments')
          .update({
            status: 'FAILED',
            updated_at: new Date().toISOString(),
            metadata: {
              ...(intentPayment.metadata || {}),
              stage: 'GATEWAY_CREATION_FAILED',
              failed_at: new Date().toISOString(),
              error_code: errCode,
              error_message: errMsg,
            },
          })
          .eq('id', intentPayment.id)

        if (failUpdateErr) {
          console.error('[create-famgateway-order] Failed to update intent status to FAILED:', failUpdateErr)
        }
      } catch (dbErr: any) {
        console.error('[create-famgateway-order] Exception updating intent status to FAILED:', dbErr)
      }
    }

    // 7. Call FamGateway API v2: POST /api/create-order.php
    let orderId: string
    let payableAmount: number = numericFee
    let upiIntent: string | null = null
    let qrUrl: string | null = null
    let checkoutUrl: string | null = null
    let expiresAt: string | null = null

    const cleanPhone = String(registration_data?.whatsappNumber || '').replace(/[^0-9]/g, '').slice(-10)
    const cleanName = String(registration_data?.captainName || registration_data?.name || user.email?.split('@')[0] || 'MJ Player').slice(0, 60)
    const cleanEmail = String(registration_data?.email || user.email || '').trim().slice(0, 100)

    const famgatewayRedirectEnv = (Deno.env.get('FAMGATEWAY_REDIRECT_URL') || '').trim()
    const requestOrigin = (req.headers.get('origin') || req.headers.get('referer') || '').trim()

    let redirectUrl = `https://mjesports.in/tournaments/${encodeURIComponent(String(tournament_id))}`
    const candidateRedirect = famgatewayRedirectEnv || requestOrigin
    if (candidateRedirect) {
      try {
        const parsed = new URL(candidateRedirect)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          if (parsed.pathname && parsed.pathname !== '/') {
            redirectUrl = parsed.toString()
          } else {
            redirectUrl = `${parsed.origin}/tournaments/${encodeURIComponent(String(tournament_id))}`
          }
        }
      } catch {
        // fallback remains valid URL
      }
    }
    try {
      new URL(redirectUrl)
    } catch {
      redirectUrl = 'https://mjesports.in/tournaments'
    }

    let webhookUrl = ''
    if (supabaseUrl) {
      try {
        const parsedWebhook = new URL(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/famgateway-webhook`)
        if (parsedWebhook.protocol === 'http:' || parsedWebhook.protocol === 'https:') {
          webhookUrl = parsedWebhook.toString()
        }
      } catch {
        webhookUrl = ''
      }
    }

    const fgPayload: Record<string, any> = {
      api_key: famgatewayApiKey,
      amount: numericFee,
      customer_name: cleanName,
      customer_email: cleanEmail,
      redirect_url: redirectUrl,
    }
    if (cleanPhone.length === 10) {
      fgPayload.customer_phone = cleanPhone
    }
    if (webhookUrl) {
      fgPayload.webhook_url = webhookUrl
    }

    let orderEndpoint = `${famgatewayApiUrl.replace(/\/+$/, '')}/create-order.php`
    if (famgatewayApiUrl.endsWith('/create-order.php') || famgatewayApiUrl.endsWith('/create-order')) {
      orderEndpoint = famgatewayApiUrl
    }

    // Call FamGateway API with AbortController for network timeout handling
    const abortController = new AbortController()
    const timeoutId = setTimeout(() => abortController.abort(), 15000)

    let fgRes: Response
    try {
      fgRes = await fetch(orderEndpoint, {
        method: 'POST',
        headers: {
          'X-Api-Key': famgatewayApiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'MJ-Esports-Backend/1.0',
        },
        body: JSON.stringify(fgPayload),
        signal: abortController.signal,
      })
    } catch (fetchErr: any) {
      clearTimeout(timeoutId)
      const isTimeout = fetchErr.name === 'AbortError' || /timeout|timed out/i.test(fetchErr.message || '')
      console.error(`[create-famgateway-order] Gateway request failed [isTimeout=${isTimeout}]:`, fetchErr.message)

      if (isTimeout) {
        // REQUIREMENT: Handle uncertain gateway network timeouts without marking potentially captured orders FAILED.
        // Gateway may have created order upstream. Preserve intent in PENDING state so reconciler can recover.
        const { error: timeoutUpdateErr } = await supabaseAdmin
          .from('tournament_payments')
          .update({
            updated_at: new Date().toISOString(),
            metadata: {
              ...(intentPayment.metadata || {}),
              stage: 'GATEWAY_TIMEOUT_PENDING_RECONCILIATION',
              timeout_at: new Date().toISOString(),
              error_code: 'GATEWAY_NETWORK_TIMEOUT',
              error_message: 'Request to gateway timed out. Intent preserved in PENDING state for background reconciliation.',
            },
          })
          .eq('id', intentPayment.id)

        if (timeoutUpdateErr) {
          console.error('[create-famgateway-order] Error recording timeout metadata on intent:', timeoutUpdateErr)
        }

        return new Response(
          JSON.stringify({
            error: 'Payment gateway request timed out. If money was debited, it will be automatically reconciled.',
            error_code: 'GATEWAY_TIMEOUT',
            recoverable: true,
          }),
          { status: 504, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      await markIntentFailed('GATEWAY_NETWORK_ERROR', 'Network connection to payment gateway failed')
      return new Response(
        JSON.stringify({
          error: 'Unable to connect to payment gateway service. Please check connection and try again.',
          error_code: 'GATEWAY_NETWORK_ERROR',
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } finally {
      clearTimeout(timeoutId)
    }

    if (!fgRes.ok) {
      let rawErrorText = ''
      let upstreamMessage = 'Gateway rejected order request'
      try {
        rawErrorText = await fgRes.text()
        const parsed = JSON.parse(rawErrorText)
        upstreamMessage = parsed.message || parsed.error || parsed.status || rawErrorText
      } catch {
        upstreamMessage = rawErrorText.slice(0, 200) || 'Unknown gateway error'
      }

      const sanitizedMsg = String(upstreamMessage)
        .replace(/(?:key|token|secret|authorization|bearer)[=:\s"]+[^",\s\}]+/gi, '[REDACTED_CREDENTIAL]')
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[REDACTED_EMAIL]')
        .replace(/\b\d{10,12}\b/g, '[REDACTED_PHONE]')
        .slice(0, 250)

      console.error(`[create-famgateway-order] Upstream FamGateway error [HTTP ${fgRes.status}]: ${sanitizedMsg}`)

      let errorCode = 'GATEWAY_ERROR'
      let userMessage = 'Failed to initialize payment session with gateway'

      if (fgRes.status === 401) {
        errorCode = 'GATEWAY_AUTH_ERROR'
        userMessage = 'Payment gateway authentication failed. Please contact support or use another payment method.'
      } else if (fgRes.status === 403) {
        const isMerchantRestricted = /(inactive|restricted|suspended|merchant)/i.test(upstreamMessage)
        if (isMerchantRestricted) {
          errorCode = 'GATEWAY_MERCHANT_RESTRICTED'
          userMessage = 'Payment gateway merchant account is currently inactive or restricted.'
        } else {
          errorCode = 'GATEWAY_ACCESS_DENIED'
          userMessage = 'Payment gateway access denied. Please contact support or use another payment method.'
        }
      } else if (fgRes.status === 400) {
        errorCode = 'GATEWAY_INVALID_REQUEST'
        userMessage = 'Payment gateway rejected order parameters.'
      } else if (fgRes.status === 429) {
        errorCode = 'GATEWAY_RATE_LIMITED'
        userMessage = 'Payment gateway rate limit reached. Please try again in a few moments.'
      } else if (fgRes.status >= 500) {
        errorCode = 'GATEWAY_UPSTREAM_UNAVAILABLE'
        userMessage = 'Payment gateway service is currently unavailable. Please try again later.'
      }

      await markIntentFailed(errorCode, userMessage)

      return new Response(
        JSON.stringify({
          error: userMessage,
          error_code: errorCode,
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    let fgData: any = {}
    try {
      fgData = await fgRes.json()
    } catch {
      console.error('[create-famgateway-order] Gateway returned non-JSON response')
      await markIntentFailed('GATEWAY_MALFORMED_RESPONSE', 'Gateway returned non-JSON response')
      return new Response(
        JSON.stringify({
          error: 'Gateway returned non-JSON response',
          error_code: 'GATEWAY_MALFORMED_RESPONSE',
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const orderData = fgData?.data || fgData

    orderId = orderData.order_id || orderData.orderId
    if (!orderId) {
      console.error('[create-famgateway-order] Gateway response missing order_id')
      await markIntentFailed('GATEWAY_EMPTY_ORDER_ID', 'Gateway returned empty order reference')
      return new Response(
        JSON.stringify({
          error: 'Gateway returned empty order reference',
          error_code: 'GATEWAY_EMPTY_ORDER_ID',
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // REQUIREMENT: Validate gateway payable amount strictly
    const rawPayable = orderData.payable_amount ?? orderData.payableAmount ?? orderData.amount
    let parsedPayable = numericFee
    if (rawPayable !== undefined && rawPayable !== null && rawPayable !== '') {
      const num = Number(rawPayable)
      if (!Number.isFinite(num) || isNaN(num) || num <= 0) {
        console.error(`[create-famgateway-order] Gateway returned invalid non-positive amount: ${rawPayable}`)
        await markIntentFailed('GATEWAY_INVALID_AMOUNT', `Gateway returned invalid payable amount: ${rawPayable}`)
        return new Response(
          JSON.stringify({
            error: 'Payment gateway returned an invalid payable amount.',
            error_code: 'GATEWAY_INVALID_AMOUNT',
          }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      parsedPayable = num
    }

    // Exact paise match check between gateway payable amount and tournament fee
    const expectedPaise = Math.round(numericFee * 100)
    const payablePaise = Math.round(parsedPayable * 100)
    if (payablePaise !== expectedPaise) {
      console.error(`[create-famgateway-order] Gateway payable amount mismatch: expected â‚¹${numericFee}, got â‚¹${parsedPayable}`)
      await markIntentFailed('GATEWAY_AMOUNT_MISMATCH', `Gateway amount â‚¹${parsedPayable} does not match tournament entry fee â‚¹${numericFee}`)
      return new Response(
        JSON.stringify({
          error: `Payment gateway amount mismatch: expected â‚¹${numericFee}, received â‚¹${parsedPayable}.`,
          error_code: 'GATEWAY_AMOUNT_MISMATCH',
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    payableAmount = parsedPayable
    upiIntent = orderData.upi_intent || orderData.upiIntent || null
    qrUrl = orderData.qr_url || orderData.qrCodeUrl || orderData.qrUrl || null
    checkoutUrl = orderData.checkout_url || orderData.checkoutUrl || null
    expiresAt = orderData.expires_at_ist || orderData.expiresAt || null

    // 8. Register order in shared public.payment_orders registry (Fix Blocker 5)
    // Fail safely if payment_orders persistence fails; preserve recoverable state and do not return normal success!
    const { error: regError } = await supabaseAdmin
      .from('payment_orders')
      .upsert({
        provider: 'FAMGATEWAY',
        provider_order_id: orderId,
        category: 'TOURNAMENT',
        user_id: user.id,
        amount: numericFee,
        currency: 'INR',
        status: 'PENDING',
        metadata: {
          tournament_id: tournament.id,
          payable_amount: payableAmount,
          idempotency_key: idempotencyKey,
          intent_payment_id: intentPayment.id,
          registration_data: registration_data || {},
        },
      }, { onConflict: 'provider,provider_order_id' })

    if (regError) {
      console.error('[create-famgateway-order] CRITICAL: payment_orders registry persistence failed:', regError.message)

      // 1. Preserve recoverable state in orphaned_webhook_events
      try {
        const { error: orphanRecordErr } = await supabaseAdmin
          .from('orphaned_webhook_events')
          .upsert({
            order_id: orderId,
            amount: numericFee,
            payload: {
              error: 'PAYMENT_ORDERS_REGISTRY_FAILED',
              db_error: regError.message,
              tournament_id: tournament.id,
              user_id: user.id,
              registration_data: registration_data || {},
              idempotency_key: idempotencyKey,
              intent_payment_id: intentPayment.id,
              gateway_data: fgData,
            },
            status: 'UNRESOLVED',
            admin_notes: `CRITICAL: Order ${orderId} created on FamGateway, but payment_orders registry persistence failed: ${regError.message}. Local intent ${intentPayment.id} preserved for reconciler recovery.`,
          }, { onConflict: 'order_id' })

        if (orphanRecordErr) {
          console.error('[create-famgateway-order] Failed to record emergency orphan event for registry failure:', orphanRecordErr)
        }
      } catch (orphanErr: any) {
        console.error('[create-famgateway-order] Exception recording emergency orphan event:', orphanErr)
      }

      // 2. Preserve error state on tournament_payments intent row
      const { error: intentUpdateErr } = await supabaseAdmin
        .from('tournament_payments')
        .update({
          provider_order_id: orderId,
          updated_at: new Date().toISOString(),
          metadata: {
            ...(intentPayment.metadata || {}),
            stage: 'PAYMENT_ORDERS_PERSISTENCE_FAILED',
            error_code: 'PAYMENT_ORDERS_REGISTRY_FAILED',
            registry_error: regError.message,
            order_id: orderId,
          },
        })
        .eq('id', intentPayment.id)

      if (intentUpdateErr) {
        console.error('[create-famgateway-order] Failed to update intent row with registry error:', intentUpdateErr)
      }

      // 3. Fail safely: DO NOT return normal success! Return 500 error indicating recovery is required
      return new Response(
        JSON.stringify({
          error: 'Payment order created with gateway but failed to record in central registry. Payment will be recovered automatically.',
          error_code: 'PAYMENT_ORDERS_REGISTRY_FAILED',
          order_id: orderId,
          recoverable: true,
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 9. Update local payment intent to confirmed gateway order (Fail-closed check)
    const { data: paymentRecord, error: updateError } = await supabaseAdmin
      .from('tournament_payments')
      .update({
        provider_order_id: orderId,
        status: 'PENDING',
        metadata: {
          payable_amount: payableAmount,
          upi_intent: upiIntent,
          qr_url: qrUrl,
          checkout_url: checkoutUrl,
          expires_at_ist: expiresAt,
          registration_data: registration_data || {},
          source: 'create-famgateway-order',
          stage: 'GATEWAY_ORDER_CONFIRMED',
          idempotency_key: idempotencyKey,
          gateway_confirmed_at: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', intentPayment.id)
      .select('id, provider, provider_order_id, amount, currency, status')
      .single()

    if (updateError || !paymentRecord) {
      console.error(`[create-famgateway-order] CRITICAL: Order ${orderId} created on FamGateway but database update failed:`, updateError)

      try {
        const { error: orphanSyncErr } = await supabaseAdmin
          .from('orphaned_webhook_events')
          .upsert({
            order_id: orderId,
            amount: numericFee,
            payload: {
              error: 'DATABASE_ORDER_SYNC_FAILED',
              db_error: updateError?.message,
              tournament_id: tournament.id,
              user_id: user.id,
              registration_data: registration_data || {},
              idempotency_key: idempotencyKey,
              intent_payment_id: intentPayment.id,
              gateway_data: fgData,
            },
            status: 'UNRESOLVED',
            admin_notes: 'CRITICAL: FamGateway created order but local database update failed. Flagged for reconciler automatic recovery.',
          }, { onConflict: 'order_id' })

        if (orphanSyncErr) {
          console.error('[create-famgateway-order] Error recording orphan event on sync failure:', orphanSyncErr)
        }
      } catch (orphanErr: any) {
        console.error('[create-famgateway-order] Failed to record emergency orphan event:', orphanErr)
      }

      return new Response(
        JSON.stringify({
          error: 'Payment order created with gateway but failed to sync locally. Payment recovery will reconcile automatically.',
          error_code: 'DATABASE_ORDER_SYNC_FAILED',
          order_id: orderId,
          recoverable: true,
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({
        success: true,
        order_id: orderId,
        orderId: orderId,
        payment_record_id: paymentRecord.id,
        paymentRecordId: paymentRecord.id,
        amount: numericFee,
        payable_amount: payableAmount,
        payableAmount: payableAmount,
        currency: 'INR',
        upi_intent: upiIntent,
        upiIntent: upiIntent,
        qr_url: qrUrl,
        qrUrl: qrUrl,
        qrCodeUrl: qrUrl,
        checkout_url: checkoutUrl,
        checkoutUrl: checkoutUrl,
        expires_at: expiresAt,
        expiresAt: expiresAt,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error('[create-famgateway-order Exception]:', err)
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

