import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { MiniMJLoader } from '../AuthLoader'
import {
  X,
  Users,
  Mail,
  User,
  ShieldCheck,
  Phone,
  CheckCircle2,
  Copy,
  Shield,
  Sparkles,
  Smartphone,
  Upload,
  Wallet,
  AlertTriangle,
  QrCode,
  ExternalLink,
  RotateCcw,
  Trash2,
  Clock,
  Bell,
} from 'lucide-react'
import { useTournaments } from '../../contexts/TournamentContext'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { isSupabaseConfigured, rawSupabaseUrl, supabase } from '../../lib/supabase'
import { uploadProfileProof, getPlayerProof } from '../../services/playerEvidenceService'
import {
  fetchUserWallet,
  generateWalletRegistrationIdempotencyKey,
  notifyWalletBalanceUpdated,
} from '../../services/walletService'
import {
  createFamgatewayOrder,
  verifyFamgatewayPayment,
} from '../../services/tournamentPaymentService'
import { getMyTeamPortalData } from '../../services/teamService'
import {
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
} from '../../services/notificationService'
import FormInput from '../common/FormInput'
import AuthAlert from '../common/AuthAlert'
import LoadingButton from '../common/LoadingButton'
import TurnstileWidget from '../common/TurnstileWidget'
import { isTurnstileEnabled, verifyTurnstileToken } from '../../services/turnstileService'
import { OFFICIAL_MJ_RULES } from '../common/OfficialRulebook'
import {
  toCanonicalIgn,
  isValidIgn,
} from '../../utils/playerIdentityUtils'
import {
  isValidEmail,
  isValidGameUid,
  isValidPhoneNumber,
  isValidTeamName,
  sanitizeString,
  sanitizeDigitsOnly,
} from '../../utils/validationUtils'
import {
  getTournamentMode,
} from '../../utils/tournamentUtils'

const REG_DRAFT_TTL_MS = 24 * 60 * 60 * 1000

function getRegistrationDraftKey(tournamentId, userId) {
  if (!tournamentId || !userId) return null
  return `mj_esports_reg_draft_${tournamentId}_${userId}`
}

function readRegistrationDraft(tournamentId, userId) {
  if (typeof window === 'undefined' || !window.localStorage) return null
  const key = getRegistrationDraftKey(tournamentId, userId)
  if (!key) return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null

    const savedAt = Number(parsed.updatedAt || parsed.savedAt || 0)
    if (!savedAt || Date.now() - savedAt > REG_DRAFT_TTL_MS) {
      window.localStorage.removeItem(key)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function writeRegistrationDraft(tournamentId, userId, payload) {
  if (typeof window === 'undefined' || !window.localStorage) return
  const key = getRegistrationDraftKey(tournamentId, userId)
  if (!key) return
  try {
    const now = Date.now()
    window.localStorage.setItem(
      key,
      JSON.stringify({
        ...payload,
        updatedAt: now,
        expiresAt: now + REG_DRAFT_TTL_MS,
      })
    )
  } catch (storageErr) {
    console.warn('[SlotBookingModal Draft Save Notice]:', storageErr?.message)
  }
}

function clearRegistrationDraft(tournamentId, userId) {
  if (typeof window === 'undefined' || !window.localStorage) return
  const key = getRegistrationDraftKey(tournamentId, userId)
  if (!key) return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage removal errors
  }
}

function extractCaptainProfileDefaults(user, profile) {
  const meta = user?.user_metadata || {}
  const playerIgn = String(
    meta.username || profile?.username || meta.fullName || meta.full_name || meta.name || ''
  ).trim()
  const captainName = String(
    meta.fullName || meta.full_name || meta.username || profile?.username || meta.name || ''
  ).trim()
  const email = String(user?.email || profile?.email || meta.email || '').trim()
  const freeFireUid = sanitizeDigitsOnly(
    meta.freeFireUid || meta.free_fire_uid || meta.game_uid || profile?.game_uid || profile?.freeFireUid || '',
    10
  )
  const whatsappNumber = sanitizeDigitsOnly(
    meta.whatsappNumber || meta.whatsapp || meta.phone || profile?.phone || '',
    10
  )
  return {
    playerIgn,
    captainName,
    email,
    freeFireUid,
    whatsappNumber,
  }
}

function buildInitialFormData(user, tournament, profile = null) {
  const defaults = extractCaptainProfileDefaults(user, profile)
  return {
    teamName: '',
    playerIgn: defaults.playerIgn,
    captainName: defaults.captainName,
    email: defaults.email,
    freeFireUid: defaults.freeFireUid,
    whatsappNumber: defaults.whatsappNumber,
    availabilityDate: tournament?.startDate || '2026-08-06',
    acceptRules: false,
    captainRole: 'Captain',
    teammates: ['', '', ''],
    teammateIgns: ['', '', ''],
    teammateRoles: ['Member', 'Member', 'Member'],
  }
}

function hasSavedDraftContent(draft, user, profile = null) {
  if (!draft) return false
  if (draft.paymentSession?.orderId || draft.walletIdempotencyKey) return true
  const fd = draft.formData
  if (!fd) return false
  const defaults = extractCaptainProfileDefaults(user, profile)
  return Boolean(
    (fd.teamName && String(fd.teamName).trim()) ||
    (fd.whatsappNumber && sanitizeDigitsOnly(fd.whatsappNumber, 10) !== defaults.whatsappNumber) ||
    fd.acceptRules ||
    (fd.freeFireUid && sanitizeDigitsOnly(fd.freeFireUid, 10) !== defaults.freeFireUid) ||
    (fd.captainName && String(fd.captainName).trim() !== defaults.captainName) ||
    (fd.email && String(fd.email).trim() !== defaults.email) ||
    (Array.isArray(fd.teammates) && fd.teammates.some((t) => Boolean(t && String(t).trim()))) ||
    (Array.isArray(fd.teammateIgns) && fd.teammateIgns.some((i) => Boolean(i && String(i).trim())))
  )
}

function evaluateRegistrationValidation({
  formData,
  isSolo,
  isDuo,
  isSquad,
  mode,
  proofFile,
  proofPreview,
  userId,
  turnstileRequired,
  turnstileToken,
}) {
  const cleanTeamName = sanitizeString(formData.teamName)
  const cleanPlayerIgn = sanitizeString(formData.playerIgn || formData.teamName)
  const cleanCaptainName = sanitizeString(formData.captainName)
  const cleanEmail = sanitizeString(formData.email)
  const cleanCaptainUid = sanitizeString(formData.freeFireUid)
  const cleanPhone = sanitizeString(formData.whatsappNumber)

  const requiredTeammatesCount = isDuo ? 1 : isSquad ? 3 : 0
  const maxScannedSlots = Math.max(
    requiredTeammatesCount,
    Array.isArray(formData.teammates) ? formData.teammates.length : 0
  )

  const uidOccurrences = new Map()
  const recordUid = (slotKey, uid) => {
    if (!uid) return
    const list = uidOccurrences.get(uid) || []
    list.push(slotKey)
    uidOccurrences.set(uid, list)
  }

  recordUid('freeFireUid', cleanCaptainUid)
  for (let i = 0; i < maxScannedSlots; i++) {
    const uid = sanitizeString(formData.teammates?.[i])
    if (i < requiredTeammatesCount || uid) {
      recordUid(`teammate_${i}`, uid)
    }
  }

  const duplicateUidErrors = {}
  let hasDuplicateUids = false
  for (const [, keys] of uidOccurrences.entries()) {
    if (keys.length > 1) {
      hasDuplicateUids = true
      const conflictsWithCaptain = keys.includes('freeFireUid')
      for (const slotKey of keys) {
        if (slotKey === 'freeFireUid') {
          duplicateUidErrors[slotKey] =
            'Captain UID cannot match any Teammate or Substitute UID'
        } else {
          duplicateUidErrors[slotKey] = conflictsWithCaptain
            ? 'UID cannot match Captain UID — every player must have a unique UID'
            : 'Duplicate UID detected across Teammates / Substitutes'
        }
      }
    }
  }

  const inlineFieldErrors = {}

  if (isSolo) {
    if (cleanPlayerIgn && !isValidIgn(cleanPlayerIgn)) {
      inlineFieldErrors.playerIgn = 'Player IGN must be between 1 and 30 characters'
    }
  } else if (cleanTeamName && !isValidTeamName(cleanTeamName)) {
    inlineFieldErrors.teamName = 'Team Name must be between 3 and 30 characters'
  }

  if (cleanEmail && !isValidEmail(cleanEmail)) {
    inlineFieldErrors.email = 'Please enter a valid email address'
  }

  if (cleanPhone && !isValidPhoneNumber(cleanPhone)) {
    inlineFieldErrors.whatsappNumber = `WhatsApp number must be exactly 10 digits (${cleanPhone.length}/10)`
  }

  if (cleanCaptainUid && !isValidGameUid(cleanCaptainUid)) {
    inlineFieldErrors.freeFireUid = `Game UID must be exactly 10 numeric digits (${cleanCaptainUid.length}/10)`
  } else if (duplicateUidErrors.freeFireUid) {
    inlineFieldErrors.freeFireUid = duplicateUidErrors.freeFireUid
  }

  for (let i = 0; i < maxScannedSlots; i++) {
    const uid = sanitizeString(formData.teammates?.[i])
    const ign = sanitizeString(formData.teammateIgns?.[i])
    const roleLabel =
      formData.teammateRoles?.[i] === 'Substitute'
        ? `Substitute`
        : `Teammate #${i + 1}`
    const uidKey = `teammate_${i}`
    const ignKey = `teammate_ign_${i}`
    const isRequiredSlot = i < requiredTeammatesCount

    if (uid && !isValidGameUid(uid)) {
      inlineFieldErrors[uidKey] = `${roleLabel} UID must be exactly 10 digits (${uid.length}/10)`
    } else if (duplicateUidErrors[uidKey]) {
      inlineFieldErrors[uidKey] = duplicateUidErrors[uidKey]
    } else if (isRequiredSlot && !uid && ign) {
      inlineFieldErrors[uidKey] = `Enter 10-digit UID for ${roleLabel} (${mode} mode)`
    }

    if (ign && !isValidIgn(ign)) {
      inlineFieldErrors[ignKey] = `${roleLabel} IGN must be 1-30 characters`
    } else if (isRequiredSlot && uid && !ign) {
      inlineFieldErrors[ignKey] = `In-Game Name (IGN) for ${roleLabel} is required`
    }
  }

  if (hasDuplicateUids) {
    inlineFieldErrors.teammates =
      'Duplicate UID detected — Captain, Teammates, and Substitutes must each have a unique UID'
  }

  const remainingRequirements = []
  if (!userId) {
    remainingRequirements.push({ key: 'auth', label: 'Sign in to your account' })
  }
  if (isSolo) {
    if (!cleanPlayerIgn || !isValidIgn(cleanPlayerIgn)) {
      remainingRequirements.push({ key: 'playerIgn', label: 'Player IGN / Display Name (1-30 chars)' })
    }
  } else if (!cleanTeamName || !isValidTeamName(cleanTeamName)) {
    remainingRequirements.push({ key: 'teamName', label: 'Team Name (3-30 chars)' })
  }
  if (!cleanCaptainName) {
    remainingRequirements.push({
      key: 'captainName',
      label: isSolo ? 'Player Full Name' : 'Captain Full Name',
    })
  }
  if (!cleanEmail || !isValidEmail(cleanEmail)) {
    remainingRequirements.push({ key: 'email', label: 'Valid Email Address' })
  }
  if (!cleanPhone || !isValidPhoneNumber(cleanPhone)) {
    remainingRequirements.push({ key: 'whatsappNumber', label: '10-Digit WhatsApp Number' })
  }
  if (!cleanCaptainUid || !isValidGameUid(cleanCaptainUid)) {
    remainingRequirements.push({
      key: 'freeFireUid',
      label: isSolo ? '10-Digit Free Fire UID' : 'Captain 10-Digit Free Fire UID',
    })
  }

  for (let i = 0; i < requiredTeammatesCount; i++) {
    const uid = sanitizeString(formData.teammates?.[i])
    const ign = sanitizeString(formData.teammateIgns?.[i])
    if (!uid || !isValidGameUid(uid)) {
      remainingRequirements.push({
        key: `teammate_${i}`,
        label: `Teammate #${i + 1} 10-Digit Free Fire UID`,
      })
    }
    if (!ign || !isValidIgn(ign)) {
      remainingRequirements.push({
        key: `teammate_ign_${i}`,
        label: `Teammate #${i + 1} In-Game Name (IGN)`,
      })
    }
  }

  if (hasDuplicateUids) {
    remainingRequirements.push({
      key: 'teammates',
      label: 'Resolve duplicate UIDs across Captain / Teammates / Substitutes',
    })
  }
  if (!proofFile && !proofPreview) {
    remainingRequirements.push({ key: 'proofFile', label: 'Free Fire Profile Screenshot' })
  }
  if (!formData.acceptRules) {
    remainingRequirements.push({ key: 'acceptRules', label: 'Accept Tournament Rules & Code of Conduct' })
  }
  if (turnstileRequired && !turnstileToken) {
    remainingRequirements.push({ key: 'turnstile', label: 'Complete Security Check' })
  }

  return {
    inlineFieldErrors,
    remainingRequirements,
    hasDuplicateUids,
    isFormValid: remainingRequirements.length === 0,
  }
}

export default function SlotBookingModal({ tournament, onClose, onRegistered }) {
  const { registerTeam, registerTeamWithWallet, refreshUserTournamentState } = useTournaments()
  const { user, profile } = useAuth()
  const { showSuccess, showError } = useToast()
  const navigate = useNavigate()

  const modeConfig = getTournamentMode(tournament)

  // Authoritative Mode Resolution:
  // Normalizes tournament.format, tournament.mode, tournament.match_format, tournament.matchFormat,
  // team_size, and modeConfig to guarantee robust format detection across all data representations.
  const rawModeString = (
    tournament?.mode ||
    tournament?.format ||
    tournament?.match_format ||
    tournament?.matchFormat ||
    modeConfig?.mode ||
    ''
  ).toLowerCase().trim()

  const rawTeamSize = Number(tournament?.team_size ?? tournament?.teamSize ?? 0)

  let registrationMode = 'SQUAD'
  if (
    rawModeString.includes('solo') ||
    rawModeString.includes('(1p)') ||
    rawTeamSize === 1 ||
    modeConfig?.mode === 'Solo'
  ) {
    registrationMode = 'SOLO'
  } else if (
    rawModeString.includes('duo') ||
    rawModeString.includes('(2p)') ||
    rawTeamSize === 2 ||
    modeConfig?.mode === 'Duo'
  ) {
    registrationMode = 'DUO'
  }

  const isSolo = registrationMode === 'SOLO'
  const isDuo = registrationMode === 'DUO'
  const isSquad = registrationMode === 'SQUAD'

  const mode = isSolo ? 'Solo' : isDuo ? 'Duo' : 'Squad'

  const tournamentId = tournament?.id
  const userId = user?.id

  const entryFeeStr = String(tournament?.entryFee || tournament?.entry_fee || 'Free').trim()
  const rawFeeDigits = entryFeeStr.replace(/[^0-9.]/g, '')
  const numericEntryFee = entryFeeStr.toLowerCase() === 'free' || !rawFeeDigits ? 0 : parseFloat(rawFeeDigits)
  const isFreeTournament = numericEntryFee <= 0

  const [initialDraft] = useState(() => readRegistrationDraft(tournament?.id, user?.id))

  const [formData, setFormData] = useState(() => {
    const defaults = buildInitialFormData(user, tournament, profile)
    const saved = initialDraft?.formData
    if (!saved || typeof saved !== 'object') return defaults
    return {
      ...defaults,
      ...saved,
      teammates: [
        String(saved.teammates?.[0] || ''),
        String(saved.teammates?.[1] || ''),
        String(saved.teammates?.[2] || ''),
      ],
      teammateIgns: [
        String(saved.teammateIgns?.[0] || ''),
        String(saved.teammateIgns?.[1] || ''),
        String(saved.teammateIgns?.[2] || ''),
      ],
      teammateRoles: [
        String(saved.teammateRoles?.[0] || 'Member'),
        String(saved.teammateRoles?.[1] || 'Member'),
        String(saved.teammateRoles?.[2] || 'Member'),
      ],
      captainRole: String(saved.captainRole || 'Captain'),
    }
  })

  const [draftRestored, setDraftRestored] = useState(() =>
    hasSavedDraftContent(initialDraft, user, profile)
  )
  const [draftSavedAt, setDraftSavedAt] = useState(() => initialDraft?.updatedAt || null)
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(() => {
    if (isFreeTournament) return 'free'
    return initialDraft?.selectedPaymentMethod === 'wallet' ? 'wallet' : 'upi'
  })
  const [activeStep, setActiveStep] = useState(() => {
    if (initialDraft?.paymentSession?.orderId) return 'recovery'
    return initialDraft?.activeStep || 'form'
  })

  const [fieldErrors, setFieldErrors] = useState({})
  const [error, setError] = useState(null)
  const [registrationSummary, setRegistrationSummary] = useState(null)
  const [notifPermission, setNotifPermission] = useState(() => getBrowserNotificationPermission())
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submittingStep, setSubmittingStep] = useState('')
  const [copied, setCopied] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState(null)
  const [turnstileKey, setTurnstileKey] = useState(0)

  // N3.5: Team Auto-Fill State
  const [isTeamLoading, setIsTeamLoading] = useState(false)
  const [pendingTeamToApply, setPendingTeamToApply] = useState(null)
  const [showNoTeamModal, setShowNoTeamModal] = useState(false)
  const [populatedTeamInfo, setPopulatedTeamInfo] = useState(null)

  // Profile Proof Attachment State
  const [proofFile, setProofFile] = useState(null)
  const [proofPreview, setProofPreview] = useState('')
  const [proofStoragePath, setProofStoragePath] = useState('')
  const [proofSource, setProofSource] = useState('')
  const proofClearedRef = useRef(false)
  const [showRulebook, setShowRulebook] = useState(false)

  // Phase 9.3: Wallet Payment State
  const [walletData, setWalletData] = useState(null)
  const [walletLoading, setWalletLoading] = useState(false)
  const [walletIdempotencyKey, setWalletIdempotencyKey] = useState(() => initialDraft?.walletIdempotencyKey || null)

  // FamGateway Checkout Session State (Exclusive Payment Gateway)
  const [famgatewaySession, setFamgatewaySession] = useState(() => initialDraft?.paymentSession || null)
  const [isRecoveredPayment, setIsRecoveredPayment] = useState(() => Boolean(initialDraft?.paymentSession?.orderId))
  const [isCheckingRecovery, setIsCheckingRecovery] = useState(false)
  const [isVerifyingFamgateway, setIsVerifyingFamgateway] = useState(false)
  const [showQrFallback, setShowQrFallback] = useState(true)
  const [qrLoadError, setQrLoadError] = useState(false)
  const [famgatewayCountdown, setFamgatewayCountdown] = useState(() => {
    const createdAt = Number(initialDraft?.paymentSession?.createdAt || 0)
    if (createdAt > 0) {
      const elapsed = Math.floor((Date.now() - createdAt) / 1000)
      return Math.max(20, Math.min(600, 600 - elapsed))
    }
    return 600
  })
  const [pendingRegistrationPayload, setPendingRegistrationPayload] = useState(
    () => initialDraft?.pendingRegistrationPayload || null
  )
  const [capacityRefundNotice, setCapacityRefundNotice] = useState(null)
  const [pendingStatusBanner, setPendingStatusBanner] = useState(null)

  // Supabase Realtime & Safe Polling refs for FamGateway payment lifecycle
  const isPollingRef = useRef(false)
  const verificationInFlightRef = useRef(false)
  const verificationPromiseRef = useRef(null)
  const isManualVerificationRef = useRef(false)
  const pollTimeoutRef = useRef(null)
  const realtimeChannelRef = useRef(null)
  const activeOrderIdRef = useRef(null)
  const isMountedRef = useRef(true)
  const isTerminalRef = useRef(false)
  const consecutivePollCountRef = useRef(0)
  const recheckPendingRef = useRef(false)
  const runVerificationRef = useRef(null)
  const realtimeConsumedHandlerRef = useRef(null)
  const recoveryRanRef = useRef(false)
  const lastFocusCheckAtRef = useRef(0)
  const orderCreatedAtRef = useRef(0)
  const lastAppReturnAtRef = useRef(0)
  const prewarmedOrderIdRef = useRef(null)
  const activeStepRef = useRef(activeStep)
  const hasSavedDraftRef = useRef(hasSavedDraftContent(initialDraft, user, profile))

  useEffect(() => {
    activeStepRef.current = activeStep
  }, [activeStep])

  // Auto-fill empty captain fields from profile metadata when opening form without draft overrides
  useEffect(() => {
    if (!userId || hasSavedDraftRef.current) return
    const defaults = extractCaptainProfileDefaults(user, profile)
    if (
      !defaults.playerIgn &&
      !defaults.captainName &&
      !defaults.email &&
      !defaults.freeFireUid &&
      !defaults.whatsappNumber
    ) {
      return
    }
    Promise.resolve().then(() => {
      if (!isMountedRef.current) return
      setFormData((prev) => {
        const nextPlayerIgn = prev.playerIgn || defaults.playerIgn
        const nextCaptainName = prev.captainName || defaults.captainName
        const nextEmail = prev.email || defaults.email
        const nextUid = prev.freeFireUid || defaults.freeFireUid
        const nextWhatsapp = prev.whatsappNumber || defaults.whatsappNumber
        if (
          nextPlayerIgn === prev.playerIgn &&
          nextCaptainName === prev.captainName &&
          nextEmail === prev.email &&
          nextUid === prev.freeFireUid &&
          nextWhatsapp === prev.whatsappNumber
        ) {
          return prev
        }
        return {
          ...prev,
          playerIgn: nextPlayerIgn,
          captainName: nextCaptainName,
          email: nextEmail,
          freeFireUid: nextUid,
          whatsappNumber: nextWhatsapp,
        }
      })
    })
  }, [profile, user, userId])

  // Auto-fill game profile image from player_identity_evidence or public.profiles.avatar_url
  useEffect(() => {
    if (!userId || proofFile || proofPreview || proofClearedRef.current) return
    let cancelled = false

    async function loadProfileImageDefaults() {
      const profileAvatar = String(
        profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.avatarUrl || ''
      ).trim()

      try {
        const latestProof = await getPlayerProof(userId)
        if (cancelled || !isMountedRef.current || proofClearedRef.current) return
        if (latestProof?.signedUrl || latestProof?.storage_path) {
          setProofPreview(latestProof.signedUrl || profileAvatar)
          setProofStoragePath(latestProof.storage_path || '')
          setProofSource('profile')
          return
        }
      } catch (err) {
        console.warn('[SlotBookingModal] Profile proof preload notice:', err)
      }

      if (!cancelled && isMountedRef.current && !proofClearedRef.current && profileAvatar) {
        setProofPreview(profileAvatar)
        setProofStoragePath('')
        setProofSource('profile')
      }
    }

    loadProfileImageDefaults()
    return () => {
      cancelled = true
    }
  }, [profile?.avatar_url, proofFile, proofPreview, user?.user_metadata?.avatarUrl, user?.user_metadata?.avatar_url, userId])

  const handleFillFromProfile = useCallback(() => {
    if (!userId) {
      showError('Please sign in to fill details from your profile.', 'Authentication Required')
      return
    }
    const defaults = extractCaptainProfileDefaults(user, profile)
    const profileAvatar = String(
      profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.avatarUrl || ''
    ).trim()
    const hasAnyDetail = Boolean(
      defaults.playerIgn ||
      defaults.captainName ||
      defaults.email ||
      defaults.freeFireUid ||
      defaults.whatsappNumber ||
      profileAvatar
    )
    if (!hasAnyDetail) {
      showError(
        'No saved IGN, Free Fire UID, email, or WhatsApp number was found in your profile.',
        'Profile Incomplete'
      )
      return
    }
    setFormData((prev) => ({
      ...prev,
      playerIgn: isSolo ? (defaults.playerIgn || prev.playerIgn) : prev.playerIgn,
      teamName: isSolo ? (defaults.playerIgn || prev.teamName) : prev.teamName,
      captainName: defaults.captainName || prev.captainName,
      email: defaults.email || prev.email,
      freeFireUid: defaults.freeFireUid || prev.freeFireUid,
      whatsappNumber: defaults.whatsappNumber || prev.whatsappNumber,
    }))
    if (!proofFile && !proofPreview && profileAvatar) {
      proofClearedRef.current = false
      setProofPreview(profileAvatar)
      setProofStoragePath('')
      setProofSource('profile')
    }
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.playerIgn
      delete next.captainName
      delete next.email
      delete next.freeFireUid
      delete next.proofFile
      delete next.whatsappNumber
      return next
    })
    showSuccess('Captain profile details restored from your account.')
  }, [isSolo, profile, proofFile, proofPreview, showError, showSuccess, user, userId])

  // Automatic refund handler when verified payment encounters capacity saturation or duplicate registration
  const handleCapacitySaturationRefund = useCallback(
    async (paymentId, amount, utr, reason = 'Tournament Full Capacity') => {
      try {
        if (!isSupabaseConfigured) return false
        const { data: refundRes, error: refundErr } = await supabase.rpc(
          'refund_unregistered_verified_payment',
          { p_payment_id: paymentId, p_reason: reason }
        )
        if (!refundErr && refundRes?.success) {
          clearRegistrationDraft(tournamentId, userId)
          if (typeof refundRes.balance_after === 'number') {
            notifyWalletBalanceUpdated(refundRes.balance_after)
          }
          setCapacityRefundNotice({
            amount: refundRes.amount || amount,
            utr: utr,
            balanceAfter: refundRes.balance_after,
            walletLedgerId: refundRes.wallet_ledger_id,
          })
          const isDuplicate = reason.toLowerCase().includes('duplicate')
          showError(
            isDuplicate
              ? `You are already registered for this tournament! Your duplicate entry fee of ₹${refundRes.amount || amount} has been credited to your in-app wallet balance.`
              : `Payment of ₹${refundRes.amount || amount} was received, but tournament slots filled up! Your entry fee has been automatically credited to your in-app wallet balance.`,
            isDuplicate ? 'Already Registered — Refund Credited' : 'Tournament Full — Refund Credited'
          )
          setPendingStatusBanner(null)
          setFamgatewaySession(null)
          setIsRecoveredPayment(false)
          setIsVerifyingFamgateway(false)
          return true
        }
      } catch (refundEx) {
        console.error('[Capacity Saturation Auto-Refund Exception]:', refundEx)
      }
      return false
    },
    [showError, tournamentId, userId]
  )

  const handleClearDraft = useCallback(() => {
    clearRegistrationDraft(tournamentId, userId)
    hasSavedDraftRef.current = false
    setFormData(buildInitialFormData(user, tournament, profile))
    proofClearedRef.current = false
    setProofFile(null)
    setProofPreview('')
    setProofStoragePath('')
    setProofSource('')
    setPopulatedTeamInfo(null)
    setFieldErrors({})
    setError(null)
    setPendingStatusBanner(null)
    setPendingRegistrationPayload(null)
    setWalletIdempotencyKey(null)
    setFamgatewaySession(null)
    setIsRecoveredPayment(false)
    setSelectedPaymentMethod(isFreeTournament ? 'free' : 'upi')
    setActiveStep('form')
    setDraftRestored(false)
    setDraftSavedAt(null)
  }, [isFreeTournament, profile, tournament, tournamentId, user, userId])

  // Lock body scrolling when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  // Keyboard Escape dismissal prioritizing nested overlays first
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      if (showRulebook) {
        setShowRulebook(false)
        return
      }
      if (pendingTeamToApply) {
        setPendingTeamToApply(null)
        return
      }
      if (showNoTeamModal) {
        setShowNoTeamModal(false)
        return
      }
      if (!isSubmitting) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSubmitting, onClose, pendingTeamToApply, showNoTeamModal, showRulebook])

  // Countdown timer for active FamGateway session
  useEffect(() => {
    if (!famgatewaySession) return
    const timer = setInterval(() => {
      setFamgatewayCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer)
          setError('Payment session expired. Please start over.')
          setFamgatewaySession(null)
          setIsRecoveredPayment(false)
          setActiveStep('form')
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [famgatewaySession])

  // Cleanup helper for payment timers and Realtime channels
  const cleanupPaymentListeners = useCallback(() => {
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current)
      pollTimeoutRef.current = null
    }
    if (realtimeChannelRef.current) {
      try {
        supabase.removeChannel(realtimeChannelRef.current)
      } catch (e) {
        console.warn('[Realtime Cleanup Notice]:', e?.message)
      }
      realtimeChannelRef.current = null
    }
  }, [])

  // Component unmount cleanup
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      cleanupPaymentListeners()
    }
  }, [cleanupPaymentListeners])

  // Auto-save form draft, roster roles, payment method, and active step to localStorage
  useEffect(() => {
    if (!tournament?.id || !user?.id) return
    if (registrationSummary || capacityRefundNotice) return

    const hasDirtyInput =
      Boolean(famgatewaySession?.orderId) ||
      Boolean(walletIdempotencyKey) ||
      Boolean(formData.teamName && formData.teamName.trim()) ||
      Boolean(formData.whatsappNumber && formData.whatsappNumber.trim()) ||
      Boolean(formData.acceptRules) ||
      Boolean(formData.freeFireUid && formData.freeFireUid !== (user?.user_metadata?.freeFireUid || '')) ||
      formData.teammates.some((t) => Boolean(t && t.trim())) ||
      formData.teammateIgns.some((ign) => Boolean(ign && ign.trim())) ||
      selectedPaymentMethod !== (isFreeTournament ? 'free' : 'upi')

    if (!hasDirtyInput) return

    const teammateIndices = isDuo ? [0] : isSquad ? [0, 1, 2] : []
    const roster = [
      {
        ign: toCanonicalIgn(isSolo ? (formData.playerIgn || formData.teamName) : formData.captainName),
        uid: sanitizeString(formData.freeFireUid),
        role: formData.captainRole || 'Captain',
      },
      ...teammateIndices.map((idx) => ({
        ign: toCanonicalIgn(formData.teammateIgns[idx] || ''),
        uid: sanitizeString(formData.teammates[idx] || ''),
        role: formData.teammateRoles?.[idx] || 'Member',
      })),
    ]

    writeRegistrationDraft(tournament.id, user.id, {
      tournamentId: tournament.id,
      userId: user.id,
      formData,
      roster,
      selectedPaymentMethod,
      activeStep: famgatewaySession?.orderId
        ? isRecoveredPayment
          ? 'recovery'
          : 'payment_upi'
        : activeStep,
      modalOpen: Boolean(famgatewaySession?.orderId || walletIdempotencyKey || isSubmitting),
      paymentSession: famgatewaySession || null,
      pendingRegistrationPayload: pendingRegistrationPayload || null,
      walletIdempotencyKey: walletIdempotencyKey || null,
    })
  }, [
    tournament?.id,
    user?.id,
    user?.user_metadata?.freeFireUid,
    formData,
    selectedPaymentMethod,
    activeStep,
    famgatewaySession,
    pendingRegistrationPayload,
    walletIdempotencyKey,
    registrationSummary,
    capacityRefundNotice,
    isFreeTournament,
    isSolo,
    isDuo,
    isSquad,
    isRecoveredPayment,
    isSubmitting,
  ])

  // Accidental page reload guard whenever form has unsaved progress or payment is in-flight
  const hasUnsavedOrActiveFlow = Boolean(
    !registrationSummary &&
    !capacityRefundNotice &&
    (
      famgatewaySession?.orderId ||
      isSubmitting ||
      Boolean(proofFile || proofPreview) ||
      Boolean(formData.teamName && formData.teamName.trim()) ||
      Boolean(formData.whatsappNumber && formData.whatsappNumber.trim()) ||
      Boolean(formData.acceptRules) ||
      formData.teammates.some((t) => Boolean(t && t.trim())) ||
      formData.teammateIgns.some((ign) => Boolean(ign && ign.trim()))
    )
  )

  useEffect(() => {
    if (!hasUnsavedOrActiveFlow) return
    const handleBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
      return ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedOrActiveFlow])

  const famgatewayOrderId = famgatewaySession?.orderId || null
  const famgatewayPaymentRecordId = famgatewaySession?.paymentRecordId || null
  const famgatewayOrderCreatedAt = Number(famgatewaySession?.createdAt) || 0

  const finalizeConfirmedSlot = useCallback(
    ({ registeredRecord, effectivePayload, paymentId, fallbackRef }) => {
      const cleanName = isSolo
        ? ''
        : (registeredRecord?.team_name || effectivePayload?.name || sanitizeString(formData.teamName))
      const cleanCaptain =
        registeredRecord?.captain_name ||
        registeredRecord?.captain_ign ||
        effectivePayload?.captain ||
        toCanonicalIgn(formData.captainName)
      const cleanUid =
        registeredRecord?.free_fire_uid ||
        registeredRecord?.captain_uid ||
        effectivePayload?.freeFireUid ||
        sanitizeString(formData.freeFireUid)
      const resolvedRefId =
        effectivePayload?.refId ||
        registeredRecord?.registration_ref ||
        registeredRecord?.team_name ||
        'REG-CONFIRMED'

      isTerminalRef.current = true
      cleanupPaymentListeners()
      clearRegistrationDraft(tournamentId, userId)
      setError(null)
      setPendingStatusBanner(null)
      setIsVerifyingFamgateway(false)
      setSubmittingStep('')
      setFamgatewaySession(null)
      setIsRecoveredPayment(false)

      showSuccess(
        'Payment & Registration Confirmed',
        `Slot Confirmed • Ref: ${resolvedRefId || paymentId || fallbackRef}`
      )

      if (onRegistered && registeredRecord) {
        onRegistered(registeredRecord)
      }
      Promise.resolve(refreshUserTournamentState?.()).catch(() => {})

      setRegistrationSummary({
        refId: resolvedRefId,
        teamName: cleanName,
        captain: cleanCaptain,
        mode,
        freeFireUid: cleanUid,
        teammates: effectivePayload?.teammates || [],
        teammateIgns: effectivePayload?.teammateIgns || [],
        status: registeredRecord?.status || 'Approved',
        paymentStatus: registeredRecord?.payment_status || 'Paid',
        paymentId: paymentId || fallbackRef,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        registeredRecord,
      })
      setActiveStep('confirmed')
    },
    [
      cleanupPaymentListeners,
      formData.captainName,
      formData.freeFireUid,
      formData.teamName,
      isSolo,
      mode,
      onRegistered,
      refreshUserTournamentState,
      showSuccess,
      tournamentId,
      userId,
    ]
  )

  // Process authoritative server verification result
  const processVerificationResult = useCallback(
    async (verifyRes, currentOrderId) => {
      if (
        !isMountedRef.current ||
        activeOrderIdRef.current !== (currentOrderId || famgatewayPaymentRecordId)
      ) {
        return false
      }

      const fallbackTeammatesCount = isDuo ? 1 : isSquad ? 3 : 0
      const effectivePayload = pendingRegistrationPayload || {
        refId: `REG-MJ-${Date.now().toString(36).toUpperCase()}`,
        name: isSolo
          ? (toCanonicalIgn(formData.teamName || formData.playerIgn || formData.captainName) || 'Solo Player')
          : sanitizeString(formData.teamName),
        captain: toCanonicalIgn(formData.captainName),
        email: sanitizeString(formData.email),
        freeFireUid: sanitizeString(formData.freeFireUid),
        whatsappNumber: sanitizeString(formData.whatsappNumber),
        mode,
        teammates: formData.teammates.slice(0, fallbackTeammatesCount).map((t) => sanitizeString(t)),
        teammateIgns: formData.teammateIgns.slice(0, fallbackTeammatesCount).map((t) => toCanonicalIgn(t)),
      }

      const normalizedStatus = String(verifyRes?.status || '').toUpperCase()
      if (
        verifyRes?.success &&
        (normalizedStatus === 'VERIFIED' ||
          normalizedStatus === 'CONSUMED' ||
          verifyRes?.already_consumed)
      ) {
        isTerminalRef.current = true
        cleanupPaymentListeners()
        setError(null)
        setPendingStatusBanner(null)
        setIsVerifyingFamgateway(true)
        setSubmittingStep('Confirming Registration...')

        let registeredRecord = verifyRes.teamRecord || null
        if (verifyRes.already_consumed || normalizedStatus === 'CONSUMED') {
          registeredRecord = registeredRecord || {
            id: verifyRes.registration_id,
            team_name: effectivePayload.name,
            captain_ign: effectivePayload.captain,
            captain_uid: effectivePayload.freeFireUid,
            captain_phone: effectivePayload.whatsappNumber,
            email: effectivePayload.email,
            mode,
            registration_ref: effectivePayload.refId,
          }
        } else {
          try {
            registeredRecord = await registerTeam(tournamentId, {
              ...effectivePayload,
              paymentId: verifyRes.payment_id,
              razorpayPaymentId: verifyRes.utr || currentOrderId,
              status: 'Approved',
              paymentStatus: 'Paid',
            })
          } catch (regErr) {
            const errMsg = String(regErr?.message || '').toLowerCase()
            if (
              errMsg.includes('tournament_full') ||
              errMsg.includes('slots are full') ||
              errMsg.includes('slots for this tournament are full') ||
              errMsg.includes('tournament is full')
            ) {
              const refunded = await handleCapacitySaturationRefund(
                verifyRes.payment_id,
                verifyRes.amount,
                verifyRes.utr,
                'Tournament Full Capacity'
              )
              if (refunded) return true
            }
            if (errMsg.includes('already registered') || errMsg.includes('duplicate_user_account')) {
              const refunded = await handleCapacitySaturationRefund(
                verifyRes.payment_id,
                verifyRes.amount,
                verifyRes.utr,
                'Duplicate Registration Refund'
              )
              if (refunded) return true
            }
            throw regErr
          }
        }

        finalizeConfirmedSlot({
          registeredRecord,
          effectivePayload,
          paymentId: verifyRes.utr || currentOrderId,
          fallbackRef: currentOrderId,
        })
        return true
      } else if (normalizedStatus === 'EXPIRED' || normalizedStatus === 'FAILED') {
        isTerminalRef.current = true
        cleanupPaymentListeners()
        setPendingStatusBanner(null)
        setError('Payment order expired or failed. Please start over.')
        setFamgatewaySession(null)
        setIsRecoveredPayment(false)
        setActiveStep('form')
        setIsVerifyingFamgateway(false)
        return true
      } else if (normalizedStatus === 'REFUNDED' || verifyRes?.already_refunded) {
        isTerminalRef.current = true
        cleanupPaymentListeners()
        setPendingStatusBanner(null)
        clearRegistrationDraft(tournamentId, userId)
        setCapacityRefundNotice({
          amount: verifyRes.amount,
          utr: verifyRes.utr || currentOrderId,
        })
        showError(
          `Payment of ₹${verifyRes.amount || ''} was received, but tournament slots filled up! Your entry fee has been automatically credited to your in-app wallet balance.`,
          'Tournament Full — Refund Credited'
        )
        setFamgatewaySession(null)
        setIsRecoveredPayment(false)
        setIsVerifyingFamgateway(false)
        return true
      }

      return false
    },
    [
      cleanupPaymentListeners,
      famgatewayPaymentRecordId,
      finalizeConfirmedSlot,
      formData,
      handleCapacitySaturationRefund,
      isDuo,
      isSolo,
      isSquad,
      mode,
      pendingRegistrationPayload,
      registerTeam,
      showError,
      tournamentId,
      userId,
    ]
  )

  const handleRealtimeConsumedRow = useCallback(
    (newRow, currentOrderId) => {
      if (!newRow || !isMountedRef.current || isTerminalRef.current) return
      const activeKey = famgatewayOrderId || famgatewayPaymentRecordId
      if (!activeKey || activeOrderIdRef.current !== activeKey) return

      const fallbackTeammatesCount = isDuo ? 1 : isSquad ? 3 : 0
      const regMeta = newRow?.metadata?.registration_data || {}
      const effectivePayload = pendingRegistrationPayload || {
        refId: regMeta.refId || `REG-MJ-${Date.now().toString(36).toUpperCase()}`,
        name:
          regMeta.name ||
          (isSolo
            ? (toCanonicalIgn(formData.teamName || formData.playerIgn || formData.captainName) || 'Solo Player')
            : sanitizeString(formData.teamName)),
        captain: regMeta.captain || toCanonicalIgn(formData.captainName),
        email: regMeta.email || sanitizeString(formData.email),
        freeFireUid: regMeta.freeFireUid || sanitizeString(formData.freeFireUid),
        whatsappNumber: regMeta.whatsappNumber || sanitizeString(formData.whatsappNumber),
        mode,
        teammates:
          Array.isArray(regMeta.teammates) && regMeta.teammates.length > 0
            ? regMeta.teammates
            : formData.teammates.slice(0, fallbackTeammatesCount).map((t) => sanitizeString(t)),
        teammateIgns:
          Array.isArray(regMeta.teammateIgns) && regMeta.teammateIgns.length > 0
            ? regMeta.teammateIgns
            : formData.teammateIgns.slice(0, fallbackTeammatesCount).map((t) => toCanonicalIgn(t)),
      }

      const paymentRef =
        newRow?.metadata?.verified_utr ||
        newRow?.metadata?.bank_utr ||
        newRow?.provider_payment_id ||
        currentOrderId ||
        newRow?.provider_order_id

      const registeredRecord = {
        id: newRow.registration_id,
        team_name: effectivePayload.name,
        captain_name: effectivePayload.captain,
        captain_ign: effectivePayload.captain,
        free_fire_uid: effectivePayload.freeFireUid,
        captain_uid: effectivePayload.freeFireUid,
        captain_phone: effectivePayload.whatsappNumber,
        email: effectivePayload.email,
        mode,
        registration_ref: effectivePayload.refId,
        status: 'Approved',
        payment_status: 'Paid',
        payment_id: newRow.id,
        transaction_id: paymentRef,
      }

      finalizeConfirmedSlot({
        registeredRecord,
        effectivePayload,
        paymentId: paymentRef,
        fallbackRef: currentOrderId || newRow?.provider_order_id || newRow.id,
      })
    },
    [
      famgatewayOrderId,
      famgatewayPaymentRecordId,
      finalizeConfirmedSlot,
      formData.captainName,
      formData.email,
      formData.freeFireUid,
      formData.playerIgn,
      formData.teamName,
      formData.teammateIgns,
      formData.teammates,
      formData.whatsappNumber,
      isDuo,
      isSolo,
      isSquad,
      mode,
      pendingRegistrationPayload,
    ]
  )

  useEffect(() => {
    realtimeConsumedHandlerRef.current = handleRealtimeConsumedRow
  }, [handleRealtimeConsumedRow])

  // Adaptive polling schedule: 1.5s burst for first 10s after UPI app return, 2.5s up to 15s, 4s for 15-45s, 7s after
  const getAdaptivePollDelayMs = useCallback(() => {
    const now = Date.now()
    const sinceOrderMs = orderCreatedAtRef.current > 0 ? Math.max(0, now - orderCreatedAtRef.current) : 0
    const elapsedSinceReturn =
      lastAppReturnAtRef.current > 0 ? Math.max(0, now - lastAppReturnAtRef.current) : Infinity

    if (elapsedSinceReturn < 10000) {
      return 1500
    }
    if (sinceOrderMs < 15000 || elapsedSinceReturn < 15000) {
      return 2500
    }
    if (sinceOrderMs < 45000 || elapsedSinceReturn < 45000) {
      return 4000
    }
    return 7000
  }, [])

  // Core verification runner with concurrency guard and adaptive polling cadence
  const runVerification = useCallback(
    async (trigger = 'poll') => {
      const currentOrderId = famgatewayOrderId
      if (!currentOrderId || !isMountedRef.current || isTerminalRef.current) {
        return null
      }

      // Concurrency lock: strictly prevent overlapping verification requests
      if (verificationInFlightRef.current || isPollingRef.current) {
        if (trigger === 'realtime' || trigger === 'focus') {
          // If a poll is in-flight when Realtime or app-return triggers, queue an immediate recheck
          recheckPendingRef.current = trigger
        }
        return verificationPromiseRef.current
      }

      verificationInFlightRef.current = true
      isPollingRef.current = true
      if (trigger === 'manual') {
        setIsVerifyingFamgateway(true)
        setError(null)
      } else if (trigger === 'focus') {
        setError(null)
        setPendingStatusBanner((prev) => ({
          message: 'Checking UPI settlement...',
          checkedAt: prev?.checkedAt || null,
          isRetryableError: false,
          isCheckingSettlement: true,
        }))
      }

      // Clear pending scheduled poll while active request executes
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current)
        pollTimeoutRef.current = null
      }

      const verificationPromise = (async () => {
        try {
          const verifyRes = await verifyFamgatewayPayment({
            orderId: currentOrderId,
            tournamentId,
          })

          if (!isMountedRef.current || activeOrderIdRef.current !== (currentOrderId || famgatewayPaymentRecordId)) {
            return null
          }

          const isTerminal = await processVerificationResult(verifyRes, currentOrderId)

          if (!isTerminal) {
            setError(null)
            setPendingStatusBanner({
              message:
                verifyRes?.message ||
                'Bank confirmation is still in progress. Please wait a few seconds and check again.',
              checkedAt: Date.now(),
              isRetryableError: false,
            })

            consecutivePollCountRef.current += 1
            const nextDelay = getAdaptivePollDelayMs()

            if (isMountedRef.current && !isTerminalRef.current && activeOrderIdRef.current === (currentOrderId || famgatewayPaymentRecordId)) {
              pollTimeoutRef.current = setTimeout(() => {
                runVerificationRef.current?.('poll')
              }, nextDelay)
            }
          }
          return verifyRes
        } catch (err) {
          if (!isMountedRef.current || activeOrderIdRef.current !== (currentOrderId || famgatewayPaymentRecordId)) return null
          console.warn(`[FamGateway ${trigger} Verification Warning]:`, err?.message)

          setError(null)
          setPendingStatusBanner({
            message:
              'Bank confirmation check is taking longer than expected. Please wait a few seconds or tap Retry Request.',
            checkedAt: Date.now(),
            isRetryableError: true,
          })

          // On non-terminal transient failure, schedule next poll with adaptive cadence
          if (!isTerminalRef.current && activeOrderIdRef.current === (currentOrderId || famgatewayPaymentRecordId)) {
            consecutivePollCountRef.current += 1
            const nextDelay = getAdaptivePollDelayMs()
            pollTimeoutRef.current = setTimeout(() => {
              runVerificationRef.current?.('poll')
            }, nextDelay)
          }
          return null
        } finally {
          if (verificationPromiseRef.current === verificationPromise) {
            verificationPromiseRef.current = null
            verificationInFlightRef.current = false
            isPollingRef.current = false
          }
          if (trigger === 'manual' && !isManualVerificationRef.current && isMountedRef.current) {
            setIsVerifyingFamgateway(false)
          }

          // Drain any queued Realtime or focus trigger immediately if state is not terminal
          if (
            recheckPendingRef.current &&
            !isTerminalRef.current &&
            isMountedRef.current &&
            activeOrderIdRef.current === (currentOrderId || famgatewayPaymentRecordId)
          ) {
            const queuedTrigger = typeof recheckPendingRef.current === 'string' ? recheckPendingRef.current : 'realtime'
            recheckPendingRef.current = false
            runVerificationRef.current?.(queuedTrigger)
          }
        }
      })()

      verificationPromiseRef.current = verificationPromise
      return verificationPromise
    },
    [famgatewayOrderId, famgatewayPaymentRecordId, getAdaptivePollDelayMs, processVerificationResult, tournamentId]
  )
  useEffect(() => {
    runVerificationRef.current = runVerification
  }, [runVerification])

  // Post-Refresh Backend Recovery & Double-Payment Guard
  useEffect(() => {
    if (!isSupabaseConfigured || !user?.id || !tournament?.id) return
    if (recoveryRanRef.current) return
    recoveryRanRef.current = true

    let active = true
    const runRecoveryCheck = async () => {
      if (!active || !isMountedRef.current) return
      setIsCheckingRecovery(true)

      try {
        // 1. Check existing confirmed registration first (prevents duplicate payment if webhook settled during reload)
        const { data: regRows } = await supabase
          .from('tournament_registrations')
          .select('id, team_name, captain_name, free_fire_uid, status, payment_status, payment_id, transaction_id, registered_at')
          .eq('tournament_id', String(tournament.id))
          .eq('user_id', user.id)
          .order('registered_at', { ascending: false })
          .limit(5)

        if (!active || !isMountedRef.current) return

        const settledReg = Array.isArray(regRows)
          ? regRows.find((r) => !['rejected', 'cancelled'].includes(String(r.status || '').toLowerCase()))
          : null

        if (settledReg) {
          isTerminalRef.current = true
          cleanupPaymentListeners()
          clearRegistrationDraft(tournament.id, user.id)
          setFamgatewaySession(null)
          setIsRecoveredPayment(false)
          setActiveStep('confirmed')
          setRegistrationSummary({
            refId: settledReg.team_name || settledReg.transaction_id || settledReg.id,
            teamName: isSolo ? '' : (settledReg.team_name || ''),
            captain: settledReg.captain_name || toCanonicalIgn(user?.user_metadata?.username || ''),
            mode,
            freeFireUid: settledReg.free_fire_uid || user?.user_metadata?.freeFireUid || '',
            teammates: [],
            teammateIgns: [],
            status: settledReg.status || 'Approved',
            paymentStatus: settledReg.payment_status || (isFreeTournament ? 'Free' : 'Paid'),
            paymentId: settledReg.transaction_id || settledReg.payment_id || initialDraft?.paymentSession?.orderId || null,
            timestamp: settledReg.registered_at
              ? new Date(settledReg.registered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            registeredRecord: settledReg,
          })
          if (onRegistered) onRegistered(settledReg)
          Promise.resolve(refreshUserTournamentState?.()).catch(() => {})
          return
        }

        // 2. Check wallet ledger if a wallet idempotency attempt existed or tournament is paid
        if (initialDraft?.walletIdempotencyKey) {
          const { data: ledgerRow } = await supabase
            .from('wallet_ledger')
            .select('id, amount, balance_after, idempotency_key, metadata, created_at')
            .eq('user_id', user.id)
            .eq('transaction_type', 'ENTRY_FEE_DEBIT')
            .eq('source_reference_id', String(tournament.id))
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()

          if (!active || !isMountedRef.current) return
          if (ledgerRow) {
            setError('A previous wallet entry fee debit was detected for this tournament. Refreshing registration status...')
          }
        }

        // 3. Query tournament_payments for active order or settled payment
        const recoveredOrderId = initialDraft?.paymentSession?.orderId || null
        const { data: paymentRows } = await supabase
          .from('tournament_payments')
          .select('id, provider, provider_order_id, provider_payment_id, registration_id, amount, currency, status, metadata, created_at')
          .eq('tournament_id', String(tournament.id))
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(5)

        if (!active || !isMountedRef.current || !Array.isArray(paymentRows) || paymentRows.length === 0) {
          return
        }

        const matchedPayment =
          (recoveredOrderId && paymentRows.find((p) => p.provider_order_id === recoveredOrderId)) ||
          paymentRows.find((p) => ['CONSUMED', 'VERIFIED', 'PENDING'].includes(String(p.status || '').toUpperCase()))

        if (!matchedPayment) return

        const payStatus = String(matchedPayment.status || '').toUpperCase()
        const meta = matchedPayment.metadata || {}

        if (payStatus === 'CONSUMED') {
          isTerminalRef.current = true
          cleanupPaymentListeners()
          clearRegistrationDraft(tournament.id, user.id)
          setFamgatewaySession(null)
          setIsRecoveredPayment(false)
          setActiveStep('confirmed')
          const regMeta = meta.registration_data || {}
          setRegistrationSummary({
            refId: regMeta.refId || matchedPayment.provider_order_id,
            teamName: isSolo ? '' : (regMeta.name || sanitizeString(formData.teamName)),
            captain: regMeta.captain || toCanonicalIgn(formData.captainName),
            mode,
            freeFireUid: regMeta.freeFireUid || sanitizeString(formData.freeFireUid),
            teammates: regMeta.teammates || [],
            teammateIgns: regMeta.teammateIgns || [],
            status: 'Approved',
            paymentStatus: 'Paid',
            paymentId: meta.verified_utr || matchedPayment.provider_payment_id || matchedPayment.provider_order_id,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })
          if (onRegistered) onRegistered({ id: matchedPayment.registration_id })
          Promise.resolve(refreshUserTournamentState?.()).catch(() => {})
          return
        }

        if (payStatus === 'REFUNDED') {
          clearRegistrationDraft(tournament.id, user.id)
          setFamgatewaySession(null)
          setIsRecoveredPayment(false)
          setCapacityRefundNotice({
            amount: matchedPayment.amount || numericEntryFee,
            utr: meta.verified_utr || matchedPayment.provider_order_id,
          })
          return
        }

        if (
          (payStatus === 'PENDING' || payStatus === 'VERIFIED') &&
          matchedPayment.provider_order_id &&
          !matchedPayment.provider_order_id.startsWith('INTENT_')
        ) {
          const createdMs = new Date(matchedPayment.created_at).getTime()
          const elapsedSecs = isNaN(createdMs) ? 0 : Math.floor((Date.now() - createdMs) / 1000)
          if (payStatus === 'PENDING' && elapsedSecs > 600 && !recoveredOrderId) {
            return
          }

          if (meta.registration_data && !pendingRegistrationPayload) {
            setPendingRegistrationPayload(meta.registration_data)
          }

          setFamgatewaySession({
            orderId: matchedPayment.provider_order_id,
            transactionId: matchedPayment.id,
            paymentRecordId: matchedPayment.id,
            payableAmount: Number(meta.payable_amount || matchedPayment.amount || numericEntryFee),
            amount: Number(matchedPayment.amount || numericEntryFee),
            upiIntent: meta.upi_intent || null,
            qrUrl: meta.qr_url || null,
            checkoutUrl: meta.checkout_url || null,
            createdAt: isNaN(createdMs) ? Date.now() : createdMs,
          })
          setFamgatewayCountdown(Math.max(20, Math.min(600, 600 - elapsedSecs)))
          setIsRecoveredPayment(true)
          setSelectedPaymentMethod('upi')
          setActiveStep('recovery')
        }
      } catch (recoverErr) {
        console.warn('[SlotBookingModal Recovery Warning]:', recoverErr?.message)
      } finally {
        if (active && isMountedRef.current) {
          setIsCheckingRecovery(false)
        }
      }
    }

    Promise.resolve().then(runRecoveryCheck)
    return () => {
      active = false
    }
  }, [
    cleanupPaymentListeners,
    formData.captainName,
    formData.freeFireUid,
    formData.teamName,
    initialDraft,
    isFreeTournament,
    isSolo,
    mode,
    numericEntryFee,
    onRegistered,
    pendingRegistrationPayload,
    refreshUserTournamentState,
    tournament?.id,
    user?.id,
    user?.user_metadata?.freeFireUid,
    user?.user_metadata?.username,
  ])

  // Supabase Realtime payment subscription + adaptive polling + UPI app-switch check
  useEffect(() => {
    const currentOrderId = famgatewayOrderId
    const currentPaymentRecordId = famgatewayPaymentRecordId
    const activeKey = currentOrderId || currentPaymentRecordId
    if (!activeKey) {
      cleanupPaymentListeners()
      activeOrderIdRef.current = null
      isTerminalRef.current = false
      consecutivePollCountRef.current = 0
      recheckPendingRef.current = false
      isPollingRef.current = false
      verificationInFlightRef.current = false
      verificationPromiseRef.current = null
      orderCreatedAtRef.current = 0
      lastAppReturnAtRef.current = 0
      prewarmedOrderIdRef.current = null
      return
    }

    cleanupPaymentListeners()
    activeOrderIdRef.current = activeKey
    isTerminalRef.current = false
    consecutivePollCountRef.current = 0
    recheckPendingRef.current = false
    isPollingRef.current = false
    verificationInFlightRef.current = false
    verificationPromiseRef.current = null
    orderCreatedAtRef.current = famgatewayOrderCreatedAt > 0 ? famgatewayOrderCreatedAt : Date.now()
    lastAppReturnAtRef.current = 0

    // 0. Silent non-blocking Edge Function isolate pre-warm while player enters UPI PIN
    const supabaseUrl = rawSupabaseUrl ? rawSupabaseUrl.replace(/\/+$/, '') : ''
    if (
      currentOrderId &&
      isSupabaseConfigured &&
      supabaseUrl &&
      prewarmedOrderIdRef.current !== currentOrderId &&
      typeof fetch === 'function'
    ) {
      prewarmedOrderIdRef.current = currentOrderId
      try {
        fetch(`${supabaseUrl}/functions/v1/verify-famgateway-payment`, {
          method: 'OPTIONS',
          keepalive: true,
        }).catch(() => {})
      } catch {
        // Silent pre-warm is strictly best-effort
      }
    }

    // 1. Establish Supabase Realtime channel for instant server-pushed payment status
    if (isSupabaseConfigured && supabase) {
      try {
        const channelName = `payment_order_${activeKey}`
        const realtimeFilter = currentOrderId
          ? `provider_order_id=eq.${currentOrderId}`
          : `id=eq.${currentPaymentRecordId}`
        const channel = supabase
          .channel(channelName)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'tournament_payments',
              filter: realtimeFilter,
            },
            (payload) => {
              const newRow = payload?.new
              if (
                !newRow ||
                !isMountedRef.current ||
                isTerminalRef.current ||
                activeOrderIdRef.current !== activeKey ||
                (currentOrderId && newRow.provider_order_id && newRow.provider_order_id !== currentOrderId) ||
                (!currentOrderId && currentPaymentRecordId && newRow.id && newRow.id !== currentPaymentRecordId)
              ) {
                return
              }

              const status = String(newRow.status || '').toUpperCase()

              // Instant confirmation path when server webhook already consumed payment & linked registration_id
              if (status === 'CONSUMED' && newRow.registration_id) {
                realtimeConsumedHandlerRef.current?.(
                  newRow,
                  currentOrderId || newRow.provider_order_id
                )
                return
              }

              // Payment verified cleanly but slot not yet linked: immediately invoke Edge Function allocation
              if (status === 'VERIFIED' && !newRow.registration_id) {
                runVerificationRef.current?.('realtime')
                return
              }

              if (
                status === 'CONSUMED' ||
                status === 'FAILED' ||
                status === 'EXPIRED' ||
                status === 'REFUNDED'
              ) {
                runVerificationRef.current?.('realtime')
              }
            }
          )
          .subscribe((status, err) => {
            if (err || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              console.warn(
                `[Realtime Payment Subscription] Notice (${status}): Polling fallback active.`,
                err?.message
              )
            }
          })

        realtimeChannelRef.current = channel
      } catch (subErr) {
        console.warn('[Realtime Payment Subscription Setup Warning]:', subErr?.message)
      }
    }

    // 2. Start adaptive polling fallback (only needed when an order_id is present for verification API)
    if (currentOrderId) {
      const initialDelayMs = getAdaptivePollDelayMs()
      pollTimeoutRef.current = setTimeout(() => {
        runVerificationRef.current?.('poll')
      }, initialDelayMs)
    }

    // 3. Mobile UPI app-switch auto-check when returning from GPay/PhonePe/Paytm (1000ms debounce)
    const handleAppSwitchReturn = () => {
      if (
        !isMountedRef.current ||
        isTerminalRef.current ||
        activeOrderIdRef.current !== activeKey
      ) {
        return
      }
      if (activeStepRef.current !== 'payment_upi' && activeStepRef.current !== 'recovery') {
        return
      }
      if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') {
        return
      }
      const now = Date.now()
      if (now - lastFocusCheckAtRef.current < 1000) {
        return
      }
      lastFocusCheckAtRef.current = now
      lastAppReturnAtRef.current = now
      if (verificationInFlightRef.current || isPollingRef.current) {
        recheckPendingRef.current = 'focus'
        return
      }
      runVerificationRef.current?.('focus')
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleAppSwitchReturn()
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleAppSwitchReturn)
    }

    // Cleanup listeners and timers when order changes or session expires
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleAppSwitchReturn)
      }
      cleanupPaymentListeners()
    }
  }, [
    famgatewayOrderId,
    famgatewayPaymentRecordId,
    famgatewayOrderCreatedAt,
    getAdaptivePollDelayMs,
    cleanupPaymentListeners,
  ])

  const handleManualStatusCheck = async () => {
    if (!famgatewayOrderId || isTerminalRef.current || isManualVerificationRef.current) return
    isManualVerificationRef.current = true
    setIsVerifyingFamgateway(true)
    setError(null)
    try {
      if (verificationInFlightRef.current && verificationPromiseRef.current) {
        await verificationPromiseRef.current
        return
      }
      await runVerificationRef.current?.('manual')
    } finally {
      isManualVerificationRef.current = false
      if (isMountedRef.current) {
        setIsVerifyingFamgateway(false)
      }
    }
  }

  // Reset QR image load error and pending banner whenever active order session changes
  useEffect(() => {
    Promise.resolve().then(() => {
      setQrLoadError(false)
      setPendingStatusBanner(null)
    })
  }, [famgatewayOrderId])


  /**
   * N3.5: Executes client-side form state auto-population from authoritative team portal data.
   * Strictly populates React form state without mutating the database or creating registrations.
   */
  const executeApplyTeamData = (portalData) => {
    if (!portalData?.team) return

    const team = portalData.team
    const members = Array.isArray(portalData.members) ? portalData.members : []

    // Identify current player or captain in the squad
    const currentMember =
      members.find((m) => m.user_id === user?.id) ||
      members.find((m) => m.role === 'Captain') ||
      members[0]

    const captainIgn = currentMember?.player_name || user?.user_metadata?.username || formData.captainName
    const captainUid = currentMember?.game_uid || user?.user_metadata?.freeFireUid || formData.freeFireUid

    // Other members for Duo / Squad slots
    const otherMembers = members.filter((m) => m.user_id !== (currentMember?.user_id || user?.id))
    const regularMembers = otherMembers.filter((m) => m.role === 'Member')
    const substituteMembers = otherMembers.filter((m) => m.role === 'Substitute')
    const prioritizedTeammates = [...regularMembers, ...substituteMembers]

    if (mode === 'Solo') {
      setFormData((prev) => ({
        ...prev,
        teamName: team.name || prev.teamName,
        captainName: captainIgn,
        freeFireUid: captainUid,
        teammates: ['', '', ''],
        teammateIgns: ['', '', ''],
      }))

      setPopulatedTeamInfo({
        name: team.name,
        tag: team.tag,
        captain: captainIgn,
        captainUid,
        members: [],
      })

      showSuccess('Selected your active player profile for Solo mode.')
    } else if (mode === 'Duo') {
      if (prioritizedTeammates.length === 0) {
        showError(
          'Active squad has no teammate for Duo mode (1 teammate required). Add members in Team Management or enter teammate details manually.',
          'Insufficient Teammates'
        )
        return
      }

      const teammate = prioritizedTeammates[0]
      setFormData((prev) => ({
        ...prev,
        teamName: team.name || prev.teamName,
        captainName: captainIgn,
        freeFireUid: captainUid,
        teammates: [teammate.game_uid || '', '', ''],
        teammateIgns: [teammate.player_name || '', '', ''],
      }))

      setPopulatedTeamInfo({
        name: team.name,
        tag: team.tag,
        captain: captainIgn,
        captainUid,
        members: [
          {
            name: teammate.player_name,
            uid: teammate.game_uid,
            role: teammate.role,
          },
        ],
      })

      showSuccess(`Active squad roster applied for Duo mode (${team.name}).`)
    } else if (mode === 'Squad') {
      const mappedTeammates = ['', '', '']
      const mappedTeammateIgns = ['', '', '']
      const maxSlots = 3

      const selected = prioritizedTeammates.slice(0, maxSlots)
      selected.forEach((m, idx) => {
        mappedTeammates[idx] = m.game_uid || ''
        mappedTeammateIgns[idx] = m.player_name || ''
      })

      setFormData((prev) => ({
        ...prev,
        teamName: team.name || prev.teamName,
        captainName: captainIgn,
        freeFireUid: captainUid,
        teammates: mappedTeammates,
        teammateIgns: mappedTeammateIgns,
      }))

      setPopulatedTeamInfo({
        name: team.name,
        tag: team.tag,
        captain: captainIgn,
        captainUid,
        members: selected.map((m) => ({
          name: m.player_name,
          uid: m.game_uid,
          role: m.role,
        })),
      })

      if (selected.length < 3) {
        showSuccess(
          `Squad roster populated with ${selected.length} teammate(s). Please fill remaining ${3 - selected.length} slot(s).`
        )
      } else {
        showSuccess(`Full squad roster populated from ${team.name}.`)
      }
    }

    // Clear validation errors on newly populated fields
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.teamName
      delete next.captainName
      delete next.freeFireUid
      delete next.teammates
      delete next.teammate_0
      delete next.teammate_1
      delete next.teammate_2
      delete next.teammate_ign_0
      delete next.teammate_ign_1
      delete next.teammate_ign_2
      return next
    })
  }

  /**
   * N3.5: Handler for "Use My Team" button click.
   * Fetches fresh portal data via teamService.getMyTeamPortalData() and guards existing manual input.
   */
  const handleUseMyTeamClick = async () => {
    if (!user?.id) {
      showError('Please sign in to access your squad roster.', 'Authentication Required')
      return
    }

    setIsTeamLoading(true)
    try {
      const res = await getMyTeamPortalData()
      if (!res?.success) {
        showError(res?.error || 'Unable to fetch squad details. Please try again.', 'Squad Fetch Failed')
        return
      }

      if (!res.has_team || !res.team) {
        setShowNoTeamModal(true)
        return
      }

      // Check if registration form already contains manually entered player data
      const hasExistingRosterData = Boolean(
        (formData.teamName && formData.teamName.trim().length > 0 && formData.teamName !== res.team.name) ||
        formData.teammates.some((t) => t && t.trim().length > 0) ||
        formData.teammateIgns.some((ign) => ign && ign.trim().length > 0)
      )

      if (hasExistingRosterData) {
        setPendingTeamToApply(res)
      } else {
        executeApplyTeamData(res)
      }
    } catch (err) {
      console.error('[SlotBookingModal] handleUseMyTeamClick error:', err)
      showError('Failed to load squad data. Please try again.', 'Team Service Error')
    } finally {
      setIsTeamLoading(false)
    }
  }

  // Reset idempotency key ONLY when target tournament ID changes after mount (preserves draft recovery key)
  const prevTournamentIdRef = useRef(tournament?.id)
  useEffect(() => {
    if (prevTournamentIdRef.current !== tournament?.id) {
      prevTournamentIdRef.current = tournament?.id
      Promise.resolve().then(() => {
        setWalletIdempotencyKey(null)
      })
    }
  }, [tournament?.id])

  // Fetch Authoritative Wallet Balance for Paid Tournaments
  useEffect(() => {
    let isMounted = true
    if (user?.id && !isFreeTournament) {
      Promise.resolve().then(() => {
        if (isMounted) setWalletLoading(true)
        return fetchUserWallet()
      })
        .then((res) => {
          if (isMounted && res && res.success !== false) {
            setWalletData(res)
          }
        })
        .catch((err) => {
          console.warn('[SlotBookingModal] fetchUserWallet error:', err)
        })
        .finally(() => {
          if (isMounted) setWalletLoading(false)
        })
    }
    return () => {
      isMounted = false
    }
  }, [user?.id, isFreeTournament])

  const userWalletBalance = Number(
    walletData?.wallet?.balance ?? walletData?.balance ?? 0
  )
  const hasSufficientWalletBalance = userWalletBalance >= numericEntryFee
  const walletShortfall = Math.max(0, numericEntryFee - userWalletBalance)

  const turnstileRequired = isTurnstileEnabled()

  const validationState = useMemo(
    () =>
      evaluateRegistrationValidation({
        formData,
        isSolo,
        isDuo,
        isSquad,
        mode,
        proofFile,
        proofPreview,
        userId,
        turnstileRequired,
        turnstileToken,
      }),
    [formData, isSolo, isDuo, isSquad, mode, proofFile, proofPreview, userId, turnstileRequired, turnstileToken]
  )

  const { inlineFieldErrors, remainingRequirements, hasDuplicateUids, isFormValid } = validationState

  const displayFieldErrors = useMemo(
    () => ({
      ...fieldErrors,
      ...inlineFieldErrors,
    }),
    [fieldErrors, inlineFieldErrors]
  )

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    let newValue = type === 'checkbox' ? checked : value

    if (name === 'freeFireUid' || name === 'whatsappNumber') {
      newValue = sanitizeDigitsOnly(value, 10)
    }

    setFormData((prev) => {
      const updated = {
        ...prev,
        [name]: newValue,
      }
      if (name === 'playerIgn') {
        updated.teamName = newValue
      }
      return updated
    })
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }))
    }
  }

  const handleTeammateChange = (index, field, value) => {
    if (field === 'uid') {
      const sanitized = sanitizeDigitsOnly(value, 10)
      const updatedUids = [...formData.teammates]
      updatedUids[index] = sanitized
      setFormData((prev) => ({ ...prev, teammates: updatedUids }))
      const fieldKey = `teammate_${index}`
      if (fieldErrors[fieldKey]) {
        setFieldErrors((prev) => ({ ...prev, [fieldKey]: null }))
      }
    } else if (field === 'ign') {
      const updatedIgns = [...formData.teammateIgns]
      updatedIgns[index] = value
      setFormData((prev) => ({ ...prev, teammateIgns: updatedIgns }))
      const fieldKey = `teammate_ign_${index}`
      if (fieldErrors[fieldKey]) {
        setFieldErrors((prev) => ({ ...prev, [fieldKey]: null }))
      }
    }
    if (fieldErrors.teammates) {
      setFieldErrors((prev) => ({ ...prev, teammates: null }))
    }
  }

  const handleProofFileSelect = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
    if (!allowed.includes(file.type)) {
      showError('Please upload a PNG, JPG, or WEBP screenshot.', 'Invalid File Type')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      showError('Screenshot file size exceeds 10 MB limit.', 'File Too Large')
      return
    }

    proofClearedRef.current = false
    setProofFile(file)
    setProofStoragePath('')
    setProofSource('upload')
    if (fieldErrors.proofFile) {
      setFieldErrors((prev) => ({ ...prev, proofFile: null }))
    }
    const reader = new FileReader()
    reader.onload = (event) => {
      setProofPreview(event.target?.result || '')
    }
    reader.readAsDataURL(file)
  }

  const validateForm = () => {
    const newFieldErrors = {}

    // SEC-05: Authenticated user required
    if (!user?.id) {
      return 'You must be logged in to register for a tournament.'
    }

    if (tournament.status !== 'Registration Open') {
      return 'Registration for this tournament is currently closed.'
    }

    if ((tournament.registeredTeams || 0) >= (tournament.maxTeams || tournament.max_teams || 12)) {
      return 'All registration slots for this tournament are full.'
    }

    const cleanTeamName = sanitizeString(formData.teamName)
    const cleanCaptainName = sanitizeString(formData.captainName)
    const cleanEmail = sanitizeString(formData.email)
    const cleanCaptainUid = sanitizeString(formData.freeFireUid)
    const cleanPhone = sanitizeString(formData.whatsappNumber)

    // Identity Validation (Solo vs Duo/Squad)
    if (isSolo) {
      const cleanIgn = sanitizeString(formData.playerIgn || formData.teamName)
      if (!cleanIgn) {
        newFieldErrors.playerIgn = 'Player IGN / Display Name is required'
      } else if (!isValidIgn(cleanIgn)) {
        newFieldErrors.playerIgn = 'Player IGN must be between 1 and 30 characters'
      }

      if (!cleanCaptainName) {
        newFieldErrors.captainName = 'Player Full Name is required'
      }
    } else {
      // Team Name Validation (Duo & Squad only)
      if (!isSolo) {
        if (!cleanTeamName) {
          newFieldErrors.teamName = 'Team Name is required'
        } else if (!isValidTeamName(cleanTeamName)) {
          newFieldErrors.teamName = 'Name must be between 3 and 30 characters'
        }
      }

      // Captain Name Validation
      if (!cleanCaptainName) {
        newFieldErrors.captainName = 'Captain Full Name is required'
      }
    }

    // Email Validation
    if (!cleanEmail) {
      newFieldErrors.email = 'Email address is required'
    } else if (!isValidEmail(cleanEmail)) {
      newFieldErrors.email = 'Please enter a valid email address'
    }

    // Game UID Validation (Strictly 10 digits)
    if (!cleanCaptainUid) {
      newFieldErrors.freeFireUid = 'Game Character UID is required'
    } else if (!isValidGameUid(cleanCaptainUid)) {
      newFieldErrors.freeFireUid = 'Game UID must be exactly 10 numeric digits (0-9)'
    }

    // Contact Number Validation (Strictly 10 digits)
    if (!cleanPhone) {
      newFieldErrors.whatsappNumber = 'WhatsApp Contact Number is required'
    } else if (!isValidPhoneNumber(cleanPhone)) {
      newFieldErrors.whatsappNumber = 'WhatsApp number must be exactly 10 numeric digits (0-9)'
    }

    // Dynamic Teammate UIDs & IGNs Validation
    const requiredTeammatesCount = isDuo ? 1 : isSquad ? 3 : 0
    for (let i = 0; i < requiredTeammatesCount; i++) {
      const uid = sanitizeString(formData.teammates[i])
      const ign = sanitizeString(formData.teammateIgns[i])
      const uidFieldKey = `teammate_${i}`
      const ignFieldKey = `teammate_ign_${i}`

      // Validate Teammate UID (Strictly 10 digits)
      if (!uid) {
        newFieldErrors[uidFieldKey] = `Game UID for Teammate ${i + 1} is required for ${mode} mode`
      } else if (!isValidGameUid(uid)) {
        newFieldErrors[uidFieldKey] = `Teammate ${i + 1} Game UID must be exactly 10 digits (0-9)`
      } else if (uid === cleanCaptainUid) {
        newFieldErrors[uidFieldKey] = `Teammate ${i + 1} Game UID cannot be identical to Captain's UID`
      }

      // Validate Teammate In-Game Name (IGN)
      if (!ign) {
        newFieldErrors[ignFieldKey] = `In-Game Name (IGN) for Teammate ${i + 1} is required`
      } else if (!isValidIgn(ign)) {
        newFieldErrors[ignFieldKey] = `Teammate ${i + 1} IGN must be 1-30 characters`
      }
    }

    if (requiredTeammatesCount > 1) {
      const activeTeammateUids = formData.teammates
        .slice(0, requiredTeammatesCount)
        .map((t) => sanitizeString(t))
        .filter(Boolean)

      const uniqueUids = new Set(activeTeammateUids)
      if (uniqueUids.size !== activeTeammateUids.length) {
        newFieldErrors.teammates = 'All Teammate Game UIDs must be unique'
      }
    }

    // Mandatory Profile Screenshot Validation
    if (!proofFile && !proofPreview) {
      newFieldErrors.proofFile = 'Free Fire profile screenshot is required for identity verification'
    }

    // Rules & Fair Play Validation
    if (!formData.acceptRules) {
      newFieldErrors.acceptRules = 'You must accept the tournament rules and code of conduct to confirm registration'
    }

    setFieldErrors(newFieldErrors)
    if (Object.keys(newFieldErrors).length > 0) {
      return 'Please correct highlighted errors in the form before submitting.'
    }

    return null
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (isSubmitting || famgatewaySession) return
    setError(null)

    // SEC-05: Guard authentication before registration submission proceeds
    if (!user?.id) {
      const authError = 'You must be logged in to register for a tournament.'
      setError(authError)
      showError(authError, 'Authentication Required')
      navigate('/login')
      return
    }

    const validationError = validateForm()
    if (validationError) {
      setError(validationError)
      showError(validationError, 'Validation Error')
      return
    }

    if (getBrowserNotificationPermission() === 'default') {
      requestBrowserNotificationPermission(user?.id)
        .then((perm) => setNotifPermission(perm))
        .catch(() => {})
    }

    // Turnstile bot protection check
    if (isTurnstileEnabled()) {
      if (!turnstileToken) {
        const msg = 'Please complete the security check (Cloudflare Turnstile) before submitting.'
        setError(msg)
        showError(msg, 'Security Check Required')
        return
      }

      setIsSubmitting(true)
      setSubmittingStep('Verifying Security Challenge...')
      const verifyRes = await verifyTurnstileToken(turnstileToken, { action: 'slot_booking' })
      if (!verifyRes?.success) {
        setIsSubmitting(false)
        setTurnstileToken(null)
        setTurnstileKey((k) => k + 1)
        const errorMsg = verifyRes?.message || 'Security verification failed. Please try again.'
        setError(errorMsg)
        showError(errorMsg, 'Security Check Failed')
        return
      }
    } else {
      setIsSubmitting(true)
    }

    const requiredTeammatesCount = isDuo ? 1 : isSquad ? 3 : 0
    const activeTeammates = formData.teammates
      .slice(0, requiredTeammatesCount)
      .map((t) => sanitizeString(t))
    const activeTeammateIgns = formData.teammateIgns
      .slice(0, requiredTeammatesCount)
      .map((t) => toCanonicalIgn(t))

    const refId = `REG-MJ-${Date.now().toString(36).toUpperCase()}`

    try {
      let resolvedStoragePath = proofStoragePath || null
      let resolvedProfileImageUrl = (!proofFile && proofPreview) ? proofPreview : (profile?.avatar_url || null)

      // If proof screenshot is attached, await evidence upload so storage path & URL are included in payload
      if (proofFile && user?.id) {
        try {
          const proofResult = await uploadProfileProof(proofFile, {
            userId: user.id,
            gameUid: sanitizeString(formData.freeFireUid),
            gameIgn: toCanonicalIgn(formData.captainName),
            tournamentId: tournament.id,
            fallbackDataUrl: proofPreview,
          })
          const uploadedPath = proofResult?.evidence?.storage_path || proofResult?.evidence?.storagePath || null
          if (uploadedPath) {
            resolvedStoragePath = uploadedPath
            setProofStoragePath(uploadedPath)
          }
          if (proofResult?.signedUrl && !String(proofResult.signedUrl).startsWith('data:')) {
            resolvedProfileImageUrl = proofResult.signedUrl
          }
        } catch (proofErr) {
          console.warn('[Profile Proof Upload Notice]:', proofErr)
        }
      }

      if (isFreeTournament) {
        setSubmittingStep('Registering...')
        let registeredRecord = null
        if (registerTeam) {
          registeredRecord = await registerTeam(tournament.id, {
            refId,
            name: isSolo ? (toCanonicalIgn(formData.teamName || formData.captainName) || 'Solo Player') : sanitizeString(formData.teamName),
            captain: toCanonicalIgn(formData.captainName),
            email: sanitizeString(formData.email),
            freeFireUid: sanitizeString(formData.freeFireUid),
            whatsappNumber: sanitizeString(formData.whatsappNumber),
            mode,
            teammates: activeTeammates,
            teammateIgns: activeTeammateIgns,
            avatarUrl: profile?.avatar_url || null,
            profileImageUrl: resolvedProfileImageUrl,
            profileStoragePath: resolvedStoragePath,
            userId: user.id,
            status: 'Approved',
            paymentStatus: 'Free',
          })
        }

        clearRegistrationDraft(tournament.id, user.id)
        showSuccess('Tournament Registered', 'Slot Registration Confirmed')

        if (onRegistered) {
          onRegistered(registeredRecord)
        }

        setActiveStep('confirmed')
        setRegistrationSummary({
          refId,
          teamName: isSolo ? '' : sanitizeString(formData.teamName),
          captain: toCanonicalIgn(formData.captainName),
          mode,
          freeFireUid: sanitizeString(formData.freeFireUid),
          teammates: activeTeammates,
          teammateIgns: activeTeammateIgns,
          status: 'Approved',
          paymentStatus: 'Free',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          registeredRecord,
        })
      } else {
        // PAID TOURNAMENT FLOW
        if (!user?.id) {
          throw new Error('You must be logged in to register for a paid tournament.')
        }

        const resolvedTeamName = isSolo
          ? (toCanonicalIgn(formData.teamName || formData.captainName) || 'Solo Player')
          : sanitizeString(formData.teamName)
        const resolvedCaptainName = toCanonicalIgn(formData.captainName)

        setSubmittingStep('Creating Payment Order...')
        const registrationPayload = {
          refId,
          name: resolvedTeamName,
          teamName: resolvedTeamName,
          captain: resolvedCaptainName,
          captainName: resolvedCaptainName,
          email: sanitizeString(formData.email),
          freeFireUid: sanitizeString(formData.freeFireUid),
          whatsappNumber: sanitizeString(formData.whatsappNumber),
          mode,
          teammates: activeTeammates,
          teammateIgns: activeTeammateIgns,
          avatarUrl: profile?.avatar_url || null,
          profileImageUrl: resolvedProfileImageUrl,
          profileStoragePath: resolvedStoragePath,
        }

        // FamGateway API v2 Exclusive Integration (Mobile UPI Intent / Dynamic QR)
        setSubmittingStep('Creating UPI Payment Order...')
        try {
          const fgOrder = await createFamgatewayOrder(tournament.id, registrationPayload)
          if (fgOrder && fgOrder.success && fgOrder.order_id) {
            const nextSession = {
              orderId: fgOrder.order_id,
              transactionId: fgOrder.payment_record_id || fgOrder.paymentRecordId || fgOrder.order_id,
              paymentRecordId: fgOrder.payment_record_id || fgOrder.paymentRecordId || null,
              payableAmount: Number(fgOrder.payable_amount || fgOrder.amount || numericEntryFee),
              amount: Number(fgOrder.amount || numericEntryFee),
              upiIntent: fgOrder.upi_intent,
              qrUrl: fgOrder.qr_url,
              checkoutUrl: fgOrder.checkout_url,
              createdAt: Date.now(),
            }
            setPendingRegistrationPayload(registrationPayload)
            setFamgatewaySession(nextSession)
            setFamgatewayCountdown(600)
            setIsRecoveredPayment(false)
            setSelectedPaymentMethod('upi')
            setActiveStep('payment_upi')
            writeRegistrationDraft(tournament.id, user.id, {
              tournamentId: tournament.id,
              userId: user.id,
              formData,
              selectedPaymentMethod: 'upi',
              activeStep: 'payment_upi',
              modalOpen: true,
              paymentSession: nextSession,
              pendingRegistrationPayload: registrationPayload,
              walletIdempotencyKey: walletIdempotencyKey || null,
            })
            return
          } else {
            throw new Error(fgOrder?.error || 'Unable to initialize FamGateway payment order.')
          }
        } catch (fgErr) {
          const errMsg = fgErr?.message || 'Failed to initialize FamGateway UPI payment session.'
          setError(errMsg)
          showError(errMsg, 'UPI Initialization Failed')
          return
        }
      }
    } catch (err) {
      console.error('[Registration Submission Error]:', err)
      if (isTurnstileEnabled()) {
        setTurnstileToken(null)
        setTurnstileKey((k) => k + 1)
      }
      const errorMsg = err?.message || 'Registration failed. Please check your inputs and try again.'
      setError(errorMsg)
      showError(errorMsg, 'Registration Failed')
    } finally {
      setIsSubmitting(false)
      setSubmittingStep('')
    }
  }

  // Phase 9.3: Dedicated Wallet Payment Submission Handler
  const handleWalletPaymentSubmit = async (e) => {
    if (e) e.preventDefault()
    if (isSubmitting || famgatewaySession) return
    setError(null)

    // SEC-05: Guard authentication before registration submission proceeds
    if (!user?.id) {
      const authError = 'You must be logged in to register for a tournament.'
      setError(authError)
      showError(authError, 'Authentication Required')
      navigate('/login')
      return
    }

    const validationError = validateForm()
    if (validationError) {
      setError(validationError)
      showError(validationError, 'Validation Error')
      return
    }

    if (getBrowserNotificationPermission() === 'default') {
      requestBrowserNotificationPermission(user?.id)
        .then((perm) => setNotifPermission(perm))
        .catch(() => {})
    }

    // Turnstile bot protection check
    if (isTurnstileEnabled()) {
      if (!turnstileToken) {
        const msg = 'Please complete the security check (Cloudflare Turnstile) before submitting.'
        setError(msg)
        showError(msg, 'Security Check Required')
        return
      }

      setIsSubmitting(true)
      setSubmittingStep('Verifying Security Challenge...')
      const verifyRes = await verifyTurnstileToken(turnstileToken, { action: 'slot_booking' })
      if (!verifyRes?.success) {
        setIsSubmitting(false)
        setTurnstileToken(null)
        setTurnstileKey((k) => k + 1)
        const errorMsg = verifyRes?.message || 'Security verification failed. Please try again.'
        setError(errorMsg)
        showError(errorMsg, 'Security Check Failed')
        return
      }
    } else {
      setIsSubmitting(true)
    }

    // Preserve one UUID v4 per attempt across retries
    let currentKey = walletIdempotencyKey
    if (!currentKey) {
      currentKey = generateWalletRegistrationIdempotencyKey()
      setWalletIdempotencyKey(currentKey)
    }

    setSelectedPaymentMethod('wallet')
    setActiveStep('payment_wallet')
    writeRegistrationDraft(tournament.id, user.id, {
      tournamentId: tournament.id,
      userId: user.id,
      formData,
      selectedPaymentMethod: 'wallet',
      activeStep: 'payment_wallet',
      modalOpen: true,
      paymentSession: null,
      pendingRegistrationPayload: null,
      walletIdempotencyKey: currentKey,
    })

    setSubmittingStep('Debiting Wallet & Registering...')

    const requiredTeammatesCount = isDuo ? 1 : isSquad ? 3 : 0
    const activeTeammates = formData.teammates
      .slice(0, requiredTeammatesCount)
      .map((t) => sanitizeString(t))
    const activeTeammateIgns = formData.teammateIgns
      .slice(0, requiredTeammatesCount)
      .map((t) => toCanonicalIgn(t))

    const refId = `REG-MJ-${Date.now().toString(36).toUpperCase()}`

    try {
      if (proofFile && user?.id) {
        uploadProfileProof(proofFile, {
          userId: user.id,
          gameUid: sanitizeString(formData.freeFireUid),
          gameIgn: toCanonicalIgn(formData.captainName),
          tournamentId: tournament.id,
          fallbackDataUrl: proofPreview,
        }).catch((proofErr) => {
          console.warn('[Profile Proof Upload Notice]:', proofErr)
        })
      }

      const res = await registerTeamWithWallet(
        tournament.id,
        {
          refId,
          name: isSolo ? (toCanonicalIgn(formData.teamName || formData.captainName) || 'Solo Player') : sanitizeString(formData.teamName),
          captain: toCanonicalIgn(formData.captainName),
          email: sanitizeString(formData.email),
          freeFireUid: sanitizeString(formData.freeFireUid),
          whatsappNumber: sanitizeString(formData.whatsappNumber),
          mode,
          teammates: activeTeammates,
          teammateIgns: activeTeammateIgns,
        },
        currentKey
      )

      clearRegistrationDraft(tournament.id, user.id)

      // Refresh authoritative wallet balance after settlement
      const updatedWallet = await fetchUserWallet()
      if (updatedWallet && updatedWallet.success !== false) {
        setWalletData(updatedWallet)
      }

      const walletPayload = {
        refId: res.refId || refId,
        name: isSolo ? (toCanonicalIgn(formData.teamName || formData.captainName) || 'Solo Player') : sanitizeString(formData.teamName),
        captain: toCanonicalIgn(formData.captainName),
        email: sanitizeString(formData.email),
        freeFireUid: sanitizeString(formData.freeFireUid),
        whatsappNumber: sanitizeString(formData.whatsappNumber),
        mode,
        teammates: activeTeammates,
        teammateIgns: activeTeammateIgns,
      }

      finalizeConfirmedSlot({
        registeredRecord: res.teamRecord || {
          refId: res.refId || refId,
          team_name: walletPayload.name,
          captain_name: walletPayload.captain,
          free_fire_uid: walletPayload.freeFireUid,
          mode,
          status: 'Approved',
          payment_status: 'Paid',
          payment_id: res.payment_id,
        },
        effectivePayload: walletPayload,
        paymentId: res.payment_id,
        fallbackRef: res.refId || refId,
      })
    } catch (err) {
      console.error('[handleWalletPaymentSubmit error]:', err)
      if (isTurnstileEnabled()) {
        setTurnstileToken(null)
        setTurnstileKey((k) => k + 1)
      }
      setError(err.message || 'Failed to complete wallet registration.')
      showError(err.message || 'Failed to complete wallet registration.', 'Registration Failed')
    } finally {
      setIsSubmitting(false)
      setSubmittingStep('')
    }
  }

  const handleCopyRef = () => {
    if (registrationSummary?.refId) {
      navigator.clipboard.writeText(registrationSummary.refId)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm animate-fadeIn selection:bg-[#f5c518] selection:text-[#090909]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="slot-booking-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none max-w-[620px] w-full shadow-[0_24px_60px_rgba(0,0,0,0.9)] relative max-h-[90vh] flex flex-col my-auto overflow-hidden text-white"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#090909] shrink-0">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] tracking-[0.2em] font-mono uppercase text-[#f5c518] font-bold leading-none">
              {tournament.game || 'Free Fire India'}
            </span>
            <h2
              id="slot-booking-modal-title"
              className="font-headline text-lg font-black uppercase tracking-tight text-white leading-tight"
            >
              {tournament.game || 'Free Fire India'} • {mode || modeConfig.mode}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-none flex items-center justify-center text-[#a3a3a3] hover:text-white hover:bg-[#181818] border border-transparent hover:border-white/15 transition-colors cursor-pointer"
            aria-label="Close Registration Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator Bar */}
        <div className="grid grid-cols-3 border-b border-white/10 bg-[#141414] text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
          <div
            className={`px-3 py-2 text-center border-r border-white/10 ${!famgatewaySession && !registrationSummary
              ? 'bg-[#f5c518]/15 text-[#f5c518] border-b-2 border-b-[#f5c518]'
              : 'text-[#a3a3a3]'
              }`}
          >
            01 • Squad Details
          </div>
          <div
            className={`px-3 py-2 text-center border-r border-white/10 ${famgatewaySession
              ? 'bg-[#f5c518]/15 text-[#f5c518] border-b-2 border-b-[#f5c518]'
              : 'text-[#a3a3a3]'
              }`}
          >
            02 • {isFreeTournament ? 'Verification' : 'Payment & Verify'}
          </div>
          <div
            className={`px-3 py-2 text-center ${registrationSummary
              ? 'bg-[#10B981]/15 text-[#10B981] border-b-2 border-b-[#10B981]'
              : 'text-[#a3a3a3]'
              }`}
          >
            03 • Confirmed
          </div>
        </div>

        {/* Modal Body Container with vertical scroll */}
        <div className="overflow-y-auto max-h-[82vh]">
          {isCheckingRecovery && (
            <div className="mx-5 mt-4 p-3 bg-[#181818] border border-[#f5c518]/35 rounded-none flex items-center gap-2.5 text-xs font-mono text-[#f5c518]">
              <MiniMJLoader className="w-3.5 h-3.5" variant="amber" label="Checking registration status" />
              <span>Checking existing registration &amp; payment settlement status...</span>
            </div>
          )}

          {draftRestored && !registrationSummary && !capacityRefundNotice && (
            <div className="mx-5 mt-4 p-3 bg-[#181818] border border-[#f5c518]/45 border-l-4 border-l-[#f5c518] rounded-none flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <RotateCcw className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                <div className="min-w-0">
                  <span className="font-headline font-bold uppercase tracking-wider text-[#f5c518] block">
                    Draft restored
                  </span>
                  <span className="text-[10px] font-mono text-[#a3a3a3] block truncate">
                    {famgatewaySession?.orderId
                      ? `Resumed payment order ${famgatewaySession.orderId}`
                      : draftSavedAt
                        ? `Auto-saved at ${new Date(draftSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : 'Recovered unsaved registration form details'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearDraft}
                className="px-3.5 py-2 min-h-[44px] bg-[#090909] border border-white/15 hover:border-[#f5c518] text-[#a3a3a3] hover:text-[#f5c518] font-mono text-[10px] font-bold uppercase tracking-wider rounded-none flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear Draft</span>
              </button>
            </div>
          )}

          {error && (
            <div className="px-5 pt-4">
              <AuthAlert type="error" message={error} />
            </div>
          )}

          {/* SEC-05: Guest Authentication Notification Banner */}
          {!user?.id && (
            <div className="m-5 p-3.5 bg-[#f5c518]/10 border border-[#f5c518]/35 rounded-none flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-white">
                <AlertTriangle className="w-4 h-4 text-[#f5c518] shrink-0" />
                <span>You must be logged in to register for a tournament.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose?.()
                  navigate('/login')
                }}
                className="min-h-[44px] px-4 text-xs font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] rounded-none transition-colors shrink-0 whitespace-nowrap cursor-pointer"
              >
                Sign In to Register
              </button>
            </div>
          )}

          {/* FAMGATEWAY ACTIVE / RECOVERED PAYMENT SESSION VIEW */}
          {famgatewaySession ? (
            <div className="p-6 space-y-5">
              {isRecoveredPayment && (
                <div className="p-3.5 bg-[#181818] border border-[#f5c518]/50 border-l-4 border-l-[#f5c518] rounded-none space-y-1">
                  <span className="text-[10px] font-headline font-black uppercase tracking-widest text-[#f5c518] block">
                    Resume / Verify Payment
                  </span>
                  <p className="text-xs text-[#a3a3a3] leading-relaxed">
                    Resumed existing order <strong className="text-white font-mono">{famgatewaySession.orderId}</strong>. Complete transfer or click <strong className="text-white">Check Payment Status</strong> below—no duplicate order will be created.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#f5c518] font-bold">
                    {isRecoveredPayment ? 'Resume / Verify UPI Checkout' : 'UPI Fast Checkout'}
                  </span>
                  <h3 className="font-headline text-lg font-black uppercase text-white">
                    {tournament.title}
                  </h3>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-[#a3a3a3] block font-mono uppercase">Payable Amount</span>
                  <span className="text-xl font-mono font-bold text-[#10B981]">
                    ₹{famgatewaySession.payableAmount.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Dynamic QR Code Section — Automatically Visible */}
              <div className="p-4 bg-[#181818] border border-[#f5c518]/35 rounded-none space-y-3 text-center">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-[#f5c518]" />
                    <span>Scan to Pay via UPI QR</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowQrFallback(!showQrFallback)}
                    className="text-[11px] font-mono text-[#f5c518] hover:underline cursor-pointer"
                  >
                    {showQrFallback ? 'Hide QR Code' : 'Show Dynamic QR'}
                  </button>
                </div>

                {showQrFallback && (
                  famgatewaySession.qrUrl && !qrLoadError ? (
                    <div className="py-2 space-y-2 animate-fadeIn">
                      <div className="relative inline-block mx-auto">
                        <img
                          src={famgatewaySession.qrUrl}
                          alt="Scan to pay entry fee"
                          onError={() => setQrLoadError(true)}
                          className="w-52 h-52 mx-auto p-2.5 bg-white border-2 border-[#f5c518]/70 rounded-none"
                        />
                      </div>
                      <p className="text-xs text-[#d4d4d4] font-medium">
                        Scan this QR code using any UPI application on your phone
                      </p>
                      <p className="text-[10px] text-[#a3a3a3] font-mono">
                        Google Pay • PhonePe • Paytm • BHIM • CRED
                      </p>
                    </div>
                  ) : (
                    <div className="py-4 px-3 bg-[#141414] border border-[#ef4444]/40 rounded-none text-center space-y-1.5">
                      <AlertTriangle className="w-5 h-5 text-[#ef4444] mx-auto" />
                      <p className="text-xs text-white font-bold">
                        QR Code image is currently unavailable from payment provider
                      </p>
                      <p className="text-[11px] text-[#a3a3a3]">
                        Please open the hosted payment screen below or verify existing payment status.
                      </p>
                    </div>
                  )
                )}

                {famgatewaySession.checkoutUrl && (
                  <div className="pt-1">
                    <a
                      href={famgatewaySession.checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-[#f5c518] hover:text-white transition-colors font-mono font-bold"
                    >
                      <span>Open Hosted Payment Screen</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>

              {/* Calm Pending Status Banner */}
              {pendingStatusBanner && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3 bg-[#181818] border border-[#f5c518]/35 border-l-4 border-l-[#f5c518] rounded-none flex items-start gap-2.5 text-xs animate-fadeIn"
                >
                  {pendingStatusBanner.isCheckingSettlement ? (
                    <MiniMJLoader className="w-3.5 h-3.5 mt-0.5" variant="amber" label="Checking UPI settlement" />
                  ) : (
                    <Clock className="w-4 h-4 text-[#f5c518] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-headline font-black uppercase tracking-wider text-[#f5c518]">
                        {pendingStatusBanner.isCheckingSettlement
                          ? 'Checking UPI settlement...'
                          : 'Awaiting Bank Confirmation'}
                      </span>
                      {pendingStatusBanner.checkedAt && (
                        <span className="text-[10px] font-mono text-[#a3a3a3] shrink-0">
                          Checked{' '}
                          {new Date(pendingStatusBanner.checkedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#d4d4d4] leading-relaxed">
                      {pendingStatusBanner.message}
                    </p>
                  </div>
                </div>
              )}

              {/* Status Poller & Action */}
              <div className="p-3.5 bg-[#181818] border border-white/10 rounded-none flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-none bg-[#10B981] animate-ping" />
                  <span className="text-[#a3a3a3]">
                    {isVerifyingFamgateway
                      ? 'Checking bank settlement status...'
                      : 'Awaiting UPI confirmation...'}{' '}
                    Session expires in{' '}
                    <strong className="text-white font-mono">
                      {Math.floor(famgatewayCountdown / 60)}:
                      {String(famgatewayCountdown % 60).padStart(2, '0')}
                    </strong>
                  </span>
                </div>

                <LoadingButton
                  type="button"
                  loading={isVerifyingFamgateway}
                  disabled={isVerifyingFamgateway}
                  loadingText="Checking Status..."
                  onClick={handleManualStatusCheck}
                  className="min-h-[44px] px-4 text-[11px] font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] rounded-none transition-colors cursor-pointer shrink-0"
                >
                  {pendingStatusBanner?.isRetryableError
                    ? 'Retry Request'
                    : isRecoveredPayment
                      ? 'Check Payment Status'
                      : 'Check Status Now'}
                </LoadingButton>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setPendingStatusBanner(null)
                    setFamgatewaySession(null)
                    setIsRecoveredPayment(false)
                    setActiveStep('form')
                    writeRegistrationDraft(tournament?.id, user?.id, {
                      tournamentId: tournament?.id,
                      userId: user?.id,
                      formData,
                      selectedPaymentMethod,
                      activeStep: 'form',
                      modalOpen: false,
                      paymentSession: null,
                      pendingRegistrationPayload: null,
                      walletIdempotencyKey: null,
                    })
                  }}
                  className="min-h-[44px] px-4 text-xs font-headline font-bold uppercase tracking-wider text-[#a3a3a3] hover:text-white border border-white/15 hover:bg-[#181818] rounded-none transition-colors cursor-pointer"
                >
                  Back to Form
                </button>
                <div className="text-right font-mono text-[10px] text-[#a3a3a3]">
                  <span className="block">Order: {famgatewaySession.orderId}</span>
                  {famgatewaySession.transactionId && famgatewaySession.transactionId !== famgatewaySession.orderId && (
                    <span className="block text-[#71717A]">Txn: {famgatewaySession.transactionId}</span>
                  )}
                </div>
              </div>
            </div>
          ) : capacityRefundNotice ? (
            <div className="p-6 space-y-5">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#ef4444] shrink-0" />
                <h3 className="font-headline text-base font-black tracking-wider uppercase text-white">
                  Tournament Capacity Reached
                </h3>
              </div>

              <div className="p-4 bg-[#181818] border border-[#ef4444]/40 rounded-none space-y-3 font-mono text-xs text-left">
                <div className="flex items-center justify-between py-1 border-b border-white/10">
                  <span className="text-[#a3a3a3] font-sans text-xs">Payment Status</span>
                  <span className="text-[#10B981] font-bold">VERIFIED &amp; REFUNDED</span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-white/10">
                  <span className="text-[#a3a3a3] font-sans text-xs">Transaction / UTR</span>
                  <span className="text-white font-bold">{capacityRefundNotice.utr || 'VERIFIED'}</span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-white/10">
                  <span className="text-[#a3a3a3] font-sans text-xs">Wallet Credit Issued</span>
                  <span className="text-[#10B981] font-bold">+₹{capacityRefundNotice.amount}</span>
                </div>
                {typeof capacityRefundNotice.balanceAfter === 'number' && (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-[#a3a3a3] font-sans text-xs">Updated Wallet Balance</span>
                    <span className="text-[#f5c518] font-bold">₹{capacityRefundNotice.balanceAfter}</span>
                  </div>
                )}
              </div>

              <div className="p-3 bg-[#181818] border-l-2 border-[#ef4444] rounded-none text-xs text-[#a3a3a3] leading-relaxed">
                Your payment was successfully received, but another participant claimed the final tournament slot milliseconds before your registration submitted.
                <strong className="text-white block mt-1">Your entire entry fee has been credited back to your in-app wallet balance.</strong>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    clearRegistrationDraft(tournament?.id, user?.id)
                    setCapacityRefundNotice(null)
                    onClose()
                  }}
                  className="min-h-[44px] px-6 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black text-xs uppercase tracking-wider rounded-none transition-colors cursor-pointer"
                >
                  Close &amp; View Tournaments
                </button>
              </div>
            </div>
          ) : registrationSummary ? (
            <div className="p-6 space-y-6">
              {/* Headline with subtle status icon */}
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#10B981] shrink-0" />
                <h3 className="font-headline text-base font-black tracking-wider uppercase text-white">
                  Registration Confirmed
                </h3>
              </div>

              {/* Essential Info Grid */}
              <div className="p-4 bg-[#181818] border border-white/10 rounded-none space-y-3 font-mono text-xs text-left">
                <div className="flex items-center justify-between py-1 border-b border-white/10">
                  <span className="text-[#a3a3a3] font-sans text-xs">Reference ID</span>
                  <div className="flex items-center gap-1.5 text-white font-bold tracking-wide">
                    <span>{registrationSummary.refId}</span>
                    <button
                      type="button"
                      onClick={handleCopyRef}
                      className="p-1 rounded-none hover:bg-[#141414] text-[#a3a3a3] hover:text-[#f5c518] transition-colors cursor-pointer"
                      title="Copy Reference ID"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {copied && <span className="text-[10px] text-[#10B981] font-sans font-bold">Copied!</span>}
                  </div>
                </div>

                {!isSolo && registrationSummary.teamName && (
                  <div className="flex items-center justify-between py-1 border-b border-white/10">
                    <span className="text-[#a3a3a3] font-sans text-xs">Team Name</span>
                    <span className="text-white font-bold">{registrationSummary.teamName}</span>
                  </div>
                )}

                <div className="flex items-center justify-between py-1 border-b border-white/10">
                  <span className="text-[#a3a3a3] font-sans text-xs">Format</span>
                  <span className="text-[#f5c518] font-bold uppercase">{mode.toUpperCase()}</span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-white/10">
                  <span className="text-[#a3a3a3] font-sans text-xs">{isSolo ? 'Player UID' : 'Captain UID'}</span>
                  <span className="text-white">{registrationSummary.freeFireUid}</span>
                </div>

                {registrationSummary.paymentId && (
                  <div className="flex items-center justify-between py-1 border-b border-white/10">
                    <span className="text-[#a3a3a3] font-sans text-xs">Payment ID</span>
                    <span className="font-mono text-[11px] text-[#10B981]">{registrationSummary.paymentId}</span>
                  </div>
                )}

                <div className="flex items-center justify-between py-1">
                  <span className="text-[#a3a3a3] font-sans text-xs">Status</span>
                  <span className="inline-flex items-center gap-1.5 text-[#10B981] font-bold uppercase tracking-wider text-[11px] bg-[#10B981]/10 px-2 py-0.5 rounded-none border border-[#10B981]/30">
                    <span className="w-1.5 h-1.5 rounded-none bg-[#10B981]"></span>
                    {registrationSummary.status || 'APPROVED'}
                  </span>
                </div>
              </div>

              {/* Room ID & Password Alert Status */}
              {notifPermission !== 'unsupported' && (
                <div className="p-4 bg-[#141414] border border-[#f5c518]/35 rounded-none space-y-2.5 text-left">
                  <div className="flex items-center gap-2 text-[11px] font-headline font-bold uppercase tracking-wider text-[#f5c518]">
                    <Bell className="w-3.5 h-3.5 shrink-0" />
                    <span>Room ID &amp; Password Alert Status</span>
                  </div>
                  {notifPermission === 'granted' && (
                    <p className="text-xs text-[#10B981] font-sans">
                      Notifications Active — You will receive Room ID &amp; Password alerts here.
                    </p>
                  )}
                  {notifPermission === 'default' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const perm = await requestBrowserNotificationPermission(user?.id)
                        setNotifPermission(perm)
                      }}
                      className="w-full min-h-[44px] px-4 py-2 text-[11px] font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] rounded-none transition-colors cursor-pointer"
                    >
                      ALLOW ROOM ID &amp; PASSWORD NOTIFICATIONS
                    </button>
                  )}
                  {notifPermission === 'denied' && (
                    <p className="text-xs text-[#f29a38] font-sans leading-relaxed">
                      Browser notifications are blocked — enable notifications for this site in your browser settings to receive Room ID &amp; Password alerts.
                    </p>
                  )}
                </div>
              )}

              {/* Action */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    clearRegistrationDraft(tournament?.id, user?.id)
                    onClose()
                  }}
                  className="w-full min-h-[44px] px-6 text-xs font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-colors rounded-none flex items-center justify-center gap-2 cursor-pointer"
                >
                  Done & Return
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="p-5 sm:p-6 space-y-4">
              {/* N3.5: POPULATED ROSTER REVIEW CARD (Duo/Squad only) */}
              {populatedTeamInfo && !isSolo && (
                <div className="p-3 bg-[#181818] border border-[#10B981]/40 rounded-none space-y-2">
                  <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-bold text-[#10B981] bg-[#10B981]/10 px-2 py-0.5 rounded-none border border-[#10B981]/30 uppercase tracking-wider">
                        YOUR TEAM
                      </span>
                      <span className="font-bold text-white text-xs">{populatedTeamInfo.name}</span>
                      {populatedTeamInfo.tag && (
                        <span className="text-[10px] font-mono text-[#a3a3a3]">[{populatedTeamInfo.tag}]</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPopulatedTeamInfo(null)}
                      className="text-[10px] text-[#a3a3a3] hover:text-white uppercase transition-colors cursor-pointer"
                    >
                      Dismiss Review
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                    <div className="p-2 rounded-none bg-[#141414] border border-white/10 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-[#f5c518] block font-bold uppercase">Captain</span>
                        <span className="text-white font-bold">{populatedTeamInfo.captain}</span>
                      </div>
                      <span className="text-[#a3a3a3] text-[11px]">UID: {populatedTeamInfo.captainUid || 'N/A'}</span>
                    </div>
                    {populatedTeamInfo.members.map((m, idx) => (
                      <div key={`pop-member-${idx}`} className="p-2 rounded-none bg-[#141414] border border-white/10 flex items-center justify-between">
                        <div>
                          <span className="text-[10px] text-[#f29a38] block font-bold uppercase">{m.role || 'Member'}</span>
                          <span className="text-white font-bold">{m.name}</span>
                        </div>
                        <span className="text-[#a3a3a3] text-[11px]">UID: {m.uid || 'N/A'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SOLO FIELDS */}
              {isSolo ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                    <span className="text-[11px] font-headline font-bold uppercase tracking-wider text-[#f5c518]">
                      Captain / Player Profile
                    </span>
                    {userId && (
                      <button
                        type="button"
                        onClick={handleFillFromProfile}
                        className="min-h-[44px] px-3 text-[11px] font-mono uppercase font-bold text-[#f5c518] hover:text-[#090909] hover:bg-[#f5c518] bg-[#181818] border border-[#f5c518]/45 hover:border-[#f5c518] rounded-none transition-colors cursor-pointer flex items-center gap-1.5"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>Fill from My Profile</span>
                      </button>
                    )}
                  </div>

                  <FormInput
                    label="Player IGN / Display Name"
                    name="playerIgn"
                    value={formData.playerIgn || formData.teamName || ''}
                    onChange={handleChange}
                    placeholder="e.g. ShadowNinja"
                    required
                    error={displayFieldErrors.playerIgn}
                    icon={User}
                  />

                  <FormInput
                    label="Player Full Name"
                    name="captainName"
                    value={formData.captainName}
                    onChange={handleChange}
                    placeholder="e.g. Rahul Sharma"
                    required
                    error={displayFieldErrors.captainName}
                    icon={User}
                  />

                  <FormInput
                    label="Email Address"
                    name="email"
                    type="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder="user@example.com"
                    required
                    error={displayFieldErrors.email}
                    icon={Mail}
                  />

                  <FormInput
                    label="WhatsApp Contact Number"
                    name="whatsappNumber"
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={10}
                    showCount
                    prefix="+91"
                    value={formData.whatsappNumber}
                    onChange={handleChange}
                    placeholder="9876543210"
                    required
                    error={displayFieldErrors.whatsappNumber}
                    icon={Phone}
                  />

                  <FormInput
                    label="Game Character UID"
                    name="freeFireUid"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={10}
                    showCount
                    value={formData.freeFireUid}
                    onChange={handleChange}
                    placeholder="0123456789"
                    required
                    error={displayFieldErrors.freeFireUid}
                    icon={ShieldCheck}
                  />
                </>
              ) : (
                /* DUO & SQUAD FIELDS */
                <>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-white/90 font-sans">
                        Team Name <span className="text-[#f5c518]">*</span>
                      </label>
                      {userId && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={handleUseMyTeamClick}
                            disabled={isTeamLoading}
                            className="min-h-[44px] px-3 text-[11px] font-mono uppercase font-bold text-[#f5c518] hover:text-[#090909] hover:bg-[#f5c518] bg-[#181818] border border-white/15 hover:border-[#f5c518] rounded-none transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{isTeamLoading ? 'Loading Squad...' : 'Load Saved Squad'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                    <FormInput
                      name="teamName"
                      value={formData.teamName}
                      onChange={handleChange}
                      placeholder={isDuo ? 'e.g. Phoenix Duo' : 'e.g. Phoenix Squad'}
                      required
                      error={displayFieldErrors.teamName}
                      icon={Users}
                    />
                  </div>

                  <div className="pt-2 border-t border-white/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-headline font-bold uppercase tracking-wider text-[#f5c518]">
                        Captain Details
                      </span>
                      {userId && (
                        <button
                          type="button"
                          onClick={handleFillFromProfile}
                          className="min-h-[44px] px-3 text-[11px] font-mono uppercase font-bold text-[#f5c518] hover:text-[#090909] hover:bg-[#f5c518] bg-[#181818] border border-[#f5c518]/45 hover:border-[#f5c518] rounded-none transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                          <User className="w-3.5 h-3.5" />
                          <span>Fill from My Profile</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormInput
                        label="Captain Full Name"
                        name="captainName"
                        value={formData.captainName}
                        onChange={handleChange}
                        placeholder="e.g. Rahul Sharma"
                        required
                        error={displayFieldErrors.captainName}
                        icon={User}
                      />

                      <FormInput
                        label="Email Address"
                        name="email"
                        type="email"
                        value={formData.email}
                        onChange={handleChange}
                        placeholder="user@example.com"
                        required
                        error={displayFieldErrors.email}
                        icon={Mail}
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormInput
                        label="WhatsApp Contact Number"
                        name="whatsappNumber"
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={10}
                        showCount
                        prefix="+91"
                        value={formData.whatsappNumber}
                        onChange={handleChange}
                        placeholder="9876543210"
                        required
                        error={displayFieldErrors.whatsappNumber}
                        icon={Phone}
                      />

                      <FormInput
                        label="Captain Game Character UID"
                        name="freeFireUid"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={10}
                        showCount
                        value={formData.freeFireUid}
                        onChange={handleChange}
                        placeholder="0123456789"
                        required
                        error={displayFieldErrors.freeFireUid}
                        icon={ShieldCheck}
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Profile Screenshot / Image Upload */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-white/90 font-sans">
                    FREE FIRE PROFILE SCREENSHOT <span className="text-[#f5c518]">*</span>
                  </label>
                  {proofSource === 'profile' && proofPreview && !proofFile && (
                    <span className="px-2 py-0.5 bg-[#f5c518]/15 border border-[#f5c518]/40 text-[#f5c518] text-[10px] font-mono font-bold uppercase tracking-wider rounded-none">
                      Loaded from Profile
                    </span>
                  )}
                </div>
                <div
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-3 p-3 bg-[#181818] border border-dashed rounded-none transition-colors ${displayFieldErrors.proofFile
                    ? 'border-[#ef4444]'
                    : proofFile || proofPreview
                      ? 'border-[#10B981]/60'
                      : 'border-white/15 hover:border-[#f5c518]/60'
                    }`}
                >
                  {proofPreview && (
                    <img
                      src={proofPreview}
                      alt="Free Fire profile preview"
                      className="w-12 h-12 rounded-none object-cover border border-[#f5c518]/40 bg-[#090909] shrink-0"
                    />
                  )}
                  <label className="min-h-[44px] px-4 text-xs font-headline font-bold uppercase tracking-wider bg-[#090909] border border-white/15 rounded-none text-[#f5c518] hover:bg-[#f5c518] hover:text-[#090909] hover:border-[#f5c518] transition-all flex items-center gap-2 cursor-pointer shrink-0">
                    <Upload className="w-4 h-4" />
                    <span>{proofFile || proofPreview ? 'Change / Upload New' : 'ATTACH PROFILE SCREENSHOT'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/jpg,image/webp"
                      onChange={handleProofFileSelect}
                      className="hidden"
                    />
                  </label>
                  <div className="flex-1 min-w-0">
                    {proofFile ? (
                      <span className="text-xs text-[#a3a3a3] font-mono truncate block">
                        {proofFile.name}
                      </span>
                    ) : proofPreview ? (
                      <span className="text-xs text-[#a3a3a3] font-mono truncate block">
                        {proofSource === 'profile' ? 'Using saved profile image' : 'screenshot_attached.png'}
                      </span>
                    ) : null}
                  </div>
                  {(proofFile || proofPreview) && (
                    <div className="flex items-center gap-2 shrink-0">
                      <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                      <button
                        type="button"
                        onClick={() => {
                          proofClearedRef.current = true
                          setProofFile(null)
                          setProofPreview('')
                          setProofStoragePath('')
                          setProofSource('')
                        }}
                        className="min-h-[44px] px-2 text-[11px] text-red-400 hover:text-red-300 font-bold uppercase cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
                {displayFieldErrors.proofFile && (
                  <p className="text-[11px] text-[#ef4444] font-medium mt-1" role="alert">
                    {displayFieldErrors.proofFile}
                  </p>
                )}
              </div>

              {/* Duo: Exactly 1 Teammate */}
              {isDuo && (
                <div className="pt-3 border-t border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-headline font-bold uppercase tracking-wider text-[#f5c518]">
                      TEAMMATE
                    </span>
                    <span className="text-[11px] font-mono text-[#a3a3a3]">2/2</span>
                  </div>

                  {hasDuplicateUids && displayFieldErrors.teammates && (
                    <div
                      role="alert"
                      className="p-2.5 bg-[#181818] border border-[#ef4444]/45 border-l-4 border-l-[#ef4444] rounded-none flex items-center gap-2 text-[11px] text-[#ef4444]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{displayFieldErrors.teammates}</span>
                    </div>
                  )}

                  <div className="p-3 bg-[#181818] border border-white/10 rounded-none space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-white/80 uppercase font-mono">
                      <span>TEAMMATE #1</span>
                      <span className="text-[10px] text-[#f5c518]">{formData.teammateRoles?.[0] || 'Member'}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormInput
                        label="Game UID"
                        name="teammate_0"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={10}
                        showCount
                        value={formData.teammates[0]}
                        onChange={(e) => handleTeammateChange(0, 'uid', e.target.value)}
                        placeholder="Teammate UID"
                        required
                        error={displayFieldErrors.teammate_0}
                        icon={ShieldCheck}
                      />
                      <FormInput
                        label="IGN"
                        name="teammate_ign_0"
                        value={formData.teammateIgns[0]}
                        onChange={(e) => handleTeammateChange(0, 'ign', e.target.value)}
                        placeholder="In-Game Name"
                        required
                        error={displayFieldErrors.teammate_ign_0}
                        icon={User}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Squad: Exactly 3 Teammates */}
              {isSquad && (
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="text-xs font-headline font-bold uppercase tracking-wider text-[#f5c518]">
                    TEAMMATES
                  </div>

                  {hasDuplicateUids && displayFieldErrors.teammates && (
                    <div
                      role="alert"
                      className="p-2.5 bg-[#181818] border border-[#ef4444]/45 border-l-4 border-l-[#ef4444] rounded-none flex items-center gap-2 text-[11px] text-[#ef4444]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{displayFieldErrors.teammates}</span>
                    </div>
                  )}

                  {[0, 1, 2].map((idx) => (
                    <div
                      key={`squad-teammate-${idx}`}
                      className="p-3 bg-[#181818] border border-white/10 rounded-none space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white/80 uppercase font-mono">
                          TEAMMATE #{idx + 1}
                        </span>
                        <span className="text-[11px] font-mono text-[#a3a3a3] font-medium">
                          {formData.teammateRoles?.[idx] || 'Member'} &bull; {idx + 2}/4
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <FormInput
                          label="Game UID"
                          name={`teammate_${idx}`}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={10}
                          showCount
                          value={formData.teammates[idx]}
                          onChange={(e) => handleTeammateChange(idx, 'uid', e.target.value)}
                          placeholder="Game UID"
                          required
                          error={displayFieldErrors[`teammate_${idx}`]}
                          icon={ShieldCheck}
                        />
                        <FormInput
                          label="IGN"
                          name={`teammate_ign_${idx}`}
                          value={formData.teammateIgns[idx]}
                          onChange={(e) => handleTeammateChange(idx, 'ign', e.target.value)}
                          placeholder={idx === 0 ? "e.g. KA¹⁷ Mjᶠᶠ" : idx === 1 ? "e.g. ꧁༺NINJA༻꧂" : "e.g. V² | ᴀ ᴋ ᴀ ʏ"}
                          required
                          error={displayFieldErrors[`teammate_ign_${idx}`]}
                          icon={User}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Agreement */}
              <div className="pt-2">
                <label className="flex items-start gap-2.5 cursor-pointer group select-none">
                  <input
                    type="checkbox"
                    name="acceptRules"
                    id="acceptRules"
                    checked={formData.acceptRules}
                    onChange={handleChange}
                    required
                    className="mt-0.5 w-4 h-4 rounded-none border-white/20 bg-[#181818] text-[#f5c518] focus:ring-0 focus:outline-none accent-[#f5c518] cursor-pointer"
                  />
                  <span className="text-xs text-[#a3a3a3] group-hover:text-white transition-colors leading-snug">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setShowRulebook(true)
                      }}
                      className="text-[#f5c518] hover:underline font-medium inline cursor-pointer"
                    >
                      Tournament Rules & Code of Conduct
                    </button>{' '}
                    <span className="text-[#f5c518]">*</span>
                  </span>
                </label>
                {displayFieldErrors.acceptRules && (
                  <p className="text-[11px] text-[#ef4444] font-medium pl-6 pt-1" role="alert">
                    {displayFieldErrors.acceptRules}
                  </p>
                )}
              </div>

              {/* Phase 9.3: Wallet Entry Fee & Selectable Payment Method Card */}
              {!isFreeTournament && (
                <div className="p-3.5 bg-[#090909] rounded-none border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-[#f5c518]" />
                      <span className="text-xs font-headline font-bold text-white uppercase tracking-wider">
                        Tournament Entry Fee &amp; Payment
                      </span>
                    </div>
                    <span className="font-mono text-xs font-extrabold text-[#10B981]">
                      Fee: ₹{numericEntryFee.toFixed(2)}
                    </span>
                  </div>

                  {/* Wallet Payment Temporarily Paused Notice */}
                  <div className="w-full text-left p-2.5 bg-[#181818] rounded-none border border-white/10 space-y-1 opacity-80">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#a3a3a3] font-medium">MJ Wallet Payments</span>
                      <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 bg-[#27272A] text-[#a3a3a3]">
                        PAUSED
                      </span>
                    </div>
                    <p className="text-[10px] text-[#a3a3a3]">
                      Wallet-based slot payments are temporarily paused. Please complete registration via UPI Direct Checkout below.
                    </p>
                  </div>

                  {/* Selectable FamGateway UPI Option */}
                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod('upi')}
                    className="w-full text-left flex items-center justify-between p-2.5 bg-[#181818] border border-[#f5c518] rounded-none transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-[#f5c518]" />
                      <div>
                        <span className="text-xs font-bold text-white block">UPI Direct Checkout</span>
                        <span className="text-[10px] text-[#a3a3a3]">GPay, PhonePe, Paytm, or Dynamic QR</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {selectedPaymentMethod === 'upi' && (
                        <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 bg-[#f5c518] text-[#090909]">
                          Selected
                        </span>
                      )}
                      <span className="text-[9px] font-mono text-[#10B981] bg-[#10B981]/10 px-1.5 py-0.5 border border-[#10B981]/30 uppercase font-semibold">
                        FamGateway
                      </span>
                    </div>
                  </button>
                </div>
              )}

              {/* Turnstile Bot Protection */}
              {isTurnstileEnabled() && (
                <TurnstileWidget
                  key={turnstileKey}
                  action="slot_booking"
                  onVerify={(tok) => setTurnstileToken(tok)}
                  onExpire={() => setTurnstileToken(null)}
                  onError={() => setTurnstileToken(null)}
                />
              )}

              {/* Pre-Payment Required Fields & Roster Checklist */}
              {userId && remainingRequirements.length > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3 bg-[#181818] border border-white/10 border-l-4 border-l-[#f5c518] rounded-none space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-headline font-black uppercase tracking-wider text-[#f5c518]">
                      Required Before Payment / Registration
                    </span>
                    <span className="text-[10px] font-mono text-[#a3a3a3]">
                      {remainingRequirements.length} remaining
                    </span>
                  </div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-[#d4d4d4]">
                    {remainingRequirements.map((req) => (
                      <li key={req.key} className="flex items-center gap-1.5 min-w-0">
                        <span className="w-1.5 h-1.5 bg-[#f5c518] rounded-none shrink-0" />
                        <span className="truncate">{req.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Bottom Actions */}
              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="min-h-[44px] px-5 text-xs font-headline font-bold uppercase tracking-wider text-[#a3a3a3] bg-[#181818] hover:text-white border border-white/15 rounded-none transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>

                {!user?.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose?.()
                      navigate('/login')
                    }}
                    className="min-h-[44px] px-6 text-xs font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-colors rounded-none flex items-center gap-2 cursor-pointer"
                  >
                    Sign In to Register
                  </button>
                ) : isFreeTournament ? (
                  <LoadingButton
                    type="submit"
                    loading={isSubmitting}
                    loadingText={submittingStep || 'Registering...'}
                    disabled={!isFormValid || isSubmitting}
                    className="min-h-[44px] px-6 text-xs font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-colors rounded-none flex items-center gap-2 cursor-pointer"
                  >
                    Complete Registration
                  </LoadingButton>
                ) : (
                  <LoadingButton
                    type="submit"
                    loading={isSubmitting}
                    loadingText={submittingStep || 'Opening UPI Payment...'}
                    disabled={!isFormValid || isSubmitting}
                    className="min-h-[44px] px-6 text-xs font-headline font-black uppercase tracking-wider text-[#090909] bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] transition-colors rounded-none flex items-center gap-2 cursor-pointer"
                  >
                    {`Pay ₹${numericEntryFee.toFixed(2)} via UPI`}
                  </LoadingButton>
                )}
              </div>
            </form>
          )}
        </div>
      </div>

      {/* N3.5: NO ACTIVE TEAM DIALOG */}
      {showNoTeamModal && (
        <div
          onClick={() => setShowNoTeamModal(false)}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#141414] border border-white/15 border-t-2 border-t-[#f29a38] rounded-none max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-3 text-[#f29a38]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-headline text-base font-bold text-white uppercase tracking-wide">
                No Active Team Found
              </h3>
            </div>
            <p className="text-xs text-[#a3a3a3] leading-relaxed">
              You are not part of an active team.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowNoTeamModal(false)}
                className="min-h-[44px] px-3.5 py-2 text-xs font-bold text-[#a3a3a3] hover:text-white rounded-none bg-[#181818] border border-white/15 transition-colors cursor-pointer uppercase"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowNoTeamModal(false)
                  onClose?.()
                  navigate('/profile/team')
                }}
                className="min-h-[44px] px-4 py-2 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black text-xs rounded-none cursor-pointer uppercase"
              >
                Create / Manage My Team
              </button>
            </div>
          </div>
        </div>
      )}

      {/* N3.5: ROSTER OVERWRITE CONFIRMATION MODAL */}
      {pendingTeamToApply && (
        <div
          onClick={() => setPendingTeamToApply(null)}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#141414] border border-[#f5c518]/45 rounded-none max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center gap-3 text-[#f5c518]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-headline text-base font-bold text-white uppercase tracking-wide">
                Replace Current Roster
              </h3>
            </div>
            <p className="text-xs text-white leading-relaxed">
              Replace current roster with your active team?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPendingTeamToApply(null)}
                className="min-h-[44px] px-3.5 py-2 text-xs font-bold text-[#a3a3a3] hover:text-white rounded-none bg-[#181818] border border-white/15 transition-colors cursor-pointer uppercase"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const teamData = pendingTeamToApply
                  setPendingTeamToApply(null)
                  executeApplyTeamData(teamData)
                }}
                className="min-h-[44px] px-4 py-2 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black text-xs rounded-none cursor-pointer uppercase"
              >
                Load Saved Squad
              </button>
            </div>
          </div>
        </div>
      )}

      {/* READ-ONLY FULL RULEBOOK IN-MODAL OVERLAY */}
      {showRulebook && (
        <div
          onClick={() => setShowRulebook(false)}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#141414] border border-[#f5c518]/45 rounded-none max-w-xl w-full p-5 sm:p-6 space-y-4 relative max-h-[85vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={() => setShowRulebook(false)}
              className="absolute top-3 right-3 w-11 h-11 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-none bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-[#f5c518] cursor-pointer transition-colors"
              aria-label="Close Rulebook"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 border-b border-white/10 pb-3 pr-12">
              <div className="flex items-center gap-2 text-[#f5c518]">
                <Shield className="w-4.5 h-4.5 text-[#f5c518]" />
                <h3 className="font-headline text-sm sm:text-base font-black text-white uppercase tracking-wider">
                  Tournament Rules & Code of Conduct
                </h3>
              </div>
              <p className="text-[11px] text-[#a3a3a3]">
                Official match rules and fair play guidelines enforced for all participants.
              </p>
            </div>

            <div className="space-y-2">
              {OFFICIAL_MJ_RULES.map((ruleText, idx) => (
                <div
                  key={`rule-${idx}`}
                  className="flex items-start gap-2.5 p-2.5 bg-[#181818] border border-white/10 rounded-none"
                >
                  <span className="w-5 h-5 rounded-none bg-[#090909] border border-[#f5c518]/40 flex items-center justify-center font-mono font-bold text-[10px] text-[#f5c518] shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span className="text-xs text-white font-medium leading-relaxed">
                    {ruleText}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[#10B981] text-[11px] font-bold uppercase">
                <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                <span>Fair Play Policy Enforced</span>
              </div>
              <button
                type="button"
                onClick={() => setShowRulebook(false)}
                className="min-h-[44px] px-4 py-2 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black text-xs uppercase rounded-none transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
