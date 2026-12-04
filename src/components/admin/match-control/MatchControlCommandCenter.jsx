import { useMemo } from 'react'
import {
  Gamepad2,
  Clock,
  Radio,
  CheckCircle2,
  Key,
  Edit3,
  Play,
  Eye,
  EyeOff,
  Layers
} from 'lucide-react'
import { getTournamentMode } from '../../../utils/tournamentUtils'

export default function MatchControlCommandCenter({
  tournaments = [],
  selectedTourney,
  activeRoomId = '',
  onOpenMatch,
  onNavigateSubTab,
}) {
  // Derive match metrics dynamically from tournaments data
  const stats = useMemo(() => {
    const total = tournaments.length
    const upcoming = tournaments.filter(
      (t) => t.status === 'Registration Open' || t.status === 'Scheduled' || t.status === 'Check-in'
    ).length
    const live = tournaments.filter(
      (t) => t.status === 'Live Now' || t.status === 'Bracket Locked' || t.status === 'Live'
    ).length
    const completed = tournaments.filter((t) => t.status === 'Completed').length

    return { total, upcoming, live, completed }
  }, [tournaments])

  const roomPublished = selectedTourney?.roomStatus === 'Published' || selectedTourney?.room_published

  return (
    <div className="space-y-6">
      
      {/* 1. MATCH STATISTICS KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs font-mono">
        
        {/* Total Matches */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 space-y-1 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3] uppercase font-bold text-[10px]">Total Matches</span>
            <Layers className="w-4 h-4 text-[#a3a3a3]" />
          </div>
          <span className="font-display-lg text-2xl font-extrabold text-white block">{stats.total}</span>
          <span className="text-[10px] text-[#a3a3a3] block">Total Tournament Operations</span>
        </div>

        {/* Upcoming Matches */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 space-y-1 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3] uppercase font-bold text-[10px]">Upcoming Matches</span>
            <Clock className="w-4 h-4 text-[#f5c518]" />
          </div>
          <span className="font-display-lg text-2xl font-extrabold text-[#f5c518] block">{stats.upcoming}</span>
          <span className="text-[10px] text-[#f5c518]/80 block">Registration / Scheduled Phase</span>
        </div>

        {/* Live Matches */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 space-y-1 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3] uppercase font-bold text-[10px]">Live Matches</span>
            <Radio className="w-4 h-4 text-[#f29a38] animate-pulse" />
          </div>
          <span className="font-display-lg text-2xl font-extrabold text-[#f29a38] block">{stats.live}</span>
          <span className="text-[10px] text-[#f29a38]/80 block">Active Lobbies & In-Game Ops</span>
        </div>

        {/* Completed Matches */}
        <div className="bg-[#141414] border border-white/10 rounded-none p-4 space-y-1 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3] uppercase font-bold text-[10px]">Completed Matches</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <span className="font-display-lg text-2xl font-extrabold text-emerald-400 block">{stats.completed}</span>
          <span className="text-[10px] text-emerald-400/80 block">Verified Scores & Results</span>
        </div>

      </div>

      {/* 2. LIVE OPERATIONS PANEL */}
      {selectedTourney ? (
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 space-y-5 shadow-2xl relative overflow-hidden">
          {/* Top Banner Tag */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/40 flex items-center justify-center font-mono text-xs font-extrabold text-[#f5c518] shrink-0">
                #001
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold text-[#a3a3a3] uppercase block">ACTIVE MATCH OPERATIONAL CONTROL</span>
                <h3 className="font-display-lg text-lg font-extrabold text-white uppercase tracking-tight">
                  {selectedTourney.title}
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Match Status Badge */}
              <span className={`px-2.5 py-1 rounded-none text-xs font-mono font-extrabold uppercase border ${
                selectedTourney.status === 'Live Now' || selectedTourney.status === 'Live'
                  ? 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/40 animate-pulse'
                  : selectedTourney.status === 'Completed'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40'
                  : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
              }`}>
                ● Status: {selectedTourney.status}
              </span>

              {/* Room Dispatch State Badge */}
              <span className={`px-2.5 py-1 rounded-none text-xs font-mono font-extrabold uppercase border flex items-center gap-1 ${
                roomPublished
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40'
                  : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
              }`}>
                {roomPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>Room: {roomPublished ? 'Published' : 'Hidden / Draft'}</span>
              </span>
            </div>
          </div>

          {/* Details Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3 bg-[#090909] rounded-none border border-white/10 space-y-1">
              <span className="text-[10px] text-[#a3a3a3] font-bold uppercase block">Game & Format</span>
              <span className="font-extrabold text-white block">{selectedTourney.game} ({selectedTourney.format})</span>
              <span className="text-[#f5c518] font-mono text-[10px]">Map / Mode Verified</span>
            </div>

            <div className="p-3 bg-[#090909] rounded-none border border-white/10 space-y-1">
              <span className="text-[10px] text-[#a3a3a3] font-bold uppercase block">Participating Teams</span>
              <span className="font-extrabold text-emerald-400 block">
                {selectedTourney.registeredTeams ?? selectedTourney.registered_teams ?? 0} / {selectedTourney.maxTeams ?? selectedTourney.max_teams ?? 12} {getTournamentMode(selectedTourney).teamUnit}
              </span>
              <span className="text-[#a3a3a3] font-mono text-[10px]">Rosters Checked & Ready</span>
            </div>

            <div className="p-3 bg-[#090909] rounded-none border border-white/10 space-y-1">
              <span className="text-[10px] text-[#a3a3a3] font-bold uppercase block">Room ID & Password</span>
              <span className="font-mono text-white font-extrabold block">
                {activeRoomId || selectedTourney?.roomId || selectedTourney?.room_id || 'Not Assigned'}
              </span>
              <span className="text-[10px] text-[#f29a38] font-mono">
                {roomPublished ? 'Live on Player Dashboard' : 'Hidden from Competitors'}
              </span>
            </div>
          </div>

          {/* Admin Command Action Toolbar */}
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={onOpenMatch}
                className="px-4 py-2 bg-[#f29a38] hover:bg-[#f29a38] text-[#090909] font-extrabold text-xs uppercase tracking-wider rounded-none transition-all flex items-center gap-1.5 min-h-[44px] cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Open Match Lobby</span>
              </button>

              <button
                onClick={() => onNavigateSubTab('ROOM_MANAGEMENT')}
                className="px-4 py-2 bg-[#090909] hover:bg-[#181818] border border-[#f5c518]/50 text-[#f5c518] font-extrabold text-xs uppercase tracking-wider rounded-none transition-all flex items-center gap-1.5 min-h-[44px] cursor-pointer"
              >
                <Key className="w-4 h-4" />
                <span>Manage Room Credentials</span>
              </button>
            </div>

            <button
              onClick={() => onNavigateSubTab('RESULTS')}
              className="px-4 py-2 bg-[#f5c518] hover:bg-[#f5c518] text-[#090909] font-extrabold text-xs uppercase tracking-wider rounded-none transition-all flex items-center gap-1.5 min-h-[44px] cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              <span>Update Match Results</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-[#141414] border border-white/10 rounded-none p-12 text-center space-y-3 shadow-xl">
          <Gamepad2 className="w-12 h-12 text-[#f5c518] mx-auto opacity-50 animate-pulse" />
          <h3 className="font-display-lg text-base font-bold text-white uppercase tracking-wider">
            No Active Match Operations Selected
          </h3>
          <p className="text-xs text-[#a3a3a3] max-w-md mx-auto">
            Select a tournament from the dropdown above or create a new match lobby to initialize real-time match command controls.
          </p>
        </div>
      )}

    </div>
  )
}
