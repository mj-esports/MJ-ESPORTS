// Supabase Edge Function: verify-wallet-topup
// Server-side FamGateway verification & atomic settlement for wallet top-ups (Phase 8H)

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const FAMGATEWAY_SUCCESS_STATUSES = new Set(['success', 'paid', 'captured', 'completed'])

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/**
 * Constant-time comparison between two ASCII/hex strings to prevent timing side-channel attacks.
 */
function constantTimeCompare(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let mismatch = 0
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return mismatch === 0
}

/**
 * Computes HMAC-SHA256 and verifies against expected hex signature using constant-time comparison.
 */
async function verifyHmacSha256(data: string, signature: string, secret: string): Promise<boolean> {
  if (!secret || !secret.trim() || !signature || !signature.trim() || !data) return false
  try {
    const encoder = new TextEncoder()
    const keyData = encoder.encode(secret.trim())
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
      encoder.encode(data)
    )
    const hashArray = Array.from(new Uint8Array(signatureBuffer))
    const generatedHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').toLowerCase()
    const providedHex = signature.trim().toLowerCase()

    return constantTimeCompare(generatedHex, providedHex)
  } catch (err) {
    console.error('[verify-wallet-topup HMAC Exception]:', err)
    return false
  }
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
    const razorpayKeySecret = (Deno.env.get('FAMGATEWAY_API_KEY') || Deno.env.get('RAZORPAY_KEY_SECRET') || '').trim()
    const famgatewayApiKey = razorpayKeySecret
    const famgatewayApiUrl = (Deno.env.get('FAMGATEWAY_API_URL') || 'https://famgateway.in/api').trim()

    // Fail-closed secret validation: Reject missing, empty, or whitespace-only keys
    if (!razorpayKeySecret) {
      console.error('[verify-wallet-topup] Gateway secret is not configured in Supabase Edge Function Secrets')
      return new Response(
        JSON.stringify({
          error: 'Wallet top-up verification service is misconfigured (secret missing).',
          error_code: 'TOPUP_SECRET_NOT_CONFIGURED',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Validate gateway API URL format
    try {
      const parsedApiUrl = new URL(famgatewayApiUrl)
      if (parsedApiUrl.protocol !== 'http:' && parsedApiUrl.protocol !== 'https:') {
        throw new Error('Invalid protocol')
      }
    } catch {
      console.error('[verify-wallet-topup] FAMGATEWAY_API_URL is invalid:', famgatewayApiUrl)
      return new Response(
        JSON.stringify({
          error: 'Payment gateway service configuration is invalid.',
          error_code: 'GATEWAY_CONFIG_INVALID',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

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

    const { order_id, payment_id, signature } = body
    const candidateOrderId = order_id || body.orderId
    if (!candidateOrderId || typeof candidateOrderId !== 'string' || candidateOrderId.trim().length === 0) {
      return new Response(
        JSON.stringify({ error: 'order_id is required and must be a non-empty string' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const cleanOrderId = candidateOrderId.trim()
    if (cleanOrderId.length > 128) {
      return new Response(
        JSON.stringify({ error: 'order_id exceeds allowable length limit' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Explicitly reject synthetic mock order IDs
    if (cleanOrderId.startsWith('ORD_MOCK_') || /^TEST[-_]/i.test(cleanOrderId)) {
      return new Response(
        JSON.stringify({
          error: 'Invalid order reference: mock orders cannot be verified.',
          error_code: 'INVALID_ORDER_ID',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // 3. Locate top-up record owned by authenticated user
    const { data: topup, error: fetchError } = await supabaseAdmin
      .from('wallet_topups')
      .select('id, user_id, wallet_id, amount, currency, status, provider, provider_order_id, provider_payment_id, razorpay_order_id, razorpay_payment_id')
      .or(`provider_order_id.eq.${cleanOrderId},razorpay_order_id.eq.${cleanOrderId}`)
      .eq('user_id', user.id)
      .maybeSingle()

    if (fetchError || !topup) {
      return new Response(
        JSON.stringify({ error: 'Top-up order record not found for this user' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 4. Idempotency Check: if already COMPLETED, return idempotent replay
    if (topup.status === 'COMPLETED') {
      return new Response(
        JSON.stringify({
          success: true,
          already_settled: true,
          topup_id: topup.id,
          amount: topup.amount,
          wallet_id: topup.wallet_id,
          message: 'Top-up was already verified and settled successfully (idempotent replay).',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5. Terminal state guard
    if (topup.status !== 'PENDING') {
      return new Response(
        JSON.stringify({ error: `Cannot verify top-up in terminal state '${topup.status}'.` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 6. Signature / Gateway Verification
    let verifiedUtr: string = cleanOrderId

    // If HMAC signature is provided (legacy or webhook test simulation), verify signature
    if (signature && typeof signature === 'string' && signature.trim().length > 0) {
      const cleanPaymentId = String(payment_id || '').trim()
      const signaturePayload = `${cleanOrderId}|${cleanPaymentId}`
      const isValidHmac = await verifyHmacSha256(signaturePayload, signature.trim(), famgatewayApiKey)
      if (!isValidHmac) {
        console.warn(`[verify-wallet-topup] Invalid HMAC signature for order ${cleanOrderId}`)
        return new Response(
          JSON.stringify({ error: 'Invalid Razorpay cryptographic signature' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      verifiedUtr = cleanPaymentId || cleanOrderId
    } else {
      // FamGateway Direct Server Verification: GET /verify-order.php?order_id={order_id}
      let verifyEndpoint = `${famgatewayApiUrl.replace(/\/+$/, '')}/verify-order.php?order_id=${encodeURIComponent(cleanOrderId)}`
      if (famgatewayApiUrl.includes('/verify-order.php')) {
        verifyEndpoint = `${famgatewayApiUrl}?order_id=${encodeURIComponent(cleanOrderId)}`
      }

      const verifyRes = await fetch(verifyEndpoint, {
        method: 'GET',
        headers: {
          'X-Api-Key': famgatewayApiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'MJ-Esports-Backend/1.0',
        },
      })

      if (!verifyRes.ok) {
        console.warn(`[verify-wallet-topup] FamGateway Verify HTTP ${verifyRes.status}`)
        return new Response(
          JSON.stringify({
            success: false,
            status: 'PENDING',
            message: 'Payment verification in progress. Awaiting bank confirmation.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const verifyData = await verifyRes.json()
      const dataObj = (typeof verifyData?.data === 'object' && verifyData?.data !== null) ? verifyData.data : {}
      const gatewayStatus = String(
        dataObj.status ??
        verifyData?.status ??
        dataObj.payment_status ??
        verifyData?.payment_status ??
        ''
      ).trim().toLowerCase()

      if (!FAMGATEWAY_SUCCESS_STATUSES.has(gatewayStatus)) {
        return new Response(
          JSON.stringify({
            success: false,
            status: 'PENDING',
            message: 'Payment confirmation pending with bank.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Exact monetary equality check in integer paise
      const rawGatewayAmount = dataObj.amount ?? verifyData?.amount
      if (rawGatewayAmount === undefined || rawGatewayAmount === null || rawGatewayAmount === '') {
        return new Response(
          JSON.stringify({
            error: 'Payment gateway returned missing payment amount',
            error_code: 'INVALID_AMOUNT',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const verifiedAmount = Number(rawGatewayAmount)
      const expectedAmount = Number(topup.amount)

      if (!Number.isFinite(verifiedAmount) || isNaN(verifiedAmount) || verifiedAmount <= 0) {
        return new Response(
          JSON.stringify({
            error: 'Payment gateway returned malformed payment amount',
            error_code: 'INVALID_AMOUNT',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const verifiedPaise = Math.round(verifiedAmount * 100)
      const expectedPaise = Math.round(expectedAmount * 100)

      if (verifiedPaise !== expectedPaise) {
        console.warn(`[verify-wallet-topup] Amount mismatch: Expected ₹${expectedAmount}, Gateway verified ₹${verifiedAmount}`)
        return new Response(
          JSON.stringify({
            error: 'Payment amount mismatch between gateway and top-up order',
            error_code: 'AMOUNT_MISMATCH',
            expected_amount: expectedAmount,
            verified_amount: verifiedAmount,
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      verifiedUtr = String(
        dataObj.utr ||
        verifyData?.utr ||
        dataObj.transaction_id ||
        verifyData?.transaction_id ||
        dataObj.bank_rrn ||
        verifyData?.bank_rrn ||
        cleanOrderId
      ).trim()
    }

    // 7. Check global payment reference uniqueness across public.payment_settlements & public.wallet_topups (Phase 8J)
    const { data: existingSettlement } = await supabaseAdmin
      .from('payment_settlements')
      .select('order_id, category')
      .eq('provider_payment_id', verifiedUtr)
      .maybeSingle()

    if (existingSettlement && existingSettlement.order_id !== cleanOrderId) {
      return new Response(
        JSON.stringify({
          error: `This payment reference (UTR) has already been credited to another ${existingSettlement.category} transaction.`,
          error_code: 'PAYMENT_ALREADY_USED',
        }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { data: existingPayment, error: paymentCheckError } = await supabaseAdmin
      .from('wallet_topups')
      .select('id')
      .or(`provider_payment_id.eq.${verifiedUtr},razorpay_payment_id.eq.${verifiedUtr}`)
      .neq('id', topup.id)
      .maybeSingle()

    if (paymentCheckError) {
      console.error('[verify-wallet-topup] Error checking payment uniqueness:', paymentCheckError)
      return new Response(
        JSON.stringify({ error: 'Failed to verify payment uniqueness' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (existingPayment) {
      return new Response(
        JSON.stringify({ error: 'This payment ID has already been credited to another top-up.' }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 8. Invoke atomic settlement RPC via service_role (Strictly settle_wallet_topup_v2, Fix SEC-8K-04)
    // Legacy fallback to settle_wallet_topup has been completely removed to prevent settlement bypass.
    const { data: settleResult, error: settleRpcError } = await supabaseAdmin.rpc('settle_wallet_topup_v2', {
      p_topup_id: topup.id,
      p_provider_payment_id: verifiedUtr,
      p_provider_order_id: cleanOrderId,
      p_metadata: { source: 'verify-wallet-topup', utr: verifiedUtr },
    })

    if (settleRpcError) {
      console.error('[verify-wallet-topup] Settlement RPC error:', settleRpcError)
      return new Response(
        JSON.stringify({
          error: 'Database settlement transaction failed',
          details: settleRpcError.message,
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!settleResult || !settleResult.success) {
      console.error('[verify-wallet-topup] Settlement rejected:', settleResult)
      const errorCode = settleResult?.error_code || 'SETTLEMENT_REJECTED'
      const status = errorCode === 'PAYMENT_ALREADY_USED' ? 409 : 400
      return new Response(
        JSON.stringify({
          error: settleResult?.message || 'Settlement failed',
          error_code: errorCode,
        }),
        { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 9. Synchronize status with payment_orders registry
    await supabaseAdmin
      .from('payment_orders')
      .update({ status: 'COMPLETED', updated_at: new Date().toISOString() })
      .eq('provider_order_id', cleanOrderId)

    // 10. Return authoritative balance and transaction details
    return new Response(
      JSON.stringify({
        success: true,
        topup_id: topup.id,
        amount: topup.amount,
        balance_after: settleResult.balance_after,
        transaction_id: settleResult.transaction_id,
        message: 'Wallet top-up verified and credited successfully.',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error('[verify-wallet-topup Exception]:', err)
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
