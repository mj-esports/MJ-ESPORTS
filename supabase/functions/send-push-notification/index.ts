// Supabase Edge Function: send-push-notification
// Delivers background Web Push (VAPID) notifications on public.notifications INSERT webhook events

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  try {
    const webhookSecret = (Deno.env.get('SEND_PUSH_WEBHOOK_SECRET') || '').trim()
    if (!webhookSecret) {
      console.error('[send-push-notification] SEND_PUSH_WEBHOOK_SECRET is not configured')
      return new Response(JSON.stringify({ error: 'Webhook secret not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const provided = (req.headers.get('x-webhook-secret') || '').trim()
    if (provided !== webhookSecret) {
      return new Response(JSON.stringify({ error: 'Unauthorized webhook request' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim()
    const supabaseServiceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim()
    const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim()
    const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim()
    const vapidSubject = (Deno.env.get('VAPID_SUBJECT') || 'mailto:support@mjesports.in').trim()

    if (!supabaseUrl || !supabaseServiceKey || !vapidPublicKey || !vapidPrivateKey) {
      console.error('[send-push-notification] Missing required Supabase or VAPID environment variables')
      return new Response(
        JSON.stringify({ error: 'Push notification service is not configured.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)

    const body = await req.json()
    const record = body?.record
    if (!record?.user_id) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, reason: 'Missing record.user_id' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    const { data: subscriptions, error: fetchError } = await supabaseAdmin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('user_id', record.user_id)

    if (fetchError) {
      console.error('[send-push-notification] Error fetching subscriptions:', fetchError.message)
      return new Response(
        JSON.stringify({ error: 'Failed to load push subscriptions' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!subscriptions || subscriptions.length === 0) {
      return new Response(
        JSON.stringify({ success: true, sent: 0, deleted: 0 }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const payload = JSON.stringify({
      id: record.id || null,
      title: record.title || 'MJ Esports Alert',
      message: record.message || '',
      link: record.link || '/',
    })

    let sent = 0
    const expiredIds: string[] = []

    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            payload
          )
          sent += 1
        } catch (pushErr: any) {
          const statusCode = pushErr?.statusCode
          if (statusCode === 404 || statusCode === 410) {
            expiredIds.push(sub.id)
          } else {
            console.warn(
              `[send-push-notification] Delivery failed for subscription ${sub.id} (${statusCode || 'unknown'}):`,
              pushErr?.message || pushErr
            )
          }
        }
      })
    )

    if (expiredIds.length > 0) {
      const { error: deleteError } = await supabaseAdmin
        .from('push_subscriptions')
        .delete()
        .in('id', expiredIds)

      if (deleteError) {
        console.warn('[send-push-notification] Failed to prune expired subscriptions:', deleteError.message)
      }
    }

    return new Response(
      JSON.stringify({ success: true, sent, deleted: expiredIds.length }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error('[send-push-notification Exception]:', err)
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

