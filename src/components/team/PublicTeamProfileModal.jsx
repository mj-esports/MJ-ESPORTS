import { useMemo } from 'react'
import {
  X,
  Shield,
  User,
  Users,
  Trophy,
  Swords,
  CheckCircle2,
  Medal,
  Star,
} from 'lucide-react'

export default function PublicTeamProfileModal({ team, onClose }) {
  const safeTeam = team || {}
  const teamName = safeTeam.name || safeTeam.team || 'Esports Squad'
  const teamTag = safeTeam.tag || teamName.substring(0, 3).toUpperCase() || 'SQD'
  const captainName = safeTeam.captain || safeTeam.captain_name || safeTeam.player || 'Captain'
  const rawGame = String(safeTeam.game || '').trim()
  const gameTitle = rawGame && rawGame.toLowerCase().includes('free fire') ? rawGame : 'Free Fire India'
  const logoUrl = safeTeam.logo_url || safeTeam.logoUrl || safeTeam.avatar || safeTeam.avatar_url || ''

  // Derived Roster list (guarded before conditional render to obey Rules of Hooks)
  const rosterMembers = useMemo(() => {
    if (!team) return []
    if (Array.isArray(team.members)) return team.members
    if (Array.isArray(team.roster)) {
      return team.roster.map((m) => ({
        name: typeof m === 'string' ? m : (m.name || m.player_name || 'Member'),
        role: m?.role || 'Member',
        freeFireUid: m?.freeFireUid || m?.free_fire_uid || m?.gameUid || m?.game_uid || m?.uid || 'N/A',
      }))
    }
    const captainUid =
      team.freeFireUid || team.free_fire_uid || team.gameUid || team.game_uid || 'N/A'
    if (Array.isArray(team.teammates)) {
      return [
        { name: captainName, role: 'Captain', freeFireUid: captainUid },
        ...team.teammates.map((m) => ({
          name: typeof m === 'string' ? m : (m.name || m.player_name || 'Member'),
          role: 'Member',
          freeFireUid:
            typeof m === 'object' && m
              ? (m.freeFireUid || m.free_fire_uid || m.gameUid || m.game_uid || m.uid || 'N/A')
              : 'N/A',
        })),
      ]
    }
    return [
      { name: captainName, role: 'Captain', freeFireUid: captainUid },
    ]
  }, [team, captainName])

  // Derived statistics from real props (zero fabricated fallback figures)
  const stats = useMemo(() => {
    if (!team) {
      return {
        matchesPlayed: 0,
        wins: 0,
        points: 0,
        winRate: '0%',
        rank: '—',
        earnings: '₹0',
      }
    }

    const matchesPlayed = Number(team.matchesPlayed ?? team.tournamentsPlayed ?? team.matches ?? 0) || 0
    const wins = Number(team.wins ?? 0) || 0
    const points = Number(team.points ?? 0) || 0
    const winRate =
      team.winRate ||
      (matchesPlayed > 0 ? `${Math.round((wins / matchesPlayed) * 100)}%` : '0%')
    const numericPayout = Number(team.payoutAmount || 0)
    const earnings =
      team.earnings ||
      (team.payout && team.payout !== '—'
        ? team.payout
        : numericPayout > 0
          ? `₹${numericPayout.toLocaleString('en-IN')}`
          : '₹0')

    return {
      matchesPlayed,
      wins,
      points,
      winRate,
      rank: team.rank ? `#${team.rank} Standings` : '—',
      earnings,
    }
  }, [team])

  // Real tournament match history passed via props
  const recentMatches = useMemo(() => {
    if (!team) return []
    const source = Array.isArray(team.recentMatches)
      ? team.recentMatches
      : Array.isArray(team.tournamentHistory)
        ? team.tournamentHistory
        : []

    return source.map((match, idx) => ({
      id: match.id || `hist-${idx}`,
      title: match.title || match.tournament_title || 'Free Fire India Tournament',
      date: match.date || match.registered_at || 'Recorded',
      mode: match.mode || match.format || 'Squad',
      result: match.result || match.status || 'Completed',
      points: Number(match.points ?? 0),
    }))
  }, [team])

  if (!team) return null

  const achievements = [
    {
      title: stats.wins > 0 ? `${stats.wins}x Tournament Winner` : 'Registered Competitor',
      icon: Trophy,
      color: 'text-[#f29a38] bg-[#f29a38]/10 border-[#f29a38]/40',
    },
    {
      title: 'Verified Free Fire Squad',
      icon: CheckCircle2,
      color: 'text-[#10B981] bg-[#10B981]/10 border-[#10B981]/40',
    },
    {
      title: '2026 League Contender',
      icon: Medal,
      color: 'text-[#f5c518] bg-[#f5c518]/10 border-[#f5c518]/40',
    },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md overflow-y-auto selection:bg-[#f5c518] selection:text-[#090909]">
      <div className="relative w-full max-w-3xl bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] rounded-none p-6 sm:p-8 space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.85)] my-8">

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close squad profile"
          className="absolute top-4 right-4 p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#a3a3a3] hover:text-white rounded-none bg-[#181818] border border-white/15 hover:border-[#f5c518]/60 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* 1. SQUAD HERO HEADER */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 border-b border-white/10 pb-6 pr-10 sm:pr-0">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-none bg-[#181818] border-2 border-[#f5c518] flex items-center justify-center shrink-0 overflow-hidden">
              {logoUrl ? (
                <img src={logoUrl} alt={teamName} className="w-full h-full object-cover" />
              ) : (
                <Shield className="w-9 h-9 text-[#f5c518]" />
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-none text-[10px] font-mono font-extrabold bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/40 uppercase">
                  [{teamTag}]
                </span>
                <h2 className="font-headline text-2xl sm:text-3xl font-black text-white uppercase tracking-tight leading-none">
                  {teamName}
                </h2>
              </div>
              <p className="text-xs text-[#a3a3a3] flex items-center gap-2 font-mono flex-wrap">
                <span>Captain: <strong className="text-[#f5c518]">{captainName}</strong></span>
                <span>&bull;</span>
                <span className="text-[#10B981] font-bold">{gameTitle}</span>
              </p>
            </div>
          </div>

          <div className="px-4 py-2.5 bg-[#181818] rounded-none border border-white/10 border-t-2 border-t-[#f29a38] text-center space-y-0.5 shrink-0">
            <span className="text-[9px] font-mono text-[#a3a3a3] uppercase font-bold block">STANDINGS RANK</span>
            <span className="font-headline text-sm sm:text-base font-black text-[#f29a38] block">{stats.rank}</span>
          </div>
        </div>

        {/* 2. STATS HEADER GRID */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono text-xs">
          <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5">
            <span className="text-[9px] text-[#a3a3a3] uppercase block">Matches</span>
            <span className="font-bold text-white text-base block">{stats.matchesPlayed}</span>
          </div>

          <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5">
            <span className="text-[9px] text-[#a3a3a3] uppercase block">Wins</span>
            <span className="font-bold text-[#10B981] text-base block">{stats.wins}</span>
          </div>

          <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5">
            <span className="text-[9px] text-[#a3a3a3] uppercase block">Total Points</span>
            <span className="font-bold text-[#f5c518] text-base block">{stats.points}</span>
          </div>

          <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5">
            <span className="text-[9px] text-[#a3a3a3] uppercase block">Win Rate</span>
            <span className="font-bold text-[#f5c518] text-base block">{stats.winRate}</span>
          </div>

          <div className="col-span-2 sm:col-span-1 bg-[#181818] p-3 rounded-none border border-white/10 text-center space-y-0.5">
            <span className="text-[9px] text-[#a3a3a3] uppercase block">Prize Winnings</span>
            <span className="font-bold text-[#f29a38] text-base block">{stats.earnings}</span>
          </div>
        </div>

        {/* 3. SQUAD ACHIEVEMENTS */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono">
            <Star className="w-4 h-4 text-[#f29a38]" />
            <span>Squad Achievements</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {achievements.map((ach, idx) => {
              const Icon = ach.icon
              return (
                <div key={`squad-ach-${idx}`} className={`p-2.5 rounded-none border text-xs font-bold font-mono flex items-center gap-2 ${ach.color}`}>
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{ach.title}</span>
                </div>
              )
            })}
          </div>
        </div>

        {/* 4. ACTIVE ROSTER MEMBERS */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono">
            <Users className="w-4 h-4 text-[#f5c518]" />
            <span>Official Squad Roster</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {rosterMembers.map((m, idx) => (
              <div key={`m-roster-${idx}`} className="p-3 bg-[#181818] rounded-none border border-white/10 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-none bg-[#141414] border border-white/15 flex items-center justify-center text-[#f5c518] font-bold">
                    <User className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="font-bold text-white block">{m.name}</span>
                    <span className="font-mono text-[10px] text-[#a3a3a3]">UID: {m.freeFireUid}</span>
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-none text-[9px] font-mono font-extrabold uppercase border ${
                  m.role === 'Captain' ? 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/40' : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
                }`}>
                  {m.role}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* 5. RECENT MATCH LOGS */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono">
            <Swords className="w-4 h-4 text-[#f29a38]" />
            <span>Recent Tournament Matches</span>
          </h3>
          {recentMatches.length === 0 ? (
            <div className="p-4 bg-[#181818] rounded-none border border-white/10 text-center font-mono text-xs text-[#a3a3a3]">
              No recent tournament matches recorded for this squad yet.
            </div>
          ) : (
            <div className="space-y-2 font-mono text-xs">
              {recentMatches.map((match) => (
                <div key={`rec-m-${match.id}`} className="p-3 bg-[#181818] rounded-none border border-white/10 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-white block">{match.title}</span>
                    <span className="text-[10px] text-[#a3a3a3]">{match.date} &bull; {match.mode}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-extrabold text-[#10B981] block">{match.result}</span>
                    <span className="text-[10px] text-[#f5c518]">{match.points} Points</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
