import { useState, useEffect, useCallback } from 'react'
import {
  Users,
  X,
  RefreshCw,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import AuthAlert from '../common/AuthAlert'
import { useToast } from '../../contexts/ToastContext'
import PlayerDirectoryTable from './players/PlayerDirectoryTable'
import IdentityVerificationQueue from './players/IdentityVerificationQueue'
import TournamentEligibilityAuditor from './players/TournamentEligibilityAuditor'
import TeamsView from './TeamsView'

function resolvePlayerMetrics({
  userId = null,
  userRegs = [],
  profile = {},
  slotResults = [],
  scorecards = [],
  prizeCreditsByUser = {},
}) {
  const regIds = new Set(
    (Array.isArray(userRegs) ? userRegs : [])
      .map((reg) => (reg?.id ? String(reg.id) : null))
      .filter(Boolean)
  )

  const matchedSlotResults = (Array.isArray(slotResults) ? slotResults : []).filter(
    (sr) => sr?.registration_id && regIds.has(String(sr.registration_id))
  )

  const matchedVerifiedScorecards = (Array.isArray(scorecards) ? scorecards : []).filter((sc) => {
    if (String(sc?.verification_status || '').toUpperCase() !== 'VERIFIED') return false
    if (sc?.registration_id && regIds.has(String(sc.registration_id))) return true
    if (userId && sc?.submitted_by && String(sc.submitted_by) === String(userId)) return true
    return false
  })

  let kills = null
  if (matchedSlotResults.length > 0) {
    kills = matchedSlotResults.reduce((sum, sr) => sum + Number(sr.kills || 0), 0)
  } else if (matchedVerifiedScorecards.length > 0) {
    kills = matchedVerifiedScorecards.reduce((sum, sc) => sum + Number(sc.reported_kills || 0), 0)
  } else if (profile?.statistics && Number.isFinite(Number(profile.statistics.kills))) {
    kills = Number(profile.statistics.kills)
  }

  let wins = null
  if (matchedSlotResults.length > 0) {
    wins = matchedSlotResults.filter((sr) => Number(sr.placement) === 1).length
  } else if (profile?.wins !== undefined && profile?.wins !== null && Number.isFinite(Number(profile.wins))) {
    wins = Number(profile.wins)
  } else if (userRegs.length === 0) {
    wins = 0
  }

  const slotWinnings = matchedSlotResults.reduce((sum, sr) => sum + Number(sr.prize_winnings || 0), 0)
  const ledgerWinnings = userId && Number.isFinite(Number(prizeCreditsByUser[String(userId)]))
    ? Number(prizeCreditsByUser[String(userId)])
    : 0
  const numericEarnings = ledgerWinnings > 0 ? ledgerWinnings : slotWinnings
  const earnings = numericEarnings > 0
    ? `₹${numericEarnings.toLocaleString('en-IN')}`
    : profile?.earnings || '₹0'

  const matchesPlayed =
    profile?.matches_played !== undefined && profile?.matches_played !== null
      ? Number(profile.matches_played)
      : userRegs.length

  return { kills, wins, earnings, matchesPlayed }
}

export default function PlayerDirectoryView({ tournaments = [] }) {
  const { showSuccess, showError } = useToast()
  const [activePlayerTab, setActivePlayerTab] = useState('DIRECTORY') // 'DIRECTORY' | 'VERIFICATION_QUEUE' | 'TEAMS_ROSTER' | 'ELIGIBILITY_AUDITOR' | 'PLAYER_HISTORY'
  const [alert, setAlert] = useState(null)
  const [selectedUser, setSelectedUser] = useState(null)
  const [users, setUsers] = useState([])
  const [allRegistrations, setAllRegistrations] = useState([])
  const [loading, setLoading] = useState(true)
  const [updatingUserId, setUpdatingUserId] = useState(null)

  const fetchUsersAndHistory = useCallback(async () => {
    setLoading(true)
    try {
      if (isSupabaseConfigured) {
        const [
          { data: dbRoles },
          { data: dbProfiles },
          { data: dbRegs },
          { data: dbSlotResults },
          { data: dbScorecards },
          { data: dbPrizeCredits },
        ] = await Promise.all([
          supabase.from('user_roles').select('*'),
          supabase.from('profiles').select('*'),
          supabase.from('tournament_registrations').select('*').order('created_at', { ascending: false }),
          supabase.from('match_slot_results').select('tournament_id, registration_id, kills, placement, prize_winnings'),
          supabase.from('match_scorecards').select('tournament_id, submitted_by, registration_id, reported_kills, verification_status'),
          supabase.from('wallet_ledger').select('user_id, transaction_type, amount').eq('transaction_type', 'PRIZE_CREDIT'),
        ])

        const loadedRegs = dbRegs || []
        const slotResults = dbSlotResults || []
        const scorecards = dbScorecards || []
        const prizeCreditsByUser = {}
        ;(dbPrizeCredits || []).forEach((row) => {
          if (!row?.user_id) return
          const uid = String(row.user_id)
          prizeCreditsByUser[uid] = (prizeCreditsByUser[uid] || 0) + Number(row.amount || 0)
        })

        const profilesMap = {}
        if (dbProfiles) {
          dbProfiles.forEach((p) => {
            profilesMap[p.id] = p
          })
        }
        setAllRegistrations(loadedRegs)

        const mappedUsers = (dbRoles || []).map((r) => {
          const profile = profilesMap[r.user_id] || {}
          const userRegs = loadedRegs.filter(
            (reg) => (reg.email && r.email && reg.email.toLowerCase() === r.email.toLowerCase()) ||
              (reg.user_id && r.user_id && String(reg.user_id) === String(r.user_id))
          )
          const gameUid = profile.game_uid || r.free_fire_uid || userRegs[0]?.free_fire_uid || 'N/A'
          const verificationStatus = profile.verification_status || r.status || (userRegs.length > 0 ? 'Verified' : 'Pending')
          const groundedStats = resolvePlayerMetrics({
            userId: r.user_id,
            userRegs,
            profile,
            slotResults,
            scorecards,
            prizeCreditsByUser,
          })

          return {
            id: r.id || r.user_id,
            userId: r.user_id,
            email: r.email || '—',
            username: r.username || profile.username || r.email?.split('@')[0] || 'Esports Player',
            role: r.role || 'user',
            verificationStatus,
            game: profile.game || userRegs[0]?.game || 'Free Fire India',
            gameUid,
            matchesPlayed: groundedStats.matchesPlayed,
            wins: groundedStats.wins,
            kills: groundedStats.kills,
            earnings: groundedStats.earnings,
            createdAt: r.created_at ? new Date(r.created_at).toLocaleDateString() : 'Recent',
            registrationHistory: userRegs,
            sourceType: 'Registered Account',
          }
        })

        // Deduplicate and merge unlinked / guest tournament participants into master directory
        const existingUserKeys = new Set()
        mappedUsers.forEach((u) => {
          if (u.userId) existingUserKeys.add(String(u.userId))
          if (u.email && u.email !== '—') existingUserKeys.add(u.email.toLowerCase())
          if (u.gameUid && u.gameUid !== 'N/A') existingUserKeys.add(u.gameUid.toUpperCase())
        })

        const guestGroupsMap = new Map()
        loadedRegs.forEach((reg) => {
          const regEmail = (reg.email || '').toLowerCase()
          const regUid = (reg.free_fire_uid || reg.captain_uid || '').toUpperCase()
          const regUserId = reg.user_id ? String(reg.user_id) : null

          const isAlreadyAccount =
            (regUserId && existingUserKeys.has(regUserId)) ||
            (regEmail && existingUserKeys.has(regEmail)) ||
            (regUid && existingUserKeys.has(regUid))

          if (isAlreadyAccount) return

          const guestKey = regUserId || regEmail || regUid || `reg_${reg.id}`
          if (!guestGroupsMap.has(guestKey)) {
            guestGroupsMap.set(guestKey, [])
          }
          guestGroupsMap.get(guestKey).push(reg)
        })

        const unlinkedPlayers = Array.from(guestGroupsMap.values()).map((guestRegs) => {
          const primaryReg = guestRegs[0]
          const groundedStats = resolvePlayerMetrics({
            userId: primaryReg.user_id || null,
            userRegs: guestRegs,
            slotResults,
            scorecards,
            prizeCreditsByUser,
          })

          return {
            id: primaryReg.id || `reg_${primaryReg.created_at}`,
            userId: primaryReg.user_id || null,
            email: primaryReg.email || '—',
            username: primaryReg.captain_name || primaryReg.team_name || (primaryReg.email ? primaryReg.email.split('@')[0] : 'Participant'),
            role: 'user',
            verificationStatus: primaryReg.identity_status || (primaryReg.status === 'Approved' ? 'Verified' : 'Pending'),
            game: primaryReg.game || 'Free Fire India',
            gameUid: primaryReg.free_fire_uid || 'N/A',
            matchesPlayed: groundedStats.matchesPlayed,
            wins: groundedStats.wins,
            kills: groundedStats.kills,
            earnings: groundedStats.earnings,
            createdAt: primaryReg.created_at ? new Date(primaryReg.created_at).toLocaleDateString() : 'Recent',
            registrationHistory: guestRegs,
            sourceType: primaryReg.user_id ? 'Registered Account' : 'Tournament Participant',
          }
        })

        setUsers([...mappedUsers, ...unlinkedPlayers])
      } else {
        setUsers([])
        setAllRegistrations([])
      }
    } catch (err) {
      console.error('[Fetch Players Error]:', err)
      setUsers([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchUsersAndHistory()
      }
    })
    return () => {
      cancelled = true
    }
  }, [fetchUsersAndHistory])

  // Admin Verification Actions: Verify, Reject, Suspend
  const handleUpdateVerificationStatus = async (targetUserId, newStatus) => {
    if (updatingUserId) return
    setUpdatingUserId(targetUserId)

    try {
      if (isSupabaseConfigured) {
        await supabase
          .from('user_roles')
          .update({ status: newStatus })
          .eq('user_id', targetUserId)

        await supabase
          .from('profiles')
          .upsert({ id: targetUserId, verification_status: newStatus }, { onConflict: 'id' })
      }

      setUsers((prev) =>
        prev.map((u) => (u.userId === targetUserId || u.id === targetUserId ? { ...u, verificationStatus: newStatus } : u))
      )

      if (selectedUser && (selectedUser.userId === targetUserId || selectedUser.id === targetUserId)) {
        setSelectedUser((prev) => ({ ...prev, verificationStatus: newStatus }))
      }

      setAlert({ type: 'success', message: `Player verification status updated to "${newStatus}".` })
      showSuccess(`Player status updated to "${newStatus}".`, 'Verification Updated')
    } catch (err) {
      setAlert({ type: 'error', message: err.message || 'Failed to update player status.' })
      showError(err, 'Status Update Failed')
    } finally {
      setUpdatingUserId(null)
    }
  }

  return (
    <div className="space-y-6 antialiased font-mono">

      {/* 1. MODULE HEADER & SYNC */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-none bg-[#f5c518]/10 border border-[#f5c518]/30 text-[#f5c518] text-[10px] font-mono font-bold uppercase tracking-wider mb-1">
            <Users className="w-3.5 h-3.5" />
            <span>MJ ESPORTS V2</span>
          </div>
          <h2 className="font-headline text-xl sm:text-2xl font-black text-white uppercase tracking-tight">
            PLAYER IDENTITY & ROSTER OPERATIONS
          </h2>
        </div>

        <button
          onClick={fetchUsersAndHistory}
          className="px-4 py-2.5 min-h-[44px] bg-[#090909] hover:bg-[#181818] border border-white/10 hover:border-[#f5c518] text-[#f5c518] rounded-none text-xs font-bold transition-all flex items-center gap-2 uppercase shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Sync Database</span>
        </button>
      </div>

      {alert && <AuthAlert type={alert.type} message={alert.message} />}

      {/* 2. PLAYER IA NAVIGATION TABS */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-3 shadow-xl flex items-center gap-2 overflow-x-auto text-xs font-bold">
        {[
          { id: 'DIRECTORY', label: 'PLAYER DIRECTORY' },
          { id: 'VERIFICATION_QUEUE', label: 'IDENTITY VERIFICATION QUEUE' },
          { id: 'TEAMS_ROSTER', label: 'TEAMS & SQUAD ROSTER' },
          { id: 'ELIGIBILITY_AUDITOR', label: 'TOURNAMENT ELIGIBILITY' },
          { id: 'PLAYER_HISTORY', label: 'PLAYER HISTORY' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActivePlayerTab(tab.id)}
            className={`px-3.5 py-2 min-h-[44px] rounded-none transition-all whitespace-nowrap cursor-pointer ${activePlayerTab === tab.id
                ? 'bg-[#f5c518] text-[#090909] font-extrabold'
                : 'bg-[#090909] text-[#a3a3a3] hover:text-white border border-white/10'
              }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 3. VIEW SWITCHING */}
      {activePlayerTab === 'DIRECTORY' && (
        <PlayerDirectoryTable
          users={users}
          onSelectPlayer={(u) => setSelectedUser(u)}
          onUpdateVerificationStatus={handleUpdateVerificationStatus}
        />
      )}

      {activePlayerTab === 'VERIFICATION_QUEUE' && (
        <IdentityVerificationQueue
          users={users}
          onUpdateStatus={handleUpdateVerificationStatus}
          updatingUserId={updatingUserId}
        />
      )}

      {activePlayerTab === 'TEAMS_ROSTER' && (
        <TeamsView tournaments={tournaments} />
      )}

      {activePlayerTab === 'ELIGIBILITY_AUDITOR' && (
        <TournamentEligibilityAuditor
          users={users}
          tournaments={tournaments}
        />
      )}

      {activePlayerTab === 'PLAYER_HISTORY' && (
        <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4 shadow-xl font-mono text-xs">
          <h3 className="font-headline text-xs font-bold text-white uppercase border-b border-white/10 pb-2">
            MASTER PLAYER PARTICIPATION HISTORY
          </h3>
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {allRegistrations.length === 0 ? (
              <p className="text-[#a3a3a3] text-center p-4">No historical tournament registrations recorded.</p>
            ) : (
              allRegistrations.slice(0, 15).map((reg) => (
                <div key={reg.id} className="p-3 bg-[#090909] border border-white/10 rounded-none flex items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-white block">{reg.captain_name || reg.team_name || 'Player'}</span>
                    <span className="text-[10px] text-[#a3a3a3]">{reg.tournament_title || 'Tournament'} • UID: {reg.free_fire_uid || 'N/A'}</span>
                  </div>
                  <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] rounded-none uppercase font-bold">
                    {reg.status || 'Approved'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4. PLAYER PROFILE INSPECTOR DIALOG */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="bg-[#141414] border border-white/10 rounded-none max-w-xl w-full p-6 space-y-5 shadow-2xl relative font-mono text-xs">
            <button
              onClick={() => setSelectedUser(null)}
              className="absolute top-4 right-4 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-none bg-[#090909] border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 border-b border-white/10 pb-3">
              <div className="w-12 h-12 rounded-none bg-[#090909] border border-[#f5c518] flex items-center justify-center text-lg font-bold text-[#f5c518]">
                {(selectedUser.username || 'P')[0].toUpperCase()}
              </div>
              <div>
                <h3 className="font-headline text-base font-bold text-white uppercase">{selectedUser.username}</h3>
                <p className="text-xs text-[#a3a3a3]">{selectedUser.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-[#090909] border border-white/10 rounded-none space-y-1">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">VERIFIED GAME UID</span>
                <span className="font-bold text-emerald-400 text-sm">{selectedUser.gameUid || 'N/A'}</span>
              </div>
              <div className="p-3 bg-[#090909] border border-white/10 rounded-none space-y-1">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">VERIFICATION STATUS</span>
                <span className="font-bold text-[#f5c518] text-sm">{selectedUser.verificationStatus}</span>
              </div>
              <div className="p-3 bg-[#090909] border border-white/10 rounded-none space-y-1">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">VERIFIED KILLS</span>
                <span className="font-bold text-[#f29a38] text-sm">
                  {selectedUser.kills !== null && selectedUser.kills !== undefined ? selectedUser.kills : '—'}
                </span>
              </div>
              <div className="p-3 bg-[#090909] border border-white/10 rounded-none space-y-1">
                <span className="text-[9px] text-[#a3a3a3] uppercase block">MATCHES / WINS / PRIZE</span>
                <span className="font-bold text-white text-sm">
                  {selectedUser.matchesPlayed ?? 0} Matches &bull; {selectedUser.wins !== null && selectedUser.wins !== undefined ? selectedUser.wins : '—'} Wins &bull; {selectedUser.earnings || '₹0'}
                </span>
              </div>
            </div>

            <button
              onClick={() => setSelectedUser(null)}
              className="w-full min-h-[44px] py-2.5 bg-[#090909] hover:bg-[#181818] border border-white/10 text-white rounded-none text-xs font-bold uppercase transition-colors cursor-pointer"
            >
              CLOSE INSPECTOR
            </button>
          </div>
        </div>
      )}

    </div>
  )
}
