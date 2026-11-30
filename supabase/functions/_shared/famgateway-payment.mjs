// Shared, fail-closed FamGateway response extraction.
// A successful HTTP response or a generic boolean `success` is not payment proof.
const STATUS_ALIASES = new Map([
  ['success', 'SUCCESS'],
  ['paid', 'PAID'],
  ['captured', 'CAPTURED'],
  ['completed', 'COMPLETED'],
  ['payment.success', 'PAYMENT.SUCCESS'],
  ['payment_success', 'PAYMENT.SUCCESS'],
  ['pending', 'PENDING'],
  ['processing', 'PENDING'],
  ['created', 'PENDING'],
  ['failed', 'FAILED'],
  ['failure', 'FAILED'],
  ['declined', 'FAILED'],
  ['rejected', 'FAILED'],
  ['expired', 'EXPIRED'],
  ['timeout', 'EXPIRED'],
  ['cancelled', 'CANCELLED'],
  ['canceled', 'CANCELLED'],
])

const ENVELOPE_KEYS = ['data', 'payment', 'result']
const STATUS_KEYS = ['payment_status', 'txn_status', 'order_status', 'status', 'event']

export function getFamGatewayEnvelopes(payload) {
  const envelopes = []
  const queue = [{ value: payload, depth: 0 }]
  const seen = new Set()

  while (queue.length > 0) {
    const { value, depth } = queue.shift()
    if (!value || typeof value !== 'object' || Array.isArray(value) || seen.has(value)) continue
    seen.add(value)
    envelopes.push(value)
    if (depth >= 4) continue
    for (const key of ENVELOPE_KEYS) {
      const nested = value[key]
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        queue.push({ value: nested, depth: depth + 1 })
      }
    }
  }

  return envelopes
}

export function normalizeFamGatewayStatus(value) {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase()
  return STATUS_ALIASES.get(normalized) || null
}

export function extractFamGatewayStatus(payload) {
  const found = []
  for (const envelope of getFamGatewayEnvelopes(payload)) {
    for (const key of STATUS_KEYS) {
      const status = normalizeFamGatewayStatus(envelope[key])
      if (status) found.push(status)
    }
  }
  // Deliberately do not inspect success/ok booleans or generic HTTP status.
  if (found.length === 0) return null
  const groups = new Set(found.map((status) => (
    isFamGatewaySuccessfulStatus(status)
      ? 'SUCCESS'
      : status === 'PENDING'
        ? 'PENDING'
        : status === 'EXPIRED'
          ? 'EXPIRED'
          : status === 'CANCELLED'
            ? 'CANCELLED'
            : 'FAILED'
  )))
  if (groups.size > 1) return null
  return found[0]
}

export function extractFamGatewayFields(payload) {
  const envelopes = getFamGatewayEnvelopes(payload)
  const find = (keys) => {
    for (const envelope of envelopes) {
      for (const key of keys) {
        const value = envelope[key]
        if (value !== undefined && value !== null && String(value).trim() !== '') return value
      }
    }
    return null
  }

  const orderId = find(['provider_order_id', 'order_id', 'orderId'])
  const gatewayPaymentId = find(['gateway_payment_id', 'provider_payment_id', 'payment_id', 'paymentId'])
  const transactionId = find(['transaction_id', 'transactionId'])
  const utr = find(['utr', 'bank_rrn', 'bankRrn'])
  const amount = find(['amount', 'paid_amount', 'paidAmount'])
  const currency = find(['currency', 'currency_code', 'currencyCode'])

  return {
    orderId: orderId === null ? null : String(orderId).trim(),
    gatewayPaymentId: gatewayPaymentId === null ? null : String(gatewayPaymentId).trim(),
    transactionId: transactionId === null ? null : String(transactionId).trim(),
    utr: utr === null ? null : String(utr).trim(),
    amount,
    currency: currency === null ? null : String(currency).trim().toUpperCase(),
  }
}

export function getFamGatewaySettlementReference(fields) {
  const orderId = fields.orderId
  const isUsableReference = (value) => Boolean(value && value !== orderId)
  if (isUsableReference(fields.gatewayPaymentId)) return fields.gatewayPaymentId
  if (isUsableReference(fields.transactionId)) return fields.transactionId
  if (isUsableReference(fields.utr) && /^[A-Za-z0-9]{6,35}$/.test(fields.utr)) return fields.utr
  return null
}

export function isFamGatewaySuccessfulStatus(status) {
  return ['SUCCESS', 'PAID', 'CAPTURED', 'COMPLETED', 'PAYMENT.SUCCESS'].includes(status)
}

