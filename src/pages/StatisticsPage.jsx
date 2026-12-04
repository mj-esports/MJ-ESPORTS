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
  getPlayerTeamFromTournament,
} from '../services/playerStatsService'
import TournamentScoresheetModal from '../components/profile/TournamentScoresheetModal'
import PlayerHubNav from '../components/profile/PlayerHubNav'
import {
  ArrowLeft,
  Activity,
  Trophy,
  Flame,
  Crosshair,
  ShieldCheck,
  Wallet,
  CheckCircle2,
  Gamepad2,
  Award,
  TrendingUp,
  BarChart3,
  Calendar,
  ChevronRight
} from 'lucide-react'

export default function StatisticsPage() {
  const { user, profile, loading: authLoading } = useAuth()
  const { tournaments, isUserRegistered, loading: tournamentsLoading } = useTournaments()

  // 1. Authoritative Verification Status (public.profiles.verification_status)
  const [verifiedState, setVerifiedState] = useState({ userId: null, isVerified: false })

  useEffect(() => {
    if (!user?.id) return

    let isMounted = true

    async function checkAuthoritativeVerification() {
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
        console.warn('[StatisticsPage verification check warn]:', err)
        if (isMounted) {
          setVerifiedState({
            userId: user.id,
            isVerified: profile?.verification_status === 'Verified',
          })
        }
      }
    }

    checkAuthoritativeVerification()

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

  // 2. Player Identity Details (Free Fire India only)
  const meta = user?.user_metadata || {}
  const displayName = meta.username || profile?.username || meta.full_name || user?.email?.split('@')[0] || 'Player'
  const freeFireUid = meta.freeFireUid || meta.game_uid || profile?.game_uid || ''
  const isPro = Boolean(meta.is_pro || profile?.is_pro)
  const avatarUrl =
    meta.avatar_url ||
    meta.avatarUrl ||
    profile?.avatar_url ||
    'https://images.unsplash.com/photo-1566492031773-4f4e44671857?auto=format&fit=crop&w=400&q=80'

  // 3. Hydrate Authoritative Registrations, Match Slot Results, Completed Teams & Prize Credits
  const [hydratedState, setHydratedState] = useState(() => createEmptyHydratedHistory())

  useEffect(() => {
    if (!user?.id || tournamentsLoading) return

    let isMounted = true

    async function loadHydratedTelemetry() {
      try {
        // Authoritative accounting source: public.wallet_ledger where transaction_type = 'PRIZE_CREDIT' AND direction = 'CREDIT'
        // Strictly traverses ALL confirmed PRIZE_CREDIT ledger entries with pagination to guarantee completeness without arbitrary limits.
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
        })

        if (isMounted) {
          setHydratedState(hydrated)
        }
      } catch (err) {
        console.warn('[StatisticsPage loadHydratedTelemetry exception]:', err)
        if (isMounted) {
          setHydratedState(createEmptyHydratedHistory(user.id))
        }
      }
    }

    loadHydratedTelemetry()

    return () => {
      isMounted = false
    }
  }, [user, freeFireUid, tournaments, isUserRegistered, tournamentsLoading])

  const hydratedHistory = useMemo(
    () => (user?.id && hydratedState.userId === user.id ? hydratedState : createEmptyHydratedHistory()),
    [user, hydratedState]
  )
  const isEarningsLoading = Boolean(user?.id && (tournamentsLoading || hydratedState.userId !== user.id))

  // 4. Authoritative Completed Tournaments & Telemetry Calculations
  // userRegistrations = tournament registrations the player participated in
  const classifiedTournaments = useMemo(() => {
    return classifyUserTournaments(tournaments, {
      isUserRegistered: (id) => isUserRegistered(id, user?.email || user?.id || meta.username),
      user,
      registrationTournamentIds: hydratedHistory.registrationTournamentIds,
    })
  }, [tournaments, isUserRegistered, user, meta.username, hydratedHistory.registrationTournamentIds])

  const userRegistrations = classifiedTournaments.all

  // Completed tournaments with confirmed results where player participated
  const completedTournaments = useMemo(() => {
    return userRegistrations.filter((t) => t.status === 'Completed')
  }, [userRegistrations])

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
    completedTournaments.forEach((t) => {
      const resolved = resolveAuthoritativeTournamentResult(t, {
        ...hydratedHistory,
        user,
        freeFireUid,
      })

      if (resolved.source === 'none') {
        const myTeam = getPlayerTeam(t)
        if (myTeam) {
          map.set(String(t.id), {
            ...resolved,
            source: 'teams_list',
            rank: myTeam.rank === 1 ? 1 : (myTeam.rank || myTeam.position || null),
            kills: Number(myTeam?.kills || myTeam?.finishes || 0),
          })
          return
        }
      }

      map.set(String(t.id), resolved)
    })
    return map
  }, [completedTournaments, hydratedHistory, user, freeFireUid, getPlayerTeam])

  const authoritativeStats = useMemo(() => {
    return computeAuthoritativePlayerStats({
      completedTournaments,
      resolvedResultByTournamentId,
      prizeCredits: hydratedHistory.prizeCredits,
    })
  }, [completedTournaments, resolvedResultByTournamentId, hydratedHistory.prizeCredits])

  // WINS: Confirmed 1st-place finishes in completed tournaments
  const winsCount = authoritativeStats.wins

  // TOTAL KILLS: Confirmed player/team eliminations in completed tournament results
  const totalKills = authoritativeStats.totalKills

  const { winRate, kdRatio, avgKills } = authoritativeStats

  const authoritativeEarnings = authoritativeStats.authoritativeEarnings
  const highestConfirmedPrize = authoritativeStats.highestConfirmedPrize
  const hasEarningsData = authoritativeStats.hasEarningsData

  // 5. Placement Distribution & Podium Finishes Calculations
  const {
    placementDistribution,
    podiumFinishes,
    podiumRate,
    bestPlacement,
    highestTournamentKills,
  } = authoritativeStats

  const placementTiers = useMemo(() => {
    const denom = completedTournamentsCount > 0 ? completedTournamentsCount : 1
    const tiers = [
      {
        key: 'first',
        label: '1st Place (Booyah)',
        count: placementDistribution.first,
        textColor: 'text-[#FFB900]',
        dotColor: 'bg-[#FFB900]',
        barColor: 'bg-[#FFB900]',
      },
      {
        key: 'secondThird',
        label: '2nd – 3rd Place (Podium)',
        count: placementDistribution.secondThird,
        textColor: 'text-[#FF8C00]',
        dotColor: 'bg-[#FF8C00]',
        barColor: 'bg-[#FF8C00]',
      },
      {
        key: 'fourthFifth',
        label: '4th – 5th Place (Top 5)',
        count: placementDistribution.fourthFifth,
        textColor: 'text-[#10B981]',
        dotColor: 'bg-[#10B981]',
        barColor: 'bg-[#10B981]',
      },
      {
        key: 'sixthTenth',
        label: '6th – 10th Place (Top 10)',
        count: placementDistribution.sixthTenth,
        textColor: 'text-sky-400',
        dotColor: 'bg-sky-400',
        barColor: 'bg-sky-400',
      },
      {
        key: 'unplaced',
        label: '11th+ / Unplaced',
        count: placementDistribution.unplaced,
        textColor: 'text-[#A1A1AA]',
        dotColor: 'bg-zinc-600',
        barColor: 'bg-zinc-600',
      },
    ]

    return tiers.map((tier) => ({
      ...tier,
      percent: completedTournamentsCount > 0 ? ((tier.count / denom) * 100).toFixed(1) : '0.0',
      widthPct: completedTournamentsCount > 0 ? (tier.count / denom) * 100 : 0,
    }))
  }, [placementDistribution, completedTournamentsCount])

  const bestPerformanceRows = useMemo(
    () => [
      {
        label: 'Best Placement',
        value: bestPlacement,
        valueClass: 'text-[#FFB900]',
      },
      {
        label: 'Highest Tournament Kills',
        value: highestTournamentKills,
        valueClass: 'text-white',
      },
      {
        label: 'Avg Kills / Match',
        value: avgKills,
        valueClass: 'text-[#10B981]',
      },
      {
        label: 'Podium Rate (Top 3)',
        value: completedTournamentsCount > 0 ? `${podiumRate} (${podiumFinishes} of ${completedTournamentsCount})` : '—',
        valueClass: 'text-[#FF8C00]',
      },
      {
        label: 'Highest Confirmed Prize',
        value: highestConfirmedPrize !== null ? `₹${Math.floor(highestConfirmedPrize).toLocaleString('en-IN')}` : '—',
        valueClass: 'text-white',
      },
    ],
    [bestPlacement, highestTournamentKills, avgKills, completedTournamentsCount, podiumRate, podiumFinishes, highestConfirmedPrize]
  )

  // 6. Recent Completed Tournaments Performance List & Scoresheet Modal State
  const [selectedScoresheetId, setSelectedScoresheetId] = useState(null)

  const recentCompletedTournaments = useMemo(() => {
    const sortedRecent = [...completedTournaments].sort((a, b) => {
      const tsA = new Date(a.start_date || a.startDate || a.created_at || 0).getTime()
      const tsB = new Date(b.start_date || b.startDate || b.created_at || 0).getTime()
      return tsB - tsA
    })

    return sortedRecent.slice(0, 5).map((t) => {
      const resolved = resolvedResultByTournamentId.get(String(t.id))
      const rank = resolved?.rank ?? '—'
      const kills = Number(resolved?.kills || 0)
      const prizeDetail = getConfirmedTournamentPrizeDetail(t.id, hydratedHistory.prizeCredits)
      const date = t.start_date || t.created_at
        ? new Date(t.start_date || t.created_at).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : 'Recent'

      return {
        id: t.id,
        title: t.title || 'Free Fire India Tournament',
        format: t.format || 'Squad',
        rank: typeof rank === 'number' ? `#${rank}` : rank,
        isWinner: rank === 1,
        kills,
        confirmedPrize: prizeDetail?.amount ?? null,
        date,
      }
    })
  }, [completedTournaments, resolvedResultByTournamentId, hydratedHistory.prizeCredits])

  const selectedScoresheetData = useMemo(() => {
    if (!selectedScoresheetId) return null
    const tournament = completedTournaments.find((t) => String(t.id) === String(selectedScoresheetId))
    if (!tournament) return null
    return {
      tournament,
      resolvedResult: resolvedResultByTournamentId.get(String(tournament.id)) || null,
      prizeDetail: getConfirmedTournamentPrizeDetail(tournament.id, hydratedHistory.prizeCredits),
    }
  }, [selectedScoresheetId, completedTournaments, resolvedResultByTournamentId, hydratedHistory.prizeCredits])

  // 7. Loading Skeleton State
  if ((authLoading || tournamentsLoading) && !user) {
    return (
      <div className="bg-[#000000] text-white font-body min-h-screen pb-20 antialiased font-mono">
        <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6 animate-pulse">
          <div className="h-6 w-36 bg-[#111215] rounded-none border border-[#27272A]"></div>
          <div className="h-28 bg-[#111215] rounded-none border border-[#27272A]"></div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-24 bg-[#111215] rounded-none border border-[#27272A]"></div>
            ))}
          </div>
          <div className="h-48 bg-[#111215] rounded-none border border-[#27272A]"></div>
        </main>
      </div>
    )
  }

  return (
    <div className="bg-[#000000] text-white font-body min-h-screen pb-20 antialiased selection:bg-[#FFB900]/30 selection:text-white">
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-5 sm:space-y-6">

        {/* ================================================== */}
        {/* 1. TOP HEADER & BACK NAVIGATION                    */}
        {/* ================================================== */}
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/profile"
            aria-label="Return to Profile"
            className="min-h-[44px] inline-flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#A1A1AA] hover:text-[#FFB900] transition-colors p-1 -ml-1 group"
          >
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
            <span>Return to Profile</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 text-[#FFB900] text-[10px] font-mono font-bold uppercase tracking-widest">
            <Gamepad2 className="w-3 h-3 text-[#FFB900]" />
            <span>FREE FIRE INDIA</span>
          </span>
        </div>

        <PlayerHubNav />

        {/* ================================================== */}
        {/* 2. PLAYER IDENTITY CONSOLE HEADER                  */}
        {/* ================================================== */}
        <section
          aria-label="Player Performance Console"
          className="relative rounded-none bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] p-4 sm:p-5 overflow-hidden"
        >
          <div
            className="absolute inset-0 pointer-events-none opacity-20"
            style={{
              backgroundImage: 'radial-gradient(#FFB900 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          ></div>
          <div className="absolute top-0 right-0 w-64 h-32 bg-[#FFB900]/5 rounded-none blur-3xl pointer-events-none"></div>

          <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 text-center sm:text-left min-w-0">
              <div className="relative flex-shrink-0">
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-none object-cover ring-2 ring-[#FFB900]/30 ring-offset-2 ring-offset-[#111215]"
                />
                {isPro && (
                  <div className="absolute -bottom-1 -right-1 bg-[#FFB900] text-black text-[8px] font-black font-headline px-1.5 py-0.5 rounded-none uppercase tracking-wider border border-[#000000]">
                    PRO
                  </div>
                )}
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 justify-center sm:justify-start flex-wrap">
                  <h1 className="text-xl sm:text-2xl font-['Barlow_Condensed',sans-serif] font-black text-white uppercase tracking-[0.04em] truncate">
                    {displayName}
                  </h1>
                  {isVerified && (
                    <span
                      id="stats-verified-badge"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none bg-[#10B981]/10 border border-[#10B981]/30 text-[#10B981] text-[9px] font-mono font-bold uppercase tracking-widest"
                    >
                      <CheckCircle2 className="w-2.5 h-2.5 text-[#10B981]" />
                      <span>VERIFIED</span>
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs font-mono text-[#A1A1AA] flex-wrap">
                  <span className="text-[#FFB900] font-bold text-[10px] uppercase">FF INDIA UID:</span>
                  <span className="text-white font-semibold tabular-nums">{freeFireUid || 'Not Linked'}</span>
                </div>
              </div>
            </div>

            <div className="text-center sm:text-right border-t sm:border-t-0 border-[#27272A] pt-2 sm:pt-0 w-full sm:w-auto shrink-0">
              <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#A1A1AA]">
                Console Telemetry
              </div>
              <div className="text-xs font-mono font-semibold text-[#FFB900] mt-0.5">
                Official Competitive Feed
              </div>
            </div>
          </div>
        </section>

        {/* ================================================== */}
        {/* 3. PERFORMANCE OVERVIEW (6 TELEMETRY CARDS)        */}
        {/* ================================================== */}
        <section aria-label="Performance Overview" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1 flex-wrap">
            <h2 className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#A1A1AA] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[#FFB900]" />
              <span>Performance Overview</span>
            </h2>
            <span className="text-[10px] font-mono text-[#71717A] uppercase tracking-wider tabular-nums">
              {completedTournamentsCount} Completed {completedTournamentsCount === 1 ? 'Tournament' : 'Tournaments'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {/* 1. Completed Tournaments */}
            <div className="bg-[#111215] border border-[#27272A] rounded-none p-3 sm:p-3.5 flex flex-col justify-between hover:border-[#FFB900]/40 transition-all group min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A1A1AA] leading-tight">
                Completed Tournaments
              </span>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl sm:text-2xl font-mono font-black text-white group-hover:text-[#FFB900] transition-colors tabular-nums">
                  {completedTournamentsCount}
                </span>
                <Trophy className="w-3.5 h-3.5 text-[#FF8C00]/60 group-hover:text-[#FF8C00] transition-colors shrink-0" />
              </div>
            </div>

            {/* 2. Wins */}
            <div className="bg-[#111215] border border-[#27272A] rounded-none p-3 sm:p-3.5 flex flex-col justify-between hover:border-[#FF8C00]/40 transition-all group min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A1A1AA]">
                Wins
              </span>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl sm:text-2xl font-mono font-black text-white group-hover:text-[#FF8C00] transition-colors tabular-nums">
                  {winsCount}
                </span>
                <Flame className="w-3.5 h-3.5 text-[#FF8C00]/60 group-hover:text-[#FF8C00] transition-colors shrink-0" />
              </div>
            </div>

            {/* 3. Total Kills */}
            <div className="bg-[#111215] border border-[#27272A] rounded-none p-3 sm:p-3.5 flex flex-col justify-between hover:border-[#FFB900]/40 transition-all group min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A1A1AA]">
                Total Kills
              </span>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl sm:text-2xl font-mono font-black text-white group-hover:text-[#FFB900] transition-colors tabular-nums">
                  {totalKills}
                </span>
                <Crosshair className="w-3.5 h-3.5 text-[#FFB900]/60 group-hover:text-[#FFB900] transition-colors shrink-0" />
              </div>
            </div>

            {/* 4. Win Rate */}
            <div className="bg-[#111215] border border-[#27272A] rounded-none p-3 sm:p-3.5 flex flex-col justify-between hover:border-[#10B981]/40 transition-all group min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A1A1AA]">
                Win Rate
              </span>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl sm:text-2xl font-mono font-black text-white group-hover:text-[#10B981] transition-colors tabular-nums">
                  {winRate}
                </span>
                <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]/60 group-hover:text-[#10B981] transition-colors shrink-0" />
              </div>
            </div>

            {/* 5. K/D Ratio (Honest unavailable state — deaths not tracked in DB) */}
            <div className="bg-[#111215] border border-[#27272A] rounded-none p-3 sm:p-3.5 flex flex-col justify-between hover:border-[#FFB900]/40 transition-all group min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A1A1AA]">
                K/D Ratio
              </span>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl sm:text-2xl font-mono font-black text-[#A1A1AA] group-hover:text-white transition-colors tabular-nums">
                  {kdRatio}
                </span>
                <Activity className="w-3.5 h-3.5 text-[#71717A] group-hover:text-[#FFB900] transition-colors shrink-0" />
              </div>
              <span className="text-[9px] font-sans text-[#71717A] mt-1 leading-tight">
                Unavailable (deaths not tracked)
              </span>
            </div>

            {/* 6. Earnings (Authoritative prize credits only — refunds excluded) */}
            <div className="bg-[#111215] border border-[#27272A] rounded-none p-3 sm:p-3.5 flex flex-col justify-between hover:border-[#10B981]/40 transition-all group min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A1A1AA]">
                Earnings
              </span>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl sm:text-2xl font-mono font-black text-white group-hover:text-[#10B981] transition-colors tabular-nums truncate">
                  {isEarningsLoading
                    ? '...'
                    : hasEarningsData
                      ? `₹${Math.floor(authoritativeEarnings).toLocaleString('en-IN')}`
                      : '—'}
                </span>
                <Wallet className="w-3.5 h-3.5 text-[#10B981]/60 group-hover:text-[#10B981] transition-colors shrink-0" />
              </div>
              <span className="text-[9px] font-sans text-[#71717A] mt-1 leading-tight">
                Prize Credits Only
              </span>
            </div>
          </div>
        </section>

        {/* ================================================== */}
        {/* 4. PERFORMANCE BREAKDOWN & BEST PERFORMANCE        */}
        {/* ================================================== */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">

          {/* Left: Placement Distribution (5 Mutually Exclusive Tiers) */}
          <section
            aria-label="Placement Distribution"
            className="md:col-span-7 rounded-none bg-[#111215] border border-[#27272A] p-4 sm:p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#27272A] pb-3 flex-wrap">
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#FFB900]" />
                  <span>Placement Distribution</span>
                </h3>
                <span className="text-[10px] font-mono text-[#A1A1AA] uppercase tracking-wider tabular-nums">
                  {podiumFinishes} {podiumFinishes === 1 ? 'Podium' : 'Podiums'} • 100% Sum
                </span>
              </div>

              {completedTournamentsCount === 0 ? (
                <div className="py-7 text-center border border-[#27272A] border-t-2 border-t-[#FFB900] bg-[#18181B]/70 rounded-none p-4 sm:p-5 space-y-3">
                  <BarChart3 className="w-8 h-8 text-[#FFB900] mx-auto" />
                  <div className="space-y-1">
                    <p className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                      No Placements Logged Yet
                    </p>
                    <p className="text-[11px] text-[#A1A1AA] font-sans max-w-sm mx-auto leading-relaxed">
                      {!freeFireUid
                        ? 'Link your 10-digit Free Fire India UID first, then complete a tournament to populate your placement distribution.'
                        : userRegistrations.length > 0
                          ? 'Your registered events have not finished yet. Verified final standings will populate this breakdown automatically.'
                          : 'Complete your first Free Fire India tournament to track Booyah, podium, and top-10 placement rates.'}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
                    {!freeFireUid ? (
                      <Link
                        to="/profile/edit"
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#FFB900] hover:bg-[#FFC933] text-black font-headline font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>Complete Player Identity</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <Link
                        to="/tournaments"
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#FFB900] hover:bg-[#FFC933] text-black font-headline font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>Browse Open Tournaments</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                    {userRegistrations.length > 0 && (
                      <Link
                        to="/profile/history"
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#111215] border border-[#27272A] hover:border-[#FFB900]/50 text-white font-headline font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>View Active Entries</span>
                      </Link>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 font-mono text-xs">
                  {placementTiers.map((tier) => (
                    <div key={tier.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`${tier.textColor} font-bold flex items-center gap-1.5 min-w-0 truncate`}>
                          <span className={`w-2 h-2 ${tier.dotColor} shrink-0`} />
                          <span className="truncate">{tier.label}</span>
                        </span>
                        <span className="text-white font-semibold tabular-nums shrink-0">
                          {tier.count} ({tier.percent}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-[#18181B] rounded-none overflow-hidden border border-[#27272A]">
                        <div
                          className={`h-full ${tier.barColor} transition-all duration-500`}
                          style={{ width: `${tier.widthPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="text-[10px] font-mono text-[#71717A] border-t border-[#27272A] pt-2">
              Mutually exclusive coverage across {placementDistribution.total} completed {placementDistribution.total === 1 ? 'tournament' : 'tournaments'}.
            </div>
          </section>

          {/* Right: Best Verified Performance */}
          <section
            aria-label="Best Verified Performance"
            className="md:col-span-5 rounded-none bg-[#111215] border border-[#27272A] p-4 sm:p-5 flex flex-col justify-between space-y-4"
          >
            <div>
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white flex items-center gap-2 border-b border-[#27272A] pb-3 mb-3">
                <Award className="w-4 h-4 text-[#FF8C00]" />
                <span>Best Verified Performance</span>
              </h3>

              <div className="space-y-2.5 font-mono">
                {bestPerformanceRows.map((row) => (
                  <div
                    key={row.label}
                    className="p-3 bg-[#18181B] border border-[#27272A] rounded-none flex items-center justify-between gap-2"
                  >
                    <span className="text-[11px] text-[#A1A1AA] uppercase">{row.label}</span>
                    <span className={`text-sm font-black tabular-nums text-right ${row.valueClass}`}>
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="text-[10px] font-mono text-[#A1A1AA] border-t border-[#27272A] pt-2">
              Prize earnings reflect confirmed wallet ledger PRIZE_CREDIT entries only. Refunds are strictly excluded.
            </div>
          </section>
        </div>

        {/* ================================================== */}
        {/* 5. RECENT PERFORMANCE LIST (LAST 5 COMPLETED)      */}
        {/* ================================================== */}
        <section aria-label="Recent Tournament History" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#A1A1AA] flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[#10B981]" />
                <span>Recent Tournament History</span>
              </h2>
              <span className="text-[10px] font-mono text-[#71717A] uppercase tracking-wider">
                • Last {recentCompletedTournaments.length}
              </span>
            </div>

            <Link
              to="/profile/history"
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-[#FFB900] hover:text-[#FFC933] transition-colors"
            >
              <span>View Complete History</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {recentCompletedTournaments.length === 0 ? (
            <div className="py-10 text-center rounded-none bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] p-5 sm:p-6 space-y-3.5">
              <Activity className="w-8 h-8 text-[#FFB900] mx-auto" />
              <div className="space-y-1.5">
                <h3 className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                  No Completed Tournament Records
                </h3>
                <p className="text-[11px] text-[#A1A1AA] font-sans max-w-md mx-auto leading-relaxed">
                  {userRegistrations.length > 0
                    ? 'You have active or upcoming tournament entries. Once match administrators verify final results, scoresheets and verified placements appear here.'
                    : 'Register for an open Free Fire India tournament or link your squad to start building verified match scoresheets.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                <Link
                  to="/tournaments"
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-none bg-[#FFB900] hover:bg-[#FFC933] text-black font-headline font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>Browse Open Tournaments</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
                {!freeFireUid ? (
                  <Link
                    to="/profile/edit"
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-white font-headline font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center transition-colors"
                  >
                    <span>Complete Player Identity</span>
                  </Link>
                ) : (
                  <Link
                    to="/profile/team"
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-white font-headline font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center transition-colors"
                  >
                    <span>Manage Squad</span>
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {recentCompletedTournaments.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedScoresheetId(m.id)}
                  aria-label={`Open scoresheet for ${m.title}`}
                  className="w-full min-h-[44px] text-left flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-none bg-[#111215] border border-[#27272A] hover:border-[#FFB900]/60 transition-all font-mono gap-3 group cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 shrink-0 rounded-none flex items-center justify-center font-bold text-xs border tabular-nums ${
                        m.isWinner
                          ? 'bg-[#FFB900]/15 text-[#FFB900] border-[#FFB900]/40'
                          : 'bg-[#18181B] text-white border-[#27272A]'
                      }`}
                    >
                      {m.rank}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white group-hover:text-[#FFB900] transition-colors tracking-wide truncate uppercase">
                        {m.title}
                      </div>
                      <div className="text-[10px] text-[#A1A1AA] flex items-center gap-2 mt-0.5 flex-wrap">
                        <span>{m.format}</span>
                        <span>•</span>
                        <span className="text-[#FFB900] font-semibold tabular-nums">
                          {m.kills} {m.kills === 1 ? 'Kill' : 'Kills'}
                        </span>
                        <span>•</span>
                        <span className={m.confirmedPrize !== null ? 'text-[#10B981] font-semibold tabular-nums' : 'text-[#71717A]'}>
                          {m.confirmedPrize !== null
                            ? `₹${Math.floor(m.confirmedPrize).toLocaleString('en-IN')} Won`
                            : 'No Prize'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 text-[11px] text-[#A1A1AA] shrink-0">
                    <div className="flex items-center gap-1 text-[#A1A1AA]">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>{m.date}</span>
                    </div>
                    <span className="px-2.5 py-1 bg-[#18181B] group-hover:bg-[#FFB900] text-[#A1A1AA] group-hover:text-black border border-[#27272A] text-[10px] font-bold uppercase tracking-wider transition-colors inline-flex items-center gap-1">
                      <span>Scoresheet</span>
                      <ChevronRight className="w-3 h-3" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

      </main>

      <TournamentScoresheetModal
        isOpen={Boolean(selectedScoresheetData)}
        tournament={selectedScoresheetData?.tournament || null}
        resolvedResult={selectedScoresheetData?.resolvedResult || null}
        prizeDetail={selectedScoresheetData?.prizeDetail || null}
        onClose={() => setSelectedScoresheetId(null)}
      />
    </div>
  )
}
