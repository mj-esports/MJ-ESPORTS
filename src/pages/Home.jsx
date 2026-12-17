import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useTournaments } from '../contexts/TournamentContext'
import { useAuth } from '../contexts/AuthContext'
import { supabase, isSupabaseConfigured } from '../lib/supabase.js'
import SkeletonLoader from '../components/common/SkeletonLoader'
import {
  Trophy,
  ArrowRight,
  ShieldCheck,
  Calendar,
  Crosshair,
  Users,
  Zap,
  Award,
} from 'lucide-react'
import { getTournamentImage, HERO_IMAGE_SRCSET, HERO_IMAGE_SIZES } from '../utils/tournamentImageUtils'
import { formatTournamentPrize, isPerKillTournament } from '../utils/tournamentPrizeUtils'
import {
  calculateFilledPlayerSlots,
  calculateTotalPlayerSlots,
  calculateSlotFillPercentage,
  getTournamentMode,
} from '../utils/tournamentUtils'
import {
  resolveTournamentCardAction,
  getCardCtaClassName,
  getRegistrationSlotBadgeMeta,
} from '../utils/tournamentCardUtils'

const ACTIVE_EXCLUDED_STATUSES = new Set([
  'Completed',
  'Prize Distributed',
  'Cancelled',
  'Archived',
  'Draft',
])

const COMPLETED_STATUSES = new Set(['Completed', 'Prize Distributed'])

function extractFixedPrizePoolTotal(tournament) {
  if (!tournament) return 0

  const prizes = tournament.prizes || tournament.prize_details || {}
  const placementSum =
    (Number(prizes.firstPrize ?? prizes.first_prize ?? 0) || 0) +
    (Number(prizes.secondPrize ?? prizes.second_prize ?? 0) || 0) +
    (Number(prizes.thirdPrize ?? prizes.third_prize ?? 0) || 0) +
    (Number(prizes.fourthPrize ?? prizes.fourth_prize ?? 0) || 0) +
    (Number(prizes.fifthPrize ?? prizes.fifth_prize ?? 0) || 0) +
    (Number(prizes.mvpBonus ?? prizes.mvp_bonus ?? 0) || 0) +
    (Number(prizes.winnerPrize ?? prizes.winner_prize ?? 0) || 0)

  if (placementSum > 0) return placementSum

  if (!isPerKillTournament(tournament)) {
    const formatted = formatTournamentPrize(tournament)
    const beforePlus = String(formatted).split('+')[0] || ''
    const digitsOnly = beforePlus.replace(/[^0-9]/g, '')
    const parsed = parseInt(digitsOnly, 10)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }

  return 0
}

function formatGameBadge(rawGame) {
  if (rawGame && String(rawGame).toLowerCase().includes('free fire')) {
    return String(rawGame).toUpperCase()
  }
  return 'FREE FIRE INDIA'
}

function getStatusBadgeStyle(status) {
  const normalized = String(status || '').toLowerCase()
  if (normalized.includes('live') || normalized.includes('open') || normalized.includes('published')) {
    return 'bg-[#f5c518] text-[#090909] border-[#f5c518]'
  }
  if (normalized.includes('check-in') || normalized.includes('room')) {
    return 'bg-[#f29a38] text-[#090909] border-[#f29a38]'
  }
  return 'bg-[#181818] text-white border-white/20'
}

export default function Home() {
  const {
    tournaments,
    loading,
    isUserRegistered,
    userRegistrationsByTournament,
    pendingPaymentsByTournament,
  } = useTournaments()
  const { user, profile, isAuthenticated } = useAuth()

  const [leaderboardTournaments, setLeaderboardTournaments] = useState([])
  const [leaderboardProfiles, setLeaderboardProfiles] = useState([])
  const [leaderboardLoading, setLeaderboardLoading] = useState(() => Boolean(isSupabaseConfigured))

  const displayName =
    user?.user_metadata?.username ||
    profile?.username ||
    user?.email?.split('@')[0] ||
    'Player'

  // Read-only live standings hydration (since TournamentContext summary omits teams_list)
  useEffect(() => {
    if (!isSupabaseConfigured) {
      return
    }

    let isMounted = true

    Promise.allSettled([
      supabase
        .from('tournaments')
        .select('id, title, game, format, status, teams_list, created_at')
        .order('created_at', { ascending: false })
        .limit(25),
      supabase
        .from('profiles')
        .select('id, username, game_uid'),
    ])
      .then(([tournRes, profRes]) => {
        if (!isMounted) return

        if (tournRes.status === 'fulfilled' && Array.isArray(tournRes.value?.data)) {
          setLeaderboardTournaments(tournRes.value.data)
        }
        if (profRes.status === 'fulfilled' && Array.isArray(profRes.value?.data)) {
          setLeaderboardProfiles(profRes.value.data)
        }
      })
      .catch((err) => {
        console.warn('[Home leaderboard hydration warn]:', err)
      })
      .finally(() => {
        if (isMounted) {
          setLeaderboardLoading(false)
        }
      })

    return () => {
      isMounted = false
    }
  }, [])

  // Filter live / upcoming tournaments strictly from TournamentContext
  const activeTournaments = useMemo(() => {
    return tournaments.filter((t) => !ACTIVE_EXCLUDED_STATUSES.has(t?.status))
  }, [tournaments])

  const featuredTournaments = useMemo(() => {
    return activeTournaments.slice(0, 3)
  }, [activeTournaments])

  const spotlightTournament = featuredTournaments[0] || null

  // Authoritative live arena telemetry derived strictly from TournamentContext
  const arenaTelemetry = useMemo(() => {
    const activeCount = activeTournaments.length

    const openSlotsCount = activeTournaments.reduce((sum, t) => {
      const total = calculateTotalPlayerSlots(t)
      const filled = calculateFilledPlayerSlots(t)
      return sum + Math.max(0, total - filled)
    }, 0)

    const livePrizePoolTotal = activeTournaments.reduce(
      (sum, t) => sum + extractFixedPrizePoolTotal(t),
      0
    )

    const completedMatchesCount = tournaments.filter((t) =>
      COMPLETED_STATUSES.has(t?.status)
    ).length

    return [
      {
        index: '01',
        value: loading ? '—' : activeCount.toLocaleString('en-IN'),
        label: 'ACTIVE TOURNAMENTS',
        sub: 'LIVE & UPCOMING LOBBIES',
        accent: true,
      },
      {
        index: '02',
        value: loading ? '—' : openSlotsCount.toLocaleString('en-IN'),
        label: 'OPEN SLOTS',
        sub: 'AVAILABLE PLAYER CAPACITY',
        accent: false,
      },
      {
        index: '03',
        value: loading ? '—' : `₹${livePrizePoolTotal.toLocaleString('en-IN')}`,
        label: 'LIVE PRIZE POOL',
        sub: 'ACTIVE TOURNAMENT STAKES',
        accent: true,
      },
      {
        index: '04',
        value: loading ? '—' : completedMatchesCount.toLocaleString('en-IN'),
        label: 'COMPLETED MATCHES',
        sub: 'VERIFIED FINISHED EVENTS',
        accent: false,
      },
    ]
  }, [activeTournaments, tournaments, loading])

  // Authoritative profile username map for leaderboard preview
  const playerNameMap = useMemo(() => {
    const map = {}

    leaderboardProfiles.forEach((p) => {
      if (!p || !p.username) return
      const cleanName = String(p.username).trim()
      if (!cleanName) return
      if (p.id) map[String(p.id).trim()] = cleanName
      if (p.game_uid) map[String(p.game_uid).trim()] = cleanName
    })

    if (user?.id) {
      const activeName = String(user?.user_metadata?.username || profile?.username || '').trim()
      if (activeName) {
        map[String(user.id).trim()] = activeName
        const uid = user?.user_metadata?.freeFireUid || user?.user_metadata?.game_uid || profile?.game_uid
        if (uid) map[String(uid).trim()] = activeName
      }
    }

    return map
  }, [leaderboardProfiles, user, profile])

  // Top 5 live verified standings aggregated strictly from scored/completed tournament data
  const topStandings = useMemo(() => {
    const sourceTournaments =
      leaderboardTournaments.length > 0 ? leaderboardTournaments : tournaments

    const statsMap = {}

    sourceTournaments.forEach((t) => {
      if (!t || t.status === 'Cancelled') return

      const isCompleted = COMPLETED_STATUSES.has(t.status)
      const teams = Array.isArray(t.teams_list)
        ? t.teams_list
        : Array.isArray(t.teamsList)
          ? t.teamsList
          : []

      if (teams.length === 0) return

      const isSoloFormat =
        t.format === 'Solo' ||
        t.mode === 'Solo' ||
        String(t.format || '').toLowerCase().includes('solo')

      teams.forEach((team) => {
        if (!team) return

        const kills = Math.max(0, Number(team.kills || team.finishes || 0))
        const points = Math.max(0, Number(team.points || team.score || 0))
        const rank = Number(team.rank || team.position || 0)
        const hasScoredResult = kills > 0 || points > 0 || rank > 0

        if (!isCompleted && !hasScoredResult) return

        const rawPlayer = String(
          team.captain || team.captain_name || team.player || team.name || ''
        ).trim()
        const rawTeamName = String(
          team.team || team.teamName || team.team_name || team.name || rawPlayer || ''
        ).trim()

        const userId =
          team.userId ||
          team.user_id ||
          team.captainId ||
          team.captain_id ||
          (Array.isArray(team.roster) && team.roster[0]?.userId ? team.roster[0].userId : null) ||
          null

        const captainUid =
          team.freeFireUid ||
          team.free_fire_uid ||
          team.game_uid ||
          team.gameUid ||
          team.captainUid ||
          team.captain_uid ||
          (Array.isArray(team.roster) && team.roster[0]?.uid ? team.roster[0].uid : null) ||
          null

        const userIdKey = userId ? String(userId).trim() : ''
        const uidKey = captainUid ? String(captainUid).trim() : ''

        const resolvedPlayer =
          (userIdKey && playerNameMap[userIdKey]) ||
          (uidKey && playerNameMap[uidKey]) ||
          rawPlayer ||
          rawTeamName

        if (!resolvedPlayer) return

        const isPlayerAsTeam =
          !team.team || team.team === team.captain || rawTeamName === rawPlayer || isSoloFormat
        const displayTitle = isPlayerAsTeam ? resolvedPlayer : rawTeamName || resolvedPlayer

        const groupKey = userIdKey || uidKey || displayTitle.toLowerCase()
        const isWinner = rank === 1

        if (!statsMap[groupKey]) {
          statsMap[groupKey] = {
            id: groupKey,
            displayTitle,
            captain: resolvedPlayer,
            matches: 0,
            wins: 0,
            points: 0,
            kills: 0,
          }
        }

        if (hasScoredResult) {
          statsMap[groupKey].matches += 1
        }
        if (isWinner) statsMap[groupKey].wins += 1
        statsMap[groupKey].points += points
        statsMap[groupKey].kills += kills
      })
    })

    return Object.values(statsMap)
      .filter(
        (item) =>
          !(
            item.points === 0 &&
            item.kills === 0 &&
            item.wins === 0 &&
            item.matches === 0 &&
            (item.payoutAmount || 0) === 0
          )
      )
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.wins - a.wins ||
          b.kills - a.kills ||
          a.displayTitle.localeCompare(b.displayTitle)
      )
      .slice(0, 5)
  }, [leaderboardTournaments, tournaments, playerNameMap])

  const howItWorksSteps = [
    {
      number: '01',
      title: 'CREATE SQUAD & VERIFY UID',
      copy: 'Register your Free Fire India UID in your profile, confirm verification status, and assemble your Solo, Duo, or Squad roster.',
      icon: Users,
    },
    {
      number: '02',
      title: 'BOOK TOURNAMENT SLOT',
      copy: 'Pick a live Free Fire India custom room tournament, check entry rules and slot capacity, and lock your team slot before kickoff.',
      icon: Zap,
    },
    {
      number: '03',
      title: 'COMPETE & CLAIM PRIZES',
      copy: 'Enter the custom room using released credentials, record verified kills and placement points, and receive authoritative wallet credits.',
      icon: Award,
    },
  ]

  return (
    <div className="flex-grow flex flex-col w-full bg-[#090909] text-white font-body antialiased selection:bg-[#f5c518]/30 selection:text-[#f5c518]">

      {/* 1. HERO SECTION (2-COLUMN FIGMA 2026 LAYOUT) */}
      <section className="relative w-full bg-[#090909] border-b border-white/10 overflow-hidden">
        {/* Subtle Tactical Grid Backdrop */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-[0.14] bg-[linear-gradient(to_right,rgba(255,255,255,0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.08)_1px,transparent_1px)] bg-[size:72px_72px]"
        />
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 w-1/2 max-w-xl h-1 bg-[#f5c518]"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-16 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">

            {/* Left Column: Arena Positioning & Primary CTAs */}
            <div className="lg:col-span-6 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-2 px-3 py-1 bg-[#141414] border border-[#f5c518]/50 text-[#f5c518] text-[11px] font-headline font-bold uppercase tracking-[0.2em] rounded-none">
                  <Crosshair className="w-3.5 h-3.5 shrink-0" />
                  <span>FREE FIRE INDIA ARENA</span>
                </span>
                {user && (
                  <span className="inline-flex items-center px-3 py-1 bg-[#181818] border border-white/10 text-[#D4D4D8] text-[11px] font-mono uppercase tracking-wider rounded-none truncate max-w-full">
                    READY, {displayName}
                  </span>
                )}
              </div>

              <h1 className="font-headline font-black text-5xl sm:text-6xl lg:text-[74px] tracking-tight text-white uppercase leading-[0.88] mt-5 break-words">
                COMPETE.
                <br />
                <em className="text-[#f5c518] italic">DOMINATE.</em>
                <br />
                WIN.
              </h1>

              <p className="mt-5 text-sm sm:text-base text-[#A3A3A3] max-w-xl leading-relaxed font-sans">
                India&apos;s competitive Free Fire India custom room arena. Verify your squad UID, lock tournament slots in real time, and compete for verified match payouts.
              </p>

              {/* Hero Action Controls */}
              <div className="mt-7 flex flex-col xs:flex-row flex-wrap items-stretch xs:items-center gap-3">
                <Link
                  to="/tournaments"
                  className="min-h-[48px] px-7 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-extrabold text-sm uppercase tracking-[0.14em] rounded-none inline-flex items-center justify-center gap-2.5 transition-all active:scale-95 border border-[#f5c518]"
                >
                  <span>ENTER TOURNAMENTS</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>

                <Link
                  to="/leaderboard"
                  className="min-h-[48px] px-6 bg-[#141414] hover:bg-[#181818] text-white border border-white/15 hover:border-[#f5c518] font-headline font-bold text-sm uppercase tracking-[0.14em] rounded-none inline-flex items-center justify-center gap-2 transition-all active:scale-95"
                >
                  <Trophy className="w-4 h-4 text-[#f5c518] shrink-0" />
                  <span>VIEW LEADERBOARD</span>
                </Link>

                <Link
                  to={user ? '/dashboard' : '/register'}
                  className="min-h-[48px] px-5 bg-[#090909] hover:bg-[#141414] text-[#D4D4D8] hover:text-[#f29a38] border border-[#27272A] hover:border-[#f29a38] font-headline font-bold text-sm uppercase tracking-[0.14em] rounded-none inline-flex items-center justify-center transition-colors"
                >
                  {user ? 'PLAYER DASHBOARD' : 'JOIN ARENA'}
                </Link>
              </div>

              {/* Hero Live Status Strip */}
              <div className="mt-7 pt-5 border-t border-white/10 flex items-center gap-3 text-[11px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                <span className="w-2 h-2 bg-[#f5c518] shrink-0 rounded-none" aria-hidden="true" />
                {loading ? (
                  <span>SYNCING LIVE FREE FIRE INDIA TOURNAMENTS...</span>
                ) : activeTournaments.length > 0 ? (
                  <span>
                    <strong className="text-white">
                      {activeTournaments.length} LIVE / UPCOMING
                    </strong>{' '}
                    FREE FIRE INDIA {activeTournaments.length === 1 ? 'EVENT' : 'EVENTS'} OPEN
                  </span>
                ) : (
                  <span>
                    <strong className="text-white">FREE FIRE INDIA</strong> CUSTOM ROOMS STANDBY
                  </span>
                )}
              </div>
            </div>

            {/* Right Column: Corner-Bracket Framed Live Spotlight Card */}
            <div className="lg:col-span-6 min-w-0">
              <div className="relative p-2 sm:p-3">
                {/* Tactical Corner Brackets */}
                <span
                  aria-hidden="true"
                  className="absolute top-0 right-0 w-10 h-10 sm:w-12 sm:h-12 border-t-2 border-r-2 border-[#f5c518] pointer-events-none"
                />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 w-10 h-10 sm:w-12 sm:h-12 border-b-2 border-l-2 border-white/40 pointer-events-none"
                />

                <div className="bg-[#141414] border border-white/15 rounded-none overflow-hidden shadow-2xl">
                  {/* Visual Arena Frame */}
                  <div className="relative h-44 xs:h-52 sm:h-60 bg-[#090909] overflow-hidden">
                    <img
                      src={getTournamentImage(spotlightTournament)}
                      srcSet={HERO_IMAGE_SRCSET}
                      sizes={HERO_IMAGE_SIZES}
                      alt="Free Fire India Competitive Arena"
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      width="1200"
                      height="800"
                      className="w-full h-full object-cover opacity-75 saturate-75"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/45 to-transparent" />
                    <div className="absolute inset-0 bg-gradient-to-r from-[#090909]/70 via-transparent to-transparent" />

                    <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                      <span className="px-2.5 py-1 bg-[#090909]/90 border border-white/15 text-[10px] font-headline font-bold uppercase tracking-[0.16em] text-white rounded-none">
                        FREE FIRE INDIA
                      </span>
                      <span
                        className={`px-2.5 py-1 border text-[10px] font-headline font-extrabold uppercase tracking-[0.16em] rounded-none ${spotlightTournament
                            ? getStatusBadgeStyle(spotlightTournament.status)
                            : 'bg-[#181818] text-[#f5c518] border-[#f5c518]/40'
                          }`}
                      >
                        {loading
                          ? 'SYNCING'
                          : spotlightTournament
                            ? spotlightTournament.status
                            : 'ARENA STANDBY'}
                      </span>
                    </div>
                  </div>

                  {/* Framed Spotlight Details */}
                  <div className="p-5 sm:p-6 space-y-4">
                    {loading ? (
                      <div className="space-y-3 animate-pulse">
                        <div className="h-3 w-28 bg-[#27272A] rounded-none" />
                        <div className="h-7 w-3/4 bg-[#27272A] rounded-none" />
                        <div className="grid grid-cols-3 gap-3 py-3 border-y border-white/10">
                          <div className="h-10 bg-[#181818] rounded-none" />
                          <div className="h-10 bg-[#181818] rounded-none" />
                          <div className="h-10 bg-[#181818] rounded-none" />
                        </div>
                        <div className="h-11 bg-[#27272A] rounded-none" />
                      </div>
                    ) : spotlightTournament ? (() => {
                      const spotlightMode = getTournamentMode(spotlightTournament)
                      const spotlightTeams = Number(
                        spotlightTournament.registeredTeams || spotlightTournament.registered_teams || 0
                      )
                      const spotlightMaxTeams = Number(
                        spotlightTournament.maxTeams || spotlightTournament.max_teams || 12
                      )
                      const sId = String(spotlightTournament.id)
                      const sUserReg = userRegistrationsByTournament?.[sId] || null
                      const sIsRegistered = isAuthenticated && isUserRegistered(sId, user)
                      const sHasPending = Boolean(isAuthenticated && pendingPaymentsByTournament?.[sId])
                      const spotlightAction = resolveTournamentCardAction({
                        tournament: spotlightTournament,
                        userRegistration: sUserReg,
                        isRegistered: sIsRegistered,
                        hasPendingPayment: sHasPending,
                      })
                      return (
                        <>
                          <div>
                            <span className="text-[10px] font-headline font-bold uppercase tracking-[0.2em] text-[#f5c518] block">
                              NEXT FEATURED LOBBY
                            </span>
                            <h2
                              className="font-headline font-extrabold text-2xl sm:text-3xl text-white uppercase tracking-wide mt-1 truncate"
                              title={spotlightTournament.title}
                            >
                              <Link
                                to={`/tournaments/${spotlightTournament.id}`}
                                className="hover:text-[#f5c518] transition-colors"
                              >
                                {spotlightTournament.title}
                              </Link>
                            </h2>
                            <p className="text-xs font-mono text-[#A3A3A3] mt-1 truncate">
                              {spotlightMode.mode}
                              {spotlightTournament.startDate ? ` • ${spotlightTournament.startDate}` : ''}
                              {spotlightTournament.startTime ? ` • ${spotlightTournament.startTime}` : ''}
                            </p>
                          </div>

                          <div className="grid grid-cols-3 gap-3 py-3 border-y border-white/10">
                            <div className="min-w-0">
                              <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#8C8C96] block">
                                ENTRY FEE
                              </span>
                              <span className="font-headline font-extrabold text-lg text-white truncate block">
                                {spotlightTournament.entryFee || spotlightTournament.entry_fee || 'Free'}
                              </span>
                            </div>
                            <div className="min-w-0 border-l border-white/10 pl-3">
                              <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#8C8C96] block">
                                PRIZE POOL
                              </span>
                              <span className="font-headline font-extrabold text-lg text-[#f5c518] truncate block">
                                {formatTournamentPrize(spotlightTournament)}
                              </span>
                            </div>
                            <div className="min-w-0 border-l border-white/10 pl-3">
                              <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#8C8C96] block">
                                SLOTS
                              </span>
                              <span className="font-headline font-extrabold text-lg text-white truncate block">
                                {spotlightTeams}/{spotlightMaxTeams}
                              </span>
                            </div>
                          </div>

                          {spotlightAction.disabled ? (
                            <button
                              type="button"
                              disabled
                              className={getCardCtaClassName(spotlightAction.tone, true)}
                            >
                              <span>{spotlightAction.label}</span>
                            </button>
                          ) : (
                            <Link
                              to={spotlightAction.to}
                              className={getCardCtaClassName(spotlightAction.tone, false)}
                            >
                              <span>{spotlightAction.label}</span>
                              <ArrowRight className="w-4 h-4 shrink-0" />
                            </Link>
                          )}
                        </>
                      )
                    })() : (
                      <>
                        <div>
                          <span className="text-[10px] font-headline font-bold uppercase tracking-[0.2em] text-[#f5c518] block">
                            ARENA READINESS
                          </span>
                          <h2 className="font-headline font-extrabold text-2xl sm:text-3xl text-white uppercase tracking-wide mt-1">
                            FREE FIRE INDIA LOBBY QUEUE
                          </h2>
                          <p className="text-xs text-[#A3A3A3] mt-2 leading-relaxed font-sans">
                            No active tournament is open for registration right now. Prepare your verified Free Fire India UID or inspect completed arena standings.
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2">
                          <Link
                            to="/tournaments"
                            className="min-h-[44px] px-4 bg-[#181818] hover:bg-[#27272A] text-white border border-white/15 font-headline font-bold text-xs uppercase tracking-wider rounded-none flex items-center justify-center gap-2 transition-colors"
                          >
                            <span>TOURNAMENTS</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </Link>
                          <Link
                            to="/about"
                            className="min-h-[44px] px-4 bg-[#181818] hover:border-[#f5c518] text-[#f5c518] border border-[#f5c518]/30 font-headline font-bold text-xs uppercase tracking-wider rounded-none flex items-center justify-center gap-2 transition-colors"
                          >
                            <span>RULEBOOK</span>
                          </Link>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* 2. 4-COLUMN LIVE ARENA TELEMETRY STRIP */}
      <section aria-label="Live Arena Telemetry" className="bg-[#090909] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 border-x border-white/10 bg-[#141414]">
            {arenaTelemetry.map((metric, idx) => (
              <div
                key={metric.index}
                className={`p-5 sm:p-6 relative flex flex-col justify-center min-w-0 rounded-none ${idx < 2 ? 'border-b lg:border-b-0 border-white/10' : ''
                  } ${idx % 2 === 0 ? 'border-r border-white/10' : 'lg:border-r lg:border-white/10'} ${idx === 3 ? 'lg:border-r-0' : ''
                  }`}
              >
                <span className="absolute top-3.5 right-4 font-mono text-[11px] font-bold text-[#3f3f46]">
                  {metric.index}
                </span>
                <strong
                  className={`font-headline font-black text-3xl sm:text-4xl leading-none tracking-tight truncate ${metric.accent ? 'text-[#f5c518]' : 'text-white'
                    }`}
                >
                  {metric.value}
                </strong>
                <p className="mt-2.5 font-headline font-bold text-xs uppercase tracking-[0.14em] text-[#D4D4D8] truncate">
                  {metric.label}
                </p>
                <span className="mt-1 font-mono text-[10px] uppercase tracking-wider text-[#71717A] truncate">
                  {metric.sub}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. LIVE TOURNAMENTS PREVIEW ("ENTER THE ARENA") */}
      <section className="py-12 sm:py-16 bg-[#090909] border-b border-white/10" aria-labelledby="arena-tournaments-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="flex items-center gap-3 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#A3A3A3]">
                <span className="w-6 h-[2px] bg-[#f5c518] inline-block" aria-hidden="true" />
                <span>FEATURED COMPETITION</span>
              </p>
              <h2
                id="arena-tournaments-heading"
                className="font-headline font-black text-4xl sm:text-5xl uppercase tracking-tight text-white mt-2 leading-none"
              >
                ENTER THE ARENA
              </h2>
            </div>

            <Link
              to="/tournaments"
              className="min-h-[44px] inline-flex items-center gap-2 pb-1.5 border-b border-white/25 hover:border-[#f5c518] text-xs font-headline font-bold uppercase tracking-[0.16em] text-[#D4D4D8] hover:text-[#f5c518] transition-colors self-start sm:self-auto shrink-0"
            >
              <span>VIEW ALL TOURNAMENTS</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>

          {loading ? (
            <SkeletonLoader type="card" count={3} />
          ) : featuredTournaments.length === 0 ? (
            <div className="bg-[#141414] border border-white/10 rounded-none p-8 sm:p-12 text-center space-y-3">
              <Calendar className="w-9 h-9 text-[#f5c518] mx-auto" />
              <h3 className="font-headline font-extrabold text-2xl text-white uppercase tracking-wide">
                NO ACTIVE TOURNAMENTS FOUND
              </h3>
              <p className="text-xs sm:text-sm text-[#A3A3A3] max-w-md mx-auto font-sans">
                No Free Fire India custom room tournaments are currently open. Check completed events or review tournament rules while awaiting new schedules.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/tournaments"
                  className="min-h-[44px] px-5 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-bold text-xs uppercase tracking-[0.14em] rounded-none inline-flex items-center gap-2 transition-colors"
                >
                  <span>BROWSE TOURNAMENT ARCHIVE</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/about"
                  className="min-h-[44px] px-5 bg-[#181818] hover:border-[#f5c518] text-white border border-white/15 font-headline font-bold text-xs uppercase tracking-[0.14em] rounded-none inline-flex items-center transition-colors"
                >
                  <span>READ RULEBOOK</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {featuredTournaments.map((t, idx) => {
                const modeInfo = getTournamentMode(t)
                const filledTeams = Number(t.registeredTeams || t.registered_teams || 0)
                const totalTeams = Number(t.maxTeams || t.max_teams || 12)
                const fillPct = calculateSlotFillPercentage(t)

                const tId = String(t.id)
                const userReg = userRegistrationsByTournament?.[tId] || null
                const isRegistered = isAuthenticated && isUserRegistered(tId, user)
                const hasPendingPayment = Boolean(isAuthenticated && pendingPaymentsByTournament?.[tId])
                const cardAction = resolveTournamentCardAction({
                  tournament: t,
                  userRegistration: userReg,
                  isRegistered,
                  hasPendingPayment,
                })
                const userSlotMeta = isRegistered
                  ? getRegistrationSlotBadgeMeta(userReg?.status || 'Approved')
                  : null

                return (
                  <article
                    key={`home-tourney-${t.id || idx}`}
                    className="bg-[#141414] border border-white/10 hover:border-[#f5c518]/60 transition-all duration-200 group flex flex-col rounded-none"
                  >
                    {/* Card Banner */}
                    <div className="relative h-44 bg-[#090909] overflow-hidden">
                      <img
                        src={getTournamentImage(t)}
                        alt={`${t.title} Free Fire India Banner`}
                        loading="lazy"
                        width="480"
                        height="260"
                        className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/40 to-transparent" />

                      <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-1 bg-[#090909]/90 border border-white/15 text-[10px] font-headline font-bold uppercase tracking-[0.14em] text-white rounded-none">
                          {formatGameBadge(t.game)}
                        </span>
                        <span className="px-2 py-1 bg-[#181818]/90 border border-white/15 text-[10px] font-headline font-bold uppercase tracking-wider text-[#f29a38] rounded-none">
                          {modeInfo.mode}
                        </span>
                      </div>

                      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
                        {userSlotMeta && (
                          <span
                            className={`px-2 py-1 border text-[10px] font-mono font-bold uppercase tracking-wider rounded-none ${userSlotMeta.className}`}
                          >
                            {userSlotMeta.label}
                          </span>
                        )}
                        <span
                          className={`px-2.5 py-1 border text-[10px] font-headline font-extrabold uppercase tracking-[0.14em] rounded-none ${getStatusBadgeStyle(t.status)}`}
                        >
                          {t.status}
                        </span>
                      </div>

                      <span
                        aria-hidden="true"
                        className="absolute right-3.5 -bottom-2 font-headline font-black text-6xl text-white/10 leading-none select-none pointer-events-none"
                      >
                        0{idx + 1}
                      </span>
                    </div>

                    {/* Card Body */}
                    <div className="p-5 flex-1 flex flex-col min-w-0">
                      <h3
                        className="font-headline font-extrabold text-2xl text-white uppercase tracking-wide leading-tight line-clamp-1"
                        title={t.title}
                      >
                        <Link
                          to={`/tournaments/${t.id}`}
                          className="hover:text-[#f5c518] transition-colors"
                        >
                          {t.title}
                        </Link>
                      </h3>

                      <div className="grid grid-cols-3 gap-2 py-3.5 my-4 border-y border-white/10">
                        <div className="min-w-0">
                          <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#8C8C96] block">
                            ENTRY FEE
                          </span>
                          <span className="font-headline font-bold text-base text-white truncate block mt-0.5">
                            {t.entryFee || t.entry_fee || 'Free'}
                          </span>
                        </div>
                        <div className="min-w-0 border-l border-white/10 pl-2.5">
                          <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#8C8C96] block">
                            PRIZE POOL
                          </span>
                          <span className="font-headline font-bold text-base text-[#f5c518] truncate block mt-0.5">
                            {formatTournamentPrize(t)}
                          </span>
                        </div>
                        <div className="min-w-0 border-l border-white/10 pl-2.5">
                          <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#8C8C96] block">
                            SLOTS
                          </span>
                          <span className="font-headline font-bold text-base text-white truncate block mt-0.5">
                            {filledTeams}/{totalTeams}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs font-mono text-[#A3A3A3] mb-2 gap-2">
                        <span className="truncate">
                          {t.startDate || 'Date TBA'}
                          {t.startTime ? ` • ${t.startTime}` : ''}
                        </span>
                        <span className="text-[#f5c518] font-bold shrink-0">
                          {filledTeams}/{totalTeams} {modeInfo.teamUnit} ({fillPct}%)
                        </span>
                      </div>

                      <div className="w-full h-1.5 bg-[#181818] border border-white/10 rounded-none overflow-hidden mb-5">
                        <div
                          className="h-full bg-gradient-to-r from-[#f29a38] to-[#f5c518]"
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>

                      {cardAction.disabled ? (
                        <button
                          type="button"
                          disabled
                          className={`mt-auto ${getCardCtaClassName(cardAction.tone, true)}`}
                        >
                          <span>{cardAction.label}</span>
                        </button>
                      ) : (
                        <Link
                          to={cardAction.to}
                          className={`mt-auto ${getCardCtaClassName(cardAction.tone, false)}`}
                        >
                          <span>{cardAction.label}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" />
                        </Link>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* 4. 3-STEP HOW IT WORKS SECTION */}
      <section className="py-12 sm:py-16 bg-[#090909] border-b border-white/10" aria-labelledby="how-it-works-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-8">
            <p className="flex items-center gap-3 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#A3A3A3]">
              <span className="w-6 h-[2px] bg-[#f5c518] inline-block" aria-hidden="true" />
              <span>YOUR PATH TO VICTORY</span>
            </p>
            <h2
              id="how-it-works-heading"
              className="font-headline font-black text-4xl sm:text-5xl uppercase tracking-tight text-white mt-2 leading-none"
            >
              HOW IT WORKS
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {howItWorksSteps.map((step) => {
              const StepIcon = step.icon
              return (
                <article
                  key={step.number}
                  className="bg-[#141414] border border-white/10 hover:border-[#f5c518]/50 transition-colors p-6 sm:p-7 rounded-none flex flex-col justify-between relative"
                >
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <span className="font-headline font-black text-4xl text-[#f5c518] leading-none">
                        {step.number}
                      </span>
                      <div className="w-10 h-10 bg-[#181818] border border-white/15 flex items-center justify-center rounded-none">
                        <StepIcon className="w-5 h-5 text-[#f5c518]" />
                      </div>
                    </div>

                    <h3 className="font-headline font-extrabold text-xl sm:text-2xl text-white uppercase tracking-wide leading-tight">
                      {step.title}
                    </h3>
                    <p className="mt-3 text-xs sm:text-sm text-[#A3A3A3] leading-relaxed font-sans">
                      {step.copy}
                    </p>
                  </div>

                  <div className="mt-6 h-[2px] w-12 bg-[#f5c518]/60" aria-hidden="true" />
                </article>
              )
            })}
          </div>
        </div>
      </section>

      {/* 5. LIVE LEADERBOARD PREVIEW ("RISE THROUGH THE RANKS") */}
      <section className="py-12 sm:py-16 bg-[#090909] border-b border-white/10" aria-labelledby="leaderboard-preview-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">

            {/* Left Column Copy */}
            <div className="lg:col-span-5 min-w-0">
              <p className="flex items-center gap-3 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#A3A3A3]">
                <span className="w-6 h-[2px] bg-[#f5c518] inline-block" aria-hidden="true" />
                <span>TOP COMPETITORS</span>
              </p>

              <h2
                id="leaderboard-preview-heading"
                className="font-headline font-black text-4xl sm:text-5xl uppercase tracking-tight text-white mt-2 leading-[0.95]"
              >
                RISE THROUGH
                <br />
                THE <em className="text-[#f5c518] italic">RANKS.</em>
              </h2>

              <p className="mt-4 text-xs sm:text-sm text-[#A3A3A3] max-w-md leading-relaxed font-sans">
                Standings aggregate live match kills, tournament wins, and cumulative points across completed Free Fire India competitions.
              </p>

              <div className="mt-6">
                <Link
                  to="/leaderboard"
                  className="min-h-[48px] px-6 bg-[#141414] hover:bg-[#f5c518] text-white hover:text-[#090909] border border-white/20 hover:border-[#f5c518] font-headline font-bold text-xs uppercase tracking-[0.16em] rounded-none inline-flex items-center gap-2.5 transition-all"
                >
                  <span>FULL STANDINGS</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              </div>
            </div>

            {/* Right Column Top 5 Live Table */}
            <div className="lg:col-span-7 min-w-0">
              <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden">
                <div className="px-4 sm:px-6 py-4 border-b border-white/10 bg-[#181818]/60 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Trophy className="w-4 h-4 text-[#f5c518] shrink-0" />
                    <span className="font-headline font-bold text-sm uppercase tracking-[0.14em] text-white truncate">
                      FREE FIRE INDIA STANDINGS
                    </span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#A3A3A3] shrink-0">
                    {leaderboardLoading
                      ? 'SYNCING...'
                      : topStandings.length > 0
                        ? `TOP ${topStandings.length}`
                        : 'NO SCORES YET'}
                  </span>
                </div>

                {leaderboardLoading ? (
                  <div className="p-4 sm:p-5 space-y-2.5 animate-pulse">
                    {[0, 1, 2, 3, 4].map((row) => (
                      <div key={`lb-skel-${row}`} className="h-11 bg-[#181818] border border-white/5 rounded-none" />
                    ))}
                  </div>
                ) : topStandings.length === 0 ? (
                  <div className="py-10 px-6 text-center space-y-2.5">
                    <Trophy className="w-8 h-8 text-[#3f3f46] mx-auto" />
                    <p className="font-headline font-bold text-base uppercase tracking-wider text-white">
                      NO MATCH SCORES RECORDED YET
                    </p>
                    <p className="text-xs text-[#A3A3A3] max-w-sm mx-auto leading-relaxed font-sans">
                      Leaderboard rankings populate automatically once tournament administrators record verified custom room results.
                    </p>
                  </div>
                ) : (
                  <div role="table" aria-label="Top Free Fire India Standings">
                    <div
                      role="row"
                      className="grid grid-cols-[44px_1fr_48px_48px_64px] sm:grid-cols-[60px_1fr_76px_76px_84px] items-center px-3 sm:px-6 py-2.5 border-b border-white/10 text-[10px] font-mono uppercase tracking-wider text-[#71717A]"
                    >
                      <span>RANK</span>
                      <span>PLAYER / SQUAD</span>
                      <span className="text-center">MATCHES</span>
                      <span className="text-center">WINS</span>
                      <span className="text-right">POINTS</span>
                    </div>

                    {topStandings.map((row, index) => (
                      <div
                        role="row"
                        key={row.id}
                        className="grid grid-cols-[44px_1fr_48px_48px_64px] sm:grid-cols-[60px_1fr_76px_76px_84px] items-center px-3 sm:px-6 py-3.5 border-b border-white/5 last:border-b-0 hover:bg-[#181818] transition-colors text-xs"
                      >
                        <strong
                          className={`font-headline font-black text-base ${index < 3 ? 'text-[#f5c518]' : 'text-[#A3A3A3]'
                            }`}
                        >
                          0{index + 1}
                        </strong>

                        <div className="min-w-0 pr-2">
                          <span className="font-headline font-bold text-sm text-white uppercase tracking-wide truncate block">
                            {row.displayTitle}
                          </span>
                          {row.captain && row.captain !== row.displayTitle && (
                            <span className="text-[10px] font-mono text-[#71717A] truncate block">
                              CAPTAIN: {row.captain}
                            </span>
                          )}
                        </div>

                        <span className="text-center font-mono text-[#D4D4D8]">
                          {row.matches}
                        </span>

                        <span className="text-center font-mono text-[#D4D4D8]">
                          {row.wins}
                        </span>

                        <strong className="text-right font-mono font-bold text-[#f5c518]">
                          {row.points}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* 6. CLOSING FULL-BLEED CTA STRIP ("YOUR ARENA AWAITS") */}
      <section className="bg-[#141414] border-t-2 border-[#f5c518] relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-[0.06] bg-[repeating-linear-gradient(115deg,transparent_0_48px,#f5c518_49px_50px)]"
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2.5 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#f5c518]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>READY TO COMPETE?</span>
            </p>
            <h2 className="font-headline font-black text-4xl sm:text-5xl uppercase tracking-tight text-white mt-2 leading-none">
              YOUR ARENA AWAITS.
            </h2>
            <p className="mt-2.5 text-xs sm:text-sm text-[#A3A3A3] max-w-xl font-sans">
              Enter upcoming Free Fire India tournaments, verify your player UID, and lock your team slot today.
            </p>
          </div>

          <div className="flex flex-col xs:flex-row items-stretch xs:items-center gap-3 w-full md:w-auto shrink-0">
            <Link
              to="/tournaments"
              className="min-h-[48px] px-7 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-extrabold text-sm uppercase tracking-[0.14em] rounded-none inline-flex items-center justify-center gap-2.5 transition-all active:scale-95"
            >
              <span>BROWSE TOURNAMENTS</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            {!user && (
              <Link
                to="/register"
                className="min-h-[48px] px-6 bg-[#090909] hover:bg-[#181818] text-white border border-white/20 hover:border-[#f5c518] font-headline font-bold text-sm uppercase tracking-[0.14em] rounded-none inline-flex items-center justify-center transition-colors"
              >
                <span>CREATE ACCOUNT</span>
              </Link>
            )}
          </div>
        </div>
      </section>

    </div>
  )
}
