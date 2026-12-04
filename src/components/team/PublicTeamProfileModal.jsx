import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  X,
  Shield,
  User,
  Users,
  Trophy,
  Swords,
  CheckCircle2,
  Star,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  Crown,
  Gamepad2,
  Calendar,
  ArrowRight,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase.js'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isValidUidDisplay(uid) {
  const clean = String(uid || '').trim()
  return Boolean(clean && clean !== 'N/A' && clean !== 'Not Linked' && clean !== 'UID Pending')
}

function escapeIlikePattern(val) {
  return String(val || '').replace(/[%_\\]/g, '\\$&')
}

function normalizeTeamMemberList({ dbMembers, propTeam, tournamentRosterFallback, captainName, captainUid }) {
  if (Array.isArray(dbMembers) && dbMembers.length > 0) {
    const orderWeight = { Captain: 0, Member: 1, Substitute: 2 }
    return [...dbMembers]
      .sort((a, b) => (orderWeight[a.role] ?? 9) - (orderWeight[b.role] ?? 9))
      .map((m, idx) => ({
        key: m.id || m.user_id || `db-${idx}`,
        name: m.player_name || m.name || 'Squad Player',
        role: m.role || 'Member',
        freeFireUid: m.game_uid || m.freeFireUid || 'UID Pending',
        avatarUrl: m.avatar_url || null,
      }))
  }

  if (Array.isArray(propTeam?.members) && propTeam.members.length > 0) {
    return propTeam.members.map((m, idx) => ({
      key: m.id || m.user_id || `prop-m-${idx}`,
      name: m.player_name || m.name || 'Squad Player',
      role: m.role || 'Member',
      freeFireUid: m.game_uid || m.freeFireUid || m.free_fire_uid || m.uid || 'UID Pending',
      avatarUrl: m.avatar_url || null,
    }))
  }

  const rawRoster =
    (Array.isArray(propTeam?.roster) && propTeam.roster.length > 0 && propTeam.roster) ||
    (Array.isArray(tournamentRosterFallback?.roster) &&
      tournamentRosterFallback.roster.length > 0 &&
      tournamentRosterFallback.roster) ||
    null

  if (rawRoster) {
    return rawRoster.map((m, idx) => ({
      key: m.userId || `roster-${idx}`,
      name:
        typeof m === 'string'
          ? m
          : m.canonicalIgn || m.name || m.player_name || (m.role === 'Captain' ? captainName : `Member ${idx + 1}`),
      role: m?.role || (idx === 0 ? 'Captain' : 'Member'),
      freeFireUid: m?.freeFireUid || m?.free_fire_uid || m?.gameUid || m?.game_uid || m?.uid || 'UID Pending',
      avatarUrl: null,
    }))
  }

  const rawTeammates =
    (Array.isArray(propTeam?.teammates) && propTeam.teammates.length > 0 && propTeam.teammates) ||
    (Array.isArray(tournamentRosterFallback?.teammates) &&
      tournamentRosterFallback.teammates.length > 0 &&
      tournamentRosterFallback.teammates) ||
    null

  const teammateIgns =
    propTeam?.teammateIgns ||
    tournamentRosterFallback?.teammateIgns ||
    []

  if (rawTeammates) {
    return [
      {
        key: 'captain-primary',
        name: captainName,
        role: 'Captain',
        freeFireUid: isValidUidDisplay(captainUid) ? captainUid : 'UID Pending',
        avatarUrl: null,
      },
      ...rawTeammates.map((m, idx) => ({
        key: `teammate-${idx}`,
        name:
          typeof m === 'object' && m
            ? m.name || m.player_name || teammateIgns[idx] || `Teammate ${idx + 1}`
            : teammateIgns[idx] || `Teammate ${idx + 1}`,
        role: 'Member',
        freeFireUid:
          typeof m === 'object' && m
            ? m.freeFireUid || m.free_fire_uid || m.gameUid || m.game_uid || m.uid || 'UID Pending'
            : isValidUidDisplay(m)
              ? String(m)
              : 'UID Pending',
        avatarUrl: null,
      })),
    ]
  }

  return [
    {
      key: 'captain-solo',
      name: captainName,
      role: 'Captain',
      freeFireUid: isValidUidDisplay(captainUid) ? captainUid : 'UID Pending',
      avatarUrl: null,
    },
  ]
}

export default function PublicTeamProfileModal({
  team = null,
  teamId = null,
  isLoading = false,
  error = null,
  onRetry = null,
  onClose,
}) {
  const [hydrating, setHydrating] = useState(false)
  const [hydrationError, setHydrationError] = useState(null)
  const [retryCount, setRetryCount] = useState(0)
  const [dbTeam, setDbTeam] = useState(null)
  const [dbMembers, setDbMembers] = useState([])
  const [hydratedMatches, setHydratedMatches] = useState([])
  const [matchedRosterEntry, setMatchedRosterEntry] = useState(null)
  const [copiedKey, setCopiedKey] = useState(null)
  const copyTimerRef = useRef(null)

  const shouldRender = Boolean(team || teamId || isLoading || error)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!shouldRender) return undefined
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [shouldRender, onClose])

  useEffect(() => {
    if (!shouldRender || !isSupabaseConfigured || isLoading) return undefined

    let isMounted = true

    const hydratePublicTeamProfile = async () => {
      setHydrating(true)
      setHydrationError(null)
      setDbTeam(null)
      setDbMembers([])
      setHydratedMatches([])
      setMatchedRosterEntry(null)

      try {
        const targetTeamId =
          teamId ||
          team?.teamId ||
          team?.team_id ||
          (team?.id && UUID_REGEX.test(String(team.id)) ? String(team.id) : null)
        const targetUserId =
          team?.userId && UUID_REGEX.test(String(team.userId)) ? String(team.userId) : null
        const targetTeamName = String(team?.name || team?.team || '').trim()
        const targetCaptainName = String(team?.captain || team?.captain_name || team?.player || '').trim()
        const targetCaptainUid = String(
          team?.freeFireUid || team?.free_fire_uid || team?.gameUid || team?.game_uid || ''
        ).trim()

        let resolvedTeam = null

        if (targetTeamId) {
          const { data: teamById, error: teamByIdErr } = await supabase
            .from('teams')
            .select('id, name, tag, captain_id, captain_name, description, logo_url, status, max_members, is_recruiting')
            .eq('id', targetTeamId)
            .maybeSingle()
          if (teamByIdErr) throw teamByIdErr
          resolvedTeam = teamById
        }

        if (!resolvedTeam && targetUserId) {
          const { data: teamByCap } = await supabase
            .from('teams')
            .select('id, name, tag, captain_id, captain_name, description, logo_url, status, max_members, is_recruiting')
            .eq('captain_id', targetUserId)
            .maybeSingle()
          resolvedTeam = teamByCap || null

          if (!resolvedTeam) {
            const { data: memberRow } = await supabase
              .from('team_members')
              .select('team_id')
              .eq('user_id', targetUserId)
              .eq('status', 'Active')
              .maybeSingle()
            if (memberRow?.team_id) {
              const { data: teamByMember } = await supabase
                .from('teams')
                .select('id, name, tag, captain_id, captain_name, description, logo_url, status, max_members, is_recruiting')
                .eq('id', memberRow.team_id)
                .maybeSingle()
              resolvedTeam = teamByMember || null
            }
          }
        }

        if (
          !resolvedTeam &&
          targetTeamName &&
          targetTeamName.toLowerCase() !== 'esports squad' &&
          targetTeamName.toLowerCase() !== targetCaptainName.toLowerCase()
        ) {
          const { data: teamByName } = await supabase
            .from('teams')
            .select('id, name, tag, captain_id, captain_name, description, logo_url, status, max_members, is_recruiting')
            .ilike('name', escapeIlikePattern(targetTeamName))
            .maybeSingle()
          resolvedTeam = teamByName || null
        }

        let resolvedMembers = []
        if (resolvedTeam?.id) {
          const { data: memberRows, error: memberErr } = await supabase
            .from('team_members')
            .select('id, user_id, player_name, game_uid, role, avatar_url, status')
            .eq('team_id', resolvedTeam.id)
            .eq('status', 'Active')
          if (!memberErr && Array.isArray(memberRows)) {
            resolvedMembers = memberRows
          }
        }

        let resolvedMatches = []
        let latestRosterEntry = null

        if (!Array.isArray(team?.recentMatches) && !Array.isArray(team?.tournamentHistory)) {
          const { data: tourneyRows, error: tourneyErr } = await supabase
            .from('tournaments')
            .select('id, title, game, format, status, start_date, start_time, teams_list')
            .neq('status', 'Draft')
            .order('created_at', { ascending: false })
            .limit(40)

          if (tourneyErr) throw tourneyErr

          if (Array.isArray(tourneyRows)) {
            const nameLower = (resolvedTeam?.name || targetTeamName).toLowerCase()
            const capLower = (resolvedTeam?.captain_name || targetCaptainName).toLowerCase()

            tourneyRows.forEach((tourn) => {
              const list = Array.isArray(tourn?.teams_list) ? tourn.teams_list : []
              const entry = list.find((item) => {
                if (!item) return false
                const itemUid = String(
                  item.freeFireUid || item.free_fire_uid || item.captainUid || item.gameUid || ''
                ).trim()
                const itemUserId = String(item.userId || item.user_id || '').trim()
                const itemTeamName = String(item.team || item.teamName || item.team_name || item.name || '')
                  .trim()
                  .toLowerCase()
                const itemCapName = String(item.captain || item.captain_name || item.player || '')
                  .trim()
                  .toLowerCase()

                if (targetUserId && itemUserId && itemUserId === targetUserId) return true
                if (isValidUidDisplay(targetCaptainUid) && itemUid && itemUid === targetCaptainUid) return true
                if (nameLower && itemTeamName && itemTeamName === nameLower) return true
                if (capLower && itemCapName && itemCapName === capLower) return true
                return false
              })

              if (entry) {
                if (!latestRosterEntry && (Array.isArray(entry.roster) || Array.isArray(entry.teammates))) {
                  latestRosterEntry = entry
                }
                const isCompleted = tourn.status === 'Completed' || tourn.status === 'Prize Distributed'
                const numericRank = Number(entry.rank || entry.position || 0) || null
                resolvedMatches.push({
                  id: `${tourn.id}-${entry.refId || entry.id || 'm'}`,
                  tournamentId: String(tourn.id),
                  title: tourn.title || 'Free Fire India Tournament',
                  date: tourn.start_date || 'Schedule Published',
                  mode: entry.mode || tourn.format || 'Squad',
                  status: tourn.status || 'Scheduled',
                  isCompleted,
                  rank: isCompleted ? numericRank : null,
                  kills: isCompleted ? Math.max(0, Number(entry.kills || entry.finishes || 0)) : null,
                  points: isCompleted ? Number(entry.points ?? entry.score ?? 0) : null,
                })
              }
            })
          }
        }

        if (!isMounted) return
        setDbTeam(resolvedTeam)
        setDbMembers(resolvedMembers)
        setHydratedMatches(resolvedMatches)
        setMatchedRosterEntry(latestRosterEntry)
      } catch (err) {
        console.warn('[PublicTeamProfileModal] Hydration notice:', err?.message || err)
        if (isMounted) {
          setHydrationError('Could not refresh live squad roster and match records.')
        }
      } finally {
        if (isMounted) {
          setHydrating(false)
        }
      }
    }

    Promise.resolve().then(hydratePublicTeamProfile)

    return () => {
      isMounted = false
    }
  }, [shouldRender, isLoading, team, teamId, retryCount])

  const safeTeam = useMemo(() => team || {}, [team])
  const teamName = dbTeam?.name || safeTeam.name || safeTeam.team || 'Esports Squad'
  const rawTag = dbTeam?.tag || safeTeam.tag || teamName.replace(/[^A-Za-z0-9]/g, '').substring(0, 3)
  const teamTag = (rawTag || 'SQD').toUpperCase()
  const captainName =
    dbTeam?.captain_name || safeTeam.captain || safeTeam.captain_name || safeTeam.player || 'Captain'
  const captainUid =
    dbMembers.find((m) => m.role === 'Captain')?.game_uid ||
    safeTeam.freeFireUid ||
    safeTeam.free_fire_uid ||
    safeTeam.gameUid ||
    safeTeam.game_uid ||
    ''
  const rawGame = String(safeTeam.game || '').trim()
  const gameTitle = rawGame && rawGame.toLowerCase().includes('free fire') ? rawGame : 'Free Fire India'
  const logoUrl =
    dbTeam?.logo_url ||
    safeTeam.logo_url ||
    safeTeam.logoUrl ||
    safeTeam.avatar ||
    safeTeam.avatar_url ||
    ''
  const teamMotto = dbTeam?.description || safeTeam.description || ''
  const isVerifiedSquad = dbTeam?.status === 'Verified' || safeTeam.status === 'Verified'

  const rosterMembers = useMemo(() => {
    return normalizeTeamMemberList({
      dbMembers,
      propTeam: team,
      tournamentRosterFallback: matchedRosterEntry,
      captainName,
      captainUid,
    })
  }, [dbMembers, team, matchedRosterEntry, captainName, captainUid])

  const recentMatches = useMemo(() => {
    const source = Array.isArray(safeTeam.recentMatches)
      ? safeTeam.recentMatches
      : Array.isArray(safeTeam.tournamentHistory)
        ? safeTeam.tournamentHistory
        : hydratedMatches

    return source.map((match, idx) => {
      const statusText = match.status || match.result || 'Completed'
      const isCompleted =
        typeof match.isCompleted === 'boolean'
          ? match.isCompleted
          : statusText === 'Completed' || statusText === 'Prize Distributed' || Boolean(match.rank)
      const rankNum = Number(match.rank || 0) || null
      return {
        id: match.id || `hist-${idx}`,
        tournamentId: match.tournamentId || match.tournament_id || null,
        title: match.title || match.tournament_title || 'Free Fire India Tournament',
        date: match.date || match.registered_at || 'Recorded',
        mode: match.mode || match.format || 'Squad',
        status: statusText,
        isCompleted,
        rank: isCompleted ? rankNum : null,
        resultLabel:
          match.result || (isCompleted ? (rankNum ? `Rank #${rankNum}` : 'Completed') : statusText),
        kills: match.kills != null ? Number(match.kills) : null,
        points: match.points != null ? Number(match.points) : null,
      }
    })
  }, [safeTeam.recentMatches, safeTeam.tournamentHistory, hydratedMatches])

  const participationSummary = useMemo(() => {
    const completedList = recentMatches.filter((m) => m.isCompleted)
    const activeCount = recentMatches.filter((m) => !m.isCompleted && m.status !== 'Cancelled').length
    const completedCount = completedList.length

    const propMatches = Number(safeTeam.matchesPlayed ?? safeTeam.tournamentsPlayed ?? safeTeam.matches ?? 0) || 0
    const propWins = Number(safeTeam.wins ?? 0) || 0
    const propPoints = Number(safeTeam.points ?? 0) || 0
    const propKills = Number(safeTeam.kills ?? 0) || 0

    const completedWins = completedList.filter((m) => m.rank === 1).length
    const completedKills = completedList.reduce((sum, m) => sum + (m.kills || 0), 0)
    const completedPoints = completedList.reduce((sum, m) => sum + (m.points || 0), 0)

    const effectiveCompleted = completedCount > 0 ? completedCount : propMatches
    const wins = completedCount > 0 ? completedWins : propWins
    const points = completedPoints > 0 ? completedPoints : propPoints
    const kills = completedKills > 0 ? completedKills : propKills

    const winRate =
      safeTeam.winRate ||
      (effectiveCompleted > 0 ? `${((wins / effectiveCompleted) * 100).toFixed(1)}%` : '—')

    const numericPayout = Number(safeTeam.payoutAmount || 0)
    const earnings =
      safeTeam.earnings ||
      (safeTeam.payout && safeTeam.payout !== '—'
        ? safeTeam.payout
        : numericPayout > 0
          ? `₹${numericPayout.toLocaleString('en-IN')}`
          : '—')

    let bestRank = null
    completedList.forEach((m) => {
      if (m.rank && (bestRank === null || m.rank < bestRank)) {
        bestRank = m.rank
      }
    })

    return {
      totalEntered: recentMatches.length > 0 ? recentMatches.length : propMatches,
      completedCount: effectiveCompleted,
      activeCount,
      wins,
      kills,
      points,
      winRate,
      rank: safeTeam.rank ? `#${safeTeam.rank} Standings` : bestRank ? `#${bestRank} Best` : 'Unranked',
      bestPlacement: bestRank ? `#${bestRank}` : safeTeam.rank ? `#${safeTeam.rank}` : '—',
      earnings,
    }
  }, [recentMatches, safeTeam])

  const handleCopyUid = async (uid, copyId) => {
    if (!isValidUidDisplay(uid)) return
    try {
      await navigator.clipboard.writeText(String(uid))
    } catch {
      // Clipboard fallback silently retains visual feedback
    }
    setCopiedKey(copyId)
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((prev) => (prev === copyId ? null : prev))
    }, 2000)
  }

  if (!shouldRender) return null

  const hasPermanentRoster = Boolean(dbTeam?.id || rosterMembers.length > 1)
  const showFullLoading = Boolean(isLoading)
  const showFatalError = Boolean(error && !team && !dbTeam)

  const achievements = [
    {
      title:
        participationSummary.wins > 0
          ? `${participationSummary.wins}x Tournament Winner`
          : 'Active Arena Competitor',
      icon: Trophy,
      color: 'text-[#f29a38] bg-[#f29a38]/10 border-[#f29a38]/40',
    },
    {
      title: isVerifiedSquad ? 'Verified Free Fire Squad' : 'Registered Free Fire Entry',
      icon: CheckCircle2,
      color: 'text-[#10B981] bg-[#10B981]/10 border-[#10B981]/40',
    },
    {
      title:
        participationSummary.totalEntered > 0
          ? `${participationSummary.totalEntered} Events Participated`
          : '2026 Season Contender',
      icon: Swords,
      color: 'text-[#f5c518] bg-[#f5c518]/10 border-[#f5c518]/40',
    },
  ]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto overflow-x-clip selection:bg-[#f5c518] selection:text-[#090909]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="public-team-modal-title"
        aria-busy={showFullLoading || hydrating}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-4 sm:p-6 space-y-5 shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close squad profile"
          className="absolute top-3.5 right-3.5 p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#a3a3a3] hover:text-white rounded-none bg-[#181818] border border-white/15 hover:border-[#f5c518]/60 transition-colors cursor-pointer z-10"
        >
          <X className="w-5 h-5" />
        </button>

        {showFullLoading ? (
          <div className="space-y-5 animate-pulse pt-2">
            <div className="flex items-center gap-4 border-b border-white/10 pb-5 pr-12">
              <div className="w-16 h-16 bg-[#181818] border border-white/10 rounded-none shrink-0" />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-6 w-48 bg-[#181818] rounded-none" />
                <div className="h-3.5 w-36 bg-[#181818] rounded-none" />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-16 bg-[#181818] border border-white/10 rounded-none" />
              ))}
            </div>
            <div className="space-y-2.5">
              <div className="h-4 w-36 bg-[#181818] rounded-none" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="h-16 bg-[#181818] border border-white/10 rounded-none" />
                <div className="h-16 bg-[#181818] border border-white/10 rounded-none" />
              </div>
            </div>
            <div className="h-24 bg-[#181818] border border-white/10 rounded-none" />
          </div>
        ) : showFatalError ? (
          <div className="py-10 px-4 text-center space-y-4">
            <div className="w-14 h-14 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-none flex items-center justify-center mx-auto text-[#EF4444]">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2
                id="public-team-modal-title"
                className="font-headline text-xl sm:text-2xl font-black text-white uppercase"
              >
                SQUAD PROFILE UNAVAILABLE
              </h2>
              <p className="text-xs sm:text-sm text-[#a3a3a3] font-sans leading-relaxed">
                {typeof error === 'string'
                  ? error
                  : 'We could not load this squad profile right now. Please try again.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (onRetry) {
                    onRetry()
                  } else {
                    setRetryCount((c) => c + 1)
                  }
                }}
                className="w-full sm:w-auto min-h-[44px] px-5 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-black text-xs uppercase tracking-wider rounded-none inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] px-5 bg-[#181818] hover:bg-[#27272A] border border-white/15 text-white font-headline font-bold text-xs uppercase tracking-wider rounded-none cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* 1. SQUAD HERO HEADER */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-white/10 pb-5 pr-12 sm:pr-14">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0 w-full">
                <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-none bg-[#181818] border-2 border-[#f5c518] flex items-center justify-center shrink-0 overflow-hidden">
                  {logoUrl ? (
                    <img src={logoUrl} alt={teamName} className="w-full h-full object-cover" />
                  ) : (
                    <Shield className="w-8 h-8 text-[#f5c518]" />
                  )}
                </div>

                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-extrabold bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/40 uppercase shrink-0">
                      [{teamTag}]
                    </span>
                    <h2
                      id="public-team-modal-title"
                      className="font-headline text-xl sm:text-3xl font-black text-white uppercase tracking-tight leading-none break-words"
                    >
                      {teamName}
                    </h2>
                  </div>

                  <p className="text-xs text-[#a3a3a3] flex items-center gap-x-2 gap-y-1 font-mono flex-wrap">
                    <span>
                      Captain: <strong className="text-[#f5c518]">{captainName}</strong>
                    </span>
                    <span>&bull;</span>
                    <span className="text-[#10B981] font-bold">{gameTitle}</span>
                  </p>

                  {teamMotto && (
                    <p className="text-xs text-[#A3A3A3] font-sans line-clamp-2 pt-0.5">
                      {teamMotto}
                    </p>
                  )}
                </div>
              </div>

              <div className="w-full sm:w-auto px-3.5 py-2 bg-[#181818] rounded-none border border-white/10 border-t-2 border-t-[#f29a38] flex sm:flex-col items-center justify-between sm:justify-center gap-1 shrink-0">
                <span className="text-[9px] font-mono text-[#a3a3a3] uppercase font-bold block">
                  STANDINGS RANK
                </span>
                <span className="font-headline text-sm sm:text-base font-black text-[#f29a38] block whitespace-nowrap">
                  {participationSummary.rank}
                </span>
              </div>
            </div>

            {(hydrationError || error) && (
              <div
                role="alert"
                className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-none flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
              >
                <div className="flex items-center gap-2 text-red-200 min-w-0">
                  <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0" />
                  <span className="font-sans">{error || hydrationError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => (onRetry ? onRetry() : setRetryCount((c) => c + 1))}
                  className="min-h-[44px] px-3.5 bg-[#181818] hover:bg-[#27272A] border border-[#EF4444]/50 text-white font-headline font-bold text-[11px] uppercase tracking-wider rounded-none inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#f5c518]" />
                  <span>Retry Sync</span>
                </button>
              </div>
            )}

            {/* 2. STATS & TOURNAMENT PARTICIPATION TELEMETRY GRID */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono text-xs">
              <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5 min-w-0">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">Matches</span>
                <span className="font-bold text-white text-base tabular-nums block">
                  {participationSummary.completedCount}
                </span>
              </div>

              <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5 min-w-0">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">Wins</span>
                <span className="font-bold text-[#10B981] text-base tabular-nums block">
                  {participationSummary.wins}
                </span>
              </div>

              <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5 min-w-0">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">Total Points</span>
                <span className="font-bold text-[#f5c518] text-base tabular-nums block">
                  {participationSummary.points}
                </span>
              </div>

              <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5 min-w-0">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">Win Rate</span>
                <span className="font-bold text-[#f5c518] text-base tabular-nums block">
                  {participationSummary.winRate}
                </span>
              </div>

              <div className="col-span-2 sm:col-span-1 bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5 min-w-0">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">Prize Winnings</span>
                <span className="font-bold text-[#f29a38] text-base tabular-nums truncate block">
                  {participationSummary.earnings}
                </span>
              </div>
            </div>

            {/* 3. SQUAD ACHIEVEMENTS */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono">
                <Star className="w-4 h-4 text-[#f29a38] shrink-0" />
                <span>Squad Milestones</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {achievements.map((ach, idx) => {
                  const Icon = ach.icon
                  return (
                    <div
                      key={`squad-ach-${idx}`}
                      className={`p-2.5 rounded-none border text-xs font-bold font-mono flex items-center gap-2 min-w-0 ${ach.color}`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{ach.title}</span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 4. CAPTAIN & OFFICIAL ROSTER MEMBERS (MONOSPACE UIDS + ONE-TAP COPY) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono">
                  <Users className="w-4 h-4 text-[#f5c518] shrink-0" />
                  <span>Captain &amp; Roster Members</span>
                </h3>
                <span className="text-[10px] font-mono text-[#a3a3a3] uppercase tabular-nums">
                  {rosterMembers.length} {rosterMembers.length === 1 ? 'Competitor' : 'Members'}
                </span>
              </div>

              {hydrating && rosterMembers.length <= 1 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-pulse">
                  <div className="h-16 bg-[#181818] border border-white/10 rounded-none" />
                  <div className="h-16 bg-[#181818] border border-white/10 rounded-none" />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {rosterMembers.map((m, idx) => {
                      const memberRole = m.role || 'Member'
                      const isCaptainRole = memberRole === 'Captain'
                      const isSubRole = memberRole === 'Substitute'
                      const validUid = isValidUidDisplay(m.freeFireUid)
                      const memberCopyId = `${m.key || idx}-${m.freeFireUid}`
                      const isCopied = copiedKey === memberCopyId

                      return (
                        <div
                          key={`m-roster-${memberCopyId}`}
                          className={`p-3 bg-[#181818] rounded-none border flex items-center justify-between gap-2.5 min-w-0 ${
                            isCaptainRole ? 'border-[#f29a38]/45' : 'border-white/10'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div
                              className={`w-9 h-9 rounded-none bg-[#141414] border flex items-center justify-center shrink-0 overflow-hidden ${
                                isCaptainRole
                                  ? 'border-[#f29a38]/60 text-[#f29a38]'
                                  : 'border-white/15 text-[#f5c518]'
                              }`}
                            >
                              {m.avatarUrl ? (
                                <img
                                  src={m.avatarUrl}
                                  alt={m.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : isCaptainRole ? (
                                <Crown className="w-4 h-4" />
                              ) : (
                                <User className="w-4 h-4" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-white text-xs truncate max-w-[130px] sm:max-w-[160px]">
                                  {m.name}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-none text-[9px] font-mono font-extrabold uppercase border shrink-0 ${
                                    isCaptainRole
                                      ? 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
                                      : isSubRole
                                        ? 'bg-zinc-800 text-[#a3a3a3] border-white/15'
                                        : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
                                  }`}
                                >
                                  {memberRole}
                                </span>
                              </div>
                              <div className="font-mono text-[11px] text-[#a3a3a3] tabular-nums flex items-center gap-1 truncate">
                                <Gamepad2 className="w-3 h-3 text-[#f5c518] shrink-0" />
                                <span className="truncate">
                                  {validUid ? `UID: ${m.freeFireUid}` : 'UID: Not Linked'}
                                </span>
                              </div>
                            </div>
                          </div>

                          {validUid && (
                            <button
                              type="button"
                              onClick={() => handleCopyUid(m.freeFireUid, memberCopyId)}
                              aria-label={`Copy UID for ${m.name}`}
                              className={`min-h-[44px] px-3 rounded-none border text-[10px] font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                                isCopied
                                  ? 'bg-[#10B981]/20 border-[#10B981] text-[#10B981]'
                                  : 'bg-[#141414] hover:bg-[#f5c518]/15 border-white/15 hover:border-[#f5c518] text-white hover:text-[#f5c518]'
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 shrink-0" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {!hasPermanentRoster && (
                    <div className="p-3 bg-[#181818] border border-dashed border-white/15 rounded-none text-[11px] text-[#a3a3a3] font-sans">
                      Showing primary event captain entry. Additional teammates appear here when registered under a Duo/Squad entry or permanent Free Fire squad.
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 5. TOURNAMENT PARTICIPATION SUMMARY & MATCH LOGS */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono">
                  <Swords className="w-4 h-4 text-[#f29a38] shrink-0" />
                  <span>Tournament Participation Summary</span>
                </h3>
                {recentMatches.length > 0 && (
                  <span className="text-[10px] font-mono text-[#a3a3a3] uppercase tabular-nums">
                    {participationSummary.totalEntered} Total • {participationSummary.activeCount} Active
                  </span>
                )}
              </div>

              {hydrating && recentMatches.length === 0 ? (
                <div className="space-y-2 animate-pulse">
                  <div className="h-14 bg-[#181818] border border-white/10 rounded-none" />
                  <div className="h-14 bg-[#181818] border border-white/10 rounded-none" />
                </div>
              ) : recentMatches.length === 0 ? (
                <div className="p-5 bg-[#181818] rounded-none border border-white/10 text-center space-y-2.5">
                  <Trophy className="w-7 h-7 text-[#71717A] mx-auto" />
                  <div className="space-y-1">
                    <p className="font-mono text-xs font-bold text-white uppercase">
                      No Tournament Matches Recorded Yet
                    </p>
                    <p className="text-[11px] text-[#a3a3a3] font-sans max-w-md mx-auto leading-relaxed">
                      Participate in official Free Fire India brackets to log verified placements, eliminations, and standings history.
                    </p>
                  </div>
                  <div className="pt-1">
                    <Link
                      to="/tournaments"
                      onClick={onClose}
                      className="min-h-[44px] px-5 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-black text-xs uppercase tracking-wider rounded-none inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <span>Browse Open Tournaments</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 font-mono text-xs">
                  {recentMatches.slice(0, 6).map((match) => (
                    <div
                      key={`rec-m-${match.id}`}
                      className="p-3 bg-[#181818] rounded-none border border-white/10 hover:border-[#f5c518]/40 transition-colors flex flex-col xs:flex-row xs:items-center justify-between gap-2.5 min-w-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        {match.tournamentId ? (
                          <Link
                            to={`/tournaments/${match.tournamentId}`}
                            onClick={onClose}
                            className="font-bold text-white hover:text-[#f5c518] transition-colors block truncate"
                          >
                            {match.title}
                          </Link>
                        ) : (
                          <span className="font-bold text-white block truncate">{match.title}</span>
                        )}
                        <div className="text-[10px] text-[#a3a3a3] flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-[#f5c518] shrink-0" />
                            <span>{match.date}</span>
                          </span>
                          <span>&bull;</span>
                          <span>{match.mode}</span>
                        </div>
                      </div>

                      <div className="flex xs:flex-col items-center xs:items-end justify-between xs:justify-center gap-1.5 border-t xs:border-t-0 border-white/10 pt-2 xs:pt-0 shrink-0">
                        <span
                          className={`font-extrabold ${
                            match.rank === 1
                              ? 'text-[#f5c518]'
                              : match.isCompleted
                                ? 'text-[#10B981]'
                                : 'text-[#f29a38]'
                          }`}
                        >
                          {match.resultLabel}
                        </span>
                        <span className="text-[10px] text-[#a3a3a3] tabular-nums">
                          {match.isCompleted
                            ? `${match.points ?? 0} PTS • ${match.kills ?? 0} Kills`
                            : match.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
