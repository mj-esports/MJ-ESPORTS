import { useState, useEffect, useMemo, useCallback } from 'react'
import { MiniMJLoader } from '../AuthLoader'
import {
  FileText,
  Download,
  Trophy,
  Users,
  Shield,
  Gamepad2,
  DollarSign,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import { calculateFilledPlayerSlots } from '../../utils/tournamentUtils'
import AuthAlert from '../common/AuthAlert'
import { useToast } from '../../contexts/ToastContext'

export default function ReportsView({ tournaments = [] }) {
  const { showSuccess } = useToast()
  const [activeCategory, setActiveCategory] = useState('TOURNAMENTS') // 'TOURNAMENTS' | 'PLAYERS' | 'TEAMS' | 'MATCHES' | 'FINANCE'
  const [alert, setAlert] = useState(null)
  const [loading, setLoading] = useState(true)

  // Compiled datasets state
  const [playersData, setPlayersData] = useState([])
  const [profilesMap, setProfilesMap] = useState({})
  const [teamsData, setTeamsData] = useState([])
  const [teamMembersData, setTeamMembersData] = useState([])
  const [registrationsData, setRegistrationsData] = useState([])
  const [matchesData, setMatchesData] = useState([])
  const [slotResultsData, setSlotResultsData] = useState([])
  const [scorecardsData, setScorecardsData] = useState([])
  const [paymentsData, setPaymentsData] = useState([])
  const [refundsData, setRefundsData] = useState([])
  const [walletLedgerData, setWalletLedgerData] = useState([])

  const fetchReportsDatasets = useCallback(async () => {
    setLoading(true)
    try {
      if (isSupabaseConfigured) {
        const [
          { data: dbRoles },
          { data: dbProfiles },
          { data: dbTeams },
          { data: dbTeamMembers },
          { data: dbRegs },
          { data: dbMatches },
          { data: dbSlotResults },
          { data: dbScorecards },
          { data: dbPayments },
          { data: dbRefunds },
          { data: dbLedger },
        ] = await Promise.all([
          supabase.from('user_roles').select('*'),
          supabase.from('profiles').select('*'),
          supabase.from('teams').select('*'),
          supabase.from('team_members').select('id, team_id'),
          supabase.from('tournament_registrations').select('*'),
          supabase.from('matches').select('*'),
          supabase.from('match_slot_results').select('tournament_id, registration_id, team_name, kills, placement, total_points, prize_winnings'),
          supabase.from('match_scorecards').select('tournament_id, submitted_by, registration_id, reported_kills, verification_status'),
          supabase.from('tournament_payments').select('id, tournament_id, amount, status'),
          supabase.from('tournament_refunds').select('id, tournament_id, amount, status'),
          supabase.from('wallet_ledger').select('user_id, transaction_type, amount'),
        ])

        const nextProfilesMap = {}
        ;(dbProfiles || []).forEach((p) => {
          if (p?.id) nextProfilesMap[String(p.id)] = p
        })

        setPlayersData(dbRoles || [])
        setProfilesMap(nextProfilesMap)
        setTeamsData(dbTeams || [])
        setTeamMembersData(dbTeamMembers || [])
        setRegistrationsData(dbRegs || [])
        setMatchesData(dbMatches || [])
        setSlotResultsData(dbSlotResults || [])
        setScorecardsData(dbScorecards || [])
        setPaymentsData(dbPayments || [])
        setRefundsData(dbRefunds || [])
        setWalletLedgerData(dbLedger || [])
      } else {
        setPlayersData([])
        setProfilesMap({})
        setTeamsData([])
        setTeamMembersData([])
        setRegistrationsData([])
        setMatchesData([])
        setSlotResultsData([])
        setScorecardsData([])
        setPaymentsData([])
        setRefundsData([])
        setWalletLedgerData([])
      }
    } catch (err) {
      console.error('[Fetch Reports Error]:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchReportsDatasets()
      }
    })
    return () => {
      cancelled = true
    }
  }, [fetchReportsDatasets])

  // 1. TOURNAMENT REPORTS COMPILER
  const tournamentReports = useMemo(() => {
    return tournaments.map((t) => {
      const tournRegs = registrationsData.filter((r) => String(r.tournament_id) === String(t.id))
      const activeRegs = tournRegs.filter((r) => !['rejected', 'cancelled'].includes(String(r.status || '').toLowerCase()))
      const regCount = tournRegs.length > 0 ? activeRegs.length : Number(t.registeredTeams ?? t.registered_teams ?? 0)
      const matchesCount = matchesData.filter((m) => String(m.tournament_id) === String(t.id)).length

      return {
        id: t.id,
        title: t.title,
        game: t.game || 'Free Fire India',
        format: t.format || 'Squad (4P)',
        date: t.startDate || t.start_date || 'TBD',
        registeredTeams: regCount,
        registeredPlayers: calculateFilledPlayerSlots(t),
        matchCount: matchesCount,
        winner: t.winnerTeam || t.winner_team || '—',
        status: t.status,
        prizePool: t.prizePool || t.prize_pool,
      }
    })
  }, [tournaments, registrationsData, matchesData])

  // 2. PLAYER REPORTS COMPILER (Grounded in match_slot_results / verified match_scorecards / wallet_ledger)
  const playerReports = useMemo(() => {
    const prizeCreditsByUser = {}
    walletLedgerData.forEach((entry) => {
      if (entry?.user_id && entry.transaction_type === 'PRIZE_CREDIT') {
        const uid = String(entry.user_id)
        prizeCreditsByUser[uid] = (prizeCreditsByUser[uid] || 0) + Number(entry.amount || 0)
      }
    })

    return playersData.map((p) => {
      const profile = p.user_id ? profilesMap[String(p.user_id)] || {} : {}
      const userRegs = registrationsData.filter(
        (r) =>
          (r.email && p.email && r.email.toLowerCase() === p.email.toLowerCase()) ||
          (r.user_id && p.user_id && String(r.user_id) === String(p.user_id))
      )
      const regIds = new Set(userRegs.map((r) => String(r.id)))

      const slotRows = slotResultsData.filter((sr) => sr?.registration_id && regIds.has(String(sr.registration_id)))
      const verifiedScorecards = scorecardsData.filter(
        (sc) =>
          String(sc?.verification_status || '').toUpperCase() === 'VERIFIED' &&
          ((sc?.registration_id && regIds.has(String(sc.registration_id))) ||
            (p.user_id && sc?.submitted_by && String(sc.submitted_by) === String(p.user_id)))
      )

      let kills = null
      if (slotRows.length > 0) {
        kills = slotRows.reduce((sum, sr) => sum + Number(sr.kills || 0), 0)
      } else if (verifiedScorecards.length > 0) {
        kills = verifiedScorecards.reduce((sum, sc) => sum + Number(sc.reported_kills || 0), 0)
      } else if (profile?.statistics && Number.isFinite(Number(profile.statistics.kills))) {
        kills = Number(profile.statistics.kills)
      }

      let wins = null
      if (slotRows.length > 0) {
        wins = slotRows.filter((sr) => Number(sr.placement) === 1).length
      } else if (profile?.wins !== undefined && profile?.wins !== null && Number.isFinite(Number(profile.wins))) {
        wins = Number(profile.wins)
      } else if (userRegs.length === 0) {
        wins = 0
      }

      const slotWinnings = slotRows.reduce((sum, sr) => sum + Number(sr.prize_winnings || 0), 0)
      const ledgerWinnings = p.user_id ? prizeCreditsByUser[String(p.user_id)] || 0 : 0
      const earningsAmt = ledgerWinnings > 0 ? ledgerWinnings : slotWinnings

      return {
        id: p.user_id || p.id,
        username: p.username || profile.username || p.email?.split('@')[0] || 'Player',
        email: p.email || '—',
        game: profile.game || 'Free Fire India',
        gameUid: profile.game_uid || p.free_fire_uid || userRegs[0]?.free_fire_uid || 'N/A',
        matchesPlayed: userRegs.length,
        wins,
        kills,
        earnings: earningsAmt > 0 ? `₹${earningsAmt.toLocaleString('en-IN')}` : isSupabaseConfigured ? '₹0' : '—',
        status: profile.verification_status || p.status || 'Active',
      }
    })
  }, [playersData, profilesMap, registrationsData, slotResultsData, scorecardsData, walletLedgerData])

  // 3. TEAM REPORTS COMPILER (Grounded in team_members & match_slot_results)
  const teamReports = useMemo(() => {
    const memberCountsByTeam = {}
    teamMembersData.forEach((m) => {
      if (!m?.team_id) return
      const tid = String(m.team_id)
      memberCountsByTeam[tid] = (memberCountsByTeam[tid] || 0) + 1
    })

    return teamsData.map((t) => {
      const teamRegs = registrationsData.filter(
        (r) =>
          (r.team_name && t.name && r.team_name.toLowerCase() === t.name.toLowerCase()) ||
          (r.user_id && t.captain_id && String(r.user_id) === String(t.captain_id))
      )
      const regIds = new Set(teamRegs.map((r) => String(r.id)))

      const teamSlotRows = slotResultsData.filter(
        (sr) =>
          (sr?.registration_id && regIds.has(String(sr.registration_id))) ||
          (sr?.team_name && t.name && sr.team_name.toLowerCase() === t.name.toLowerCase())
      )

      const memberCount = memberCountsByTeam[String(t.id)] ?? 0
      const wins = teamSlotRows.length > 0 ? teamSlotRows.filter((sr) => Number(sr.placement) === 1).length : null
      const points = teamSlotRows.length > 0
        ? teamSlotRows.reduce((sum, sr) => sum + Number(sr.total_points || 0), 0)
        : null

      return {
        id: t.id,
        name: t.name,
        captain: t.captain_name || 'Captain',
        membersCount: memberCount > 0 ? memberCount : null,
        game: t.game || 'Free Fire India',
        matchesPlayed: teamRegs.length,
        wins,
        points,
        status: t.status || 'Verified',
      }
    })
  }, [teamsData, teamMembersData, registrationsData, slotResultsData])

  // 4. MATCH REPORTS COMPILER (Grounded strictly in public.matches)
  const matchReports = useMemo(() => {
    return matchesData.map((m) => {
      const tourn = tournaments.find((t) => String(t.id) === String(m.tournament_id))
      return {
        id: m.id,
        matchNumber: `MATCH #${String(m.match_number || 1).padStart(3, '0')}`,
        tournamentTitle: tourn?.title || 'Tournament Match',
        game: tourn?.game || 'Free Fire India',
        status: m.status || 'Scheduled',
        roomPublished: m.room_published ? 'Published' : 'Hidden',
        winner: tourn?.winnerTeam || tourn?.winner_team || '—',
      }
    })
  }, [matchesData, tournaments])

  // 5. FINANCE REPORTS COMPILER (Grounded strictly in tournament_payments & tournament_refunds)
  const financeReports = useMemo(() => {
    return tournaments.map((t) => {
      const tournRegs = registrationsData.filter(
        (r) => String(r.tournament_id) === String(t.id) && !['rejected', 'cancelled'].includes(String(r.status || '').toLowerCase())
      )
      const regCount = tournRegs.length > 0 ? tournRegs.length : Number(t.registeredTeams ?? t.registered_teams ?? 0)

      const settledPayments = paymentsData.filter(
        (p) => String(p.tournament_id) === String(t.id) && (p.status === 'CONSUMED' || p.status === 'VERIFIED')
      )
      const issuedRefunds = refundsData.filter(
        (r) => String(r.tournament_id) === String(t.id) && String(r.status || 'COMPLETED').toUpperCase() !== 'FAILED'
      )

      const grossCollected = settledPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
      const refundsAmt = issuedRefunds.reduce((sum, r) => sum + Number(r.amount || 0), 0)
      const netCollected = Math.max(0, grossCollected - refundsAmt)

      return {
        id: t.id,
        tournamentTitle: t.title,
        game: t.game || 'Free Fire India',
        entryFee: t.entryFee || t.entry_fee || 'Free',
        registeredTeams: regCount,
        settledOrders: settledPayments.length,
        refundsDisplay: issuedRefunds.length > 0 ? `₹${refundsAmt.toLocaleString('en-IN')}` : isSupabaseConfigured ? '₹0' : '—',
        totalRevenue: isSupabaseConfigured ? `₹${netCollected.toLocaleString('en-IN')}` : '—',
        prizePool: t.prizePool || t.prize_pool || '—',
        status: t.status,
      }
    })
  }, [tournaments, registrationsData, paymentsData, refundsData])

  // Native CSV Export Utility Function
  const handleExportCSV = () => {
    const filename = `MJ_ESPORTS_${activeCategory}_REPORT`
    let headers = []
    let rows = []

    if (activeCategory === 'TOURNAMENTS') {
      headers = ['Tournament ID', 'Title', 'Game', 'Format', 'Date', 'Registered Teams', 'Registered Players', 'Winner', 'Status']
      rows = tournamentReports.map((t) => [t.id, t.title, t.game, t.format, t.date, t.registeredTeams, t.registeredPlayers, t.winner, t.status])
    } else if (activeCategory === 'PLAYERS') {
      headers = ['Player ID', 'Username', 'Email', 'Game', 'Game UID', 'Matches Played', 'Wins', 'Kills', 'Earnings', 'Status']
      rows = playerReports.map((p) => [
        p.id,
        p.username,
        p.email,
        p.game,
        p.gameUid,
        p.matchesPlayed,
        p.wins !== null ? p.wins : '—',
        p.kills !== null ? p.kills : '—',
        p.earnings,
        p.status,
      ])
    } else if (activeCategory === 'TEAMS') {
      headers = ['Team ID', 'Team Name', 'Captain', 'Members Count', 'Game', 'Matches Played', 'Wins', 'Points', 'Status']
      rows = teamReports.map((t) => [
        t.id,
        t.name,
        t.captain,
        t.membersCount !== null ? t.membersCount : '—',
        t.game,
        t.matchesPlayed,
        t.wins !== null ? t.wins : '—',
        t.points !== null ? t.points : '—',
        t.status,
      ])
    } else if (activeCategory === 'MATCHES') {
      headers = ['Match ID', 'Match Number', 'Tournament Title', 'Game', 'Status', 'Room Published', 'Winner']
      rows = matchReports.map((m) => [m.id, m.matchNumber, m.tournamentTitle, m.game, m.status, m.roomPublished, m.winner])
    } else if (activeCategory === 'FINANCE') {
      headers = ['Tournament ID', 'Title', 'Game', 'Entry Fee', 'Registered Teams', 'Settled Orders', 'Refunds', 'Net Settled Revenue', 'Prize Pool', 'Status']
      rows = financeReports.map((f) => [f.id, f.tournamentTitle, f.game, f.entryFee, f.registeredTeams, f.settledOrders, f.refundsDisplay, f.totalRevenue, f.prizePool, f.status])
    }

    if (rows.length === 0) {
      setAlert({ type: 'warning', message: 'No records available to export for this category.' })
      return
    }

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.map((val) => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `${filename}_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    setAlert({ type: 'success', message: `${filename}.csv exported successfully.` })
    showSuccess(`${filename}.csv exported successfully.`, 'Export Completed')
  }

  // Active category dataset resolver
  const activeDatasetCount = useMemo(() => {
    if (activeCategory === 'TOURNAMENTS') return tournamentReports.length
    if (activeCategory === 'PLAYERS') return playerReports.length
    if (activeCategory === 'TEAMS') return teamReports.length
    if (activeCategory === 'MATCHES') return matchReports.length
    if (activeCategory === 'FINANCE') return financeReports.length
    return 0
  }, [activeCategory, tournamentReports, playerReports, teamReports, matchReports, financeReports])

  return (
    <div className="space-y-6">
      
      {/* 1. MODULE HEADER & CSV EXPORT TOOLBAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 text-[#f5c518] text-xs font-mono font-bold uppercase">
            <FileText className="w-3.5 h-3.5" />
            <span>BUSINESS & OPERATIONAL REPORTS ENGINE</span>
          </div>
          <h2 className="font-display-lg text-xl sm:text-2xl font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
            <span>ENTERPRISE REPORTS & EXPORT CENTER</span>
          </h2>
        </div>

        <button
          onClick={handleExportCSV}
          className="px-4 py-2.5 bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] font-extrabold text-xs uppercase tracking-wider rounded-none transition-all flex items-center gap-2 shrink-0 min-h-[44px] cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Export {activeCategory} Report (CSV)</span>
        </button>
      </div>

      {alert && <AuthAlert type={alert.type} message={alert.message} />}

      {/* 2. CATEGORY SELECTION TABS */}
      <div className="flex border-b border-white/10 overflow-x-auto text-xs font-bold uppercase tracking-wider scrollbar-hide">
        {[
          { id: 'TOURNAMENTS', label: 'Tournament Reports', icon: Trophy },
          { id: 'PLAYERS', label: 'Player Reports', icon: Users },
          { id: 'TEAMS', label: 'Team Reports', icon: Shield },
          { id: 'MATCHES', label: 'Match Reports', icon: Gamepad2 },
          { id: 'FINANCE', label: 'Revenue Reports', icon: DollarSign },
        ].map((tab) => {
          const Icon = tab.icon
          const isActive = activeCategory === tab.id
          return (
            <button
              key={`rep-cat-${tab.id}`}
              onClick={() => setActiveCategory(tab.id)}
              className={`px-4 py-2.5 min-h-[44px] border-b-2 transition-all shrink-0 flex items-center gap-2 font-mono cursor-pointer ${
                isActive
                  ? 'border-[#f5c518] text-[#f5c518] bg-[#f5c518]/10 font-extrabold'
                  : 'border-transparent text-[#a3a3a3] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* 3. REPORT DATASET TABLE / EMPTY STATE */}
      <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden shadow-2xl">
        {loading ? (
          <div className="p-12 text-center text-[#a3a3a3] space-y-2">
            <MiniMJLoader size="lg" variant="amber" className="mx-auto mb-2" label="Compiling reports" />
            <span>Compiling grounded operational reports from database...</span>
          </div>
        ) : activeDatasetCount === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileText className="w-12 h-12 text-[#f5c518] mx-auto opacity-50 animate-pulse" />
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="font-display-lg text-base sm:text-lg font-bold text-white uppercase tracking-wider">
                No verified records available.
              </h3>
              <p className="text-xs text-[#a3a3a3]">
                Verified {activeCategory.toLowerCase()} records will appear once live database activity exists.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/* Category 1: TOURNAMENT REPORTS */}
            {activeCategory === 'TOURNAMENTS' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#090909] border-b border-white/10 font-label-caps text-[#a3a3a3]">
                    <th className="p-3.5 pl-4">Tournament Title</th>
                    <th className="p-3.5">Game & Format</th>
                    <th className="p-3.5">Date</th>
                    <th className="p-3.5 text-center">Squads / Players</th>
                    <th className="p-3.5 text-center">Winner</th>
                    <th className="p-3.5 text-right pr-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {tournamentReports.map((t) => (
                    <tr key={`tr-${t.id}`} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3.5 pl-4 font-extrabold text-white">{t.title}</td>
                      <td className="p-3.5 text-[#f5c518] font-bold">{t.game} ({t.format})</td>
                      <td className="p-3.5 font-mono text-[#a3a3a3]">{t.date}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-white">{t.registeredTeams} Squads / {t.registeredPlayers} Players</td>
                      <td className="p-3.5 text-center font-bold text-emerald-400">{t.winner}</td>
                      <td className="p-3.5 text-right pr-4">
                        <span className="px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase border bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40">
                          {t.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Category 2: PLAYER REPORTS */}
            {activeCategory === 'PLAYERS' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#090909] border-b border-white/10 font-label-caps text-[#a3a3a3]">
                    <th className="p-3.5 pl-4">Player Handle</th>
                    <th className="p-3.5">Email</th>
                    <th className="p-3.5">Game Character UID</th>
                    <th className="p-3.5 text-center">Entries</th>
                    <th className="p-3.5 text-center">Wins</th>
                    <th className="p-3.5 text-center">Verified Kills</th>
                    <th className="p-3.5 text-right pr-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {playerReports.map((p) => (
                    <tr key={`pr-${p.id}`} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3.5 pl-4 font-extrabold text-white">{p.username}</td>
                      <td className="p-3.5 text-[#a3a3a3] font-mono">{p.email}</td>
                      <td className="p-3.5 font-mono text-[#f5c518] font-bold">{p.gameUid}</td>
                      <td className="p-3.5 text-center font-mono text-white">{p.matchesPlayed}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-emerald-400">{p.wins !== null ? p.wins : '—'}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-[#f29a38]">{p.kills !== null ? p.kills : '—'}</td>
                      <td className="p-3.5 text-right pr-4">
                        <span className="px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase border bg-emerald-500/10 text-emerald-400 border-emerald-500/40">
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Category 3: TEAM REPORTS */}
            {activeCategory === 'TEAMS' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#090909] border-b border-white/10 font-label-caps text-[#a3a3a3]">
                    <th className="p-3.5 pl-4">Team Name</th>
                    <th className="p-3.5">Captain</th>
                    <th className="p-3.5 text-center">Members</th>
                    <th className="p-3.5 text-center">Entries</th>
                    <th className="p-3.5 text-center">Wins</th>
                    <th className="p-3.5 text-center">Points</th>
                    <th className="p-3.5 text-right pr-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {teamReports.map((tm) => (
                    <tr key={`tmr-${tm.id}`} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3.5 pl-4 font-extrabold text-white">{tm.name}</td>
                      <td className="p-3.5 text-[#f5c518] font-bold">{tm.captain}</td>
                      <td className="p-3.5 text-center font-mono text-white">
                        {tm.membersCount !== null ? `${tm.membersCount} Players` : '—'}
                      </td>
                      <td className="p-3.5 text-center font-mono text-white">{tm.matchesPlayed}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-emerald-400">{tm.wins !== null ? tm.wins : '—'}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-[#f5c518]">{tm.points !== null ? tm.points : '—'}</td>
                      <td className="p-3.5 text-right pr-4">
                        <span className="px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase border bg-emerald-500/10 text-emerald-400 border-emerald-500/40">
                          {tm.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Category 4: MATCH REPORTS */}
            {activeCategory === 'MATCHES' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#090909] border-b border-white/10 font-label-caps text-[#a3a3a3]">
                    <th className="p-3.5 pl-4">Match ID</th>
                    <th className="p-3.5">Tournament Title</th>
                    <th className="p-3.5">Game</th>
                    <th className="p-3.5 text-center">Room Dispatch</th>
                    <th className="p-3.5 text-center">Winner</th>
                    <th className="p-3.5 text-right pr-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {matchReports.map((mr) => (
                    <tr key={`mr-${mr.id}`} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3.5 pl-4 font-mono font-extrabold text-[#f5c518]">{mr.matchNumber}</td>
                      <td className="p-3.5 font-bold text-white">{mr.tournamentTitle}</td>
                      <td className="p-3.5 text-[#a3a3a3] font-semibold">{mr.game}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-emerald-400">{mr.roomPublished}</td>
                      <td className="p-3.5 text-center font-bold text-[#f29a38]">{mr.winner}</td>
                      <td className="p-3.5 text-right pr-4">
                        <span className="px-2.5 py-0.5 rounded-none text-[10px] font-mono font-extrabold uppercase border bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40">
                          {mr.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Category 5: FINANCE REPORTS */}
            {activeCategory === 'FINANCE' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#090909] border-b border-white/10 font-label-caps text-[#a3a3a3]">
                    <th className="p-3.5 pl-4">Tournament Title</th>
                    <th className="p-3.5">Entry Fee</th>
                    <th className="p-3.5 text-center">Settled Orders</th>
                    <th className="p-3.5 text-center">Refunds</th>
                    <th className="p-3.5 text-center">Prize Pool</th>
                    <th className="p-3.5 text-right pr-4">Net Settled Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {financeReports.map((fr) => (
                    <tr key={`fr-${fr.id}`} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3.5 pl-4 font-extrabold text-white">{fr.tournamentTitle}</td>
                      <td className="p-3.5 text-[#f5c518] font-bold">{fr.entryFee}</td>
                      <td className="p-3.5 text-center font-mono font-bold text-white">{fr.settledOrders} Paid ({fr.registeredTeams} Regs)</td>
                      <td className="p-3.5 text-center font-mono font-bold text-[#f29a38]">{fr.refundsDisplay}</td>
                      <td className="p-3.5 text-center font-mono text-[#a3a3a3] font-bold">{fr.prizePool}</td>
                      <td className="p-3.5 text-right pr-4 font-mono font-extrabold text-emerald-400 text-sm">
                        {fr.totalRevenue}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

    </div>
  )
}
