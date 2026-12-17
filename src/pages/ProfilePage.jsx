import { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useTournaments } from '../contexts/TournamentContext'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import {
  fetchUserWallet,
  fetchWalletLedger,
  fetchAllUserPrizeCredits,
  subscribeToWalletBalance,
  getAuthoritativeWalletBalance,
} from '../services/walletService'
import {
  Copy,
  Check,
  Edit3,
  Activity,
  Trophy,
  Award,
  Wallet,
  Settings,
  CheckCircle2,
  ChevronRight,
  Flame,
  Crosshair,
  ShieldCheck,
  Gamepad2,
  Users
} from 'lucide-react'
import PlayerHubNav from '../components/profile/PlayerHubNav'

export default function ProfilePage() {
  const { user, profile, loading: authLoading } = useAuth()
  const { showSuccess, showError } = useToast()
  const { tournaments, isUserRegistered } = useTournaments()
  const navigate = useNavigate()

  // 1. Authoritative Wallet Balance Subscription (public.wallets.balance)
  const [walletBalance, setWalletBalance] = useState(getAuthoritativeWalletBalance())
  const [isWalletLoading, setIsWalletLoading] = useState(getAuthoritativeWalletBalance() === null)

  useEffect(() => {
    let isMounted = true

    if (!user?.id) {
      Promise.resolve().then(() => {
        if (isMounted) {
          setWalletBalance(null)
          setIsWalletLoading(false)
        }
      })
      return () => {
        isMounted = false
      }
    }

    // Subscribe to shared authoritative balance changes
    const unsubscribe = subscribeToWalletBalance((updatedBalance) => {
      if (isMounted) {
        setWalletBalance(updatedBalance)
        setIsWalletLoading(false)
      }
    })

    // Fetch authoritative wallet balance on mount
    fetchUserWallet()
      .then((res) => {
        if (isMounted && res?.success && res.wallet) {
          setWalletBalance(Number(res.wallet.balance || 0))
        }
      })
      .catch((err) => {
        console.warn('[ProfilePage fetchUserWallet warn]:', err)
      })
      .finally(() => {
        if (isMounted) {
          setIsWalletLoading(false)
        }
      })

    return () => {
      isMounted = false
      unsubscribe()
    }
  }, [user?.id])

  // 2. Authoritative Verification Status (public.profiles.verification_status)
  // Strictly requires confirmed 'Verified' account state — never mocked or assumed from eligibility
  const [isVerified, setIsVerified] = useState(false)

  useEffect(() => {
    let isMounted = true

    if (!user?.id) {
      Promise.resolve().then(() => {
        if (isMounted) {
          setIsVerified(false)
        }
      })
      return () => {
        isMounted = false
      }
    }

    async function checkAuthoritativeVerification() {
      if (!isSupabaseConfigured) {
        // In local/mock mode: strictly check user metadata or profile state, never assume verified
        const metaStatus = user?.user_metadata?.verification_status
        const profStatus = profile?.verification_status
        if (isMounted) {
          setIsVerified(metaStatus === 'Verified' || profStatus === 'Verified')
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
            setIsVerified(true)
          } else if (profile?.verification_status === 'Verified') {
            setIsVerified(true)
          } else {
            setIsVerified(false)
          }
        }
      } catch (err) {
        console.warn('[ProfilePage verification check warn]:', err)
        if (isMounted) {
          setIsVerified(profile?.verification_status === 'Verified')
        }
      }
    }

    checkAuthoritativeVerification()

    return () => {
      isMounted = false
    }
  }, [user?.id, profile?.verification_status, user?.user_metadata?.verification_status])

  // 3. User Identity Details (Strictly Free Fire India only)
  const meta = user?.user_metadata || {}
  const displayName = meta.username || profile?.username || meta.full_name || user?.email?.split('@')[0] || 'Player'
  const freeFireUid = meta.freeFireUid || meta.game_uid || profile?.game_uid || ''
  const isPro = Boolean(meta.is_pro || profile?.is_pro)
  const bio = meta.bio || ''
  const instagram = meta.instagram || ''
  const whatsappChannel = meta.whatsappChannel || meta.whatsapp_channel || ''

  const avatarUrl =
    meta.avatar_url ||
    meta.avatarUrl ||
    profile?.avatar_url ||
    'https://images.unsplash.com/photo-1566492031773-4f4e44671857?auto=format&fit=crop&w=400&q=80'

  // 4. Tournament Registrations & Matches Meaning Audit
  // userRegistrations = tournament entries / registrations
  const userRegistrations = useMemo(() => {
    if (!Array.isArray(tournaments) || !user) return []
    return tournaments.filter((t) =>
      isUserRegistered(t.id, user.email || user.id || meta.username)
    )
  }, [tournaments, isUserRegistered, user, meta.username])

  // Actual completed matches played (only tournaments with status 'Completed')
  const completedMatches = useMemo(() => {
    return userRegistrations.filter((t) => t.status === 'Completed')
  }, [userRegistrations])

  const matchesPlayedCount = completedMatches.length

  // First-place finishes in completed tournaments
  const winsCount = useMemo(() => {
    return completedMatches.filter((reg) => {
      const teams = Array.isArray(reg.teams_list)
        ? reg.teams_list
        : Array.isArray(reg.teamsList)
          ? reg.teamsList
          : []
      const myTeam = teams.find(
        (team) =>
          (user?.id && team.userId && String(team.userId) === String(user.id)) ||
          team.captain?.toLowerCase() === user?.email?.toLowerCase() ||
          team.email?.toLowerCase() === user?.email?.toLowerCase()
      )
      return myTeam && (myTeam.rank === 1 || myTeam.position === 1)
    }).length
  }, [completedMatches, user])

  // Win Rate calculated strictly over actual completed matches
  const winRate = useMemo(() => {
    if (matchesPlayedCount === 0) return '—'
    return `${Math.round((winsCount / matchesPlayedCount) * 100)}%`
  }, [matchesPlayedCount, winsCount])

  // Confirmed eliminations / kills recorded in completed tournament results
  const totalKills = useMemo(() => {
    return completedMatches.reduce((acc, reg) => {
      const teams = Array.isArray(reg.teams_list)
        ? reg.teams_list
        : Array.isArray(reg.teamsList)
          ? reg.teamsList
          : []
      const myTeam = teams.find(
        (team) =>
          (user?.id && team.userId && String(team.userId) === String(user.id)) ||
          team.captain?.toLowerCase() === user?.email?.toLowerCase() ||
          team.email?.toLowerCase() === user?.email?.toLowerCase()
      )
      return acc + Number(myTeam?.kills || myTeam?.finishes || 0)
    }, 0)
  }, [completedMatches, user])

  // Average kills grounded strictly in completed matches; K/D remains unavailable without verified death data
  const avgKills = useMemo(() => {
    if (matchesPlayedCount === 0) return '—'
    return (totalKills / matchesPlayedCount).toFixed(2)
  }, [matchesPlayedCount, totalKills])
  const kdRatio = '—'

  // 5. Authoritative Tournament Earnings Metric
  // Authoritative sources: public.wallet_ledger PRIZE_CREDIT and public.payout_queue
  // If no authoritative earnings exist in the database, honestly display "—"
  const [authoritativeEarnings, setAuthoritativeEarnings] = useState(null)
  const [hasEarningsData, setHasEarningsData] = useState(false)

  useEffect(() => {
    let isMounted = true

    if (!user?.id) {
      Promise.resolve().then(() => {
        if (isMounted) {
          setAuthoritativeEarnings(null)
          setHasEarningsData(false)
        }
      })
      return () => {
        isMounted = false
      }
    }

    async function loadAuthoritativeEarnings() {
      try {
        let totalPrize = 0

        // Strictly query authoritative public.wallet_ledger for ALL confirmed PRIZE_CREDIT entries (paginated batch traversal, no arbitrary cap)
        const prizeCredits = await fetchAllUserPrizeCredits(user.id)
        const confirmedPrizes = (prizeCredits || []).filter(
          (t) => t.transaction_type === 'PRIZE_CREDIT' && t.direction === 'CREDIT'
        )

        if (confirmedPrizes.length > 0) {
          totalPrize = confirmedPrizes.reduce((acc, t) => acc + Math.abs(Number(t.amount || 0)), 0)
        }

        if (isMounted) {
          if (totalPrize > 0) {
            setAuthoritativeEarnings(totalPrize)
            setHasEarningsData(true)
          } else {
            setAuthoritativeEarnings(null)
            setHasEarningsData(false)
          }
        }
      } catch (err) {
        console.warn('[ProfilePage loadAuthoritativeEarnings exception]:', err)
        if (isMounted) {
          setAuthoritativeEarnings(null)
          setHasEarningsData(false)
        }
      }
    }

    loadAuthoritativeEarnings()

    return () => {
      isMounted = false
    }
  }, [user?.id])

  // 6. UID Copy Action
  const [copied, setCopied] = useState(false)
  const handleCopyUid = () => {
    if (!freeFireUid) {
      showError('No Free Fire UID linked yet. Click Edit Profile to link your UID.')
      return
    }
    navigator.clipboard.writeText(freeFireUid)
    setCopied(true)
    showSuccess('Free Fire India UID copied to clipboard!')
    setTimeout(() => setCopied(false), 2000)
  }

  // 7. Loading Skeleton
  if (authLoading && !user) {
    return (
      <div className="bg-[#090909] text-white font-body min-h-screen pb-20 antialiased">
        <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-6 animate-pulse">
          <div className="h-11 bg-[#141414] rounded-none border border-white/10"></div>
          <div className="h-44 bg-[#141414] rounded-none border border-white/10"></div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-20 bg-[#141414] rounded-none border border-white/10"></div>
            ))}
          </div>
          <div className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-16 bg-[#141414] rounded-none border border-white/10"></div>
            ))}
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="bg-[#090909] text-white font-body min-h-screen pb-20 antialiased selection:bg-[#f5c518] selection:text-[#090909]">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-5 sm:space-y-6">

        <PlayerHubNav />

        {/* ================================================== */}
        {/* 1. PLAYER HERO / IDENTITY SECTION                  */}
        {/* ================================================== */}
        <section
          aria-label="Player Identity"
          className="relative rounded-none bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] p-5 sm:p-6 overflow-hidden"
        >
          {/* Subtle Obsidian Grid & Ambient Highlights */}
          <div
            className="absolute inset-0 pointer-events-none opacity-25"
            style={{
              backgroundImage: 'linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          ></div>
          <div className="absolute top-0 right-0 w-64 h-32 bg-[#f5c518]/10 rounded-none blur-3xl pointer-events-none"></div>
          <div className="absolute bottom-0 left-0 w-64 h-32 bg-[#f29a38]/5 rounded-none blur-3xl pointer-events-none"></div>

          {/* Top Bar: Game Scope Badge + Edit Profile Action */}
          <div className="relative z-10 flex items-center justify-between gap-3 mb-5 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 text-[#f5c518] text-[10px] font-mono font-bold uppercase tracking-widest">
                <Gamepad2 className="w-3 h-3 text-[#f5c518]" />
                <span>FREE FIRE INDIA</span>
              </span>
              {isVerified && (
                <span
                  id="profile-verified-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-none bg-[#10B981]/10 border border-[#10B981]/30 text-[#10B981] text-[10px] font-mono font-bold uppercase tracking-widest"
                >
                  <CheckCircle2 className="w-3 h-3 text-[#10B981]" />
                  <span>VERIFIED</span>
                </span>
              )}
            </div>

            <button
              onClick={() => navigate('/profile/edit')}
              aria-label="Edit Profile"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-none bg-[#181818] hover:bg-[#f5c518] border border-white/15 hover:border-[#f5c518] text-[#A3A3A3] hover:text-[#090909] text-xs font-headline font-bold uppercase tracking-wider transition-all duration-200 cursor-pointer min-h-[44px]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
          </div>

          {/* Hero Content: Avatar + Player Info */}
          <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-5 text-center sm:text-left">
            {/* Avatar with Sharp Ring & Conditional PRO Badge */}
            <div className="relative flex-shrink-0">
              <img
                src={avatarUrl}
                alt={displayName}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-none object-cover ring-2 ring-[#f5c518]/50 ring-offset-2 ring-offset-[#141414]"
              />
              {isPro && (
                <div
                  id="profile-pro-badge"
                  className="absolute -bottom-1 -right-1 bg-[#f5c518] text-[#090909] text-[9px] font-black font-headline px-1.5 py-0.5 rounded-none uppercase tracking-wider border border-[#090909]"
                >
                  PRO
                </div>
              )}
            </div>

            {/* Identity Text & UID */}
            <div className="space-y-2 flex-1 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-headline font-black text-white uppercase tracking-tight leading-none truncate">
                {displayName}
              </h1>

              {/* Free Fire India UID Pill */}
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-0.5">
                <div className="inline-flex items-center gap-2 bg-[#181818] border border-white/10 rounded-none pl-3 pr-1.5 min-h-[44px] text-xs font-mono">
                  <span className="text-[#f5c518] font-bold text-[11px] uppercase tracking-wider">
                    UID:
                  </span>
                  <span className="text-white font-semibold tracking-wider select-all">
                    {freeFireUid || 'Not Linked'}
                  </span>
                  {freeFireUid ? (
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      aria-label="Copy Free Fire India UID"
                      title="Copy Free Fire India UID"
                      className="min-h-[44px] min-w-[44px] px-2 flex items-center justify-center gap-1 text-[#A3A3A3] hover:text-[#f5c518] transition-colors cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#10B981]" />
                          <span className="text-[10px] font-headline font-bold uppercase text-[#10B981]">Copied</span>
                        </>
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ) : (
                    <Link
                      to="/profile/edit"
                      className="min-h-[44px] px-2.5 flex items-center text-[10px] font-headline font-bold uppercase text-[#f5c518] hover:text-[#f29a38] transition-colors"
                    >
                      Link UID
                    </Link>
                  )}
                </div>

                {/* Social Handles if set */}
                {instagram && (
                  <a
                    href={`https://instagram.com/${instagram.replace('@', '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#181818] hover:bg-[#1f1f1f] border border-white/10 hover:border-[#f29a38]/50 text-[#A3A3A3] hover:text-[#f29a38] rounded-none text-[11px] font-mono transition-all"
                  >
                    <span>@{instagram.replace('@', '')}</span>
                  </a>
                )}
                {whatsappChannel && (
                  <a
                    href={whatsappChannel}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#181818] hover:bg-[#1f1f1f] border border-white/10 hover:border-[#10B981]/50 text-[#A3A3A3] hover:text-[#10B981] rounded-none text-[11px] font-mono transition-all"
                  >
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>

              {/* Bio (if available) */}
              {bio && (
                <p className="text-[#A3A3A3] text-xs font-sans italic line-clamp-2 max-w-xl pt-1">
                  "{bio}"
                </p>
              )}
            </div>
          </div>
        </section>

        {/* ================================================== */}
        {/* 2. PLAYER OVERVIEW / TELEMETRY STRIP               */}
        {/* ================================================== */}
        <section aria-label="Competitive Telemetry" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-headline font-bold uppercase tracking-[0.18em] text-[#A3A3A3] flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-[#f5c518]" />
              <span>Competitive Telemetry</span>
            </h2>
            <span className="text-[10px] font-mono text-[#71717A] uppercase tracking-wider">
              Free Fire India Live
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
            {/* 1. Matches (Actual completed matches played) */}
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518]/60 rounded-none p-3.5 sm:p-4 flex flex-col justify-between hover:border-[#f5c518]/60 transition-all group">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3]">
                Matches
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-headline font-black text-white group-hover:text-[#f5c518] transition-colors">
                  {matchesPlayedCount}
                </span>
                <Trophy className="w-4 h-4 text-[#f29a38]/70 group-hover:text-[#f29a38] transition-colors" />
              </div>
            </div>

            {/* 2. Wins (First-place finishes in completed matches) */}
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f29a38]/60 rounded-none p-3.5 sm:p-4 flex flex-col justify-between hover:border-[#f29a38]/60 transition-all group">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3]">
                Wins
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-headline font-black text-white group-hover:text-[#f29a38] transition-colors">
                  {winsCount}
                </span>
                <Flame className="w-4 h-4 text-[#f29a38]/70 group-hover:text-[#f29a38] transition-colors" />
              </div>
            </div>

            {/* 3. Eliminations / Kills (Aggregate kills recorded in match results) */}
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518]/60 rounded-none p-3.5 sm:p-4 flex flex-col justify-between hover:border-[#f5c518]/60 transition-all group">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3]">
                Kills
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-headline font-black text-white group-hover:text-[#f5c518] transition-colors">
                  {totalKills}
                </span>
                <Crosshair className="w-4 h-4 text-[#f5c518]/70 group-hover:text-[#f5c518] transition-colors" />
              </div>
            </div>

            {/* 4. Win Rate (Calculated percentage of completed matches won) */}
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#10B981]/60 rounded-none p-3.5 sm:p-4 flex flex-col justify-between hover:border-[#10B981]/60 transition-all group">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3]">
                Win Rate
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-headline font-black text-white group-hover:text-[#10B981] transition-colors">
                  {winRate}
                </span>
                <ShieldCheck className="w-4 h-4 text-[#10B981]/70 group-hover:text-[#10B981] transition-colors" />
              </div>
            </div>

            {/* 5. Earnings (Authoritative tournament prize earnings or honest '—' unavailable state) */}
            <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#10B981]/60 rounded-none p-3.5 sm:p-4 flex flex-col justify-between hover:border-[#10B981]/60 transition-all group col-span-2 sm:col-span-1">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3]">
                Earnings
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-headline font-black text-white group-hover:text-[#10B981] transition-colors">
                  {hasEarningsData ? `₹${Math.floor(authoritativeEarnings)}` : '—'}
                </span>
                <Wallet className="w-4 h-4 text-[#10B981]/70 group-hover:text-[#10B981] transition-colors" />
              </div>
            </div>
          </div>

          {/* Actionable Empty / Identity Onboarding Banner */}
          {(!freeFireUid || userRegistrations.length === 0) && (
            <div className="bg-[#141414] border border-[#f5c518]/40 border-l-4 border-l-[#f5c518] rounded-none p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="space-y-1 min-w-0">
                <h3 className="font-headline font-extrabold text-sm sm:text-base text-white uppercase tracking-wide">
                  {!freeFireUid ? 'Complete Your Player Identity' : 'No Tournament Entries Recorded Yet'}
                </h3>
                <p className="text-xs text-[#A3A3A3] font-sans leading-relaxed">
                  {!freeFireUid
                    ? 'Link your 10-digit Free Fire India UID to register for tournaments and populate your verified competitive telemetry.'
                    : 'Join an open Free Fire India tournament or assemble a squad to unlock completed match telemetry, podium rates, and prizes.'}
                </p>
              </div>
              <div className="flex flex-col xs:flex-row items-stretch xs:items-center gap-2 shrink-0">
                {!freeFireUid ? (
                  <Link
                    to="/profile/edit"
                    className="min-h-[44px] px-4 py-2 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-black text-xs uppercase tracking-wider rounded-none inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Complete Player Identity</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                ) : (
                  <Link
                    to="/tournaments"
                    className="min-h-[44px] px-4 py-2 bg-[#f5c518] hover:bg-[#f29a38] text-[#090909] font-headline font-black text-xs uppercase tracking-wider rounded-none inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Browse Open Tournaments</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                )}
                <Link
                  to="/profile/team"
                  className="min-h-[44px] px-4 py-2 bg-[#18181B] hover:bg-[#27272A] border border-white/15 hover:border-[#f5c518]/50 text-white font-headline font-bold text-xs uppercase tracking-wider rounded-none inline-flex items-center justify-center transition-colors"
                >
                  <span>Manage Squad</span>
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* ================================================== */}
        {/* 3. PROFILE CONTROL CENTER                          */}
        {/* ================================================== */}
        <section aria-label="Profile Control Center" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-headline font-bold uppercase tracking-[0.18em] text-[#A3A3A3]">
              Profile Control Center
            </h2>
            <span className="text-[10px] font-mono text-[#71717A] uppercase tracking-wider">
              Navigation
            </span>
          </div>

          <div className="space-y-2.5">
            {/* 1. STATISTICS */}
            <Link
              to="/profile/statistics"
              className="flex items-center justify-between p-4 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/50 transition-all duration-200 group cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/25 flex items-center justify-center text-[#f5c518] group-hover:scale-105 transition-all">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-headline font-bold uppercase tracking-wider text-white group-hover:text-[#f5c518] transition-colors">
                    Statistics
                  </h3>
                  <p className="text-[11px] text-[#A3A3A3] font-sans">
                    Performance &amp; telemetry
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span
                  title="K/D ratio unavailable because verified death counts are not tracked"
                  className="hidden sm:inline-block px-2.5 py-0.5 rounded-none bg-[#181818] border border-white/10 text-[10px] font-mono text-[#A3A3A3]"
                >
                  {matchesPlayedCount > 0 ? `${avgKills} Avg Kills • K/D ${kdRatio}` : 'K/D Unavailable'}
                </span>
                <ChevronRight className="w-4 h-4 text-[#71717A] group-hover:text-[#f5c518] group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* TEAM MANAGEMENT */}
            <Link
              to="/profile/team"
              className="flex items-center justify-between p-4 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/50 transition-all duration-200 group cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/25 flex items-center justify-center text-[#f5c518] group-hover:scale-105 transition-all">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-headline font-bold uppercase tracking-wider text-white group-hover:text-[#f5c518] transition-colors">
                    Team Management
                  </h3>
                  <p className="text-[11px] text-[#A3A3A3] font-sans">
                    Squad roster &amp; invitations
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-none bg-[#181818] border border-white/10 text-[10px] font-mono text-[#A3A3A3]">
                  Squad
                </span>
                <ChevronRight className="w-4 h-4 text-[#71717A] group-hover:text-[#f5c518] group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* 2. MATCHES */}
            <Link
              to="/profile/history"
              className="flex items-center justify-between p-4 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f29a38]/50 transition-all duration-200 group cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-none bg-[#f29a38]/10 border border-[#f29a38]/25 flex items-center justify-center text-[#f29a38] group-hover:scale-105 transition-all">
                  <Trophy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-headline font-bold uppercase tracking-wider text-white group-hover:text-[#f29a38] transition-colors">
                    Matches
                  </h3>
                  <p className="text-[11px] text-[#A3A3A3] font-sans">
                    Tournament history
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-none bg-[#181818] border border-white/10 text-[10px] font-mono text-[#A3A3A3]">
                  {userRegistrations.length} {userRegistrations.length === 1 ? 'Tournament' : 'Tournaments'}
                </span>
                <ChevronRight className="w-4 h-4 text-[#71717A] group-hover:text-[#f29a38] group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* 3. TROPHIES */}
            <Link
              to="/profile/achievements"
              className="flex items-center justify-between p-4 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/50 transition-all duration-200 group cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/25 flex items-center justify-center text-[#f5c518] group-hover:scale-105 transition-all">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-headline font-bold uppercase tracking-wider text-white group-hover:text-[#f5c518] transition-colors">
                    Trophies
                  </h3>
                  <p className="text-[11px] text-[#A3A3A3] font-sans">
                    Achievements &amp; badges
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-none bg-[#181818] border border-white/10 text-[10px] font-mono text-[#A3A3A3]">
                  Cabinet
                </span>
                <ChevronRight className="w-4 h-4 text-[#71717A] group-hover:text-[#f5c518] group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* 4. WALLET */}
            <Link
              to="/wallet"
              className="flex items-center justify-between p-4 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#10B981]/50 transition-all duration-200 group cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-none bg-[#10B981]/10 border border-[#10B981]/25 flex items-center justify-center text-[#10B981] group-hover:scale-105 transition-all">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-headline font-bold uppercase tracking-wider text-white group-hover:text-[#10B981] transition-colors">
                    Wallet
                  </h3>
                  <p className="text-[11px] text-[#A3A3A3] font-sans">
                    Available balance
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="px-2.5 py-0.5 rounded-none bg-[#10B981]/10 border border-[#10B981]/30 text-[11px] font-mono font-bold text-[#10B981] inline-flex items-center">
                  {isWalletLoading ? (
                    <span
                      className="inline-block w-14 h-3.5 bg-[#181818] animate-pulse rounded-none"
                      role="status"
                      aria-label="Loading wallet balance"
                    />
                  ) : walletBalance !== null ? (
                    `₹${Math.floor(walletBalance)}`
                  ) : (
                    'Unavailable'
                  )}
                </span>
                <ChevronRight className="w-4 h-4 text-[#71717A] group-hover:text-[#10B981] group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* 5. SETTINGS */}
            <Link
              to="/settings"
              className="flex items-center justify-between p-4 rounded-none bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/50 transition-all duration-200 group cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-none bg-white/5 border border-white/15 flex items-center justify-center text-[#A3A3A3] group-hover:text-[#f5c518] group-hover:scale-105 transition-all">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-headline font-bold uppercase tracking-wider text-white group-hover:text-[#f5c518] transition-colors">
                    Settings
                  </h3>
                  <p className="text-[11px] text-[#A3A3A3] font-sans">
                    Account &amp; preferences
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-none bg-[#181818] border border-white/10 text-[10px] font-mono text-[#A3A3A3]">
                  Configure
                </span>
                <ChevronRight className="w-4 h-4 text-[#71717A] group-hover:text-[#f5c518] group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>
          </div>
        </section>

      </main>
    </div>
  )
}
