import { parseTournamentDeadline } from './validationUtils.js'
import { getTournamentStatusState } from './tournamentUtils.js'

const REG_DRAFT_TTL_MS = 24 * 60 * 60 * 1000
const PENDING_PAYMENT_ACTIVE_WINDOW_SECS = 600

function hasMatchingLocalPaymentDraft(tournamentId, userId, orderId) {
  if (typeof window === 'undefined' || !window.localStorage || !tournamentId || !userId || !orderId) {
    return false
  }
  try {
    const raw = window.localStorage.getItem(`mj_esports_reg_draft_${tournamentId}_${userId}`)
    if (!raw) return false
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return false
    const savedAt = Number(parsed.updatedAt || parsed.savedAt || 0)
    if (!savedAt || Date.now() - savedAt > REG_DRAFT_TTL_MS) return false
    return parsed.paymentSession?.orderId === orderId
  } catch {
    return false
  }
}

/**
 * Determines whether a tournament_payments record represents an unconsumed,
 * recoverable session compatible with SlotBookingModal recovery mode.
 */
export function isPaymentRecoveryEligible(paymentRow, tournamentId, userId, nowMs = Date.now()) {
  if (!paymentRow || typeof paymentRow !== 'object') return false
  if (paymentRow.registration_id) return false

  const orderId = String(paymentRow.provider_order_id || '').trim()
  if (!orderId || orderId.startsWith('INTENT_')) return false

  const payStatus = String(paymentRow.status || '').trim().toUpperCase()
  if (payStatus === 'VERIFIED') return true
  if (payStatus !== 'PENDING') return false

  const createdMs = new Date(paymentRow.created_at).getTime()
  const elapsedSecs = Number.isNaN(createdMs) ? 0 : Math.floor((nowMs - createdMs) / 1000)
  if (elapsedSecs <= PENDING_PAYMENT_ACTIVE_WINDOW_SECS) return true

  return hasMatchingLocalPaymentDraft(tournamentId, userId, orderId)
}

/**
 * Maps stored registration statuses to display slot states (Approved, Waitlist, Pending, Cancelled).
 */
export function normalizeRegistrationStatus(status) {
  const s = String(status || '').trim().toLowerCase()
  if (s === 'waitlist' || s === 'waitlisted') return 'Waitlist'
  if (s === 'pending') return 'Pending'
  if (s === 'cancelled' || s === 'canceled') return 'Cancelled'
  if (s === 'rejected') return 'Rejected'
  return 'Approved'
}

/**
 * Returns sharp-edge badge styling tokens for a player's slot status.
 */
export function getRegistrationSlotBadgeMeta(status) {
  const normalized = normalizeRegistrationStatus(status)
  if (normalized === 'Waitlist') {
    return {
      status: normalized,
      label: 'Waitlist',
      className: 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/45',
    }
  }
  if (normalized === 'Pending') {
    return {
      status: normalized,
      label: 'Pending',
      className: 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/45',
    }
  }
  if (normalized === 'Cancelled' || normalized === 'Rejected') {
    return {
      status: normalized,
      label: normalized,
      className: 'bg-red-950/60 text-red-400 border-red-500/40',
    }
  }
  return {
    status: 'Approved',
    label: 'Approved',
    className: 'bg-[#10b981]/15 text-[#10b981] border-[#10b981]/45',
  }
}

/**
 * Resolves the human-readable Registration Reference ID from synced teams_list metadata or DB IDs.
 */
export function resolveRegistrationReferenceId({ userRegistration, teamEntry }) {
  const rawRef =
    teamEntry?.refId ||
    teamEntry?.ref_id ||
    teamEntry?.id ||
    userRegistration?.payment_id ||
    userRegistration?.transaction_id ||
    null

  if (rawRef && String(rawRef).trim()) {
    return String(rawRef).trim()
  }
  if (userRegistration?.id) {
    return `REG-${String(userRegistration.id).slice(0, 8).toUpperCase()}`
  }
  return 'CONFIRMED'
}

function formatDurationMs(diffMs) {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000))
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  const hh = String(hours).padStart(2, '0')
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')

  if (days > 0) {
    return `${days}d ${hh}:${mm}:${ss}`
  }
  return `${hh}:${mm}:${ss}`
}

/**
 * Computes the live match-day countdown label and formatted timer for Room release or Match kickoff.
 */
export function formatMatchCountdownTarget({ tournament, nowMs }) {
  if (!tournament) {
    return { label: 'ROOM RELEASE', countdownText: 'TBA', targetType: 'room' }
  }

  const startDate = tournament.startDate || tournament.start_date
  const startTime = tournament.startTime || tournament.start_time
  const kickoffDate = parseTournamentDeadline(startDate, startTime)
  const releaseWindowMins = Number(tournament.roomReleaseWindowMinutes || 15)

  let roomUnlockDate = null
  if (tournament.roomPublishTime) {
    roomUnlockDate = parseTournamentDeadline(startDate, tournament.roomPublishTime)
  }
  if (!roomUnlockDate && kickoffDate) {
    roomUnlockDate = new Date(kickoffDate.getTime() - releaseWindowMins * 60 * 1000)
  }

  const isPublished = tournament.roomStatus === 'Published'

  if (isPublished) {
    if (kickoffDate && kickoffDate.getTime() > nowMs) {
      return {
        label: 'MATCH STARTS IN',
        countdownText: formatDurationMs(kickoffDate.getTime() - nowMs),
        targetType: 'kickoff',
      }
    }
    if (kickoffDate) {
      return {
        label: 'MATCH STATUS',
        countdownText: 'ROOM LIVE NOW',
        targetType: 'live',
      }
    }
    return {
      label: 'ROOM STATUS',
      countdownText: 'CREDENTIALS LIVE',
      targetType: 'live',
    }
  }

  if (roomUnlockDate && roomUnlockDate.getTime() > nowMs) {
    return {
      label: 'ROOM RELEASE IN',
      countdownText: formatDurationMs(roomUnlockDate.getTime() - nowMs),
      targetType: 'room',
    }
  }

  if (kickoffDate && kickoffDate.getTime() > nowMs) {
    return {
      label: 'MATCH KICKOFF IN',
      countdownText: formatDurationMs(kickoffDate.getTime() - nowMs),
      targetType: 'kickoff',
    }
  }

  if (kickoffDate) {
    return {
      label: 'ROOM RELEASE',
      countdownText: 'PUBLISHING SOON',
      targetType: 'room',
    }
  }

  return {
    label: 'ROOM RELEASE',
    countdownText: tournament.roomPublishTime || '15M PRE-MATCH',
    targetType: 'room',
  }
}

/**
 * Resolves the single clear primary CTA for a tournament card across Home and Discovery views.
 * Outcomes: Register Now, Resume Payment, View Room Details, Join Waitlist, Slots Full, View Results (or View Arena).
 */
export function resolveTournamentCardAction({
  tournament,
  userRegistration = null,
  isRegistered = false,
  hasPendingPayment = false,
}) {
  const id = tournament?.id
  const detailPath = id ? `/tournaments/${id}` : '/tournaments'
  const statusState = getTournamentStatusState(tournament)
  const regStatus = normalizeRegistrationStatus(userRegistration?.status)
  const isCancelled = tournament?.status === 'Cancelled'
  const isActiveRegistration =
    Boolean(isRegistered || userRegistration) && regStatus !== 'Cancelled' && regStatus !== 'Rejected'
  const allowWaitlist = Boolean(
    tournament?.allowWaitlist ||
      tournament?.allow_waitlist ||
      tournament?.waitlistEnabled ||
      tournament?.waitlist_enabled
  )

  if (statusState.isCompleted) {
    return {
      key: 'view_results',
      label: 'View Results',
      to: detailPath,
      disabled: false,
      tone: 'neutral',
    }
  }

  if (isActiveRegistration) {
    return {
      key: 'view_room',
      label: 'View Room Details',
      to: detailPath,
      disabled: false,
      tone: 'emerald',
    }
  }

  if (hasPendingPayment && !isCancelled) {
    return {
      key: 'resume_payment',
      label: 'Resume Payment',
      to: `${detailPath}?action=resume`,
      disabled: false,
      tone: 'orange',
    }
  }

  if (statusState.isFull) {
    if (allowWaitlist && tournament?.status === 'Registration Open') {
      return {
        key: 'join_waitlist',
        label: 'Join Waitlist',
        to: `${detailPath}?action=register`,
        disabled: false,
        tone: 'orange',
      }
    }
    return {
      key: 'slots_full',
      label: 'Slots Full',
      to: detailPath,
      disabled: true,
      tone: 'danger',
    }
  }

  if (statusState.isOpen || tournament?.status === 'Registration Open') {
    return {
      key: 'register_now',
      label: 'Register Now',
      to: `${detailPath}?action=register`,
      disabled: false,
      tone: 'gold',
    }
  }

  return {
    key: 'view_arena',
    label: 'View Arena',
    to: detailPath,
    disabled: false,
    tone: 'neutral',
  }
}

/**
 * Shared Tailwind utility classes for tournament card primary CTA tones (0px sharp geometry, 44px touch target).
 */
export function getCardCtaClassName(tone, disabled = false) {
  const base =
    'w-full px-4 py-3 rounded-none font-headline font-extrabold text-xs transition-all duration-200 uppercase tracking-[0.14em] border min-h-[44px] flex items-center justify-between'

  if (disabled || tone === 'danger') {
    return `${base} bg-[#181818] text-[#71717A] border-white/10 cursor-not-allowed opacity-85`
  }
  if (tone === 'emerald') {
    return `${base} bg-[#10b981]/15 hover:bg-[#10b981] text-[#10b981] hover:text-[#090909] border-[#10b981]/50 hover:border-[#10b981] cursor-pointer active:scale-95`
  }
  if (tone === 'orange') {
    return `${base} bg-[#f29a38] hover:bg-[#f5c518] text-[#090909] border-[#f29a38] hover:border-[#f5c518] cursor-pointer active:scale-95`
  }
  if (tone === 'gold') {
    return `${base} bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] border-[#f5c518] cursor-pointer active:scale-95`
  }
  return `${base} bg-[#181818] hover:bg-[#f5c518] text-white hover:text-[#090909] border-white/15 hover:border-[#f5c518] cursor-pointer`
}
