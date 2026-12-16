import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import {
  Shield,
  Plus,
  AlertCircle,
  RefreshCw,
  ArrowLeft,
  ChevronRight,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import {
  getMyTeamPortalData,
  respondTeamInvitation,
  cancelTeamInvitation,
  removeTeamMember,
  leavePlayerTeam,
  transferTeamOwnership,
  setTeamMemberRole,
  deletePlayerTeam,
} from '../services/teamService'

import TeamOverviewCard from '../components/team/TeamOverviewCard'
import TeamRosterList from '../components/team/TeamRosterList'
import TeamInvitationsTray from '../components/team/TeamInvitationsTray'
import CreateTeamModal from '../components/team/CreateTeamModal'
import TeamSettingsModal from '../components/team/TeamSettingsModal'
import TeamInviteModal from '../components/team/TeamInviteModal'
import PlayerHubNav from '../components/profile/PlayerHubNav'

/**
 * Player Team Management / Squad Portal Page (/profile/team).
 * Primary player dashboard for permanent Free Fire India squad management.
 * Consumes strictly teamService.js (authoritative N3.2 SECURITY DEFINER RPCs).
 */
export default function PlayerTeamPortalPage() {
  const { user, profile } = useAuth()
  const { showSuccess, showError } = useToast()

  // Primary Portal State
  const [selectedFormat, setSelectedFormat] = useState('squad')
  const [portalData, setPortalData] = useState({
    has_team: false,
    team: null,
    squad_team: null,
    duo_team: null,
    members: [],
    outgoing_invitations: [],
    incoming_invitations: [],
    is_captain: false,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [actionLoadingId, setActionLoadingId] = useState(null)
  const [globalError, setGlobalError] = useState(null)

  // Modals State
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isInviteOpen, setIsInviteOpen] = useState(false)

  // Generic Confirmation Modal State
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    isDanger: false,
    onConfirm: null,
  })

  const applyPortalResult = useCallback((res) => {
    if (res.success) {
      setLoadError(null)
      setPortalData({
        has_team: Boolean(res.has_team),
        team: res.team || null,
        squad_team: res.squad_team || null,
        duo_team: res.duo_team || null,
        members: Array.isArray(res.members) ? res.members : [],
        outgoing_invitations: Array.isArray(res.outgoing_invitations) ? res.outgoing_invitations : [],
        incoming_invitations: Array.isArray(res.incoming_invitations) ? res.incoming_invitations : [],
        is_captain: Boolean(res.is_captain),
      })
    } else {
      setLoadError(res.error || 'Unable to load squad portal data. Please try again.')
    }
  }, [])

  // Load canonical portal data from server
  const loadPortalData = useCallback(
    async (formatOverride = selectedFormat) => {
      try {
        const res = await getMyTeamPortalData(formatOverride)
        applyPortalResult(res)
      } catch (err) {
        console.error('[PlayerTeamPortalPage] loadPortalData exception:', err)
        setLoadError('Failed to load squad portal. Please check your connection and retry.')
      } finally {
        setIsLoading(false)
      }
    },
    [applyPortalResult, selectedFormat]
  )

  useEffect(() => {
    let isMounted = true

    async function initPortal() {
      setIsLoading(true)
      try {
        const res = await getMyTeamPortalData(selectedFormat)
        if (isMounted) applyPortalResult(res)
      } catch (err) {
        console.error('[PlayerTeamPortalPage] initPortal exception:', err)
        if (isMounted) {
          setLoadError('Failed to load squad portal. Please check your connection and retry.')
        }
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    initPortal()
    return () => {
      isMounted = false
    }
  }, [applyPortalResult, selectedFormat])

  useEffect(() => {
    if (!confirmModal.isOpen) return undefined

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }))
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [confirmModal.isOpen])

  // ==========================================================================
  // MUTATION HANDLERS (All strictly route through teamService.js)
  // ==========================================================================

  // 1. Team Created
  const handleTeamCreated = (res) => {
    const createdType = res?.team?.team_type === 'duo' ? 'duo' : res?.team?.team_type === 'squad' ? 'squad' : selectedFormat
    showSuccess(res?.message || `Free Fire ${createdType === 'duo' ? 'duo' : 'squad'} created successfully!`)
    if (createdType !== selectedFormat) {
      setSelectedFormat(createdType)
    } else {
      loadPortalData(createdType)
    }
  }

  // 2. Team Settings Updated
  const handleTeamUpdated = (res) => {
    showSuccess(res?.message || 'Squad settings updated successfully!')
    loadPortalData()
  }

  // 3. Member Invited
  const handleInviteDispatched = (res) => {
    showSuccess(res?.message || 'Squad invitation dispatched successfully!')
    loadPortalData()
  }

  // 4. Respond to Incoming Invitation (ACCEPT / REJECT)
  const handleRespondInvitation = async (invitationId, action) => {
    setActionLoadingId(invitationId)
    setGlobalError(null)
    try {
      const res = await respondTeamInvitation(invitationId, action)
      if (res.success) {
        showSuccess(
          action === 'ACCEPT' ? 'Joined squad successfully!' : 'Squad invitation declined.'
        )
        await loadPortalData()
      } else {
        showError(res.error || 'Failed to respond to invitation.')
        setGlobalError(res.error)
      }
    } catch (err) {
      showError(err.message || 'Error processing invitation.')
    } finally {
      setActionLoadingId(null)
    }
  }

  // 5. Cancel Outgoing Invitation
  const handleCancelInvitation = async (invitationId) => {
    setActionLoadingId(invitationId)
    setGlobalError(null)
    try {
      const res = await cancelTeamInvitation(invitationId)
      if (res.success) {
        showSuccess('Invitation cancelled.')
        await loadPortalData()
      } else {
        showError(res.error || 'Failed to cancel invitation.')
        setGlobalError(res.error)
      }
    } catch (err) {
      showError(err.message || 'Error cancelling invitation.')
    } finally {
      setActionLoadingId(null)
    }
  }

  // 6. Change Member Role (Member <-> Substitute)
  const handleRoleChange = async (targetUserId, newRole) => {
    if (!portalData.team?.id) return
    setActionLoadingId(targetUserId)
    setGlobalError(null)
    try {
      const res = await setTeamMemberRole({
        teamId: portalData.team.id,
        targetUserId,
        newRole,
      })
      if (res.success) {
        showSuccess(`Roster role updated to ${newRole}.`)
        await loadPortalData()
      } else {
        showError(res.error || 'Failed to update member role.')
        setGlobalError(res.error)
      }
    } catch (err) {
      showError(err.message || 'Error updating member role.')
    } finally {
      setActionLoadingId(null)
    }
  }

  // 7. Request Remove Member (with confirmation modal)
  const handleRequestRemoveMember = (member) => {
    setConfirmModal({
      isOpen: true,
      title: 'Remove Squad Member',
      message: `Are you sure you want to remove "${member.player_name}" from "${portalData.team?.name}"? They will lose tournament eligibility under this roster.`,
      confirmText: 'Remove Member',
      isDanger: true,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }))
        setActionLoadingId(member.user_id)
        setGlobalError(null)
        try {
          const res = await removeTeamMember({
            teamId: portalData.team.id,
            targetUserId: member.user_id,
          })
          if (res.success) {
            showSuccess(`Removed "${member.player_name}" from squad.`)
            await loadPortalData()
          } else {
            showError(res.error || 'Failed to remove member.')
            setGlobalError(res.error)
          }
        } catch (err) {
          showError(err.message || 'Error removing member.')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  // 8. Request Leave Team (with confirmation modal)
  const handleRequestLeaveTeam = () => {
    if (!portalData.team?.id) return
    setConfirmModal({
      isOpen: true,
      title: 'Leave Squad',
      message: `Are you sure you want to leave "${portalData.team.name}"? You will be removed from the active roster.`,
      confirmText: 'Leave Squad',
      isDanger: true,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }))
        setActionLoadingId('leave')
        setGlobalError(null)
        try {
          const res = await leavePlayerTeam(portalData.team.id)
          if (res.success) {
            showSuccess(`You have left "${portalData.team.name}".`)
            await loadPortalData()
          } else {
            showError(res.error || 'Failed to leave squad.')
            setGlobalError(res.error)
          }
        } catch (err) {
          showError(err.message || 'Error leaving squad.')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  // 9. Request Transfer Ownership (with confirmation modal)
  const handleRequestTransferOwnership = (member) => {
    if (!portalData.team?.id) return
    setConfirmModal({
      isOpen: true,
      title: 'Transfer Squad Captaincy',
      message: `Are you sure you want to transfer Captaincy of "${portalData.team.name}" to "${member.player_name}"? You will step down to Member. This action cannot be undone by yourself.`,
      confirmText: 'Transfer Captaincy',
      isDanger: false,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }))
        setActionLoadingId(member.user_id)
        setGlobalError(null)
        try {
          const res = await transferTeamOwnership({
            teamId: portalData.team.id,
            newCaptainUserId: member.user_id,
          })
          if (res.success) {
            showSuccess(`Captaincy transferred to ${member.player_name}.`)
            await loadPortalData()
          } else {
            showError(res.error || 'Failed to transfer captaincy.')
            setGlobalError(res.error)
          }
        } catch (err) {
          showError(err.message || 'Error transferring captaincy.')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  // 10. Request Delete Team (Captain only, with confirmation modal)
  const handleRequestDeleteTeam = () => {
    if (!portalData.team?.id) return
    const formatLabel = portalData.team.team_type === 'duo' ? 'Duo' : 'Squad'
    setConfirmModal({
      isOpen: true,
      title: `Delete ${formatLabel}`,
      message: `Are you sure you want to permanently delete "${portalData.team.name}"? All roster memberships and pending invitations for this ${formatLabel.toLowerCase()} will be removed. This action cannot be undone.`,
      confirmText: `Delete ${formatLabel}`,
      isDanger: true,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }))
        setActionLoadingId('delete-team')
        setGlobalError(null)
        try {
          const res = await deletePlayerTeam(portalData.team.id)
          if (res.success) {
            showSuccess(`"${portalData.team.name}" has been permanently deleted.`)
            await loadPortalData(selectedFormat)
          } else {
            showError(res.error || `Failed to delete ${formatLabel.toLowerCase()}.`)
            setGlobalError(res.error)
          }
        } catch (err) {
          showError(err.message || `Error deleting ${formatLabel.toLowerCase()}.`)
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  // ==========================================================================
  // RENDER: LOADING SKELETON
  // ==========================================================================
  if (isLoading) {
    return (
      <div className="bg-[#090909] text-white font-body min-h-screen pb-20 antialiased selection:bg-[#f5c518]/30 selection:text-white">
        <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-6 animate-pulse">
          {/* Breadcrumb Skeleton */}
          <div className="h-6 w-48 bg-[#181818] rounded-none" />

          {/* Hero Overview Skeleton */}
          <div className="h-44 sm:h-48 bg-[#141414] rounded-none border border-white/10" />

          {/* Roster Skeleton */}
          <div className="space-y-3">
            <div className="h-6 w-36 bg-[#181818] rounded-none" />
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-16 bg-[#181818] rounded-none border border-white/10" />
            ))}
          </div>
        </main>
      </div>
    )
  }

  const defaultUid = profile?.game_uid || user?.user_metadata?.game_uid || ''

  return (
    <div className="bg-[#090909] text-white font-body min-h-screen pb-20 antialiased selection:bg-[#f5c518]/30 selection:text-white">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-6 sm:space-y-7">
        {/* ==================================================================== */}
        {/* 1. BREADCRUMBS & SECTION TITLE                                       */}
        {/* ==================================================================== */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#A3A3A3]">
            <Link
              to="/profile"
              className="min-h-[44px] inline-flex items-center gap-1.5 hover:text-[#f5c518] transition-colors font-semibold uppercase tracking-wider"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Profile</span>
            </Link>
            <ChevronRight className="w-3 h-3 text-[#52525B]" />
            <span className="text-[#f5c518] font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.06em] text-sm">
              Squad Management
            </span>
          </nav>

          <button
            type="button"
            onClick={() => loadPortalData(selectedFormat)}
            aria-label="Refresh squad data"
            className="min-h-[44px] px-3.5 py-2 rounded-none bg-[#141414] border border-white/15 text-[#D4D4D8] hover:text-white hover:border-[#f5c518]/50 text-xs font-headline font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#f5c518]" />
            <span>Refresh</span>
          </button>
        </div>

        <PlayerHubNav />

        {/* ==================================================================== */}
        {/* 1.5 FORMAT SWITCHER BAR (SQUAD vs DUO)                               */}
        {/* ==================================================================== */}
        <section
          aria-label="Team Format Switcher"
          className="bg-[#141414] border border-white/10 rounded-none p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="grid grid-cols-2 gap-2 flex-1 sm:max-w-md" role="tablist" aria-label="Manage Squad or Duo">
            {[
              { id: 'squad', label: 'SQUAD', subtitle: '6 Slots • 4+2', teamObj: portalData.squad_team },
              { id: 'duo', label: 'DUO', subtitle: '3 Slots • 2+1', teamObj: portalData.duo_team },
            ].map((tab) => {
              const isSelected = selectedFormat === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedFormat(tab.id)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-none border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-[#f5c518]/15 border-[#f5c518] text-white'
                      : 'bg-[#181818] border-white/10 text-[#A3A3A3] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <div>
                    <div className="font-headline font-black text-xs uppercase tracking-wider">
                      {tab.label}
                    </div>
                    <div className="text-[10px] font-mono text-[#A3A3A3]">{tab.subtitle}</div>
                  </div>
                  <span
                    className={`text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded-none border ${
                      tab.teamObj
                        ? 'bg-[#10B981]/10 border-[#10B981]/30 text-[#10B981]'
                        : 'bg-[#090909] border-white/10 text-[#71717A]'
                    }`}
                  >
                    {tab.teamObj ? 'ACTIVE' : 'NONE'}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="px-2 text-[11px] font-mono text-[#A3A3A3]">
            Manage up to <span className="text-[#f5c518] font-bold">1 Squad</span> &amp;{' '}
            <span className="text-[#f5c518] font-bold">1 Duo</span> simultaneously
          </div>
        </section>

        {/* ==================================================================== */}
        {/* 2. ERROR BANNERS                                                     */}
        {/* ==================================================================== */}
        {loadError && (
          <div
            role="alert"
            className="p-4 rounded-none bg-[#EF4444]/10 border border-[#EF4444]/40 text-red-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold text-white block">Connection Notice</strong>
                <span>{loadError}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => loadPortalData(selectedFormat)}
              className="min-h-[44px] px-4 py-2 bg-[#EF4444] hover:bg-[#dc2626] text-white rounded-none text-xs font-headline font-bold uppercase transition-colors shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {globalError && (
          <div
            role="alert"
            className="p-3.5 rounded-none bg-[#EF4444]/10 border border-[#EF4444]/40 text-red-200 text-xs flex items-center justify-between gap-3 animate-fadeIn"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0" />
              <span className="break-words">{globalError}</span>
            </div>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              aria-label="Dismiss error"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#EF4444] hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ==================================================================== */}
        {/* 3. CONDITIONAL STATE: NO ACTIVE SQUAD VS ACTIVE SQUAD                */}
        {/* ==================================================================== */}
        {!portalData.has_team ? (
          /* ------------------------------------------------------------------ */
          /* 3A. EMPTY STATE: NO SQUAD                                          */
          /* ------------------------------------------------------------------ */
          <div className="space-y-8">
            <section
              aria-label="No Squad State"
              className="relative rounded-none bg-[#141414] border border-white/10 border-t-2 border-t-[#f5c518] p-6 sm:p-10 text-center space-y-5 overflow-hidden"
            >
              <div
                className="absolute inset-0 pointer-events-none opacity-15"
                style={{
                  backgroundImage: 'radial-gradient(#f5c518 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
              />

              <div className="relative z-10 max-w-md mx-auto space-y-4">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-none bg-[#181818] border-2 border-[#f5c518]/50 flex items-center justify-center mx-auto text-[#f5c518]">
                  <Shield className="w-8 h-8 sm:w-10 sm:h-10" />
                </div>

                <div className="space-y-1.5">
                  <h1 className="text-xl sm:text-2xl md:text-3xl font-['Barlow_Condensed',sans-serif] font-black uppercase text-white tracking-[0.04em]">
                    {selectedFormat === 'duo'
                      ? 'You Are Not Part of a Duo Yet'
                      : 'You Are Not Part of a Squad Yet'}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#A3A3A3] font-body leading-relaxed">
                    {selectedFormat === 'duo'
                      ? 'Create a permanent Free Fire India Duo (2 starters + 1 substitute) to compete in Duo events alongside your Squad.'
                      : !defaultUid
                      ? 'Create a permanent Free Fire India squad or link your 10-digit UID first so captains can invite you to an active roster.'
                      : 'Form a permanent Free Fire India squad (4 starters + 2 substitutes) to compete in Squad events, recruit teammates, and manage tournament line-ups together.'}
                  </p>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(true)}
                    className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-none bg-[#f5c518] text-[#090909] hover:bg-[#ffdc4b] text-xs font-headline font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      {selectedFormat === 'duo' ? 'Create Free Fire Duo' : 'Create Free Fire Squad'}
                    </span>
                  </button>
                  {!defaultUid ? (
                    <Link
                      to="/profile/edit"
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-none bg-[#181818] border border-white/15 hover:border-[#f5c518]/50 text-white text-xs font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>Link Free Fire UID</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  ) : (
                    <Link
                      to="/tournaments"
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-none bg-[#181818] border border-white/15 hover:border-[#f5c518]/50 text-white text-xs font-headline font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>Browse Tournaments</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            </section>

            {/* Incoming invitations tray (players without teams can still have invites) */}
            <TeamInvitationsTray
              incomingInvitations={portalData.incoming_invitations}
              outgoingInvitations={[]}
              isCaptain={false}
              hasTeam={false}
              onRespond={handleRespondInvitation}
              onCancel={handleCancelInvitation}
              actionLoadingId={actionLoadingId}
            />
          </div>
        ) : (
          /* ------------------------------------------------------------------ */
          /* 3B. ACTIVE SQUAD PORTAL DASHBOARD                                  */
          /* ------------------------------------------------------------------ */
          <div className="space-y-6 sm:space-y-8">
            {/* 1. Squad Hero Overview */}
            <TeamOverviewCard
              team={portalData.team}
              membersCount={portalData.members.length}
              isCaptain={portalData.is_captain}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenInvite={() => setIsInviteOpen(true)}
              onLeaveTeam={handleRequestLeaveTeam}
              onDeleteTeam={handleRequestDeleteTeam}
            />

            {/* 2. Squad Roster */}
            <TeamRosterList
              members={portalData.members}
              maxMembers={
                portalData.team.max_members || (portalData.team.team_type === 'duo' ? 3 : 6)
              }
              teamType={portalData.team.team_type || 'squad'}
              isCaptain={portalData.is_captain}
              currentUserId={user?.id}
              onRoleChange={handleRoleChange}
              onRequestRemove={handleRequestRemoveMember}
              onRequestTransfer={handleRequestTransferOwnership}
              actionLoadingId={actionLoadingId}
            />

            {/* 3. Invitations Tray */}
            <TeamInvitationsTray
              incomingInvitations={portalData.incoming_invitations}
              outgoingInvitations={portalData.outgoing_invitations}
              isCaptain={portalData.is_captain}
              hasTeam={true}
              onRespond={handleRespondInvitation}
              onCancel={handleCancelInvitation}
              actionLoadingId={actionLoadingId}
            />
          </div>
        )}

        {/* ==================================================================== */}
        {/* MODALS                                                               */}
        {/* ==================================================================== */}

        {/* Create Squad Modal */}
        <CreateTeamModal
          isOpen={isCreateOpen}
          onClose={() => setIsCreateOpen(false)}
          onSuccess={handleTeamCreated}
          defaultGameUid={defaultUid}
          defaultTeamType={selectedFormat}
        />

        {/* Squad Settings Modal */}
        <TeamSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          team={portalData.team}
          onSuccess={handleTeamUpdated}
        />

        {/* Invite Player Modal */}
        <TeamInviteModal
          isOpen={isInviteOpen}
          onClose={() => setIsInviteOpen(false)}
          teamId={portalData.team?.id}
          teamType={portalData.team?.team_type || selectedFormat}
          members={portalData.members}
          onSuccess={handleInviteDispatched}
        />

        {/* Destructive / Action Confirmation Dialog */}
        {confirmModal.isOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
            onClick={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
          >
            <div
              className={`relative w-full max-w-md bg-[#141414] border border-white/15 border-t-2 rounded-none p-5 sm:p-6 space-y-4 shadow-2xl ${
                confirmModal.isDanger ? 'border-t-[#EF4444]' : 'border-t-[#f5c518]'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-none flex items-center justify-center shrink-0 ${
                    confirmModal.isDanger
                      ? 'bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#EF4444]'
                      : 'bg-[#f5c518]/10 border border-[#f5c518]/30 text-[#f5c518]'
                  }`}
                >
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3
                    id="confirm-modal-title"
                    className="font-['Barlow_Condensed',sans-serif] font-black uppercase tracking-[0.04em] text-white text-lg"
                  >
                    {confirmModal.title}
                  </h3>
                  <p className="text-xs text-[#A3A3A3] font-body leading-relaxed">{confirmModal.message}</p>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-none bg-[#181818] border border-white/15 text-[#D4D4D8] hover:text-white hover:bg-white/10 text-xs font-headline font-semibold uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmModal.onConfirm}
                  className={`w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-none text-xs font-headline font-black uppercase transition-all shadow-sm cursor-pointer ${
                    confirmModal.isDanger
                      ? 'bg-[#EF4444] hover:bg-[#dc2626] text-white'
                      : 'bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909]'
                  }`}
                >
                  {confirmModal.confirmText}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
