import { useState, useEffect, useMemo, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTournaments } from '../contexts/TournamentContext'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { fetchAllUserPrizeCredits } from '../services/walletService'
import {
  createEmptyHydratedHistory,
  hydratePlayerCompetitiveHistory,
  classifyUserTournaments,
  resolveAuthoritativeTournamentResult,
  computeAuthoritativePlayerStats,
  getConfirmedTournamentPrizeDetail,
  getTournamentRefundInfo,
  getPlayerTeamFromTournament,
} from '../services/playerStatsService'
import TournamentScoresheetModal from '../components/profile/TournamentScoresheetModal'
import PlayerHubNav from '../components/profile/PlayerHubNav'
import {
  ArrowLeft,
  Trophy,
  Search,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Gamepad2,
  Calendar,
  Award,
  Medal,
  Flame,
  Wallet,
  AlertCircle,
  RefreshCw,
  ChevronRight,
  Ban,
  Radio,
  FileText
} from 'lucide-react'

export default function TournamentHistoryPage() {
  const { user, profile, loading: authLoading } = useAuth()
  const { tournaments, isUserRegistered, loading: tournamentsLoading } = useTournaments()

  // Tab, Search & Modal State: 'ALL' | 'ACTIVE' | 'COMPLETED'
  const [filterTab, setFilterTab] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [copiedUid, setCopiedUid] = useState(false)
  const [selectedModalTournamentId, setSelectedModalTournamentId] = useState(null)

  // 1. Authoritative Verification Status (public.profiles.verification_status)
  const [verifiedState, setVerifiedState] = useState({ userId: null, isVerified: false })

  useEffect(() => {
    if (!user?.id) return

    let isMounted = true

    async function checkVerification() {
      if (!isSupabaseConfigured) {
        const metaStatus = user?.user_metadata?.verification_status
        const profStatus = profile?.verification_status
        if (isMounted) {
          setVerifiedState({
            userId: user.id,
            isVerified: metaStatus === 'Verified' || profStatus === 'Verified',
          })
        }
        return
      }

      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('verification_status')
          .eq('id', user.id)
          .maybeSingle()

        if (isMounted) {
          if (!error && data?.verification_status === 'Verified') {
            setVerifiedState({ userId: user.id, isVerified: true })
          } else if (profile?.verification_status === 'Verified') {
            setVerifiedState({ userId: user.id, isVerified: true })
          } else {
            setVerifiedState({ userId: user.id, isVerified: false })
          }
        }
      } catch (err) {
        console.warn('[TournamentHistory verification check warn]:', err)
        if (isMounted) {
          setVerifiedState({
            userId: user.id,
            isVerified: profile?.verification_status === 'Verified',
          })
        }
      }
    }

    checkVerification()

    return () => {
      isMounted = false
    }
  }, [user?.id, user?.user_metadata?.verification_status, profile?.verification_status])

  const isVerified = Boolean(
    user?.id &&
      (verifiedState.userId === user.id
        ? verifiedState.isVerified
        : profile?.verification_status === 'Verified')
  )

  // 2. User Identity Details (Strictly Free Fire India only)
  const meta = user?.user_metadata || {}
  const displayName = meta.username || profile?.username || meta.full_name || user?.email?.split('@')[0] || 'Player'
  const freeFireUid = meta.freeFireUid || meta.game_uid || profile?.game_uid || ''
  const avatarUrl =
    meta.avatar_url ||
    meta.avatarUrl ||
    profile?.avatar_url ||
    `https://api.dicebear.com/7.x/bottts/svg?seed=${user?.id || 'player'}&backgroundColor=0d0e15`

  const handleCopyUid = () => {
    if (!freeFireUid) return
    navigator.clipboard.writeText(freeFireUid)
    setCopiedUid(true)
    setTimeout(() => setCopiedUid(false), 2000)
  }

  // 3. Authoritative Competitive History Hydration
  const [hydratedState, setHydratedState] = useState(() => createEmptyHydratedHistory())

  useEffect(() => {
    if (!user?.id || tournamentsLoading) return

    let isMounted = true

    async function loadAuthoritativeHistory() {
      try {
        const hydrated = await hydratePlayerCompetitiveHistory({
          userId: user.id,
          user,
          freeFireUid,
          tournaments,
          isUserRegistered,
          fetchPrizeCreditsFn: async () => {
            const credits = await fetchAllUserPrizeCredits(user.id)
            return Array.isArray(credits)
              ? credits.filter(
                  (t) =>
                    t.transaction_type === 'PRIZE_CREDIT' &&
                    t.direction === 'CREDIT'
                )
              : []
          },
          fetchRefundsFn: async () => {
            if (!isSupabaseConfigured) return []
            const { data, error } = await supabase
              .from('tournament_refunds')
              .select('id, tournament_id, registration_id, amount, currency, status, reason, wallet_ledger_id, created_at, completed_at')
              .eq('user_id', user.id)
              .order('created_at', { ascending: false })
            if (error) {
              console.warn('[TournamentHistory loadRefunds warning]:', error.message)
              return []
            }
            return Array.isArray(data) ? data : []
          },
        })

        if (isMounted) {
          setHydratedState(hydrated)
        }
      } catch (err) {
        console.warn('[TournamentHistory loadAuthoritativeHistory exception]:', err)
        if (isMounted) {
          setHydratedState(createEmptyHydratedHistory(user.id))
        }
      }
    }

    loadAuthoritativeHistory()

    return () => {
      isMounted = false
    }
  }, [user, freeFireUid, tournaments, isUserRegistered, tournamentsLoading])

  const hydratedHistory = useMemo(
    () => (user?.id && hydratedState.userId === user.id ? hydratedState : createEmptyHydratedHistory()),
    [user, hydratedState]
  )
  const isEarningsLoading = Boolean(user?.id && (tournamentsLoading || hydratedState.userId !== user.id))

  // 4. User Registered Tournaments & Status Classification
  const classifiedTournaments = useMemo(() => {
    return classifyUserTournaments(tournaments, {
      isUserRegistered: (id) => isUserRegistered(id, user?.email || user?.id || meta.username),
      user,
      registrationTournamentIds: hydratedHistory.registrationTournamentIds,
    })
  }, [tournaments, isUserRegistered, user, meta.username, hydratedHistory.registrationTournamentIds])

  const userRegistrations = classifiedTournaments.all

  // Completed tournaments with confirmed results
  const completedTournaments = useMemo(() => {
    return classifiedTournaments.completed.filter((t) => t.status === 'Completed')
  }, [classifiedTournaments.completed])

  const completedTournamentsCount = completedTournaments.length

  // Helper to resolve player's team record from tournament result fallback
  const getPlayerTeam = useCallback(
    (tournament) => {
      return getPlayerTeamFromTournament(tournament, { user, freeFireUid })
    },
    [user, freeFireUid]
  )

  const resolvedResultByTournamentId = useMemo(() => {
    const map = new Map()
    userRegistrations.forEach((t) => {
      const resolved = resolveAuthoritativeTournamentResult(t, {
        ...hydratedHistory,
        user,
        freeFireUid,
      })
      if (t.status === 'Completed' && resolved.source === 'none') {
        const myTeam = getPlayerTeam(t)
        if (myTeam) {
          map.set(String(t.id), {
            ...resolved,
            source: 'teams_list',
            rank: myTeam?.rank || myTeam?.position || null,
            kills: Number(myTeam?.kills || myTeam?.finishes || 0),
          })
          return
        }
      }
      map.set(String(t.id), resolved)
    })
    return map
  }, [userRegistrations, hydratedHistory, user, freeFireUid, getPlayerTeam])

  const completedRefundTournamentIds = hydratedHistory.completedRefundTournamentIds
  const prizeCreditsList = hydratedHistory.prizeCredits

  const authoritativeStats = useMemo(() => {
    return computeAuthoritativePlayerStats({
      completedTournaments,
      resolvedResultByTournamentId,
      prizeCredits: prizeCreditsList,
    })
  }, [completedTournaments, resolvedResultByTournamentId, prizeCreditsList])

  // 5. Summary Telemetry Metric Calculations
  // a) TOTAL WON: Strictly public.wallet_ledger PRIZE_CREDIT + CREDIT via fetchAllUserPrizeCredits
  const totalWonAmount = authoritativeStats.authoritativeEarnings

  const { podiumRate } = authoritativeStats

  const activeTournamentsCount = classifiedTournaments.active.length

  // c) TOTAL KILLS: confirmed eliminations in completed tournaments results only
  const totalKills = authoritativeStats.totalKills

  // 6. Filter & Search Logic (supports title, format, and resolved rank/status)
  const filteredTournaments = useMemo(() => {
    const normalizedQuery = searchQuery.toLowerCase().trim()

    return userRegistrations.filter((t) => {
      const resolved = resolvedResultByTournamentId.get(String(t.id))
      const rankLabel = resolved?.rank ? `#${resolved.rank}` : ''
      const matchesSearch =
        !normalizedQuery ||
        (t.title && t.title.toLowerCase().includes(normalizedQuery)) ||
        (t.format && String(t.format).toLowerCase().includes(normalizedQuery)) ||
        (rankLabel && rankLabel.toLowerCase().includes(normalizedQuery))

      if (!matchesSearch) return false

      const status = t.status || ''

      if (filterTab === 'ACTIVE') {
        // Active / upcoming / in-progress registrations
        return status !== 'Completed' && status !== 'Cancelled'
      }

      if (filterTab === 'COMPLETED') {
        // Completed tournaments with confirmed results
        return status === 'Completed'
      }

      // 'ALL' tab includes all user registrations (Active, Completed, Cancelled)
      return true
    })
  }, [userRegistrations, resolvedResultByTournamentId, filterTab, searchQuery])

  const selectedModalData = useMemo(() => {
    if (!selectedModalTournamentId) return null
    const tournament = userRegistrations.find((t) => String(t.id) === String(selectedModalTournamentId))
    if (!tournament) return null

    const isCompleted = tournament.status === 'Completed'
    const isCancelled = tournament.status === 'Cancelled'

    return {
      tournament,
      resolvedResult: resolvedResultByTournamentId.get(String(tournament.id)) || null,
      prizeDetail: isCompleted ? getConfirmedTournamentPrizeDetail(tournament.id, prizeCreditsList) : null,
      refundInfo: isCancelled
        ? getTournamentRefundInfo(tournament, {
            refundByTournamentId: hydratedHistory.refundByTournamentId,
            registrationByTournamentId: hydratedHistory.registrationByTournamentId,
          })
        : null,
    }
  }, [
    selectedModalTournamentId,
    userRegistrations,
    resolvedResultByTournamentId,
    prizeCreditsList,
    hydratedHistory.refundByTournamentId,
    hydratedHistory.registrationByTournamentId,
  ])

  // Helper for date formatting
  const formatTournamentDate = (t) => {
    const rawDate = t.start_date || t.startDate || t.match_date || t.created_at
    if (!rawDate) return '—'
    try {
      const d = new Date(rawDate)
      if (isNaN(d.getTime())) return String(rawDate)
      const formattedDate = d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
      const time = t.start_time || t.startTime || t.match_time
      return time ? `${formattedDate} • ${time}` : formattedDate
    } catch {
      return String(rawDate)
    }
  }

  // Helper to render placement badge for completed tournaments
  const renderPlacementBadge = (rank) => {
    const numRank = Number(rank)
    if (!numRank || numRank <= 0) {
      return (
        <span className="text-[11px] font-mono font-bold text-[#A1A1AA] bg-[#18181B] px-2 py-0.5 rounded-none border border-[#27272A]">
          UNRANKED
        </span>
      )
    }

    if (numRank === 1) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-none text-[11px] font-mono font-black uppercase bg-[#FFB900]/15 text-[#FFB900] border border-[#FFB900]/40 shadow-none">
          <Trophy className="w-3.5 h-3.5 text-[#FFB900]" />
          <span>#1 CHAMPION</span>
        </span>
      )
    }

    if (numRank === 2) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-none text-[11px] font-mono font-black uppercase bg-white/10 text-white border border-white/30">
          <Medal className="w-3.5 h-3.5 text-zinc-300" />
          <span>#2 RUNNER-UP</span>
        </span>
      )
    }

    if (numRank === 3) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-none text-[11px] font-mono font-black uppercase bg-[#FF8C00]/15 text-[#FF8C00] border border-[#FF8C00]/40">
          <Award className="w-3.5 h-3.5 text-[#FF8C00]" />
          <span>#3 PODIUM</span>
        </span>
      )
    }

    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-none text-[11px] font-mono font-bold uppercase bg-[#18181B] text-[#A1A1AA] border border-[#27272A]">
        #{numRank} FINISH
      </span>
    )
  }

  // Helper to render status badge for non-completed tournaments
  const renderStatusBadge = (t) => {
    const status = t.status || ''

    if (status === 'Cancelled') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase bg-red-500/10 text-red-500 border border-red-500/30">
          <Ban className="w-3 h-3" />
          <span>CANCELLED</span>
        </span>
      )
    }

    if (status === 'Live' || status === 'Live Now' || status === 'In Progress' || status === 'Underway') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase bg-[#FF8C00]/15 text-[#FF8C00] border border-[#FF8C00]/40 animate-pulse">
          <Radio className="w-3 h-3 text-[#FF8C00]" />
          <span>LIVE NOW</span>
        </span>
      )
    }

    if (status === 'Registration Open') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30">
          <CheckCircle2 className="w-3 h-3" />
          <span>REGISTERED</span>
        </span>
      )
    }

    if (status === 'Results Pending') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30">
          <RefreshCw className="w-3 h-3 animate-spin" />
          <span>RESULTS PENDING</span>
        </span>
      )
    }

    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-none text-[10px] font-mono font-bold uppercase bg-[#18181B] text-[#A1A1AA] border border-[#27272A]">
        {status || 'UPCOMING'}
      </span>
    )
  }

  // Loading State Skeleton
  if (authLoading || tournamentsLoading) {
    return (
      <div className="bg-[#000000] text-white min-h-screen pb-20 antialiased font-mono">
        <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
          <div className="h-6 w-36 bg-[#18181B] rounded-none animate-pulse" />
          <div className="h-28 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
          <div className="grid grid-cols-3 gap-3">
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
          </div>
          <div className="space-y-3">
            <div className="h-24 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-24 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-24 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
          </div>
        </main>
      </div>
    )
  }

  // Error State fallback if tournaments data failed to load
  if (!Array.isArray(tournaments)) {
    return (
      <div className="bg-[#000000] text-white min-h-screen pb-20 antialiased font-mono flex items-center justify-center p-4">
        <div className="max-w-md w-full text-center p-8 bg-[#111215] border border-red-500/30 rounded-none space-y-4">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            TOURNAMENT HISTORY UNAVAILABLE
          </h2>
          <p className="text-xs text-[#A1A1AA] font-sans">
            Please try again later.
          </p>
          <Link
            to="/profile"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] text-xs font-bold text-[#FFB900] hover:bg-[#27272A] transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Profile</span>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-[#000000] text-white min-h-screen pb-24 antialiased font-mono selection:bg-[#FFB900]/20 selection:text-[#FFB900]">
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">

        {/* ================================================== */}
        {/* 1. TOP NAVIGATION & BREADCRUMB                     */}
        {/* ================================================== */}
        <div className="flex items-center justify-between">
          <Link
            to="/profile"
            className="min-h-[44px] inline-flex items-center gap-2 text-xs font-bold text-[#A1A1AA] hover:text-[#FFB900] uppercase tracking-wider transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
            <span>Return to Profile</span>
          </Link>

          <span className="px-2 py-0.5 rounded-none text-[10px] font-extrabold uppercase tracking-widest bg-[#18181B] text-[#FF8C00] border border-[#27272A]">
            FREE FIRE INDIA
          </span>
        </div>

        <PlayerHubNav />

        {/* ================================================== */}
        {/* 2. PLAYER IDENTITY & PAGE TITLE HEADER             */}
        {/* ================================================== */}
        <header
          aria-label="Tournament History Header"
          className="p-4 sm:p-5 rounded-none bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] relative overflow-hidden shadow-none"
        >
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative w-12 h-12 rounded-none bg-[#18181B] border border-[#27272A] flex items-center justify-center overflow-hidden shrink-0">
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-xl sm:text-2xl text-white tracking-[0.04em] uppercase">
                    TOURNAMENT HISTORY
                  </h1>
                  {isVerified && (
                    <span
                      title="Authoritatively Verified Player"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none text-[10px] font-bold bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/30"
                    >
                      <ShieldCheck className="w-3 h-3 text-[#10B981]" />
                      <span>VERIFIED</span>
                    </span>
                  )}
                </div>

                <p className="text-[11px] font-mono uppercase tracking-widest text-[#A1A1AA]">
                  COMPETITIVE PARTICIPATION & RESULTS
                </p>
              </div>
            </div>

            {/* Free Fire India Identity Pill */}
            <div className="flex items-center gap-2 bg-[#18181B] border border-[#27272A] rounded-none px-3 py-2 text-xs shrink-0">
              <div className="w-2 h-2 rounded-none bg-[#FFB900]" />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] text-[#A1A1AA] uppercase font-bold tracking-wider">
                  FF INDIA UID
                </span>
                <span className="text-white font-bold font-mono tracking-wider truncate">
                  {freeFireUid || 'Not Linked'}
                </span>
              </div>
              {freeFireUid && (
                <button
                  type="button"
                  onClick={handleCopyUid}
                  title="Copy Free Fire India UID"
                  className="ml-1 min-w-[44px] min-h-[44px] flex items-center justify-center hover:text-[#FFB900] text-[#A1A1AA] transition-colors cursor-pointer"
                  aria-label="Copy UID"
                >
                  {copiedUid ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>
        </header>

        {/* ================================================== */}
        {/* 3. SUMMARY TELEMETRY BAR (3 COMPACT METRICS)       */}
        {/* ================================================== */}
        <section
          aria-label="Competitive Summary Telemetry"
          className="grid grid-cols-3 gap-2 sm:gap-4"
        >
          {/* TOTAL WON */}
          <div className="min-w-0 p-2.5 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#FFB900]/40 transition-all shadow-none">
            <div className="flex items-center justify-between gap-1 text-[#A1A1AA] text-[9px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span className="truncate">TOTAL WON</span>
              <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#FFB900] shrink-0" />
            </div>
            <div className="font-sans font-black text-sm sm:text-xl text-[#FFB900] tracking-tight tabular-nums truncate">
              {isEarningsLoading ? (
                <span className="inline-block w-12 h-5 bg-[#18181B] rounded-none animate-pulse" />
              ) : totalWonAmount !== null ? (
                `₹${totalWonAmount.toLocaleString('en-IN')}`
              ) : (
                '—'
              )}
            </div>
            <div className="text-[9px] sm:text-[10px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              Authoritative Prizes
            </div>
          </div>

          {/* PODIUM RATE */}
          <div className="min-w-0 p-2.5 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#FF8C00]/40 transition-all shadow-none">
            <div className="flex items-center justify-between gap-1 text-[#A1A1AA] text-[9px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span className="truncate">PODIUM RATE</span>
              <Trophy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#FF8C00] shrink-0" />
            </div>
            <div className="font-sans font-black text-sm sm:text-xl text-[#FF8C00] tracking-tight tabular-nums truncate">
              {podiumRate}
            </div>
            <div className="text-[9px] sm:text-[10px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              Top 3 Finishes
            </div>
          </div>

          {/* TOTAL KILLS */}
          <div className="min-w-0 p-2.5 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#10B981]/40 transition-all shadow-none">
            <div className="flex items-center justify-between gap-1 text-[#A1A1AA] text-[9px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span className="truncate">TOTAL KILLS</span>
              <Flame className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#10B981] shrink-0" />
            </div>
            <div className="font-sans font-black text-sm sm:text-xl text-[#10B981] tracking-tight tabular-nums truncate">
              {totalKills}
            </div>
            <div className="text-[9px] sm:text-[10px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              Confirmed Eliminations
            </div>
          </div>
        </section>

        {/* ================================================== */}
        {/* 4. FILTERS & SEARCH CONTROLS                       */}
        {/* ================================================== */}
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* Tabs: ALL | ACTIVE | COMPLETED */}
          <div
            role="tablist"
            aria-label="Tournament Filter Tabs"
            className="flex items-center gap-1 bg-[#111215] p-1 rounded-none border border-[#27272A] text-xs font-bold overflow-x-auto scrollbar-none max-w-full"
          >
            <button
              role="tab"
              aria-selected={filterTab === 'ALL'}
              onClick={() => setFilterTab('ALL')}
              className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-none whitespace-nowrap transition-all cursor-pointer uppercase tracking-wider shrink-0 ${
                filterTab === 'ALL'
                  ? 'bg-[#FFB900] text-black font-extrabold shadow-none'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              All ({userRegistrations.length})
            </button>
            <button
              role="tab"
              aria-selected={filterTab === 'ACTIVE'}
              onClick={() => setFilterTab('ACTIVE')}
              className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-none whitespace-nowrap transition-all cursor-pointer uppercase tracking-wider shrink-0 ${
                filterTab === 'ACTIVE'
                  ? 'bg-[#FFB900] text-black font-extrabold shadow-none'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              Active ({activeTournamentsCount})
            </button>
            <button
              role="tab"
              aria-selected={filterTab === 'COMPLETED'}
              onClick={() => setFilterTab('COMPLETED')}
              className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-none whitespace-nowrap transition-all cursor-pointer uppercase tracking-wider shrink-0 ${
                filterTab === 'COMPLETED'
                  ? 'bg-[#FFB900] text-black font-extrabold shadow-none'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              Completed ({completedTournamentsCount})
            </button>
          </div>

          {/* Search Box */}
          <div className="relative flex-1 sm:max-w-sm">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, format, or rank..."
              aria-label="Search tournament name, format, or rank"
              className="w-full bg-[#111215] border border-[#27272A] rounded-none pl-9 pr-4 py-2 text-xs text-white placeholder-[#71717A] focus:border-[#FFB900] focus:outline-none min-h-[44px] sm:min-h-[38px] transition-colors"
            />
            <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        {/* ================================================== */}
        {/* 5. TOURNAMENT HISTORY LIST                         */}
        {/* ================================================== */}
        {userRegistrations.length === 0 ? (
          /* Empty State: Player has zero registered tournaments */
          <div
            aria-label="No Tournament History"
            className="py-12 sm:py-14 text-center border border-[#27272A] border-t-2 border-t-[#FFB900] bg-[#111215] rounded-none p-5 sm:p-6 space-y-4 font-mono"
          >
            <Trophy className="w-10 h-10 text-[#FFB900] mx-auto" />
            <div className="space-y-1.5">
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                NO TOURNAMENT HISTORY
              </h2>
              <p className="text-xs text-[#A1A1AA] font-sans max-w-md mx-auto leading-relaxed">
                {!freeFireUid
                  ? 'You have not linked a 10-digit Free Fire India UID or joined a tournament yet. Complete your identity or book a slot to start recording match results.'
                  : 'You have not registered for any Free Fire India tournaments yet. Book a Solo, Duo, or Squad slot to track room credentials, placements, and prize credits here.'}
              </p>
            </div>
            <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <Link
                to="/tournaments"
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#FFB900] text-black text-xs font-black uppercase tracking-wider hover:bg-[#FFC933] transition-all"
              >
                <span>Browse Tournaments</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
              {!freeFireUid ? (
                <Link
                  to="/profile/edit"
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-white text-xs font-bold uppercase tracking-wider transition-all"
                >
                  <span>Complete Player Identity</span>
                </Link>
              ) : (
                <Link
                  to="/profile/team"
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-white text-xs font-bold uppercase tracking-wider transition-all"
                >
                  <span>Manage Squad</span>
                </Link>
              )}
            </div>
          </div>
        ) : filteredTournaments.length === 0 ? (
          /* Empty State: Filter or search produced no matches */
          <div
            aria-label="No Matching Tournaments"
            className="py-12 sm:py-14 text-center border border-[#27272A] border-t-2 border-t-[#FFB900] bg-[#111215] rounded-none p-5 sm:p-6 space-y-4 font-mono"
          >
            <Search className="w-10 h-10 text-[#FFB900] mx-auto" />
            <div className="space-y-1.5">
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                NO MATCHING TOURNAMENTS
              </h2>
              <p className="text-xs text-[#A1A1AA] font-sans max-w-md mx-auto leading-relaxed">
                {searchQuery.trim()
                  ? `No tournament entries matched "${searchQuery.trim()}" under the ${filterTab} filter.`
                  : `You currently have no tournament records under the ${filterTab} tab.`}
              </p>
            </div>
            <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setFilterTab('ALL')
                  setSearchQuery('')
                }}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#FFB900] text-black hover:bg-[#FFC933] text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
              >
                <span>Clear Filters</span>
              </button>
              <Link
                to="/tournaments"
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-white text-xs font-bold uppercase tracking-wider transition-all"
              >
                <span>Browse Tournaments</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <section
            aria-label="Tournament Records List"
            className="space-y-3"
          >
            {filteredTournaments.map((t) => {
              const isCompleted = t.status === 'Completed'
              const isCancelled = t.status === 'Cancelled'
              const resolvedResult = resolvedResultByTournamentId.get(String(t.id))
              const myTeam = resolvedResult?.fallbackTeam || getPlayerTeam(t)
              const refundInfo = isCancelled
                ? getTournamentRefundInfo(t, {
                    refundByTournamentId: hydratedHistory.refundByTournamentId,
                    registrationByTournamentId: hydratedHistory.registrationByTournamentId,
                  })
                : null
              const hasRefund =
                isCancelled &&
                (Boolean(refundInfo?.hasCompletedRefund) || completedRefundTournamentIds.has(String(t.id)))

              // Confirmed metrics for completed tournament results
              const rank = isCompleted ? (resolvedResult?.rank ?? (myTeam?.rank || myTeam?.position) ?? null) : null
              const kills = isCompleted
                ? Number(resolvedResult?.kills ?? (myTeam?.kills || myTeam?.finishes || 0))
                : null
              const resolvedTeamName = resolvedResult?.teamName || myTeam?.teamName
              const lobbySlot = resolvedResult?.lobbySlot ?? null
              // Authoritative individual tournament prize: strictly from matched wallet_ledger PRIZE_CREDIT, NEVER from teams_list.prize
              const confirmedPrize = isCompleted ? (getConfirmedTournamentPrizeDetail(t.id, prizeCreditsList)?.amount ?? null) : null
              const isPodium = isCompleted && rank !== null && Number(rank) >= 1 && Number(rank) <= 3

              const cardAccentBorder = isCancelled
                ? 'border-l-4 border-l-red-500 hover:border-red-500/70'
                : isCompleted
                  ? isPodium
                    ? 'border-l-4 border-l-[#FFB900] hover:border-[#FFB900]/70'
                    : 'border-l-4 border-l-zinc-700 hover:border-[#FFB900]/50'
                  : 'border-l-4 border-l-emerald-500 hover:border-emerald-500/70'

              return (
                <article
                  key={t.id}
                  className={`p-4 sm:p-4.5 rounded-none bg-[#111215] border border-[#27272A] ${cardAccentBorder} transition-all shadow-none space-y-3 font-mono`}
                >
                  {/* Top Row: Tournament Title, Game, Format & Status/Placement */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                    <div className="space-y-1 min-w-0 sm:max-w-[72%]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-sm sm:text-base font-bold text-white tracking-wide truncate max-w-full">
                          {t.title}
                        </h2>
                        <span className="px-1.5 py-0.5 rounded-none text-[9px] font-bold bg-[#FF8C00]/10 text-[#FF8C00] border border-[#FF8C00]/20 uppercase shrink-0">
                          FREE FIRE INDIA
                        </span>
                        {t.format && (
                          <span className="px-1.5 py-0.5 rounded-none text-[9px] font-bold bg-[#18181B] text-[#A1A1AA] border border-[#27272A] uppercase shrink-0">
                            {t.format}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-[10px] text-[#A1A1AA] flex-wrap">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-[#71717A]" />
                          <span>{formatTournamentDate(t)}</span>
                        </span>
                        {resolvedTeamName && (
                          <span className="flex items-center gap-1 text-[#A1A1AA]">
                            <Gamepad2 className="w-3 h-3 text-[#71717A]" />
                            <span className="truncate max-w-[150px]">{resolvedTeamName}</span>
                          </span>
                        )}
                        {lobbySlot && (
                          <span className="text-[#FFB900] font-bold">
                            Slot #{String(lobbySlot).padStart(2, '0')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Status, Placement & Prize Pill */}
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {isCompleted && confirmedPrize !== null && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none text-[10px] font-bold uppercase bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/40 tabular-nums">
                          ₹{Math.floor(confirmedPrize).toLocaleString('en-IN')} WON
                        </span>
                      )}
                      {isCompleted ? (
                        renderPlacementBadge(rank)
                      ) : (
                        renderStatusBadge(t)
                      )}
                    </div>
                  </div>

                  {/* Middle Row: Telemetry Data Grid (Hierarchy: RESULT -> PERFORMANCE -> PRIZE) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    {isCompleted ? (
                      <>
                        {/* PLACEMENT */}
                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A]">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            Placement
                          </span>
                          <span className="text-xs font-black text-white tabular-nums">
                            {rank ? `#${rank}` : '—'}
                          </span>
                        </div>

                        {/* KILLS */}
                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A]">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            Kills
                          </span>
                          <span className="text-xs font-black text-[#10B981] tabular-nums">
                            {kills !== null ? `${kills} Kills` : '—'}
                          </span>
                        </div>

                        {/* PRIZE WON */}
                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A]">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            Prize Won
                          </span>
                          <span className="text-xs font-black text-[#FFB900] tabular-nums">
                            {confirmedPrize !== null ? `₹${confirmedPrize.toLocaleString('en-IN')}` : '—'}
                          </span>
                        </div>

                        {/* STATUS */}
                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A]">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            State
                          </span>
                          <span className="text-xs font-bold text-[#10B981]">
                            Official Result
                          </span>
                        </div>
                      </>
                    ) : isCancelled ? (
                      <>
                        {/* CANCELLED STATE METRICS */}
                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A] col-span-2 space-y-1">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            Tournament Status
                          </span>
                          <span className="text-xs font-bold text-red-500 block">
                            Cancelled by Organizer
                          </span>
                          {refundInfo?.reason && (
                            <span className="text-[10px] font-sans text-[#A1A1AA] block line-clamp-2">
                              {refundInfo.reason}
                            </span>
                          )}
                        </div>

                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A] col-span-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                              Wallet Refund Status (Separate from Prizes)
                            </span>
                            <span className="text-xs font-bold text-white block">
                              {hasRefund ? (
                                <span className="text-[#10B981] inline-flex items-center gap-1 flex-wrap">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>REFUNDED TO WALLET</span>
                                  {refundInfo?.amount != null && refundInfo.amount > 0 && (
                                    <span className="font-black">
                                      (+₹{Math.floor(refundInfo.amount).toLocaleString('en-IN')})
                                    </span>
                                  )}
                                </span>
                              ) : refundInfo?.isPendingRefund ? (
                                <span className="text-[#FFB900]">Refund Pending</span>
                              ) : refundInfo?.isFailedRefund ? (
                                <span className="text-red-400">Refund Failed</span>
                              ) : (
                                <span className="text-[#A1A1AA]">No refund required</span>
                              )}
                            </span>
                            {hasRefund && refundInfo?.walletLedgerId && (
                              <span
                                className="text-[10px] text-[#71717A] block truncate"
                                title={refundInfo.walletLedgerId}
                              >
                                Ledger Ref: {String(refundInfo.walletLedgerId).slice(0, 10)}
                              </span>
                            )}
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        {/* ACTIVE / UPCOMING TOURNAMENT METRICS (NO fake placement/kills/prize) */}
                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A]">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            Prize Pool
                          </span>
                          <span className="text-xs font-bold text-[#FFB900]">
                            {t.prize_pool || t.prizePool || '—'}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A]">
                          <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                            Entry Fee
                          </span>
                          <span className="text-xs font-bold text-white">
                            {t.entry_fee || t.entryFee || 'Free'}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-none bg-[#18181B] border border-[#27272A] col-span-2 flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[9px] uppercase tracking-wider text-[#A1A1AA] block">
                              Registration State
                            </span>
                            <span className="text-xs font-bold text-[#10B981] flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {lobbySlot ? `Slot #${String(lobbySlot).padStart(2, '0')} Confirmed` : 'Slot Confirmed'}
                              </span>
                            </span>
                          </div>
                          {t.room_status === 'Published' && (
                            <span className="px-2 py-0.5 rounded-none text-[9.5px] font-bold bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30 shrink-0">
                              Room Ready
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Bottom Row: Action / Modal / Detail Navigation */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#27272A]/60 text-xs">
                    <span className="text-[10px] text-[#A1A1AA]">
                      ID: <span className="font-mono text-[#A1A1AA]">{String(t.id).substring(0, 8)}</span>
                    </span>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setSelectedModalTournamentId(t.id)}
                        className="min-h-[44px] sm:min-h-[32px] px-3 py-1 bg-[#18181B] hover:bg-[#27272A] border border-[#27272A] hover:border-[#FFB900]/50 text-white font-bold text-[11px] uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#FFB900]" />
                        <span>
                          {isCompleted ? 'Scoresheet' : isCancelled ? 'Refund Receipt' : 'Room Info'}
                        </span>
                      </button>

                      <Link
                        to={`/tournaments/${t.id}`}
                        className="min-h-[44px] sm:min-h-[32px] px-2 inline-flex items-center gap-1 text-[#FFB900] hover:text-[#FFC933] font-bold uppercase tracking-wider transition-colors"
                      >
                        <span>View Tournament</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
        )}

      </main>

      <TournamentScoresheetModal
        isOpen={Boolean(selectedModalData)}
        tournament={selectedModalData?.tournament || null}
        resolvedResult={selectedModalData?.resolvedResult || null}
        prizeDetail={selectedModalData?.prizeDetail || null}
        refundInfo={selectedModalData?.refundInfo || null}
        onClose={() => setSelectedModalTournamentId(null)}
      />
    </div>
  )
}
