import { useState, useEffect, useMemo, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTournaments } from '../contexts/TournamentContext'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import {
  createEmptyHydratedHistory,
  hydratePlayerCompetitiveHistory,
  classifyUserTournaments,
  resolveAuthoritativeTournamentResult,
  getPlayerTeamFromTournament,
} from '../services/playerStatsService'
import TrophyDetailsModal from '../components/profile/TrophyDetailsModal'
import PlayerHubNav from '../components/profile/PlayerHubNav'
import {
  Trophy,
  ArrowLeft,
  Award,
  ShieldCheck,
  Zap,
  Target,
  Lock,
  Unlock,
  Crosshair,
  Timer,
  Copy,
  Check,
  AlertCircle,
  Sparkles,
  ChevronRight
} from 'lucide-react'

export default function AchievementsPage() {
  const { user, profile, loading: authLoading } = useAuth()
  const { tournaments, isUserRegistered, loading: tournamentsLoading } = useTournaments()

  const [filterTab, setFilterTab] = useState('ALL') // 'ALL' | 'UNLOCKED' | 'LOCKED'
  const [copiedUid, setCopiedUid] = useState(false)
  const [selectedAchievement, setSelectedAchievement] = useState(null)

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
        console.warn('[AchievementsPage verification check warn]:', err)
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

  // 2. Player Identity (Strictly Free Fire India only)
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

  // 3. Hydrate Authoritative Registrations, Match Slot Results & Completed Teams Fallback
  // Explicitly pass no-op stubs so Achievements stays strictly isolated from payment/financial lookups.
  const [hydratedState, setHydratedState] = useState(() => createEmptyHydratedHistory())

  useEffect(() => {
    if (!user?.id || tournamentsLoading) return

    let isMounted = true

    async function loadHydratedTelemetry() {
      try {
        const hydrated = await hydratePlayerCompetitiveHistory({
          userId: user.id,
          user,
          freeFireUid,
          tournaments,
          isUserRegistered,
          fetchPrizeCreditsFn: async () => [],
          fetchRefundsFn: async () => [],
        })

        if (isMounted) {
          setHydratedState(hydrated)
        }
      } catch (err) {
        console.warn('[AchievementsPage loadHydratedTelemetry exception]:', err)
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
  const isHydrating = Boolean(user?.id && !tournamentsLoading && hydratedState.userId !== user.id)

  // 4. User Registered & Completed Tournaments
  const classifiedTournaments = useMemo(() => {
    return classifyUserTournaments(tournaments, {
      isUserRegistered: (id) => isUserRegistered(id, user?.email || user?.id || meta.username),
      user,
      registrationTournamentIds: hydratedHistory.registrationTournamentIds,
    })
  }, [tournaments, isUserRegistered, user, meta.username, hydratedHistory.registrationTournamentIds])

  const userRegistrations = classifiedTournaments.all

  const completedTournaments = useMemo(() => {
    return userRegistrations.filter((t) => t.status === 'Completed')
  }, [userRegistrations])

  const completedTournamentsCount = completedTournaments.length

  // Helper to resolve player's team in tournament results fallback
  const getPlayerTeam = useCallback(
    (tournament) => getPlayerTeamFromTournament(tournament, { user, freeFireUid }),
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
          const fallbackRank =
            myTeam.rank === 1 || myTeam.position === 1
              ? 1
              : myTeam.rank === 1 || myTeam.rank === 2 || myTeam.rank === 3
                ? Number(myTeam.rank)
                : Number(myTeam.rank || myTeam.position || 0) || null
          map.set(String(t.id), {
            ...resolved,
            source: 'teams_list',
            rank: fallbackRank,
            kills: Number(myTeam?.kills || myTeam?.finishes || 0),
            fallbackTeam: myTeam,
          })
          return
        }
      }

      map.set(String(t.id), resolved)
    })
    return map
  }, [completedTournaments, hydratedHistory, user, freeFireUid, getPlayerTeam])

  // Authoritative Telemetry Calculations
  const championshipsCount = useMemo(() => {
    return completedTournaments.filter((t) => {
      const resolved = resolvedResultByTournamentId.get(String(t.id))
      if (resolved && resolved.source !== 'none') {
        return resolved.rank === 1
      }
      const myTeam = getPlayerTeam(t)
      return myTeam && (myTeam.rank === 1 || myTeam.position === 1)
    }).length
  }, [completedTournaments, resolvedResultByTournamentId, getPlayerTeam])

  const podiumFinishesCount = useMemo(() => {
    return completedTournaments.filter((t) => {
      const resolved = resolvedResultByTournamentId.get(String(t.id))
      if (resolved && resolved.source !== 'none') {
        return resolved.rank === 1 || resolved.rank === 2 || resolved.rank === 3
      }
      const myTeam = getPlayerTeam(t)
      return (
        myTeam &&
        (myTeam.rank === 1 ||
          myTeam.rank === 2 ||
          myTeam.rank === 3 ||
          myTeam.position === 1 ||
          myTeam.position === 2 ||
          myTeam.position === 3)
      )
    }).length
  }, [completedTournaments, resolvedResultByTournamentId, getPlayerTeam])

  const totalKills = useMemo(() => {
    return completedTournaments.reduce((acc, t) => {
      const resolved = resolvedResultByTournamentId.get(String(t.id))
      if (resolved && resolved.source !== 'none') {
        return acc + Math.max(0, Number(resolved.kills || 0))
      }
      const myTeam = getPlayerTeam(t)
      return acc + Number(myTeam?.kills || myTeam?.finishes || 0)
    }, 0)
  }, [completedTournaments, resolvedResultByTournamentId, getPlayerTeam])

  const highestTournamentKills = useMemo(() => {
    return completedTournaments.reduce((max, t) => {
      const resolved = resolvedResultByTournamentId.get(String(t.id))
      const myTeam = resolved?.fallbackTeam || getPlayerTeam(t)
      const kills =
        resolved && resolved.source !== 'none'
          ? Math.max(0, Number(resolved.kills || 0))
          : Number(myTeam?.kills || myTeam?.finishes || 0)
      return kills > max ? kills : max
    }, 0)
  }, [completedTournaments, resolvedResultByTournamentId, getPlayerTeam])

  const hasSquadRegistration = useMemo(() => {
    return userRegistrations.some((t) => {
      const fmt = (t.format || t.mode || '').toLowerCase()
      return fmt.includes('squad') || t.teamSize === 4 || t.team_size === 4
    })
  }, [userRegistrations])

  // 5. Derived Achievements Calculation (6 defined achievements evaluated from authoritative tournament & result data)
  const achievements = useMemo(() => {
    return [
      {
        id: 'first-blood',
        title: 'First Blood',
        description: 'Confirm your first registered match kill in a tournament lobby.',
        criteriaLabel: 'Reach at least 1 confirmed elimination in completed Free Fire India tournaments.',
        icon: Crosshair,
        color: 'text-[#FF8C00] border-[#FF8C00]/30 bg-[#FF8C00]/10',
        unlocked: totalKills >= 1,
        progressCurrent: Math.min(totalKills, 1),
        progressTarget: 1,
        progressText: `${Math.min(totalKills, 1)} / 1`,
        points: 100
      },
      {
        id: 'winner-winner',
        title: 'Booyah Champion',
        description: 'Win a Free Fire India tournament.',
        criteriaLabel: 'Finish Rank #1 in at least 1 completed Free Fire India tournament.',
        icon: Trophy,
        color: 'text-[#FFB900] border-[#FFB900]/30 bg-[#FFB900]/10',
        unlocked: championshipsCount >= 1,
        progressCurrent: Math.min(championshipsCount, 1),
        progressTarget: 1,
        progressText: `${Math.min(championshipsCount, 1)} / 1`,
        points: 500
      },
      {
        id: 'survivalist',
        title: 'Survivalist',
        description: 'Complete your first Free Fire India tournament.',
        criteriaLabel: 'Play and finish 1 completed Free Fire India tournament.',
        icon: Timer,
        color: 'text-[#10B981] border-[#10B981]/30 bg-[#10B981]/10',
        unlocked: completedTournamentsCount >= 1,
        progressCurrent: Math.min(completedTournamentsCount, 1),
        progressTarget: 1,
        progressText: `${Math.min(completedTournamentsCount, 1)} / 1`,
        points: 250
      },
      {
        id: 'fair-play',
        title: 'Veteran Competitor',
        description: 'Complete 5 Free Fire India tournaments.',
        criteriaLabel: 'Finish 5 completed Free Fire India tournaments.',
        icon: ShieldCheck,
        color: 'text-[#FFB900] border-[#FFB900]/30 bg-[#FFB900]/10',
        unlocked: completedTournamentsCount >= 5,
        progressCurrent: Math.min(completedTournamentsCount, 5),
        progressTarget: 5,
        progressText: `${Math.min(completedTournamentsCount, 5)} / 5`,
        points: 150
      },
      {
        id: 'squad-goals',
        title: 'Squad Goals',
        description: 'Register and play a match with a full roster of 4 teammates.',
        criteriaLabel: 'Register in a Squad-format Free Fire India tournament.',
        icon: Zap,
        color: 'text-[#a855f7] border-[#a855f7]/30 bg-[#a855f7]/10',
        unlocked: hasSquadRegistration,
        progressCurrent: hasSquadRegistration ? 1 : 0,
        progressTarget: 1,
        progressText: hasSquadRegistration ? '1 / 1' : '0 / 1',
        points: 200
      },
      {
        id: 'mvp-fragger',
        title: 'MVP Fragger',
        description: 'Achieve the highest total kills in a single tournament event.',
        criteriaLabel: 'Record 10 or more confirmed kills in a single completed Free Fire India tournament.',
        icon: Target,
        color: 'text-[#ec4899] border-[#ec4899]/30 bg-[#ec4899]/10',
        unlocked: highestTournamentKills >= 10,
        progressCurrent: Math.min(highestTournamentKills, 10),
        progressTarget: 10,
        progressText: `${Math.min(highestTournamentKills, 10)} / 10`,
        points: 400
      }
    ]
  }, [totalKills, championshipsCount, completedTournamentsCount, hasSquadRegistration, highestTournamentKills])

  // Count & Percentage Metrics
  const totalDefined = achievements.length
  const unlockedCount = useMemo(() => achievements.filter((a) => a.unlocked).length, [achievements])
  const lockedCount = totalDefined - unlockedCount
  const completionPercent = useMemo(() => {
    if (totalDefined === 0) return 0
    return Math.round((unlockedCount / totalDefined) * 100)
  }, [unlockedCount, totalDefined])

  // Latest / Featured Unlocked Crown
  const latestUnlockedCrown = useMemo(() => {
    const unlocked = achievements.filter((a) => a.unlocked)
    if (unlocked.length === 0) return null
    // Pick highest point trophy as featured crown
    return [...unlocked].sort((a, b) => b.points - a.points)[0]
  }, [achievements])

  // Filtered List
  const filteredAchievements = useMemo(() => {
    return achievements.filter((a) => {
      if (filterTab === 'UNLOCKED') return a.unlocked
      if (filterTab === 'LOCKED') return !a.unlocked
      return true
    })
  }, [achievements, filterTab])

  // Loading State Skeleton
  if (authLoading || tournamentsLoading || isHydrating) {
    return (
      <div className="bg-[#090909] text-white min-h-screen pb-24 antialiased font-mono">
        <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
          <div className="h-6 w-36 bg-[#18181B] rounded-none animate-pulse" />
          <div className="h-28 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-20 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="h-36 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
            <div className="h-36 bg-[#111215] border border-[#27272A] rounded-none animate-pulse" />
          </div>
        </main>
      </div>
    )
  }

  // Error State fallback if tournaments data failed to load
  if (!Array.isArray(tournaments)) {
    return (
      <div className="bg-[#090909] text-white min-h-screen pb-24 antialiased font-mono flex items-center justify-center p-4">
        <div className="max-w-md w-full text-center p-8 bg-[#111215] border border-[#EF4444]/30 rounded-none space-y-4">
          <AlertCircle className="w-10 h-10 text-[#EF4444] mx-auto" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">
            ACHIEVEMENTS TEMPORARILY UNAVAILABLE
          </h2>
          <p className="text-xs text-[#A1A1AA] font-sans">
            Please try again later.
          </p>
          <Link
            to="/profile"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-none bg-[#18181B] border border-[#27272A] text-xs font-bold text-[#FFB900] hover:border-[#FFB900]/40 transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Profile</span>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-[#090909] text-white min-h-screen pb-24 antialiased font-mono selection:bg-[#FFB900]/20 selection:text-[#FFB900]">
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">

        {/* ================================================== */}
        {/* 1. TOP NAVIGATION & BREADCRUMB                     */}
        {/* ================================================== */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Link
            to="/profile"
            className="inline-flex min-h-[44px] items-center gap-2 text-xs font-bold text-[#A1A1AA] hover:text-[#FFB900] uppercase tracking-wider transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
            <span>Return to Profile</span>
          </Link>

          <span className="px-2.5 py-1 rounded-none text-[10px] font-extrabold uppercase tracking-widest bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/20">
            FREE FIRE INDIA
          </span>
        </div>

        <PlayerHubNav />

        {/* ================================================== */}
        {/* 2. PLAYER IDENTITY & PAGE TITLE HEADER             */}
        {/* ================================================== */}
        <header
          aria-label="Trophy Cabinet Header"
          className="p-4 sm:p-5 rounded-none bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] relative overflow-hidden"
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
                  <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-xl sm:text-2xl text-white tracking-[0.04em] uppercase leading-none">
                    TROPHY CABINET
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

                <p className="text-[11px] font-mono uppercase tracking-widest text-[#A1A1AA] truncate">
                  ACHIEVEMENTS &amp; COMPETITIVE MILESTONES
                </p>
              </div>
            </div>

            {/* Free Fire India Identity Pill */}
            <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#18181B] border border-[#27272A] rounded-none px-3 py-1.5 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-2 h-2 rounded-none bg-[#FFB900] shrink-0" />
                <div className="flex flex-col min-w-0">
                  <span className="text-[9px] text-[#A1A1AA] uppercase font-bold tracking-wider">
                    FF INDIA UID
                  </span>
                  <span className="text-white font-bold font-mono tracking-wider tabular-nums truncate">
                    {freeFireUid || 'Not Linked'}
                  </span>
                </div>
              </div>
              {freeFireUid && (
                <button
                  type="button"
                  onClick={handleCopyUid}
                  title="Copy Free Fire India UID"
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center hover:text-[#FFB900] text-[#A1A1AA] transition-colors cursor-pointer shrink-0"
                  aria-label="Copy UID"
                >
                  {copiedUid ? <Check className="w-4 h-4 text-[#10B981]" /> : <Copy className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>
        </header>

        {/* ================================================== */}
        {/* 3. SUMMARY TELEMETRY BAR (4 COMPACT METRICS)       */}
        {/* ================================================== */}
        <section
          aria-label="Trophy Cabinet Telemetry"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5"
        >
          {/* UNLOCKED TROPHIES */}
          <div className="p-3 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#FFB900]/30 transition-all">
            <div className="flex items-center justify-between text-[#A1A1AA] text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span>UNLOCKED TROPHIES</span>
              <Award className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
            </div>
            <div className="font-sans font-black text-base sm:text-xl text-[#FFB900] tracking-tight tabular-nums">
              {unlockedCount} <span className="text-xs text-[#A1A1AA] font-mono">/ {totalDefined}</span>
            </div>
            <div className="text-[9px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              Earned Badges
            </div>
          </div>

          {/* COMPLETION % */}
          <div className="p-3 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#FFB900]/30 transition-all">
            <div className="flex items-center justify-between text-[#A1A1AA] text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span>COMPLETION</span>
              <Sparkles className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
            </div>
            <div className="font-sans font-black text-base sm:text-xl text-[#FFB900] tracking-tight tabular-nums">
              {completionPercent}%
            </div>
            <div className="text-[9px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              Overall Progress
            </div>
          </div>

          {/* CHAMPIONSHIPS */}
          <div className="p-3 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#FFB900]/30 transition-all">
            <div className="flex items-center justify-between text-[#A1A1AA] text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span>CHAMPIONSHIPS</span>
              <Trophy className="w-3.5 h-3.5 text-[#FFB900] shrink-0" />
            </div>
            <div className="font-sans font-black text-base sm:text-xl text-white tracking-tight tabular-nums">
              {championshipsCount}
            </div>
            <div className="text-[9px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              1st Place Finishes
            </div>
          </div>

          {/* PODIUM FINISHES */}
          <div className="p-3 sm:p-4 rounded-none bg-[#111215] border border-[#27272A] relative overflow-hidden group hover:border-[#FF8C00]/30 transition-all">
            <div className="flex items-center justify-between text-[#A1A1AA] text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1">
              <span>PODIUM FINISHES</span>
              <Trophy className="w-3.5 h-3.5 text-[#FF8C00] shrink-0" />
            </div>
            <div className="font-sans font-black text-base sm:text-xl text-[#FF8C00] tracking-tight tabular-nums">
              {podiumFinishesCount}
            </div>
            <div className="text-[9px] text-[#A1A1AA] font-mono mt-0.5 truncate">
              Top 3 Tournament Ranks
            </div>
          </div>
        </section>

        {/* ================================================== */}
        {/* 4. FEATURED CROWN ("LATEST CROWN EARNED")           */}
        {/* ================================================== */}
        <section aria-label="Latest Crown Earned" className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#A1A1AA] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#FFB900]" />
              <span>LATEST CROWN EARNED</span>
            </h2>
          </div>

          {latestUnlockedCrown ? (
            <button
              type="button"
              onClick={() => setSelectedAchievement(latestUnlockedCrown)}
              className="w-full min-h-[44px] text-left p-4 rounded-none bg-[#111215] border border-[#FFB900]/30 hover:border-[#FFB900]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#FFB900]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/40 flex items-center justify-center text-[#FFB900] shrink-0">
                  <latestUnlockedCrown.icon className="w-6 h-6" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-['Barlow_Condensed',sans-serif] font-black text-base sm:text-lg text-white uppercase tracking-[0.04em]">
                      {latestUnlockedCrown.title}
                    </h3>
                    <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-none text-[9px] font-bold bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30 uppercase">
                      <Unlock className="w-2.5 h-2.5" />
                      <span>Unlocked</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A1A1AA] font-sans max-w-md">
                    {latestUnlockedCrown.description}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-none text-xs font-black font-mono bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30 tabular-nums">
                  +{latestUnlockedCrown.points} XP
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#FFB900]">
                  <span>Inspect</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ) : (
            <div className="p-5 sm:p-6 text-center rounded-none bg-[#111215] border border-[#27272A] border-t-2 border-t-[#FFB900] space-y-3">
              <Award className="w-8 h-8 text-[#FFB900] mx-auto" />
              <div className="space-y-1">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  NO CROWNS EARNED YET
                </h3>
                <p className="text-[11px] text-[#A1A1AA] font-sans max-w-md mx-auto leading-relaxed">
                  {!freeFireUid
                    ? 'Link your 10-digit Free Fire India UID and complete your first tournament to unlock competitive crowns and XP badges.'
                    : 'Complete your first Free Fire India tournament or confirm an elimination to unlock your first trophy crown.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
                <Link
                  to="/tournaments"
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#FFB900] hover:bg-[#FFC933] text-black font-headline font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>Browse Open Tournaments</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
                {!freeFireUid && (
                  <Link
                    to="/profile/edit"
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#18181B] border border-[#27272A] hover:border-[#FFB900]/50 text-white font-headline font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center transition-colors"
                  >
                    <span>Complete Player Identity</span>
                  </Link>
                )}
              </div>
            </div>
          )}
        </section>

        {/* ================================================== */}
        {/* 5. FILTER TABS (ALL | UNLOCKED | LOCKED)           */}
        {/* ================================================== */}
        <div className="overflow-x-auto scrollbar-none max-w-full">
          <div
            role="tablist"
            aria-label="Filter Achievements"
            className="inline-flex items-center justify-start bg-[#111215] p-1 rounded-none border border-[#27272A] text-xs font-bold min-w-max"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'ALL'}
              onClick={() => setFilterTab('ALL')}
              className={`min-h-[44px] px-3.5 py-2 rounded-none transition-all cursor-pointer uppercase tracking-wider whitespace-nowrap ${filterTab === 'ALL'
                ? 'bg-[#FFB900] text-black font-extrabold'
                : 'text-[#A1A1AA] hover:text-white'
                }`}
            >
              All ({totalDefined})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'UNLOCKED'}
              onClick={() => setFilterTab('UNLOCKED')}
              className={`min-h-[44px] px-3.5 py-2 rounded-none transition-all cursor-pointer uppercase tracking-wider whitespace-nowrap ${filterTab === 'UNLOCKED'
                ? 'bg-[#FFB900] text-black font-extrabold'
                : 'text-[#A1A1AA] hover:text-white'
                }`}
            >
              Unlocked ({unlockedCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'LOCKED'}
              onClick={() => setFilterTab('LOCKED')}
              className={`min-h-[44px] px-3.5 py-2 rounded-none transition-all cursor-pointer uppercase tracking-wider whitespace-nowrap ${filterTab === 'LOCKED'
                ? 'bg-[#FFB900] text-black font-extrabold'
                : 'text-[#A1A1AA] hover:text-white'
                }`}
            >
              Locked ({lockedCount})
            </button>
          </div>
        </div>

        {/* ================================================== */}
        {/* 6. ACHIEVEMENTS GRID                               */}
        {/* ================================================== */}
        {filteredAchievements.length === 0 ? (
          <div
            aria-label="Empty Achievements Filter"
            className="py-12 sm:py-14 text-center border border-[#27272A] border-t-2 border-t-[#FFB900] bg-[#111215] rounded-none p-5 sm:p-6 space-y-4 font-mono"
          >
            <Award className="w-10 h-10 text-[#FFB900] mx-auto" />
            <div className="space-y-1.5">
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                {filterTab === 'UNLOCKED'
                  ? 'NO UNLOCKED ACHIEVEMENTS'
                  : filterTab === 'LOCKED'
                    ? 'NO LOCKED ACHIEVEMENTS'
                    : 'NO TROPHIES YET'}
              </h2>
              <p className="text-xs text-[#A1A1AA] font-sans max-w-md mx-auto leading-relaxed">
                {filterTab === 'UNLOCKED'
                  ? 'No competitive badges are unlocked yet. Compete in Free Fire India tournaments to earn First Blood, Survivalist, and Booyah Champion.'
                  : 'All available competitive milestones have been completed!'}
              </p>
            </div>
            <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <Link
                to="/tournaments"
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-none bg-[#FFB900] text-black hover:bg-[#FFC933] text-xs font-black uppercase tracking-wider transition-all"
              >
                <span>Browse Open Tournaments</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
              {filterTab !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setFilterTab('ALL')}
                  className="w-full sm:w-auto inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 py-2.5 rounded-none bg-[#18181B] border border-[#27272A] text-xs font-bold text-[#FFB900] hover:border-[#FFB900]/40 uppercase tracking-wider transition-all cursor-pointer"
                >
                  <span>View All Badges</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <section
            aria-label="Achievements List"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
          >
            {filteredAchievements.map((badge) => {
              const Icon = badge.icon
              const isUnlocked = badge.unlocked
              const progressPct = Math.min(
                100,
                Math.round((badge.progressCurrent / Math.max(1, badge.progressTarget)) * 100)
              )

              return (
                <button
                  key={badge.id}
                  type="button"
                  onClick={() => setSelectedAchievement(badge)}
                  aria-label={`Inspect ${badge.title} achievement`}
                  className={`w-full min-h-[168px] text-left p-4 rounded-none border transition-all relative overflow-hidden flex flex-col justify-between font-mono cursor-pointer group focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#FFB900] ${isUnlocked
                    ? 'bg-[#111215] border-[#27272A] hover:border-[#FFB900]/50'
                    : 'bg-[#0C0D10] border-[#1E1E24] hover:border-[#27272A] opacity-80 hover:opacity-100'
                    }`}
                >
                  <div className="space-y-3 w-full">
                    {/* Top Row: Icon & Status Badge */}
                    <div className="flex justify-between items-start gap-2">
                      <div
                        className={`w-10 h-10 rounded-none border flex items-center justify-center shrink-0 ${isUnlocked
                          ? badge.color
                          : 'text-[#71717A] border-[#27272A] bg-[#18181B]'
                          }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isUnlocked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none text-[9.5px] font-bold uppercase bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                            <Unlock className="w-2.5 h-2.5" />
                            <span>UNLOCKED</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-none text-[9.5px] font-bold uppercase bg-[#18181B] text-[#A1A1AA] border border-[#27272A]">
                            <Lock className="w-2.5 h-2.5" />
                            <span>LOCKED</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle: Title & Description */}
                    <div className="space-y-1">
                      <h3
                        className={`font-['Barlow_Condensed',sans-serif] text-base sm:text-lg font-black uppercase tracking-[0.04em] leading-tight ${isUnlocked ? 'text-white' : 'text-[#A1A1AA]'
                          }`}
                      >
                        {badge.title}
                      </h3>
                      <p className="text-[11px] text-[#A1A1AA] leading-relaxed font-sans">
                        {badge.description}
                      </p>
                    </div>
                  </div>

                  {/* Bottom: Progress Bar & Points */}
                  <div className="w-full pt-3 mt-3 border-t border-[#27272A]/60 space-y-2 text-[10px]">
                    <div className="w-full h-1.5 bg-[#090909] border border-[#27272A] rounded-none overflow-hidden">
                      <div
                        className={`h-full rounded-none transition-all duration-300 ${isUnlocked ? 'bg-[#10B981]' : 'bg-[#FFB900]'
                          }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#A1A1AA] tabular-nums">
                        {badge.progressText}
                      </span>

                      <div className="flex items-center gap-2">
                        <span
                          className={`font-black px-2 py-0.5 rounded-none font-mono tabular-nums ${isUnlocked
                            ? 'bg-[#FFB900]/10 text-[#FFB900] border border-[#FFB900]/30'
                            : 'bg-[#18181B] text-[#A1A1AA] border border-[#27272A]'
                            }`}
                        >
                          +{badge.points} XP
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#71717A] group-hover:text-[#FFB900] transition-colors">
                          <span>Inspect</span>
                          <ChevronRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              )
            })}
          </section>
        )}

        <TrophyDetailsModal
          isOpen={Boolean(selectedAchievement)}
          achievement={selectedAchievement}
          onClose={() => setSelectedAchievement(null)}
        />
      </main>
    </div>
  )
}
