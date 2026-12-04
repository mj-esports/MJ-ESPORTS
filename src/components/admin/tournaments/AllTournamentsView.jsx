import { useState, useMemo, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  Trophy,
  Search,
  Filter,
  Calendar,
  Edit3,
  Copy,
  Trash2,
  ChevronRight,
  Plus,
  Gamepad2,
  MoreVertical,
  AlertTriangle,
  X,
  Eye,
  CheckCircle2,
  Ban,
  RefreshCw,
} from 'lucide-react'
import AdminStatusBadge from '../AdminStatusBadge'
import { useTournaments } from '../../../contexts/TournamentContext'
import { useToast } from '../../../contexts/ToastContext'
import {
  getTournamentMode,
  calculateFilledPlayerSlots,
  calculateTotalPlayerSlots,
  calculateSlotFillPercentage
} from '../../../utils/tournamentUtils'
import {
  getNextLifecycleStage,
  normalizeLifecycleStatus
} from '../../../constants/tournamentLifecycle'
import { formatTournamentPrize } from '../../../utils/tournamentPrizeUtils'

export default function AllTournamentsView({
  tournaments = [],
  onSelectTournament,
  onOpenCreateWizard,
  onEditTournament,
  onDuplicateTournament,
  onDeleteTournament,
  onAdvanceStage,
}) {
  const { cancelTournament } = useTournaments()
  const { showSuccess, showError } = useToast()

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [dateFilter, setDateFilter] = useState('')
  const [activeMenu, setActiveMenu] = useState(null)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState(null)

  // Phase 9.5A: Tournament Cancellation & Refund States
  const [cancelConfirmTarget, setCancelConfirmTarget] = useState(null)
  const [cancelReason, setCancelReason] = useState('Tournament Cancelled by Organizer')
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelResultSummary, setCancelResultSummary] = useState(null)

  // Close portaled menu on outside scroll or window resize
  useEffect(() => {
    if (!activeMenu) return

    const handleScrollOrResize = () => {
      setActiveMenu(null)
    }

    window.addEventListener('scroll', handleScrollOrResize, true)
    window.addEventListener('resize', handleScrollOrResize)
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true)
      window.removeEventListener('resize', handleScrollOrResize)
    }
  }, [activeMenu])

  const handleToggleMenu = (e, tournament) => {
    e.stopPropagation()
    if (activeMenu?.id === tournament.id) {
      setActiveMenu(null)
      return
    }

    const rect = e.currentTarget.getBoundingClientRect()
    const menuWidth = 176 // w-44 = 176px
    const menuHeight = 210 // max height of 5 items

    let left = rect.right - menuWidth
    if (left < 10) left = 10
    if (left + menuWidth > window.innerWidth - 10) {
      left = window.innerWidth - menuWidth - 10
    }

    const spaceBelow = window.innerHeight - rect.bottom
    const openUpwards = spaceBelow < menuHeight && rect.top > menuHeight
    const top = openUpwards ? rect.top - 4 : rect.bottom + 4

    setActiveMenu({
      id: tournament.id,
      tournament,
      left,
      top,
      openUpwards,
    })
  }

  const filteredTournaments = useMemo(() => {
    return tournaments.filter((t) => {
      const matchesSearch =
        !searchQuery.trim() ||
        t.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.game?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(t.id).toLowerCase().includes(searchQuery.toLowerCase())

      const matchesStatus =
        statusFilter === 'ALL' ||
        normalizeLifecycleStatus(t.status) === statusFilter ||
        String(t.status || '').toUpperCase() === statusFilter.toUpperCase()

      const matchesDate =
        !dateFilter ||
        (t.start_date && t.start_date.includes(dateFilter)) ||
        (t.startDate && t.startDate.includes(dateFilter))

      return matchesSearch && matchesStatus && matchesDate
    })
  }, [tournaments, searchQuery, statusFilter, dateFilter])

  const handleDeleteClick = (t) => {
    setActiveMenu(null)
    setDeleteConfirmTarget(t)
  }

  const confirmDelete = () => {
    if (deleteConfirmTarget && onDeleteTournament) {
      onDeleteTournament(deleteConfirmTarget)
    }
    setDeleteConfirmTarget(null)
  }

  const handleCancelClick = (t) => {
    setActiveMenu(null)
    setCancelResultSummary(null)
    setCancelReason('Tournament Cancelled by Organizer')
    setCancelConfirmTarget(t)
  }

  const confirmCancel = async () => {
    if (!cancelConfirmTarget) return
    setIsCancelling(true)
    try {
      const res = await cancelTournament(cancelConfirmTarget.id, cancelReason)
      setCancelResultSummary(res)
      showSuccess(
        `Tournament "${cancelConfirmTarget.title}" cancelled. ${res?.refunded_count ?? 0} refund(s) issued.`,
        'Tournament Cancelled'
      )
    } catch (err) {
      showError(err.message || 'Failed to cancel tournament.', 'Cancellation Error')
    } finally {
      setIsCancelling(false)
    }
  }

  const closeCancelModal = () => {
    setCancelConfirmTarget(null)
    setCancelResultSummary(null)
    setCancelReason('Tournament Cancelled by Organizer')
  }

  return (
    <div className="space-y-4 font-body antialiased">

      {/* 1. COMPACT FILTER TOOLBAR */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-2.5 sm:p-3.5 shadow-xl space-y-2 w-full box-border">
        {/* Search */}
        <div className="relative w-full">
          <Search className="w-3.5 h-3.5 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tournament title or ID..."
            className="w-full bg-[#181818] border border-white/10 rounded-none pl-8.5 pr-8 py-1.5 text-xs text-white placeholder-[#a3a3a3] focus:border-[#f5c518] focus:outline-none transition-colors min-h-[34px] sm:min-h-[36px]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#a3a3a3] hover:text-white p-1 cursor-pointer"
              title="Clear search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Horizontal Scrollable Filter Row below search */}
        <div className="flex items-center gap-1.5 sm:gap-2 w-full max-w-full min-w-0 box-border overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-nowrap pb-0.5 overscroll-x-contain">
          {/* Platform Indicator */}
          <div className="flex items-center gap-1.5 bg-[#181818] border border-white/10 rounded-none px-2.5 py-1 text-xs text-white shrink-0 min-h-[32px]">
            <Gamepad2 className="w-3 h-3 text-[#f5c518] shrink-0" />
            <span className="font-headline font-bold text-white text-xs">Free Fire India</span>
          </div>

          {/* Status Filter */}
          <div className="flex items-center gap-1 bg-[#181818] border border-white/10 rounded-none px-2.5 py-1 text-xs text-white shrink-0 min-h-[32px]">
            <Filter className="w-3 h-3 text-[#f5c518] shrink-0" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent text-xs text-white font-headline font-bold focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-[#141414]">All Status</option>
              <option value="Registration Open" className="bg-[#141414]">Registration Open</option>
              <option value="Live Now" className="bg-[#141414]">Live Now</option>
              <option value="Upcoming" className="bg-[#141414]">Upcoming</option>
              <option value="Full" className="bg-[#141414]">Full</option>
              <option value="Completed" className="bg-[#141414]">Completed</option>
              <option value="Cancelled" className="bg-[#141414]">Cancelled</option>
              <option value="Draft" className="bg-[#141414]">Draft</option>
            </select>
          </div>

          {/* Date Filter */}
          <div className="flex items-center gap-1.5 bg-[#181818] border border-white/10 rounded-none px-2.5 py-1 text-xs text-white shrink-0 min-h-[32px]">
            <Calendar className="w-3 h-3 text-[#f5c518] shrink-0" />
            <span className="text-[10px] text-[#a3a3a3] uppercase font-label-bold">Date:</span>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none cursor-pointer"
            />
            {dateFilter && (
              <button
                onClick={() => setDateFilter('')}
                className="text-[#a3a3a3] hover:text-white p-0.5 ml-1"
                title="Clear date filter"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. TOURNAMENTS OPERATIONS TABLE & MOBILE CARDS */}
      <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden shadow-xl">
        {filteredTournaments.length === 0 ? (
          <div className="p-8 sm:p-12 text-center space-y-3 font-body">
            <Trophy className="w-10 h-10 text-[#a3a3a3] mx-auto opacity-40" />
            <p className="text-sm font-bold text-white uppercase font-headline">
              {tournaments.length === 0 ? 'No Tournaments Found' : 'No Matching Results'}
            </p>
            <p className="text-xs text-[#a3a3a3] max-w-md mx-auto">
              {tournaments.length === 0
                ? 'No arena tournaments exist in database. Click + Create Tournament to launch the first arena.'
                : 'No tournament arenas match the search and filter criteria. Try clearing the filters.'}
            </p>
            {tournaments.length === 0 && (
              <button
                onClick={onOpenCreateWizard}
                className="mt-2 px-4 py-2 bg-[#f5c518] hover:bg-[#f5c518] text-[#090909] font-headline font-bold rounded-none text-xs tracking-wider transition-all duration-200 border border-[#f5c518]  inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Tournament</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table View (>= 768px) */}
            <div className="hidden md:block overflow-x-auto w-full">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-[#181818] text-[#a3a3a3] text-[10px] font-headline uppercase font-bold tracking-wider">
                    <th className="py-3.5 px-4">Tournament</th>
                    <th className="py-3.5 px-4">Game / Format</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 min-w-[160px]">Registration</th>
                    <th className="py-3.5 px-4">Prize Pool / Fee</th>
                    <th className="py-3.5 px-4">Start</th>
                    <th className="py-3.5 px-4 text-right pr-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredTournaments.map((t) => {
                    const modeInfo = getTournamentMode(t)
                    const filledPlayers = calculateFilledPlayerSlots(t)
                    const totalPlayers = calculateTotalPlayerSlots(t)
                    const regTeams = Number(t.registeredTeams ?? t.registered_teams ?? 0)
                    const maxTeams = Number(t.maxTeams ?? t.max_teams ?? 12)
                    const fillPct = calculateSlotFillPercentage(t)
                    const prizeDisplay = formatTournamentPrize(t)
                    const feeDisplay = t.entryFee || t.entry_fee || 'Free'

                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-[#181818]/80 transition-colors group"
                      >
                        {/* Tournament Info */}
                        <td className="py-3.5 px-4 min-w-[200px] max-w-[280px]">
                          <span
                            onClick={() => onSelectTournament(t.id)}
                            className="font-headline font-bold text-white block truncate hover:text-[#f5c518] cursor-pointer transition-colors"
                            title={t.title}
                          >
                            {t.title}
                          </span>
                          <span className="text-[10px] text-[#a3a3a3] font-mono block mt-0.5">
                            ID: {String(t.id).substring(0, 8)}...
                          </span>
                        </td>

                        {/* Game / Format */}
                        <td className="py-3.5 px-4">
                          <span className="font-headline font-bold text-white block">
                            {t.game || 'Free Fire India'}
                          </span>
                          <span className="text-xs text-[#a3a3a3] font-body block uppercase">
                            {t.format || t.match_format || `${modeInfo.label} (${modeInfo.size}P)`}
                          </span>
                        </td>

                        {/* Status Badge */}
                        <td className="py-3.5 px-4">
                          <AdminStatusBadge status={t.status || 'OPEN'} size="xs" />
                        </td>

                        {/* Registration Progress Bar */}
                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-body">
                              <span className="text-white font-headline font-bold">
                                {regTeams} / {maxTeams} {modeInfo.teamUnit}
                              </span>
                              <span className="text-[#a3a3a3] text-[9px]">
                                {fillPct}% ({filledPlayers}/{totalPlayers}P)
                              </span>
                            </div>
                            <div className="w-full h-2 bg-white/10 rounded-none overflow-hidden border border-white/10">
                              <div
                                className={`h-full transition-all duration-300 ${fillPct >= 100
                                  ? 'bg-[#f29a38]'
                                  : fillPct >= 75
                                    ? 'bg-[#f5c518]'
                                    : 'bg-[#f5c518]'
                                  }`}
                                style={{ width: `${Math.min(fillPct, 100)}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Prize Pool & Fee */}
                        <td className="py-3.5 px-4">
                          <span className="font-headline font-bold text-[#f5c518] block">
                            {prizeDisplay}
                          </span>
                          <span className="text-[10px] text-[#a3a3a3] font-body block">
                            Fee: <span className="text-emerald-400 font-bold">{feeDisplay}</span>
                          </span>
                        </td>

                        {/* Start Schedule */}
                        <td className="py-3.5 px-4 text-[#a3a3a3] text-[11px] font-body">
                          <span className="text-white block font-headline font-bold">
                            {t.startDate || t.start_date || 'TBD'}
                          </span>
                          <span className="text-[10px] text-[#a3a3a3] block">
                            {t.startTime || t.start_time || '06:00 PM IST'}
                          </span>
                        </td>

                        {/* Actions (Manage + Overflow Menu) */}
                        <td className="py-3.5 px-4 text-right pr-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => onSelectTournament(t.id)}
                              className="px-3 py-1.5 bg-[#f5c518] hover:bg-[#f5c518] text-[#090909] font-headline font-bold rounded-none text-xs uppercase tracking-wider transition-all duration-200 border border-[#f5c518] shadow-sm cursor-pointer flex items-center gap-1 min-h-[32px]"
                            >
                              <span>Manage</span>
                              <ChevronRight className="w-3 h-3" />
                            </button>

                            {/* Dropdown Menu Trigger */}
                            <button
                              onClick={(e) => handleToggleMenu(e, t)}
                              className={`p-1.5 ${activeMenu?.id === t.id
                                ? 'bg-white/10 text-white border-[#f5c518]'
                                : 'bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border-white/10'
                                } border rounded-none transition-colors cursor-pointer min-h-[32px] min-w-[32px] flex items-center justify-center`}
                              title="More Actions"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards (< 768px) */}
            <div className="md:hidden divide-y divide-white/10">
              {filteredTournaments.map((t) => {
                const modeInfo = getTournamentMode(t)
                const regTeams = Number(t.registeredTeams ?? t.registered_teams ?? 0)
                const maxTeams = Number(t.maxTeams ?? t.max_teams ?? 12)
                const fillPct = calculateSlotFillPercentage(t)
                const prizeDisplay = formatTournamentPrize(t)
                const feeDisplay = t.entryFee || t.entry_fee || 'Free'

                return (
                  <div key={`m-tourn-${t.id}`} className="p-3 space-y-2 bg-[#141414]">
                    {/* Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span
                          onClick={() => onSelectTournament(t.id)}
                          className="font-headline font-bold text-xs sm:text-sm text-white block truncate hover:text-[#f5c518] cursor-pointer transition-colors"
                          title={t.title}
                        >
                          {t.title}
                        </span>
                        <span className="text-[10px] text-[#a3a3a3] font-body block">
                          {t.game || 'Free Fire India'} &bull; {t.format || `${modeInfo.label} (${modeInfo.size}P)`}
                        </span>
                      </div>
                      <AdminStatusBadge status={t.status || 'OPEN'} size="xs" />
                    </div>

                    {/* Registration Progress */}
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[9px] font-body text-[#a3a3a3]">
                        <span className="text-white font-headline font-bold">
                          {regTeams} / {maxTeams} {modeInfo.teamUnit}
                        </span>
                        <span>{fillPct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-white/10 rounded-none overflow-hidden border border-white/10">
                        <div
                          className={`h-full transition-all duration-300 ${fillPct >= 100
                            ? 'bg-[#f29a38]'
                            : fillPct >= 75
                              ? 'bg-[#f5c518]'
                              : 'bg-[#f5c518]'
                            }`}
                          style={{ width: `${Math.min(fillPct, 100)}%` }}
                        />
                      </div>
                    </div>

                    {/* Financials & Schedule Reflow */}
                    <div className="grid grid-cols-3 gap-1 bg-[#181818] p-1.5 rounded-none border border-white/10 text-center">
                      <div className="min-w-0">
                        <span className="text-[8px] text-[#a3a3a3] block uppercase font-label-bold">Prize Pool</span>
                        <span className="font-headline font-bold text-[#f5c518] text-xs truncate block">{prizeDisplay}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[8px] text-[#a3a3a3] block uppercase font-label-bold">Entry Fee</span>
                        <span className="font-headline font-bold text-emerald-400 text-xs truncate block">{feeDisplay}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[8px] text-[#a3a3a3] block uppercase font-label-bold">Start Date</span>
                        <span className="font-headline font-bold text-white text-xs truncate block">{t.startDate || t.start_date || 'TBD'}</span>
                      </div>
                    </div>

                    {/* Primary Manage Action + Secondary Controls */}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        onClick={() => onSelectTournament(t.id)}
                        className="flex-1 py-1.5 px-3 bg-[#f5c518] hover:bg-[#f5c518] text-[#090909] font-headline font-bold rounded-none text-xs uppercase tracking-wider transition-all duration-200 border border-[#f5c518] flex items-center justify-center gap-1 cursor-pointer min-h-[44px]"
                      >
                        <span>Manage</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onEditTournament(t)}
                        className="p-1.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
                        title="Edit Tournament"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => handleToggleMenu(e, t)}
                        className="p-1.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
                        title="More Options"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* 3. CONFIRMATION MODAL FOR DELETION */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-9 h-9 rounded-none bg-red-950/60 border border-red-500/30 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-sm uppercase text-white">
                  Confirm Tournament Deletion
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">This action cannot be undone.</p>
              </div>
            </div>

            <p className="text-xs text-[#a3a3a3] font-body">
              Are you sure you want to permanently delete tournament{' '}
              <span className="font-bold text-white font-headline">"{deleteConfirmTarget.title}"</span>? All associated match sessions and registration linkages will be removed.
            </p>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setDeleteConfirmTarget(null)}
                className="flex-1 min-h-[44px] py-2 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                className="flex-1 min-h-[44px] py-2 bg-red-600 hover:bg-red-500 text-white rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer shadow-lg shadow-red-600/30"
              >
                Delete Tournament
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3.1 CONFIRMATION & SUMMARY MODAL FOR TOURNAMENT CANCELLATION */}
      {cancelConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-lg w-full space-y-4 shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-center gap-3 text-[#f29a38]">
              <div className="w-10 h-10 rounded-none bg-[#f29a38]/10 border border-[#f29a38]/30 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5 text-[#f29a38]" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-sm sm:text-base uppercase text-white tracking-wide">
                  {cancelResultSummary ? 'Cancellation Summary' : 'Cancel Tournament?'}
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">
                  {cancelResultSummary
                    ? 'Official settlement and wallet refund report'
                    : '100% Entry fee wallet refund will be issued'}
                </p>
              </div>
            </div>

            {/* Modal Body: Active Confirmation */}
            {!cancelResultSummary ? (
              <div className="space-y-3.5 text-xs font-body">
                <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1.5">
                  <div className="flex justify-between text-[#a3a3a3]">
                    <span>Tournament Arena:</span>
                    <strong className="text-white font-headline">{cancelConfirmTarget.title}</strong>
                  </div>
                  <div className="flex justify-between text-[#a3a3a3]">
                    <span>Entry Fee / Slot:</span>
                    <strong className="text-emerald-400 font-mono">{cancelConfirmTarget.entryFee || cancelConfirmTarget.entry_fee || 'Free'}</strong>
                  </div>
                  <div className="flex justify-between text-[#a3a3a3]">
                    <span>Registered Teams:</span>
                    <strong className="text-white font-mono">{cancelConfirmTarget.registeredTeams ?? cancelConfirmTarget.registered_teams ?? 0} squads</strong>
                  </div>
                </div>

                <div className="p-3.5 bg-[#f29a38]/5 border border-[#f29a38]/20 rounded-none space-y-2 text-[#a3a3a3] leading-relaxed">
                  <span className="font-headline font-bold text-[#f29a38] block uppercase text-[11px] tracking-wider">
                    Official Cancellation Terms:
                  </span>
                  <ul className="list-disc pl-4 space-y-1 text-[11px]">
                    <li>Tournament status will transition to <strong className="text-white">Cancelled</strong>.</li>
                    <li>Eligible paid player registrations will receive their exact entry fee as <strong className="text-emerald-400">authoritative wallet credit</strong>.</li>
                    <li>Refunds are processed <strong className="text-white">strictly once</strong> with immutable ledger tracking.</li>
                    <li><strong className="text-white">Payment gateway refunds are NOT issued</strong> directly to bank accounts; refunds are credited to in-app wallet balance.</li>
                    <li>Players can immediately use their refunded wallet balance for another tournament or withdraw per platform rules.</li>
                  </ul>
                </div>

                <div>
                  <label className="block text-[11px] font-label-bold uppercase text-[#a3a3a3] mb-1">
                    Cancellation Reason (Visible to Players):
                  </label>
                  <input
                    type="text"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="e.g. Tournament Cancelled by Organizer"
                    className="w-full bg-[#181818] border border-white/10 rounded-none px-3 py-2 text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f29a38]"
                  />
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    onClick={closeCancelModal}
                    disabled={isCancelling}
                    className="flex-1 min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Keep Tournament
                  </button>
                  <button
                    onClick={confirmCancel}
                    disabled={isCancelling}
                    className="flex-1 min-h-[44px] py-2.5 bg-[#f29a38] hover:bg-[#f29a38] text-white rounded-none text-xs font-headline font-bold uppercase transition-all cursor-pointer shadow-lg /30 flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isCancelling ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Refunding Players...</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>Cancel & Refund</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* Modal Body: Post-Cancellation Summary Report */
              <div className="space-y-4 text-xs font-body">
                <div className="p-4 bg-[#181818] rounded-none border border-emerald-500/30 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-400 font-headline font-bold uppercase text-xs">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Cancellation & Refund Completed</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="p-2.5 bg-[#141414] rounded-none border border-white/10">
                      <span className="text-[10px] text-[#a3a3a3] block uppercase font-label-bold">Squads Refunded</span>
                      <strong className="text-sm font-headline text-white">{cancelResultSummary.refunded_count ?? 0} squads</strong>
                    </div>
                    <div className="p-2.5 bg-[#141414] rounded-none border border-white/10">
                      <span className="text-[10px] text-[#a3a3a3] block uppercase font-label-bold">Total Disbursed</span>
                      <strong className="text-sm font-headline text-emerald-400">₹{cancelResultSummary.total_refund_amount ?? 0}</strong>
                    </div>
                  </div>
                  {cancelResultSummary.skipped_count > 0 && (
                    <p className="text-[10px] text-[#a3a3a3] font-mono pt-1">
                      {cancelResultSummary.skipped_count} registration(s) skipped (free entries or zero fee collected).
                    </p>
                  )}
                </div>

                <button
                  onClick={closeCancelModal}
                  className="w-full min-h-[44px] py-2.5 bg-[#f5c518] hover:bg-[#f5c518] text-[#090909] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. PORTALED ACTION DROPDOWN MENU (Escapes table overflow/scroll clipping completely) */}
      {activeMenu && typeof document !== 'undefined' && createPortal(
        <>
          {/* Invisible Backdrop to capture clicks outside */}
          <div
            className="fixed inset-0 z-[9998]"
            onClick={() => setActiveMenu(null)}
          />

          {/* Floating Dropdown Menu positioned fixed relative to trigger button */}
          <div
            style={{
              position: 'fixed',
              top: activeMenu.openUpwards ? undefined : `${activeMenu.top}px`,
              bottom: activeMenu.openUpwards ? `${window.innerHeight - activeMenu.top}px` : undefined,
              left: `${activeMenu.left}px`,
            }}
            className="z-[9999] w-44 bg-[#141414] border border-white/10 rounded-none shadow-2xl py-1 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => {
                const tournId = activeMenu.tournament.id
                setActiveMenu(null)
                onSelectTournament(tournId)
              }}
              className="w-full px-3 py-1.5 text-xs text-[#a3a3a3] hover:text-white hover:bg-[#181818] flex items-center gap-2 text-left cursor-pointer transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-[#f5c518]" />
              <span>View Operations</span>
            </button>

            <button
              onClick={() => {
                const t = activeMenu.tournament
                setActiveMenu(null)
                onEditTournament(t)
              }}
              className="w-full px-3 py-1.5 text-xs text-[#a3a3a3] hover:text-white hover:bg-[#181818] flex items-center gap-2 text-left cursor-pointer transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5 text-[#f5c518]" />
              <span>Edit Tournament</span>
            </button>

            <button
              onClick={() => {
                const t = activeMenu.tournament
                setActiveMenu(null)
                onDuplicateTournament(t)
              }}
              className="w-full px-3 py-1.5 text-xs text-[#a3a3a3] hover:text-white hover:bg-[#181818] flex items-center gap-2 text-left cursor-pointer transition-colors"
            >
              <Copy className="w-3.5 h-3.5 text-[#f5c518]" />
              <span>Duplicate Arena</span>
            </button>

            {getNextLifecycleStage(activeMenu.tournament.status) && (
              <button
                onClick={() => {
                  const t = activeMenu.tournament
                  setActiveMenu(null)
                  onAdvanceStage(t)
                }}
                className="w-full px-3 py-1.5 text-xs text-emerald-400 hover:text-white hover:bg-[#181818] flex items-center gap-2 text-left cursor-pointer font-bold transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Advance → {getNextLifecycleStage(activeMenu.tournament.status)}</span>
              </button>
            )}

            {activeMenu.tournament.status !== 'Cancelled' && activeMenu.tournament.status !== 'Completed' && (
              <button
                onClick={() => handleCancelClick(activeMenu.tournament)}
                className="w-full px-3 py-1.5 text-xs text-[#f29a38] hover:text-[#f29a38] hover:bg-[#f29a38]/10 flex items-center gap-2 text-left cursor-pointer transition-colors font-bold"
              >
                <Ban className="w-3.5 h-3.5 text-[#f29a38]" />
                <span>Cancel Tournament</span>
              </button>
            )}

            <div className="border-t border-white/10 my-1" />

            <button
              onClick={() => {
                const t = activeMenu.tournament
                setActiveMenu(null)
                handleDeleteClick(t)
              }}
              className="w-full px-3 py-1.5 text-xs text-red-400 hover:text-red-300 hover:bg-red-950/40 flex items-center gap-2 text-left cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Tournament</span>
            </button>
          </div>
        </>,
        document.body
      )}

    </div>
  )
}
