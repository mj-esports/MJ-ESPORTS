import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  CreditCard,
  Search,
  Eye,
  X,
  RefreshCw,
  FileImage,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import AuthAlert from '../common/AuthAlert'
import { useToast } from '../../contexts/ToastContext'
import { TableSkeleton } from '../common/SkeletonLoader'
import {
  TOURNAMENT_PAYMENTS_SELECT,
  TOURNAMENT_REFUNDS_SELECT,
  GATEWAY_STATUS_FILTERS,
  buildCorrelatedGatewayLedger,
  filterCorrelatedGatewayLedger,
  reconcileOrVerifyFamgatewayOrder,
  formatPaymentTimestamp,
  getGatewayStatusBadgeClass,
} from '../../services/tournamentPaymentService'

export default function PaymentVerificationView({ tournaments = [] }) {
  const { showSuccess, showError } = useToast()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [refundFilter, setRefundFilter] = useState('ALL')
  const [search, setSearch] = useState('')

  const [rawPayments, setRawPayments] = useState([])
  const [rawRefunds, setRawRefunds] = useState([])
  const [rawRegistrations, setRawRegistrations] = useState([])
  const [currentUserId, setCurrentUserId] = useState(null)

  const [loading, setLoading] = useState(true)
  const [reconcilingId, setReconcilingId] = useState(null)
  const [isSweeping, setIsSweeping] = useState(false)
  const [selectedScreenshot, setSelectedScreenshot] = useState(null)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [alert, setAlert] = useState(null)

  const fetchPaymentRecords = useCallback(async ({ showSpinner = false } = {}) => {
    if (showSpinner) {
      setLoading(true)
    }
    try {
      if (!isSupabaseConfigured) {
        setRawPayments([])
        setRawRefunds([])
        setRawRegistrations([])
        setCurrentUserId(null)
        return
      }

      const [sessionRes, paymentsRes, refundsRes, regRes] = await Promise.all([
        supabase.auth.getSession(),
        supabase
          .from('tournament_payments')
          .select(TOURNAMENT_PAYMENTS_SELECT)
          .order('created_at', { ascending: false }),
        supabase
          .from('tournament_refunds')
          .select(TOURNAMENT_REFUNDS_SELECT)
          .order('created_at', { ascending: false }),
        supabase
          .from('tournament_registrations')
          .select(
            'id, tournament_id, user_id, team_name, captain_name, free_fire_uid, whatsapp_number, email, status, payment_status, payment_id, transaction_id, screenshot_url, registered_at'
          )
          .order('created_at', { ascending: false }),
      ])

      if (paymentsRes.error) {
        console.warn('[PaymentVerification] tournament_payments warning:', paymentsRes.error.message)
      }
      if (refundsRes.error) {
        console.warn('[PaymentVerification] tournament_refunds warning:', refundsRes.error.message)
      }
      if (regRes.error) {
        console.warn('[PaymentVerification] tournament_registrations warning:', regRes.error.message)
      }

      setCurrentUserId(sessionRes?.data?.session?.user?.id || null)
      setRawPayments(paymentsRes.data || [])
      setRawRefunds(refundsRes.data || [])
      setRawRegistrations(regRes.data || [])
    } catch (err) {
      console.error('[Payment Verification Fetch Error]:', err)
      setAlert({ type: 'error', message: err.message || 'Failed to load payment records.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let isMounted = true

    const init = async () => {
      if (isMounted) {
        await fetchPaymentRecords({ showSpinner: false })
      }
    }
    init()

    if (!isSupabaseConfigured) {
      return () => {
        isMounted = false
      }
    }

    const channel = supabase
      .channel('admin_payment_verification_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tournament_payments' },
        () => fetchPaymentRecords({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tournament_refunds' },
        () => fetchPaymentRecords({ showSpinner: false })
      )
      .subscribe()

    return () => {
      isMounted = false
      supabase.removeChannel(channel)
    }
  }, [fetchPaymentRecords])

  const correlatedPayments = useMemo(
    () =>
      buildCorrelatedGatewayLedger({
        payments: rawPayments,
        refunds: rawRefunds,
        registrations: rawRegistrations,
        tournaments,
      }),
    [rawPayments, rawRefunds, rawRegistrations, tournaments]
  )

  const filteredPayments = useMemo(
    () =>
      filterCorrelatedGatewayLedger(correlatedPayments, {
        statusFilter,
        refundFilter,
        searchQuery: search,
      }),
    [correlatedPayments, statusFilter, refundFilter, search]
  )

  // Authoritative server-side verification / reconciliation ONLY (never mutates status client-side)
  const handleVerifyOrReconcileOrder = async (order) => {
    if (reconcilingId || isSweeping) return
    setReconcilingId(order.id)
    setAlert(null)
    try {
      const result = await reconcileOrVerifyFamgatewayOrder({
        payment: order,
        currentUserId,
      })
      setAlert({
        type: 'success',
        message: `[${result.edgeFunction}] ${result.message}`,
      })
      showSuccess(result.message, 'Server Reconciliation')
      await fetchPaymentRecords({ showSpinner: false })
    } catch (err) {
      const msg = err.message || 'Failed to invoke server reconciliation.'
      setAlert({ type: 'error', message: msg })
      showError(msg, 'Reconciliation Error')
    } finally {
      setReconcilingId(null)
    }
  }

  const handleRunReconciliationSweep = async () => {
    if (isSweeping || reconcilingId) return
    setIsSweeping(true)
    setAlert(null)
    try {
      const result = await reconcileOrVerifyFamgatewayOrder({
        payment: null,
        currentUserId,
      })
      setAlert({ type: 'success', message: result.message })
      showSuccess(result.message, 'Gateway Sweep Finished')
      await fetchPaymentRecords({ showSpinner: false })
    } catch (err) {
      const msg = err.message || 'Failed to run reconciliation sweep.'
      setAlert({ type: 'error', message: msg })
      showError(msg, 'Sweep Error')
    } finally {
      setIsSweeping(false)
    }
  }

  return (
    <div className="space-y-6 font-mono text-xs text-white">
      {/* Header Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="space-y-1">
          <h2 className="font-headline text-xl sm:text-2xl font-black text-white uppercase tracking-tight flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-[#f5c518]" />
            <span>FAMGATEWAY PAYMENT VERIFICATION AUDIT</span>
          </h2>
          <p className="text-xs text-[#a3a3a3] font-sans">
            Read-safe inspection of `public.tournament_payments` and `public.tournament_refunds`. Use server Edge Functions to verify or reconcile unsettled orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunReconciliationSweep}
            disabled={isSweeping || Boolean(reconcilingId)}
            className="px-4 py-2.5 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] rounded-none text-xs font-headline font-black uppercase tracking-wider transition-all flex items-center gap-1.5 min-h-[44px] cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className={`w-4 h-4 ${isSweeping ? 'animate-spin' : ''}`} />
            <span>{isSweeping ? 'Sweeping...' : 'Reconcile Pending Orders'}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchPaymentRecords({ showSpinner: true })}
            disabled={loading}
            className="px-4 py-2.5 bg-[#181818] hover:bg-[#090909] border border-white/15 hover:border-[#f5c518] rounded-none text-xs font-bold text-white hover:text-[#f5c518] transition-all flex items-center gap-1.5 uppercase min-h-[44px] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#f5c518] ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Orders</span>
          </button>
        </div>
      </div>

      {alert && <AuthAlert type={alert.type} message={alert.message} />}

      {/* Read-only Security Notice */}
      <div className="bg-[#141414] border border-white/10 border-l-4 border-l-[#f29a38] rounded-none p-3.5 text-[11px] text-[#a3a3a3] font-sans flex items-start sm:items-center gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#f29a38] shrink-0 mt-0.5 sm:mt-0" />
        <span>
          Direct client status edits and synthetic UTRs are disabled. Only real UTRs (`metadata.utr`, `metadata.extra.verified_utr`, `provider_payment_id`) are displayed; `Verify / Reconcile Order` invokes Supabase Edge Functions.
        </span>
      </div>

      {/* FILTER TABS & SEARCH */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 border-b border-white/10 pb-2.5 overflow-x-auto text-xs font-bold">
          {GATEWAY_STATUS_FILTERS.map((st) => {
            const count =
              st === 'ALL'
                ? correlatedPayments.length
                : correlatedPayments.filter((p) => p.status === st).length
            const isActive = statusFilter === st
            return (
              <button
                key={`pv-tab-${st}`}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-4 py-2.5 rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all whitespace-nowrap min-h-[44px] cursor-pointer border ${
                  isActive
                    ? 'bg-[#f5c518] text-[#090909] border-[#f5c518] font-black'
                    : 'text-[#a3a3a3] hover:text-white bg-[#181818] hover:bg-[#141414] border-white/10'
                }`}
              >
                {st} ({count})
              </button>
            )
          })}
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-none p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Order ID, UTR, User ID, Registration ID, Team, UID..."
              className="w-full pl-9 pr-3 py-2.5 bg-[#090909] border border-white/15 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f5c518] min-h-[44px]"
            />
          </div>

          <select
            value={refundFilter}
            onChange={(e) => setRefundFilter(e.target.value)}
            aria-label="Filter by refund correlation"
            className="bg-[#090909] border border-white/15 text-white text-xs py-2.5 px-3 rounded-none focus:outline-none focus:border-[#f5c518] uppercase min-h-[44px]"
          >
            <option value="ALL">ALL REFUND STATES</option>
            <option value="ANY_REFUND">ANY CORRELATED REFUND</option>
            <option value="CAPACITY_VALIDATION_AUTO_REFUND">
              CAPACITY / VALIDATION AUTO-REFUND
            </option>
            <option value="CANCELLED_TOURNAMENT_REFUND">
              CANCELLED TOURNAMENT REFUND
            </option>
          </select>
        </div>
      </div>

      {/* PAYMENTS TABLE (DESKTOP) */}
      {loading ? (
        <TableSkeleton rows={6} />
      ) : (
        <>
          <div className="hidden lg:block bg-[#141414] border border-white/10 rounded-none overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                  <th className="p-3.5 pl-4">Order ID / UTR</th>
                  <th className="p-3.5">Tournament</th>
                  <th className="p-3.5">User &amp; Slot Context</th>
                  <th className="p-3.5 text-right">Amount</th>
                  <th className="p-3.5 text-center">Status &amp; Refund</th>
                  <th className="p-3.5">Timestamps</th>
                  <th className="p-3.5 text-right pr-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#a3a3a3] font-sans">
                      No payment records found in this view category.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map((p) => (
                    <tr key={`pv-row-${p.id}`} className="hover:bg-[#181818] transition-colors">
                      <td className="p-3.5 pl-4 space-y-0.5">
                        <span className="font-bold text-[#f5c518] block">
                          {p.providerOrderId || '—'}
                        </span>
                        <span className="text-[11px] text-[#a3a3a3] block">
                          UTR:{' '}
                          <span className={p.utr ? 'text-white font-bold' : 'text-[#a3a3a3]'}>
                            {p.utr || '—'}
                          </span>
                        </span>
                      </td>

                      <td className="p-3.5 max-w-[180px]">
                        <span className="font-bold text-white block truncate">
                          {p.tournamentTitle}
                        </span>
                        <span className="text-[10px] text-[#a3a3a3] block truncate">
                          {p.tournamentId}
                        </span>
                      </td>

                      <td className="p-3.5 space-y-0.5 max-w-[200px]">
                        <span className="text-white block truncate" title={p.userId}>
                          User: {p.userId ? `${p.userId.slice(0, 8)}…` : '—'}
                        </span>
                        {p.teamName && (
                          <span className="font-bold text-[#f5c518] block truncate">
                            {p.teamName}
                          </span>
                        )}
                        {p.captainUid && (
                          <span className="text-[10px] text-[#a3a3a3] block">
                            UID: {p.captainUid}
                          </span>
                        )}
                        <span
                          className={`text-[10px] block truncate ${
                            p.registrationId ? 'text-emerald-400' : 'text-[#f29a38]'
                          }`}
                        >
                          Reg:{' '}
                          {p.registrationId ? `${String(p.registrationId).slice(0, 8)}…` : 'UNLINKED'}
                        </span>
                      </td>

                      <td className="p-3.5 text-right font-black text-emerald-400 whitespace-nowrap">
                        ₹{p.amount.toLocaleString()}
                      </td>

                      <td className="p-3.5 text-center space-y-1">
                        <div>
                          <span
                            className={`px-2.5 py-0.5 rounded-none text-[10px] font-extrabold uppercase border inline-block ${getGatewayStatusBadgeClass(
                              p.status
                            )}`}
                          >
                            {p.status}
                          </span>
                        </div>
                        {p.isUnlinkedVerified && (
                          <span className="px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 inline-block">
                            UNLINKED SLOT
                          </span>
                        )}
                        {p.refundCategory !== 'NONE' && (
                          <span className="px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40 inline-block">
                            {p.refundLabel}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-[11px] text-[#a3a3a3] space-y-0.5 whitespace-nowrap">
                        <div>Created: {formatPaymentTimestamp(p.createdAt)}</div>
                        {p.verifiedAt && (
                          <div className="text-[#f5c518]">
                            Verified: {formatPaymentTimestamp(p.verifiedAt)}
                          </div>
                        )}
                        {p.consumedAt && (
                          <div className="text-emerald-400">
                            Consumed: {formatPaymentTimestamp(p.consumedAt)}
                          </div>
                        )}
                      </td>

                      <td className="p-3.5 text-right pr-4">
                        <div className="flex items-center justify-end gap-2">
                          {p.screenshotUrl && (
                            <button
                              type="button"
                              onClick={() => setSelectedScreenshot(p.screenshotUrl)}
                              className="p-2 rounded-none bg-[#181818] hover:bg-[#090909] text-[#f5c518] border border-white/15 min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                              title="View Linked Screenshot"
                              aria-label="View linked screenshot"
                            >
                              <FileImage className="w-4 h-4" />
                            </button>
                          )}

                          {p.needsReconcileAction && (
                            <button
                              type="button"
                              onClick={() => handleVerifyOrReconcileOrder(p)}
                              disabled={reconcilingId === p.id || isSweeping}
                              className="px-3 py-2 rounded-none bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black text-[10px] uppercase tracking-wider min-h-[44px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  reconcilingId === p.id ? 'animate-spin' : ''
                                }`}
                              />
                              <span>Verify / Reconcile Order</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedOrder(p)}
                            className="p-2 rounded-none bg-[#181818] hover:bg-[#090909] text-white hover:text-[#f5c518] border border-white/15 min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                            title="Inspect Order Details"
                            aria-label={`Inspect ${p.providerOrderId}`}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* MOBILE PAYMENT CARDS (< 1024px) */}
          <div className="block lg:hidden space-y-3">
            {filteredPayments.length === 0 ? (
              <div className="p-6 text-center bg-[#141414] border border-white/10 rounded-none text-[#a3a3a3] font-sans">
                No payment records found in this view category.
              </div>
            ) : (
              filteredPayments.map((p) => (
                <div
                  key={`m-pay-${p.id}`}
                  className="bg-[#141414] border border-white/10 rounded-none p-4 space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[#f5c518] font-bold block">
                        {p.providerOrderId || '—'}
                      </span>
                      <span className="text-[11px] text-[#a3a3a3] block">
                        UTR: {p.utr || '—'}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-none text-[10px] font-extrabold uppercase border ${getGatewayStatusBadgeClass(
                        p.status
                      )}`}
                    >
                      {p.status}
                    </span>
                  </div>

                  <div>
                    <h4 className="font-extrabold text-white text-sm">{p.tournamentTitle}</h4>
                    <p className="text-[11px] text-[#a3a3a3]">
                      {p.teamName ? `${p.teamName} · ` : ''}User:{' '}
                      {p.userId ? `${p.userId.slice(0, 8)}…` : '—'}
                    </p>
                  </div>

                  <div className="bg-[#181818] p-3 rounded-none border border-white/10 space-y-1 font-mono text-[11px]">
                    <p>
                      Amount:{' '}
                      <span className="text-emerald-400 font-bold">₹{p.amount.toLocaleString()}</span>
                    </p>
                    <p>
                      Registration:{' '}
                      <span className={p.registrationId ? 'text-white font-bold' : 'text-[#f29a38]'}>
                        {p.registrationId || 'UNLINKED'}
                      </span>
                    </p>
                    {p.refundCategory !== 'NONE' && (
                      <p className="text-[#f29a38] font-bold">
                        {p.refundLabel}: {p.refundReason}
                      </p>
                    )}
                    <p className="text-[#a3a3a3]">Created: {formatPaymentTimestamp(p.createdAt)}</p>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {p.needsReconcileAction && (
                      <button
                        type="button"
                        onClick={() => handleVerifyOrReconcileOrder(p)}
                        disabled={reconcilingId === p.id || isSweeping}
                        className="flex-1 py-2.5 px-3 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] rounded-none font-headline font-black uppercase text-xs min-h-[44px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            reconcilingId === p.id ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Verify / Reconcile Order</span>
                      </button>
                    )}
                    {p.screenshotUrl && (
                      <button
                        type="button"
                        onClick={() => setSelectedScreenshot(p.screenshotUrl)}
                        className="px-4 py-2.5 bg-[#181818] border border-white/15 text-[#f5c518] rounded-none font-bold uppercase text-xs min-h-[44px] cursor-pointer"
                      >
                        Proof
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(p)}
                      className="px-4 py-2.5 bg-[#181818] border border-white/15 text-white rounded-none font-bold uppercase text-xs min-h-[44px] cursor-pointer"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* ORDER INSPECTION MODAL */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none max-w-lg w-full p-6 space-y-4 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              className="absolute top-4 right-4 p-2 rounded-none bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close Order Inspection"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="font-headline text-base font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3 pr-12">
              <CreditCard className="w-4 h-4 text-[#f5c518]" />
              <span>Gateway Order &amp; Refund Audit</span>
            </h3>

            <div className="bg-[#181818] border border-white/10 rounded-none p-4 space-y-1.5 text-xs">
              <p className="text-[#a3a3a3]">
                Order ID:{' '}
                <span className="text-[#f5c518] font-bold">{selectedOrder.providerOrderId}</span>
              </p>
              <p className="text-[#a3a3a3]">
                UTR / Settlement Ref:{' '}
                <span className="text-white font-bold">{selectedOrder.utr || '—'}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Status: <span className="text-white font-bold">{selectedOrder.status}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Amount:{' '}
                <span className="text-emerald-400 font-bold">
                  ₹{selectedOrder.amount.toLocaleString()}
                </span>
              </p>
              <p className="text-[#a3a3a3]">
                Tournament: <span className="text-white">{selectedOrder.tournamentTitle}</span>
              </p>
              <p className="text-[#a3a3a3]">
                User ID: <span className="text-white">{selectedOrder.userId}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Registration ID:{' '}
                <span className="text-white">{selectedOrder.registrationId || 'UNLINKED'}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Refund Correlation:{' '}
                <span className="text-[#f29a38] font-bold">{selectedOrder.refundLabel}</span>
              </p>
              {selectedOrder.refundReason && (
                <p className="text-[#a3a3a3] font-sans">
                  Refund Reason: <span className="text-white">{selectedOrder.refundReason}</span>
                </p>
              )}
              <p className="text-[#a3a3a3]">
                Created: <span className="text-white">{formatPaymentTimestamp(selectedOrder.createdAt)}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Verified:{' '}
                <span className="text-white">{formatPaymentTimestamp(selectedOrder.verifiedAt)}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Consumed:{' '}
                <span className="text-white">{formatPaymentTimestamp(selectedOrder.consumedAt)}</span>
              </p>
            </div>

            {selectedOrder.needsReconcileAction && (
              <button
                type="button"
                onClick={async () => {
                  await handleVerifyOrReconcileOrder(selectedOrder)
                  setSelectedOrder(null)
                }}
                disabled={reconcilingId === selectedOrder.id || isSweeping}
                className="w-full py-2.5 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black uppercase rounded-none min-h-[44px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    reconcilingId === selectedOrder.id ? 'animate-spin' : ''
                  }`}
                />
                <span>Verify / Reconcile Order</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              className="w-full py-2.5 bg-[#090909] border border-white/15 text-[#a3a3a3] hover:text-white rounded-none font-bold uppercase min-h-[44px] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* SCREENSHOT PREVIEW MODAL */}
      {selectedScreenshot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none max-w-lg w-full p-6 space-y-4 relative">
            <button
              type="button"
              onClick={() => setSelectedScreenshot(null)}
              className="absolute top-4 right-4 p-2 rounded-none bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close Screenshot Modal"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="font-headline text-base font-black text-white uppercase flex items-center gap-2 pr-12">
              <FileImage className="w-4 h-4 text-[#f5c518]" />
              <span>Payment Proof Screenshot</span>
            </h3>

            <div className="max-h-[60vh] overflow-hidden rounded-none border border-white/10 flex items-center justify-center bg-[#090909]">
              <img
                src={selectedScreenshot}
                alt="Payment Screenshot Proof"
                className="max-h-full max-w-full object-contain"
              />
            </div>

            <button
              type="button"
              onClick={() => setSelectedScreenshot(null)}
              className="w-full py-2.5 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black uppercase rounded-none min-h-[44px] cursor-pointer"
            >
              Close Preview
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
