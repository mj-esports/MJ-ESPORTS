/**
 * MJ ESPORTS — Tournament Payment Service
 * Secure client service coordinating FamGateway UPI integration
 * and Supabase server verification.
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase'

/**
 * ============================================================================
 * FAMGATEWAY API v2 INTEGRATION
 * ============================================================================
 */

/**
 * Authoritatively requests a FamGateway order session from the server.
 * The Edge Function reads the authoritative fee from the database.
 */
export async function createFamgatewayOrder(tournamentId, registrationData = {}) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase client is not configured.')
  }

  // 1. Authoritatively refresh session to obtain a guaranteed fresh access token
  let refreshData
  let refreshError
  try {
    const res = await supabase.auth.refreshSession()
    refreshData = res?.data
    refreshError = res?.error
  } catch (err) {
    refreshError = err
  }

  if (refreshError || !refreshData?.session?.access_token) {
    throw new Error('Your session has expired. Please log in again to continue.')
  }

  const accessToken = refreshData.session.access_token

  // 2. Explicitly attach Bearer token to authorize at Edge API Gateway (Verify JWT ON)
  const { data, error } = await supabase.functions.invoke('create-famgateway-order', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: {
      tournament_id: String(tournamentId),
      registration_data: registrationData,
    },
  })

  if (error) {
    let detailedMessage = null
    try {
      const parsedError = await error.context?.json?.()
      if (parsedError?.error) {
        detailedMessage = parsedError.error
      }
    } catch {
      // Ignore JSON parsing failure on non-JSON error responses
    }
    throw new Error(detailedMessage || error.message || 'Failed to initialize payment session with server.')
  }

  if (data?.error) {
    throw new Error(data.error)
  }

  return data
}

/**
 * Submits the order reference to the server for authoritative FamGateway validation.
 * Never relies on client-side success claims.
 */
export async function verifyFamgatewayPayment({ orderId, tournamentId }) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase client is not configured.')
  }

  const { data, error } = await supabase.functions.invoke('verify-famgateway-payment', {
    body: {
      order_id: String(orderId),
      tournament_id: String(tournamentId),
    },
  })

  if (error) {
    throw new Error(error.message || 'Payment verification request failed.')
  }

  if (data?.error) {
    throw new Error(data.error)
  }

  return data
}

/**
 * Triggers native mobile UPI app intent (PhonePe, Google Pay, Paytm, BHIM).
 * Uses the universal NPCI UPI deep link (upi://pay?...) returned by FamGateway.
 */
export function triggerUpiIntent(upiIntent) {
  if (!upiIntent || typeof upiIntent !== 'string') {
    throw new Error('Invalid UPI intent link.')
  }

  // Open URI on mobile
  if (typeof window !== 'undefined') {
    window.location.href = upiIntent
  }
}

/**
 * Authoritatively requests tournament cancellation and player wallet refunds via RPC.
 * Only callable by administrators or service_role.
 */
export async function cancelTournamentWithRefund(tournamentId, reason = 'Tournament Cancelled by Organizer') {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase client is not configured.')
  }

  const { data, error } = await supabase.rpc('cancel_tournament_and_refund', {
    p_tournament_id: String(tournamentId),
    p_reason: String(reason || 'Tournament Cancelled by Organizer'),
  })

  if (error) {
    throw new Error(error.message || 'Failed to cancel tournament and issue refunds.')
  }

  if (data?.success === false) {
    throw new Error(data.message || 'Failed to cancel tournament.')
  }

  return data
}

export const TOURNAMENT_PAYMENTS_SELECT =
  'id, tournament_id, user_id, registration_id, razorpay_order_id, razorpay_payment_id, provider, provider_order_id, provider_payment_id, gateway_order_reference, amount, currency, status, idempotency_key, metadata, created_at, updated_at, verified_at, consumed_at'

export const TOURNAMENT_REFUNDS_SELECT =
  'id, tournament_id, registration_id, payment_id, user_id, amount, currency, payment_method, original_payment_reference, wallet_ledger_id, status, reason, created_at, completed_at'

export const GATEWAY_STATUS_FILTERS = ['ALL', 'PENDING', 'VERIFIED', 'CONSUMED', 'REFUNDED', 'FAILED']

export const REFUND_CATEGORY_FILTERS = [
  'ALL',
  'ANY_REFUND',
  'CAPACITY_VALIDATION_AUTO_REFUND',
  'CANCELLED_TOURNAMENT_REFUND',
]

export function formatPaymentTimestamp(ts) {
  if (!ts) return '—'
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function getGatewayStatusBadgeClass(status) {
  switch (status) {
    case 'CONSUMED':
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/35'
    case 'VERIFIED':
      return 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/45'
    case 'PENDING':
      return 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
    case 'REFUNDED':
      return 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/50'
    case 'FAILED':
      return 'bg-red-950/60 text-red-400 border-red-500/40'
    default:
      return 'bg-[#181818] text-[#a3a3a3] border-white/10'
  }
}

const KNOWN_GATEWAY_STATUSES = new Set(['PENDING', 'VERIFIED', 'CONSUMED', 'FAILED', 'REFUNDED'])

function firstNonEmptyString(candidates = []) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim()
    }
  }
  return null
}

/**
 * Extracts an authoritative bank UTR or gateway settlement reference from a
 * public.tournament_payments row. Never synthesizes or fabricates fake IDs.
 */
export function extractPaymentUtr(paymentRow) {
  if (!paymentRow || typeof paymentRow !== 'object') return null
  const metadata = paymentRow.metadata && typeof paymentRow.metadata === 'object' ? paymentRow.metadata : {}
  const extra = metadata.extra && typeof metadata.extra === 'object' ? metadata.extra : {}

  return firstNonEmptyString([
    metadata.utr,
    extra.verified_utr,
    metadata.verified_utr,
    extra.bank_utr,
    metadata.bank_utr,
    extra.gateway_transaction_id,
    extra.payment_reference,
    metadata.payment_reference,
    paymentRow.provider_payment_id,
    paymentRow.razorpay_payment_id,
  ])
}

export function extractGatewayOrderId(paymentRow) {
  if (!paymentRow || typeof paymentRow !== 'object') return null
  return firstNonEmptyString([
    paymentRow.provider_order_id,
    paymentRow.razorpay_order_id,
    paymentRow.gateway_order_reference,
    paymentRow.id ? String(paymentRow.id) : null,
  ])
}

/**
 * Builds lookup maps over public.tournament_refunds rows for correlation
 * against public.tournament_payments and public.tournament_registrations.
 */
export function buildRefundLookupMaps(refundRows = []) {
  const byPaymentId = new Map()
  const byRegistrationId = new Map()
  const byReference = new Map()

  for (const row of Array.isArray(refundRows) ? refundRows : []) {
    if (!row) continue
    if (row.payment_id && !byPaymentId.has(row.payment_id)) {
      byPaymentId.set(row.payment_id, row)
    }
    if (row.registration_id && !byRegistrationId.has(row.registration_id)) {
      byRegistrationId.set(row.registration_id, row)
    }
    if (row.original_payment_reference && !byReference.has(row.original_payment_reference)) {
      byReference.set(row.original_payment_reference, row)
    }
  }

  return { byPaymentId, byRegistrationId, byReference }
}

/**
 * Correlates a single tournament_payments record with tournament_refunds to distinguish:
 * - CAPACITY_VALIDATION_AUTO_REFUND (status = 'REFUNDED' via refund_unregistered_verified_payment)
 * - CANCELLED_TOURNAMENT_REFUND (status = 'CONSUMED' paired with tournament_refunds via cancel_tournament_and_refund)
 */
export function classifyPaymentRefund(paymentRow, refundLookups) {
  if (!paymentRow) {
    return {
      refundCategory: 'NONE',
      refundLabel: 'No Refund',
      refundSource: null,
      refundReason: null,
      refundRecord: null,
    }
  }

  const normalizedStatus = String(paymentRow.status || 'PENDING').trim().toUpperCase()
  const metadata = paymentRow.metadata && typeof paymentRow.metadata === 'object' ? paymentRow.metadata : {}
  const lookups = refundLookups || buildRefundLookupMaps([])

  const matchedRefund =
    lookups.byPaymentId.get(paymentRow.id) ||
    (paymentRow.registration_id ? lookups.byRegistrationId.get(paymentRow.registration_id) : null) ||
    (paymentRow.provider_payment_id ? lookups.byReference.get(paymentRow.provider_payment_id) : null) ||
    (paymentRow.razorpay_payment_id ? lookups.byReference.get(paymentRow.razorpay_payment_id) : null) ||
    (paymentRow.provider_order_id ? lookups.byReference.get(paymentRow.provider_order_id) : null) ||
    lookups.byReference.get(String(paymentRow.id)) ||
    null

  if (normalizedStatus === 'REFUNDED') {
    return {
      refundCategory: 'CAPACITY_VALIDATION_AUTO_REFUND',
      refundLabel: 'Capacity / Validation Auto-Refund',
      refundSource: 'refund_unregistered_verified_payment',
      refundReason: firstNonEmptyString([
        matchedRefund?.reason,
        metadata.refund_reason,
        'Auto-refunded before slot creation (capacity/validation guard)',
      ]),
      refundRecord: matchedRefund,
    }
  }

  if (normalizedStatus === 'CONSUMED' && matchedRefund) {
    return {
      refundCategory: 'CANCELLED_TOURNAMENT_REFUND',
      refundLabel: 'Cancelled Tournament Refund',
      refundSource: 'cancel_tournament_and_refund',
      refundReason: firstNonEmptyString([
        matchedRefund.reason,
        'Tournament Cancelled by Organizer',
      ]),
      refundRecord: matchedRefund,
    }
  }

  if (matchedRefund) {
    const isUnregisteredAuto = !matchedRefund.registration_id
    return {
      refundCategory: isUnregisteredAuto
        ? 'CAPACITY_VALIDATION_AUTO_REFUND'
        : 'CANCELLED_TOURNAMENT_REFUND',
      refundLabel: isUnregisteredAuto
        ? 'Capacity / Validation Auto-Refund'
        : 'Cancelled Tournament Refund',
      refundSource: isUnregisteredAuto
        ? 'refund_unregistered_verified_payment'
        : 'cancel_tournament_and_refund',
      refundReason: firstNonEmptyString([matchedRefund.reason]),
      refundRecord: matchedRefund,
    }
  }

  return {
    refundCategory: 'NONE',
    refundLabel: 'No Refund',
    refundSource: null,
    refundReason: null,
    refundRecord: null,
  }
}

/**
 * Normalizes tournament_payments rows joined with tournaments, tournament_registrations,
 * and correlated tournament_refunds rows for admin Finance & Verification views.
 */
export function buildCorrelatedGatewayLedger({
  payments = [],
  refunds = [],
  registrations = [],
  tournaments = [],
}) {
  const tournamentMap = new Map(
    (Array.isArray(tournaments) ? tournaments : []).map((t) => [String(t.id), t])
  )
  const registrationMap = new Map(
    (Array.isArray(registrations) ? registrations : []).map((r) => [String(r.id), r])
  )
  const refundLookups = buildRefundLookupMaps(refunds)

  return (Array.isArray(payments) ? payments : []).map((row) => {
    const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {}
    const extra = metadata.extra && typeof metadata.extra === 'object' ? metadata.extra : {}
    const rawStatus = String(row.status || 'PENDING').trim().toUpperCase()
    const status = KNOWN_GATEWAY_STATUSES.has(rawStatus) ? rawStatus : 'PENDING'
    const tourney = tournamentMap.get(String(row.tournament_id)) || null
    const linkedReg = row.registration_id ? (registrationMap.get(String(row.registration_id)) || null) : null
    const regData = metadata.registration_data && typeof metadata.registration_data === 'object'
      ? metadata.registration_data
      : {}
    const refundInfo = classifyPaymentRefund(row, refundLookups)
    const utr = extractPaymentUtr(row)
    const providerOrderId = extractGatewayOrderId(row)
    const isUnlinkedVerified = status === 'VERIFIED' && !row.registration_id

    return {
      id: row.id,
      provider: String(row.provider || 'FAMGATEWAY').toUpperCase(),
      providerOrderId,
      providerPaymentId: firstNonEmptyString([row.provider_payment_id, row.razorpay_payment_id]),
      utr,
      verifiedUtr: firstNonEmptyString([extra.verified_utr, metadata.verified_utr, metadata.utr]),
      tournamentId: row.tournament_id,
      tournamentTitle: tourney?.title || linkedReg?.tournament_title || 'Tournament',
      userId: row.user_id,
      registrationId: row.registration_id || null,
      teamName: firstNonEmptyString([linkedReg?.team_name, regData.teamName, regData.team_name]) || null,
      captainName: firstNonEmptyString([linkedReg?.captain_name, regData.captainName, regData.captain_name]) || null,
      captainUid: firstNonEmptyString([linkedReg?.free_fire_uid, regData.freeFireUid, regData.captainUid]) || null,
      email: firstNonEmptyString([linkedReg?.email, linkedReg?.user_email, regData.email]) || null,
      screenshotUrl: firstNonEmptyString([linkedReg?.screenshot_url, linkedReg?.payment_screenshot]) || null,
      registrationStatus: linkedReg?.status || null,
      registrationPaymentStatus: linkedReg?.payment_status || null,
      amount: Number(row.amount || 0),
      currency: String(row.currency || 'INR').toUpperCase(),
      status,
      isUnlinkedVerified,
      needsReconcileAction: status === 'PENDING' || isUnlinkedVerified,
      flaggedForReview: Boolean(metadata.flagged_for_review),
      reviewReason: firstNonEmptyString([metadata.review_reason, metadata.recovery_error]),
      ...refundInfo,
      createdAt: row.created_at || null,
      updatedAt: row.updated_at || null,
      verifiedAt: row.verified_at || null,
      consumedAt: row.consumed_at || null,
      metadata,
    }
  })
}

/**
 * Filters normalized FamGateway / gateway payment rows by status, refund category,
 * tournament, date window, and search text (order ID, UTR, player, registration ID).
 */
export function filterCorrelatedGatewayLedger(
  rows = [],
  {
    statusFilter = 'ALL',
    refundFilter = 'ALL',
    tournamentFilter = 'ALL',
    dateFilter = 'ALL',
    searchQuery = '',
  } = {}
) {
  const normalizedStatus = String(statusFilter || 'ALL').toUpperCase()
  const normalizedRefund = String(refundFilter || 'ALL').toUpperCase()
  const query = String(searchQuery || '').trim().toLowerCase()
  const now = new Date()

  return (Array.isArray(rows) ? rows : []).filter((row) => {
    if (normalizedStatus !== 'ALL' && row.status !== normalizedStatus) {
      return false
    }

    if (normalizedRefund === 'ANY_REFUND') {
      if (row.refundCategory === 'NONE') return false
    } else if (normalizedRefund !== 'ALL' && row.refundCategory !== normalizedRefund) {
      return false
    }

    if (tournamentFilter && tournamentFilter !== 'ALL') {
      if (String(row.tournamentId) !== String(tournamentFilter)) return false
    }

    if (dateFilter && dateFilter !== 'ALL' && row.createdAt) {
      const txDate = new Date(row.createdAt)
      if (!Number.isNaN(txDate.getTime())) {
        if (dateFilter === 'TODAY' && txDate.toDateString() !== now.toDateString()) {
          return false
        }
        if (dateFilter === 'WEEK' && txDate.getTime() < now.getTime() - 7 * 24 * 60 * 60 * 1000) {
          return false
        }
        if (dateFilter === 'MONTH' && txDate.getTime() < now.getTime() - 30 * 24 * 60 * 60 * 1000) {
          return false
        }
      }
    }

    if (query) {
      const haystack = [
        row.providerOrderId,
        row.providerPaymentId,
        row.utr,
        row.verifiedUtr,
        row.tournamentId,
        row.tournamentTitle,
        row.userId,
        row.registrationId,
        row.teamName,
        row.captainName,
        row.captainUid,
        row.email,
        row.refundReason,
        row.reviewReason,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      if (!haystack.includes(query)) return false
    }

    return true
  })
}

/**
 * Correlates public.tournament_refunds rows with tournament_payments,
 * tournament_registrations, and tournaments so every refund (Capacity Auto-Refund,
 * Cancelled Tournament FamGateway Refund, or Cancelled Wallet Refund) is tracked
 * strictly separately from winner prize payouts.
 */
export function buildCorrelatedRefundLedger({
  refunds = [],
  payments = [],
  registrations = [],
  tournaments = [],
}) {
  const tournamentMap = new Map(
    (Array.isArray(tournaments) ? tournaments : []).map((t) => [String(t.id), t])
  )
  const registrationMap = new Map(
    (Array.isArray(registrations) ? registrations : []).map((r) => [String(r.id), r])
  )

  const paymentsById = new Map()
  const paymentsByRegId = new Map()
  const paymentsByRef = new Map()

  for (const p of Array.isArray(payments) ? payments : []) {
    if (!p) continue
    paymentsById.set(p.id, p)
    if (p.registration_id) paymentsByRegId.set(String(p.registration_id), p)
    if (p.provider_payment_id) paymentsByRef.set(p.provider_payment_id, p)
    if (p.razorpay_payment_id) paymentsByRef.set(p.razorpay_payment_id, p)
    if (p.provider_order_id) paymentsByRef.set(p.provider_order_id, p)
  }

  return (Array.isArray(refunds) ? refunds : []).map((r) => {
    const correlatedPayment =
      (r.payment_id ? paymentsById.get(r.payment_id) : null) ||
      (r.registration_id ? paymentsByRegId.get(String(r.registration_id)) : null) ||
      (r.original_payment_reference ? paymentsByRef.get(r.original_payment_reference) : null) ||
      null

    const correlatedReg = r.registration_id
      ? (registrationMap.get(String(r.registration_id)) || null)
      : null
    const tourney = tournamentMap.get(String(r.tournament_id)) || null

    const paymentStatus = correlatedPayment?.status
      ? String(correlatedPayment.status).toUpperCase()
      : null
    const isAutoRefund =
      paymentStatus === 'REFUNDED' || (!r.registration_id && Boolean(r.payment_id))
    const category = isAutoRefund
      ? 'CAPACITY_VALIDATION_AUTO_REFUND'
      : 'CANCELLED_TOURNAMENT_REFUND'

    return {
      id: r.id,
      tournamentId: r.tournament_id,
      tournamentTitle: tourney?.title || correlatedReg?.tournament_title || 'Tournament',
      registrationId: r.registration_id || null,
      paymentId: r.payment_id || correlatedPayment?.id || null,
      providerOrderId: extractGatewayOrderId(correlatedPayment),
      utr: correlatedPayment ? extractPaymentUtr(correlatedPayment) : null,
      correlatedPaymentStatus: paymentStatus,
      userId: r.user_id,
      teamName: correlatedReg?.team_name || null,
      amount: Number(r.amount || 0),
      currency: String(r.currency || 'INR').toUpperCase(),
      paymentMethod: r.payment_method || 'WALLET',
      originalPaymentReference: r.original_payment_reference || null,
      walletLedgerId: r.wallet_ledger_id || null,
      status: String(r.status || 'COMPLETED').toUpperCase(),
      category,
      categoryLabel: isAutoRefund
        ? 'Capacity / Validation Auto-Refund'
        : 'Cancelled Tournament Refund',
      sourceRpc: isAutoRefund
        ? 'refund_unregistered_verified_payment'
        : 'cancel_tournament_and_refund',
      reason: r.reason || (isAutoRefund ? 'Auto-refunded before slot creation' : 'Tournament Cancelled'),
      createdAt: r.created_at || null,
      completedAt: r.completed_at || null,
    }
  })
}

async function getValidAdminAccessToken() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) {
    throw new Error(sessionError.message || 'Unable to read authentication session.')
  }

  let token = sessionData?.session?.access_token
  if (!token) {
    const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession()
    if (refreshErr || !refreshed?.session?.access_token) {
      throw new Error('Your session has expired. Please log in again.')
    }
    token = refreshed.session.access_token
  }
  return token
}

/**
 * Invokes the authoritative server-side verification or reconciliation Edge Function
 * (`verify-famgateway-payment` for own orders; `reconcile-famgateway-payments` for admin sweep).
 * Never performs client-side status overwrites.
 */
export async function reconcileOrVerifyFamgatewayOrder({ payment = null, currentUserId = null } = {}) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase client is not configured.')
  }

  const accessToken = await getValidAdminAccessToken()
  const headers = { Authorization: `Bearer ${accessToken}` }

  // `verify-famgateway-payment` enforces paymentRecord.user_id === user.id,
  // so invoke it directly only when the signed-in admin owns the order.
  const canInvokeDirectVerify = Boolean(
    currentUserId &&
    payment?.userId &&
    String(payment.userId) === String(currentUserId) &&
    payment?.providerOrderId &&
    payment?.tournamentId
  )

  if (canInvokeDirectVerify) {
    const { data, error } = await supabase.functions.invoke('verify-famgateway-payment', {
      headers,
      body: {
        order_id: String(payment.providerOrderId),
        tournament_id: String(payment.tournamentId),
      },
    })

    if (error) {
      throw new Error(error.message || 'Edge Function verify-famgateway-payment failed.')
    }
    if (data?.error) {
      throw new Error(data.error)
    }

    return {
      edgeFunction: 'verify-famgateway-payment',
      status: data?.status || (data?.success ? 'VERIFIED' : 'PENDING'),
      message: data?.message || `Order ${payment.providerOrderId} check returned ${data?.status || 'PENDING'}.`,
      data,
    }
  }

  const { data, error } = await supabase.functions.invoke('reconcile-famgateway-payments', {
    headers,
    body: payment
      ? {
          order_id: payment.providerOrderId ? String(payment.providerOrderId) : undefined,
          tournament_id: payment.tournamentId ? String(payment.tournamentId) : undefined,
          payment_id: payment.id ? String(payment.id) : undefined,
        }
      : {},
  })

  if (error) {
    throw new Error(error.message || 'Edge Function reconcile-famgateway-payments failed.')
  }
  if (data?.error) {
    throw new Error(data.error)
  }

  const matchedAudit = payment?.providerOrderId && Array.isArray(data?.audit_logs)
    ? data.audit_logs.find((entry) => entry?.order_id === payment.providerOrderId) || null
    : null

  const summary = data?.summary || {}
  let message
  if (matchedAudit) {
    message = `Order ${payment.providerOrderId}: ${matchedAudit.action}${matchedAudit.error ? ` (${matchedAudit.error})` : ''}.`
  } else if (payment?.providerOrderId) {
    message =
      `Reconciliation sweep completed (scanned: ${summary.scanned ?? 0}, verified: ${summary.verified ?? 0}, recovered: ${summary.recovered ?? 0}, capacity refunds: ${summary.capacity_refunded_to_wallet ?? 0}). ` +
      `Order ${payment.providerOrderId} may still be within the 5-minute client/webhook settlement window or unlinked without an unresolved webhook event.`
  } else {
    message = `Reconciliation sweep finished — scanned ${summary.scanned ?? 0} pending order(s), verified ${summary.verified ?? 0}, recovered ${summary.recovered ?? 0}, auto-refunded ${summary.capacity_refunded_to_wallet ?? 0}.`
  }

  return {
    edgeFunction: 'reconcile-famgateway-payments',
    matchedAudit,
    summary,
    message,
    data,
  }
}
