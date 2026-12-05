// Supabase Edge Function: create-wallet-topup-order
// Authoritative creation of FamGateway API v2 orders for wallet top-ups (Phase 8H)

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  return new Response(
    JSON.stringify({
      error: 'Wallet top-ups are temporarily paused',
      error_code: 'WALLET_PAUSED',
    }),
    { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )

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

    // Phase 8H Guarded Feature Flag: defaults to false (disabled)
    const famgatewayWalletEnabled = (Deno.env.get('FAMGATEWAY_WALLET_ENABLED') || 'false').trim().toLowerCase() === 'true'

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

    // 2. Server-Side Guard: Reject top-ups when feature flag is disabled
    if (!famgatewayWalletEnabled) {
      return new Response(
        JSON.stringify({
          error: 'Online wallet top-up is currently undergoing compliance review and is temporarily disabled. Please pay entry fees directly via UPI during tournament slot booking.',
          error_code: 'WALLET_TOPUP_DISABLED',
        }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 3. Fail-closed credential check: Reject missing, empty, or whitespace-only API keys
    if (!famgatewayApiKey) {
      console.error('[create-wallet-topup-order] FAMGATEWAY_API_KEY is not configured in Supabase Edge Function Secrets')
      return new Response(
        JSON.stringify({
          error: 'Payment gateway is temporarily misconfigured. Please contact support.',
          error_code: 'GATEWAY_SECRET_NOT_CONFIGURED',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 4. Validate gateway API URL format
    try {
      const parsedApiUrl = new URL(famgatewayApiUrl)
      if (parsedApiUrl.protocol !== 'http:' && parsedApiUrl.protocol !== 'https:') {
        throw new Error('Invalid protocol')
      }
    } catch {
      console.error('[create-wallet-topup-order] FAMGATEWAY_API_URL is invalid:', famgatewayApiUrl)
      return new Response(
        JSON.stringify({
          error: 'Payment gateway service configuration is invalid. Please contact support.',
          error_code: 'GATEWAY_CONFIG_INVALID',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5. Parse request payload
    let body: any
    try {
      body = await req.json()
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON request payload' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { amount, client_idempotency_key } = body

    // 6. Validate client_idempotency_key
    if (!client_idempotency_key || typeof client_idempotency_key !== 'string' || client_idempotency_key.trim().length === 0) {
      return new Response(
        JSON.stringify({ error: 'client_idempotency_key is required and must be a non-empty string' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    const cleanIdempotencyKey = client_idempotency_key.trim()
    if (cleanIdempotencyKey.length > 128) {
      return new Response(
        JSON.stringify({ error: 'client_idempotency_key exceeds maximum length of 128 characters' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 7. Validate amount precision and range: whole INR rupees only, ₹1 to ₹200
    if (amount === undefined || amount === null) {
      return new Response(
        JSON.stringify({ error: 'amount is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const rawAmountStr = String(amount).trim()
    const wholeRupeeRegex = /^\d+$/
    if (!wholeRupeeRegex.test(rawAmountStr)) {
      return new Response(
        JSON.stringify({ error: 'amount must be a whole INR number of rupees (no decimals or paise permitted)' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const numericAmount = parseInt(rawAmountStr, 10)
    if (isNaN(numericAmount) || numericAmount < 1 || numericAmount > 200) {
      return new Response(
        JSON.stringify({ error: 'amount must be between ₹1 and ₹200' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 8. Ensure user has a wallet via get_or_create_wallet() & verify ₹200 balance ceiling
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    const { data: walletData, error: walletError } = await supabaseClient.rpc('get_or_create_wallet')

    if (walletError || !walletData?.success || !walletData?.wallet?.id) {
      console.error('[create-wallet-topup-order] Failed to access user wallet:', walletError || walletData)
      return new Response(
        JSON.stringify({ error: 'Failed to access user wallet' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    const walletId = walletData.wallet.id
    const currentBalance = Number(walletData.wallet.balance || 0.0)

    if ((currentBalance + numericAmount) > 200.0) {
      const maxAllowed = Math.max(0, 200 - Math.floor(currentBalance))
      return new Response(
        JSON.stringify({
          error: `Top-up rejected: wallet balance cannot exceed ₹200. Current balance is ₹${Math.floor(currentBalance)}. Maximum allowed top-up is ₹${maxAllowed}.`,
          error_code: 'WALLET_LIMIT_EXCEEDED',
          current_balance: currentBalance,
          max_allowed_topup: maxAllowed,
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 9. Check for existing top-up order with this client_idempotency_key
    const { data: existingTopup, error: existingError } = await supabaseAdmin
      .from('wallet_topups')
      .select('id, provider, provider_order_id, razorpay_order_id, amount, currency, status, client_idempotency_key, metadata')
      .eq('user_id', user.id)
      .eq('client_idempotency_key', cleanIdempotencyKey)
      .maybeSingle()

    if (existingError) {
      console.error('[create-wallet-topup-order] Error checking existing topup:', existingError)
      return new Response(
        JSON.stringify({ error: 'Failed to verify idempotency state' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (existingTopup) {
      if (existingTopup.status === 'PENDING') {
        const meta = existingTopup.metadata || {}
        return new Response(
          JSON.stringify({
            success: true,
            order_id: existingTopup.provider_order_id || existingTopup.razorpay_order_id,
            amount: Number(existingTopup.amount),
            payable_amount: meta.payable_amount || Number(existingTopup.amount),
            currency: existingTopup.currency || 'INR',
            upi_intent: meta.upi_intent || null,
            qr_url: meta.qr_url || null,
            checkout_url: meta.checkout_url || null,
            topup_id: existingTopup.id,
            idempotent_replay: true,
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      } else if (existingTopup.status === 'COMPLETED') {
        return new Response(
          JSON.stringify({ error: 'This top-up request has already been completed.' }),
          { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      } else {
        return new Response(
          JSON.stringify({
            error: `This top-up request is in terminal state '${existingTopup.status}'. Please initiate a new top-up.`,
          }),
          { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    // 10. Call FamGateway API v2: POST /api/create-order.php
    let orderId: string
    let payableAmount: number = numericAmount
    let upiIntent: string | null = null
    let qrUrl: string | null = null
    let checkoutUrl: string | null = null
    let expiresAt: string | null = null

    const cleanName = String(user.user_metadata?.full_name || user.email?.split('@')[0] || 'MJ Player').slice(0, 60)
    const cleanEmail = String(user.email || '').trim().slice(0, 100)
    const cleanPhone = String(user.phone || user.user_metadata?.phone || '').replace(/[^0-9]/g, '').slice(-10)

    let redirectUrl = 'https://mjesports.in/wallet'
    const famgatewayRedirectEnv = (Deno.env.get('FAMGATEWAY_REDIRECT_URL') || '').trim()
    const requestOrigin = (req.headers.get('origin') || req.headers.get('referer') || '').trim()
    const candidateRedirect = famgatewayRedirectEnv || requestOrigin
    if (candidateRedirect) {
      try {
        const parsed = new URL(candidateRedirect)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          redirectUrl = `${parsed.origin}/wallet`
        }
      } catch {
        redirectUrl = 'https://mjesports.in/wallet'
      }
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
      amount: numericAmount,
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

    const fgRes = await fetch(orderEndpoint, {
      method: 'POST',
      headers: {
        'X-Api-Key': famgatewayApiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'MJ-Esports-Backend/1.0',
      },
      body: JSON.stringify(fgPayload),
    })

    if (!fgRes.ok) {
      let rawErrorText = ''
      let upstreamMessage = 'Gateway rejected wallet top-up order request'
      try {
        rawErrorText = await fgRes.text()
        const parsed = JSON.parse(rawErrorText)
        upstreamMessage = parsed.message || parsed.error || parsed.status || rawErrorText
      } catch {
        upstreamMessage = rawErrorText.slice(0, 200) || 'Unknown gateway error'
      }

      console.error(`[create-wallet-topup-order] Upstream FamGateway error [HTTP ${fgRes.status}]: ${upstreamMessage.slice(0, 150)}`)

      let errorCode = 'GATEWAY_ERROR'
      let userMessage = 'Failed to initialize wallet top-up session with payment gateway'

      if (fgRes.status === 401) {
        errorCode = 'GATEWAY_AUTH_ERROR'
        userMessage = 'Payment gateway authentication failed. Please contact support.'
      } else if (fgRes.status === 403) {
        errorCode = 'GATEWAY_ACCESS_DENIED'
        userMessage = 'Payment gateway access denied. Please contact support.'
      } else if (fgRes.status === 400) {
        errorCode = 'GATEWAY_INVALID_REQUEST'
        userMessage = 'Payment gateway rejected order parameters.'
      } else if (fgRes.status === 429) {
        errorCode = 'GATEWAY_RATE_LIMITED'
        userMessage = 'Payment gateway rate limit reached. Please try again in a moment.'
      } else if (fgRes.status >= 500) {
        errorCode = 'GATEWAY_UPSTREAM_UNAVAILABLE'
        userMessage = 'Payment gateway service is currently unavailable. Please try again later.'
      }

      return new Response(
        JSON.stringify({ error: userMessage, error_code: errorCode }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    let fgData: any = {}
    try {
      fgData = await fgRes.json()
    } catch {
      console.error('[create-wallet-topup-order] Gateway returned non-JSON response')
      return new Response(
        JSON.stringify({ error: 'Gateway returned non-JSON response', error_code: 'GATEWAY_MALFORMED_RESPONSE' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const orderData = fgData?.data || fgData
    orderId = orderData.order_id
    if (!orderId) {
      console.error('[create-wallet-topup-order] Gateway response missing order_id')
      return new Response(
        JSON.stringify({ error: 'Gateway returned empty order reference', error_code: 'GATEWAY_EMPTY_ORDER_ID' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const rawPayable = orderData.payable_amount ?? orderData.payableAmount ?? orderData.amount
    let parsedPayable = numericAmount
    if (rawPayable !== undefined && rawPayable !== null && rawPayable !== '') {
      const num = Number(rawPayable)
      if (!Number.isFinite(num) || isNaN(num) || num <= 0) {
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

    if (Math.round(parsedPayable * 100) !== Math.round(numericAmount * 100)) {
      console.error(`[create-wallet-topup-order] Gateway payable amount mismatch: expected ₹${numericAmount}, got ₹${parsedPayable}`)
      return new Response(
        JSON.stringify({
          error: `Payment gateway amount mismatch: expected ₹${numericAmount}, received ₹${parsedPayable}.`,
          error_code: 'GATEWAY_AMOUNT_MISMATCH',
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    payableAmount = parsedPayable
    upiIntent = orderData.upi_intent || null
    qrUrl = orderData.qr_url || null
    checkoutUrl = orderData.checkout_url || null
    expiresAt = orderData.expires_at_ist || null

    // 11. Register order in shared public.payment_orders registry (fail-closed)
    const { error: regError } = await supabaseAdmin
      .from('payment_orders')
      .upsert({
        provider: 'FAMGATEWAY',
        provider_order_id: orderId,
        category: 'WALLET',
        user_id: user.id,
        amount: numericAmount,
        currency: 'INR',
        status: 'PENDING',
        metadata: {
          payable_amount: payableAmount,
          client_idempotency_key: cleanIdempotencyKey,
        },
      }, { onConflict: 'provider,provider_order_id' })

    if (regError) {
      console.error('[create-wallet-topup-order] CRITICAL: payment_orders registry persistence failed:', regError.message)
      return new Response(
        JSON.stringify({
          error: 'Failed to record payment order in central registry. Please try again.',
          error_code: 'PAYMENT_ORDERS_REGISTRY_FAILED',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 12. Record PENDING top-up in public.wallet_topups
    const { data: newTopup, error: insertError } = await supabaseAdmin
      .from('wallet_topups')
      .insert({
        user_id: user.id,
        wallet_id: walletId,
        amount: numericAmount,
        currency: 'INR',
        client_idempotency_key: cleanIdempotencyKey,
        provider: 'FAMGATEWAY',
        provider_order_id: orderId,
        razorpay_order_id: orderId,
        status: 'PENDING',
        metadata: {
          payable_amount: payableAmount,
          upi_intent: upiIntent,
          qr_url: qrUrl,
          checkout_url: checkoutUrl,
          expires_at_ist: expiresAt,
          source: 'create-wallet-topup-order',
        },
      })
      .select('id, provider, provider_order_id, amount, currency, status')
      .single()

    if (insertError) {
      console.error('[Database wallet_topups Insertion Error]:', insertError)
      return new Response(
        JSON.stringify({ error: 'Failed to record pending top-up in database' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({
        success: true,
        order_id: orderId,
        amount: numericAmount,
        payable_amount: payableAmount,
        currency: 'INR',
        upi_intent: upiIntent,
        qr_url: qrUrl,
        checkout_url: checkoutUrl,
        expires_at: expiresAt,
        topup_id: newTopup.id,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error('[create-wallet-topup-order Exception]:', err)
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
