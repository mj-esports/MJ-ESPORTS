import { useState, useEffect, useCallback } from 'react'
import {
  ShieldCheck,
  CheckCircle2,
  Clock,
  X,
  FileImage,
  RefreshCw,
  Check,
  AlertTriangle,
  ZoomIn
} from 'lucide-react'
import { useToast } from '../../../contexts/ToastContext'
import { listPendingProofs, reviewPlayerProof } from '../../../services/playerEvidenceService'

export default function IdentityVerificationQueue({ users = [], onUpdateStatus }) {
  const { showSuccess, showError } = useToast()
  
  const [evidenceList, setEvidenceList] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('PENDING') // 'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED'
  const [selectedProof, setSelectedProof] = useState(null)
  const [isZoomOpen, setIsZoomOpen] = useState(false)
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false)
  const [rejectionTarget, setRejectionTarget] = useState(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [rejectionActionType, setRejectionActionType] = useState('REJECTED') // 'REJECTED' | 'REQUIRES_REUPLOAD'
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Predefined standard rejection reasons
  const STANDARD_REASONS = [
    'Character UID is cut off or unreadable in the screenshot.',
    'In-Game Name (IGN) does not match the registered canonical IGN.',
    'Screenshot is cropped; full profile header is not visible.',
    'Image resolution is too low / blurred to confirm player identity.',
    'Evidence appears edited, outdated, or from a different account.',
  ]

  const fetchEvidence = useCallback(async () => {
    setLoading(true)
    try {
      const liveProofs = await listPendingProofs()
      if (liveProofs && liveProofs.length > 0) {
        setEvidenceList(liveProofs)
      } else {
        setEvidenceList([])
      }
    } catch (err) {
      console.error('[Fetch Evidence Error]:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) fetchEvidence()
    })
    return () => {
      cancelled = true
    }
  }, [users, fetchEvidence])

  const filteredEvidence = evidenceList.filter((item) => {
    if (filterStatus === 'ALL') return true
    return item.status === filterStatus
  })

  // Handle Approve / Verify Action
  const handleVerify = async (item) => {
    setIsSubmitting(true)
    try {
      await reviewPlayerProof(item.id, 'VERIFIED')
      
      // Update local evidence state
      setEvidenceList((prev) =>
        prev.map((ev) => (ev.id === item.id ? { ...ev, status: 'VERIFIED', rejection_reason: null } : ev))
      )
      
      if (onUpdateStatus) {
        await onUpdateStatus(item.user_id, 'Verified')
      }

      showSuccess(`Player ${item.canonical_ign || item.username} verified successfully.`, 'Identity Proof Approved')
      if (selectedProof?.id === item.id) {
        setSelectedProof(null)
      }
    } catch (err) {
      showError(err.message || 'Failed to verify evidence.', 'Verification Error')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Open Rejection Modal
  const handleOpenReject = (item, actionType = 'REJECTED') => {
    setRejectionTarget(item)
    setRejectionActionType(actionType)
    setRejectionReason(STANDARD_REASONS[0])
    setIsRejectModalOpen(true)
  }

  // Confirm Rejection / Require Re-upload
  const handleConfirmRejection = async () => {
    if (!rejectionTarget) return
    if (!rejectionReason.trim()) {
      showError('Please provide a reason for rejecting the evidence.', 'Reason Required')
      return
    }

    setIsSubmitting(true)
    try {
      await reviewPlayerProof(rejectionTarget.id, rejectionActionType, rejectionReason.trim())

      setEvidenceList((prev) =>
        prev.map((ev) =>
          ev.id === rejectionTarget.id
            ? { ...ev, status: rejectionActionType, rejection_reason: rejectionReason.trim() }
            : ev
        )
      )

      if (onUpdateStatus) {
        await onUpdateStatus(rejectionTarget.user_id, rejectionActionType === 'REQUIRES_REUPLOAD' ? 'Pending' : 'Rejected')
      }

      showSuccess(
        `Player ${rejectionTarget.canonical_ign || rejectionTarget.username} marked as "${rejectionActionType}".`,
        'Evidence Decision Saved'
      )
      setIsRejectModalOpen(false)
      setRejectionTarget(null)
      if (selectedProof?.id === rejectionTarget.id) {
        setSelectedProof(null)
      }
    } catch (err) {
      showError(err.message || 'Failed to save rejection decision.', 'Decision Error')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-5 font-mono">

      {/* Header Banner & Filters */}
      <div className="bg-[#141414] border border-white/10 rounded-none p-4 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#f5c518]" />
            <h3 className="font-headline text-sm font-bold text-white uppercase tracking-wide">
              PLAYER IDENTITY EVIDENCE AUDIT CONSOLE
            </h3>
          </div>
          <p className="text-xs text-[#a3a3a3] mt-0.5">
            Audit player Free Fire profile screenshot proofs linking UID and exact IGN before tournament participation.
          </p>
        </div>

        {/* Filter Pills & Sync Button */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center flex-wrap gap-1 bg-[#090909] p-1 rounded-none border border-white/10">
            {[
              { id: 'PENDING', label: 'Pending Review', count: evidenceList.filter((e) => e.status === 'PENDING').length },
              { id: 'VERIFIED', label: 'Verified', count: evidenceList.filter((e) => e.status === 'VERIFIED').length },
              { id: 'REJECTED', label: 'Rejected', count: evidenceList.filter((e) => e.status === 'REJECTED' || e.status === 'REQUIRES_REUPLOAD').length },
              { id: 'ALL', label: 'All Proofs', count: evidenceList.length },
            ].map((f) => (
              <button
                key={`proof-filt-${f.id}`}
                onClick={() => setFilterStatus(f.id)}
                className={`min-h-[44px] px-3 py-1.5 rounded-none text-[10px] font-bold uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
                  filterStatus === f.id
                    ? 'bg-[#f5c518] text-black shadow-md'
                    : 'text-[#a3a3a3] hover:text-white'
                }`}
              >
                <span>{f.label}</span>
                <span className={`px-1 py-0.2 rounded-none text-[9px] ${filterStatus === f.id ? 'bg-black text-[#f5c518]' : 'bg-[#141414] text-[#a3a3a3]'}`}>
                  {f.count}
                </span>
              </button>
            ))}
          </div>

          <button
            onClick={fetchEvidence}
            className="min-h-[44px] min-w-[44px] p-2 bg-[#090909] hover:bg-[#181818] text-[#f5c518] border border-white/10 rounded-none transition-all cursor-pointer flex items-center justify-center"
            title="Refresh Evidence Queue"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Evidence Grid */}
      {filteredEvidence.length === 0 ? (
        <div className="p-12 bg-[#141414] border border-white/10 rounded-none text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto opacity-80" />
          <h4 className="font-headline text-sm font-bold text-white uppercase">No Evidence Records in this Category</h4>
          <p className="text-xs text-[#a3a3a3]">All player profile evidence in "{filterStatus}" state has been processed.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredEvidence.map((item) => (
            <div
              key={`ev-card-${item.id}`}
              className="bg-[#141414] border border-white/10 hover:border-[#f5c518]/50 rounded-none p-5 shadow-xl transition-all space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-3">
                
                {/* Header: Player Info + Status Badge */}
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-none bg-[#090909] border border-[#f5c518]/40 flex items-center justify-center text-[#f5c518] font-bold text-xs">
                      {(item.canonical_ign || item.username || 'P')[0].toUpperCase()}
                    </div>
                    <div>
                      <span className="font-bold text-white text-xs block">{item.canonical_ign || item.username}</span>
                      <span className="text-[10px] text-[#a3a3a3]">{item.email || 'Registered User'}</span>
                    </div>
                  </div>

                  <div>
                    {item.status === 'VERIFIED' && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 uppercase flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Verified
                      </span>
                    )}
                    {item.status === 'PENDING' && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-bold bg-[#f29a38]/10 text-[#f29a38] border border-[#f29a38]/30 uppercase flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Pending Audit
                      </span>
                    )}
                    {(item.status === 'REJECTED' || item.status === 'REQUIRES_REUPLOAD') && (
                      <span className="px-2.5 py-1 rounded-none text-[10px] font-bold bg-[#EF4444]/10 text-[#EF4444] border border-[#EF4444]/30 uppercase flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        {item.status === 'REQUIRES_REUPLOAD' ? 'Re-upload' : 'Rejected'}
                      </span>
                    )}
                  </div>
                </div>

                {/* 3-Way Identity Verification Comparison */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                  
                  {/* 1. Registered Database Identity (4 Cols) */}
                  {/* 1. Registered Player Data (6 Cols) */}
                  <div className="md:col-span-6 bg-[#090909] p-3.5 rounded-none border border-white/10 space-y-2.5">
                    <span className="text-[9px] text-[#f5c518] font-bold uppercase block tracking-wider">
                      PLAYER IDENTITY DETAILS
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <span className="text-[9px] text-[#a3a3a3] uppercase block">Game UID</span>
                        <span className="font-bold text-emerald-400 font-mono text-sm block">{item.game_uid}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] text-[#a3a3a3] uppercase block">Platform Username</span>
                        <span className="font-bold text-white text-sm block truncate">{item.username || 'Player'}</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] text-[#a3a3a3] uppercase block">Exact Canonical IGN</span>
                      <span className="font-bold text-white font-mono block break-all">{item.canonical_ign || item.username}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] text-[#a3a3a3] uppercase block">Normalized Key</span>
                      <span className="text-[10px] text-[#a3a3a3] font-mono block">{item.normalized_ign || (item.canonical_ign || '').toLowerCase()}</span>
                    </div>
                  </div>

                  {/* 2. Original Uploaded Screenshot Proof (6 Cols) */}
                  <div className="md:col-span-6 bg-[#090909] p-2.5 rounded-none border border-white/10 flex flex-col justify-between relative group">
                    <div className="aspect-video w-full rounded-none overflow-hidden bg-black flex items-center justify-center relative">
                      {item.signedUrl ? (
                        <img
                          src={item.signedUrl}
                          alt="Free Fire Profile Proof Screenshot"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="text-center p-2 text-[#a3a3a3]">
                          <FileImage className="w-5 h-5 mx-auto opacity-60" />
                          <span className="text-[9px] block">No image</span>
                        </div>
                      )}
                      <button
                        onClick={() => {
                          setSelectedProof(item)
                          setIsZoomOpen(true)
                        }}
                        className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white gap-1 text-xs font-bold uppercase cursor-pointer"
                      >
                        <ZoomIn className="w-4 h-4 text-[#f5c518]" />
                        <span>Inspect Full Screenshot</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 px-1 text-[9px] text-[#a3a3a3]">
                      <span>Uploaded {new Date(item.created_at).toLocaleDateString()}</span>
                      <span className="text-[#f5c518] font-bold">Screenshot Evidence</span>
                    </div>
                  </div>

                </div>

                {/* Display Rejection Reason if any */}
                {item.rejection_reason && (
                  <div className="p-2.5 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-none text-[11px] text-[#EF4444]">
                    <strong>Rejection Reason:</strong> {item.rejection_reason}
                  </div>
                )}

              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-white/10 flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => handleVerify(item)}
                  disabled={isSubmitting}
                  className="flex-1 min-h-[44px] py-2 px-3 bg-emerald-500 hover:bg-emerald-500/90 text-black text-xs font-black uppercase tracking-wider rounded-none transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Verify Evidence</span>
                </button>

                <button
                  onClick={() => handleOpenReject(item, 'REJECTED')}
                  disabled={isSubmitting}
                  className="min-h-[44px] px-3.5 py-2 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-[#EF4444] border border-[#EF4444]/30 rounded-none text-xs font-bold uppercase transition-all cursor-pointer"
                >
                  Reject
                </button>

                <button
                  onClick={() => handleOpenReject(item, 'REQUIRES_REUPLOAD')}
                  disabled={isSubmitting}
                  className="min-h-[44px] px-3 py-2 bg-[#f29a38]/10 hover:bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/30 rounded-none text-xs font-bold uppercase transition-all cursor-pointer"
                  title="Require Player to Re-upload Proof"
                >
                  Re-upload
                </button>
              </div>

            </div>
          ))}
        </div>
      )}

      {/* FULL SCREENSHOT INSPECTION MODAL (ZOOM) */}
      {isZoomOpen && selectedProof && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-fadeIn">
          <div className="bg-[#141414] border border-white/10 rounded-none max-w-4xl w-full p-6 space-y-4 shadow-2xl relative">
            <button
              onClick={() => {
                setIsZoomOpen(false)
                setSelectedProof(null)
              }}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] p-2 rounded-none bg-[#090909] border border-white/10 text-[#a3a3a3] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center justify-between border-b border-white/10 pb-3 pr-12">
              <div>
                <h4 className="font-headline text-base font-bold text-white uppercase flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#f5c518]" />
                  <span>Evidence Inspection: {selectedProof.canonical_ign || selectedProof.username}</span>
                </h4>
                <p className="text-xs text-[#a3a3a3]">Registered Game UID: {selectedProof.game_uid}</p>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-auto rounded-none border border-white/10 bg-black p-2 flex items-center justify-center">
              <img
                src={selectedProof.signedUrl}
                alt="Full Free Fire Profile Proof Screenshot"
                className="max-w-full h-auto object-contain rounded-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2">
              <span className="text-xs text-[#a3a3a3]">Inspect UID and IGN matches against registered profile.</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    handleVerify(selectedProof)
                    setIsZoomOpen(false)
                  }}
                  className="min-h-[44px] px-4 py-2 bg-emerald-500 text-black rounded-none text-xs font-black uppercase hover:bg-emerald-500/90 cursor-pointer"
                >
                  Verify Now
                </button>
                <button
                  onClick={() => {
                    setIsZoomOpen(false)
                    handleOpenReject(selectedProof, 'REJECTED')
                  }}
                  className="min-h-[44px] px-4 py-2 bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#EF4444] rounded-none text-xs font-bold uppercase hover:bg-[#EF4444]/20 cursor-pointer"
                >
                  Reject Proof
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REJECTION REASON MODAL */}
      {isRejectModalOpen && rejectionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn">
          <div className="bg-[#141414] border border-[#EF4444]/40 rounded-none max-w-lg w-full p-6 space-y-4 shadow-2xl relative">
            <button
              onClick={() => {
                setIsRejectModalOpen(false)
                setRejectionTarget(null)
              }}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] p-2 rounded-none bg-[#090909] border border-white/10 text-[#a3a3a3] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="border-b border-white/10 pb-3 space-y-1">
              <h4 className="font-headline text-base font-bold text-[#EF4444] uppercase flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <span>{rejectionActionType === 'REQUIRES_REUPLOAD' ? 'Request Re-upload' : 'Reject Profile Evidence'}</span>
              </h4>
              <p className="text-xs text-[#a3a3a3]">
                Player: <strong className="text-white">{rejectionTarget.canonical_ign || rejectionTarget.username}</strong> (UID: {rejectionTarget.game_uid})
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <label className="text-[11px] font-bold text-[#a3a3a3] uppercase block">Select Rejection / Feedback Reason</label>
              
              <div className="space-y-1.5">
                {STANDARD_REASONS.map((reason, idx) => (
                  <label
                    key={`std-rsn-${idx}`}
                    className="flex items-start gap-2.5 p-2.5 rounded-none bg-[#090909] border border-white/10 hover:border-[#f5c518]/40 cursor-pointer text-[#a3a3a3] hover:text-white"
                  >
                    <input
                      type="radio"
                      name="rejection_preset"
                      checked={rejectionReason === reason}
                      onChange={() => setRejectionReason(reason)}
                      className="mt-0.5"
                    />
                    <span className="leading-snug">{reason}</span>
                  </label>
                ))}
              </div>

              <div className="space-y-1 pt-1">
                <label className="text-[11px] font-bold text-[#a3a3a3] uppercase block">Custom Note to Player</label>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  rows={2}
                  className="w-full bg-[#090909] border border-white/10 focus:border-[#EF4444] rounded-none p-2.5 text-xs text-white focus:outline-none"
                  placeholder="Provide specific feedback..."
                ></textarea>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setIsRejectModalOpen(false)
                  setRejectionTarget(null)
                }}
                className="min-h-[44px] px-4 py-2 bg-[#090909] border border-white/10 text-[#a3a3a3] hover:text-white rounded-none text-xs font-bold uppercase cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmRejection}
                disabled={isSubmitting}
                className="min-h-[44px] px-4 py-2 bg-[#EF4444] text-white rounded-none text-xs font-extrabold uppercase hover:bg-[#EF4444]/90 transition-all cursor-pointer"
              >
                {isSubmitting ? 'Saving...' : 'Confirm Decision'}
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  )
}
