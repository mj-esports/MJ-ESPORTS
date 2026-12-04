import { useState, useEffect, useMemo, useRef } from 'react'
import {
  Trophy,
  ArrowLeft,
  Key,
  Play,
  Pause,
  Square,
  RotateCcw,
  CheckCircle2,
  Lock,
  Unlock,
  Radio,
  RefreshCw,
  Edit3,
  Swords,
  Sparkles,
  Award,
  CircleDollarSign,
  Activity,
  Ban,
  Users,
} from 'lucide-react'
import AdminStatusBadge from '../AdminStatusBadge'
import RegistrationQueueView from '../RegistrationQueueView'
import MatchResultsWorkspaceView from '../results/MatchResultsWorkspaceView'
import { useTournaments } from '../../../contexts/TournamentContext'
import { useToast } from '../../../contexts/ToastContext'
import {
  getTournamentMode,
  calculateFilledPlayerSlots,
  calculateTotalPlayerSlots,
  calculateSlotFillPercentage
} from '../../../utils/tournamentUtils'
import { formatTournamentPrize } from '../../../utils/tournamentPrizeUtils'
import {
  isValidRoomId,
  isValidRoomPassword,
  generateRandomNumericRoomId,
  generateRandomNumericRoomPassword,
  sanitizeDigitsOnly,
} from '../../../utils/validationUtils'

export default function TournamentOperationsWorkspace({
  tournament,
  onBackToRoster,
  onEditTournament,
  updateRegistrationStatus
}) {
  const { showSuccess, showError } = useToast()
  const {
    updateRoomDetails,
    updateTournamentStatus,
    updateTournamentScores,
    editTournament,
    getRoomCredentials,
    cancelTournament,
  } = useTournaments()

  const scopedTournaments = useMemo(() => (tournament ? [tournament] : []), [tournament])

  const [activeOpsSection, setActiveOpsSection] = useState('REGISTRATION') // 'REGISTRATION' | 'MATCH_CONTROL' | 'RESULTS' | 'PRIZE_PAYOUT' | 'ACTIVITY'
  const [showCancelModal, setShowCancelModal] = useState(false)
  const [cancelReason, setCancelReason] = useState('Tournament Cancelled by Organizer')
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelSummary, setCancelSummary] = useState(null)

  const sectionTabContainerRef = useRef(null)
  const sectionTabRefs = useRef({})

  // Enforce initial scrollLeft = 0 on mount
  useEffect(() => {
    if (sectionTabContainerRef.current) {
      sectionTabContainerRef.current.scrollLeft = 0
    }
  }, [])

  const handleSectionClick = (sectionId) => {
    setActiveOpsSection(sectionId)
    const targetEl = sectionTabRefs.current[sectionId]
    if (targetEl && sectionTabContainerRef.current) {
      const container = sectionTabContainerRef.current
      const containerLeft = container.scrollLeft
      const containerRight = containerLeft + container.clientWidth
      const elemLeft = targetEl.offsetLeft
      const elemRight = elemLeft + targetEl.offsetWidth

      if (elemLeft < containerLeft) {
        container.scrollTo({ left: Math.max(0, elemLeft - 8), behavior: 'smooth' })
      } else if (elemRight > containerRight) {
        container.scrollTo({ left: elemRight - container.clientWidth + 8, behavior: 'smooth' })
      }
    }
  }

  // Room state
  const [roomId, setRoomId] = useState('')
  const [roomPassword, setRoomPassword] = useState('')
  const [roomStatus, setRoomStatus] = useState(tournament?.roomStatus || 'Draft')
  const [isSavingRoom, setIsSavingRoom] = useState(false)

  // Match State
  const [matchStatus, setMatchStatus] = useState(
    tournament?.status === 'Live Now' ? 'LIVE' : tournament?.status === 'Completed' ? 'ENDED' : 'LOBBY'
  )
  const [isUpdatingMatch, setIsUpdatingMatch] = useState(false)
  const [isTogglingReg, setIsTogglingReg] = useState(false)

  // Fetch secure room credentials on mount
  useEffect(() => {
    let isMounted = true
    if (tournament?.id && getRoomCredentials) {
      getRoomCredentials(tournament.id).then((res) => {
        if (isMounted && res && res.success) {
          setRoomId(res.room_id || '')
          setRoomPassword(res.room_password || '')
        }
      })
    }
    return () => {
      isMounted = false
    }
  }, [tournament?.id, getRoomCredentials])

  if (!tournament) {
    return (
      <div className="p-8 bg-[#141414] border border-white/10 rounded-none text-center space-y-3 font-body">
        <Trophy className="w-8 h-8 text-[#a3a3a3] mx-auto opacity-50" />
        <p className="text-xs text-[#a3a3a3]">No tournament selected for operations workspace.</p>
        <button
          onClick={onBackToRoster}
          className="px-4 py-2 min-h-[44px] bg-[#181818] hover:bg-white/10 border border-white/10 text-[#f5c518] rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
        >
          Back to Tournaments
        </button>
      </div>
    )
  }

  const modeInfo = getTournamentMode(tournament)
  const filledPlayers = calculateFilledPlayerSlots(tournament)
  const totalPlayers = calculateTotalPlayerSlots(tournament)
  const regTeams = Number(tournament.registeredTeams ?? tournament.registered_teams ?? 0)
  const maxTeams = Number(tournament.maxTeams ?? tournament.max_teams ?? 12)
  const fillPct = calculateSlotFillPercentage(tournament)
  const prizeDisplay = formatTournamentPrize(tournament)
  const feeDisplay = tournament.entryFee || tournament.entry_fee || 'Free'

  const isRegOpen = tournament.status === 'Registration Open' || tournament.status === 'OPEN'

  const handleToggleRegistration = async () => {
    const nextStatus = isRegOpen ? 'Bracket Locked' : 'Registration Open'
    setIsTogglingReg(true)
    try {
      if (updateTournamentStatus) {
        await updateTournamentStatus(tournament.id, nextStatus)
      }
      showSuccess(`Registration status updated to "${nextStatus}".`, 'Registration Updated')
    } catch (err) {
      showError(err, 'Failed to toggle registration')
    } finally {
      setIsTogglingReg(false)
    }
  }

  const handleSaveRoomDetails = async () => {
    const cleanRoomId = sanitizeDigitsOnly(roomId, 15)
    const cleanPassword = sanitizeDigitsOnly(roomPassword, 10)

    if (!cleanRoomId || !isValidRoomId(cleanRoomId)) {
      showError('Room ID is required and must contain numbers only (0-9).', 'Room Credentials')
      return
    }
    if (!cleanPassword || !isValidRoomPassword(cleanPassword)) {
      showError('Room Password is required and must contain numbers only (0-9).', 'Room Credentials')
      return
    }

    setIsSavingRoom(true)
    try {
      const res = await updateRoomDetails(tournament.id, {
        roomId: cleanRoomId,
        roomPassword: cleanPassword,
        roomStatus: 'Published',
      })
      if (res && res.success === false) {
        showError(res.error || 'Failed to save room details.', 'Room Error')
      } else {
        setRoomStatus('Published')
        showSuccess(`Custom Room ID ${cleanRoomId} successfully updated and published to players.`, 'Room Published')
      }
    } catch {
      showError('Failed to save room credentials.', 'Room Exception')
    } finally {
      setIsSavingRoom(false)
    }
  }

  const handleUpdateMatchState = async (newStatus, stageName) => {
    setIsUpdatingMatch(true)
    try {
      if (updateTournamentStatus && stageName) {
        await updateTournamentStatus(tournament.id, stageName)
      }
      setMatchStatus(newStatus)
      showSuccess(`Match state updated to "${newStatus}"`, 'Match Control')
    } catch {
      showError('Failed to update match state.', 'Match Control Exception')
    } finally {
      setIsUpdatingMatch(false)
    }
  }

  const handleConfirmCancel = async () => {
    if (!tournament?.id) return
    setIsCancelling(true)
    try {
      const res = await cancelTournament(tournament.id, cancelReason)
      if (res && res.success) {
        setCancelSummary(res)
        showSuccess(res.message || 'Tournament cancelled and refunds processed successfully.', 'Tournament Cancelled')
      } else {
        showError(res?.message || 'Failed to cancel tournament.', 'Cancellation Error')
      }
    } catch (err) {
      showError(err?.message || 'An unexpected error occurred during cancellation.', 'Cancellation Exception')
    } finally {
      setIsCancelling(false)
    }
  }

  const handleCloseCancelModal = () => {
    setShowCancelModal(false)
    setCancelSummary(null)
  }


  return (
    <div className="space-y-6 font-body antialiased">

      {/* 1. TOP MANAGEMENT HEADER & QUICK ACTION BAR */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToRoster}
              className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#181818] hover:bg-white/10 border border-white/10 text-[#a3a3a3] hover:text-white rounded-none transition-colors cursor-pointer"
              title="Return to Tournaments"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-headline text-lg sm:text-2xl font-extrabold text-white uppercase tracking-tight">
                  {tournament.title}
                </h1>
                <AdminStatusBadge status={tournament.status || 'OPEN'} size="sm" />
              </div>
              <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
                {tournament.game || 'Free Fire India'} &bull; {tournament.format || modeInfo.label} &bull; ID: {String(tournament.id).substring(0, 8)}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            {onEditTournament && (
              <button
                onClick={() => onEditTournament(tournament)}
                className="px-3 py-2 min-h-[44px] bg-[#181818] hover:bg-white/10 text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#f5c518]" />
                <span>Edit</span>
              </button>
            )}

            <button
              onClick={handleToggleRegistration}
              disabled={isTogglingReg}
              className={`px-3 py-2 min-h-[44px] border rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center gap-1.5 cursor-pointer ${isRegOpen
                ? 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40 hover:bg-[#f29a38]/25'
                : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40 hover:bg-[#f5c518]/20'
                }`}
            >
              {isRegOpen ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{isRegOpen ? 'Close Registration' : 'Open Registration'}</span>
            </button>

            <button
              onClick={() => setActiveOpsSection('MATCH_CONTROL')}
              className="px-3.5 py-2 min-h-[44px] bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] font-headline font-extrabold rounded-none text-xs uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Swords className="w-3.5 h-3.5" />
              <span>Match Control</span>
            </button>

            {tournament.status !== 'Cancelled' && tournament.status !== 'Completed' && (
              <button
                onClick={() => setShowCancelModal(true)}
                className="px-3 py-2 min-h-[44px] bg-red-950/30 hover:bg-red-900/40 text-[#f29a38] border border-[#f29a38]/40 rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center gap-1.5 cursor-pointer"
                title="Cancel tournament and refund paid registrations to wallet"
              >
                <Ban className="w-3.5 h-3.5 text-[#f29a38]" />
                <span>Cancel Arena</span>
              </button>
            )}
          </div>
        </div>

        {/* 2. SUMMARY METRICS (5 CARDS) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {/* Registered Teams */}
          <div className="bg-[#181818] border border-white/10 rounded-none p-3">
            <span className="text-[10px] text-[#a3a3a3] font-label-bold uppercase block">Registered</span>
            <div className="space-y-0.5 mt-1">
              <span className="font-headline font-bold text-white text-base sm:text-lg block">
                {regTeams} / {maxTeams} {modeInfo.teamUnit}
              </span>
              <div className="w-full h-1.5 bg-white/10 rounded-none overflow-hidden border border-white/10 mt-1">
                <div className="h-full bg-[#f5c518]" style={{ width: `${Math.min(fillPct, 100)}%` }} />
              </div>
            </div>
          </div>

          {/* Player Capacity */}
          <div className="bg-[#181818] border border-white/10 rounded-none p-3">
            <span className="text-[10px] text-[#a3a3a3] font-label-bold uppercase block">Players</span>
            <span className="font-headline font-bold text-[#f5c518] text-base sm:text-lg block mt-1">
              {filledPlayers} / {totalPlayers}
            </span>
          </div>

          {/* Prize Pool */}
          <div className="bg-[#181818] border border-white/10 rounded-none p-3">
            <span className="text-[10px] text-[#a3a3a3] font-label-bold uppercase block">Prize Pool</span>
            <span className="font-headline font-bold text-[#f5c518] text-base sm:text-lg block mt-1">
              {prizeDisplay}
            </span>
          </div>

          {/* Entry Fee */}
          <div className="bg-[#181818] border border-white/10 rounded-none p-3">
            <span className="text-[10px] text-[#a3a3a3] font-label-bold uppercase block">Entry Fee</span>
            <span className="font-headline font-bold text-emerald-400 text-base sm:text-lg block mt-1">
              {feeDisplay}
            </span>
          </div>

          {/* Start Date */}
          <div className="bg-[#181818] border border-white/10 rounded-none p-3 col-span-2 sm:col-span-1">
            <span className="text-[10px] text-[#a3a3a3] font-label-bold uppercase block">Start Date</span>
            <span className="font-headline font-bold text-white text-xs sm:text-sm block mt-1 truncate">
              {tournament.startDate || tournament.start_date || 'TBD'}
            </span>
          </div>
        </div>

        {/* 3. MODULAR OPERATIONS SECTION TABS (RESPONSIVE HORIZONTAL STRIP) */}
        <div className="w-full max-w-full min-w-0 box-border overflow-hidden bg-[#141414] border border-white/10 rounded-none p-1 sm:p-1.5 shadow-md">
          <div
            ref={sectionTabContainerRef}
            className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden w-full max-w-full min-w-0 box-border flex-nowrap px-0.5 py-0.5 scroll-smooth overscroll-x-contain"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {[
              { id: 'REGISTRATION', label: 'Registration Queue', icon: Users },
              { id: 'MATCH_CONTROL', label: 'Match Control', icon: Swords },
              { id: 'RESULTS', label: 'Results', icon: Award },
              { id: 'PRIZE_PAYOUT', label: 'Prize / Payout', icon: CircleDollarSign },
              { id: 'ACTIVITY', label: 'Activity Logs', icon: Activity },
            ].map((tab) => {
              const Icon = tab.icon
              const active = activeOpsSection === tab.id
              return (
                <button
                  key={tab.id}
                  ref={(el) => (sectionTabRefs.current[tab.id] = el)}
                  onClick={() => handleSectionClick(tab.id)}
                  className={`px-2.5 sm:px-3.5 py-2 rounded-none text-[11px] sm:text-xs font-headline font-bold uppercase tracking-wider transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer min-h-[44px] sm:min-h-[38px] select-none ${active
                    ? 'bg-[#f5c518] text-[#090909] font-extrabold'
                    : 'bg-[#181818] sm:bg-transparent text-[#a3a3a3] hover:text-white hover:bg-[#181818] border border-white/10 sm:border-transparent'
                    }`}
                >
                  <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* 4. MODULAR SECTION CONTENT */}

      {/* SECTION A: REGISTRATION QUEUE (Filtered to this tournament) */}
      {activeOpsSection === 'REGISTRATION' && (
        <div className="space-y-4">
          <RegistrationQueueView
            tournaments={scopedTournaments}
            updateRegistrationStatus={updateRegistrationStatus}
          />
        </div>
      )}

      {/* SECTION B: MATCH CONTROL & ROOM MANAGEMENT */}
      {activeOpsSection === 'MATCH_CONTROL' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Room Credentials Card */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-headline text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                <Key className="w-4 h-4 text-[#f5c518]" />
                <span>Custom Room Credentials</span>
              </h3>
              <span className="px-2 py-0.5 bg-[#f5c518]/10 text-[#f5c518] border border-[#f5c518]/30 text-[9px] font-headline font-bold rounded-none uppercase">
                {roomStatus}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] text-[#a3a3a3] font-headline font-bold uppercase">
                    Custom Room ID <span className="text-[#f5c518]">(NUMBERS ONLY)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setRoomId(generateRandomNumericRoomId(10))}
                    className="text-[10px] text-[#f5c518] hover:text-white font-mono flex items-center gap-1 transition-colors cursor-pointer min-h-[44px] sm:min-h-0 px-1"
                  >
                    <Sparkles className="w-3 h-3 text-[#f5c518]" />
                    <span>Auto-Gen ID</span>
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={roomId}
                  onChange={(e) => setRoomId(sanitizeDigitsOnly(e.target.value, 15))}
                  placeholder="e.g. 5839174261"
                  className="w-full min-h-[44px] bg-[#181818] border border-white/10 rounded-none px-3 py-2 text-white font-mono focus:border-[#f5c518] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] text-[#a3a3a3] font-headline font-bold uppercase">
                    Room Password <span className="text-[#f29a38]">(NUMBERS ONLY)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setRoomPassword(generateRandomNumericRoomPassword(8))}
                    className="text-[10px] text-[#f29a38] hover:text-white font-mono flex items-center gap-1 transition-colors cursor-pointer min-h-[44px] sm:min-h-0 px-1"
                  >
                    <Sparkles className="w-3 h-3 text-[#f29a38]" />
                    <span>Auto-Gen PIN</span>
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(sanitizeDigitsOnly(e.target.value, 10))}
                  placeholder="e.g. 84920173"
                  className="w-full min-h-[44px] bg-[#181818] border border-white/10 rounded-none px-3 py-2 text-white font-mono focus:border-[#f5c518] focus:outline-none"
                />
              </div>

              <button
                onClick={handleSaveRoomDetails}
                disabled={isSavingRoom}
                className="w-full min-h-[44px] py-2.5 bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] font-headline font-extrabold rounded-none text-xs uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50"
              >
                {isSavingRoom ? 'Publishing...' : 'Save & Publish Room Credentials'}
              </button>
            </div>
          </div>

          {/* Live Match State Controls */}
          <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-headline text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#f29a38]" />
                <span>Live Match State Controls</span>
              </h3>
              <span className="px-2 py-0.5 bg-[#f29a38]/10 text-[#f29a38] border border-[#f29a38]/30 text-[9px] font-headline font-bold rounded-none uppercase">
                STATE: {matchStatus}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <button
                onClick={() => handleUpdateMatchState('LIVE', 'Live Now')}
                disabled={isUpdatingMatch || matchStatus === 'LIVE'}
                className="p-3 min-h-[44px] bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 rounded-none font-headline font-bold uppercase transition-all flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Start Match</span>
              </button>

              <button
                onClick={() => handleUpdateMatchState('PAUSED', 'Live Now')}
                disabled={isUpdatingMatch || matchStatus === 'PAUSED'}
                className="p-3 min-h-[44px] bg-[#f29a38]/10 hover:bg-[#f29a38]/20 border border-[#f29a38]/40 text-[#f29a38] rounded-none font-headline font-bold uppercase transition-all flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                <span>Pause Match</span>
              </button>

              <button
                onClick={() => handleUpdateMatchState('LOBBY', 'Registration Open')}
                disabled={isUpdatingMatch || matchStatus === 'LOBBY'}
                className="p-3 min-h-[44px] bg-[#f5c518]/10 hover:bg-[#f5c518]/20 border border-[#f5c518]/40 text-[#f5c518] rounded-none font-headline font-bold uppercase transition-all flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Resume Lobby</span>
              </button>

              <button
                onClick={() => handleUpdateMatchState('ENDED', 'Completed')}
                disabled={isUpdatingMatch || matchStatus === 'ENDED'}
                className="p-3 min-h-[44px] bg-red-950/50 hover:bg-red-900/50 border border-red-500/40 text-red-400 rounded-none font-headline font-bold uppercase transition-all flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>End Match</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION C: RESULTS PIPELINE */}
      {activeOpsSection === 'RESULTS' && (
        <MatchResultsWorkspaceView
          tournaments={scopedTournaments}
          updateTournamentScores={updateTournamentScores}
          updateTournamentStatus={updateTournamentStatus}
          editTournament={editTournament}
          initialTournamentId={tournament.id}
          scopedTournamentMode={true}
          hideFinanceHandoff={true}
        />
      )}

      {/* SECTION D: PRIZE & PAYOUT */}
      {activeOpsSection === 'PRIZE_PAYOUT' && (
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4 shadow-xl">
          <div className="border-b border-white/10 pb-3">
            <h3 className="font-headline text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
              <CircleDollarSign className="w-4 h-4 text-[#f5c518]" />
              <span>Prize Distribution & Financial Summary</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-body">
            <div className="p-4 bg-[#181818] rounded-none border border-white/10 space-y-1">
              <span className="text-[10px] text-[#a3a3a3] uppercase font-headline font-bold">Total Pool</span>
              <span className="font-headline font-extrabold text-lg text-[#f5c518] block">{prizeDisplay}</span>
            </div>
            <div className="p-4 bg-[#181818] rounded-none border border-white/10 space-y-1">
              <span className="text-[10px] text-[#a3a3a3] uppercase font-headline font-bold">Entry Fee</span>
              <span className="font-headline font-extrabold text-lg text-emerald-400 block">{feeDisplay}</span>
            </div>
            <div className="p-4 bg-[#181818] rounded-none border border-white/10 space-y-1">
              <span className="text-[10px] text-[#a3a3a3] uppercase font-headline font-bold">Payout Status</span>
              <span className="font-headline font-extrabold text-sm text-white block">
                {tournament.status === 'Completed' ? 'Pending Distribution' : 'Locked Until Completion'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* SECTION E: ACTIVITY AUDIT STREAM */}
      {activeOpsSection === 'ACTIVITY' && (
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3 shadow-xl">
          <h3 className="font-headline text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-3">
            <Activity className="w-4 h-4 text-[#f5c518]" />
            <span>Tournament Operational Logs</span>
          </h3>
          <div className="p-4 bg-[#181818] rounded-none border border-white/10 text-xs text-[#a3a3a3] font-body space-y-1">
            <p>Created: <span className="text-white">{tournament.created_at ? new Date(tournament.created_at).toLocaleString() : 'Recent'}</span></p>
            <p>Current Lifecycle: <span className="text-[#f5c518] font-bold">{tournament.status}</span></p>
          </div>
        </div>
      )}

      {/* CONFIRMATION & SUMMARY MODAL FOR TOURNAMENT CANCELLATION */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-6 max-w-lg w-full space-y-4 shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-center gap-3 text-[#f29a38]">
              <div className="w-10 h-10 rounded-none bg-[#f29a38]/10 border border-[#f29a38]/30 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5 text-[#f29a38]" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-sm sm:text-base uppercase text-white tracking-wide">
                  {cancelSummary ? 'Cancellation Summary' : 'Cancel Tournament Arena?'}
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">
                  {cancelSummary
                    ? 'Official settlement and wallet refund report'
                    : '100% Entry fee wallet refund will be issued'}
                </p>
              </div>
            </div>

            {/* Modal Body: Active Confirmation */}
            {!cancelSummary ? (
              <div className="space-y-3.5 text-xs font-body">
                <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1.5">
                  <div className="flex justify-between text-[#a3a3a3]">
                    <span>Tournament Arena:</span>
                    <strong className="text-white font-headline">{tournament.title}</strong>
                  </div>
                  <div className="flex justify-between text-[#a3a3a3]">
                    <span>Entry Fee / Slot:</span>
                    <strong className="text-emerald-400 font-mono">{feeDisplay}</strong>
                  </div>
                  <div className="flex justify-between text-[#a3a3a3]">
                    <span>Registered Squads:</span>
                    <strong className="text-white font-mono">{regTeams} squads</strong>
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
                    className="w-full min-h-[44px] bg-[#181818] border border-white/10 rounded-none px-3 py-2 text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f29a38]"
                  />
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    onClick={handleCloseCancelModal}
                    disabled={isCancelling}
                    className="flex-1 min-h-[44px] py-2.5 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Keep Tournament
                  </button>
                  <button
                    onClick={handleConfirmCancel}
                    disabled={isCancelling}
                    className="flex-1 min-h-[44px] py-2.5 bg-[#f29a38] hover:bg-[#f29a38]/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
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
                      <strong className="text-sm font-headline text-white">{cancelSummary.refunded_count ?? 0} squads</strong>
                    </div>
                    <div className="p-2.5 bg-[#141414] rounded-none border border-white/10">
                      <span className="text-[10px] text-[#a3a3a3] block uppercase font-label-bold">Total Wallet Disbursed</span>
                      <strong className="text-sm font-headline text-emerald-400">₹{cancelSummary.total_refund_amount ?? 0}</strong>
                    </div>
                  </div>
                  {Number(cancelSummary.skipped_count || 0) > 0 && (
                    <p className="text-[11px] text-[#a3a3a3] pt-1">
                      {cancelSummary.skipped_count} free or unverified registration(s) skipped without wallet charge.
                    </p>
                  )}
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    onClick={handleCloseCancelModal}
                    className="px-6 min-h-[44px] py-2 bg-[#f5c518] hover:bg-[#f5c518]/90 text-[#090909] font-headline font-extrabold rounded-none text-xs uppercase tracking-wider transition-all cursor-pointer shadow-sm"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  )
}

