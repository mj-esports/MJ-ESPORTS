import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export async function enforceRateLimit(
  supabaseAdmin: SupabaseClient,
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const { data, error } = await supabaseAdmin.rpc('check_rate_limit', {
    p_key: key,
    p_max_requests: maxRequests,
    p_window_seconds: windowSeconds,
  })

  if (error) {
    console.error('[rateLimit] RPC error:', error.message)
    return { allowed: true, remaining: maxRequests, retryAfterSeconds: 0 }
  }

  const row = Array.isArray(data) ? data[0] : data
  return {
    allowed: Boolean(row?.allowed ?? true),
    remaining: Number(row?.remaining ?? 0),
    retryAfterSeconds: Number(row?.retry_after_seconds ?? windowSeconds),
  }
}

export function buildRateLimitResponse(
  retryAfterSeconds: number,
  corsHeaders: Record<string, string>,
  message = 'Too many requests. Please wait a moment and try again.'
): Response {
  const retryAfter = Math.max(1, retryAfterSeconds)
  return new Response(
    JSON.stringify({
      error: message,
      error_code: 'RATE_LIMITED',
      retry_after_seconds: retryAfter,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Retry-After': String(retryAfter),
      },
    }
  )
}
