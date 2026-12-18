import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Gamepad2,
  Key,
  Play,
  Pause,
  Square,
  CheckCircle2,
  Tv,
  Radio,
  Clock,
  Users,
  AlertTriangle,
  Send,
  ArrowRight,
  Zap,
  RotateCcw,
  Lock,
  Unlock,
  Copy,
  Eye,
  EyeOff,
  X,
  RefreshCw,
  Award,
  Layers,
  Activity,
  Check,
  Sparkles,
  Swords,
  MapPin,
  Plus,
} from 'lucide-react'
import { MiniMJLoader } from '../AuthLoader'
import { useToast } from '../../contexts/ToastContext'
import { useTournaments } from '../../contexts/TournamentContext'
import { useAuth } from '../../contexts/AuthContext'
import { getDefaultGameCapacity } from '../../utils/tournamentUtils'
import {
  isValidRoomId,
  isValidRoomPassword,
  generateRandomNumericRoomId,
  generateRandomNumericRoomPassword,
  sanitizeDigitsOnly,
} from '../../utils/validationUtils'
import { formatTournamentPrize } from '../../utils/tournamentPrizeUtils'
import LoadingButton from '../common/LoadingButton'
import {
  checkMatchReadiness,
  getTournamentCheckins,
  adminVerifyParticipantUid,
  adminLockMatchRoster,
  subscribeToTournamentCheckins,
  fetchMatchOperationsFeed,
  recordMatchAuditEvent,
  fetchTournamentActiveRegistrations,
  dispatchEmergencyMatchBroadcast,
  adminResolveMatchIncident,
  subscribeToTournamentIncidents,
} from '../../services/matchCheckinService'
import {
  fetchTournamentMatches,
  updateMatchStatus as rpcUpdateMatchStatus,
  setMatchRoomDetails as rpcSetMatchRoomDetails,
} from '../../services/matchSchedulingService'
import MatchScheduleModal from './tournaments/MatchScheduleModal'

/**
 * Formats an ISO datetime string into human-readable compact date & time.
 * e.g., '10 Oct • 6:45 PM'
 */
function formatMatchDateTime(isoString) {
  if (!isoString) return 'TBD'
  try {
    const d = new Date(isoString)
    if (isNaN(d.getTime())) return 'TBD'
    const dateStr = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    const timeStr = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
    return `${dateStr} • ${timeStr}`
  } catch {
    return 'TBD'
  }
}

export default function MatchControlView({ tournaments = [], setActiveTab, initialTournamentId }) {
  const { showSuccess, showError } = useToast()
  const { updateRoomDetails, updateTournamentStatus, getRoomCredentials } = useTournaments()
  const { user } = useAuth()

  // Selected tournament & match selection
  const [selectedTourneyIdState, setSelectedTourneyIdState] = useState(initialTournamentId || tournaments[0]?.id || '')
  const [prevInitialTournamentId, setPrevInitialTournamentId] = useState(initialTournamentId)
  if (initialTournamentId && initialTournamentId !== prevInitialTournamentId) {
    setPrevInitialTournamentId(initialTournamentId)
    setSelectedTourneyIdState(initialTournamentId)
  }

  const selectedTourney = tournaments.find((t) => String(t.id) === String(selectedTourneyIdState)) || tournaments[0]
  const selectedTourneyId = selectedTourney?.id || ''
  const setSelectedTourneyId = useCallback((id) => {
    setSelectedTourneyIdState(id)
  }, [])

  // Scheduled Matches State (N2.5 Multi-Round Architecture)
  const [matches, setMatches] = useState([])
  const [isMatchesLoading, setIsMatchesLoading] = useState(false)
  const [matchesError, setMatchesError] = useState(null)
  const [selectedMatchId, setSelectedMatchId] = useState(null)
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const [statusFilter, setStatusFilter] = useState('ALL') // 'ALL' | 'UPCOMING' | 'LIVE' | 'COMPLETED'

  // Room Credentials & Lock State (declared before effects)
  const [roomIdInput, setRoomIdInput] = useState('')
  const [roomPasswordInput, setRoomPasswordInput] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [roomStatus, setRoomStatus] = useState('Draft')
  const [lockOverrideMap, setLockOverrideMap] = useState({})
  const isLocked = lockOverrideMap[selectedTourneyId] ?? (selectedTourney?.status === 'Bracket Locked' || selectedTourney?.status === 'Completed')
  const setIsLocked = useCallback(
    (val) => {
      if (selectedTourneyId) {
        setLockOverrideMap((prev) => ({ ...prev, [selectedTourneyId]: val }))
      }
    },
    [selectedTourneyId]
  )

  // Match Lifecycle State
  const [matchStatus, setMatchStatus] = useState('Lobby Waiting') // 'Lobby Waiting' | 'Match Live' | 'Paused' | 'Ended'

  // Emergency Broadcast & Host Notes State
  const [broadcastMessage, setBroadcastMessage] = useState('')
  const [isBroadcasting, setIsBroadcasting] = useState(false)
  const [broadcastStatus, setBroadcastStatus] = useState(null)
  const [adminNotes, setAdminNotes] = useState(() => {
    try {
      return localStorage.getItem(`mj_host_notes_${selectedTourneyId}`) || 'Host note: Confirm screen recording policy before round start.'
    } catch {
      return 'Host note: Confirm screen recording policy before round start.'
    }
  })

  // Persisted Operational Telemetry: Audit Log + Active Match Incidents
  const [auditLogs, setAuditLogs] = useState([])
  const [liveIncidents, setLiveIncidents] = useState([])
  const [localFallbackEvents, setLocalFallbackEvents] = useState([])
  const [telemetryPersisted, setTelemetryPersisted] = useState(true)
  const [resolvingIncidentId, setResolvingIncidentId] = useState(null)

  // Modals & Drawers
  const [showEndMatchModal, setShowEndMatchModal] = useState(false)
  const [showRosterDrawer, setShowRosterDrawer] = useState(false)
  const [showBroadcastConfirm, setShowBroadcastConfirm] = useState(false)

  const [isSaving, setIsSaving] = useState(false)
  const [isPublishing, setIsPublishing] = useState(false)
  const [isStatusUpdating, setIsStatusUpdating] = useState(false)

  // Phase 6 Match Readiness, Active Registrations & Check-in State
  const [readinessData, setReadinessData] = useState(null)
  const [tournamentCheckins, setTournamentCheckins] = useState([])
  const [activeRegistrations, setActiveRegistrations] = useState([])
  const [isLockingRoster, setIsLockingRoster] = useState(false)

  const adminName = user?.user_metadata?.username || user?.email?.split('@')[0] || 'Admin'

  // Authoritative selected match context derived from matches list
  const selectedMatch = useMemo(() => {
    if (!matches || matches.length === 0) return null
    if (selectedMatchId) {
      const found = matches.find((m) => String(m.id) === String(selectedMatchId))
      if (found) return found
    }
    return matches[0] || null
  }, [matches, selectedMatchId])

  // Fetch tournament matches using matchSchedulingService client abstraction
  const loadMatches = useCallback(async (tourneyId) => {
    if (!tourneyId) {
      setMatches([])
      setSelectedMatchId(null)
      return
    }
    setIsMatchesLoading(true)
    setMatchesError(null)
    try {
      const matchData = await fetchTournamentMatches(tourneyId)
      const list = Array.isArray(matchData) ? matchData : []
      setMatches(list)
      setSelectedMatchId((prevSelectedId) => {
        if (prevSelectedId && list.some((m) => String(m.id) === String(prevSelectedId))) {
          return prevSelectedId
        }
        return list.length > 0 ? list[0].id : null
      })
    } catch (err) {
      console.warn('[MatchControlView] loadMatches error:', err)
      setMatchesError('Failed to load scheduled tournament matches.')
      setMatches([])
      setSelectedMatchId(null)
    } finally {
      setIsMatchesLoading(false)
    }
  }, [])

  const fetchReadinessAndCheckins = useCallback(async () => {
    if (!selectedTourneyId) {
      setReadinessData(null)
      setTournamentCheckins([])
      setActiveRegistrations([])
      return
    }
    try {
      const [readiness, checkins, registrations] = await Promise.all([
        checkMatchReadiness(selectedTourneyId),
        getTournamentCheckins(selectedTourneyId),
        fetchTournamentActiveRegistrations(selectedTourneyId),
      ])
      setReadinessData(readiness)
      setTournamentCheckins(checkins)
      setActiveRegistrations(registrations)
    } catch (err) {
      console.warn('[fetchReadinessAndCheckins error]:', err)
    }
  }, [selectedTourneyId])

  const fetchOperationsTelemetry = useCallback(async () => {
    if (!selectedTourneyId) {
      setAuditLogs([])
      setLiveIncidents([])
      return
    }
    try {
      const feed = await fetchMatchOperationsFeed(selectedTourneyId)
      setAuditLogs(feed.auditLogs || [])
      setLiveIncidents(feed.incidents || [])
      setTelemetryPersisted(Boolean(feed.persisted))
    } catch (err) {
      console.warn('[fetchOperationsTelemetry error]:', err)
    }
  }, [selectedTourneyId])

  // Auto-fetch matches, readiness, check-ins & operational telemetry when tournament changes
  useEffect(() => {
    let cancelled = false
    if (!selectedTourneyId) return undefined

    Promise.resolve().then(() => {
      if (!cancelled) {
        loadMatches(selectedTourneyId)
        fetchReadinessAndCheckins()
        fetchOperationsTelemetry()
      }
    })

    const unsubscribeCheckins = subscribeToTournamentCheckins(selectedTourneyId, () => {
      fetchReadinessAndCheckins()
    })
    const unsubscribeIncidents = subscribeToTournamentIncidents(selectedTourneyId, () => {
      fetchOperationsTelemetry()
    })
    return () => {
      cancelled = true
      if (typeof unsubscribeCheckins === 'function') unsubscribeCheckins()
      if (typeof unsubscribeIncidents === 'function') unsubscribeIncidents()
    }
  }, [selectedTourneyId, loadMatches, fetchReadinessAndCheckins, fetchOperationsTelemetry])

  // Sync selected match state into room and match status controls
  useEffect(() => {
    let cancelled = false
    if (!selectedMatch) return undefined

    Promise.resolve().then(() => {
      if (cancelled) return
      setRoomIdInput(selectedMatch.room_id || '')
      // room_password is excluded from query for security; clear to prevent stale passwords
      setRoomPasswordInput('')

      const isPub = selectedMatch.room_published || selectedMatch.status === 'Room Ready'
      setRoomStatus(isPub ? 'Published' : 'Draft')

      const s = (selectedMatch.status || '').toLowerCase()
      if (s === 'live') {
        setMatchStatus('Match Live')
      } else if (s === 'completed') {
        setMatchStatus('Ended')
      } else if (s === 'check-in open') {
        setMatchStatus('Lobby Waiting')
      } else {
        setMatchStatus(selectedMatch.status || 'Scheduled')
      }
    })

    return () => {
      cancelled = true
    }
  }, [selectedMatch])

  const handleAdminVerifyUid = async (checkinId, action) => {
    try {
      const res = await adminVerifyParticipantUid({ checkinId, action })
      if (res.success) {
        showSuccess(res.message || `UID ${action === 'APPROVE' ? 'Approved' : 'Rejected'}.`, 'UID Decision Recorded')
        await fetchReadinessAndCheckins()
      } else {
        showError(res.message || 'Failed to update UID status.')
      }
    } catch (err) {
      showError(err.message || 'Failed to update UID status.')
    }
  }

  const handleAdminLockRoster = async () => {
    setIsLockingRoster(true)
    try {
      const res = await adminLockMatchRoster(selectedTourneyId)
      if (res.success) {
        showSuccess('Match roster locked and check-in window closed.', 'Roster Locked')
        await fetchReadinessAndCheckins()
        if (updateTournamentStatus) {
          updateTournamentStatus(selectedTourneyId, 'Check-in Closed')
        }
      } else {
        showError(res.message || 'Failed to lock roster.')
      }
    } catch (err) {
      showError(err.message || 'Failed to lock roster.')
    } finally {
      setIsLockingRoster(false)
    }
  }

  // Fetch room credentials securely when selected tournament changes (fallback when no multi-match matches exist)
  useEffect(() => {
    let isMounted = true
    if (!selectedTourney) return undefined

    Promise.resolve().then(() => {
      if (!isMounted) return
      // If no matches have been scheduled or loaded yet, fall back to tournament-level credentials & status
      if (!selectedMatch) {
        setRoomStatus(selectedTourney.roomStatus || selectedTourney.room_status || 'Draft')
        const normStatus = (selectedTourney.status || '').toLowerCase()
        if (normStatus.includes('live')) {
          setMatchStatus('Match Live')
        } else if (normStatus.includes('ended') || normStatus.includes('completed') || normStatus.includes('result') || normStatus.includes('pending')) {
          setMatchStatus('Ended')
        } else {
          setMatchStatus('Lobby Waiting')
        }

        if (getRoomCredentials) {
          getRoomCredentials(selectedTourney.id).then((res) => {
            if (isMounted) {
              if (res && res.success) {
                setRoomIdInput(res.room_id || '')
                setRoomPasswordInput(res.room_password || '')
                if (res.room_status) setRoomStatus(res.room_status)
              } else {
                setRoomIdInput('')
                setRoomPasswordInput('')
              }
            }
          })
        }
      }

      // Load host notes for this tournament
      try {
        const savedNotes = localStorage.getItem(`mj_host_notes_${selectedTourney.id}`)
        if (savedNotes !== null) {
          setAdminNotes(savedNotes)
        }
      } catch (e) {
        console.warn('Failed to load notes', e)
      }
    })
    return () => {
      isMounted = false
    }
  }, [selectedTourneyId, selectedTourney, getRoomCredentials, selectedMatch])

  // Save host notes
  const handleHostNotesChange = (e) => {
    const val = e.target.value
    setAdminNotes(val)
    if (selectedTourneyId) {
      try {
        localStorage.setItem(`mj_host_notes_${selectedTourneyId}`, val)
      } catch (err) {
        console.warn('Failed to save notes', err)
      }
    }
  }

  // Copy helper
  const handleCopy = (text, label) => {
    if (!text) return
    navigator.clipboard.writeText(text)
    showSuccess(`${label} copied to clipboard!`, 'Copied')
  }

  // Persist operational telemetry event to public.match_operations_audit_log
  const logOperationalEvent = useCallback(
    async (action, summaryText, details = {}, type = 'info') => {
      if (!selectedTourneyId) return
      const res = await recordMatchAuditEvent({
        tournamentId: selectedTourneyId,
        matchId: selectedMatch?.id || null,
        action,
        actorId: user?.id || null,
        details: {
          summary: summaryText,
          match_label: selectedMatch ? `M${selectedMatch.match_number} • ${selectedMatch.round_name}` : null,
          actor_name: adminName,
          ...details,
        },
      })
      if (res.persisted) {
        await fetchOperationsTelemetry()
      } else {
        const logTime = new Date().toLocaleTimeString()
        const uniqueSuffix =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID().slice(0, 8)
            : Math.random().toString(36).slice(2, 8)
        setLocalFallbackEvents((prev) => [
          { id: `loc-${Date.now()}-${uniqueSuffix}`, time: logTime, action, event: summaryText, type },
          ...prev,
        ])
      }
    },
    [selectedTourneyId, selectedMatch, user?.id, adminName, fetchOperationsTelemetry]
  )

  const handleResolveIncident = async (incidentId, decision) => {
    if (!incidentId || resolvingIncidentId) return
    setResolvingIncidentId(incidentId)
    try {
      const res = await adminResolveMatchIncident({
        incidentId,
        decision,
        resolutionAction: decision === 'RESOLVE' ? 'Reviewed & Addressed by Host' : 'Dismissed by Host',
        adminNotes: `Processed by ${adminName}`,
      })
      if (res.success) {
        showSuccess(`Incident marked ${decision === 'RESOLVE' ? 'Resolved' : 'Dismissed'}.`, 'Incident Updated')
        await fetchOperationsTelemetry()
      } else {
        showError(res.message || 'Failed to update incident status.')
      }
    } catch (err) {
      showError(err?.message || 'Failed to update incident status.')
    } finally {
      setResolvingIncidentId(null)
    }
  }

  // Room Management Handlers
  const handleSaveDraft = async () => {
    if (!selectedTourney) return
    if (isLocked) {
      showError('Match is locked! Unlock match before modifying room details.', 'Match Locked')
      return
    }

    const cleanRoomId = sanitizeDigitsOnly(roomIdInput, 15)
    const cleanPassword = sanitizeDigitsOnly(roomPasswordInput, 10)

    if (roomIdInput.trim() && !isValidRoomId(cleanRoomId)) {
      showError('Room ID must contain numeric digits only (0-9).', 'Validation Error')
      return
    }
    if (roomPasswordInput.trim() && !isValidRoomPassword(cleanPassword)) {
      showError('Room Password must contain numeric digits only (0-9).', 'Validation Error')
      return
    }

    setIsSaving(true)
    try {
      if (selectedMatch?.id) {
        const res = await rpcSetMatchRoomDetails(selectedMatch.id, {
          roomId: cleanRoomId,
          roomPassword: cleanPassword,
          roomStatus: 'Draft',
        })
        if (!res.success) {
          showError(res.error || 'Failed to update match room credentials.', 'Match Room Error')
          return
        }
      }

      if (updateRoomDetails) {
        await updateRoomDetails(selectedTourney.id, {
          roomId: cleanRoomId,
          roomPassword: cleanPassword,
          roomStatus: 'Draft',
          roomPublishedBy: adminName,
        })
      }
      setRoomStatus('Draft')
      showSuccess(
        selectedMatch
          ? `Match ${selectedMatch.match_number} room credentials saved as Draft (Admins only).`
          : 'Room credentials saved as Draft (visible only to Admins).',
        'Draft Saved'
      )
      await logOperationalEvent(
        'ROOM_DRAFT_SAVED',
        `Room details saved as Draft by ${adminName}${selectedMatch ? ` (Match ${selectedMatch.match_number})` : ''}`
      )
      if (selectedTourney) {
        await loadMatches(selectedTourney.id)
      }
    } catch (err) {
      showError(err?.message || 'Failed to save room details', 'Save Error')
    } finally {
      setIsSaving(false)
    }
  }

  const handlePublishRoom = async () => {
    if (!selectedTourney) return
    if (isLocked) {
      showError('Match is locked! Unlock match before publishing room details.', 'Match Locked')
      return
    }

    const cleanRoomId = sanitizeDigitsOnly(roomIdInput, 15)
    const cleanPassword = sanitizeDigitsOnly(roomPasswordInput, 10)

    if (!cleanRoomId || !isValidRoomId(cleanRoomId)) {
      showError('Room ID is required and must contain numbers only (0-9).', 'Validation Error')
      return
    }
    if (!cleanPassword || !isValidRoomPassword(cleanPassword)) {
      showError('Room Password is required and must contain numbers only (0-9).', 'Validation Error')
      return
    }

    setIsPublishing(true)
    try {
      if (selectedMatch?.id) {
        const res = await rpcSetMatchRoomDetails(selectedMatch.id, {
          roomId: cleanRoomId,
          roomPassword: cleanPassword,
          roomStatus: 'Published',
        })
        if (!res.success) {
          showError(res.error || 'Failed to publish match room credentials.', 'Match Room Error')
          return
        }
      }

      if (updateRoomDetails) {
        await updateRoomDetails(selectedTourney.id, {
          roomId: cleanRoomId,
          roomPassword: cleanPassword,
          roomStatus: 'Published',
          roomPublishedBy: adminName,
        })
      }
      setRoomStatus('Published')
      showSuccess(
        selectedMatch
          ? `Match ${selectedMatch.match_number} Custom Room ID ${cleanRoomId} published live to players!`
          : `Custom Room ID ${cleanRoomId} published live to players!`,
        'Room Published'
      )
      await logOperationalEvent(
        'ROOM_PUBLISHED',
        `Custom Room ID ${cleanRoomId} published live to players${selectedMatch ? ` for Match ${selectedMatch.match_number}` : ''}`,
        { room_id: cleanRoomId }
      )
      if (selectedTourney) {
        await loadMatches(selectedTourney.id)
      }
    } catch (err) {
      showError(err?.message || 'Failed to publish room details', 'Publish Error')
    } finally {
      setIsPublishing(false)
    }
  }

  const handleToggleLock = async () => {
    if (!selectedTourney) return
    const newLockState = !isLocked
    const targetStatus = newLockState ? 'Bracket Locked' : 'Live Now'
    
    try {
      if (updateTournamentStatus) {
        await updateTournamentStatus(selectedTourney.id, targetStatus)
      }
      setIsLocked(newLockState)
      showSuccess(newLockState ? 'Match and roster locked.' : 'Match unlocked for edits.', 'Lock State')
      await logOperationalEvent(
        newLockState ? 'MATCH_LOCKED' : 'MATCH_UNLOCKED',
        newLockState ? 'Match bracket locked' : 'Match unlocked',
        {},
        newLockState ? 'warning' : 'info'
      )
    } catch (err) {
      showError(err?.message || 'Failed to toggle match lock', 'Lock Error')
    }
  }

  const handleOpenLobby = async () => {
    if (!selectedTourney || isStatusUpdating) return
    setIsStatusUpdating(true)
    try {
      if (selectedMatch?.id) {
        const res = await rpcUpdateMatchStatus(selectedMatch.id, 'Check-in Open')
        if (!res.success) {
          showError(res.error || 'Failed to update match status to Check-in Open.')
          return
        }
      }

      if (updateTournamentStatus) {
        await updateTournamentStatus(selectedTourney.id, 'Live Now')
      }
      setMatchStatus('Lobby Waiting')
      showSuccess(
        selectedMatch
          ? `Match ${selectedMatch.match_number} (${selectedMatch.round_name}) lobby opened!`
          : `Match lobby opened for "${selectedTourney.title}"!`,
        'Lobby Opened'
      )
      await logOperationalEvent(
        'LOBBY_OPENED',
        `Match lobby opened for player check-in${selectedMatch ? ` (Match ${selectedMatch.match_number})` : ''}`
      )
      if (selectedTourney) {
        await loadMatches(selectedTourney.id)
      }
    } catch (err) {
      showError(err?.message || 'Failed to open lobby', 'Lobby Error')
    } finally {
      setIsStatusUpdating(false)
    }
  }

  // Match Lifecycle Handlers
  const handleStartMatch = async () => {
    if (isStatusUpdating) return
    setIsStatusUpdating(true)
    try {
      if (selectedMatch?.id) {
        const res = await rpcUpdateMatchStatus(selectedMatch.id, 'Live')
        if (!res.success) {
          showError(res.error || 'Failed to update match status to Live.')
          return
        }
      }

      if (updateTournamentStatus && selectedTourney) {
        await updateTournamentStatus(selectedTourney.id, 'Live Now')
      }
      setMatchStatus('Match Live')
      showSuccess(
        selectedMatch
          ? `Match ${selectedMatch.match_number} (${selectedMatch.round_name}) started live!`
          : 'Tournament match started live!',
        'Match Live'
      )
      await logOperationalEvent(
        'MATCH_STARTED',
        `Match officially started live${selectedMatch ? ` (Match ${selectedMatch.match_number}: ${selectedMatch.round_name})` : ''}`
      )
      if (selectedTourney) {
        await loadMatches(selectedTourney.id)
      }
    } catch (err) {
      showError(err?.message || 'Failed to start match', 'Match Error')
    } finally {
      setIsStatusUpdating(false)
    }
  }

  const handlePauseMatch = async () => {
    setMatchStatus('Paused')
    showSuccess('Match paused by host.', 'Match Paused')
    await logOperationalEvent(
      'MATCH_PAUSED',
      `Match playback paused by host${selectedMatch ? ` (Match ${selectedMatch.match_number})` : ''}`,
      {},
      'warning'
    )
  }

  const handleResumeMatch = async () => {
    if (isStatusUpdating) return
    setIsStatusUpdating(true)
    try {
      if (selectedMatch?.id) {
        await rpcUpdateMatchStatus(selectedMatch.id, 'Live')
      }
      setMatchStatus('Match Live')
      showSuccess(
        selectedMatch ? `Match ${selectedMatch.match_number} resumed live!` : 'Match resumed live!',
        'Match Resumed'
      )
      await logOperationalEvent(
        'MATCH_RESUMED',
        `Match resumed live${selectedMatch ? ` (Match ${selectedMatch.match_number})` : ''}`
      )
      if (selectedTourney) {
        await loadMatches(selectedTourney.id)
      }
    } catch (err) {
      showError(err?.message || 'Failed to resume match', 'Resume Error')
    } finally {
      setIsStatusUpdating(false)
    }
  }

  const handleConfirmEndMatch = async () => {
    if (isStatusUpdating) return
    setIsStatusUpdating(true)
    try {
      if (selectedMatch?.id) {
        const res = await rpcUpdateMatchStatus(selectedMatch.id, 'Completed')
        if (!res.success) {
          showError(res.error || 'Failed to update match status to Completed.')
          return
        }
      }

      if (updateTournamentStatus && selectedTourney) {
        await updateTournamentStatus(selectedTourney.id, 'Results Pending')
      }
      setMatchStatus('Ended')
      showSuccess(
        selectedMatch
          ? `Match ${selectedMatch.match_number} (${selectedMatch.round_name}) ended! Ready for post-match scoring in Results Console.`
          : 'Match ended! Tournament status is now "Results Pending". Post-match scoring is ready in the Results Console.',
        'Match Concluded'
      )
      await logOperationalEvent(
        'MATCH_ENDED',
        `Match concluded${selectedMatch ? ` (Match ${selectedMatch.match_number}: ${selectedMatch.round_name})` : ''}. Transitioned status to Results Pending.`
      )
      setShowEndMatchModal(false)
      if (selectedTourney) {
        await loadMatches(selectedTourney.id)
      }
    } catch (err) {
      showError(err?.message || 'Failed to end match', 'Error')
    } finally {
      setIsStatusUpdating(false)
    }
  }

  // Persisted Emergency Broadcast Handler
  const handleSendBroadcast = async () => {
    const cleanMsg = broadcastMessage.trim()
    if (!cleanMsg || !selectedTourney || isBroadcasting) return
    setIsBroadcasting(true)
    try {
      const res = await dispatchEmergencyMatchBroadcast({
        tournamentId: selectedTourney.id,
        matchId: selectedMatch?.id || null,
        matchLabel: selectedMatch ? `M${selectedMatch.match_number} • ${selectedMatch.round_name}` : null,
        tournamentTitle: selectedTourney.title,
        message: cleanMsg,
        adminUserId: user?.id || null,
        adminName,
      })

      if (res.success) {
        setBroadcastStatus({
          success: true,
          deliveredCount: res.deliveredCount,
          targetCount: res.targetCount,
          auditPersisted: res.auditPersisted,
          notificationError: res.notificationError,
          message: cleanMsg,
          at: new Date().toLocaleTimeString(),
        })
        await fetchOperationsTelemetry()
        showSuccess(
          res.deliveredCount > 0
            ? `Broadcast persisted & delivered to ${res.deliveredCount} registered captain(s).`
            : 'Broadcast recorded in audit log (0 notification targets currently registered).',
          'Broadcast Dispatched'
        )
        setBroadcastMessage('')
        setShowBroadcastConfirm(false)
      } else {
        setBroadcastStatus({
          success: false,
          error: res.error || 'Failed to dispatch emergency broadcast.',
          at: new Date().toLocaleTimeString(),
        })
        showError(res.error || 'Failed to dispatch emergency broadcast.', 'Broadcast Failed')
      }
    } catch (err) {
      const msg = err?.message || 'Unexpected broadcast failure.'
      setBroadcastStatus({ success: false, error: msg, at: new Date().toLocaleTimeString() })
      showError(msg, 'Broadcast Failed')
    } finally {
      setIsBroadcasting(false)
    }
  }

  // Operational Metrics derived from tournaments
  const metrics = useMemo(() => {
    const total = tournaments.length
    let upcoming = 0
    let live = 0
    let completed = 0

    tournaments.forEach((t) => {
      const s = (t.status || '').toLowerCase()
      if (s === 'live now' || s === 'live') {
        live += 1
      } else if (s === 'completed') {
        completed += 1
      } else {
        upcoming += 1
      }
    })

    return { total, upcoming, live, completed }
  }, [tournaments])

  // Filtered Match Queue List
  const matchQueue = useMemo(() => {
    return tournaments
      .filter((t) => {
        if (statusFilter === 'ALL') return true
        const s = (t.status || '').toLowerCase()
        if (statusFilter === 'LIVE') return s === 'live now' || s === 'live'
        if (statusFilter === 'COMPLETED') return s === 'completed'
        if (statusFilter === 'UPCOMING') return s !== 'live now' && s !== 'live' && s !== 'completed'
        return true
      })
      .map((t, idx) => {
        const cap = getDefaultGameCapacity(t.game, t.mode || t.format)
        const registered = Number(t.registeredTeams ?? t.registered_teams ?? 0)
        const max = Number(t.maxTeams ?? t.max_teams ?? cap.maxTeams)
        const queueCode = t.id ? `#${String(t.id).slice(0, 8).toUpperCase()}` : `Q-${String(idx + 1).padStart(2, '0')}`
        const isSelected = String(t.id) === String(selectedTourneyId)

        return {
          id: t.id,
          queueCode,
          tournament: t.title,
          game: t.game || 'Free Fire India',
          format: t.format || t.matchFormat || 'Squad (4P)',
          teamsDisplay: `${registered} / ${max}`,
          scheduleDisplay: `${t.startDate || 'TBD'} ${t.startTime ? '• ' + t.startTime : ''}`,
          status: t.status || 'Upcoming',
          roomStatus: t.roomStatus || t.room_status || 'Draft',
          isSelected,
          raw: t,
        }
      })
  }, [tournaments, statusFilter, selectedTourneyId])

  // Real roster entries grounded in active registrations or persisted tournament teamsList
  const capInfo = getDefaultGameCapacity(selectedTourney?.game, selectedTourney?.mode || selectedTourney?.format)
  const rosterEntries = useMemo(() => {
    if (Array.isArray(activeRegistrations) && activeRegistrations.length > 0) {
      return activeRegistrations.map((reg, idx) => ({
        id: reg.id || `reg-${idx}`,
        name: reg.team_name || 'Unnamed Squad',
        captain: reg.captain_name || 'Captain',
        freeFireUid: reg.free_fire_uid || 'Unavailable',
        status: reg.status || 'Confirmed',
      }))
    }
    const rawTeams = selectedTourney?.teamsList || selectedTourney?.teams_list || []
    if (Array.isArray(rawTeams) && rawTeams.length > 0) {
      return rawTeams.map((team, idx) => ({
        id: team.id || `team-${idx}`,
        name: team.name || team.teamName || team.team_name || 'Unnamed Squad',
        captain: team.captain || team.captainName || team.captain_name || 'Captain',
        freeFireUid: team.freeFireUid || team.captain_uid || team.free_fire_uid || 'Unavailable',
        status: team.status || 'Confirmed',
      }))
    }
    return []
  }, [activeRegistrations, selectedTourney])

  const registeredSquadsCount = Math.max(
    Number(selectedTourney?.registeredTeams ?? selectedTourney?.registered_teams ?? 0),
    rosterEntries.length,
    readinessData?.total_registered ?? 0
  )
  const totalSquadSlots = Number(selectedTourney?.maxTeams ?? selectedTourney?.max_teams ?? capInfo.maxTeams)
  const totalPlayersCount = registeredSquadsCount * capInfo.teamSize
  const checkedInSquadsCount = readinessData?.total_checked_in ?? tournamentCheckins.length ?? 0
  const readyPlayersCount = checkedInSquadsCount * capInfo.teamSize
  const verificationRate = readinessData
    ? readinessData.readiness_percentage ?? 0
    : totalPlayersCount > 0
    ? Math.min(100, Math.round((readyPlayersCount / totalPlayersCount) * 100))
    : 0

  // Combined Telemetry Feed: Persisted audit log entries + local fallback when offline
  const auditEntries = useMemo(() => {
    if (auditLogs.length > 0) {
      return auditLogs.map((log) => {
        const parsedTime = log.created_at
          ? new Date(log.created_at).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          : '--:--:--'
        const detailsObj = log.details && typeof log.details === 'object' ? log.details : {}
        const summary =
          detailsObj.summary ||
          (detailsObj.message ? `${log.action}: "${detailsObj.message}"` : log.action)
        const isWarn =
          String(log.action || '').includes('BROADCAST') ||
          String(log.action || '').includes('PAUSE') ||
          String(log.action || '').includes('LOCK')
        return {
          id: log.id,
          time: parsedTime,
          action: log.action,
          matchLabel: detailsObj.match_label || null,
          event: summary,
          type: isWarn ? 'warning' : 'info',
          persisted: true,
        }
      })
    }
    return localFallbackEvents.map((ev) => ({ ...ev, persisted: false }))
  }, [auditLogs, localFallbackEvents])

  // Timeline stage states derived from live data
  const timelineStages = useMemo(() => {
    const isRegDone = (selectedTourney?.status !== 'Registration Open' && selectedTourney?.status !== 'Draft') || registeredSquadsCount >= totalSquadSlots
    const isRoomDispatched = roomStatus === 'Published'
    const isCheckinDone = checkedInSquadsCount > 0
    const isMatchStarted = matchStatus === 'Match Live' || matchStatus === 'Paused' || matchStatus === 'Ended'
    const isScoreReady = matchStatus === 'Ended'
    const isHandoffReady = matchStatus === 'Ended'

    return [
      { id: 't-1', name: '1. Registration', status: isRegDone ? 'Complete' : 'Open', isComplete: isRegDone },
      { id: 't-2', name: '2. Room Dispatch', status: isRoomDispatched ? 'Published' : roomStatus === 'Draft' ? 'Draft' : 'Pending', isComplete: isRoomDispatched },
      { id: 't-3', name: '3. Player Check-in', status: isCheckinDone ? `${checkedInSquadsCount} Checked In` : 'Pending', isComplete: isCheckinDone },
      { id: 't-4', name: '4. Match Start', status: isMatchStarted ? 'Started' : 'Waiting', isComplete: isMatchStarted },
      { id: 't-5', name: '5. Match Playback', status: matchStatus === 'Ended' ? 'Concluded' : matchStatus === 'Paused' ? 'Paused' : matchStatus === 'Match Live' ? 'In Progress' : 'Pending', isComplete: matchStatus === 'Ended' },
      { id: 't-6', name: '6. Score Verification', status: isScoreReady ? 'Ready for Scoring' : 'Pending', isComplete: isScoreReady },
      { id: 't-7', name: '7. Results Handoff', status: isHandoffReady ? 'Ready' : 'Pending', isComplete: isHandoffReady },
    ]
  }, [selectedTourney, registeredSquadsCount, totalSquadSlots, checkedInSquadsCount, roomStatus, matchStatus])

  return (
    <div className="space-y-6 font-body antialiased">

      {/* 1. PAGE HEADER & TOURNAMENT SELECTOR */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-headline font-bold text-[#f5c518] uppercase tracking-wider mb-1.5">
            <Tv className="w-4 h-4" />
            <span>MATCH CONTROL CONSOLE</span>
          </div>
          <h1 className="font-headline text-2xl sm:text-3xl font-extrabold text-white uppercase tracking-tight">
            MATCH COMMAND & ROOM OPERATIONS
          </h1>
          <p className="text-xs sm:text-sm text-[#a3a3a3] font-body mt-1 max-w-2xl">
            Operate tournament matches, manage custom rooms, control live match states and hand verified results to the Results console.
          </p>
        </div>

        {/* Header Controls: Tournament Selector & Quick Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="space-y-1">
            <label className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
              Active Tournament:
            </label>
            <select
              value={selectedTourneyId}
              onChange={(e) => {
                setSelectedTourneyId(e.target.value)
                setSelectedMatchId(null)
              }}
              className="w-full sm:w-auto px-3.5 py-2.5 min-h-[44px] bg-[#181818] border border-white/10 rounded-none text-xs font-headline font-bold text-[#f5c518] focus:outline-none focus:border-[#f5c518] cursor-pointer min-w-[220px]"
            >
              {tournaments.map((t) => (
                <option key={`mc-t-${t.id}`} value={t.id}>{t.title}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
              Match Status Filter:
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2.5 min-h-[44px] bg-[#181818] border border-white/10 rounded-none text-xs font-headline font-bold text-white focus:outline-none focus:border-[#f5c518] cursor-pointer"
            >
              <option value="ALL">ALL STATUSES</option>
              <option value="UPCOMING">UPCOMING ONLY</option>
              <option value="LIVE">LIVE ONLY</option>
              <option value="COMPLETED">COMPLETED ONLY</option>
            </select>
          </div>
        </div>
      </div>

      {/* 2. OPERATIONAL METRICS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* TOTAL MATCHES */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
              TOTAL MATCHES
            </span>
            <Layers className="w-4 h-4 text-[#f5c518]" />
          </div>
          <p className="font-headline text-2xl font-extrabold text-white">
            {metrics.total}
          </p>
          <span className="text-[10px] font-body text-[#a3a3a3] block">
            Across all competitive brackets
          </span>
        </div>

        {/* UPCOMING */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
              UPCOMING
            </span>
            <Clock className="w-4 h-4 text-[#f5c518]" />
          </div>
          <p className="font-headline text-2xl font-extrabold text-[#f5c518]">
            {metrics.upcoming}
          </p>
          <span className="text-[10px] font-body text-[#a3a3a3] block">
            Queued for room dispatch
          </span>
        </div>

        {/* LIVE */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
              LIVE
            </span>
            <Activity className="w-4 h-4 text-emerald-400 animate-pulse" />
          </div>
          <p className="font-headline text-2xl font-extrabold text-emerald-400 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-none bg-emerald-400 animate-pulse" />
            <span>{metrics.live}</span>
          </p>
          <span className="text-[10px] font-body text-[#a3a3a3] block">
            Active in custom room lobbies
          </span>
        </div>

        {/* COMPLETED */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
              COMPLETED
            </span>
            <CheckCircle2 className="w-4 h-4 text-[#a3a3a3]" />
          </div>
          <p className="font-headline text-2xl font-extrabold text-white">
            {metrics.completed}
          </p>
          <span className="text-[10px] font-body text-[#a3a3a3] block">
            Concluded & handed to Results
          </span>
        </div>
      </div>

      {/* 3. MATCH QUEUE */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-headline text-base sm:text-lg font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-[#f5c518]" />
              <span>MATCH QUEUE</span>
            </h2>
            <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
              Select a tournament lobby to load its real-time operational deck into the Active Operations workspace.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-[#a3a3a3]">
              Showing {matchQueue.length} of {tournaments.length} Lobbies
            </span>
          </div>
        </div>

        {/* Tactical Queue Table / List */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[10px] font-headline font-extrabold text-[#a3a3a3] uppercase tracking-wider">
                <th className="py-3 px-3">REF ID</th>
                <th className="py-3 px-3">TOURNAMENT</th>
                <th className="py-3 px-3">GAME / FORMAT</th>
                <th className="py-3 px-3">TEAMS</th>
                <th className="py-3 px-3">SCHEDULE</th>
                <th className="py-3 px-3">STATUS</th>
                <th className="py-3 px-3">ROOM</th>
                <th className="py-3 px-3 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-xs font-body">
              {matchQueue.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-xs text-[#a3a3a3]">
                    No tournaments match the selected status filter.
                  </td>
                </tr>
              ) : matchQueue.map((item) => (
                <tr
                  key={`queue-row-${item.id}`}
                  className={`transition-colors ${
                    item.isSelected
                      ? 'bg-[#f5c518]/5 hover:bg-[#f5c518]/10'
                      : 'hover:bg-[#181818]'
                  }`}
                >
                  {/* REF ID */}
                  <td className="py-3 px-3 font-mono font-bold text-[#f5c518]">
                    {item.queueCode}
                  </td>

                  {/* TOURNAMENT */}
                  <td className="py-3 px-3 font-headline font-bold text-white max-w-[200px] truncate">
                    {item.tournament}
                  </td>

                  {/* GAME / FORMAT */}
                  <td className="py-3 px-3">
                    <span className="font-headline font-bold text-[#a3a3a3]">
                      {item.game}
                    </span>
                    <span className="text-[#a3a3a3] text-[11px] block">
                      {item.format}
                    </span>
                  </td>

                  {/* TEAMS */}
                  <td className="py-3 px-3 font-mono text-white">
                    {item.teamsDisplay}
                  </td>

                  {/* SCHEDULE */}
                  <td className="py-3 px-3 text-[11px] text-[#a3a3a3]">
                    {item.scheduleDisplay}
                  </td>

                  {/* STATUS */}
                  <td className="py-3 px-3">
                    <span className={`px-2.5 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${
                      item.status === 'Live Now'
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 animate-pulse'
                        : item.status === 'Completed'
                        ? 'bg-[#181818] text-[#a3a3a3] border-white/15'
                        : item.status === 'Bracket Locked'
                        ? 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
                        : 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                    }`}>
                      {item.status}
                    </span>
                  </td>

                  {/* ROOM */}
                  <td className="py-3 px-3">
                    <span className={`px-2 py-0.5 rounded-none text-[10px] font-mono font-bold uppercase border ${
                      item.roomStatus === 'Published'
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                        : 'bg-[#181818] text-[#a3a3a3] border-white/10'
                    }`}>
                      {item.roomStatus}
                    </span>
                  </td>

                  {/* ACTION */}
                  <td className="py-3 px-3 text-right">
                    <button
                      onClick={() => {
                        if (String(item.id) !== String(selectedTourneyId)) {
                          setSelectedTourneyId(item.id)
                          setSelectedMatchId(null)
                        }
                        showSuccess(`Loaded "${item.tournament}" into Active Operations.`, 'Lobby Loaded')
                      }}
                      className={`px-3.5 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 rounded-none text-xs font-headline font-extrabold uppercase transition-all cursor-pointer ${
                        item.isSelected
                          ? 'bg-[#f5c518] text-[#090909]'
                          : 'bg-[#181818] hover:bg-white/10 text-white border border-white/10'
                      }`}
                    >
                      CONTROL
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. ACTIVE MATCH OPERATIONS & MATCH COMMAND */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-5">
        
        {/* 4A. MULTI-ROUND MATCH SELECTOR & ROUND NAVIGATOR (N2.5) */}
        <div className="space-y-3 border-b border-white/10 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <Swords className="w-4 h-4 text-[#f5c518]" />
              <span className="text-xs font-headline font-extrabold text-white uppercase tracking-wider">
                MATCH SELECTOR & ROUND NAVIGATOR
              </span>
              <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#181818] text-[#f5c518] border border-white/10">
                {matches.length} {matches.length === 1 ? 'ROUND' : 'ROUNDS'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => loadMatches(selectedTourneyId)}
                disabled={isMatchesLoading}
                className="px-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                title="Refresh match rounds"
              >
                <RefreshCw className={`w-3 h-3 ${isMatchesLoading ? 'animate-spin text-[#f5c518]' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => setShowScheduleModal(true)}
                className="px-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 bg-[#f5c518]/15 hover:bg-[#f5c518]/25 text-[#f5c518] border border-[#f5c518]/40 rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{matches.length > 0 ? 'Edit Schedule' : 'Schedule Matches'}</span>
              </button>
            </div>
          </div>

          {/* Loading state for match list */}
          {isMatchesLoading && (
            <div className="p-4 bg-[#181818] rounded-none border border-white/10 flex items-center justify-center gap-2 text-xs text-[#a3a3a3] font-body">
              <MiniMJLoader size="sm" variant="amber" label="Loading scheduled tournament matches" />
              <span>Loading scheduled tournament matches...</span>
            </div>
          )}

          {/* Error state */}
          {!isMatchesLoading && matchesError && (
            <div className="p-3 bg-red-950/30 border border-red-800/50 rounded-none text-xs text-red-400 flex items-center justify-between">
              <span>{matchesError}</span>
              <button
                onClick={() => loadMatches(selectedTourneyId)}
                className="text-[11px] underline font-bold uppercase hover:text-white min-h-[44px] px-2 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Empty state: No matches scheduled yet */}
          {!isMatchesLoading && !matchesError && matches.length === 0 && (
            <div className="p-6 bg-[#181818] border border-dashed border-white/15 rounded-none text-center space-y-3">
              <Swords className="w-8 h-8 text-[#a3a3a3] mx-auto opacity-50" />
              <div className="space-y-1">
                <h4 className="font-headline font-bold text-sm text-white uppercase">
                  No matches scheduled yet
                </h4>
                <p className="text-xs text-[#a3a3a3] max-w-md mx-auto font-body">
                  This tournament does not have multi-round matches scheduled. Configure match rounds, maps, and start times using the scheduler.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(true)}
                className="px-4 py-2.5 min-h-[44px] bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] font-headline font-extrabold text-xs uppercase rounded-none transition-all inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#090909]" />
                <span>Schedule Matches</span>
              </button>
            </div>
          )}

          {/* Match Selector Ribbon / Pills */}
          {!isMatchesLoading && matches.length > 0 && (
            <div className="space-y-3">
              <div
                role="tablist"
                aria-label="Tournament match rounds"
                className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden w-full max-w-full min-w-0 pb-1 pt-1"
              >
                {matches.map((m) => {
                  const isSelected = String(m.id) === String(selectedMatch?.id)
                  return (
                    <button
                      key={m.id}
                      role="tab"
                      id={`match-tab-${m.id}`}
                      aria-selected={isSelected}
                      aria-controls={`match-panel-${m.id}`}
                      aria-label={`Match ${m.match_number}: ${m.round_name}, status ${m.status}`}
                      onClick={() => {
                        setSelectedMatchId(m.id)
                        showSuccess(`Switched context to Match ${m.match_number} (${m.round_name}).`, 'Match Selected')
                      }}
                      className={`group shrink-0 px-3.5 py-2.5 rounded-none text-left transition-all border cursor-pointer min-h-[44px] flex items-center gap-2.5 ${
                        isSelected
                          ? 'bg-[#f5c518]/15 border-[#f5c518] text-white'
                          : 'bg-[#181818] border-white/10 text-[#a3a3a3] hover:text-white hover:border-white/25'
                      }`}
                    >
                      <span className={`px-2 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase border ${
                        isSelected
                          ? 'bg-[#f5c518] text-[#090909] border-[#f5c518]'
                          : 'bg-[#141414] text-[#a3a3a3] border-white/10 group-hover:text-white'
                      }`}>
                        M{m.match_number}
                      </span>
                      <div className="flex flex-col">
                        <span className="text-xs font-headline font-bold text-white tracking-wide truncate max-w-[120px] sm:max-w-[150px]">
                          {m.round_name || `Round ${m.match_number}`}
                        </span>
                        <span className="text-[10px] text-[#a3a3a3] font-mono flex items-center gap-1">
                          <span>{m.map_name || 'Bermuda'}</span>
                          <span>&bull;</span>
                          <span className={
                            m.status === 'Live' ? 'text-emerald-400 font-bold' :
                            m.status === 'Completed' ? 'text-[#a3a3a3]' :
                            m.status === 'Room Ready' ? 'text-[#f5c518]' :
                            m.status === 'Check-in Open' ? 'text-[#f5c518]' :
                            m.status === 'Cancelled' ? 'text-red-400' : 'text-[#a3a3a3]'
                          }>
                            {m.status || 'Scheduled'}
                          </span>
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* Selected Match Compact Summary Card (Section 12) */}
              {selectedMatch && (
                <div
                  id={`match-panel-${selectedMatch.id}`}
                  role="tabpanel"
                  aria-labelledby={`match-tab-${selectedMatch.id}`}
                  className="p-3.5 sm:p-4 bg-[#181818] border border-white/10 rounded-none grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3"
                >
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                      MATCH & ROUND
                    </span>
                    <p className="text-xs font-headline font-extrabold text-white">
                      Match {String(selectedMatch.match_number).padStart(2, '0')}
                    </p>
                    <span className="text-[11px] font-medium text-[#f5c518] block truncate">
                      {selectedMatch.round_name || `Round ${selectedMatch.round_number}`}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                      MAP
                    </span>
                    <p className="text-xs font-headline font-bold text-white flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#f5c518]" />
                      <span>{selectedMatch.map_name || 'Bermuda'}</span>
                    </p>
                    <span className="text-[10px] text-[#a3a3a3] block">Official Map</span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                      MATCH TYPE
                    </span>
                    <p className="text-xs font-headline font-bold text-white flex items-center gap-1">
                      <Swords className="w-3 h-3 text-[#f5c518]" />
                      <span>{selectedMatch.match_type || 'Battle Royale'}</span>
                    </p>
                    <span className="text-[10px] text-[#a3a3a3] block">
                      {selectedTourney?.format || 'Squad'}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                      SCHEDULED TIME
                    </span>
                    <p className="text-xs font-mono font-bold text-white flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#f5c518]" />
                      <span>{formatMatchDateTime(selectedMatch.scheduled_time)}</span>
                    </p>
                    <span className="text-[10px] text-[#a3a3a3] block">Round Start</span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                      ROOM RELEASE
                    </span>
                    <p className="text-xs font-mono font-bold text-[#f5c518] flex items-center gap-1">
                      <Radio className="w-3 h-3 text-[#f5c518]" />
                      <span>{selectedMatch.room_release_time ? formatMatchDateTime(selectedMatch.room_release_time) : 'At Check-in'}</span>
                    </p>
                    <span className="text-[10px] text-[#a3a3a3] block">
                      {selectedMatch.room_published ? 'Dispatched' : 'Pending'}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                      STATUS
                    </span>
                    <span className={`inline-block px-2.5 py-0.5 rounded-none text-[10px] font-headline font-extrabold uppercase border mt-0.5 ${
                      selectedMatch.status === 'Live'
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50 animate-pulse'
                        : selectedMatch.status === 'Completed'
                        ? 'bg-[#141414] text-[#a3a3a3] border-white/15'
                        : selectedMatch.status === 'Room Ready'
                        ? 'bg-[#f5c518]/20 text-[#f5c518] border-[#f5c518]/50'
                        : selectedMatch.status === 'Check-in Open'
                        ? 'bg-[#f5c518]/20 text-[#f5c518] border-[#f5c518]/50'
                        : selectedMatch.status === 'Cancelled'
                        ? 'bg-red-950/40 text-red-400 border-red-800'
                        : 'bg-[#181818] text-[#a3a3a3] border-white/10'
                    }`}>
                      {selectedMatch.status || 'Scheduled'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Active Header Row with Semantic Badges */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 rounded-none text-[10px] font-headline font-bold uppercase">
                {selectedMatch ? `M${selectedMatch.match_number} • ${selectedMatch.round_name}` : 'NO SCHEDULED ROUND'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-white border border-white/10 rounded-none text-[10px] font-headline font-bold uppercase">
                {selectedTourney?.game || 'Free Fire India'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-[#a3a3a3] border border-white/10 rounded-none text-[10px] font-headline font-bold uppercase">
                {selectedTourney?.mode ? selectedTourney.mode.toUpperCase() : selectedTourney?.format || 'SQUAD (4P)'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-emerald-400 border border-emerald-500/30 rounded-none text-[10px] font-mono font-bold uppercase">
                {registeredSquadsCount} / {totalSquadSlots} SQUADS
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-[#f5c518] border border-[#f5c518]/30 rounded-none text-[10px] font-mono font-bold uppercase">
                {totalPlayersCount} PLAYERS
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-[#f5c518] border border-[#f5c518]/30 rounded-none text-[10px] font-headline font-bold uppercase">
                PRIZE: {formatTournamentPrize(selectedTourney)}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-white border border-white/10 rounded-none text-[10px] font-headline font-bold uppercase">
                ENTRY: {selectedTourney?.entryFee ? '₹' + selectedTourney.entryFee : 'FREE'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 rounded-none text-[10px] font-headline font-bold uppercase">
                STATUS: {selectedTourney?.status || 'OPEN'}
              </span>
            </div>

            <h2 className="font-headline text-xl sm:text-2xl font-extrabold text-white uppercase tracking-tight">
              {selectedTourney?.title || 'Active Tournament Operations'}
            </h2>
            <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
              Scheduled: {selectedTourney?.startDate || 'Today'} &bull; {selectedTourney?.startTime || '06:00 PM IST'} &bull; Host: {selectedTourney?.organizer || 'MJ ESPORTS Official'}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                MATCH STATUS
              </span>
              <span className={`px-3 py-1 rounded-none text-xs font-headline font-extrabold uppercase border inline-block mt-0.5 ${
                matchStatus === 'Match Live'
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50 animate-pulse'
                  : matchStatus === 'Paused'
                  ? 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/50'
                  : matchStatus === 'Ended'
                  ? 'bg-[#181818] text-[#a3a3a3] border-white/15'
                  : 'bg-[#f5c518]/20 text-[#f5c518] border-[#f5c518]/50'
              }`}>
                {matchStatus}
              </span>
            </div>

            <div className="text-right">
              <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                ROOM STATUS
              </span>
              <span className={`px-3 py-1 rounded-none text-xs font-headline font-extrabold uppercase border inline-block mt-0.5 ${
                roomStatus === 'Published'
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50'
                  : 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/50'
              }`}>
                {roomStatus}
              </span>
            </div>
          </div>
        </div>

        {/* MATCH LIFECYCLE ACTION STRIP */}
        <div className="p-4 bg-[#181818] border border-white/10 rounded-none flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-headline font-bold text-white uppercase flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#f5c518]" />
              <span>MATCH LIFECYCLE CONTROLS</span>
            </span>
            <p className="text-[11px] text-[#a3a3a3] font-body">
              {matchStatus === 'Lobby Waiting' && 'Lobby is waiting for player check-in. Start match when all teams are verified.'}
              {matchStatus === 'Match Live' && 'Match is currently LIVE in-game. Live room status broadcasted to players.'}
              {matchStatus === 'Paused' && 'Match playback has been paused by host. Click resume to restore live tracking.'}
              {matchStatus === 'Ended' && 'Match has ended. Realtime room operations concluded. Ready for Results handoff.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            {(matchStatus === 'Lobby Waiting' || matchStatus === 'Scheduled' || matchStatus === 'Room Ready') && (
              <>
                <button
                  onClick={handleOpenLobby}
                  disabled={isStatusUpdating}
                  className="px-4 py-2.5 min-h-[44px] bg-[#141414] hover:bg-white/10 text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer disabled:opacity-50"
                >
                  Open / Refresh Lobby
                </button>
                <button
                  onClick={handleStartMatch}
                  disabled={isStatusUpdating}
                  className="px-5 py-2.5 min-h-[44px] bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4 text-[#090909] fill-current" />
                  <span>Start Match</span>
                </button>
              </>
            )}

            {matchStatus === 'Match Live' && (
              <>
                <button
                  onClick={handlePauseMatch}
                  disabled={isStatusUpdating}
                  className="px-4 py-2.5 min-h-[44px] bg-[#f29a38]/20 hover:bg-[#f29a38]/30 text-[#f29a38] border border-[#f29a38]/40 rounded-none text-xs font-headline font-bold uppercase transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause Match</span>
                </button>
                <button
                  onClick={() => setShowEndMatchModal(true)}
                  disabled={isStatusUpdating}
                  className="px-4 py-2.5 min-h-[44px] bg-red-950/50 hover:bg-red-900/60 text-red-400 border border-red-800/60 rounded-none text-xs font-headline font-bold uppercase transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>End Match</span>
                </button>
              </>
            )}

            {matchStatus === 'Paused' && (
              <>
                <button
                  onClick={handleResumeMatch}
                  disabled={isStatusUpdating}
                  className="px-5 py-2.5 min-h-[44px] bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4 text-[#090909]" />
                  <span>Resume Match</span>
                </button>
                <button
                  onClick={() => setShowEndMatchModal(true)}
                  disabled={isStatusUpdating}
                  className="px-4 py-2.5 min-h-[44px] bg-red-950/50 hover:bg-red-900/60 text-red-400 border border-red-800/60 rounded-none text-xs font-headline font-bold uppercase transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>End Match</span>
                </button>
              </>
            )}

            {matchStatus === 'Ended' && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-3.5 py-2.5 min-h-[44px] flex items-center bg-[#141414] text-[#a3a3a3] border border-white/15 rounded-none text-xs font-headline font-bold uppercase">
                  Match Concluded
                </span>
                {setActiveTab && (
                  <button
                    onClick={() => setActiveTab('results', selectedTourney?.id)}
                    className="px-5 py-2.5 min-h-[44px] bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <span>RESULTS CONSOLE</span>
                    <ArrowRight className="w-4 h-4 text-[#090909]" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* 5. ROOM MANAGEMENT & PLAYER CHECK-IN GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* ROOM MANAGEMENT PANEL */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="font-headline text-sm font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
              <Key className="w-4 h-4 text-[#f5c518]" />
              <span>ROOM CREDENTIALS & ACCESS</span>
            </h3>
            <span className={`px-2.5 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${
              roomStatus === 'Published'
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                : 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
            }`}>
              {roomStatus}
            </span>
          </div>

          <div className="p-4 bg-[#181818] rounded-none border border-white/10 space-y-3.5">
            {/* Room ID (Numbers Only) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
                  ROOM ID <span className="text-[#f5c518] text-[10px]">(NUMBERS ONLY)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setRoomIdInput(generateRandomNumericRoomId(10))}
                  disabled={isLocked}
                  className="text-[10px] text-[#f5c518] hover:text-white font-mono flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 min-h-[44px] sm:min-h-0 px-2"
                  title="Generate independent random 10-digit numeric ID"
                >
                  <Sparkles className="w-3 h-3 text-[#f5c518]" />
                  <span>Auto-Gen ID</span>
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={roomIdInput}
                  onChange={(e) => setRoomIdInput(sanitizeDigitsOnly(e.target.value, 15))}
                  placeholder="e.g. 5839174261"
                  disabled={isLocked}
                  className="flex-1 min-h-[44px] px-3.5 py-2.5 bg-[#141414] border border-white/10 rounded-none text-xs font-mono font-bold text-[#f5c518] focus:outline-none focus:border-[#f5c518] disabled:opacity-50"
                />
                {roomIdInput && (
                  <button
                    onClick={() => handleCopy(roomIdInput, 'Room ID')}
                    className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#141414] hover:bg-white/10 border border-white/10 text-[#a3a3a3] hover:text-white rounded-none cursor-pointer"
                    title="Copy Room ID"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Room Password (Numbers Only) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
                  ROOM PASSWORD <span className="text-[#f29a38] text-[10px]">(NUMBERS ONLY)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setRoomPasswordInput(generateRandomNumericRoomPassword(8))}
                  disabled={isLocked}
                  className="text-[10px] text-[#f29a38] hover:text-white font-mono flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 min-h-[44px] sm:min-h-0 px-2"
                  title="Generate independent random 8-digit numeric PIN"
                >
                  <Sparkles className="w-3 h-3 text-[#f29a38]" />
                  <span>Auto-Gen PIN</span>
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type={showPassword ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={roomPasswordInput}
                  onChange={(e) => setRoomPasswordInput(sanitizeDigitsOnly(e.target.value, 10))}
                  placeholder="e.g. 84920173"
                  disabled={isLocked}
                  className="flex-1 min-h-[44px] px-3.5 py-2.5 bg-[#141414] border border-white/10 rounded-none text-xs font-mono font-bold text-[#f29a38] focus:outline-none focus:border-[#f5c518] disabled:opacity-50"
                />
                <button
                  onClick={() => setShowPassword(!showPassword)}
                  className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#141414] hover:bg-white/10 border border-white/10 text-[#a3a3a3] hover:text-white rounded-none cursor-pointer"
                  title={showPassword ? 'Hide Password' : 'Show Password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                {roomPasswordInput && (
                  <button
                    onClick={() => handleCopy(roomPasswordInput, 'Room Password')}
                    className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#141414] hover:bg-white/10 border border-white/10 text-[#a3a3a3] hover:text-white rounded-none cursor-pointer"
                    title="Copy Password"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <p className="text-[11px] text-[#a3a3a3] font-body">
              Credentials are independent numeric codes encrypted and released only to verified squad captains when published.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <LoadingButton
              onClick={handleSaveDraft}
              loading={isSaving}
              loadingText="Saving..."
              disabled={isLocked}
              variant="secondary"
              className="py-2.5 min-h-[44px] text-xs font-headline font-bold uppercase rounded-none bg-[#181818] text-[#a3a3a3] hover:text-white border border-white/10"
            >
              Save Draft
            </LoadingButton>

            <LoadingButton
              onClick={handlePublishRoom}
              loading={isPublishing}
              loadingText="Publishing..."
              disabled={isLocked}
              className="py-2.5 min-h-[44px] text-xs font-headline font-extrabold uppercase rounded-none bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909]"
            >
              Publish Room
            </LoadingButton>

            <button
              onClick={handleToggleLock}
              className={`py-2.5 min-h-[44px] text-xs font-headline font-bold uppercase rounded-none border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                isLocked
                  ? 'bg-red-950/40 text-red-400 border-red-800'
                  : 'bg-[#181818] text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10'
              }`}
            >
              {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{isLocked ? 'Unlock Match' : 'Lock Match'}</span>
            </button>
          </div>
        </div>

        {/* PLAYER CHECK-IN PANEL */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 space-y-4 shadow-xl flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-headline text-sm font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                <span>PLAYER CHECK-IN & READINESS</span>
              </h3>
              <div className="flex items-center gap-2">
                {readinessData?.mismatch_count > 0 && (
                  <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-bold bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40 animate-pulse">
                    {readinessData.mismatch_count} MISMATCH
                  </span>
                )}
                <span className="font-mono text-xs font-bold text-emerald-400">
                  {verificationRate}% VERIFIED
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-4">
              <div className="p-3 bg-[#181818] border border-white/10 rounded-none text-center space-y-1">
                <span className="text-[10px] text-[#a3a3a3] uppercase block font-headline font-bold">
                  TOTAL PLAYERS
                </span>
                <p className="font-headline font-extrabold text-white text-lg">
                  {readinessData ? readinessData.total_registered * capInfo.teamSize : totalPlayersCount}
                </p>
              </div>
              <div className="p-3 bg-[#181818] border border-white/10 rounded-none text-center space-y-1">
                <span className="text-[10px] text-[#a3a3a3] uppercase block font-headline font-bold">
                  READY / CHECKED IN
                </span>
                <p className="font-headline font-extrabold text-emerald-400 text-lg">
                  {readinessData ? readinessData.total_checked_in * capInfo.teamSize : readyPlayersCount}
                </p>
              </div>
              <div className="p-3 bg-[#181818] border border-white/10 rounded-none text-center space-y-1">
                <span className="text-[10px] text-[#a3a3a3] uppercase block font-headline font-bold">
                  VERIFICATION RATE
                </span>
                <p className="font-headline font-extrabold text-[#f5c518] text-lg">
                  {verificationRate}%
                </p>
              </div>
            </div>

            {readinessData?.is_ready && (
              <div className="mt-3 p-2.5 rounded-none bg-emerald-950/40 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-mono font-bold">Match Readiness Validated: All participants checked in with matching UIDs & valid slots.</span>
              </div>
            )}

            <p className="text-xs text-[#a3a3a3] font-body mt-3 leading-relaxed">
              Squad rosters and in-game character UIDs are verified against active tournament registrations.
            </p>
          </div>

          <div className="space-y-2 mt-4">
            {selectedTourney?.status === 'Check-in Open' && (
              <button
                onClick={handleAdminLockRoster}
                disabled={isLockingRoster}
                className="w-full py-2.5 min-h-[44px] bg-[#f29a38]/20 hover:bg-[#f29a38]/30 text-[#f29a38] border border-[#f29a38]/40 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{isLockingRoster ? 'Locking Roster...' : 'Lock Match Roster (Close Check-In)'}</span>
              </button>
            )}

            <button
              onClick={() => setShowRosterDrawer(true)}
              className="w-full py-2.5 min-h-[44px] bg-[#181818] hover:bg-white/10 text-[#f5c518] border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                View Complete Roster Drawer ({tournamentCheckins.length > 0 ? tournamentCheckins.length : rosterEntries.length} {tournamentCheckins.length > 0 ? 'Checked In' : 'Registered'})
              </span>
            </button>
          </div>
        </div>

      </div>

      {/* 6. OPERATIONAL TIMELINE, EMERGENCY BROADCAST & INCIDENT LOG */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* OPERATIONAL TIMELINE */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3 shadow-xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <span className="font-headline text-xs font-extrabold text-white uppercase flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#f5c518]" />
              <span>OPERATIONAL TIMELINE</span>
            </span>
            <span className="text-[10px] font-mono text-[#f5c518] uppercase font-bold">Phase Sequence</span>
          </div>

          <div className="space-y-2 text-xs font-body pt-1">
            {timelineStages.map((stage) => (
              <div
                key={stage.id}
                className="flex items-center justify-between p-2.5 rounded-none bg-[#181818] border border-white/10"
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-none ${stage.isComplete ? 'bg-emerald-400' : 'bg-[#a3a3a3]'}`} />
                  <span className="text-[#a3a3a3] font-medium">{stage.name}</span>
                </div>
                <span className={`font-headline font-bold text-[11px] uppercase ${
                  stage.isComplete ? 'text-emerald-400' : 'text-[#a3a3a3]'
                }`}>
                  {stage.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* EMERGENCY BROADCAST */}
        <div className="bg-[#141414] border border-[#f29a38]/40 rounded-none p-5 space-y-3.5 shadow-xl flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="font-headline text-xs font-extrabold text-[#f29a38] uppercase flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#f29a38]" />
                <span>EMERGENCY BROADCAST</span>
              </span>
              <span className="px-2 py-0.5 bg-[#f29a38]/20 text-[#f29a38] rounded-none text-[9px] font-headline font-bold uppercase">
                DB Persisted Alert
              </span>
            </div>

            <p className="text-xs text-[#a3a3a3] font-body leading-relaxed">
              Dispatch urgent alerts directly to registered player notification hubs and record an audit trail entry.
            </p>

            <div className="space-y-2.5 pt-1">
              <input
                type="text"
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="e.g. Room remake in 5 mins due to connection drop..."
                className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#181818] border border-white/10 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f29a38]"
              />
              <button
                onClick={() => setShowBroadcastConfirm(true)}
                disabled={!broadcastMessage.trim() || isBroadcasting}
                className="w-full min-h-[44px] py-2.5 bg-[#f29a38] hover:bg-[#f29a38]/90 text-[#090909] font-headline font-extrabold text-xs uppercase rounded-none transition-all cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isBroadcasting ? 'Dispatching...' : 'Send Emergency Broadcast'}</span>
              </button>
            </div>
          </div>

          {broadcastStatus && (
            <div
              className={`p-3 rounded-none border text-[11px] font-body space-y-1 ${
                broadcastStatus.success
                  ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-950/30 border-red-800/50 text-red-400'
              }`}
            >
              {broadcastStatus.success ? (
                <>
                  <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase">
                    <span>LAST DISPATCH • {broadcastStatus.at}</span>
                    <span>
                      {broadcastStatus.deliveredCount}/{broadcastStatus.targetCount} SENT
                    </span>
                  </div>
                  <p className="text-white/90 truncate">&ldquo;{broadcastStatus.message}&rdquo;</p>
                  {broadcastStatus.notificationError && (
                    <p className="text-[#f29a38] text-[10px]">
                      Notification warning: {broadcastStatus.notificationError}
                    </p>
                  )}
                </>
              ) : (
                <p>Dispatch error ({broadcastStatus.at}): {broadcastStatus.error}</p>
              )}
            </div>
          )}
        </div>

        {/* INCIDENT / AUDIT LOG & HOST NOTES */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3.5 shadow-xl flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="font-headline text-xs font-extrabold text-white uppercase flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#f5c518]" />
                <span>INCIDENTS & AUDIT FEED</span>
              </span>
              <span className="text-[10px] font-mono text-[#a3a3a3]">
                {liveIncidents.length} Incidents • {auditEntries.length} Events
              </span>
            </div>

            {liveIncidents.length > 0 && (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {liveIncidents.map((inc) => {
                  const isOpen = String(inc.status || '').toLowerCase() === 'open'
                  return (
                    <div
                      key={inc.id}
                      className="p-2.5 bg-[#181818] border border-[#f29a38]/30 rounded-none space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-headline font-bold text-[#f29a38] uppercase text-[10px] truncate">
                          {inc.incident_type || 'MATCH INCIDENT'} • {inc.team_name || inc.reporter_name || 'Participant'}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-none text-[9px] font-mono uppercase border ${
                            isOpen
                              ? 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/40'
                              : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          }`}
                        >
                          {inc.status || 'OPEN'}
                        </span>
                      </div>
                      <p className="text-[11px] text-white font-body leading-snug">
                        {inc.description || inc.details || 'Reported from lobby.'}
                      </p>
                      {isOpen && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={resolvingIncidentId === inc.id}
                            onClick={() => handleResolveIncident(inc.id, 'RESOLVE')}
                            className="flex-1 min-h-[44px] sm:min-h-[32px] py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/40 rounded-none text-[10px] font-headline font-bold uppercase cursor-pointer disabled:opacity-50"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            disabled={resolvingIncidentId === inc.id}
                            onClick={() => handleResolveIncident(inc.id, 'DISMISS')}
                            className="flex-1 min-h-[44px] sm:min-h-[32px] py-1 bg-[#141414] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-[10px] font-headline font-bold uppercase cursor-pointer disabled:opacity-50"
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1 font-body text-xs pr-1">
              {auditEntries.length === 0 ? (
                <div className="p-3 bg-[#181818] border border-dashed border-white/10 rounded-none text-center text-[11px] text-[#a3a3a3]">
                  {telemetryPersisted
                    ? 'No operational audit events or reported incidents for this tournament yet.'
                    : 'No local events recorded yet (database audit feed unavailable).'}
                </div>
              ) : (
                auditEntries.map((log) => (
                  <div key={log.id} className="p-2 bg-[#181818] border border-white/10 rounded-none flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] text-[#a3a3a3] shrink-0">{log.time}</span>
                      <span className={`text-[11px] truncate ${log.type === 'warning' ? 'text-[#f29a38] font-bold' : 'text-white'}`}>
                        {log.event}
                      </span>
                    </div>
                    {log.matchLabel && (
                      <span className="font-mono text-[9px] text-[#f5c518] shrink-0 border border-[#f5c518]/30 px-1.5 py-0.5">
                        {log.matchLabel}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Host Notes Scratchpad */}
          <div className="pt-2 border-t border-white/10 space-y-1.5">
            <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
              Host Notes (Private)
            </span>
            <input
              type="text"
              value={adminNotes}
              onChange={handleHostNotesChange}
              placeholder="Private host operational notes..."
              className="w-full min-h-[44px] px-3 py-2 bg-[#181818] border border-white/10 rounded-none text-xs text-white focus:outline-none focus:border-[#f5c518]"
            />
          </div>
        </div>

      </div>

      {/* 7. RESULTS HANDOFF CTA */}
      <div className="p-5 sm:p-6 bg-[#141414] border border-[#f5c518]/30 rounded-none shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-headline text-sm sm:text-base font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
            <Award className="w-4 h-4 text-[#f5c518]" />
            <span>RESULTS HANDOFF</span>
          </h3>
          <p className="text-xs text-[#a3a3a3] font-body">
            Match operations are complete. Submit verified match data to the Results console.
          </p>
        </div>

        {setActiveTab && (
          <button
            onClick={() => setActiveTab('results', selectedTourney?.id)}
            className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <span>OPEN RESULTS CONSOLE</span>
            <ArrowRight className="w-4 h-4 text-[#090909]" />
          </button>
        )}
      </div>

      {/* MODAL 1: END MATCH CONFIRMATION */}
      {showEndMatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-none bg-red-950/60 border border-red-500/30 flex items-center justify-center">
                <Square className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-base uppercase text-white">
                  END LIVE MATCH?
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">This concludes real-time room operations.</p>
              </div>
            </div>

            <p className="text-xs text-[#a3a3a3] font-body leading-relaxed">
              Are you sure you want to end match <span className="font-bold text-white font-headline">&ldquo;{selectedMatch ? `Match ${selectedMatch.match_number} (${selectedMatch.round_name})` : (selectedTourney?.title || 'Tournament Match')}&rdquo;</span> for <span className="font-bold text-white">{selectedTourney?.title}</span>? This will close live room operations and transition tournament status to <span className="text-[#f5c518] font-bold">&ldquo;Results Pending&rdquo;</span> for score entry and verification.
            </p>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowEndMatchModal(false)}
                disabled={isStatusUpdating}
                className="flex-1 min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmEndMatch}
                disabled={isStatusUpdating}
                className="flex-1 min-h-[44px] py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer shadow-lg shadow-red-600/30 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isStatusUpdating ? (
                  <>
                    <MiniMJLoader className="w-3.5 h-3.5" variant="white" label="Ending Match" />
                    <span>Ending Match...</span>
                  </>
                ) : (
                  <span>Confirm End Match</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: EMERGENCY BROADCAST CONFIRMATION */}
      {showBroadcastConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-[#f29a38]">
              <div className="w-10 h-10 rounded-none bg-[#f29a38]/10 border border-[#f29a38]/30 flex items-center justify-center">
                <Radio className="w-5 h-5 text-[#f29a38]" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-base uppercase text-white">
                  CONFIRM EMERGENCY BROADCAST
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">
                  Persists an audit event and dispatches notifications to registered captains.
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-[#181818] border border-white/10 rounded-none text-xs text-white font-body">
              &ldquo;{broadcastMessage}&rdquo;
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowBroadcastConfirm(false)}
                disabled={isBroadcasting}
                className="flex-1 min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleSendBroadcast}
                disabled={isBroadcasting}
                className="flex-1 min-h-[44px] py-2.5 bg-[#f29a38] hover:bg-[#f29a38]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isBroadcasting ? (
                  <>
                    <MiniMJLoader className="w-3.5 h-3.5" variant="dark" label="Sending Broadcast" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <span>Send Broadcast</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER: ROSTER METADATA INSPECTOR */}
      {showRosterDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-end animate-fadeIn"
          onClick={() => setShowRosterDrawer(false)}
        >
          <div
            className="w-full max-w-md bg-[#141414] border-l border-white/10 h-full p-6 space-y-5 overflow-y-auto shadow-2xl flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <span className="font-mono text-xs font-bold text-[#f5c518] block">ACTIVE MATCH ROSTER</span>
                  <h3 className="font-headline text-lg font-extrabold text-white uppercase">{selectedTourney?.title}</h3>
                </div>
                <button
                  onClick={() => setShowRosterDrawer(false)}
                  className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-none bg-[#181818] border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-1">
                {tournamentCheckins && tournamentCheckins.length > 0 ? (
                  tournamentCheckins.map((chk) => (
                    <div key={`chk-${chk.id}`} className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-2 text-xs font-body">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-black text-[#f5c518] px-1.5 py-0.5 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30">
                            {chk.lobby_slot ? `SLOT #${chk.lobby_slot}` : 'NO SLOT'}
                          </span>
                          <span className="font-headline font-bold text-white text-sm truncate max-w-[150px]">
                            {chk.team_name}
                          </span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-none text-[9px] font-headline font-bold uppercase border ${
                          chk.uid_match_status === 'UID_MATCH' || chk.uid_match_status === 'ADMIN_VERIFIED'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                            : chk.uid_match_status === 'UID_MISMATCH'
                            ? 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/40 animate-pulse'
                            : 'bg-red-950/40 text-red-400 border-red-500/40'
                        }`}>
                          {chk.uid_match_status === 'UID_MATCH' ? 'UID MATCHED' : chk.uid_match_status === 'ADMIN_VERIFIED' ? 'ADMIN APPROVED' : chk.uid_match_status}
                        </span>
                      </div>

                      <div className="text-[#a3a3a3] text-[11px] space-y-0.5">
                        <div className="flex justify-between">
                          <span>Captain: <strong className="text-white">{chk.captain_name}</strong></span>
                          <span>Status: <strong className="text-[#f5c518] font-mono">{chk.status}</strong></span>
                        </div>
                        <div className="flex justify-between font-mono text-[10px]">
                          <span>Check-in UID: <strong className="text-[#f5c518]">{chk.checkin_uid}</strong></span>
                          <span>Registered UID: <strong className="text-white/80">{chk.registered_uid}</strong></span>
                        </div>
                      </div>

                      {chk.uid_match_status === 'UID_MISMATCH' && (
                        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                          <span className="text-[10px] text-[#f29a38]">UID discrepancy detected:</span>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handleAdminVerifyUid(chk.id, 'APPROVE')}
                              className="px-2.5 min-h-[44px] sm:min-h-[32px] py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/40 rounded-none text-[10px] font-headline font-bold uppercase transition-colors cursor-pointer"
                            >
                              Approve UID
                            </button>
                            <button
                              onClick={() => handleAdminVerifyUid(chk.id, 'REJECT')}
                              className="px-2.5 min-h-[44px] sm:min-h-[32px] py-1 bg-red-950/40 hover:bg-red-900/50 text-red-400 border border-red-800 rounded-none text-[10px] font-headline font-bold uppercase transition-colors cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                ) : rosterEntries.length > 0 ? (
                  rosterEntries.map((team, idx) => (
                    <div key={`roster-item-${team.id || idx}`} className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1 text-xs font-body">
                      <div className="flex justify-between items-center">
                        <span className="font-headline font-bold text-white text-sm">#{idx + 1} {team.name}</span>
                        <span className="px-2 py-0.5 rounded-none text-[9px] font-headline font-bold bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 uppercase">
                          {team.status}
                        </span>
                      </div>
                      <div className="text-[#a3a3a3] text-[11px] flex justify-between">
                        <span>Captain: <strong className="text-white">{team.captain}</strong></span>
                        <span>UID: <strong className="text-[#f5c518] font-mono">{team.freeFireUid}</strong></span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="p-6 bg-[#181818] border border-dashed border-white/15 rounded-none text-center space-y-2">
                    <Users className="w-7 h-7 text-[#a3a3a3] mx-auto opacity-60" />
                    <p className="font-headline font-bold text-sm text-white uppercase">
                      No Verified Squads Registered
                    </p>
                    <p className="text-xs text-[#a3a3a3] font-body">
                      Confirmed registrations and player check-ins will appear here when participants join this tournament.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={() => setShowRosterDrawer(false)}
              className="w-full min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
            >
              Close Roster Drawer
            </button>
          </div>
        </div>
      )}

      {/* MODAL 3: MATCH SCHEDULE MODAL (N2.5) */}
      <MatchScheduleModal
        isOpen={showScheduleModal}
        onClose={() => setShowScheduleModal(false)}
        tournament={selectedTourney}
        onScheduleSaved={async () => {
          if (selectedTourneyId) {
            await loadMatches(selectedTourneyId)
          }
          showSuccess('Match schedule updated and reloaded!', 'Schedule Saved')
        }}
      />

    </div>
  )
}
