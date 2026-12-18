import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Search, Clock, Users, Calendar, ArrowRight, RefreshCw, CheckCircle2 } from 'lucide-react'
import { useTournaments } from '../contexts/TournamentContext'
import { useAuth } from '../contexts/AuthContext'
import AuthLoader from '../components/AuthLoader'
import EmptyState from '../components/common/EmptyState'
import { useDebounce } from '../hooks/useDebounce'
import { getTournamentImage } from '../utils/tournamentImageUtils'
import { formatTournamentPrize } from '../utils/tournamentPrizeUtils'
import {
  calculateSlotFillPercentage,
  getTournamentMode,
  getTournamentStatusState,
} from '../utils/tournamentUtils'
import {
  resolveTournamentCardAction,
  getCardCtaClassName,
  getRegistrationSlotBadgeMeta,
} from '../utils/tournamentCardUtils'

const FORMAT_PILLS = [
  { id: 'ALL', label: 'All Formats' },
  { id: 'BATTLE_ROYALE', label: 'Battle Royale' },
  { id: 'CLASH_SQUAD', label: 'Clash Squad' },
  { id: 'LONE_WOLF', label: 'Lone Wolf' },
]

function matchesFormatFilter(tournament, selectedFormat) {
  if (selectedFormat === 'ALL') return true

  const fmt = String(
    tournament?.format || tournament?.matchFormat || tournament?.match_format || tournament?.mode || ''
  )
    .toLowerCase()
    .trim()

  if (selectedFormat === 'CLASH_SQUAD') {
    return fmt.includes('clash') || fmt.includes('cs')
  }
  if (selectedFormat === 'LONE_WOLF') {
    return fmt.includes('lone') || fmt.includes('1v1')
  }
  // Battle Royale encompasses classic Solo / Duo / Squad Free Fire lobbies
  return !fmt.includes('clash') && !fmt.includes('lone')
}

function getStatusBucket(status) {
  const s = String(status || '').toLowerCase()
  if (s.includes('live') || s.includes('room released')) return 'LIVE NOW'
  if (s.includes('completed') || s.includes('prize distributed') || s.includes('finished') || s.includes('ended')) {
    return 'COMPLETED'
  }
  return 'UPCOMING'
}

function formatArenaBadge(rawGame) {
  if (rawGame && String(rawGame).toLowerCase().includes('free fire')) {
    return String(rawGame).toUpperCase()
  }
  return 'FREE FIRE INDIA'
}

export default function TournamentsPage() {
  const {
    tournaments,
    loading,
    isUserRegistered,
    userRegistrationsByTournament,
    pendingPaymentsByTournament,
  } = useTournaments()
  const { user, isAuthenticated } = useAuth()

  const [searchQuery, setSearchQuery] = useState('')
  const debouncedSearchQuery = useDebounce(searchQuery, 300)
  const [selectedFormat, setSelectedFormat] = useState('ALL')
  const [selectedStatus, setSelectedStatus] = useState('ALL')
  const [visibleCount, setVisibleCount] = useState(6)

  const statusChips = ['ALL', 'LIVE NOW', 'UPCOMING', 'COMPLETED']

  // Published non-draft tournaments baseline
  const publishedTournaments = useMemo(() => {
    const valid = tournaments.filter((t) => {
      const isPublished = t.published !== undefined ? Boolean(t.published) : t.status !== 'Draft'
      return isPublished
    })
    return Array.from(new Map(valid.map((item) => [item.id, item])).values())
  }, [tournaments])

  const pendingPaymentEntries = useMemo(() => {
    if (!isAuthenticated) return []
    const entries = Object.values(pendingPaymentsByTournament || {})
    return entries
      .map((payment) => {
        const matchedTournament =
          publishedTournaments.find((t) => String(t.id) === String(payment.tournament_id)) ||
          tournaments.find((t) => String(t.id) === String(payment.tournament_id)) ||
          null
        if (!matchedTournament || matchedTournament.status === 'Cancelled') return null
        return { payment, tournament: matchedTournament }
      })
      .filter(Boolean)
  }, [isAuthenticated, pendingPaymentsByTournament, publishedTournaments, tournaments])

  // Featured spotlight tournament (top live or open event)
  const featuredTournament = useMemo(() => {
    return (
      publishedTournaments.find(
        (t) =>
          t.isFeatured ||
          t.status === 'Live' ||
          t.status === 'Live Now' ||
          t.status === 'Registration Open'
      ) ||
      publishedTournaments[0] ||
      null
    )
  }, [publishedTournaments])

  const featuredStatusState = useMemo(() => {
    return featuredTournament ? getTournamentStatusState(featuredTournament) : null
  }, [featuredTournament])

  // Base search + format filtered set used to compute live status tab counts
  const searchAndFormatMatched = useMemo(() => {
    const queryStr = debouncedSearchQuery.trim().toLowerCase()
    return publishedTournaments.filter((t) => {
      const matchesSearch =
        !queryStr ||
        (t.title || '').toLowerCase().includes(queryStr) ||
        (t.game || '').toLowerCase().includes(queryStr) ||
        (t.format || t.matchFormat || t.mode || '').toLowerCase().includes(queryStr) ||
        (t.status || '').toLowerCase().includes(queryStr)

      return matchesSearch && matchesFormatFilter(t, selectedFormat)
    })
  }, [publishedTournaments, debouncedSearchQuery, selectedFormat])

  const statusCounts = useMemo(() => {
    const counts = {
      ALL: searchAndFormatMatched.length,
      'LIVE NOW': 0,
      UPCOMING: 0,
      COMPLETED: 0,
    }

    searchAndFormatMatched.forEach((t) => {
      const s = (t.status || '').toLowerCase()
      if (s === 'cancelled' || s === 'archived') return
      const bucket = getStatusBucket(t.status)
      if (counts[bucket] !== undefined) counts[bucket] += 1
    })

    return counts
  }, [searchAndFormatMatched])

  // Final filtered list
  const filteredTournaments = useMemo(() => {
    return searchAndFormatMatched.filter((t) => {
      if (selectedStatus === 'ALL') return true
      const s = (t.status || '').toLowerCase()
      if (selectedStatus === 'LIVE NOW') {
        return s.includes('live') || s.includes('room released')
      }
      if (selectedStatus === 'UPCOMING') {
        return (
          s.includes('registration open') ||
          s.includes('almost full') ||
          s.includes('starts soon') ||
          s.includes('upcoming') ||
          s.includes('check-in') ||
          s.includes('open') ||
          s.includes('published')
        )
      }
      if (selectedStatus === 'COMPLETED') {
        return (
          s.includes('completed') ||
          s.includes('prize distributed') ||
          s.includes('finished') ||
          s.includes('ended')
        )
      }
      return true
    })
  }, [searchAndFormatMatched, selectedStatus])

  const visibleTournaments = useMemo(() => {
    return filteredTournaments.slice(0, visibleCount)
  }, [filteredTournaments, visibleCount])

  const renderStatusBadge = (stateObj) => {
    switch (stateObj.state) {
      case 'LIVE':
        return (
          <span className="bg-[#f29a38]/20 backdrop-blur-md text-[#f29a38] border border-[#f29a38]/50 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline uppercase tracking-wider flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-none bg-[#f29a38] animate-pulse" />
            LIVE
          </span>
        )
      case 'ALMOST_FULL':
        return (
          <span className="bg-[#f5c518]/15 backdrop-blur-md text-[#f5c518] border border-[#f5c518]/45 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline uppercase tracking-wider">
            ALMOST FULL
          </span>
        )
      case 'FULL':
        return (
          <span className="bg-[#ef4444]/15 backdrop-blur-md text-[#ef4444] border border-[#ef4444]/45 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline uppercase tracking-wider">
            FULL
          </span>
        )
      case 'CLOSED':
        return (
          <span className="bg-[#181818]/90 backdrop-blur-md text-[#A3A3A3] border border-white/15 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline uppercase tracking-wider">
            CLOSED
          </span>
        )
      case 'UPCOMING':
        return (
          <span className="bg-[#f5c518]/15 backdrop-blur-md text-[#f5c518] border border-[#f5c518]/45 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline uppercase tracking-wider">
            UPCOMING
          </span>
        )
      case 'COMPLETED':
        return (
          <span className="bg-[#141414]/90 backdrop-blur-md text-[#A3A3A3] border border-white/15 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline uppercase tracking-wider">
            COMPLETED
          </span>
        )
      case 'OPEN':
      default:
        return (
          <span className="bg-[#f5c518] text-[#090909] border border-[#f5c518] px-2.5 py-1 rounded-none text-[10px] font-black font-headline uppercase tracking-wider">
            OPEN
          </span>
        )
    }
  }

  const resetAllFilters = () => {
    setSearchQuery('')
    setSelectedFormat('ALL')
    setSelectedStatus('ALL')
    setVisibleCount(6)
  }

  return (
    <div className="w-full min-h-screen bg-[#090909] text-[#A3A3A3] pb-28 sm:pb-32 font-body antialiased overflow-x-hidden">
      {/* 1. 2026 FIGMA INTRO & BREADCRUMB */}
      <section className="border-b border-white/10 bg-[#090909]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-8 sm:pt-8 sm:pb-10">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.16em] text-[#71717A] mb-5"
          >
            <Link to="/" className="hover:text-[#f5c518] transition-colors">
              HOME
            </Link>
            <span>/</span>
            <span className="text-white font-bold">TOURNAMENTS</span>
          </nav>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-3">
                <span className="inline-flex items-center gap-2 text-[11px] font-headline font-bold uppercase tracking-[0.2em] text-[#A3A3A3]">
                  <span className="w-6 h-[2px] bg-[#f5c518]" aria-hidden="true" />
                  <span>OFFICIAL COMPETITION HUB</span>
                </span>
                <span className="px-2.5 py-0.5 bg-[#141414] border border-[#f5c518]/40 text-[#f5c518] text-[10px] font-headline font-bold uppercase tracking-[0.16em] rounded-none">
                  FREE FIRE INDIA
                </span>
              </div>

              <h1 className="font-headline font-black text-4xl xs:text-5xl sm:text-6xl uppercase tracking-tight text-white leading-[0.9]">
                TOURNAMENT
                <br className="sm:hidden" /> CENTRE<em className="text-[#f5c518] italic">.</em>
              </h1>
            </div>

            <p className="text-xs sm:text-sm text-[#A3A3A3] max-w-md font-sans leading-relaxed">
              Browse verified Free Fire India custom room competitions, review format rules, and book your squad slot cleanly.
            </p>
          </div>
        </div>
      </section>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 flex flex-col gap-8">
        {/* RESUME PENDING PAYMENT RECOVERY BANNER */}
        {pendingPaymentEntries.length > 0 && (
          <section
            aria-label="Resume Pending Registration"
            className="bg-[#141414] border border-[#f29a38]/55 border-l-4 border-l-[#f29a38] rounded-none p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-[#f29a38] shrink-0" />
                <h2 className="font-headline font-extrabold text-sm sm:text-base text-white uppercase tracking-wide">
                  PENDING PAYMENT RECOVERY
                </h2>
              </div>
              <span className="px-2 py-0.5 bg-[#f29a38]/15 border border-[#f29a38]/40 text-[#f29a38] text-[10px] font-mono font-bold uppercase tracking-wider rounded-none">
                {pendingPaymentEntries.length} UNCONSUMED PAYMENT
                {pendingPaymentEntries.length > 1 ? 'S' : ''}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {pendingPaymentEntries.slice(0, 2).map(({ payment, tournament: pTournament }) => {
                const isVerifiedPay = String(payment.status || '').toUpperCase() === 'VERIFIED'
                return (
                  <div
                    key={payment.id}
                    className="bg-[#181818] border border-white/10 p-3 rounded-none flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-headline font-bold text-sm text-white uppercase truncate">
                          {pTournament.title}
                        </span>
                        <span className="px-1.5 py-0.5 bg-[#f29a38]/15 border border-[#f29a38]/40 text-[#f29a38] text-[10px] font-mono font-bold uppercase rounded-none">
                          {isVerifiedPay ? 'VERIFIED' : 'PENDING'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#A3A3A3] truncate">
                        Order: {payment.provider_order_id} • ₹
                        {Number(payment.amount || 0).toLocaleString('en-IN')}
                      </p>
                    </div>

                    <Link
                      to={`/tournaments/${payment.tournament_id}?action=resume`}
                      className="min-h-[44px] px-4 bg-[#f29a38] hover:bg-[#f5c518] text-[#090909] font-headline font-extrabold text-xs uppercase tracking-[0.14em] rounded-none inline-flex items-center justify-center gap-2 transition-colors shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                      <span>Resume Pending Registration</span>
                    </Link>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* 2. FEATURED SPOTLIGHT BANNER CARD */}
        {featuredTournament && !searchQuery && (() => {
          const featuredFillPct = calculateSlotFillPercentage(featuredTournament)
          const featuredMode = getTournamentMode(featuredTournament)
          const featuredTeams = Number(
            featuredTournament.registeredTeams || featuredTournament.registered_teams || 0
          )
          const featuredMaxTeams = Number(
            featuredTournament.maxTeams || featuredTournament.max_teams || 12
          )
          const fId = String(featuredTournament.id)
          const fUserReg = userRegistrationsByTournament?.[fId] || null
          const fIsRegistered = isAuthenticated && isUserRegistered(fId, user)
          const fHasPendingPayment = Boolean(isAuthenticated && pendingPaymentsByTournament?.[fId])
          const featuredAction = resolveTournamentCardAction({
            tournament: featuredTournament,
            userRegistration: fUserReg,
            isRegistered: fIsRegistered,
            hasPendingPayment: fHasPendingPayment,
          })
          const featuredRegBadge = fIsRegistered
            ? getRegistrationSlotBadgeMeta(fUserReg?.status || 'Approved')
            : null

          return (
            <section
              aria-label="Featured Arena Tournament"
              className="relative bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none overflow-hidden group shadow-2xl"
            >
              <div className="grid grid-cols-1 lg:grid-cols-12">
                {/* Visual Left/Top Banner */}
                <div className="lg:col-span-5 relative min-h-[210px] sm:min-h-[250px] bg-[#090909] overflow-hidden">
                  <img
                    src={getTournamentImage(featuredTournament)}
                    alt={`${featuredTournament.title} Free Fire India Banner`}
                    className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500"
                    loading="eager"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/40 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:to-[#141414]" />

                  <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-2 z-10">
                    <span className="px-2.5 py-1 bg-[#090909]/90 border border-white/15 text-[10px] font-headline font-bold uppercase tracking-[0.14em] text-white rounded-none">
                      {formatArenaBadge(featuredTournament.game)}
                    </span>
                    <span className="px-2.5 py-1 bg-[#181818]/90 border border-white/15 text-[10px] font-headline font-bold uppercase tracking-wider text-[#f29a38] rounded-none">
                      {featuredMode.mode}
                    </span>
                    {featuredStatusState && renderStatusBadge(featuredStatusState)}
                  </div>

                  <span
                    aria-hidden="true"
                    className="absolute right-4 bottom-2 font-headline font-black text-7xl text-white/10 leading-none select-none pointer-events-none"
                  >
                    01
                  </span>
                </div>

                {/* Content Right */}
                <div className="lg:col-span-7 p-5 sm:p-7 flex flex-col justify-between gap-5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <span className="text-[10px] font-headline font-bold uppercase tracking-[0.2em] text-[#f5c518]">
                        FEATURED ARENA EVENT
                      </span>
                      <div className="flex items-center gap-2">
                        {featuredRegBadge && (
                          <span
                            className={`px-2 py-0.5 border text-[10px] font-mono font-bold uppercase tracking-wider rounded-none inline-flex items-center gap-1 ${featuredRegBadge.className}`}
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>{featuredRegBadge.label}</span>
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-[#A3A3A3]">
                          {featuredMode.mode.toUpperCase()} ({featuredMode.requiredPlayers}P)
                        </span>
                      </div>
                    </div>

                    <h2 className="font-headline font-black text-2xl sm:text-4xl text-white uppercase tracking-tight leading-tight">
                      <Link
                        to={`/tournaments/${featuredTournament.id}`}
                        className="hover:text-[#f5c518] transition-colors"
                      >
                        {featuredTournament.title}
                      </Link>
                    </h2>

                    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs font-mono text-[#A3A3A3]">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#f5c518]" />
                        <span>
                          {featuredTournament.startDate || 'Schedule Published'}
                          {featuredTournament.startTime ? ` • ${featuredTournament.startTime}` : ''}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#f5c518]" />
                        <span>
                          {featuredTeams}/{featuredMaxTeams} {featuredMode.teamUnit}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Metrics + Slot Progress */}
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-3 py-3 border-y border-white/10">
                      <div className="min-w-0">
                        <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#71717A] block">
                          PRIZE POOL
                        </span>
                        <span className="font-headline font-black text-lg sm:text-2xl text-[#f5c518] truncate block mt-0.5">
                          {formatTournamentPrize(featuredTournament)}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-white/10 pl-3">
                        <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#71717A] block">
                          ENTRY FEE
                        </span>
                        <span className="font-headline font-black text-lg sm:text-2xl text-white truncate block mt-0.5">
                          {featuredTournament.entryFee || featuredTournament.entry_fee || 'Free'}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-white/10 pl-3">
                        <span className="text-[10px] font-headline font-bold uppercase tracking-wider text-[#71717A] block">
                          SLOTS
                        </span>
                        <span className="font-headline font-black text-lg sm:text-2xl text-white truncate block mt-0.5">
                          {featuredTeams}/{featuredMaxTeams}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="w-full h-1.5 bg-[#090909] border border-white/10 rounded-none overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#f29a38] to-[#f5c518] transition-all duration-300"
                          style={{ width: `${featuredStatusState?.isFull ? 100 : featuredFillPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-col xs:flex-row items-stretch xs:items-center justify-between gap-3">
                      <span className="text-[11px] font-mono text-[#71717A] uppercase tracking-wider">
                        {Math.max(0, featuredMaxTeams - featuredTeams)} {featuredMode.teamUnit || 'Squad'} slots open
                      </span>
                      {featuredAction.disabled ? (
                        <button
                          type="button"
                          disabled
                          className={`${getCardCtaClassName(featuredAction.tone, true)} xs:w-auto px-7 justify-center gap-2`}
                        >
                          <span>{featuredAction.label}</span>
                        </button>
                      ) : (
                        <Link
                          to={featuredAction.to}
                          className={`${getCardCtaClassName(featuredAction.tone, false)} xs:w-auto px-7 justify-center gap-2`}
                        >
                          <span>{featuredAction.label}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" />
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )
        })()}

        {/* 3. DISCOVERY BAR: SEARCH, FORMAT PILLS & STATUS FILTER TABS */}
        <section aria-label="Tournament Discovery Filters" className="space-y-4">
          <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3.5 bg-[#141414] border border-white/10 p-3.5 sm:p-4 rounded-none">
            {/* Search Input */}
            <div className="relative w-full lg:w-80">
              <Search className="w-4 h-4 text-[#A3A3A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  setVisibleCount(6)
                }}
                placeholder="Search Free Fire India tournaments..."
                aria-label="Search tournaments"
                className="w-full bg-[#090909] border border-white/15 rounded-none pl-10 pr-20 py-2 text-xs sm:text-sm text-white placeholder-[#71717A] focus:border-[#f5c518] focus:outline-none h-[44px] font-body"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-0 top-0 h-[44px] min-h-[44px] min-w-[44px] px-3 text-[10px] text-[#A3A3A3] hover:text-white bg-[#181818] border border-white/15 hover:border-[#f5c518] rounded-none font-headline font-bold uppercase tracking-wider cursor-pointer inline-flex items-center justify-center transition-colors"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Free Fire India Format Pills (Strictly No Multi-Game Tabs) */}
            <div className="w-full lg:w-auto overflow-x-auto hide-scrollbar">
              <div className="flex items-center gap-2 min-w-max">
                {FORMAT_PILLS.map((pill) => {
                  const isActive = selectedFormat === pill.id
                  return (
                    <button
                      type="button"
                      key={pill.id}
                      onClick={() => {
                        setSelectedFormat(pill.id)
                        setVisibleCount(6)
                      }}
                      className={`px-4 py-2 rounded-none font-headline text-xs uppercase tracking-[0.12em] transition-colors cursor-pointer min-h-[44px] flex items-center shrink-0 select-none ${
                        isActive
                          ? 'bg-[#f5c518] text-[#090909] font-extrabold'
                          : 'bg-[#090909] border border-white/15 text-[#A3A3A3] font-bold hover:text-white hover:border-[#f5c518]/60'
                      }`}
                    >
                      {pill.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Status Filter Tabs with Live Counts + Result Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="w-full sm:w-auto overflow-x-auto hide-scrollbar">
              <div className="flex items-center bg-[#141414] border border-white/10 rounded-none p-1 min-w-max gap-1">
                {statusChips.map((st) => {
                  const isActive = selectedStatus === st
                  const label =
                    st === 'ALL'
                      ? 'All'
                      : st === 'LIVE NOW'
                        ? 'Live'
                        : st === 'UPCOMING'
                          ? 'Upcoming'
                          : 'Completed'

                  return (
                    <button
                      type="button"
                      key={`status-chip-${st}`}
                      onClick={() => {
                        setSelectedStatus(st)
                        setVisibleCount(6)
                      }}
                      className={`px-3.5 sm:px-4 py-2 rounded-none font-headline text-xs uppercase tracking-wider transition-colors cursor-pointer min-h-[44px] flex items-center gap-2 shrink-0 select-none ${
                        isActive
                          ? 'bg-[#f5c518] text-[#090909] font-extrabold'
                          : 'text-[#A3A3A3] font-bold hover:text-white hover:bg-[#181818]'
                      }`}
                    >
                      <span>{label}</span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-mono rounded-none ${
                          isActive
                            ? 'bg-[#090909]/20 text-[#090909]'
                            : 'bg-[#090909] text-[#71717A] border border-white/10'
                        }`}
                      >
                        {statusCounts[st] ?? 0}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 text-[11px] font-mono uppercase tracking-wider text-[#71717A] px-1">
              <span>
                SHOWING <strong className="text-white">{filteredTournaments.length}</strong> TOURNAMENT
                {filteredTournaments.length === 1 ? '' : 'S'}
              </span>
              {(searchQuery || selectedFormat !== 'ALL' || selectedStatus !== 'ALL') && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-[#f5c518] hover:underline font-bold cursor-pointer min-h-[44px] sm:min-h-[32px] px-2 inline-flex items-center"
                >
                  RESET
                </button>
              )}
            </div>
          </div>
        </section>

        {/* 4. TOURNAMENT CARDS GRID */}
        {loading ? (
          <AuthLoader statusText="LOADING TOURNAMENTS..." />
        ) : filteredTournaments.length === 0 ? (
          (() => {
            const emptyProps = searchQuery.trim()
              ? {
                  type: 'search',
                  title: 'No Search Results',
                  sentence: `No tournaments matched "${searchQuery}". Try adjusting your keywords or clearing filters.`,
                  ctaText: 'Reset Filters',
                  secondaryCtaText: 'Clear Search',
                  onCtaClick: resetAllFilters,
                  onSecondaryCtaClick: () => setSearchQuery(''),
                }
              : selectedStatus === 'LIVE NOW'
                ? {
                    type: 'live',
                    title: 'No Live Tournaments',
                    sentence: 'There are no active Free Fire India matches live at this moment.',
                    ctaText: 'Reset Filters',
                    secondaryCtaText: 'Browse All Tournaments',
                    onCtaClick: resetAllFilters,
                    onSecondaryCtaClick: () => setSelectedStatus('ALL'),
                  }
                : selectedStatus === 'COMPLETED'
                  ? {
                      type: 'completed',
                      title: 'No Completed Matches',
                      sentence: 'No finished tournament match records found under this filter.',
                      ctaText: 'Reset Filters',
                      secondaryCtaText: 'Browse All Tournaments',
                      onCtaClick: resetAllFilters,
                      onSecondaryCtaClick: () => setSelectedStatus('ALL'),
                    }
                  : selectedStatus === 'UPCOMING'
                    ? {
                        type: 'upcoming',
                        title: 'No Upcoming Events',
                        sentence: 'No upcoming Free Fire India tournaments scheduled under the selected filter.',
                        ctaText: 'Reset Filters',
                        secondaryCtaText: 'Browse All Tournaments',
                        onCtaClick: resetAllFilters,
                        onSecondaryCtaClick: () => setSelectedStatus('ALL'),
                      }
                    : {
                        type: 'tournaments',
                        title: 'No Tournaments Found',
                        sentence: 'No tournaments match your current format or status filters.',
                        ctaText: 'Reset Filters',
                        secondaryCtaText: 'Browse All Tournaments',
                        onCtaClick: resetAllFilters,
                        onSecondaryCtaClick: resetAllFilters,
                      }
            return <EmptyState {...emptyProps} />
          })()
        ) : (
          <div className="space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 items-stretch">
              {visibleTournaments.map((t, idx) => {
                const modeInfo = getTournamentMode(t)
                const fillPercentage = calculateSlotFillPercentage(t)

                const filledTeams = Number(t.registeredTeams || t.registered_teams || 0)
                const totalTeams = Number(t.maxTeams || t.max_teams || 12)
                const statusState = getTournamentStatusState(t)
                const isFull = statusState.isFull
                const isCompleted = statusState.isCompleted
                const entryFee = t.entryFee || t.entry_fee || 'Free'
                const startDateText = t.startDate || t.start_date || 'Date TBA'
                const startTimeText = t.startTime || t.start_time || ''
                const cardImage = getTournamentImage(t)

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

                const progressText = isCompleted
                  ? 'Finished'
                  : `${filledTeams}/${totalTeams} ${modeInfo.teamUnit}`

                return (
                  <article
                    key={`tourn-card-${t.id}`}
                    className={`bg-[#141414] rounded-none border border-white/10 overflow-hidden hover:border-[#f5c518] transition-all duration-200 group flex flex-col justify-between h-full ${
                      isCompleted ? 'opacity-85' : ''
                    }`}
                  >
                    {/* Cover Image & Badges */}
                    <div className="relative h-44 sm:h-48 bg-[#090909] overflow-hidden">
                      <img
                        src={cardImage}
                        alt={`${t.title} Free Fire India Banner`}
                        loading="lazy"
                        width="480"
                        height="260"
                        className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${
                          isCompleted ? 'grayscale group-hover:grayscale-0' : ''
                        }`}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/35 to-black/45" />

                      <div className="absolute top-3 inset-x-3 flex items-start justify-between gap-2 z-10 pointer-events-none">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="bg-[#090909]/90 px-2.5 py-1 rounded-none text-[10px] font-bold font-headline text-white border border-white/15 uppercase tracking-wider shrink-0">
                            {formatArenaBadge(t.game)}
                          </span>
                          <span className="bg-[#181818]/90 px-2 py-1 rounded-none text-[10px] font-bold font-headline text-[#f29a38] border border-white/15 uppercase tracking-wider shrink-0">
                            {modeInfo.mode}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {userSlotMeta && (
                            <span
                              className={`px-2 py-1 rounded-none text-[10px] font-mono font-bold uppercase tracking-wider border ${userSlotMeta.className}`}
                            >
                              {userSlotMeta.label}
                            </span>
                          )}
                          {renderStatusBadge(statusState)}
                        </div>
                      </div>

                      <span
                        aria-hidden="true"
                        className="absolute right-3.5 -bottom-2 font-headline font-black text-6xl text-white/10 leading-none select-none pointer-events-none"
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    </div>

                    {/* Card Content */}
                    <div className="p-5 flex flex-col flex-grow justify-between gap-4 min-w-0">
                      <div>
                        <h3 className="font-headline font-extrabold text-xl sm:text-2xl text-white mb-1.5 group-hover:text-[#f5c518] transition-colors leading-tight line-clamp-1 uppercase">
                          <Link
                            to={t?.id ? `/tournaments/${t.id}` : '/tournaments'}
                            className="hover:text-[#f5c518] transition-colors"
                          >
                            {t.title}
                          </Link>
                        </h3>
                        <div className="flex items-center justify-between gap-2 text-xs text-[#A3A3A3] font-mono">
                          <p className="flex items-center gap-1.5 truncate min-w-0">
                            <Clock className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
                            <span className="truncate">
                              {startDateText}
                              {startTimeText ? ` • ${startTimeText}` : ''}
                            </span>
                          </p>
                          <span className="text-[10px] text-[#f29a38] uppercase font-bold shrink-0">
                            {modeInfo.mode}
                          </span>
                        </div>
                      </div>

                      <div className="mt-auto space-y-4">
                        <div className="grid grid-cols-3 gap-2 py-3 border-y border-white/10">
                          <div className="min-w-0">
                            <span className="text-[10px] text-[#71717A] font-headline font-bold uppercase tracking-wider block">
                              PRIZE POOL
                            </span>
                            <span className="font-headline font-black text-[#f5c518] text-base sm:text-lg leading-tight truncate block mt-0.5">
                              {formatTournamentPrize(t)}
                            </span>
                          </div>
                          <div className="min-w-0 border-l border-white/10 pl-2.5">
                            <span className="text-[10px] text-[#71717A] font-headline font-bold uppercase tracking-wider block">
                              ENTRY FEE
                            </span>
                            <span className="font-headline font-black text-white text-base sm:text-lg leading-tight truncate block mt-0.5">
                              {entryFee}
                            </span>
                          </div>
                          <div className="min-w-0 border-l border-white/10 pl-2.5">
                            <span className="text-[10px] text-[#71717A] font-headline font-bold uppercase tracking-wider block">
                              SLOTS
                            </span>
                            <span className="font-headline font-black text-white text-base sm:text-lg leading-tight truncate block mt-0.5">
                              {filledTeams}/{totalTeams}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center text-[11px] font-mono">
                            <span className="text-[#71717A] uppercase">SLOT FILL</span>
                            <span className={isFull ? 'text-[#ef4444] font-bold' : 'text-[#f5c518] font-bold'}>
                              {progressText}
                            </span>
                          </div>
                          <div className="w-full bg-[#090909] border border-white/10 rounded-none h-1.5 overflow-hidden">
                            <div
                              className={`h-full rounded-none transition-all duration-300 ${
                                isFull
                                  ? 'bg-[#ef4444]'
                                  : isCompleted
                                    ? 'bg-[#3f3f46]'
                                    : 'bg-gradient-to-r from-[#f29a38] to-[#f5c518]'
                              }`}
                              style={{ width: `${isFull ? 100 : fillPercentage}%` }}
                            />
                          </div>
                        </div>

                        {cardAction.disabled ? (
                          <button
                            type="button"
                            disabled
                            className={getCardCtaClassName(cardAction.tone, true)}
                          >
                            <span>{cardAction.label}</span>
                          </button>
                        ) : (
                          <Link
                            to={cardAction.to}
                            className={getCardCtaClassName(cardAction.tone, false)}
                          >
                            <span>{cardAction.label}</span>
                            <ArrowRight className="w-4 h-4 shrink-0" />
                          </Link>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>

            {filteredTournaments.length > visibleCount && (
              <div className="pt-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 6)}
                  className="px-8 py-3 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/15 hover:border-[#f5c518] text-xs font-headline font-bold text-[#f5c518] uppercase tracking-[0.14em] transition-all min-h-[44px] cursor-pointer"
                >
                  Load More Tournaments ({filteredTournaments.length - visibleCount} Remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}
