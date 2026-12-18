import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Award,
  Trophy,
  CheckCircle2,
  AlertTriangle,
  Download,
  Eye,
  Save,
  ShieldCheck,
  Flag,
  CreditCard,
  Crown,
  Zap,
  Users,
  Clock,
  Search,
  X,
  Lock,
  Unlock,
  AlertCircle,
  ArrowRight,
  Layers,
  Activity,
  Swords,
  MapPin,
  Check,
  ExternalLink,
} from 'lucide-react'
import { MiniMJLoader } from '../../AuthLoader'
import { useToast } from '../../../contexts/ToastContext'
import { useAuth } from '../../../contexts/AuthContext'
import { useTournaments } from '../../../contexts/TournamentContext'
import { isSupabaseConfigured } from '../../../lib/supabase'
import { finalizeTournamentResults } from '../../../services/payoutService'
import {
  getTournamentCheckins,
  fetchTournamentActiveRegistrations,
  fetchMatchOperationsFeed,
  recordMatchAuditEvent,
} from '../../../services/matchCheckinService'
import { fetchTournamentMatches } from '../../../services/matchSchedulingService'
import {
  calculateAndFinalizeScores,
  fetchTournamentScorecards,
  fetchTournamentSlotResults,
  resolveScorecardEvidenceUrl,
  subscribeToScorecardUpdates,
  subscribeToSlotResultsUpdates,
} from '../../../services/matchScoringService'
import {
  extractPlacementPrizes,
  extractPerKillAmount,
  extractWinnerPrizeAmount,
  isWinnerTakesAllTournament,
  isPerKillTournament,
  isPlacementPlusKillTournament,
} from '../../../utils/tournamentPrizeUtils'
import LoadingButton from '../../common/LoadingButton'

// Standard Esports Placement Points Table (Free Fire India standard)
const STANDARD_PLACEMENT_PTS = {
  1: 12, // Booyah / 1st Place
  2: 9,  // 2nd Place
  3: 8,  // 3rd Place
  4: 7,  // 4th Place
  5: 6,  // 5th Place
  6: 5,  // 6th Place
  7: 4,  // 7th Place
  8: 3,  // 8th Place
  9: 2,  // 9th Place
  10: 1, // 10th Place
}

function buildRoundTeamsList({
  tournament,
  selectedMatch,
  matchesCount,
  checkins = [],
  registrations = [],
  scorecards = [],
  slotResults = [],
}) {
  if (!tournament) return []

  const rawTeams = tournament.teamsList || tournament.teams_list || []

  const matchesScopeFilter = (row) => {
    if (!selectedMatch) return true
    if (row?.match_id) return String(row.match_id) === String(selectedMatch.id)
    return matchesCount <= 1 || Number(selectedMatch.match_number) === 1
  }

  const roundScorecards = (Array.isArray(scorecards) ? scorecards : []).filter(matchesScopeFilter)
  const roundSlotResults = (Array.isArray(slotResults) ? slotResults : []).filter(matchesScopeFilter)

  const findScorecard = ({ registrationId, lobbySlot, userId, teamName }) => {
    return roundScorecards.find((sc) => {
      if (registrationId && sc.registration_id && String(sc.registration_id) === String(registrationId)) return true
      if (lobbySlot && sc.lobby_slot && Number(sc.lobby_slot) === Number(lobbySlot)) return true
      if (userId && sc.submitted_by && String(sc.submitted_by) === String(userId)) return true
      if (teamName && sc.team_name && sc.team_name.toLowerCase() === teamName.toLowerCase()) return true
      return false
    }) || null
  }

  const findSlotResult = ({ registrationId, lobbySlot, teamName }) => {
    return roundSlotResults.find((sr) => {
      if (registrationId && sr.registration_id && String(sr.registration_id) === String(registrationId)) return true
      if (lobbySlot && sr.lobby_slot && Number(sr.lobby_slot) === Number(lobbySlot)) return true
      if (teamName && sr.team_name && sr.team_name.toLowerCase() === teamName.toLowerCase()) return true
      return false
    }) || null
  }

  const findRawTeam = ({ registrationId, lobbySlot, teamName }) => {
    if (!Array.isArray(rawTeams)) return null
    return rawTeams.find((r) => {
      if (registrationId && r.id && String(r.id) === String(registrationId)) return true
      if (lobbySlot && (r.lobby_slot || r.lobbySlot) && Number(r.lobby_slot || r.lobbySlot) === Number(lobbySlot)) return true
      const rawName = r.name || r.teamName || r.team_name || ''
      if (teamName && rawName && rawName.toLowerCase() === teamName.toLowerCase()) return true
      return false
    }) || null
  }

  let mapped = []

  if (Array.isArray(checkins) && checkins.length > 0) {
    mapped = checkins.map((chk, idx) => {
      const lobbySlot = chk.lobby_slot || idx + 1
      const teamName = chk.team_name || `Checked-in Team #${lobbySlot}`
      const existing = findRawTeam({ registrationId: chk.registration_id, lobbySlot, teamName })
      const slotRes = findSlotResult({ registrationId: chk.registration_id, lobbySlot, teamName })
      const sc = findScorecard({ registrationId: chk.registration_id, lobbySlot, userId: chk.user_id, teamName })

      const placement = Number(slotRes?.placement ?? existing?.placement ?? lobbySlot)
      const placementPoints = Number(
        slotRes?.placement_points ?? existing?.placementPoints ?? (STANDARD_PLACEMENT_PTS[placement] || 0)
      )
      const kills = Number(slotRes?.kills ?? existing?.kills ?? 0)
      const bonus = Number(slotRes?.bonus_points ?? existing?.bonus ?? 0)
      const points = Number(slotRes?.total_points ?? existing?.points ?? (kills + placementPoints + bonus))

      return {
        id: chk.registration_id || `slot-${lobbySlot}`,
        registrationId: chk.registration_id || null,
        userId: chk.user_id || existing?.userId || null,
        lobbySlot,
        name: teamName,
        captain: chk.captain_name || existing?.captain || 'Captain',
        freeFireUid: chk.checkin_uid || chk.registered_uid || existing?.freeFireUid || 'Unavailable',
        kills,
        placement,
        placementPoints,
        bonus,
        points,
        status: slotRes ? 'VERIFIED' : (chk.status === 'VERIFIED' ? 'VERIFIED' : (existing?.status || 'PENDING')),
        flagReason: existing?.flagReason || '',
        scorecard: sc,
        screenshotUrl: sc?.screenshot_url || existing?.screenshotUrl || null,
        storagePath: sc?.storage_path || null,
      }
    })
  } else if (Array.isArray(registrations) && registrations.length > 0) {
    mapped = registrations.map((reg, idx) => {
      const lobbySlot = idx + 1
      const teamName = reg.team_name || 'Unnamed Squad'
      const existing = findRawTeam({ registrationId: reg.id, lobbySlot, teamName })
      const slotRes = findSlotResult({ registrationId: reg.id, lobbySlot, teamName })
      const sc = findScorecard({ registrationId: reg.id, lobbySlot, userId: reg.user_id, teamName })

      const placement = Number(slotRes?.placement ?? existing?.placement ?? lobbySlot)
      const placementPoints = Number(
        slotRes?.placement_points ?? existing?.placementPoints ?? (STANDARD_PLACEMENT_PTS[placement] || 0)
      )
      const kills = Number(slotRes?.kills ?? existing?.kills ?? 0)
      const bonus = Number(slotRes?.bonus_points ?? existing?.bonus ?? 0)
      const points = Number(slotRes?.total_points ?? existing?.points ?? (kills + placementPoints + bonus))

      return {
        id: reg.id || `reg-${lobbySlot}`,
        registrationId: reg.id || null,
        userId: reg.user_id || existing?.userId || null,
        lobbySlot,
        name: teamName,
        captain: reg.captain_name || 'Captain',
        freeFireUid: reg.free_fire_uid || 'Unavailable',
        kills,
        placement,
        placementPoints,
        bonus,
        points,
        status: slotRes ? 'VERIFIED' : (existing?.status || 'PENDING'),
        flagReason: existing?.flagReason || '',
        scorecard: sc,
        screenshotUrl: sc?.screenshot_url || existing?.screenshotUrl || null,
        storagePath: sc?.storage_path || null,
      }
    })
  } else if (Array.isArray(rawTeams) && rawTeams.length > 0) {
    mapped = rawTeams.map((t, idx) => {
      const lobbySlot = t.lobby_slot || t.lobbySlot || idx + 1
      const teamName = t.name || t.teamName || t.team_name || 'Unnamed Squad'
      const slotRes = findSlotResult({ registrationId: t.id, lobbySlot, teamName })
      const sc = findScorecard({ registrationId: t.id, lobbySlot, userId: t.userId, teamName })

      const placement = Number(slotRes?.placement ?? t.placement ?? lobbySlot)
      const placementPoints = Number(
        slotRes?.placement_points ?? t.placementPoints ?? (STANDARD_PLACEMENT_PTS[placement] || 0)
      )
      const kills = Number(slotRes?.kills ?? t.kills ?? 0)
      const bonus = Number(slotRes?.bonus_points ?? t.bonus ?? 0)
      const points = Number(slotRes?.total_points ?? t.points ?? (kills + placementPoints + bonus))

      return {
        id: t.id || `team-${idx + 1}`,
        registrationId: t.id || null,
        userId: t.userId || null,
        lobbySlot,
        name: teamName,
        captain: t.captain || t.captainName || t.captain_name || 'Captain',
        freeFireUid: t.freeFireUid || t.captain_uid || t.free_fire_uid || 'Unavailable',
        kills,
        placement,
        placementPoints,
        bonus,
        points,
        status: slotRes ? 'VERIFIED' : (t.verificationStatus || t.status || 'PENDING'),
        flagReason: t.flagReason || '',
        scorecard: sc,
        screenshotUrl: sc?.screenshot_url || t.screenshotUrl || null,
        storagePath: sc?.storage_path || null,
      }
    })
  } else if (roundSlotResults.length > 0) {
    mapped = roundSlotResults.map((sr, idx) => {
      const lobbySlot = sr.lobby_slot || idx + 1
      const sc = findScorecard({ registrationId: sr.registration_id, lobbySlot, teamName: sr.team_name })
      return {
        id: sr.registration_id || sr.id || `sr-${lobbySlot}`,
        registrationId: sr.registration_id || null,
        userId: null,
        lobbySlot,
        name: sr.team_name || 'Verified Squad',
        captain: sr.captain_name || 'Captain',
        freeFireUid: 'Verified Slot',
        kills: Number(sr.kills || 0),
        placement: Number(sr.placement || lobbySlot),
        placementPoints: Number(sr.placement_points ?? (STANDARD_PLACEMENT_PTS[sr.placement] || 0)),
        bonus: Number(sr.bonus_points || 0),
        points: Number(sr.total_points || 0),
        status: 'VERIFIED',
        flagReason: '',
        scorecard: sc,
        screenshotUrl: sc?.screenshot_url || null,
        storagePath: sc?.storage_path || null,
      }
    })
  } else if (roundScorecards.length > 0) {
    mapped = roundScorecards.map((sc, idx) => {
      const lobbySlot = sc.lobby_slot || idx + 1
      return {
        id: sc.registration_id || sc.id || `sc-${lobbySlot}`,
        registrationId: sc.registration_id || null,
        userId: sc.submitted_by || null,
        lobbySlot,
        name: `Lobby Slot #${lobbySlot}`,
        captain: 'Submitted Captain',
        freeFireUid: 'Submitted Scorecard',
        kills: 0,
        placement: Number(sc.reported_placement || lobbySlot),
        placementPoints: STANDARD_PLACEMENT_PTS[Number(sc.reported_placement || lobbySlot)] || 0,
        bonus: 0,
        points: STANDARD_PLACEMENT_PTS[Number(sc.reported_placement || lobbySlot)] || 0,
        status: 'PENDING',
        flagReason: '',
        scorecard: sc,
        screenshotUrl: sc.screenshot_url || null,
        storagePath: sc.storage_path || null,
      }
    })
  }

  return mapped.sort((a, b) => (b.points !== a.points ? b.points - a.points : b.kills - a.kills))
}

function sanitizeTeamForPublicPersistence(team) {
  const sanitized = { ...team }
  delete sanitized.flagReason
  delete sanitized.internalNotes
  delete sanitized.adminAudit
  delete sanitized.scorecard
  return sanitized
}

export default function MatchResultsWorkspaceView({
  tournaments = [],
  updateTournamentScores,
  updateTournamentStatus,
  editTournament,
  setActiveTab,
  initialTournamentId,
  scopedTournamentMode = false,
  hideFinanceHandoff = false,
}) {
  const { showSuccess, showError } = useToast()
  const { user } = useAuth()
  const { fetchTournaments } = useTournaments()

  // Selected tournament state
  const [selectedTourneyIdState, setSelectedTourneyIdState] = useState(initialTournamentId || tournaments[0]?.id || '')
  const [prevInitialTournamentId, setPrevInitialTournamentId] = useState(initialTournamentId)
  if (initialTournamentId && initialTournamentId !== prevInitialTournamentId) {
    setPrevInitialTournamentId(initialTournamentId)
    setSelectedTourneyIdState(initialTournamentId)
  }

  const selectedTournament = tournaments.find((t) => String(t.id) === String(selectedTourneyIdState)) || tournaments[0]
  const selectedTourneyId = selectedTournament?.id || ''
  const setSelectedTourneyId = useCallback((id) => {
    setSelectedTourneyIdState(id)
  }, [])

  // Multi-Round Matches State
  const [matches, setMatches] = useState([])
  const [isMatchesLoading, setIsMatchesLoading] = useState(false)
  const [selectedMatchId, setSelectedMatchId] = useState(null)

  const selectedMatch = useMemo(() => {
    if (!matches || matches.length === 0) return null
    if (selectedMatchId) {
      const found = matches.find((m) => String(m.id) === String(selectedMatchId))
      if (found) return found
    }
    return matches[0] || null
  }, [matches, selectedMatchId])

  // Filter & Search
  const [statusFilter, setStatusFilter] = useState('ALL') // 'ALL' | 'PENDING' | 'REVIEW' | 'FINALIZED'
  const [searchQuery, setSearchQuery] = useState('')
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState('SCORE_ENTRY') // 'SCORE_ENTRY' | 'PROVISIONAL_STANDINGS'

  // Live Verification Sources & Scores State
  const [tournamentCheckins, setTournamentCheckins] = useState([])
  const [activeRegistrations, setActiveRegistrations] = useState([])
  const [scorecards, setScorecards] = useState([])
  const [slotResults, setSlotResults] = useState([])
  const [teams, setTeams] = useState([])
  const [isSaving, setIsSaving] = useState(false)
  const [isFinalizing, setIsFinalizing] = useState(false)
  const [correctionUnlockMap, setCorrectionUnlockMap] = useState({})
  const isUnlockedForCorrection = Boolean(correctionUnlockMap[selectedTourneyId])
  const setIsUnlockedForCorrection = useCallback(
    (val) => {
      if (selectedTourneyId) {
        setCorrectionUnlockMap((prev) => ({
          ...prev,
          [selectedTourneyId]: typeof val === 'function' ? val(Boolean(prev[selectedTourneyId])) : Boolean(val),
        }))
      }
    },
    [selectedTourneyId]
  )

  // Modals & Inspection States
  const [showFinalizeModal, setShowFinalizeModal] = useState(false)
  const [flagTargetTeam, setFlagTargetTeam] = useState(null)
  const [flagReason, setFlagReason] = useState('')
  const [viewEvidenceTeam, setViewEvidenceTeam] = useState(null)
  const [evidencePreviewUrl, setEvidencePreviewUrl] = useState(null)
  const [isLoadingEvidence, setIsLoadingEvidence] = useState(false)

  // Persisted + Local Results Audit Log
  const [persistedAuditLogs, setPersistedAuditLogs] = useState([])
  const [localAuditEvents, setLocalAuditEvents] = useState([])

  const adminName = user?.user_metadata?.username || user?.email?.split('@')[0] || 'Admin'

  // Load workspace data (scheduled rounds, check-ins, registrations, scorecards, slot results, audit logs)
  const loadWorkspaceData = useCallback(
    async (tourneyObj, activeMatchIdOverride = null) => {
      if (!tourneyObj?.id) {
        setMatches([])
        setTournamentCheckins([])
        setActiveRegistrations([])
        setScorecards([])
        setSlotResults([])
        setPersistedAuditLogs([])
        setTeams([])
        return
      }

      setIsMatchesLoading(true)
      try {
        const [matchList, checkins, registrations, scList, srList, opsFeed] = await Promise.all([
          fetchTournamentMatches(tourneyObj.id),
          getTournamentCheckins(tourneyObj.id),
          fetchTournamentActiveRegistrations(tourneyObj.id),
          fetchTournamentScorecards(tourneyObj.id),
          fetchTournamentSlotResults(tourneyObj.id),
          fetchMatchOperationsFeed(tourneyObj.id),
        ])

        const normalizedMatches = Array.isArray(matchList) ? matchList : []
        setMatches(normalizedMatches)

        const resolvedMatchId =
          activeMatchIdOverride && normalizedMatches.some((m) => String(m.id) === String(activeMatchIdOverride))
            ? activeMatchIdOverride
            : selectedMatchId && normalizedMatches.some((m) => String(m.id) === String(selectedMatchId))
            ? selectedMatchId
            : normalizedMatches[0]?.id || null

        if (resolvedMatchId !== selectedMatchId) {
          setSelectedMatchId(resolvedMatchId)
        }

        const resolvedMatch = normalizedMatches.find((m) => String(m.id) === String(resolvedMatchId)) || null

        setTournamentCheckins(Array.isArray(checkins) ? checkins : [])
        setActiveRegistrations(Array.isArray(registrations) ? registrations : [])
        setScorecards(Array.isArray(scList) ? scList : [])
        setSlotResults(Array.isArray(srList) ? srList : [])
        setPersistedAuditLogs(Array.isArray(opsFeed?.auditLogs) ? opsFeed.auditLogs : [])

        setTeams(
          buildRoundTeamsList({
            tournament: tourneyObj,
            selectedMatch: resolvedMatch,
            matchesCount: normalizedMatches.length,
            checkins,
            registrations,
            scorecards: scList,
            slotResults: srList,
          })
        )
      } catch (err) {
        console.warn('[MatchResultsWorkspaceView] loadWorkspaceData notice:', err)
      } finally {
        setIsMatchesLoading(false)
      }
    },
    [selectedMatchId]
  )

  useEffect(() => {
    let cancelled = false
    if (!selectedTournament?.id) return undefined

    Promise.resolve().then(() => {
      if (!cancelled) {
        loadWorkspaceData(selectedTournament)
      }
    })

    const unsubScorecards = subscribeToScorecardUpdates(selectedTournament.id, () => {
      loadWorkspaceData(selectedTournament)
    })
    const unsubResults = subscribeToSlotResultsUpdates(selectedTournament.id, () => {
      loadWorkspaceData(selectedTournament)
    })

    return () => {
      cancelled = true
      if (typeof unsubScorecards === 'function') unsubScorecards()
      if (typeof unsubResults === 'function') unsubResults()
    }
  }, [selectedTournament, loadWorkspaceData])

  const handleSelectRound = (match) => {
    setSelectedMatchId(match.id)
    setTeams(
      buildRoundTeamsList({
        tournament: selectedTournament,
        selectedMatch: match,
        matchesCount: matches.length,
        checkins: tournamentCheckins,
        registrations: activeRegistrations,
        scorecards,
        slotResults,
      })
    )
    showSuccess(`Switched scorecard view to M${match.match_number} (${match.round_name}).`, 'Round Selected')
  }

  const handleOpenEvidenceModal = async (team) => {
    setViewEvidenceTeam(team)
    setEvidencePreviewUrl(null)
    if (!team?.scorecard && !team?.screenshotUrl && !team?.storagePath) return
    setIsLoadingEvidence(true)
    try {
      const url = await resolveScorecardEvidenceUrl(
        team.scorecard || { screenshot_url: team.screenshotUrl, storage_path: team.storagePath }
      )
      setEvidencePreviewUrl(url)
    } catch (err) {
      console.warn('[handleOpenEvidenceModal notice]:', err)
    } finally {
      setIsLoadingEvidence(false)
    }
  }

  const handleApplyReportedScorecard = (team) => {
    if (!team?.scorecard) return
    const repKills = Math.min(100, Math.max(0, Number(team.scorecard.reported_kills || 0)))
    const repPlacement = Math.max(1, Number(team.scorecard.reported_placement || team.placement || 1))
    const repPlacementPts = STANDARD_PLACEMENT_PTS[repPlacement] || 0

    setTeams((prev) => {
      const updated = prev.map((item) => {
        if (item.id !== team.id) return item
        const bonus = Number(item.bonus || 0)
        return {
          ...item,
          kills: repKills,
          placement: repPlacement,
          placementPoints: repPlacementPts,
          points: repKills + repPlacementPts + bonus,
          status: 'VERIFIED',
          flagReason: '',
        }
      })
      return updated.sort((a, b) => (b.points !== a.points ? b.points - a.points : b.kills - a.kills))
    })

    showSuccess(
      `Applied reported stats (${repKills} kills, #${repPlacement} placement) for ${team.name}.`,
      'Evidence Applied'
    )
    setViewEvidenceTeam(null)
  }

  // Authoritative Team Winnings Calculator per tournament prize rules
  const calculateTeamWinnings = (team, rankIndex, tournament) => {
    if (!tournament || !team) return 0

    const kills = Math.max(0, Number(team.kills || 0))

    // 1. Winner Takes All
    if (isWinnerTakesAllTournament(tournament)) {
      if (rankIndex === 0) {
        return extractWinnerPrizeAmount(tournament)
      }
      return 0
    }

    const perKillAmount = extractPerKillAmount(tournament)
    const placementPrizes = extractPlacementPrizes(tournament)

    let placementReward = 0
    if (rankIndex === 0) placementReward = Number(placementPrizes.first || 0)
    else if (rankIndex === 1) placementReward = Number(placementPrizes.second || 0)
    else if (rankIndex === 2) placementReward = Number(placementPrizes.third || 0)
    else if (rankIndex === 3) placementReward = Number(placementPrizes.fourth || 0)
    else if (rankIndex === 4) placementReward = Number(placementPrizes.fifth || 0)

    // 2. Per-Kill Only
    if (isPerKillTournament(tournament)) {
      return kills * perKillAmount
    }

    // 3. Placement + Per Kill or Hybrid
    if (isPlacementPlusKillTournament(tournament) || perKillAmount > 0) {
      return placementReward + (kills * perKillAmount)
    }

    // 4. Placement Only
    return placementReward
  }

  // Automatic Calculation Handler: Total Points = Placement Points + Kills + Bonus (with strict validation)
  const handleScoreChange = (teamId, field, value) => {
    const cleanVal = String(value).replace(/[^0-9]/g, '')
    let num = Math.max(0, parseInt(cleanVal, 10) || 0)
    if (field === 'kills') num = Math.min(num, 100)
    if (field === 'placementPoints') num = Math.min(num, 100)
    if (field === 'bonus') num = Math.min(num, 10000)

    setTeams((prev) => {
      const updated = prev.map((item) => {
        if (item.id !== teamId) return item

        const updatedTeam = { ...item, [field]: num }
        const kills = field === 'kills' ? num : Number(updatedTeam.kills || 0)
        const placementPts = field === 'placementPoints' ? num : Number(updatedTeam.placementPoints || 0)
        const bonus = field === 'bonus' ? num : Number(updatedTeam.bonus || 0)

        // Exact formula: Total Points = Placement Points + Kills + Bonus Points
        updatedTeam.points = kills + placementPts + bonus
        return updatedTeam
      })

      // Re-sort in real time: points desc, then kills desc
      return updated.sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points
        return b.kills - a.kills
      })
    })
  }

  // Save Draft Score Changes
  const handleSaveDraft = async () => {
    if (!selectedTournament || isSaving) return
    setIsSaving(true)
    try {
      if (updateTournamentScores) {
        // Priority 4: Sanitize teams list for public database persistence (strip internal dispute notes)
        const sanitizedTeams = teams.map(sanitizeTeamForPublicPersistence)
        await updateTournamentScores(selectedTournament.id, sanitizedTeams)
      }
      showSuccess(`Draft match scores saved for "${selectedTournament.title}".`, 'Scores Saved')
      addAuditEvent(`Draft scores updated by ${adminName}`)
    } catch (err) {
      showError(err?.message || 'Failed to save scores', 'Save Error')
    } finally {
      setIsSaving(false)
    }
  }

  // Verification Handlers
  const handleVerifyTeam = (teamId) => {
    setTeams((prev) =>
      prev.map((t) => (t.id === teamId ? { ...t, status: 'VERIFIED', flagReason: '' } : t))
    )
    showSuccess('Team result marked as VERIFIED.', 'Verified')
    addAuditEvent(`Team ${teamId} result marked VERIFIED by ${adminName}`)
  }

  const handleMarkAllVerified = () => {
    setTeams((prev) =>
      prev.map((t) => ({ ...t, status: 'VERIFIED', flagReason: '' }))
    )
    showSuccess('All participating squad results marked as VERIFIED.', 'Batch Verification')
    addAuditEvent(`All team scores marked VERIFIED by ${adminName}`)
  }

  const handleOpenFlagModal = (team) => {
    setFlagTargetTeam(team)
    setFlagReason(team.flagReason || '')
  }

  const handleConfirmFlag = () => {
    if (!flagTargetTeam) return
    if (!flagReason.trim()) {
      showError('Please provide a reason for flagging this result.', 'Flagging Notice')
      return
    }

    setTeams((prev) =>
      prev.map((t) =>
        t.id === flagTargetTeam.id
          ? { ...t, status: 'FLAGGED', flagReason: flagReason.trim() }
          : t
      )
    )
    showSuccess(`Result for ${flagTargetTeam.name} flagged with reason: "${flagReason.trim()}".`, 'Result Flagged')
    addAuditEvent(`Team ${flagTargetTeam.name} FLAGGED by ${adminName}: "${flagReason.trim()}"`, 'warning')
    setFlagTargetTeam(null)
    setFlagReason('')
  }


  // Finalize Results Handler (Authoritative PostgreSQL RPC with Idempotency & Prize Ceiling)
  const handleFinalizeResults = async () => {
    if (!selectedTournament || isFinalizing) return
    setIsFinalizing(true)
    try {
      // Calculate final ranks and winnings for all teams
      const finalTeams = teams.map((team, idx) => {
        const winnings = calculateTeamWinnings(team, idx, selectedTournament)
        return {
          ...team,
          rank: idx + 1,
          winnings,
          status: 'VERIFIED',
        }
      })

      const winner = finalTeams[0]

      // Sanitize teams list for public database persistence (strip internal dispute notes)
      const sanitizedTeams = finalTeams.map(sanitizeTeamForPublicPersistence)

      // Construct verified payout queue proposals for winning teams
      const payoutProposals = finalTeams
        .filter((t) => Number(t.winnings) > 0)
        .map((t) => {
          const rawKey = `payout_${selectedTournament.id}_rank_${t.rank}_${t.id || t.name}`
          const safeKey = rawKey.replace(/[^a-zA-Z0-9_-]/g, '_')
          return {
            source_result_id: t.id ? String(t.id) : null,
            winner_user_id: t.userId || null,
            winner_game_uid: t.freeFireUid || null,
            winner_game_ign: t.name || t.captain || 'Grand Champion',
            rank: t.rank,
            payout_amount: t.winnings,
            idempotency_key: safeKey,
          }
        })

      // Authoritative Server Finalization via calculateAndFinalizeScores
      let rpcSucceeded = false
      if (isSupabaseConfigured) {
        const teamScoresPayload = sanitizedTeams.map((t, idx) => ({
          lobby_slot: Number(t.lobbySlot || idx + 1),
          kills: Number(t.kills || 0),
          placement: Number(t.placement || idx + 1),
          bonus: Number(t.bonus || 0),
          team_name: t.name,
          captain_name: t.captain,
          admin_notes: t.flagReason || null,
        }))

        const scoringRpcResult = await calculateAndFinalizeScores({
          tournamentId: selectedTournament.id,
          teamScores: teamScoresPayload,
        })

        if (scoringRpcResult.success) {
          rpcSucceeded = true
        } else {
          if (scoringRpcResult.error_code === 'EXCEEDS_PRIZE_POOL') {
            showError(scoringRpcResult.message || 'Proposed payouts exceed tournament prize pool allocation.', 'Prize Pool Ceiling Error')
            return
          }
          if (scoringRpcResult.error_code === 'ACTIVE_REMAKE_REQUEST') {
            showError('Cannot finalize results while match remake requests are active.', 'Remake Active')
            return
          }
          if (scoringRpcResult.error_code === 'KILL_COUNT_ANOMALY') {
            showError(scoringRpcResult.message || 'Total reported kills exceed maximum lobby player capacity.', 'Sanity Check Failed')
            return
          }
          if (scoringRpcResult.error_code === 'UNAUTHORIZED') {
            showError('Only authorized administrators can finalize results.', 'Unauthorized')
            return
          }
          if (scoringRpcResult.error_code === 'INVALID_LIFECYCLE_STATE') {
            showError(scoringRpcResult.message || 'Invalid tournament lifecycle state.', 'State Machine Error')
            return
          }

          // Fallback to finalizeTournamentResults if new RPC is unavailable in current DB instance
          console.warn('[handleFinalizeResults] calculateAndFinalizeScores notice, attempting fallback:', scoringRpcResult.message)
          const fallbackResult = await finalizeTournamentResults({
            tournamentId: selectedTournament.id,
            teamsList: sanitizedTeams,
            winnerTeam: winner?.name || 'Grand Champions',
            winnerCaptain: winner?.captain || 'Champion Captain',
            payoutProposals,
          })

          if (fallbackResult.success) {
            rpcSucceeded = true
          } else {
            showError(fallbackResult.message || 'Failed to finalize tournament results.', 'Finalization Error')
            return
          }
        }
      }

      // Refresh React context & scoresheets directly from PostgreSQL when RPC succeeded (no redundant client mutations!)
      if (isSupabaseConfigured && rpcSucceeded) {
        await Promise.all([
          fetchTournaments?.({ force: true }),
          loadWorkspaceData(selectedTournament, selectedMatch?.id || null),
        ])
      } else if (!isSupabaseConfigured) {
        if (updateTournamentScores) {
          await updateTournamentScores(selectedTournament.id, sanitizedTeams)
        }
        if (editTournament) {
          await editTournament(selectedTournament.id, {
            status: 'Completed',
            winnerTeam: winner?.name || 'Grand Champions',
            winnerCaptain: winner?.captain || 'Champion Captain',
            winner_team: winner?.name || 'Grand Champions',
            winner_captain: winner?.captain || 'Champion Captain',
            teamsList: sanitizedTeams,
          })
        } else if (updateTournamentStatus) {
          await updateTournamentStatus(selectedTournament.id, 'Completed')
        }
      }

      setTeams(finalTeams)
      showSuccess(`Match results officially FINALIZED for "${selectedTournament.title}"! Standings published and winners queued for payout.`, 'Results Finalized')
      await addAuditEvent('RESULTS_FINALIZED', `Tournament results FINALIZED & PUBLISHED by ${adminName}`, 'success')
      setShowFinalizeModal(false)
      setActiveWorkspaceTab('PROVISIONAL_STANDINGS')
    } catch (err) {
      showError(err?.message || 'Failed to finalize results', 'Finalization Error')
    } finally {
      setIsFinalizing(false)
    }
  }

  // Persist operational audit event in match_operations_audit_log
  const addAuditEvent = async (actionOrText, eventTextOrType = 'info', maybeType = 'info') => {
    const isActionPair = ['RESULTS_FINALIZED', 'DRAFT_SCORES_SAVED', 'TEAM_VERIFIED', 'ALL_VERIFIED', 'RESULT_FLAGGED'].includes(actionOrText)
    const action = isActionPair ? actionOrText : 'RESULTS_EVENT'
    const eventText = isActionPair ? eventTextOrType : actionOrText
    const type = isActionPair ? maybeType : eventTextOrType

    if (selectedTourneyId) {
      const res = await recordMatchAuditEvent({
        tournamentId: selectedTourneyId,
        matchId: selectedMatch?.id || null,
        action,
        actorId: user?.id || null,
        details: {
          summary: eventText,
          match_label: selectedMatch ? `M${selectedMatch.match_number} • ${selectedMatch.round_name}` : null,
          actor_name: adminName,
        },
      })
      if (res.persisted) {
        const opsFeed = await fetchMatchOperationsFeed(selectedTourneyId)
        setPersistedAuditLogs(Array.isArray(opsFeed?.auditLogs) ? opsFeed.auditLogs : [])
        return
      }
    }

    const logTime = new Date().toLocaleTimeString()
    setLocalAuditEvents((prev) => [
      { id: `aud-${Date.now()}`, time: logTime, event: eventText, type },
      ...prev,
    ])
  }

  // CSV Export Functionality
  const exportCSV = () => {
    if (teams.length === 0) return
    const headers = ['Rank', 'Team Name', 'Captain', 'In-Game UID', 'Placement Points', 'Kills', 'Bonus Points', 'Total Points', 'Status']
    const rows = teams.map((t, idx) => [
      idx + 1,
      `"${t.name}"`,
      `"${t.captain}"`,
      t.freeFireUid,
      t.placementPoints,
      t.kills,
      t.bonus,
      t.points,
      t.status,
    ])
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `standings_${selectedTournament?.title || 'tournament'}_${Date.now()}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // Summary Metrics calculations across tournaments
  const isSelectedFinalized = selectedTournament?.status === 'Completed' || selectedTournament?.status === 'Prize Distributed'

  const totalVerifiedCount = teams.filter((t) => t.status === 'VERIFIED').length
  const totalPendingCount = teams.filter((t) => t.status === 'PENDING').length
  const totalFlaggedCount = teams.filter((t) => t.status === 'FLAGGED').length
  const isAllVerified = teams.length > 0 && totalPendingCount === 0 && totalFlaggedCount === 0

  // Verification Checklist Conditions
  const sNorm = (selectedTournament?.status || '').toLowerCase()
  const checkMatchCompleted = sNorm.includes('completed') || sNorm.includes('prize') || sNorm.includes('live') || sNorm.includes('result') || sNorm.includes('pending')
  const checkTeamsIdentified = teams.length > 0
  const checkPlacementEntered = teams.every((t) => t.placementPoints !== undefined && t.placementPoints !== null)
  const checkKillsEntered = teams.every((t) => t.kills !== undefined && t.kills !== null)
  const checkScoringCalculated = teams.every((t) => t.points === (Number(t.placementPoints) + Number(t.kills) + Number(t.bonus)))
  const checkNoDuplicateTeams = new Set(teams.map((t) => t.name.toLowerCase().trim())).size === teams.length
  const checkStandingsSorted = teams.every((t, i) => i === 0 || teams[i - 1].points >= t.points)

  const verificationChecklist = [
    { id: 'c1', label: 'Match completed or concluded in Match Control', passed: checkMatchCompleted },
    { id: 'c2', label: 'All participating teams identified in roster', passed: checkTeamsIdentified },
    { id: 'c3', label: 'Placement points assigned to all teams', passed: checkPlacementEntered },
    { id: 'c4', label: 'Kill counts recorded for all teams', passed: checkKillsEntered },
    { id: 'c5', label: 'Scoring formula validated (Placement + Kills + Bonus)', passed: checkScoringCalculated },
    { id: 'c6', label: 'No duplicate team or roster records detected', passed: checkNoDuplicateTeams },
    { id: 'c7', label: 'Provisional standings calculation verified', passed: checkStandingsSorted },
  ]

  const allChecklistPassed = verificationChecklist.every((c) => c.passed) && totalFlaggedCount === 0

  // Overall Operational Metrics derived from actual tournaments
  const overviewMetrics = useMemo(() => {
    let pendingReview = 0
    let inReview = 0
    let finalized = 0
    let disputed = 0

    tournaments.forEach((t) => {
      const s = (t.status || '').toLowerCase()
      const tList = t.teamsList || t.teams_list || []
      const hasFlags = Array.isArray(tList) && tList.some((team) => team.status === 'FLAGGED')

      if (hasFlags) {
        disputed += 1
      }
      if (s === 'completed' || s === 'prize distributed') {
        finalized += 1
      } else if (s === 'live now') {
        inReview += 1
      } else {
        pendingReview += 1
      }
    })

    return { pendingReview, inReview, finalized, disputed }
  }, [tournaments])

  // Combined Results Audit Entries (PostgreSQL match_operations_audit_log + local fallback)
  const auditEntries = useMemo(() => {
    if (persistedAuditLogs.length > 0) {
      return persistedAuditLogs.map((log) => {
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
        return {
          id: log.id,
          time: parsedTime,
          event: summary,
          matchLabel: detailsObj.match_label || null,
          type: String(log.action || '').includes('FLAG') ? 'warning' : 'info',
        }
      })
    }
    return localAuditEvents
  }, [persistedAuditLogs, localAuditEvents])

  // Filtered Results Queue
  const resultsQueue = useMemo(() => {
    return tournaments
      .filter((t) => {
        if (statusFilter === 'ALL') return true
        const s = (t.status || '').toLowerCase()
        const tList = t.teamsList || t.teams_list || []
        const hasFlags = Array.isArray(tList) && tList.some((team) => team.status === 'FLAGGED')

        if (statusFilter === 'FINALIZED') return s.includes('completed') || s.includes('prize distributed')
        if (statusFilter === 'REVIEW') return hasFlags || s.includes('live') || s.includes('result') || s.includes('pending')
        if (statusFilter === 'PENDING') return !s.includes('completed') && !s.includes('prize distributed')
        return true
      })
      .map((t, idx) => {
        const s = (t.status || '').toLowerCase()
        const tList = t.teamsList || t.teams_list || []
        const hasFlags = Array.isArray(tList) && tList.some((team) => team.status === 'FLAGGED')

        let resultStatus = 'PENDING REVIEW'
        if (s.includes('completed') || s.includes('prize distributed')) {
          resultStatus = 'FINALIZED'
        } else if (hasFlags) {
          resultStatus = 'DISPUTED'
        } else if (s.includes('result') || s.includes('pending')) {
          resultStatus = 'RESULTS PENDING'
        } else if (s.includes('live') || tList.length > 0) {
          resultStatus = 'IN REVIEW'
        }

        const isSelected = String(t.id) === String(selectedTourneyId)
        const refCode = t.id ? `#${String(t.id).slice(0, 8).toUpperCase()}` : `R-${String(idx + 1).padStart(2, '0')}`

        return {
          id: t.id,
          refCode,
          tournament: t.title,
          game: t.game || 'Free Fire India',
          format: t.format || t.matchFormat || 'Squad (4P)',
          teamsCount: Number(t.registeredTeams ?? t.registered_teams ?? tList.length ?? 0),
          matchTime: `${t.startDate || 'TBD'} ${t.startTime ? '• ' + t.startTime : ''}`,
          resultStatus,
          isSelected,
          raw: t,
        }
      })
  }, [tournaments, statusFilter, selectedTourneyId])

  // Finalized Results History List
  const finalizedHistory = useMemo(() => {
    const source = scopedTournamentMode && selectedTournament ? [selectedTournament] : tournaments
    return source
      .filter((t) => t.status === 'Completed' || t.status === 'Prize Distributed')
      .map((t, idx) => ({
        id: t.id,
        refCode: t.id ? `#${String(t.id).slice(0, 8).toUpperCase()}` : `H-${String(idx + 1).padStart(2, '0')}`,
        tournament: t.title,
        finalizedAt: t.updatedAt || t.updated_at ? new Date(t.updatedAt || t.updated_at).toLocaleDateString() : 'Recent',
        finalizedBy: t.winnerCaptain ? `Admin (${t.winnerCaptain} Winner)` : 'Authorized Admin',
        status: 'FINALIZED',
      }))
  }, [tournaments, scopedTournamentMode, selectedTournament])

  // Filtered scoring table
  const filteredTeams = useMemo(() => {
    return teams.filter((t) => {
      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase()
      return (
        t.name.toLowerCase().includes(q) ||
        t.captain.toLowerCase().includes(q) ||
        t.freeFireUid.toLowerCase().includes(q)
      )
    })
  }, [teams, searchQuery])

  return (
    <div className="space-y-6 font-body antialiased">

      {!scopedTournamentMode && (
        <>
          {/* 1. PAGE HEADER */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-headline font-bold text-[#f5c518] uppercase tracking-wider mb-1.5">
                <Award className="w-4 h-4" />
                <span>RESULTS CONSOLE</span>
              </div>
              <h1 className="font-headline text-2xl sm:text-3xl font-extrabold text-white uppercase tracking-tight">
                RESULTS & STANDINGS
              </h1>
              <p className="text-xs sm:text-sm text-[#a3a3a3] font-body mt-1 max-w-2xl">
                Verify completed matches, inspect submitted scorecard screenshots, finalize standings and release winners to Finance.
              </p>
            </div>

            {/* Header Controls: Tournament Selector & Status Filter */}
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
                  className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 bg-[#181818] border border-white/10 rounded-none text-xs font-headline font-bold text-[#f5c518] focus:outline-none focus:border-[#f5c518] cursor-pointer min-w-[220px]"
                >
                  {tournaments.map((t) => (
                    <option key={`res-t-${t.id}`} value={t.id}>{t.title}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
                  Result Status Filter:
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full sm:w-auto min-h-[44px] px-3 py-2 bg-[#181818] border border-white/10 rounded-none text-xs font-headline font-bold text-white focus:outline-none focus:border-[#f5c518] cursor-pointer"
                >
                  <option value="ALL">ALL STATUSES</option>
                  <option value="PENDING">PENDING ONLY</option>
                  <option value="REVIEW">IN REVIEW</option>
                  <option value="FINALIZED">FINALIZED ONLY</option>
                </select>
              </div>
            </div>
          </div>

          {/* 2. RESULTS OVERVIEW (OPERATIONAL METRICS) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {/* PENDING REVIEW */}
            <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
                  PENDING REVIEW
                </span>
                <Clock className="w-4 h-4 text-[#f5c518]" />
              </div>
              <p className="font-headline text-2xl font-extrabold text-[#f5c518]">
                {overviewMetrics.pendingReview}
              </p>
              <span className="text-[10px] font-body text-[#a3a3a3] block">
                Awaiting score entry & audit
              </span>
            </div>

            {/* IN REVIEW */}
            <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
                  IN REVIEW
                </span>
                <Activity className="w-4 h-4 text-[#f5c518]" />
              </div>
              <p className="font-headline text-2xl font-extrabold text-[#f5c518]">
                {overviewMetrics.inReview}
              </p>
              <span className="text-[10px] font-body text-[#a3a3a3] block">
                Actively verifying scoring
              </span>
            </div>

            {/* FINALIZED */}
            <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
                  FINALIZED
                </span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="font-headline text-2xl font-extrabold text-emerald-400">
                {overviewMetrics.finalized}
              </p>
              <span className="text-[10px] font-body text-[#a3a3a3] block">
                Published authoritative results
              </span>
            </div>

            {/* DISPUTED */}
            <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
                  DISPUTED
                </span>
                <AlertTriangle className="w-4 h-4 text-[#f29a38]" />
              </div>
              <p className="font-headline text-2xl font-extrabold text-[#f29a38]">
                {overviewMetrics.disputed}
              </p>
              <span className="text-[10px] font-body text-[#a3a3a3] block">
                Flagged for review
              </span>
            </div>
          </div>

          {/* 3. RESULTS QUEUE */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <h2 className="font-headline text-base sm:text-lg font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#f5c518]" />
                  <span>RESULTS QUEUE</span>
                </h2>
                <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
                  Select a tournament to inspect its scorecards and finalize standings.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-[#a3a3a3]">
                  Showing {resultsQueue.length} Tournaments
                </span>
              </div>
            </div>

            {/* Results Queue Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] font-headline font-extrabold text-[#a3a3a3] uppercase tracking-wider">
                    <th className="py-3 px-3">REF ID</th>
                    <th className="py-3 px-3">TOURNAMENT</th>
                    <th className="py-3 px-3">GAME / FORMAT</th>
                    <th className="py-3 px-3">TEAMS</th>
                    <th className="py-3 px-3">MATCH TIME</th>
                    <th className="py-3 px-3">RESULT STATUS</th>
                    <th className="py-3 px-3 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 text-xs font-body">
                  {resultsQueue.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#a3a3a3]">
                        No tournaments match the selected result filter.
                      </td>
                    </tr>
                  ) : (
                    resultsQueue.map((item) => (
                      <tr
                        key={`res-q-row-${item.id}`}
                        className={`transition-colors ${item.isSelected
                          ? 'bg-[#f5c518]/5 hover:bg-[#f5c518]/10'
                          : 'hover:bg-[#181818]'
                          }`}
                      >
                        <td className="py-3 px-3 font-mono font-bold text-[#f5c518]">
                          {item.refCode}
                        </td>
                        <td className="py-3 px-3 font-headline font-bold text-white max-w-[200px] truncate">
                          {item.tournament}
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-headline font-bold text-[#a3a3a3] block">
                            {item.game}
                          </span>
                          <span className="text-[#a3a3a3] text-[11px]">
                            {item.format}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-white">
                          {item.teamsCount} Teams
                        </td>
                        <td className="py-3 px-3 text-[11px] text-[#a3a3a3]">
                          {item.matchTime}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2.5 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${item.resultStatus === 'FINALIZED'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                            : item.resultStatus === 'DISPUTED'
                              ? 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
                              : 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                            }`}>
                            {item.resultStatus}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            onClick={() => {
                              if (String(item.id) !== String(selectedTourneyId)) {
                                setSelectedTourneyId(item.id)
                                setSelectedMatchId(null)
                              }
                              showSuccess(`Loaded ${item.tournament} into Verification Workspace.`, 'Result Loaded')
                            }}
                            className={`px-3.5 min-h-[44px] sm:min-h-0 py-2 sm:py-1.5 rounded-none text-xs font-headline font-extrabold uppercase transition-all cursor-pointer ${item.isSelected
                              ? 'bg-[#f5c518] text-[#090909]'
                              : 'bg-[#181818] hover:bg-white/10 text-white border border-white/10'
                              }`}
                          >
                            {item.resultStatus === 'FINALIZED' ? 'VIEW' : 'REVIEW'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 4. RESULT WORKSPACE (ACTIVE MATCH HEADER) */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-5">

        {/* Workspace Top Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 rounded-none text-[10px] font-headline font-bold uppercase">
                {selectedMatch ? `M${selectedMatch.match_number} • ${selectedMatch.round_name}` : 'SINGLE LOBBY / NO SCHEDULED ROUND'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-white border border-white/10 rounded-none text-[10px] font-headline font-bold uppercase">
                {selectedTournament?.game || 'Free Fire India'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-[#a3a3a3] border border-white/10 rounded-none text-[10px] font-headline font-bold uppercase">
                {selectedTournament?.mode ? selectedTournament.mode.toUpperCase() : selectedTournament?.format || 'SQUAD (4P)'}
              </span>
              <span className="px-2.5 py-0.5 bg-[#181818] text-emerald-400 border border-emerald-500/30 rounded-none text-[10px] font-mono font-bold uppercase">
                {teams.length} TEAMS IN SCORESHEET
              </span>
              {scorecards.length > 0 && (
                <span className="px-2.5 py-0.5 bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 rounded-none text-[10px] font-mono font-bold uppercase">
                  {scorecards.length} SCORECARD EVIDENCE
                </span>
              )}
            </div>

            <h2 className="font-headline text-xl sm:text-2xl font-extrabold text-white uppercase tracking-tight">
              {selectedTournament?.title || 'Selected Tournament Result Workspace'}
            </h2>
            <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
              Match Status: <strong className="text-white">{selectedTournament?.status || 'Pending Review'}</strong> &bull; Schedule: {selectedTournament?.startDate || 'TBD'} {selectedTournament?.startTime || ''}
            </p>
          </div>

          {/* Handoff from Match Control Banner */}
          <div className="p-3 bg-[#f5c518]/5 border border-[#f5c518]/20 rounded-none flex items-center gap-3 shrink-0">
            <CheckCircle2 className="w-5 h-5 text-[#f5c518] shrink-0" />
            <div>
              <span className="font-headline text-xs font-bold text-white uppercase tracking-wider block">
                {selectedMatch ? `ROUND M${selectedMatch.match_number} ACTIVE` : 'RESULTS WORKSPACE ACTIVE'}
              </span>
              <span className="text-[11px] text-[#a3a3a3] font-body block">
                {selectedMatch
                  ? `${selectedMatch.map_name || 'Bermuda'} • ${selectedMatch.status || 'Scheduled'}`
                  : 'Inspect evidence, enter scores, and finalize authoritatively'}
              </span>
            </div>
          </div>
        </div>

        {/* Multi-Match / Round Selector Strip */}
        {isMatchesLoading ? (
          <div className="p-3 bg-[#181818] border border-white/10 rounded-none flex items-center gap-2 text-xs text-[#a3a3a3]">
            <MiniMJLoader size="sm" variant="amber" label="Loading tournament rounds" />
            <span>Loading tournament rounds & submitted scorecards...</span>
          </div>
        ) : matches.length > 0 ? (
          <div className="space-y-2 border-b border-white/10 pb-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5 text-[#f5c518]" />
                <span>ROUND SCORESHEET SELECTOR ({matches.length} {matches.length === 1 ? 'ROUND' : 'ROUNDS'})</span>
              </span>
              {selectedMatch && (
                <span className="text-[10px] font-mono text-[#a3a3a3] flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#f5c518]" />
                  <span>{selectedMatch.map_name || 'Bermuda'} &bull; {selectedMatch.status || 'Scheduled'}</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-1">
              {matches.map((m) => {
                const isActive = String(m.id) === String(selectedMatch?.id)
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectRound(m)}
                    className={`shrink-0 px-3.5 py-2 min-h-[44px] rounded-none border text-left flex items-center gap-2 cursor-pointer transition-all ${
                      isActive
                        ? 'bg-[#f5c518]/15 border-[#f5c518] text-white'
                        : 'bg-[#181818] border-white/10 text-[#a3a3a3] hover:text-white hover:border-white/25'
                    }`}
                  >
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-mono font-extrabold border ${
                        isActive
                          ? 'bg-[#f5c518] text-[#090909] border-[#f5c518]'
                          : 'bg-[#141414] text-[#a3a3a3] border-white/10'
                      }`}
                    >
                      M{m.match_number}
                    </span>
                    <div className="flex flex-col">
                      <span className="text-xs font-headline font-bold truncate max-w-[140px]">
                        {m.round_name || `Round ${m.match_number}`}
                      </span>
                      <span className="text-[10px] font-mono text-[#a3a3a3]">
                        {m.map_name || 'Bermuda'} &bull; {m.status || 'Scheduled'}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* Workspace Tab Switcher: Score Entry, Provisional Standings */}
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
          <button
            onClick={() => setActiveWorkspaceTab('SCORE_ENTRY')}
            className={`px-4 py-2 min-h-[44px] rounded-none text-xs font-headline font-bold uppercase transition-all cursor-pointer ${activeWorkspaceTab === 'SCORE_ENTRY'
              ? 'bg-[#f5c518] text-[#090909]'
              : 'bg-[#181818] text-[#a3a3a3] hover:text-white border border-white/10'
              }`}
          >
            1. SCORE ENTRY & VERIFICATION
          </button>

          <button
            onClick={() => setActiveWorkspaceTab('PROVISIONAL_STANDINGS')}
            className={`px-4 py-2 min-h-[44px] rounded-none text-xs font-headline font-bold uppercase transition-all cursor-pointer ${activeWorkspaceTab === 'PROVISIONAL_STANDINGS'
              ? 'bg-[#f5c518] text-[#090909]'
              : 'bg-[#181818] text-[#a3a3a3] hover:text-white border border-white/10'
              }`}
          >
            2. PROVISIONAL STANDINGS PREVIEW
          </button>
        </div>

        {/* TAB CONTENT: 1. SCORE ENTRY & VERIFICATION */}
        {activeWorkspaceTab === 'SCORE_ENTRY' && (
          <div className="space-y-6">

            {/* Search & Actions Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter team name or captain UID..."
                  className="w-full min-h-[44px] pl-9 pr-3.5 py-2 bg-[#181818] border border-white/10 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f5c518]"
                />
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  onClick={handleMarkAllVerified}
                  disabled={teams.length === 0 || (isSelectedFinalized && !isUnlockedForCorrection)}
                  className="px-3.5 py-2 min-h-[44px] bg-[#181818] hover:bg-white/10 text-emerald-400 border border-emerald-500/30 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verify All Teams</span>
                </button>

                <LoadingButton
                  onClick={handleSaveDraft}
                  loading={isSaving}
                  loadingText="Saving..."
                  disabled={teams.length === 0 || (isSelectedFinalized && !isUnlockedForCorrection)}
                  variant="secondary"
                  className="px-4 py-2 min-h-[44px] bg-[#181818] text-white hover:bg-white/10 border border-white/10 rounded-none text-xs font-headline font-bold uppercase"
                >
                  <Save className="w-3.5 h-3.5 mr-1.5" />
                  <span>Save Draft Scores</span>
                </LoadingButton>
              </div>
            </div>

            {/* Main Scoring Table */}
            <div className="overflow-x-auto border border-white/10 rounded-none">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#181818] text-[10px] font-headline font-extrabold text-[#a3a3a3] uppercase tracking-wider border-b border-white/10">
                    <th className="py-3 px-3 w-12 text-center">RANK</th>
                    <th className="py-3 px-2 w-14 text-center">SLOT</th>
                    <th className="py-3 px-3">TEAM & CAPTAIN</th>
                    <th className="py-3 px-3">UID & SCORECARD</th>
                    <th className="py-3 px-3 w-28">PLACEMENT</th>
                    <th className="py-3 px-3 w-24">KILLS</th>
                    <th className="py-3 px-3 w-24">BONUS</th>
                    <th className="py-3 px-3 w-28 text-center">TOTAL POINTS</th>
                    <th className="py-3 px-3 w-28 text-center">WINNINGS</th>
                    <th className="py-3 px-3 w-28">STATUS</th>
                    <th className="py-3 px-3 text-right">EVIDENCE / VERIFY</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 text-xs font-body bg-[#141414]">
                  {filteredTeams.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-10 px-4 text-center space-y-3">
                        <Users className="w-8 h-8 text-[#a3a3a3] mx-auto opacity-50" />
                        <div className="space-y-1">
                          <p className="font-headline font-bold text-sm text-white uppercase">
                            {teams.length === 0
                              ? 'No Verified Teams or Check-Ins Available'
                              : 'No Squads Match Search Filter'}
                          </p>
                          <p className="text-xs text-[#a3a3a3] max-w-md mx-auto">
                            {teams.length === 0
                              ? 'No confirmed registrations, lobby check-ins, or submitted scorecards were found for this tournament round yet.'
                              : 'Clear your search filter to inspect the full tournament scoresheet.'}
                          </p>
                        </div>
                        {teams.length === 0 && setActiveTab && !scopedTournamentMode && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('matches', selectedTournament?.id)}
                            className="px-4 py-2.5 min-h-[44px] bg-[#181818] hover:bg-white/10 text-[#f5c518] border border-[#f5c518]/30 rounded-none text-xs font-headline font-bold uppercase cursor-pointer"
                          >
                            Open Match Control Console
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredTeams.map((team, idx) => {
                      const isFinalized = isSelectedFinalized && !isUnlockedForCorrection
                      const hasEvidence = Boolean(team.scorecard || team.screenshotUrl || team.storagePath)

                      return (
                        <tr
                          key={`team-score-row-${team.id}`}
                          className={`transition-colors ${team.status === 'FLAGGED'
                            ? 'bg-red-950/20 hover:bg-red-950/30'
                            : team.status === 'VERIFIED'
                              ? 'bg-emerald-500/5 hover:bg-emerald-500/10'
                              : 'hover:bg-[#181818]'
                            }`}
                        >
                          {/* RANK */}
                          <td className="py-3 px-3 text-center">
                            <span className={`inline-flex items-center justify-center w-6 h-6 rounded-none font-headline font-extrabold text-xs ${idx === 0
                              ? 'bg-[#f5c518]/20 text-[#f5c518] border border-[#f5c518]/50'
                              : idx === 1
                                ? 'bg-[#c0c0c0]/20 text-[#c0c0c0] border border-[#c0c0c0]/50'
                                : idx === 2
                                  ? 'bg-[#cd7f32]/20 text-[#cd7f32] border border-[#cd7f32]/50'
                                  : 'text-[#a3a3a3]'
                              }`}>
                              {idx + 1}
                            </span>
                          </td>

                          {/* LOBBY SLOT */}
                          <td className="py-3 px-2 text-center font-mono font-bold text-[#f5c518]">
                            #{team.lobbySlot || idx + 1}
                          </td>

                          {/* TEAM */}
                          <td className="py-3 px-3">
                            <span className="font-headline font-bold text-white text-sm block">
                              {team.name}
                            </span>
                            <span className="text-[11px] text-[#a3a3a3]">
                              Captain: {team.captain}
                            </span>
                          </td>

                          {/* UID & SUBMITTED SCORECARD EVIDENCE */}
                          <td className="py-3 px-3 space-y-1">
                            <span className="font-mono text-[11px] text-[#f5c518] block">
                              {team.freeFireUid}
                            </span>
                            {team.scorecard && (
                              <span className="inline-block px-1.5 py-0.5 bg-[#181818] border border-[#f5c518]/30 text-[10px] font-mono text-[#f5c518]">
                                Reported: {team.scorecard.reported_kills ?? 0}K &bull; #{team.scorecard.reported_placement || '?'}
                              </span>
                            )}
                          </td>

                          {/* PLACEMENT */}
                          <td className="py-3 px-3">
                            <input
                              type="number"
                              min="0"
                              value={team.placementPoints}
                              onChange={(e) => handleScoreChange(team.id, 'placementPoints', e.target.value)}
                              disabled={isFinalized}
                              className="w-20 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 bg-[#181818] border border-white/10 rounded-none text-xs font-mono font-bold text-white text-center focus:outline-none focus:border-[#f5c518] disabled:opacity-50"
                            />
                          </td>

                          {/* KILLS */}
                          <td className="py-3 px-3">
                            <input
                              type="number"
                              min="0"
                              value={team.kills}
                              onChange={(e) => handleScoreChange(team.id, 'kills', e.target.value)}
                              disabled={isFinalized}
                              className="w-16 min-h-[44px] sm:min-h-[36px] px-2 py-1.5 bg-[#181818] border border-white/10 rounded-none text-xs font-mono font-bold text-[#f29a38] text-center focus:outline-none focus:border-[#f29a38] disabled:opacity-50"
                            />
                          </td>

                          {/* BONUS */}
                          <td className="py-3 px-3">
                            <input
                              type="number"
                              min="0"
                              value={team.bonus}
                              onChange={(e) => handleScoreChange(team.id, 'bonus', e.target.value)}
                              disabled={isFinalized}
                              className="w-16 min-h-[44px] sm:min-h-[36px] px-2 py-1.5 bg-[#181818] border border-white/10 rounded-none text-xs font-mono font-bold text-[#f5c518] text-center focus:outline-none focus:border-[#f5c518] disabled:opacity-50"
                            />
                          </td>

                          {/* TOTAL POINTS */}
                          <td className="py-3 px-3 text-center">
                            <span className="font-headline font-extrabold text-base text-[#f5c518]">
                              {team.points}
                            </span>
                          </td>

                          {/* WINNINGS */}
                          <td className="py-3 px-3 text-center">
                            {(() => {
                              const winnings = calculateTeamWinnings(team, idx, selectedTournament)
                              return (
                                <span className={`font-headline font-bold text-xs px-2 py-0.5 rounded-none border inline-block font-mono ${winnings > 0
                                  ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                                  : 'text-[#a3a3a3] bg-[#181818] border-white/10'
                                  }`}>
                                  {winnings > 0 ? `₹${winnings.toLocaleString('en-IN')}` : '₹0'}
                                </span>
                              )
                            })()}
                          </td>

                          {/* STATUS */}
                          <td className="py-3 px-3">
                            <span className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${team.status === 'VERIFIED'
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                              : team.status === 'FLAGGED'
                                ? 'bg-red-950/40 text-red-400 border-red-800'
                                : 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                              }`}>
                              {team.status}
                            </span>
                            {team.flagReason && (
                              <span className="text-[10px] text-red-400 block mt-0.5 truncate max-w-[120px]">
                                {team.flagReason}
                              </span>
                            )}
                          </td>

                          {/* ACTIONS */}
                          <td className="py-3 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {hasEvidence && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEvidenceModal(team)}
                                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 rounded-none bg-[#181818] hover:bg-[#f5c518]/20 text-[#f5c518] border border-white/10 hover:border-[#f5c518]/40 cursor-pointer flex items-center justify-center"
                                  title="Inspect Scorecard Evidence"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                              )}

                              <button
                                onClick={() => handleVerifyTeam(team.id)}
                                disabled={isFinalized}
                                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 rounded-none bg-[#181818] hover:bg-emerald-500/20 text-emerald-400 border border-white/10 hover:border-emerald-500/40 cursor-pointer disabled:opacity-40 flex items-center justify-center"
                                title="Mark Verified"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>

                              <button
                                onClick={() => handleOpenFlagModal(team)}
                                disabled={isFinalized}
                                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 rounded-none bg-[#181818] hover:bg-red-950/40 text-red-400 border border-white/10 hover:border-red-800 cursor-pointer disabled:opacity-40 flex items-center justify-center"
                                title="Flag Result"
                              >
                                <Flag className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* SCORING RULES & VERIFICATION CHECKLIST DUAL CARDS */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

              {/* CARD A: SCORING RULES */}
              <div className="bg-[#181818] border border-white/10 rounded-none p-5 space-y-3.5 shadow-xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h3 className="font-headline text-sm font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                    <Zap className="w-4 h-4 text-[#f5c518]" />
                    <span>CONFIGURED SCORING RULES</span>
                  </h3>
                  <span className="text-[10px] font-mono text-[#f5c518] uppercase font-bold">Standard Match Matrix</span>
                </div>

                <div className="space-y-2 text-xs font-body">
                  <div className="flex justify-between p-2 rounded-none bg-[#141414] border border-white/10">
                    <span className="text-[#a3a3a3]">Placement Points Scale</span>
                    <span className="text-white font-mono font-bold">1st: 12 &bull; 2nd: 9 &bull; 3rd: 8 &bull; 4th: 7 &bull; 5th: 6</span>
                  </div>
                  <div className="flex justify-between p-2 rounded-none bg-[#141414] border border-white/10">
                    <span className="text-[#a3a3a3]">Kill Points Rate</span>
                    <span className="text-[#f29a38] font-mono font-bold">1 Pt per verified elimination</span>
                  </div>
                  <div className="flex justify-between p-2 rounded-none bg-[#141414] border border-white/10">
                    <span className="text-[#a3a3a3]">Bonus Points</span>
                    <span className="text-[#f5c518] font-mono font-bold">Objective / Special Host Bonus</span>
                  </div>
                  <div className="flex justify-between p-2 rounded-none bg-[#141414] border border-white/10">
                    <span className="text-[#a3a3a3]">Calculation Formula</span>
                    <span className="text-[#f5c518] font-headline font-bold uppercase">Total = Placement + Kills + Bonus</span>
                  </div>
                </div>
              </div>

              {/* CARD B: SCORE VERIFICATION CHECKLIST */}
              <div className="bg-[#181818] border border-white/10 rounded-none p-5 space-y-3.5 shadow-xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h3 className="font-headline text-sm font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>SCORE VERIFICATION CHECKLIST</span>
                  </h3>
                  <span className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${allChecklistPassed
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    : 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
                    }`}>
                    {allChecklistPassed ? 'READY FOR FINALIZATION' : 'VERIFICATION REQUIRED'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs font-body">
                  {verificationChecklist.map((c) => (
                    <div key={c.id} className="flex items-center gap-2.5 py-1">
                      {c.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-[#f29a38] shrink-0" />
                      )}
                      <span className={c.passed ? 'text-[#a3a3a3]' : 'text-[#f29a38] font-medium'}>
                        {c.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

            </div>

          </div>
        )}

        {/* TAB CONTENT: 2. PROVISIONAL STANDINGS PREVIEW */}
        {activeWorkspaceTab === 'PROVISIONAL_STANDINGS' && (
          <div className="space-y-6">

            {/* Grand Champions Podium Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">

              {/* 2nd Place Silver */}
              {teams[1] && (
                <div className="p-4 bg-[#181818] border border-[#c0c0c0]/30 rounded-none text-center space-y-2 shadow-xl">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-none bg-[#c0c0c0]/20 text-[#c0c0c0] font-headline font-extrabold text-sm border border-[#c0c0c0]/40">
                    2
                  </span>
                  <h4 className="font-headline font-extrabold text-white text-base truncate">{teams[1].name}</h4>
                  <p className="text-xs text-[#a3a3a3]">Captain: {teams[1].captain}</p>
                  <p className="font-headline text-lg font-extrabold text-[#c0c0c0]">{teams[1].points} PTS</p>
                  <p className="font-headline text-xs font-bold text-emerald-400">
                    WINNINGS: ₹{calculateTeamWinnings(teams[1], 1, selectedTournament).toLocaleString('en-IN')}
                  </p>
                  <span className="text-[10px] text-[#a3a3a3] block">{teams[1].kills} Kills &bull; {teams[1].placementPoints} Placement</span>
                </div>
              )}

              {/* 1st Place Gold Champion */}
              {teams[0] && (
                <div className="p-5 bg-[#181818] border-2 border-[#f5c518]/50 rounded-none text-center space-y-2.5 shadow-2xl relative order-first sm:order-none">
                  <div className="inline-flex items-center justify-center w-10 h-10 rounded-none bg-[#f5c518]/20 text-[#f5c518] font-headline font-extrabold text-base border border-[#f5c518]/60">
                    <Crown className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-none text-[10px] font-headline font-extrabold bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 uppercase block mx-auto w-max">
                    GRAND CHAMPION
                  </span>
                  <h3 className="font-headline font-extrabold text-white text-lg truncate">{teams[0].name}</h3>
                  <p className="text-xs text-[#a3a3a3]">Captain: {teams[0].captain}</p>
                  <p className="font-headline text-2xl font-extrabold text-[#f5c518]">{teams[0].points} PTS</p>
                  <p className="font-headline text-sm font-extrabold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-none border border-emerald-500/30 inline-block font-mono">
                    WINNINGS: ₹{calculateTeamWinnings(teams[0], 0, selectedTournament).toLocaleString('en-IN')}
                  </p>
                  <span className="text-[11px] text-[#a3a3a3] block">{teams[0].kills} Kills &bull; {teams[0].placementPoints} Placement</span>
                </div>
              )}

              {/* 3rd Place Bronze */}
              {teams[2] && (
                <div className="p-4 bg-[#181818] border border-[#cd7f32]/30 rounded-none text-center space-y-2 shadow-xl">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-none bg-[#cd7f32]/20 text-[#cd7f32] font-headline font-extrabold text-sm border border-[#cd7f32]/40">
                    3
                  </span>
                  <h4 className="font-headline font-extrabold text-white text-base truncate">{teams[2].name}</h4>
                  <p className="text-xs text-[#a3a3a3]">Captain: {teams[2].captain}</p>
                  <p className="font-headline text-lg font-extrabold text-[#cd7f32]">{teams[2].points} PTS</p>
                  <p className="font-headline text-xs font-bold text-emerald-400">
                    WINNINGS: ₹{calculateTeamWinnings(teams[2], 2, selectedTournament).toLocaleString('en-IN')}
                  </p>
                  <span className="text-[10px] text-[#a3a3a3] block">{teams[2].kills} Kills &bull; {teams[2].placementPoints} Placement</span>
                </div>
              )}

            </div>

            {/* Standings Table Header & Download Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-headline text-base font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#f5c518]" />
                  <span>PROVISIONAL STANDINGS</span>
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
                  Provisional rankings &bull; Results become authoritative once finalized below.
                </p>
              </div>

              <button
                onClick={exportCSV}
                disabled={teams.length === 0}
                className="px-4 py-2 min-h-[44px] bg-[#181818] hover:bg-white/10 text-[#f5c518] border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>DOWNLOAD CSV</span>
              </button>
            </div>

            {/* Provisional Standings Table */}
            <div className="overflow-x-auto border border-white/10 rounded-none">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#181818] text-[10px] font-headline font-extrabold text-[#a3a3a3] uppercase tracking-wider border-b border-white/10">
                    <th className="py-3 px-3 w-14 text-center">RANK</th>
                    <th className="py-3 px-3">TEAM</th>
                    <th className="py-3 px-3 text-center">ROUND</th>
                    <th className="py-3 px-3 text-center">PLACEMENT POINTS</th>
                    <th className="py-3 px-3 text-center">KILL POINTS</th>
                    <th className="py-3 px-3 text-center">BONUS</th>
                    <th className="py-3 px-3 text-center font-bold text-white">TOTAL</th>
                    <th className="py-3 px-3 text-center font-bold text-emerald-400">EST. WINNINGS</th>
                    <th className="py-3 px-3 text-right">TREND</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 text-xs font-body bg-[#141414]">
                  {teams.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 px-4 text-center text-xs text-[#a3a3a3]">
                        No verified squads in standings yet.
                      </td>
                    </tr>
                  ) : (
                    teams.map((team, idx) => (
                      <tr key={`standings-row-${team.id}`} className="hover:bg-[#181818] transition-colors">
                        <td className="py-3 px-3 text-center font-headline font-bold text-white">
                          #{idx + 1}
                        </td>
                        <td className="py-3 px-3 font-headline font-bold text-white">
                          {team.name}
                          <span className="text-[11px] font-body text-[#a3a3a3] block">
                            Captain: {team.captain}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-white">
                          {selectedMatch ? `M${selectedMatch.match_number}` : `M1`}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-white">
                          {team.placementPoints}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-[#f29a38]">
                          {team.kills}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-[#f5c518]">
                          {team.bonus}
                        </td>
                        <td className="py-3 px-3 text-center font-headline font-extrabold text-base text-[#f5c518]">
                          {team.points}
                        </td>
                        <td className="py-3 px-3 text-center font-headline font-extrabold text-xs text-emerald-400 font-mono">
                          {(() => {
                            const winnings = calculateTeamWinnings(team, idx, selectedTournament)
                            return winnings > 0 ? `₹${winnings.toLocaleString('en-IN')}` : '₹0'
                          })()}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${idx === 0
                            ? 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                            : idx < 3
                              ? 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                              : 'bg-[#181818] text-[#a3a3a3] border-white/15'
                            }`}>
                            {idx === 0 ? 'CHAMPION' : idx < 3 ? 'PODIUM' : 'RANKED'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

          </div>
        )}

      </div>

      {/* 5. FINALIZE RESULT & CORRECTION CONTROLS */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h3 className="font-headline text-base sm:text-lg font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <span>FINALIZE & PUBLISH RESULTS</span>
            </h3>
            <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
              Confirming finalization locks standings and authorizes downstream Finance prize disbursements atomically.
            </p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {isSelectedFinalized && (
              <button
                onClick={() => setIsUnlockedForCorrection(!isUnlockedForCorrection)}
                className="px-4 py-2.5 min-h-[44px] bg-[#181818] hover:bg-white/10 text-[#f29a38] border border-[#f29a38]/40 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5"
              >
                {isUnlockedForCorrection ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{isUnlockedForCorrection ? 'Lock Scores' : 'Unlock for Correction'}</span>
              </button>
            )}

            <button
              onClick={() => setShowFinalizeModal(true)}
              disabled={!allChecklistPassed || (isSelectedFinalized && !isUnlockedForCorrection)}
              className="px-6 py-2.5 min-h-[44px] bg-emerald-500 hover:bg-emerald-400 text-[#090909] font-headline font-extrabold text-xs uppercase rounded-none transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-[#090909]" />
              <span>FINALIZE & PUBLISH</span>
            </button>
          </div>
        </div>

        {/* Finalization Status Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 bg-[#181818] border border-white/10 rounded-none space-y-1">
            <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase">
              Result Status ({totalVerifiedCount}/{teams.length} Verified)
            </span>
            <p className="font-headline font-extrabold text-sm uppercase text-white">
              {isSelectedFinalized ? 'FINALIZED' : isAllVerified ? 'VERIFIED' : 'IN REVIEW'}
            </p>
          </div>

          <div className="p-3.5 bg-[#181818] border border-white/10 rounded-none space-y-1">
            <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase">Standings Status</span>
            <p className="font-headline font-extrabold text-sm uppercase text-emerald-400">
              {allChecklistPassed ? 'READY FOR FINALIZATION' : 'CALCULATION PENDING'}
            </p>
          </div>

          <div className="p-3.5 bg-[#181818] border border-white/10 rounded-none space-y-1">
            <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase">Payout Handoff</span>
            <p className="font-headline font-extrabold text-sm uppercase text-[#f5c518]">
              {isSelectedFinalized ? 'READY FOR FINANCE' : 'PENDING FINALIZATION'}
            </p>
          </div>
        </div>

        {/* Results Audit Trail */}
        {auditEntries.length > 0 && (
          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider">
                RESULTS AUDIT TELEMETRY
              </span>
              <span className="text-[10px] font-mono text-[#a3a3a3]">{auditEntries.length} Events</span>
            </div>
            <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
              {auditEntries.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className="p-2 bg-[#181818] border border-white/10 rounded-none flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[10px] text-[#a3a3a3] shrink-0">{ev.time}</span>
                    <span className={`truncate ${ev.type === 'warning' ? 'text-[#f29a38] font-bold' : 'text-white'}`}>
                      {ev.event}
                    </span>
                  </div>
                  {ev.matchLabel && (
                    <span className="font-mono text-[9px] text-[#f5c518] border border-[#f5c518]/30 px-1.5 py-0.5 shrink-0">
                      {ev.matchLabel}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 6. RESULT HISTORY TABLE */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h3 className="font-headline text-base font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#f5c518]" />
              <span>RESULT HISTORY</span>
            </h3>
            <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
              Historical log of authoritative finalized tournament outcomes.
            </p>
          </div>
          <span className="text-xs font-mono text-[#a3a3a3]">
            {finalizedHistory.length} Finalized Records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[10px] font-headline font-extrabold text-[#a3a3a3] uppercase tracking-wider">
                <th className="py-3 px-3">REF ID</th>
                <th className="py-3 px-3">TOURNAMENT</th>
                <th className="py-3 px-3">FINALIZED AT</th>
                <th className="py-3 px-3">FINALIZED BY</th>
                <th className="py-3 px-3">STATUS</th>
                {!scopedTournamentMode && <th className="py-3 px-3 text-right">ACTION</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-xs font-body">
              {finalizedHistory.length === 0 ? (
                <tr>
                  <td colSpan={scopedTournamentMode ? 5 : 6} className="py-4 text-center text-xs text-[#a3a3a3] italic font-body">
                    No finalized results yet. Finalize an active tournament match to record history.
                  </td>
                </tr>
              ) : (
                finalizedHistory.map((item) => (
                  <tr key={`hist-${item.id}`} className="hover:bg-[#181818] transition-colors">
                    <td className="py-3 px-3 font-mono font-bold text-[#f5c518]">{item.refCode}</td>
                    <td className="py-3 px-3 font-headline font-bold text-white">{item.tournament}</td>
                    <td className="py-3 px-3 text-[#a3a3a3]">{item.finalizedAt}</td>
                    <td className="py-3 px-3 text-[#a3a3a3] font-mono">{item.finalizedBy}</td>
                    <td className="py-3 px-3">
                      <span className="px-2.5 py-0.5 rounded-none text-[10px] font-headline font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/40 uppercase">
                        {item.status}
                      </span>
                    </td>
                    {!scopedTournamentMode && (
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => {
                            setSelectedTourneyId(item.id)
                            setSelectedMatchId(null)
                          }}
                          className="px-3 py-1.5 min-h-[44px] sm:min-h-0 bg-[#181818] hover:bg-white/10 text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
                        >
                          VIEW
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 7. FINANCE HANDOFF */}
      <div className="p-5 sm:p-6 bg-[#141414] border border-emerald-500/30 rounded-none shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-emerald-400" />
            <h3 className="font-headline text-sm sm:text-base font-extrabold text-white uppercase tracking-wider">
              FINANCE HANDOFF
            </h3>
            <span className={`px-2 py-0.5 rounded-none text-[10px] font-headline font-bold uppercase border ${isSelectedFinalized
              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
              : 'bg-[#181818] text-[#a3a3a3] border-white/15'
              }`}>
              {isSelectedFinalized ? 'READY FOR FINANCE' : 'PENDING FINALIZATION'}
            </span>
          </div>
          <p className="text-xs text-[#a3a3a3] font-body">
            Finalized results are ready for downstream prize and payout processing in the Finance section.
          </p>
        </div>

        {setActiveTab && !scopedTournamentMode && !hideFinanceHandoff && (
          <button
            onClick={() => setActiveTab('finance')}
            className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <span>OPEN FINANCE</span>
            <ArrowRight className="w-4 h-4 text-[#090909]" />
          </button>
        )}
      </div>

      {/* MODAL 1: FINALIZE RESULT CONFIRMATION */}
      {showFinalizeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-emerald-400">
              <div className="w-10 h-10 rounded-none bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-base uppercase text-white">
                  FINALIZE RESULT?
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">Authoritative tournament result publishing.</p>
              </div>
            </div>

            <p className="text-xs text-[#a3a3a3] font-body leading-relaxed">
              Once finalized, this result becomes the authoritative tournament result for <span className="font-bold text-white">{selectedTournament?.title}</span>. Standings will be locked and <span className="text-emerald-400 font-bold">₹{calculateTeamWinnings(teams[0], 0, selectedTournament).toLocaleString('en-IN')}</span> will be queued for Champion <strong className="text-white font-headline">&ldquo;{teams[0]?.name}&rdquo;</strong>. Further adjustments require an authorized correction workflow.
            </p>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowFinalizeModal(false)}
                className="flex-1 min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleFinalizeResults}
                disabled={isFinalizing}
                className="flex-1 min-h-[44px] py-2.5 bg-emerald-500 hover:bg-emerald-400 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-colors cursor-pointer"
              >
                {isFinalizing ? 'Finalizing...' : 'Confirm Finalization'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: FLAG RESULT REASON */}
      {flagTargetTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-[#f29a38]">
              <div className="w-10 h-10 rounded-none bg-[#f29a38]/10 border border-[#f29a38]/30 flex items-center justify-center">
                <Flag className="w-5 h-5 text-[#f29a38]" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-base uppercase text-white">
                  FLAG TEAM RESULT
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">{flagTargetTeam.name}</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-headline font-bold text-[#a3a3a3] uppercase tracking-wider block">
                Flagging Reason / Dispute Description:
              </label>
              <textarea
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                placeholder="e.g. Screenshot discrepancy, unauthorized player character UID, or disputed kill count..."
                rows={3}
                className="w-full px-3 py-2 bg-[#181818] border border-white/10 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f29a38] resize-none"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setFlagTargetTeam(null)}
                className="flex-1 min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmFlag}
                className="flex-1 min-h-[44px] py-2.5 bg-[#f29a38] hover:bg-[#f29a38]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-colors cursor-pointer"
              >
                Confirm Flag
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: SCORECARD EVIDENCE INSPECTOR */}
      {viewEvidenceTeam && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setViewEvidenceTeam(null)}
        >
          <div
            className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-lg w-full space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <span className="font-mono text-[10px] font-bold text-[#f5c518] uppercase block">
                  SCORECARD EVIDENCE INSPECTOR &bull; SLOT #{viewEvidenceTeam.lobbySlot}
                </span>
                <h3 className="font-headline font-extrabold text-base uppercase text-white">
                  {viewEvidenceTeam.name}
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">
                  Captain: {viewEvidenceTeam.captain} &bull; UID: {viewEvidenceTeam.freeFireUid}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewEvidenceTeam(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#181818] border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {viewEvidenceTeam.scorecard && (
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 bg-[#181818] border border-white/10 rounded-none">
                  <span className="text-[10px] text-[#a3a3a3] uppercase block font-headline font-bold">
                    REPORTED KILLS
                  </span>
                  <span className="font-mono font-extrabold text-sm text-[#f29a38]">
                    {viewEvidenceTeam.scorecard.reported_kills ?? 0}
                  </span>
                </div>
                <div className="p-2.5 bg-[#181818] border border-white/10 rounded-none">
                  <span className="text-[10px] text-[#a3a3a3] uppercase block font-headline font-bold">
                    REPORTED RANK
                  </span>
                  <span className="font-mono font-extrabold text-sm text-[#f5c518]">
                    #{viewEvidenceTeam.scorecard.reported_placement || '?'}
                  </span>
                </div>
                <div className="p-2.5 bg-[#181818] border border-white/10 rounded-none">
                  <span className="text-[10px] text-[#a3a3a3] uppercase block font-headline font-bold">
                    SUBMISSION
                  </span>
                  <span className="font-mono font-extrabold text-xs text-white uppercase">
                    {viewEvidenceTeam.scorecard.verification_status || 'PENDING'}
                  </span>
                </div>
              </div>
            )}

            <div className="bg-[#181818] border border-white/10 rounded-none p-3 min-h-[180px] flex flex-col items-center justify-center">
              {isLoadingEvidence ? (
                <div className="flex flex-col items-center gap-2 text-xs text-[#a3a3a3]">
                  <MiniMJLoader size="lg" variant="amber" label="Signing scorecard evidence URL" />
                  <span>Signing scorecard evidence URL...</span>
                </div>
              ) : evidencePreviewUrl ? (
                <div className="w-full space-y-2">
                  <img
                    src={evidencePreviewUrl}
                    alt={`${viewEvidenceTeam.name} match scorecard proof`}
                    className="w-full max-h-72 object-contain border border-white/10 bg-[#090909]"
                  />
                  <a
                    href={evidencePreviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#f5c518] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Full-Resolution Proof</span>
                  </a>
                </div>
              ) : (
                <p className="text-xs text-[#a3a3a3] text-center">
                  No screenshot image attached to this scorecard submission.
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              {viewEvidenceTeam.scorecard && !(isSelectedFinalized && !isUnlockedForCorrection) && (
                <button
                  type="button"
                  onClick={() => handleApplyReportedScorecard(viewEvidenceTeam)}
                  className="flex-1 min-h-[44px] py-2.5 px-4 bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Apply Reported Stats</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = viewEvidenceTeam
                  setViewEvidenceTeam(null)
                  handleOpenFlagModal(target)
                }}
                disabled={isSelectedFinalized && !isUnlockedForCorrection}
                className="min-h-[44px] py-2.5 px-4 bg-[#181818] hover:bg-red-950/40 text-red-400 border border-red-800/60 rounded-none text-xs font-headline font-bold uppercase cursor-pointer disabled:opacity-40"
              >
                Flag Discrepancy
              </button>
              <button
                type="button"
                onClick={() => setViewEvidenceTeam(null)}
                className="min-h-[44px] py-2.5 px-4 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase cursor-pointer"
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
