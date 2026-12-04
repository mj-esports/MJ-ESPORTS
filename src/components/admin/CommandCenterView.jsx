import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Shield,
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Trophy,
  RefreshCw,
  Zap,
  PlusCircle,
  Swords,
  ChevronRight,
  AlertCircle
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import AdminStatusBadge from './AdminStatusBadge'

export default function CommandCenterView({ tournaments = [], setActiveTab }) {

  const [metrics, setMetrics] = useState({
    totalUsers: 0,
    totalTournaments: 0,
    activeTournaments: 0,
    openRegistrations: 0,
    completedTournaments: 0,
    totalRegistrations: 0,
    pendingPaymentsCount: 0,
    verifiedPaymentsCount: 0,
    pendingWithdrawalsCount: 0,
    totalPrizePool: 0,
    totalRevenue: 0,
  })

  const [recentRegistrations, setRecentRegistrations] = useState([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(null)

  const fetchCommandCenterData = useCallback(async () => {
    setLoading(true)
    setFetchError(null)

    try {
      if (isSupabaseConfigured) {
        const [
          { count: usersCount, error: usersErr },
          { data: dbTournaments, error: tournsErr },
          { data: dbRegistrations, error: regsErr },
          { data: dbWithdrawals, error: withErr },
        ] = await Promise.all([
          supabase.from('user_roles').select('*', { count: 'exact', head: true }),
          supabase
            .from('tournaments')
            .select('id, title, game, format, prize_pool, entry_fee, max_teams, registered_teams, start_date, start_time, status, room_status, created_at')
            .order('created_at', { ascending: false }),
          supabase
            .from('tournament_registrations')
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('wallet_transactions')
            .select('id, type, amount, status, created_at')
            .eq('type', 'Withdrawal')
            .eq('status', 'Pending'),
        ])

        if (usersErr) console.warn('[CommandCenter Users Notice]:', usersErr.message)
        if (tournsErr) console.warn('[CommandCenter Tournaments Notice]:', tournsErr.message)
        if (regsErr) console.warn('[CommandCenter Registrations Notice]:', regsErr.message)
        if (withErr) console.warn('[CommandCenter Withdrawals Notice]:', withErr.message)

        const loadedTournaments = dbTournaments || []
        const loadedRegistrations = dbRegistrations || []
        const loadedWithdrawals = dbWithdrawals || []

        const totalUserCount = usersCount !== null ? usersCount : 0
        const activeTournamentList = loadedTournaments.length > 0 ? loadedTournaments : tournaments

        const activeTourn = activeTournamentList.filter(
          (t) => t.status === 'Registration Open' || t.status === 'Live Now' || t.status === 'Bracket Locked' || t.status === 'LIVE' || t.status === 'OPEN'
        ).length

        const openRegs = activeTournamentList.filter(
          (t) => t.status === 'Registration Open' || t.status === 'OPEN'
        ).length

        const completedTourn = activeTournamentList.filter(
          (t) => t.status === 'Completed' || t.status === 'COMPLETED'
        ).length

        const totalRegs = loadedRegistrations.length > 0
          ? loadedRegistrations.length
          : activeTournamentList.reduce((acc, t) => acc + (t.registered_teams || t.registeredTeams || 0), 0)

        const pendingPay = loadedRegistrations.filter(
          (r) => r.status === 'Pending' || r.payment_status === 'Pending' || r.payment_status === 'PENDING'
        ).length

        const verifiedPay = loadedRegistrations.filter(
          (r) => r.status === 'Approved' || r.payment_status === 'SUCCESS' || r.payment_status === 'Paid'
        ).length

        let sumPrizePool = 0
        activeTournamentList.forEach((t) => {
          const raw = String(t.prize_pool || t.prizePool || '0').replace(/[^0-9]/g, '')
          const num = parseInt(raw, 10)
          if (!isNaN(num)) sumPrizePool += num
        })

        const revenue = loadedRegistrations.reduce((acc, r) => {
          if (r.status === 'Approved' || r.payment_status === 'SUCCESS' || r.payment_status === 'Paid') {
            const feeStr = r.entry_fee || '0'
            const num = parseInt(feeStr.replace(/[^0-9]/g, ''), 10)
            return acc + (isNaN(num) ? 0 : num)
          }
          return acc
        }, 0)

        setMetrics({
          totalUsers: totalUserCount,
          totalTournaments: activeTournamentList.length,
          activeTournaments: activeTourn,
          openRegistrations: openRegs,
          completedTournaments: completedTourn,
          totalRegistrations: totalRegs,
          pendingPaymentsCount: pendingPay,
          verifiedPaymentsCount: verifiedPay,
          pendingWithdrawalsCount: loadedWithdrawals.length,
          totalPrizePool: sumPrizePool,
          totalRevenue: revenue,
        })

        setRecentRegistrations(loadedRegistrations.slice(0, 5))
      } else {
        const totalTourn = tournaments.length
        const activeTourn = tournaments.filter((t) => t.status === 'Registration Open' || t.status === 'Live Now').length
        const openRegs = tournaments.filter((t) => t.status === 'Registration Open').length
        const completedTourn = tournaments.filter((t) => t.status === 'Completed').length
        const totalRegs = tournaments.reduce((acc, t) => acc + (t.registeredTeams || 0), 0)

        let sumPrizePool = 0
        tournaments.forEach((t) => {
          const raw = String(t.prize_pool || t.prizePool || '0').replace(/[^0-9]/g, '')
          const num = parseInt(raw, 10)
          if (!isNaN(num)) sumPrizePool += num
        })

        setMetrics({
          totalUsers: 0,
          totalTournaments: totalTourn,
          activeTournaments: activeTourn,
          openRegistrations: openRegs,
          completedTournaments: completedTourn,
          totalRegistrations: totalRegs,
          pendingPaymentsCount: 0,
          verifiedPaymentsCount: totalRegs,
          pendingWithdrawalsCount: 0,
          totalPrizePool: sumPrizePool,
          totalRevenue: 0,
        })
      }
    } catch (err) {
      console.error('[CommandCenter Data Exception]:', err)
      setFetchError('Failed to synchronize live operational status.')
    } finally {
      setLoading(false)
    }
  }, [tournaments])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) fetchCommandCenterData()
    })
    return () => {
      cancelled = true
    }
  }, [fetchCommandCenterData])

  // Derive Attention Required items based on real operational states
  const attentionItems = useMemo(() => {
    const items = []

    if (metrics.pendingPaymentsCount > 0) {
      items.push({
        id: 'pending-payments',
        title: 'Payment Verification Queue',
        count: metrics.pendingPaymentsCount,
        severity: 'HIGH',
        description: `${metrics.pendingPaymentsCount} payment receipt(s) awaiting verification`,
        actionLabel: 'Review Payments',
        tabTarget: 'finance',
        icon: CreditCard,
        color: 'text-[#f5c518]',
      })
    }

    if (metrics.pendingWithdrawalsCount > 0) {
      items.push({
        id: 'pending-withdrawals',
        title: 'Pending Withdrawals',
        count: metrics.pendingWithdrawalsCount,
        severity: 'HIGH',
        description: `${metrics.pendingWithdrawalsCount} player withdrawal request(s) in queue`,
        actionLabel: 'Audit Payouts',
        tabTarget: 'finance',
        icon: AlertTriangle,
        color: 'text-[#f29a38]',
      })
    }

    if (metrics.activeTournaments > 0) {
      items.push({
        id: 'active-matches',
        title: 'Live Tournament Operations',
        count: metrics.activeTournaments,
        severity: 'INFO',
        description: `${metrics.activeTournaments} tournament arena(s) in active lifecycle`,
        actionLabel: 'Match Control',
        tabTarget: 'matches',
        icon: Swords,
        color: 'text-[#f5c518]',
      })
    }

    return items
  }, [metrics])

  return (
    <div className="space-y-5 sm:space-y-6 antialiased pb-16 sm:pb-12 text-xs w-full max-w-full overflow-x-hidden box-border">

      {/* 1. DASHBOARD HEADER / ADMIN COMMAND CENTER */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-4 sm:p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 w-full box-border">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-headline font-bold text-[#f5c518] uppercase tracking-wider mb-1">
            <Shield className="w-4 h-4 shrink-0" />
            <span>Admin Command Center</span>
          </div>
          <h1 className="font-headline text-xl sm:text-2xl lg:text-3xl font-extrabold text-white tracking-tight leading-tight">
            Operations Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-[#a3a3a3] font-body mt-1 max-w-2xl leading-relaxed">
            Monitor tournaments, players, matches, registrations, and financial activity.
          </p>
        </div>

        {/* Identity & Status Indicators */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 self-start sm:self-auto">
          <div className="px-3 py-1.5 bg-[#181818] border border-white/10 rounded-none flex items-center gap-2 select-none">
            <span className="w-2 h-2 rounded-none bg-emerald-500 animate-pulse"></span>
            <span className="text-[10px] font-headline font-bold text-emerald-400 uppercase tracking-wider">
              OPERATIONAL
            </span>
          </div>

          <button
            onClick={fetchCommandCenterData}
            disabled={loading}
            className="p-2 bg-[#181818] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/40 text-[#a3a3a3] hover:text-[#f5c518] rounded-none transition-all cursor-pointer disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
            title="Refresh Operational State"
            aria-label="Refresh Dashboard State"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {fetchError && (
        <div className="p-3.5 sm:p-4 bg-red-950/30 border border-red-900/40 rounded-none flex items-center gap-3 text-red-400 text-xs font-body">
          <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {/* 2. PLATFORM KEY METRICS (6 CARDS) */}
      <section className="space-y-2.5 sm:space-y-3">
        <h2 className="text-xs font-headline font-bold uppercase tracking-wider text-[#a3a3a3] flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
          <span>Platform Key Metrics</span>
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
          
          {/* Active Tournaments */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-3 sm:p-4 flex flex-col justify-between min-h-[105px] sm:min-h-[115px] shadow-sm">
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold tracking-wider leading-tight">Active Tournaments</span>
            <div className="space-y-0.5 mt-2">
              <span className="text-xl sm:text-2xl font-bold font-headline text-[#f5c518] block leading-tight">
                {metrics.activeTournaments}
              </span>
              <span className="text-[9px] text-[#a3a3a3] uppercase font-body block truncate">Running / Live</span>
            </div>
          </div>

          {/* Open Registrations */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-3 sm:p-4 flex flex-col justify-between min-h-[105px] sm:min-h-[115px] shadow-sm">
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold tracking-wider leading-tight">Open Registrations</span>
            <div className="space-y-0.5 mt-2">
              <span className="text-xl sm:text-2xl font-bold font-headline text-white block leading-tight">
                {metrics.openRegistrations}
              </span>
              <span className="text-[9px] text-[#a3a3a3] uppercase font-body block truncate">Accepting Teams</span>
            </div>
          </div>

          {/* Registered Players */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-3 sm:p-4 flex flex-col justify-between min-h-[105px] sm:min-h-[115px] shadow-sm">
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold tracking-wider leading-tight">Registered Players</span>
            <div className="space-y-0.5 mt-2">
              <span className="text-xl sm:text-2xl font-bold font-headline text-white block leading-tight">
                {metrics.totalRegistrations}
              </span>
              <span className="text-[9px] text-[#a3a3a3] uppercase font-body block truncate">Teams & Rosters</span>
            </div>
          </div>

          {/* Total Prize Pool */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-3 sm:p-4 flex flex-col justify-between min-h-[105px] sm:min-h-[115px] shadow-sm">
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold tracking-wider leading-tight">Total Prize Pool</span>
            <div className="space-y-0.5 mt-2">
              <span className="text-xl sm:text-2xl font-bold font-headline text-[#f5c518] block leading-tight">
                ₹{metrics.totalPrizePool.toLocaleString('en-IN')}
              </span>
              <span className="text-[9px] text-[#a3a3a3] uppercase font-body block truncate">Tournament Pools</span>
            </div>
          </div>

          {/* Pending Withdrawals */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-3 sm:p-4 flex flex-col justify-between min-h-[105px] sm:min-h-[115px] shadow-sm">
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold tracking-wider leading-tight">Pending Withdrawals</span>
            <div className="space-y-0.5 mt-2">
              <span className={`text-xl sm:text-2xl font-bold font-headline block leading-tight ${metrics.pendingWithdrawalsCount > 0 ? 'text-[#f29a38]' : 'text-white'}`}>
                {metrics.pendingWithdrawalsCount}
              </span>
              <span className="text-[9px] text-[#a3a3a3] uppercase font-body block truncate">Payout Requests</span>
            </div>
          </div>

          {/* Today's Revenue */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-3 sm:p-4 flex flex-col justify-between min-h-[105px] sm:min-h-[115px] shadow-sm">
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold tracking-wider leading-tight">Today's Revenue</span>
            <div className="space-y-0.5 mt-2">
              <span className="text-xl sm:text-2xl font-bold font-headline text-emerald-400 block leading-tight">
                ₹{metrics.totalRevenue.toLocaleString('en-IN')}
              </span>
              <span className="text-[9px] text-[#a3a3a3] uppercase font-body block truncate">Verified Entries</span>
            </div>
          </div>

        </div>
      </section>

      {/* 3. QUICK OPERATIONS */}
      <section className="space-y-2.5 sm:space-y-3">
        <h2 className="text-xs font-headline font-bold uppercase tracking-wider text-[#a3a3a3] flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
          <span>Quick Operations</span>
        </h2>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
          <button
            onClick={() => setActiveTab('tournaments')}
            className="p-3.5 sm:p-4 bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/40 rounded-none text-left transition-all group cursor-pointer flex flex-col justify-between min-h-[110px] sm:min-h-[120px] w-full"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518] mb-2.5 group-hover:scale-105 transition-transform shrink-0">
              <PlusCircle className="w-4 h-4" />
            </div>
            <div>
              <p className="font-headline font-bold text-xs sm:text-sm text-white group-hover:text-[#f5c518] transition-colors leading-tight line-clamp-1">
                Create Tournament
              </p>
              <p className="text-[10px] text-[#a3a3a3] font-body mt-1 leading-snug line-clamp-2">
                Draft & launch new arena
              </p>
            </div>
          </button>

          <button
            onClick={() => setActiveTab('matches')}
            className="p-3.5 sm:p-4 bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/40 rounded-none text-left transition-all group cursor-pointer flex flex-col justify-between min-h-[110px] sm:min-h-[120px] w-full"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518] mb-2.5 group-hover:scale-105 transition-transform shrink-0">
              <Swords className="w-4 h-4" />
            </div>
            <div>
              <p className="font-headline font-bold text-xs sm:text-sm text-white uppercase group-hover:text-[#f5c518] transition-colors leading-tight line-clamp-1">
                Match Control
              </p>
              <p className="text-[10px] text-[#a3a3a3] font-body mt-1 leading-snug line-clamp-2">
                Live room credentials & scores
              </p>
            </div>
          </button>

          <button
            onClick={() => setActiveTab('finance')}
            className="p-3.5 sm:p-4 bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518]/40 rounded-none text-left transition-all group cursor-pointer flex flex-col justify-between min-h-[110px] sm:min-h-[120px] w-full"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 flex items-center justify-center text-[#f5c518] mb-2.5 group-hover:scale-105 transition-transform shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <p className="font-headline font-bold text-xs sm:text-sm text-white uppercase group-hover:text-[#f5c518] transition-colors leading-tight line-clamp-1">
                Review Payments
              </p>
              <p className="text-[10px] text-[#a3a3a3] font-body mt-1 leading-snug line-clamp-2">
                Verify pending entry receipts
              </p>
            </div>
          </button>

          <button
            onClick={() => setActiveTab('finance')}
            className="p-3.5 sm:p-4 bg-[#141414] hover:bg-[#181818] border border-white/10 hover:border-[#f29a38]/40 rounded-none text-left transition-all group cursor-pointer flex flex-col justify-between min-h-[110px] sm:min-h-[120px] w-full"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-none bg-[#f29a38]/10 border border-[#f29a38]/30 flex items-center justify-center text-[#f29a38] mb-2.5 group-hover:scale-105 transition-transform shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <p className="font-headline font-bold text-xs sm:text-sm text-white uppercase group-hover:text-[#f29a38] transition-colors leading-tight line-clamp-1">
                Review Withdrawals
              </p>
              <p className="text-[10px] text-[#a3a3a3] font-body mt-1 leading-snug line-clamp-2">
                Process bank payout ledger
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* 4. ATTENTION REQUIRED & LIVE OPERATIONS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">

        {/* Attention Required Queue */}
        <div className="lg:col-span-1 bg-[#141414] border border-white/10 rounded-none p-4 sm:p-5 space-y-3.5 flex flex-col justify-between h-full shadow-md">
          <div>
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
              <h3 className="font-headline text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#f29a38] shrink-0" />
                <span>Attention Required</span>
              </h3>
              <span className="text-[10px] font-label-bold text-[#a3a3a3] uppercase">
                {attentionItems.length} Actions
              </span>
            </div>

            {attentionItems.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                <p className="text-xs font-bold text-white uppercase font-headline">No Actions Required</p>
                <p className="text-[11px] text-[#a3a3a3] font-body">All match submissions and payout requests are clear.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {attentionItems.map((item) => {
                  const Icon = item.icon
                  return (
                    <div
                      key={item.id}
                      className="p-3 bg-[#181818] border border-white/10 rounded-none space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon className={`w-4 h-4 ${item.color} shrink-0`} />
                          <span className="font-headline font-bold text-xs text-white uppercase truncate">{item.title}</span>
                        </div>
                        <span className="px-2 py-0.5 bg-[#f29a38]/15 text-[#f29a38] border border-[#f29a38]/30 text-[9px] font-headline font-bold rounded-none uppercase shrink-0">
                          {item.count} Pending
                        </span>
                      </div>
                      <p className="text-xs text-[#a3a3a3] font-body leading-relaxed">{item.description}</p>
                      <button
                        onClick={() => setActiveTab(item.tabTarget)}
                        className="w-full mt-1 py-2 bg-[#141414] hover:bg-[#f5c518] text-white hover:text-[#090909] border border-white/10 hover:border-[#f5c518] rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
                      >
                        <span>{item.actionLabel}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Live Operations & Match Control Preview */}
        <div className="lg:col-span-2 bg-[#141414] border border-white/10 rounded-none p-4 sm:p-5 space-y-3.5 flex flex-col justify-between h-full shadow-md">
          <div>
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
              <h3 className="font-headline text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#f5c518] shrink-0" />
                <span>Live Operations</span>
              </h3>
              <button
                onClick={() => setActiveTab('tournaments')}
                className="text-xs font-headline font-bold text-[#f5c518] hover:underline flex items-center gap-1 uppercase cursor-pointer"
              >
                <span>Manage Tournaments</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {tournaments.length === 0 ? (
              <div className="py-8 text-center text-[#a3a3a3] font-body">
                No tournaments available in live operations.
              </div>
            ) : (
              <div className="space-y-2.5">
                {tournaments.slice(0, 4).map((t) => {
                  const filled = t.registered_teams || t.registeredTeams || 0
                  const capacity = t.max_teams || t.maxTeams || 48
                  return (
                    <div
                      key={t.id}
                      className="p-3 bg-[#181818] border border-white/10 rounded-none flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-headline font-bold text-xs text-white uppercase truncate max-w-[200px] sm:max-w-[280px]" title={t.title}>
                            {t.title}
                          </span>
                          <AdminStatusBadge status={t.status || 'OPEN'} size="xs" />
                        </div>
                        <span className="text-xs text-[#a3a3a3] font-body block mt-0.5">
                          {t.game || 'FREE FIRE INDIA'} &bull; {t.format || 'SQUAD'} &bull; {filled}/{capacity} Teams
                        </span>
                      </div>

                      <button
                        onClick={() => setActiveTab('matches', t.id)}
                        className="px-3.5 py-1.5 bg-[#141414] hover:bg-[#f5c518] text-white hover:text-[#090909] border border-white/10 hover:border-[#f5c518] rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center justify-center gap-1 cursor-pointer shrink-0 min-h-[44px]"
                      >
                        <span>Control</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* 5. TOURNAMENT SNAPSHOT TABLE */}
      <section className="space-y-3.5 sm:space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-base sm:text-lg font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#f5c518] shrink-0" />
            <span>Tournament Snapshot</span>
          </h2>
          <button
            onClick={() => setActiveTab('tournaments')}
            className="text-xs font-headline font-bold text-[#f5c518] hover:underline flex items-center gap-1 uppercase cursor-pointer"
          >
            <span>View All</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden shadow-xl">
          {tournaments.length === 0 ? (
            <div className="py-8 text-center text-[#a3a3a3] font-body">
              No tournament snapshot data recorded.
            </div>
          ) : (
            <>
              {/* Desktop Snapshot Table */}
              <div className="overflow-x-auto w-full hidden sm:block">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-white/10 bg-[#181818] text-[#a3a3a3] text-[10px] font-headline uppercase font-bold tracking-wider">
                      <th className="py-3 px-4">Tournament</th>
                      <th className="py-3 px-4">Game / Format</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Teams</th>
                      <th className="py-3 px-4">Prize Pool</th>
                      <th className="py-3 px-4 text-right pr-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {tournaments.slice(0, 6).map((t) => {
                      const filled = t.registered_teams || t.registeredTeams || 0
                      const capacity = t.max_teams || t.maxTeams || 48
                      return (
                        <tr key={t.id} className="hover:bg-[#181818] transition-colors">
                          <td className="py-3 px-4 min-w-0 max-w-[200px]">
                            <span className="font-bold text-white block truncate font-headline" title={t.title}>
                              {t.title}
                            </span>
                            <span className="text-[10px] text-[#a3a3a3] block font-mono">
                              ID: {String(t.id).substring(0, 8)}...
                            </span>
                          </td>
                          <td className="py-3 px-4 text-white font-headline">
                            <span>{t.game || 'FREE FIRE INDIA'}</span>
                            <span className="text-[10px] text-[#a3a3a3] block">{t.format || 'SQUAD'}</span>
                          </td>
                          <td className="py-3 px-4">
                            <AdminStatusBadge status={t.status || 'OPEN'} size="xs" />
                          </td>
                          <td className="py-3 px-4 font-headline text-white">
                            {filled}/{capacity}
                          </td>
                          <td className="py-3 px-4 font-headline font-bold text-[#f5c518]">
                            {t.prize_pool || t.prizePool || '—'}
                          </td>
                          <td className="py-3 px-4 text-right pr-4">
                            <button
                              onClick={() => setActiveTab('tournaments')}
                              className="px-2.5 py-1 bg-[#181818] hover:bg-[#f5c518] text-[#a3a3a3] hover:text-[#090909] border border-white/10 hover:border-[#f5c518] rounded-none text-[10px] font-headline font-bold uppercase transition-all cursor-pointer min-h-[44px] sm:min-h-[32px]"
                            >
                              Manage
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Snapshot Cards (< 640px) */}
              <div className="sm:hidden divide-y divide-white/10">
                {tournaments.slice(0, 5).map((t) => {
                  const filled = t.registered_teams || t.registeredTeams || 0
                  const capacity = t.max_teams || t.maxTeams || 48
                  return (
                    <div key={t.id} className="p-3.5 space-y-2 bg-[#141414]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white font-headline text-xs truncate max-w-[190px]" title={t.title}>
                          {t.title}
                        </span>
                        <AdminStatusBadge status={t.status || 'OPEN'} size="xs" />
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#a3a3a3] font-body">
                        <span>{t.game || 'FREE FIRE INDIA'} &bull; {t.format || 'SQUAD'}</span>
                        <span className="font-headline font-bold text-[#f5c518] text-xs">{t.prize_pool || t.prizePool || '—'}</span>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-[#a3a3a3]">Teams: <strong className="text-white">{filled}/{capacity}</strong></span>
                        <button
                          onClick={() => setActiveTab('tournaments')}
                          className="px-3 py-1 bg-[#181818] hover:bg-[#f5c518] text-[#a3a3a3] hover:text-[#090909] border border-white/10 hover:border-[#f5c518] rounded-none text-[10px] font-headline font-bold uppercase transition-all cursor-pointer min-h-[44px]"
                        >
                          Manage
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </section>

      {/* 6. RECENT PLATFORM ACTIVITY STREAM */}
      <section className="space-y-2.5 sm:space-y-3">
        <h2 className="text-xs font-headline font-bold uppercase tracking-wider text-[#a3a3a3] flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-[#f5c518] shrink-0" />
          <span>Recent Platform Activity</span>
        </h2>

        <div className="bg-[#141414] border border-white/10 rounded-none p-3.5 sm:p-4 shadow-sm">
          {recentRegistrations.length === 0 ? (
            <div className="py-6 text-center text-[#a3a3a3] font-body">
              No recent tournament registrations or ledger activity recorded.
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {recentRegistrations.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between text-xs font-body first:pt-0 last:pb-0 gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-white truncate max-w-[190px] sm:max-w-[280px] block font-headline">
                      {r.team_name || r.captain_name || 'Tournament Registration'}
                    </span>
                    <span className="text-[10px] text-[#a3a3a3] block font-mono">
                      {r.created_at ? new Date(r.created_at).toLocaleString() : 'Recent activity'}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-none text-[9px] font-headline font-bold uppercase shrink-0">
                    {r.status || 'Received'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

    </div>
  )
}
