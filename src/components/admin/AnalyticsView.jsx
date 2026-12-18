import { useState, useEffect, useMemo, useCallback } from 'react'
import { MiniMJLoader } from '../AuthLoader'
import {
  TrendingUp,
  Users,
  Trophy,
  Activity,
  BarChart2,
  DollarSign,
  Shield,
  Percent,
  RotateCcw,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'

export default function AnalyticsView({ tournaments = [] }) {
  const [loading, setLoading] = useState(true)
  const [dbPlayersCount, setDbPlayersCount] = useState(null)
  const [dbTeamsCount, setDbTeamsCount] = useState(null)
  const [dbRegistrations, setDbRegistrations] = useState([])
  const [dbPayments, setDbPayments] = useState([])
  const [dbRefunds, setDbRefunds] = useState([])

  const fetchAnalyticsData = useCallback(async () => {
    setLoading(true)
    try {
      if (isSupabaseConfigured) {
        const [
          { count: pCount },
          { count: tCount },
          { data: rData },
          { data: payData },
          { data: refData },
        ] = await Promise.all([
          supabase.from('user_roles').select('*', { count: 'exact', head: true }),
          supabase.from('teams').select('*', { count: 'exact', head: true }),
          supabase
            .from('tournament_registrations')
            .select('id, tournament_id, status, payment_status, registered_at, created_at'),
          supabase
            .from('tournament_payments')
            .select('id, tournament_id, amount, status, created_at, verified_at, consumed_at'),
          supabase
            .from('tournament_refunds')
            .select('id, tournament_id, amount, status, created_at, completed_at'),
        ])

        setDbPlayersCount(typeof pCount === 'number' ? pCount : null)
        setDbTeamsCount(typeof tCount === 'number' ? tCount : null)
        setDbRegistrations(rData || [])
        setDbPayments(payData || [])
        setDbRefunds(refData || [])
      } else {
        setDbPlayersCount(null)
        setDbTeamsCount(null)
        setDbRegistrations([])
        setDbPayments([])
        setDbRefunds([])
      }
    } catch (err) {
      console.warn('[Analytics Fetch Warning]:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchAnalyticsData()
      }
    })
    return () => {
      cancelled = true
    }
  }, [fetchAnalyticsData])

  // 1. Grounded Executive Telemetry Metrics Calculation
  const telemetry = useMemo(() => {
    const totalTournaments = tournaments.length
    const completedTournaments = tournaments.filter((t) => t.status === 'Completed' || t.status === 'Prize Distributed').length
    const liveTournaments = tournaments.filter((t) => t.status === 'Live Now').length

    let totalSlots = 0
    let fallbackRegCount = 0

    tournaments.forEach((t) => {
      const maxSlots = Number(t.maxTeams ?? t.max_teams ?? 0)
      const regCount = Number(t.registeredTeams ?? t.registered_teams ?? 0)
      totalSlots += maxSlots
      fallbackRegCount += regCount
    })

    const activeRegs = dbRegistrations.filter(
      (r) => !['rejected', 'cancelled'].includes(String(r.status || '').toLowerCase())
    )
    const totalRegisteredSlots = isSupabaseConfigured && dbRegistrations.length > 0
      ? activeRegs.length
      : fallbackRegCount

    const fillRatePct =
      totalSlots > 0
        ? Math.min(100, Math.round((totalRegisteredSlots / totalSlots) * 100))
        : 0

    const settledPayments = dbPayments.filter(
      (p) => p.status === 'CONSUMED' || p.status === 'VERIFIED'
    )
    const grossRevenueNum = settledPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0)

    const validRefunds = dbRefunds.filter(
      (r) => String(r.status || 'COMPLETED').toUpperCase() !== 'FAILED'
    )
    const totalRefundsNum = validRefunds.reduce((sum, r) => sum + Number(r.amount || 0), 0)
    const netRevenueNum = Math.max(0, grossRevenueNum - totalRefundsNum)

    return {
      totalTournaments,
      completedTournaments,
      liveTournaments,
      totalSlots,
      totalRegisteredSlots,
      fillRatePct,
      settledOrdersCount: settledPayments.length,
      refundsCount: validRefunds.length,
      totalRevenue: isSupabaseConfigured ? `₹${grossRevenueNum.toLocaleString('en-IN')}` : '—',
      totalRefunds: isSupabaseConfigured ? `₹${totalRefundsNum.toLocaleString('en-IN')}` : '—',
      netRevenue: isSupabaseConfigured ? `₹${netRevenueNum.toLocaleString('en-IN')}` : '—',
      playersCount: dbPlayersCount !== null ? dbPlayersCount : '—',
      teamsCount: dbTeamsCount !== null ? dbTeamsCount : '—',
    }
  }, [tournaments, dbPlayersCount, dbTeamsCount, dbRegistrations, dbPayments, dbRefunds])

  // 2. Real Timestamped Daily Registration & Settled Payment Activity (Last 7 Recorded Days)
  const activitySeries = useMemo(() => {
    const byDateMap = new Map()

    dbRegistrations.forEach((r) => {
      const ts = r.registered_at || r.created_at
      if (!ts) return
      const d = new Date(ts)
      if (Number.isNaN(d.getTime())) return
      const key = d.toISOString().slice(0, 10)
      if (!byDateMap.has(key)) {
        byDateMap.set(key, { key, label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), registrations: 0, settledInflow: 0 })
      }
      byDateMap.get(key).registrations += 1
    })

    dbPayments.forEach((p) => {
      if (p.status !== 'CONSUMED' && p.status !== 'VERIFIED') return
      const ts = p.consumed_at || p.verified_at || p.created_at
      if (!ts) return
      const d = new Date(ts)
      if (Number.isNaN(d.getTime())) return
      const key = d.toISOString().slice(0, 10)
      if (!byDateMap.has(key)) {
        byDateMap.set(key, { key, label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), registrations: 0, settledInflow: 0 })
      }
      byDateMap.get(key).settledInflow += Number(p.amount || 0)
    })

    return Array.from(byDateMap.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-7)
  }, [dbRegistrations, dbPayments])

  const maxDailyRegistrations = useMemo(
    () => Math.max(1, ...activitySeries.map((d) => d.registrations)),
    [activitySeries]
  )

  // 3. Per-Tournament Settlement & Slot Fill Breakdown
  const tournamentBreakdown = useMemo(() => {
    return tournaments.map((t) => {
      const tRegs = dbRegistrations.filter(
        (r) => String(r.tournament_id) === String(t.id) && !['rejected', 'cancelled'].includes(String(r.status || '').toLowerCase())
      )
      const tSettled = dbPayments.filter(
        (p) => String(p.tournament_id) === String(t.id) && (p.status === 'CONSUMED' || p.status === 'VERIFIED')
      )
      const tRefunds = dbRefunds.filter(
        (r) => String(r.tournament_id) === String(t.id) && String(r.status || 'COMPLETED').toUpperCase() !== 'FAILED'
      )

      const maxSlots = Number(t.maxTeams ?? t.max_teams ?? 0)
      const filled = tRegs.length > 0 ? tRegs.length : Number(t.registeredTeams ?? t.registered_teams ?? 0)
      const fillPct = maxSlots > 0 ? Math.min(100, Math.round((filled / maxSlots) * 100)) : 0
      const gross = tSettled.reduce((sum, p) => sum + Number(p.amount || 0), 0)
      const refunded = tRefunds.reduce((sum, r) => sum + Number(r.amount || 0), 0)
      const net = Math.max(0, gross - refunded)

      return {
        id: t.id,
        title: t.title,
        status: t.status || 'Open',
        filled,
        maxSlots,
        fillPct,
        settledCount: tSettled.length,
        grossDisplay: isSupabaseConfigured ? `₹${gross.toLocaleString('en-IN')}` : '—',
        refundDisplay: isSupabaseConfigured ? `₹${refunded.toLocaleString('en-IN')}` : '—',
        netDisplay: isSupabaseConfigured ? `₹${net.toLocaleString('en-IN')}` : '—',
      }
    })
  }, [tournaments, dbRegistrations, dbPayments, dbRefunds])

  const hasActivity =
    tournaments.length > 0 ||
    dbRegistrations.length > 0 ||
    dbPayments.length > 0 ||
    dbRefunds.length > 0

  return (
    <div className="space-y-6">
      
      {/* 1. MODULE HEADER */}
      <div className="space-y-1 border-b border-white/10 pb-4">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 text-[#f5c518] text-xs font-mono font-bold uppercase">
          <TrendingUp className="w-3.5 h-3.5" />
          <span>ENTERPRISE TELEMETRY ENGINE</span>
        </div>
        <h2 className="font-display-lg text-xl sm:text-2xl font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
          <span>REAL-TIME PLATFORM & SETTLEMENT ANALYTICS</span>
        </h2>
      </div>

      {loading ? (
        <div className="bg-[#141414] border border-white/10 rounded-none p-12 text-center space-y-2 text-[#a3a3a3] font-mono text-xs">
          <MiniMJLoader size="lg" variant="amber" className="mx-auto" label="Loading analytics" />
          <span>Loading settlement & participation analytics...</span>
        </div>
      ) : !hasActivity ? (
        <div className="bg-[#141414] border border-white/10 rounded-none p-12 text-center space-y-3 shadow-xl my-6">
          <BarChart2 className="w-12 h-12 text-[#f5c518] mx-auto opacity-50 animate-pulse" />
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="font-display-lg text-base sm:text-lg font-bold text-white uppercase tracking-wider">
              Data will appear after live tournament activity.
            </h3>
            <p className="text-xs text-[#a3a3a3]">
              Telemetry analytics, slot fill rates, and settled payment inflows will populate as players register and transact.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* 2. EXECUTIVE KPI METRICS GRID */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-[#141414] p-4 rounded-none border border-white/10 space-y-1 shadow-lg">
              <span className="text-[10px] font-mono text-[#a3a3a3] uppercase font-bold flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-[#f5c518]" /> Competitions
              </span>
              <span className="font-display-lg text-2xl font-extrabold text-white block">{telemetry.totalTournaments}</span>
              <span className="text-[10px] font-mono text-[#a3a3a3] block">{telemetry.liveTournaments} Live &bull; {telemetry.completedTournaments} Completed</span>
            </div>

            <div className="bg-[#141414] p-4 rounded-none border border-white/10 space-y-1 shadow-lg">
              <span className="text-[10px] font-mono text-[#a3a3a3] uppercase font-bold flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-emerald-400" /> Verified Accounts
              </span>
              <span className="font-display-lg text-2xl font-extrabold text-emerald-400 block">{telemetry.playersCount}</span>
              <span className="text-[10px] font-mono text-[#a3a3a3] block">{telemetry.totalRegisteredSlots} Active Regs</span>
            </div>

            <div className="bg-[#141414] p-4 rounded-none border border-white/10 space-y-1 shadow-lg">
              <span className="text-[10px] font-mono text-[#a3a3a3] uppercase font-bold flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-[#f29a38]" /> Active Squads
              </span>
              <span className="font-display-lg text-2xl font-extrabold text-[#f29a38] block">{telemetry.teamsCount}</span>
              <span className="text-[10px] font-mono text-[#a3a3a3] block">Database Rosters</span>
            </div>

            <div className="bg-[#141414] p-4 rounded-none border border-white/10 space-y-1 shadow-lg">
              <span className="text-[10px] font-mono text-[#a3a3a3] uppercase font-bold flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-[#f5c518]" /> Fill Rate %
              </span>
              <span className="font-display-lg text-2xl font-extrabold text-[#f5c518] block">{telemetry.fillRatePct}%</span>
              <span className="text-[10px] font-mono text-[#a3a3a3] block">{telemetry.totalRegisteredSlots}/{telemetry.totalSlots} Slots</span>
            </div>

            <div className="bg-[#141414] p-4 rounded-none border border-white/10 space-y-1 shadow-lg">
              <span className="text-[10px] font-mono text-[#a3a3a3] uppercase font-bold flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-[#f5c518]" /> Settled Gross
              </span>
              <span className="font-display-lg text-xl font-extrabold text-[#f5c518] block truncate">{telemetry.totalRevenue}</span>
              <span className="text-[10px] font-mono text-[#a3a3a3] block">{telemetry.settledOrdersCount} Verified/Consumed</span>
            </div>

            <div className="bg-[#141414] p-4 rounded-none border border-white/10 space-y-1 shadow-lg">
              <span className="text-[10px] font-mono text-[#a3a3a3] uppercase font-bold flex items-center gap-1">
                <Percent className="w-3.5 h-3.5 text-emerald-400" /> Net Settled
              </span>
              <span className="font-display-lg text-xl font-extrabold text-emerald-400 block truncate">{telemetry.netRevenue}</span>
              <span className="text-[10px] font-mono text-[#f29a38] flex items-center gap-1">
                <RotateCcw className="w-3 h-3" /> {telemetry.totalRefunds} Refunded ({telemetry.refundsCount})
              </span>
            </div>
          </div>

          {/* 3. REAL BREAKDOWN BARS & PER-TOURNAMENT SETTLEMENT TABLE */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Daily Registration & Settlement Bars */}
            <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="font-display-lg text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-[#f5c518]" />
                  <span>Daily Registration & Payment Activity</span>
                </h3>
                <span className="text-[10px] font-mono text-[#a3a3a3] uppercase">
                  {activitySeries.length > 0 ? `Last ${activitySeries.length} Active Day(s)` : 'Recorded Ledger'}
                </span>
              </div>

              {activitySeries.length === 0 ? (
                <div className="py-10 text-center text-xs font-mono text-[#a3a3a3]">
                  No timestamped registration or settled payment records recorded yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {activitySeries.map((day) => {
                    const widthPct = Math.max(6, Math.round((day.registrations / maxDailyRegistrations) * 100))
                    return (
                      <div key={day.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono">
                          <span className="text-white font-bold">{day.label}</span>
                          <span className="text-[#a3a3a3]">
                            <strong className="text-[#f5c518]">{day.registrations}</strong> Regs &bull;{' '}
                            <strong className="text-emerald-400">₹{day.settledInflow.toLocaleString('en-IN')}</strong> Settled
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-[#181818] border border-white/10 rounded-none overflow-hidden">
                          <div
                            className="h-full bg-[#f5c518] transition-all duration-300"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Per-Tournament Settlement & Fill Breakdown */}
            <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="font-display-lg text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-[#f5c518]" />
                  <span>Tournament Settlement Breakdown</span>
                </h3>
                <span className="text-[10px] font-mono text-[#a3a3a3] uppercase">
                  Payments vs Refunds
                </span>
              </div>

              {tournamentBreakdown.length === 0 ? (
                <div className="py-10 text-center text-xs font-mono text-[#a3a3a3]">
                  No tournaments available for settlement breakdown.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#181818] border-b border-white/10 text-[10px] font-mono text-[#a3a3a3] uppercase">
                        <th className="py-2.5 px-3">Arena</th>
                        <th className="py-2.5 px-3 text-center">Fill</th>
                        <th className="py-2.5 px-3 text-right">Settled</th>
                        <th className="py-2.5 px-3 text-right">Refunds</th>
                        <th className="py-2.5 px-3 text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10 font-mono">
                      {tournamentBreakdown.slice(0, 8).map((row) => (
                        <tr key={row.id} className="hover:bg-[#181818] transition-colors">
                          <td className="py-2.5 px-3 font-sans font-bold text-white max-w-[160px] truncate" title={row.title}>
                            {row.title}
                          </td>
                          <td className="py-2.5 px-3 text-center text-[#f5c518]">
                            {row.filled}/{row.maxSlots} ({row.fillPct}%)
                          </td>
                          <td className="py-2.5 px-3 text-right text-white">{row.grossDisplay}</td>
                          <td className="py-2.5 px-3 text-right text-[#f29a38]">{row.refundDisplay}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-400">{row.netDisplay}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}

    </div>
  )
}
