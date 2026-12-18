import { useState, useEffect, useMemo, useCallback } from 'react'
import { MiniMJLoader } from '../AuthLoader'
import {
  ClipboardList,
  CheckCircle2,
  Search,
  ShieldCheck,
  Eye,
  X,
  Download,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  ZoomIn,
  Copy,
  Check,
  FileImage,
  FileText,
  Shield
} from 'lucide-react'
import { supabase, isSupabaseConfigured, PROFILE_PROOFS_BUCKET } from '../../lib/supabase'
import { useToast } from '../../contexts/ToastContext'
import { reviewPlayerProof } from '../../services/playerEvidenceService'
import { exportRegistrationsPdf } from '../../utils/exportRegistrationsPdf'

export default function RegistrationQueueView({ tournaments = [] }) {
  const { showSuccess, showError, showInfo } = useToast()
  const [activeQueueTab, setActiveQueueTab] = useState('ALL') // 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTournamentFilter, setSelectedTournamentFilter] = useState('ALL')
  const [selectedDetail, setSelectedDetail] = useState(null)
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [liveRegistrations, setLiveRegistrations] = useState([])
  const [loading, setLoading] = useState(true)
  const [isSubmittingReview, setIsSubmittingReview] = useState(false)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [copiedUid, setCopiedUid] = useState(false)

  // Evidence state for currently selected drawer registration
  const [proofEvidence, setProofEvidence] = useState(null)
  const [loadingProof, setLoadingProof] = useState(false)
  const [proofImageError, setProofImageError] = useState(false)
  const [isScreenshotModalOpen, setIsScreenshotModalOpen] = useState(false)

  // Predefined standard rejection reasons for quick admin selection
  const STANDARD_REJECTION_REASONS = [
    'Character UID is cut off or unreadable in the screenshot.',
    'In-Game Name (IGN) does not match the registered Free Fire IGN.',
    'Screenshot is cropped; full profile header is not visible.',
    'Image resolution is too low or blurred to confirm player identity.',
    'Evidence appears edited, outdated, or from a different account.',
  ]

  // Fetch registrations from Supabase
  const fetchRegistrations = useCallback(async () => {
    setLoading(true)
    try {
      if (isSupabaseConfigured) {
        const { data, error } = await supabase
          .from('tournament_registrations')
          .select('*')
          .order('created_at', { ascending: false })

        if (error) {
          console.warn('[Supabase Registrations Fetch Warning]:', error.message)
          setLiveRegistrations([])
        } else if (data && data.length > 0) {
          const mapped = data.map((r) => {
            const tourn = tournaments.find((t) => String(t.id) === String(r.tournament_id))
            const entryFeeStr = String(tourn?.entryFee || tourn?.entry_fee || r.entry_fee || 'Free').trim()
            const isFree =
              entryFeeStr.toLowerCase() === 'free' ||
              entryFeeStr === '₹0' ||
              entryFeeStr === '0' ||
              !parseFloat(entryFeeStr.replace(/[^0-9.]/g, ''))

            return {
              id: r.id,
              userId: r.user_id || r.userId,
              tournamentId: r.tournament_id,
              tournamentTitle: r.tournament_title || tourn?.title || 'Esports Championship',
              tournamentGame: tourn?.game || 'Free Fire India',
              teamName: r.team_name,
              name: r.team_name,
              captainName: r.captain_name || r.captain || r.name,
              captain: r.captain_name || r.captain || r.name,
              fullName: r.full_name || r.team_name || r.captain_name,
              email: r.email,
              freeFireUid: r.free_fire_uid || r.in_game_uid || r.captain_uid || 'N/A',
              whatsappNumber: r.whatsapp_number || r.phone || 'N/A',
              format: r.format || r.mode || 'Squad',
              teammates: r.teammates || [],
              teammateUids: r.teammate_uids || [],
              teammateIgns: r.teammate_igns || [],
              entryFee: entryFeeStr,
              isFreeTournament: isFree,
              paymentStatus: r.payment_status || (r.status === 'Approved' ? 'Paid' : 'Pending'),
              status: r.status || 'Approved',
              identityStatus: r.identity_status || (r.status === 'Approved' ? 'VERIFIED' : 'PENDING'),
              createdAt: r.created_at || r.registered_at,
              registeredAt: r.registered_at || r.created_at ? new Date(r.registered_at || r.created_at).toLocaleDateString() : 'Today',
              referenceId: r.reference_id || `REG-${String(r.id || '').substring(0, 6).toUpperCase() || '7741'}`,
            }
          })
          setLiveRegistrations(mapped)
        } else {
          setLiveRegistrations([])
        }
      } else {
        setLiveRegistrations([])
      }
    } catch (err) {
      console.error('[Fetch Registrations Error]:', err)
      setLiveRegistrations([])
    } finally {
      setLoading(false)
    }
  }, [tournaments])

  useEffect(() => {
    let isMounted = true
    Promise.resolve().then(() => {
      if (isMounted) fetchRegistrations()
    })
    return () => {
      isMounted = false
    }
  }, [fetchRegistrations])

  // Load player proof evidence when selectedDetail changes
  useEffect(() => {
    let isMounted = true

    if (!selectedDetail) {
      Promise.resolve().then(() => {
        if (isMounted) {
          setProofEvidence(null)
          setProofImageError(false)
        }
      })
      return () => {
        isMounted = false
      }
    }

    const loadEvidenceForRegistration = async () => {
      setLoadingProof(true)
      setProofImageError(false)
      try {
        if (isSupabaseConfigured) {
          let query = supabase
            .from('player_identity_evidence')
            .select('*')
            .order('created_at', { ascending: false })

          if (selectedDetail.userId && !selectedDetail.userId.startsWith('guest-')) {
            query = query.eq('user_id', selectedDetail.userId)
          } else if (selectedDetail.freeFireUid && selectedDetail.freeFireUid !== 'N/A') {
            query = query.eq('game_uid', selectedDetail.freeFireUid)
          }

          const { data, error } = await query.limit(1).maybeSingle()

          if (!error && data) {
            let signedUrl = null
            if (data.storage_path) {
              const { data: signData } = await supabase.storage
                .from(PROFILE_PROOFS_BUCKET)
                .createSignedUrl(data.storage_path, 3600)
              signedUrl = signData?.signedUrl || null
            }

            if (isMounted) {
              setProofEvidence({
                ...data,
                signedUrl,
                unavailableReason: signedUrl ? null : 'Signed screenshot URL could not be generated from storage.',
              })
              setLoadingProof(false)
              return
            }
          }
        }

        if (isMounted) {
          setProofEvidence({
            id: null,
            user_id: selectedDetail.userId || null,
            game: 'Free Fire India',
            game_uid: selectedDetail.freeFireUid || '—',
            canonical_ign: selectedDetail.captainName || '—',
            status: selectedDetail.identityStatus || 'PENDING',
            signedUrl: null,
            storage_path: null,
            created_at: selectedDetail.createdAt || null,
            unavailableReason: 'No screenshot proof uploaded in storage for this player.',
          })
          setLoadingProof(false)
        }
      } catch (err) {
        console.warn('[Fetch Evidence Notice]:', err)
        if (isMounted) {
          setProofEvidence({
            id: null,
            user_id: selectedDetail.userId || null,
            game_uid: selectedDetail.freeFireUid || '—',
            canonical_ign: selectedDetail.captainName || '—',
            status: selectedDetail.identityStatus || 'PENDING',
            signedUrl: null,
            unavailableReason: 'Unable to load proof screenshot from storage.',
          })
          setLoadingProof(false)
        }
      }
    }

    Promise.resolve().then(() => {
      if (isMounted) loadEvidenceForRegistration()
    })

    return () => {
      isMounted = false
    }
  }, [selectedDetail])

  const counts = useMemo(() => {
    return {
      ALL: liveRegistrations.length,
      PENDING: liveRegistrations.filter((r) => r.status === 'Pending' || (!r.isFreeTournament && r.paymentStatus === 'Pending')).length,
      APPROVED: liveRegistrations.filter((r) => r.status === 'Approved' || r.status === 'Confirmed').length,
      REJECTED: liveRegistrations.filter((r) => r.status === 'Rejected' || r.identityStatus === 'REJECTED').length,
    }
  }, [liveRegistrations])

  // Direct Admin Action: Verify Identity
  const handleVerifyIdentity = async () => {
    if (!selectedDetail || isSubmittingReview) return
    setIsSubmittingReview(true)
    try {
      if (proofEvidence?.id) {
        await reviewPlayerProof(proofEvidence.id, 'VERIFIED')
      }

      setProofEvidence((prev) => (prev ? { ...prev, status: 'VERIFIED', rejection_reason: null } : null))
      setLiveRegistrations((prev) =>
        prev.map((r) =>
          r.id === selectedDetail.id
            ? { ...r, identityStatus: 'VERIFIED', status: 'Approved' }
            : r
        )
      )
      setSelectedDetail((prev) =>
        prev ? { ...prev, identityStatus: 'VERIFIED', status: 'Approved' } : null
      )

      showSuccess(`Player "${selectedDetail.captainName}" identity verified.`, 'Identity Verified')
    } catch (err) {
      console.error('[Verify Identity Error]:', err)
      showError(err, 'Verification Error')
    } finally {
      setIsSubmittingReview(false)
    }
  }

  // Direct Admin Action: Reject Registration & Evidence
  const handleConfirmRejection = async (reason) => {
    if (!selectedDetail || isSubmittingReview) return
    const finalReason = String(reason || rejectionReason || 'Identity proof does not match registration credentials.').trim()

    setIsSubmittingReview(true)
    try {
      // 1. Authoritative Single Unified Rejection RPC on Database
      if (isSupabaseConfigured && selectedDetail.id) {
        const { data, error: rpcErr } = await supabase.rpc('reject_tournament_registration', {
          p_registration_id: selectedDetail.id,
          p_reason: finalReason,
        })

        if (rpcErr) {
          throw new Error(rpcErr.message || 'Failed to execute registration rejection.')
        }

        if (data && data.success === false) {
          throw new Error(data.message || 'Registration rejection rejected by server.')
        }
      }

      // 2. Synchronize Local State
      setProofEvidence((prev) => (prev ? { ...prev, status: 'REJECTED', rejection_reason: finalReason } : null))
      setLiveRegistrations((prev) =>
        prev.map((r) =>
          r.id === selectedDetail.id
            ? { ...r, identityStatus: 'REJECTED', status: 'Rejected' }
            : r
        )
      )
      setSelectedDetail((prev) =>
        prev ? { ...prev, identityStatus: 'REJECTED', status: 'Rejected' } : null
      )

      showSuccess(`Registration rejected and slot released: ${finalReason}`, 'Slot Released')
      setRejectTarget(null)
      setRejectionReason('')
    } catch (err) {
      console.error('[Reject Identity Error]:', err)
      showError(err?.message || err, 'Rejection Error')
    } finally {
      setIsSubmittingReview(false)
    }
  }

  const handleCopyUid = (uid) => {
    if (!uid) return
    navigator.clipboard?.writeText(uid)
    setCopiedUid(true)
    setTimeout(() => setCopiedUid(false), 2000)
    showInfo(`Copied Free Fire UID: ${uid}`, 'Copied')
  }

  const exportCSV = () => {
    if (liveRegistrations.length === 0) return
    const headers = ['Ref ID', 'Tournament', 'Team Name', 'Captain / IGN', 'Email', 'In-Game UID', 'Identity Status', 'Status', 'Registered At']
    const rows = liveRegistrations.map((r) => [
      r.referenceId,
      `"${r.tournamentTitle}"`,
      `"${r.teamName}"`,
      `"${r.captainName}"`,
      r.email,
      r.freeFireUid,
      r.identityStatus || 'PENDING',
      r.status,
      r.registeredAt,
    ])
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `mj_esports_registrations_${Date.now()}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // Filter Queue Logic
  const filteredRegistrations = useMemo(() => {
    return liveRegistrations.filter((r) => {
      const matchesSearch =
        !searchQuery.trim() ||
        r.teamName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.captainName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.freeFireUid?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.referenceId?.toLowerCase().includes(searchQuery.toLowerCase())

      const matchesTourn =
        selectedTournamentFilter === 'ALL' || String(r.tournamentId) === String(selectedTournamentFilter)

      const isApproved = r.status === 'Approved' || r.status === 'Confirmed'
      const isPending = r.status === 'Pending' || (!r.isFreeTournament && r.paymentStatus === 'Pending')
      const isRejected = r.status === 'Rejected' || r.identityStatus === 'REJECTED'

      const matchesTab =
        activeQueueTab === 'ALL' ||
        (activeQueueTab === 'PENDING' && isPending) ||
        (activeQueueTab === 'APPROVED' && isApproved) ||
        (activeQueueTab === 'REJECTED' && isRejected)

      return matchesSearch && matchesTourn && matchesTab
    })
  }, [liveRegistrations, searchQuery, selectedTournamentFilter, activeQueueTab])

  const handleExportPdf = async () => {
    if (isExportingPdf || filteredRegistrations.length === 0) return

    const selectedTournament =
      selectedTournamentFilter === 'ALL'
        ? null
        : tournaments.find((t) => String(t.id) === String(selectedTournamentFilter))

    const tournamentTitle =
      selectedTournament?.title ||
      (selectedTournamentFilter === 'ALL'
        ? 'All Tournaments'
        : filteredRegistrations[0]?.tournamentTitle || 'Tournament')

    setIsExportingPdf(true)
    showInfo(
      `Generating PDF for ${filteredRegistrations.length} registration${filteredRegistrations.length === 1 ? '' : 's'}...`,
      'Exporting PDF'
    )

    try {
      const { fileName, count } = await exportRegistrationsPdf({
        registrations: filteredRegistrations,
        tournamentTitle,
        supabase,
        isSupabaseConfigured,
        bucketName: PROFILE_PROOFS_BUCKET,
      })
      showSuccess(`Downloaded ${fileName} (${count} player${count === 1 ? '' : 's'}).`, 'PDF Exported')
    } catch (err) {
      console.error('[Export PDF Error]:', err)
      showError(err?.message || 'Failed to generate registrations PDF.', 'Export Failed')
    } finally {
      setIsExportingPdf(false)
    }
  }

  // Is the selected detail for a free tournament?
  const isFreeTournament = useMemo(() => {
    if (!selectedDetail) return false
    return Boolean(selectedDetail.isFreeTournament)
  }, [selectedDetail])

  return (
    <div className="space-y-5 font-body antialiased">

      {/* 1. QUEUE HEADER & ROSTER EXPORT */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-4 sm:p-5 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-lg sm:text-xl font-extrabold text-white uppercase tracking-tight flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-[#f5c518]" />
            <span>Registration Queue Moderation</span>
          </h2>
          <p className="text-xs text-[#a3a3a3] font-body mt-0.5">
            Review incoming squad registrations, inspect Free Fire profile screenshot evidence, and verify player identity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchRegistrations}
            disabled={loading}
            className="p-2 bg-[#181818] hover:bg-white/10 border border-white/10 text-[#a3a3a3] hover:text-[#f5c518] rounded-none transition-all cursor-pointer disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
            title="Sync Queue"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={exportCSV}
            disabled={liveRegistrations.length === 0}
            className="min-h-[44px] px-3.5 py-2 bg-[#181818] hover:bg-white/10 border border-white/10 hover:border-[#f5c518]/40 text-white rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#f5c518]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={handleExportPdf}
            disabled={filteredRegistrations.length === 0 || isExportingPdf}
            className="min-h-[44px] px-3.5 py-2 bg-[#f5c518] hover:bg-[#eab308] text-[#090909] border border-[#f5c518] rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isExportingPdf ? (
              <>
                <MiniMJLoader size="sm" variant="dark" />
                <span>Exporting...</span>
              </>
            ) : (
              <>
                <FileText className="w-3.5 h-3.5" />
                <span>Export PDF</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. FILTER TABS WITH REAL LIVE COUNTS */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 border-b border-white/10 pb-2 overflow-x-auto text-xs font-headline font-bold">
          {[
            { id: 'ALL', label: 'All Registrations', count: counts.ALL },
            { id: 'PENDING', label: 'Pending Review', count: counts.PENDING },
            { id: 'APPROVED', label: 'Approved & Verified', count: counts.APPROVED },
            { id: 'REJECTED', label: 'Rejected', count: counts.REJECTED },
          ].map((tab) => (
            <button
              key={`q-tab-${tab.id}`}
              onClick={() => setActiveQueueTab(tab.id)}
              className={`min-h-[44px] px-3.5 py-2 rounded-none text-xs uppercase transition-all whitespace-nowrap cursor-pointer flex items-center gap-2 ${activeQueueTab === tab.id
                ? 'bg-[#f5c518] text-[#090909] font-extrabold shadow-sm'
                : 'text-[#a3a3a3] hover:text-white bg-[#141414] hover:bg-[#181818] border border-white/10'
                }`}
            >
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.2 rounded-none text-[10px] font-mono ${activeQueueTab === tab.id ? 'bg-[#090909]/20 text-[#090909]' : 'bg-[#181818] text-white'
                }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search & Tournament Selector Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#141414] border border-white/10 rounded-none p-3 shadow-xl">
          <div className="relative">
            <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team name, captain, UID, or email..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[#181818] border border-white/10 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f5c518]"
            />
          </div>

          <div>
            <select
              value={selectedTournamentFilter}
              onChange={(e) => setSelectedTournamentFilter(e.target.value)}
              className="w-full min-h-[44px] p-2 bg-[#181818] border border-white/10 rounded-none text-xs text-white focus:outline-none focus:border-[#f5c518] font-headline font-bold cursor-pointer"
            >
              <option value="ALL">All Tournaments</option>
              {tournaments.map((t) => (
                <option key={`q-tourn-${t.id}`} value={t.id}>{t.title}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 3. REGISTRATIONS TABLE (DESKTOP >= 1024px) */}
      <div className="bg-[#141414] border border-white/10 rounded-none overflow-hidden shadow-xl">
        {loading ? (
          <div className="p-12 text-center text-[#a3a3a3] space-y-2">
            <MiniMJLoader size="lg" variant="amber" className="mx-auto" label="Synchronizing queue" />
            <span className="text-xs">Synchronizing queue...</span>
          </div>
        ) : filteredRegistrations.length === 0 ? (
          <div className="p-12 text-center text-[#a3a3a3] font-body space-y-2">
            <ClipboardList className="w-8 h-8 text-[#a3a3a3] mx-auto opacity-40" />
            <p className="text-sm font-bold text-white font-headline uppercase">No Registrations Found</p>
            <p className="text-xs text-[#a3a3a3]">No squad registrations match the current filter parameters.</p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden lg:block overflow-x-auto w-full">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#181818] border-b border-white/10 text-[#a3a3a3] text-[10px] font-headline uppercase font-bold tracking-wider">
                    <th className="py-3 px-4">Ref ID</th>
                    <th className="py-3 px-4">Tournament</th>
                    <th className="py-3 px-4">Player / IGN</th>
                    <th className="py-3 px-4">Free Fire UID</th>
                    <th className="py-3 px-4">Identity Proof</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right pr-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredRegistrations.map((r) => {
                    const isPending = r.status === 'Pending' || (!r.isFreeTournament && r.paymentStatus === 'Pending')
                    const isApproved = r.status === 'Approved' || r.status === 'Confirmed'

                    return (
                      <tr key={`q-row-${r.id}`} className="hover:bg-[#181818]/80 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-[#f5c518]">{r.referenceId}</td>
                        <td className="py-3 px-4 font-headline font-bold text-white max-w-[200px] truncate" title={r.tournamentTitle}>
                          {r.tournamentTitle}
                        </td>
                        <td className="py-3 px-4 font-headline font-bold text-white">
                          <div className="flex flex-col">
                            <span>{r.captainName}</span>
                            <span className="text-[10px] text-[#a3a3a3] font-normal">{r.teamName}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#f5c518] font-bold">{r.freeFireUid}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded-none text-[9px] font-mono font-bold uppercase border inline-flex items-center gap-1 ${r.identityStatus === 'VERIFIED'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40'
                            : r.identityStatus === 'REJECTED'
                              ? 'bg-red-950/40 text-red-400 border-red-800'
                              : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
                            }`}>
                            <Shield className="w-2.5 h-2.5" />
                            {r.identityStatus === 'VERIFIED' ? 'VERIFIED' : r.identityStatus === 'REJECTED' ? 'REJECTED' : 'RECORDED'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-0.5 rounded-none text-[9px] font-headline font-bold uppercase border ${isApproved
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40'
                            : isPending
                              ? 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/40'
                              : 'bg-red-950/40 text-red-400 border-red-800'
                            }`}>
                            {r.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right pr-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setSelectedDetail(r)}
                              className="px-3 py-1 bg-[#181818] hover:bg-white/10 text-[#f5c518] border border-white/10 hover:border-[#f5c518]/40 rounded-none text-[10px] font-headline font-bold uppercase transition-colors cursor-pointer flex items-center gap-1"
                              title="Inspect Registration Details & Identity Proof"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Inspect</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards (< 1024px) */}
            <div className="lg:hidden divide-y divide-white/10">
              {filteredRegistrations.map((r) => {
                const isPending = r.status === 'Pending' || (!r.isFreeTournament && r.paymentStatus === 'Pending')
                const isApproved = r.status === 'Approved' || r.status === 'Confirmed'

                return (
                  <div key={`m-q-${r.id}`} className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[#f5c518] font-bold">{r.referenceId}</span>
                      <div className="flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-none text-[9px] font-mono font-bold uppercase border ${r.identityStatus === 'VERIFIED'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40'
                          : r.identityStatus === 'REJECTED'
                            ? 'bg-red-950 text-red-400 border-red-800'
                            : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
                          }`}>
                          ID: {r.identityStatus === 'VERIFIED' ? 'VERIFIED' : r.identityStatus === 'REJECTED' ? 'REJECTED' : 'RECORDED'}
                        </span>
                        <span className={`px-2 py-0.5 rounded-none text-[9px] font-headline font-bold uppercase border ${isApproved
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40'
                          : isPending
                            ? 'bg-[#f29a38]/10 text-[#f29a38] border-[#f29a38]/40'
                            : 'bg-red-950 text-red-400 border-red-800'
                          }`}>
                          {r.status}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h4 className="font-headline font-bold text-white text-sm">{r.captainName}</h4>
                      <p className="text-[10px] text-[#a3a3a3]">{r.tournamentTitle} &bull; {r.teamName}</p>
                    </div>

                    <div className="bg-[#181818] p-2.5 rounded-none border border-white/10 space-y-1 font-body text-[11px]">
                      <p>Free Fire UID: <span className="text-[#f5c518] font-mono font-bold">{r.freeFireUid}</span></p>
                      <p>WhatsApp: <span className="text-emerald-400 font-mono">{r.whatsappNumber}</span></p>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => setSelectedDetail(r)}
                        className="flex-1 py-1.5 bg-[#f5c518]/10 hover:bg-[#f5c518]/20 text-[#f5c518] border border-[#f5c518]/40 rounded-none font-headline font-bold uppercase text-[10px] cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Inspect Proof & Details</span>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* ======================================================================= */}
      {/* 4. ADMIN REGISTRATION DETAILS DRAWER (COMPACT V1 LAYOUT)                */}
      {/* ======================================================================= */}
      {selectedDetail && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-end animate-fadeIn"
          onClick={() => setSelectedDetail(null)}
        >
          <div
            className="w-full max-w-md bg-[#141414] border-l border-white/10 h-full p-4 sm:p-5 overflow-y-auto shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            {/* DRAWER HEADER */}
            <div className="flex items-start justify-between border-b border-white/10 pb-2">
              <div>
                <span className="font-mono text-xs font-bold text-[#f5c518] block">
                  {selectedDetail.referenceId}
                </span>
                <h3 className="font-headline text-base sm:text-lg font-extrabold text-white uppercase mt-0.5">
                  {selectedDetail.captainName}
                </h3>
              </div>
              <button
                onClick={() => setSelectedDetail(null)}
                className="p-1.5 rounded-none bg-[#181818] border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                title="Close Drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* SECTION: PLAYER DETAILS (COMPACT LABEL/VALUE LAYOUT) */}
            <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1.5 text-xs font-body">
              <div className="flex justify-between items-center py-0.5">
                <span className="text-[#a3a3a3]">Tournament</span>
                <span className="font-bold text-white font-headline text-right truncate max-w-[200px]" title={selectedDetail.tournamentTitle}>
                  {selectedDetail.tournamentTitle}
                </span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-t border-white/10 pt-1">
                <span className="text-[#a3a3a3]">IGN / Display Name</span>
                <span className="font-bold text-white">{selectedDetail.captainName}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-t border-white/10 pt-1">
                <span className="text-[#a3a3a3]">Free Fire UID</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-[#f5c518]">{selectedDetail.freeFireUid}</span>
                  <button
                    onClick={() => handleCopyUid(selectedDetail.freeFireUid)}
                    className="p-0.5 text-[#a3a3a3] hover:text-[#f5c518] cursor-pointer"
                    title="Copy UID"
                  >
                    {copiedUid ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              </div>
              <div className="flex justify-between items-center py-0.5 border-t border-white/10 pt-1">
                <span className="text-[#a3a3a3]">Full Name</span>
                <span className="text-white font-medium">{selectedDetail.fullName || selectedDetail.teamName}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-t border-white/10 pt-1">
                <span className="text-[#a3a3a3]">Email</span>
                <span className="text-[#a3a3a3] font-mono">{selectedDetail.email || 'N/A'}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-t border-white/10 pt-1">
                <span className="text-[#a3a3a3]">WhatsApp</span>
                <span className="font-mono text-emerald-400 font-bold">{selectedDetail.whatsappNumber}</span>
              </div>

              {/* Optional Teammates inside compact card */}
              {selectedDetail.teammateUids && selectedDetail.teammateUids.length > 0 && (
                <div className="border-t border-white/10 pt-1.5 mt-1 space-y-1">
                  <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                    Squad Roster UIDs
                  </span>
                  <div className="grid grid-cols-2 gap-1 font-mono text-[11px]">
                    {selectedDetail.teammateUids.map((uid, idx) => (
                      <div key={`tm-uid-${idx}`} className="p-1 bg-[#141414] rounded-none border border-white/10 text-[#f5c518] truncate">
                        <span className="text-[#a3a3a3] text-[9px] mr-1">P{idx + 2}:</span>
                        {uid}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* SECTION: IDENTITY VERIFICATION (STREAMLINED MANUAL WORKFLOW) */}
            <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-2">

              {/* Header & Status */}
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-headline font-bold text-white uppercase flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#f5c518]" />
                  <span>Identity Verification</span>
                </span>
                <span className={`px-2 py-0.5 rounded-none text-[9px] font-mono font-bold uppercase border ${(proofEvidence?.status || selectedDetail.identityStatus) === 'VERIFIED'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                  : (proofEvidence?.status || selectedDetail.identityStatus) === 'REJECTED'
                    ? 'bg-red-950/50 text-red-400 border-red-800'
                    : 'bg-[#f29a38]/15 text-[#f29a38] border-[#f29a38]/40'
                  }`}>
                  Status: {proofEvidence?.status || selectedDetail.identityStatus || 'PENDING'}
                </span>
              </div>

              {/* Identity Proof Credentials */}
              <div className="space-y-1">
                <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                  Identity Proof
                </span>
                <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
                  <div className="p-1.5 bg-[#141414] rounded-none border border-white/10">
                    <span className="text-[9px] text-[#a3a3a3] uppercase block">Registered UID</span>
                    <span className="text-[#f5c518] font-bold truncate block">{selectedDetail.freeFireUid}</span>
                  </div>
                  <div className="p-1.5 bg-[#141414] rounded-none border border-white/10">
                    <span className="text-[9px] text-[#a3a3a3] uppercase block">Registered IGN</span>
                    <span className="text-white font-bold truncate block">{selectedDetail.captainName}</span>
                  </div>
                </div>
              </div>

              {/* Profile Screenshot Preview Image */}
              {proofEvidence?.signedUrl && !proofImageError ? (
                <div
                  onClick={() => setIsScreenshotModalOpen(true)}
                  className="relative h-24 sm:h-28 rounded-none overflow-hidden border border-white/10 hover:border-[#f5c518]/60 transition-colors cursor-pointer group bg-[#090909]"
                >
                  <img
                    src={proofEvidence.signedUrl}
                    alt="Profile Screenshot Preview"
                    onError={() => setProofImageError(true)}
                    className="w-full h-full object-cover opacity-85 group-hover:opacity-100 group-hover:scale-105 transition-all duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-2">
                    <span className="text-[10px] text-white font-mono font-bold flex items-center gap-1">
                      <ZoomIn className="w-3 h-3 text-[#f5c518]" />
                      Click to Inspect Screenshot
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-none border border-dashed border-white/15 bg-[#090909] flex items-center gap-3 text-left">
                  <AlertCircle className="w-4 h-4 text-[#f29a38] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-white uppercase tracking-wide">
                      Proof Screenshot Unavailable
                    </p>
                    <p className="text-[10px] text-[#a3a3a3] font-body truncate">
                      {proofEvidence?.unavailableReason || 'No storage proof found for this player.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Action: View Profile Screenshot */}
              <button
                onClick={() => setIsScreenshotModalOpen(true)}
                className="w-full min-h-[44px] py-2 bg-[#141414] hover:bg-white/10 text-[#f5c518] border border-[#f5c518]/40 rounded-none text-xs font-headline font-bold uppercase transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>View Profile Screenshot</span>
              </button>

              {/* Verification Actions (Single authoritative location) */}
              <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                {(proofEvidence?.status || selectedDetail.identityStatus) !== 'VERIFIED' ? (
                  <button
                    onClick={handleVerifyIdentity}
                    disabled={isSubmittingReview}
                    className="flex-1 min-h-[44px] py-2 bg-emerald-500 hover:bg-emerald-500/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isSubmittingReview ? 'Verifying...' : '✓ Verify Identity'}</span>
                  </button>
                ) : (
                  <div className="flex-1 min-h-[44px] py-2 bg-emerald-500/15 text-emerald-400 border border-emerald-500/40 rounded-none text-xs font-headline font-bold uppercase text-center flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>✓ Verified</span>
                  </div>
                )}

                {(proofEvidence?.status || selectedDetail.identityStatus) !== 'REJECTED' && (
                  <button
                    onClick={() => setRejectTarget(selectedDetail)}
                    disabled={isSubmittingReview}
                    className="px-3.5 py-2 bg-red-950/50 hover:bg-red-900/60 text-red-400 border border-red-800/60 rounded-none text-xs font-headline font-bold uppercase transition-all cursor-pointer disabled:opacity-50"
                  >
                    Reject
                  </button>
                )}
              </div>

            </div>

            {/* PAID TOURNAMENTS ONLY: PAYMENT STATUS (Completely omitted for free tournaments) */}
            {!isFreeTournament && (
              <div className="p-2.5 bg-[#181818] rounded-none border border-white/10 space-y-1 text-xs font-body">
                <div className="flex justify-between items-center">
                  <span className="text-[#a3a3a3]">Entry Fee</span>
                  <span className="text-white font-mono font-bold">{selectedDetail.entryFee}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#a3a3a3]">Payment Status</span>
                  <span className={`font-mono font-bold uppercase ${selectedDetail.paymentStatus === 'Paid' || selectedDetail.paymentStatus === 'VERIFIED'
                    ? 'text-emerald-400'
                    : selectedDetail.paymentStatus === 'Rejected'
                      ? 'text-red-400'
                      : 'text-[#f29a38]'
                    }`}>
                    {selectedDetail.paymentStatus || 'PENDING'}
                  </span>
                </div>
              </div>
            )}

            {/* DRAWER BOTTOM ACTION (Immediately follows content naturally without large empty gap) */}
            <div className="pt-1">
              <button
                onClick={() => setSelectedDetail(null)}
                className="w-full py-2 text-xs font-headline font-bold bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none uppercase cursor-pointer transition-colors"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* 5. FULL SCREENSHOT INSPECTION MODAL (SECURE SIGNED URL VIEWER)          */}
      {/* ======================================================================= */}
      {isScreenshotModalOpen && selectedDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/90 backdrop-blur-md animate-fadeIn"
          onClick={() => setIsScreenshotModalOpen(false)}
        >
          <div
            className="bg-[#141414] border border-white/10 rounded-none max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Bar */}
            <div className="p-3.5 bg-[#181818] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileImage className="w-5 h-5 text-[#f5c518]" />
                <div>
                  <h3 className="font-headline font-extrabold text-sm sm:text-base text-white uppercase">
                    Free Fire Profile Screenshot Proof
                  </h3>
                  <span className="text-[10px] text-[#a3a3a3] font-mono">
                    Player: <strong className="text-white">{selectedDetail.captainName}</strong> &bull; Ref: {selectedDetail.referenceId}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setIsScreenshotModalOpen(false)}
                className="p-1.5 rounded-none bg-[#141414] border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Comparison Bar */}
            <div className="p-2.5 bg-[#090909] border-b border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
              <div className="flex items-center justify-between p-2 bg-[#141414] rounded-none border border-white/10">
                <span className="text-[#a3a3a3]">Submitted Free Fire UID:</span>
                <span className="text-[#f5c518] font-bold text-sm">{selectedDetail.freeFireUid}</span>
              </div>
              <div className="flex items-center justify-between p-2 bg-[#141414] rounded-none border border-white/10">
                <span className="text-[#a3a3a3]">Submitted IGN:</span>
                <span className="text-white font-bold text-sm">{selectedDetail.captainName}</span>
              </div>
            </div>

            {/* Image Preview Canvas */}
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-[#090909] min-h-[260px]">
              {loadingProof ? (
                <div className="p-8 text-center text-[#a3a3a3] space-y-2">
                  <MiniMJLoader size="lg" variant="amber" className="mx-auto" label="Generating preview" />
                  <p className="text-xs">Generating secure signed preview URL...</p>
                </div>
              ) : proofEvidence?.signedUrl && !proofImageError ? (
                <img
                  src={proofEvidence.signedUrl}
                  alt="Free Fire Profile Proof Screenshot"
                  onError={() => setProofImageError(true)}
                  className="max-h-[55vh] w-auto max-w-full object-contain rounded-none border border-white/10 shadow-xl"
                />
              ) : (
                <div className="p-8 text-center text-[#a3a3a3] max-w-sm border border-dashed border-white/15 bg-[#141414] rounded-none">
                  <AlertCircle className="w-8 h-8 text-[#f29a38] mx-auto mb-2" />
                  <p className="text-xs font-bold text-white uppercase tracking-wide">
                    {proofImageError ? 'Screenshot Failed to Load' : 'No Screenshot File Available'}
                  </p>
                  <p className="text-[11px] text-[#a3a3a3] mt-1">
                    {proofImageError
                      ? 'The signed storage URL could not be rendered.'
                      : proofEvidence?.unavailableReason || 'No storage object found for this registration.'}
                  </p>
                </div>
              )}
            </div>

            {/* Modal Bottom Actions */}
            <div className="p-3 bg-[#181818] border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-[11px] text-[#a3a3a3] font-body">
                Verify that <strong>UID</strong> and <strong>IGN</strong> match the profile header shown above.
              </span>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={() => setIsScreenshotModalOpen(false)}
                  className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 bg-[#141414] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase cursor-pointer"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    setIsScreenshotModalOpen(false)
                    setRejectTarget(selectedDetail)
                  }}
                  className="flex-1 sm:flex-initial px-4 py-1.5 bg-red-950/50 hover:bg-red-900/60 text-red-400 border border-red-800/60 rounded-none text-xs font-headline font-bold uppercase cursor-pointer"
                >
                  Reject
                </button>
                <button
                  onClick={() => {
                    setIsScreenshotModalOpen(false)
                    handleVerifyIdentity()
                  }}
                  disabled={isSubmittingReview || (proofEvidence?.status || selectedDetail.identityStatus) === 'VERIFIED'}
                  className="flex-1 sm:flex-initial px-5 py-1.5 bg-emerald-500 hover:bg-emerald-500/90 text-[#090909] rounded-none text-xs font-headline font-extrabold uppercase  cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingReview ? 'Verifying...' : '✓ Verify Identity'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* 6. REJECTION CONFIRMATION & AUDIT REASON MODAL                         */}
      {/* ======================================================================= */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none p-5 max-w-md w-full space-y-3.5 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-9 h-9 rounded-none bg-red-950/60 border border-red-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <h3 className="font-headline font-extrabold text-sm uppercase text-white">
                  Reject Registration & Identity Proof
                </h3>
                <p className="text-xs text-[#a3a3a3] font-body">This will reject the slot and log the verification audit reason.</p>
              </div>
            </div>

            <p className="text-xs text-[#a3a3a3] font-body">
              Rejecting registration for player <strong className="text-white">{rejectTarget.captainName}</strong> ({rejectTarget.teamName}) &bull; Ref: <span className="font-mono text-[#f5c518]">{rejectTarget.referenceId}</span>.
            </p>

            {/* Standard Quick Reasons */}
            <div className="space-y-1">
              <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                Select Standard Rejection Reason:
              </span>
              <div className="space-y-1">
                {STANDARD_REJECTION_REASONS.map((r, idx) => (
                  <button
                    key={`reason-btn-${idx}`}
                    onClick={() => setRejectionReason(r)}
                    className={`w-full text-left p-2 rounded-none text-xs font-body transition-colors border ${rejectionReason === r
                      ? 'bg-red-950/40 text-white border-red-500'
                      : 'bg-[#181818] text-[#a3a3a3] hover:text-white border-white/10'
                      }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Reason Input */}
            <div className="space-y-1">
              <span className="text-[10px] font-headline font-bold text-[#a3a3a3] uppercase block">
                Custom Feedback / Audit Notes:
              </span>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Enter specific rejection reason for the player..."
                rows={2}
                className="w-full p-2 bg-[#181818] border border-white/10 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-red-500 font-body"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => {
                  setRejectTarget(null)
                  setRejectionReason('')
                }}
                className="flex-1 min-h-[44px] py-2 bg-[#181818] hover:bg-white/10 text-[#a3a3a3] hover:text-white border border-white/10 rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleConfirmRejection(rejectionReason)}
                disabled={isSubmittingReview || !rejectionReason.trim()}
                className="flex-1 min-h-[44px] py-2 bg-red-600 hover:bg-red-500 text-white rounded-none text-xs font-headline font-bold uppercase transition-colors cursor-pointer shadow-lg shadow-red-600/30 disabled:opacity-50"
              >
                {isSubmittingReview ? 'Rejecting...' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
