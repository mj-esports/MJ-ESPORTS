import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  CreditCard,
  CheckCircle2,
  RotateCcw,
  Trophy,
  FileText,
  Search,
  Shield,
  Percent,
  RefreshCw,
  PieChart,
  BarChart2,
  Lock,
  ShieldAlert,
  AlertTriangle,
  ArrowUpRight,
  UserCheck,
  Layers,
  Cpu,
  Database,
  Key,
  Eye,
  Ban,
  Send,
  X,
  Crown,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import { FinanceLoadingSkeleton } from '../finance/FinanceLoadingSkeleton'
import { useToast } from '../../contexts/ToastContext'
import {
  fetchPayoutQueue,
  fetchPayoutApprovalRequests,
  createPayoutProposal,
  requestPayoutApproval,
  approvePayoutProposal,
  rejectPayoutProposal,
  checkIsOwner,
} from '../../services/payoutService'
import {
  fetchAdminWithdrawals,
  adminApproveWithdrawal,
  adminRejectWithdrawal,
  adminMarkWithdrawalPaid,
} from '../../services/walletService'
import {
  TOURNAMENT_PAYMENTS_SELECT,
  TOURNAMENT_REFUNDS_SELECT,
  GATEWAY_STATUS_FILTERS,
  buildCorrelatedGatewayLedger,
  buildCorrelatedRefundLedger,
  filterCorrelatedGatewayLedger,
  reconcileOrVerifyFamgatewayOrder,
  formatPaymentTimestamp as formatTimestamp,
  getGatewayStatusBadgeClass,
} from '../../services/tournamentPaymentService'

export default function FinanceDashboardView({ tournaments = [] }) {
  const { showSuccess, showError } = useToast()
  const [tournamentPayments, setTournamentPayments] = useState([])
  const [tournamentRefunds, setTournamentRefunds] = useState([])
  const [registrations, setRegistrations] = useState([])
  const [walletTxList, setWalletTxList] = useState([])
  const [walletPrizeLedger, setWalletPrizeLedger] = useState([])
  const [dbPayoutQueue, setDbPayoutQueue] = useState([])
  const [dbApprovalRequests, setDbApprovalRequests] = useState([])
  const [adminWithdrawals, setAdminWithdrawals] = useState([])
  const [currentUserId, setCurrentUserId] = useState(null)
  const [snapshotTimeMs, setSnapshotTimeMs] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [isOwnerSession, setIsOwnerSession] = useState(false)

  // Sub-navigation tabs: 'overview' | 'tournaments' | 'payouts' | 'withdrawals' | 'reconciliation' | 'audit'
  const [v2Tab, setV2Tab] = useState('overview')

  // Gateway & Refund Ledger Filters
  const [dateFilter, setDateFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [refundFilter, setRefundFilter] = useState('ALL')
  const [tournamentFilter, setTournamentFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 8

  // Inspect / Reconcile State
  const [reconcilingOrderId, setReconcilingOrderId] = useState(null)
  const [isSweepingGateway, setIsSweepingGateway] = useState(false)
  const [selectedGatewayOrder, setSelectedGatewayOrder] = useState(null)

  // Modal State for Reviewing / Creating Payout Proposals
  const [selectedPayoutItem, setSelectedPayoutItem] = useState(null)
  const [isProcessingAction, setIsProcessingAction] = useState(false)
  const [rejectionReasonInput, setRejectionReasonInput] = useState('')
  const [showRejectModal, setShowRejectModal] = useState(false)

  // Modal State for Admin Review of Player Withdrawals
  const [selectedWithdrawalForAction, setSelectedWithdrawalForAction] = useState(null)
  const [adminRejectReasonInput, setAdminRejectReasonInput] = useState('')
  const [showAdminRejectModal, setShowAdminRejectModal] = useState(false)
  const [adminPaymentRefInput, setAdminPaymentRefInput] = useState('')
  const [adminNotesInput, setAdminNotesInput] = useState('')
  const [showAdminMarkPaidModal, setShowAdminMarkPaidModal] = useState(false)
  const [isProcessingWithdrawal, setIsProcessingWithdrawal] = useState(false)

  const fetchFinanceData = useCallback(async ({ showSpinner = false } = {}) => {
    if (showSpinner) {
      setLoading(true)
    }
    try {
      if (!isSupabaseConfigured) {
        setTournamentPayments([])
        setTournamentRefunds([])
        setRegistrations([])
        setWalletTxList([])
        setDbPayoutQueue([])
        setDbApprovalRequests([])
        setAdminWithdrawals([])
        setIsOwnerSession(false)
        setCurrentUserId(null)
        setLoadError(null)
        return
      }

      const [
        ownerCheck,
        sessionRes,
        paymentsRes,
        refundsRes,
        regRes,
        walletRes,
        prizeLedgerRes,
        queueData,
        approvalData,
        withdrawalsRes,
      ] = await Promise.all([
        checkIsOwner(),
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
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('wallet_transactions')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('wallet_ledger')
          .select('id, amount, transaction_type, direction, created_at')
          .eq('transaction_type', 'PRIZE_CREDIT')
          .eq('direction', 'CREDIT'),
        fetchPayoutQueue(),
        fetchPayoutApprovalRequests(),
        fetchAdminWithdrawals(),
      ])

      if (paymentsRes.error) {
        console.warn('[FinanceDashboard] tournament_payments query warning:', paymentsRes.error.message)
      }
      if (refundsRes.error) {
        console.warn('[FinanceDashboard] tournament_refunds query warning:', refundsRes.error.message)
      }

      const normalizedWithdrawals = Array.isArray(withdrawalsRes)
        ? withdrawalsRes
        : withdrawalsRes?.data || []

      setIsOwnerSession(Boolean(ownerCheck))
      setCurrentUserId(sessionRes?.data?.session?.user?.id || null)
      setTournamentPayments(paymentsRes.data || [])
      setTournamentRefunds(refundsRes.data || [])
      setRegistrations(regRes.data || [])
      setWalletTxList(walletRes.data || [])
      setWalletPrizeLedger(prizeLedgerRes?.data || [])
      setDbPayoutQueue(queueData || [])
      setDbApprovalRequests(approvalData || [])
      setAdminWithdrawals(normalizedWithdrawals)
      setSnapshotTimeMs(Date.now())
      setLoadError(
        paymentsRes.error || refundsRes.error
          ? paymentsRes.error?.message || refundsRes.error?.message
          : null
      )
    } catch (err) {
      console.error('[Finance Dashboard Error]:', err)
      setLoadError('Failed to load live financial records.')
    } finally {
      setLoading(false)
    }
  }, [])

  // Initial Load + Realtime Sync (no synchronous setState inside useEffect body)
  useEffect(() => {
    let isMounted = true

    const initLoad = async () => {
      if (isMounted) {
        await fetchFinanceData({ showSpinner: false })
      }
    }
    initLoad()

    if (!isSupabaseConfigured) {
      return () => {
        isMounted = false
      }
    }

    const channel = supabase
      .channel('finance_p0_gateway_refund_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tournament_payments' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tournament_refunds' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tournament_registrations' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_transactions' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payout_queue' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payout_approval_requests' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tournaments' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_withdrawals' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_ledger' },
        () => fetchFinanceData({ showSpinner: false })
      )
      .subscribe()

    return () => {
      isMounted = false
      supabase.removeChannel(channel)
    }
  }, [fetchFinanceData])

  // Correlated FamGateway Payments + Refunds Ledgers
  const gatewayOrders = useMemo(
    () =>
      buildCorrelatedGatewayLedger({
        payments: tournamentPayments,
        refunds: tournamentRefunds,
        registrations,
        tournaments,
      }),
    [tournamentPayments, tournamentRefunds, registrations, tournaments]
  )

  const refundLedger = useMemo(
    () =>
      buildCorrelatedRefundLedger({
        refunds: tournamentRefunds,
        payments: tournamentPayments,
        registrations,
        tournaments,
      }),
    [tournamentRefunds, tournamentPayments, registrations, tournaments]
  )

  const filteredGatewayOrders = useMemo(
    () =>
      filterCorrelatedGatewayLedger(gatewayOrders, {
        statusFilter,
        refundFilter,
        tournamentFilter,
        dateFilter,
        searchQuery,
      }),
    [gatewayOrders, statusFilter, refundFilter, tournamentFilter, dateFilter, searchQuery]
  )

  // Executive Metric Calculations (Prize Credits/Payouts strictly separated from Entry-Fee Refunds)
  const metrics = useMemo(() => {
    const now = new Date()
    const todayStr = now.toDateString()
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    let grossGatewayCollection = 0
    let todayRev = 0
    let weekRev = 0
    let monthRev = 0

    let consumedCount = 0
    let verifiedCount = 0
    let unlinkedVerifiedCount = 0
    let pendingCount = 0
    let failedCount = 0
    let refundedStatusCount = 0

    gatewayOrders.forEach((order) => {
      const refTime = new Date(order.consumedAt || order.verifiedAt || order.createdAt || 0)
      if (order.status === 'CONSUMED' || order.status === 'VERIFIED') {
        grossGatewayCollection += order.amount
        if (order.status === 'CONSUMED') consumedCount += 1
        if (order.status === 'VERIFIED') {
          verifiedCount += 1
          if (order.isUnlinkedVerified) unlinkedVerifiedCount += 1
        }
        if (!Number.isNaN(refTime.getTime())) {
          if (refTime.toDateString() === todayStr) todayRev += order.amount
          if (refTime >= sevenDaysAgo) weekRev += order.amount
          if (refTime >= thirtyDaysAgo) monthRev += order.amount
        }
      } else if (order.status === 'PENDING') {
        pendingCount += 1
      } else if (order.status === 'FAILED') {
        failedCount += 1
      } else if (order.status === 'REFUNDED') {
        refundedStatusCount += 1
      }
    })

    // Entry-Fee Refunds separated by mechanism (NEVER commingled with Prize Payouts)
    let autoRefundCount = 0
    let autoRefundAmount = 0
    let cancelledRefundCount = 0
    let cancelledRefundAmount = 0
    let cancelledGatewayRefundAmount = 0

    const seenAutoPaymentIds = new Set()
    refundLedger.forEach((r) => {
      if (r.category === 'CAPACITY_VALIDATION_AUTO_REFUND') {
        autoRefundCount += 1
        autoRefundAmount += r.amount
        if (r.paymentId) seenAutoPaymentIds.add(r.paymentId)
      } else {
        cancelledRefundCount += 1
        cancelledRefundAmount += r.amount
        if (r.paymentId && r.correlatedPaymentStatus === 'CONSUMED') {
          cancelledGatewayRefundAmount += r.amount
        }
      }
    })

    // Include any REFUNDED payment rows that might lack a matching tournament_refunds row in count/total
    gatewayOrders.forEach((order) => {
      if (order.status === 'REFUNDED' && !seenAutoPaymentIds.has(order.id)) {
        autoRefundCount += 1
        autoRefundAmount += order.amount
      }
    })

    const totalEntryRefundsAmount = autoRefundAmount + cancelledRefundAmount
    const netRetainedGatewayCollection = Math.max(
      0,
      grossGatewayCollection - cancelledGatewayRefundAmount
    )

    // Strictly Prize Credits & Player Withdrawals (grounded in wallet_ledger & wallet_withdrawals)
    const ledgerPrizeTotal = walletPrizeLedger.reduce(
      (sum, entry) => sum + Number(entry.amount || 0),
      0
    )
    const legacyPrizeTotal = walletTxList.reduce((sum, w) => {
      if (w.type === 'Prize Credit' && w.status === 'Completed') {
        return sum + Number(w.amount || 0)
      }
      return sum
    }, 0)
    const totalPrizeCredited = walletPrizeLedger.length > 0 ? ledgerPrizeTotal : legacyPrizeTotal

    let totalPendingWithdrawals = 0
    let totalApprovedWithdrawals = 0
    adminWithdrawals.forEach((w) => {
      const amt = Number(w.amount || 0)
      if (w.status === 'PENDING' || w.status === 'APPROVED') {
        totalPendingWithdrawals += amt
      } else if (w.status === 'PAID') {
        totalApprovedWithdrawals += amt
      }
    })

    const pendingWithdrawalRequests = adminWithdrawals.filter(
      (w) => w.status === 'PENDING' || w.status === 'APPROVED'
    ).length

    return {
      grossGatewayCollection,
      netRetainedGatewayCollection,
      todayRev,
      weekRev,
      monthRev,
      settledCount: consumedCount + verifiedCount,
      consumedCount,
      verifiedCount,
      unlinkedVerifiedCount,
      pendingCount,
      failedCount,
      refundedStatusCount,
      autoRefundCount,
      autoRefundAmount,
      cancelledRefundCount,
      cancelledRefundAmount,
      totalEntryRefundsAmount,
      totalTournamentsCount: tournaments.length,
      totalPrizeCredited,
      totalPendingWithdrawals,
      totalApprovedWithdrawals,
      pendingWithdrawalRequests,
    }
  }, [gatewayOrders, refundLedger, walletTxList, walletPrizeLedger, adminWithdrawals, tournaments])

  // Tournament Revenue Table Calculations (grounded in real tournament_payments + tournament_refunds)
  const tournamentRevenueList = useMemo(() => {
    return tournaments.map((t) => {
      const rawFeeStr = String(t.entryFee || t.entry_fee || '0')
      const entryFee = parseInt(rawFeeStr.replace(/[^0-9]/g, ''), 10) || 0
      const maxSlots = Number(t.maxTeams || t.max_teams || 32)
      const prizePoolNum =
        parseInt(String(t.prizePool || t.prize_pool || '0').replace(/[^0-9]/g, ''), 10) || 0

      const tPayments = gatewayOrders.filter((p) => String(p.tournamentId) === String(t.id))
      const tRefunds = refundLedger.filter((r) => String(r.tournamentId) === String(t.id))
      const tRegs = registrations.filter(
        (r) => String(r.tournament_id) === String(t.id) && r.status !== 'Rejected'
      )

      const settledPayments = tPayments.filter(
        (p) => p.status === 'CONSUMED' || p.status === 'VERIFIED'
      )
      const pendingPayments = tPayments.filter((p) => p.status === 'PENDING').length

      // Only fall back to paid non-refunded registrations if the tournament predates tournament_payments rows
      const legacyPaidRegs =
        tPayments.length === 0 && entryFee > 0
          ? tRegs.filter(
              (r) =>
                r.payment_status === 'Paid' &&
                r.status !== 'Cancelled' &&
                r.payment_status !== 'Refunded'
            ).length
          : 0

      const paidCount = tPayments.length > 0 ? settledPayments.length : legacyPaidRegs
      const collectedAmount =
        tPayments.length > 0
          ? settledPayments.reduce((sum, p) => sum + p.amount, 0)
          : entryFee * legacyPaidRegs

      const refundedAmount = tRefunds.reduce((sum, r) => sum + r.amount, 0)
      const cancelledGatewayRefund = tRefunds
        .filter((r) => r.category === 'CANCELLED_TOURNAMENT_REFUND' && r.correlatedPaymentStatus === 'CONSUMED')
        .reduce((sum, r) => sum + r.amount, 0)
      const netCollectedAmount = Math.max(0, collectedAmount - cancelledGatewayRefund)

      const gatewayCharges = Math.round(netCollectedAmount * 0.02)
      const isCancelled = t.status === 'Cancelled'
      const isCompleted = t.status === 'Completed' || t.status === 'Ended'
      const pendingPayoutLiability = isCompleted ? prizePoolNum : 0
      const estimatedProfit = isCancelled
        ? netCollectedAmount - gatewayCharges
        : netCollectedAmount - prizePoolNum - gatewayCharges

      return {
        id: t.id,
        title: t.title || 'Tournament',
        game: 'Free Fire India',
        entryFee: entryFee > 0 ? `₹${entryFee}` : 'Free',
        entryFeeNum: entryFee,
        maxSlots,
        registeredPlayers: tRegs.length,
        successfulPayments: paidCount,
        pendingPayments,
        collectedAmount,
        refundedAmount,
        netCollectedAmount,
        prizePoolNum,
        prizePool: `₹${prizePoolNum.toLocaleString()}`,
        gatewayCharges,
        estimatedProfit,
        pendingPayoutLiability,
        status: t.status || 'Upcoming',
      }
    })
  }, [tournaments, gatewayOrders, refundLedger, registrations])

  // Real DB Winner Payout Queue ONLY (zero synthetic derivedFallback rows)
  const winnerPayoutQueue = useMemo(() => {
    const approvalMap = new Map(
      (Array.isArray(dbApprovalRequests) ? dbApprovalRequests : []).map((req) => [req.id, req])
    )
    return (Array.isArray(dbPayoutQueue) ? dbPayoutQueue : []).map((item) => {
      const tourney = tournaments.find((t) => String(t.id) === String(item.tournament_id))
      const approvalReq = item.approval_request_id
        ? approvalMap.get(item.approval_request_id) || null
        : null
      return {
        id: item.id,
        isDbRecord: true,
        tournamentId: item.tournament_id,
        tournamentTitle: tourney?.title || 'Tournament Match',
        game: 'Free Fire India',
        prizePool:
          parseInt(String(tourney?.prizePool || tourney?.prize_pool || '0').replace(/[^0-9]/g, ''), 10) ||
          0,
        winnerTeam: item.winner_game_ign || 'Unavailable',
        winnerGameUid: item.winner_game_uid || 'Unavailable',
        captainName: item.winner_game_ign || 'Unavailable',
        rank: item.rank || 1,
        payoutAmount: Number(item.payout_amount || 0),
        status: item.status || 'PENDING_REVIEW',
        idempotencyKey: item.idempotency_key,
        approvalRequestId: item.approval_request_id,
        approvalRequestStatus: approvalReq?.status || null,
        approvedBy: item.approved_by,
        approvedAt: item.approved_at,
        failureReason: item.failure_reason,
        createdAt: item.created_at ? new Date(item.created_at).toLocaleDateString() : 'Recent',
      }
    })
  }, [dbPayoutQueue, dbApprovalRequests, tournaments])

  // Financial Reconciliation & Anomaly Detection (8 Authoritative Checks)
  const reconciliationWarnings = useMemo(() => {
    const warnings = []
    const fiveMinutesMs = 5 * 60 * 1000
    const nowMs = snapshotTimeMs || 0

    // Check 1: Completed tournament missing real payout queue entry
    tournaments.forEach((t) => {
      if (t.status === 'Completed' || t.status === 'Ended') {
        const hasQueue = winnerPayoutQueue.some((q) => String(q.tournamentId) === String(t.id))
        if (!hasQueue) {
          warnings.push({
            id: `warn_no_queue_${t.id}`,
            type: 'VERIFIED_RESULT_WITHOUT_PAYOUT_QUEUE',
            severity: 'HIGH',
            title: 'Completed Tournament Lacks Winner Payout Queue Entry',
            description: `Tournament "${t.title}" is Completed but has no public.payout_queue record generated.`,
            tournamentId: t.id,
            amount:
              parseInt(String(t.prizePool || t.prize_pool || '0').replace(/[^0-9]/g, ''), 10) || 0,
          })
        }
      }
    })

    // Check 2: Paid non-free, non-refunded registration without verified gateway ref or CONSUMED payment link
    const consumedByRegId = new Set(
      gatewayOrders
        .filter((o) => o.status === 'CONSUMED' && o.registrationId)
        .map((o) => String(o.registrationId))
    )
    registrations.forEach((r) => {
      const tourney = tournaments.find((t) => String(t.id) === String(r.tournament_id))
      const fee =
        parseInt(String(tourney?.entryFee || tourney?.entry_fee || '0').replace(/[^0-9]/g, ''), 10) ||
        0
      if (
        fee > 0 &&
        r.payment_status === 'Paid' &&
        r.status !== 'Cancelled' &&
        !consumedByRegId.has(String(r.id))
      ) {
        const ref = String(r.payment_id || r.transaction_id || '').trim()
        if (!ref || ref.startsWith('UPI-') || ref.startsWith('pay_rzp_reg_')) {
          warnings.push({
            id: `warn_no_ref_${r.id}`,
            type: 'PAID_REGISTRATION_WITHOUT_VERIFIED_PAYMENT_REF',
            severity: 'HIGH',
            title: 'Paid Registration Lacks Authoritative Payment Evidence',
            description: `Registration ${r.id} (${r.team_name || 'Team'}) in "${tourney?.title || r.tournament_id}" has no linked CONSUMED tournament_payments row or valid gateway reference.`,
            tournamentId: r.tournament_id,
            amount: fee,
          })
        }
      }
    })

    // Check 3: Duplicate idempotency keys in payout queue
    const keyCounts = {}
    winnerPayoutQueue.forEach((q) => {
      if (q.idempotencyKey) {
        keyCounts[q.idempotencyKey] = (keyCounts[q.idempotencyKey] || 0) + 1
      }
    })
    Object.keys(keyCounts).forEach((key) => {
      if (keyCounts[key] > 1) {
        warnings.push({
          id: `warn_dup_key_${key}`,
          type: 'DUPLICATE_IDEMPOTENCY_KEY',
          severity: 'CRITICAL',
          title: 'Duplicate Idempotency Key Detected',
          description: `Idempotency Key "${key}" appears ${keyCounts[key]} times in payout_queue.`,
          amount: 0,
        })
      }
    })

    // Check 4: Approved payout without owner approval record
    winnerPayoutQueue.forEach((q) => {
      if (q.status === 'READY_FOR_EXECUTION' || q.status === 'APPROVED') {
        if (q.isDbRecord && !q.approvedBy && !q.approvalRequestId) {
          warnings.push({
            id: `warn_no_owner_appr_${q.id}`,
            type: 'APPROVED_PAYOUT_WITHOUT_OWNER_APPROVAL',
            severity: 'CRITICAL',
            title: 'Approved Payout Lacks Owner Signature Record',
            description: `Payout ${q.id} for "${q.tournamentTitle}" is ${q.status} without owner approval metadata.`,
            amount: q.payoutAmount,
          })
        }
      }
    })

    // Check 5: Payout amount exceeds prize pool
    winnerPayoutQueue.forEach((q) => {
      if (q.prizePool > 0 && q.payoutAmount > q.prizePool) {
        warnings.push({
          id: `warn_amount_mismatch_${q.id}`,
          type: 'PAYOUT_AMOUNT_MISMATCH',
          severity: 'HIGH',
          title: 'Payout Amount Exceeds Tournament Prize Pool',
          description: `Payout ₹${q.payoutAmount} exceeds "${q.tournamentTitle}" prize pool ₹${q.prizePool}.`,
          amount: q.payoutAmount - q.prizePool,
        })
      }
    })

    // Check 6: Unlinked VERIFIED FamGateway orders awaiting slot recovery or auto-refund
    gatewayOrders.forEach((o) => {
      if (o.isUnlinkedVerified) {
        warnings.push({
          id: `warn_unlinked_verified_${o.id}`,
          type: 'UNLINKED_VERIFIED_GATEWAY_ORDER',
          severity: 'HIGH',
          title: 'Verified Gateway Order Not Linked to Slot Registration',
          description: `Order ${o.providerOrderId} (UTR: ${o.utr || '—'}) is VERIFIED for ₹${o.amount} with registration_id = NULL${o.reviewReason ? ` (${o.reviewReason})` : ''}. Run Reconcile to recover or review refund.`,
          tournamentId: o.tournamentId,
          amount: o.amount,
        })
      }
    })

    // Check 7: Stale PENDING FamGateway orders (> 5 minutes old)
    if (nowMs > 0) {
      gatewayOrders.forEach((o) => {
        if (o.status === 'PENDING' && o.createdAt) {
          const ageMs = nowMs - new Date(o.createdAt).getTime()
          if (ageMs > fiveMinutesMs) {
            warnings.push({
              id: `warn_stale_pending_${o.id}`,
              type: 'STALE_PENDING_GATEWAY_ORDER',
              severity: 'MEDIUM',
              title: 'Stale PENDING Gateway Order (>5m)',
              description: `Order ${o.providerOrderId} in "${o.tournamentTitle}" is still PENDING since ${formatTimestamp(o.createdAt)}. Trigger Verify / Reconcile Order.`,
              tournamentId: o.tournamentId,
              amount: o.amount,
            })
          }
        }
      })
    }

    // Check 8: REFUNDED gateway payment missing tournament_refunds correlation or failed refund row
    gatewayOrders.forEach((o) => {
      if (o.status === 'REFUNDED' && !o.refundRecord) {
        warnings.push({
          id: `warn_missing_refund_row_${o.id}`,
          type: 'REFUNDED_PAYMENT_MISSING_REFUND_AUDIT',
          severity: 'HIGH',
          title: 'REFUNDED Payment Missing tournament_refunds Audit Row',
          description: `Order ${o.providerOrderId} has status REFUNDED without a linked public.tournament_refunds entry.`,
          tournamentId: o.tournamentId,
          amount: o.amount,
        })
      }
    })
    refundLedger.forEach((r) => {
      if (r.status !== 'COMPLETED') {
        warnings.push({
          id: `warn_incomplete_refund_${r.id}`,
          type: 'INCOMPLETE_TOURNAMENT_REFUND',
          severity: 'HIGH',
          title: `Tournament Refund Status: ${r.status}`,
          description: `Refund ${r.id} (${r.categoryLabel}) for "${r.tournamentTitle}" has status ${r.status}.`,
          tournamentId: r.tournamentId,
          amount: r.amount,
        })
      }
    })

    return warnings
  }, [tournaments, winnerPayoutQueue, registrations, gatewayOrders, refundLedger, snapshotTimeMs])

  // Pagination for FamGateway Ledger
  const totalPages = Math.max(1, Math.ceil(filteredGatewayOrders.length / pageSize))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedGatewayOrders = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredGatewayOrders.slice(start, start + pageSize)
  }, [filteredGatewayOrders, safePage])

  // Safe Edge Function Action: Reconcile / Verify single order (NO direct client .update())
  const handleVerifyOrReconcileOrder = async (orderRow) => {
    if (reconcilingOrderId || isSweepingGateway) return
    setReconcilingOrderId(orderRow.id)
    try {
      const result = await reconcileOrVerifyFamgatewayOrder({
        payment: orderRow,
        currentUserId,
      })
      showSuccess(result.message, `Edge Function: ${result.edgeFunction}`)
      await fetchFinanceData({ showSpinner: false })
    } catch (err) {
      showError(err.message || 'Failed to invoke payment reconciliation.', 'Reconciliation Error')
    } finally {
      setReconcilingOrderId(null)
    }
  }

  // Safe Edge Function Sweep: Reconcile all stale PENDING / orphan events
  const handleRunGatewaySweep = async () => {
    if (isSweepingGateway || reconcilingOrderId) return
    setIsSweepingGateway(true)
    try {
      const result = await reconcileOrVerifyFamgatewayOrder({
        payment: null,
        currentUserId,
      })
      showSuccess(result.message, 'FamGateway Reconciliation Complete')
      await fetchFinanceData({ showSpinner: false })
    } catch (err) {
      showError(err.message || 'Failed to run reconciliation sweep.', 'Reconciliation Error')
    } finally {
      setIsSweepingGateway(false)
    }
  }

  // RPC Actions: Create Proposal from Verified Result
  const handleCreateProposal = async (item) => {
    setIsProcessingAction(true)
    try {
      const res = await createPayoutProposal({
        tournamentId: item.tournamentId,
        sourceResultId: item.sourceResultId || null,
        winnerGameIgn: item.winnerTeam || item.captainName,
        winnerGameUid: item.winnerGameUid,
        rank: item.rank || 1,
        payoutAmount: item.payoutAmount,
        idempotencyKey: item.idempotencyKey,
      })

      if (res && res.success === false) {
        throw new Error(res.message || 'Failed to create payout queue proposal.')
      }

      showSuccess(
        `Payout proposal created for ${item.tournamentTitle}. Status: PENDING_REVIEW.`,
        'Proposal Created'
      )
      await fetchFinanceData({ showSpinner: false })
      setSelectedPayoutItem(null)
    } catch (err) {
      showError(err.message || 'Failed to create proposal.', 'RPC Error')
    } finally {
      setIsProcessingAction(false)
    }
  }

  // RPC Actions: Request Owner Approval
  const handleRequestOwnerApproval = async (payoutId) => {
    setIsProcessingAction(true)
    try {
      const res = await requestPayoutApproval(payoutId)
      if (res && res.success === false) {
        throw new Error(res.message || 'Failed to request owner approval.')
      }

      showSuccess(
        'Payout status advanced to AWAITING_OWNER_APPROVAL. Payout amount is now IMMUTABLE.',
        'Owner Approval Requested'
      )
      await fetchFinanceData({ showSpinner: false })
      setSelectedPayoutItem(null)
    } catch (err) {
      showError(err.message || 'Failed to request owner approval.', 'RPC Error')
    } finally {
      setIsProcessingAction(false)
    }
  }

  // RPC Actions: Approve Payout (Owner Role Only)
  const handleApprovePayout = async (payoutId, approvalRequestId) => {
    setIsProcessingAction(true)
    try {
      const res = await approvePayoutProposal(payoutId, approvalRequestId)
      if (res && res.success === false) {
        if (res.error_code === 'UNAUTHORIZED_OWNER_REQUIRED') {
          throw new Error('UNAUTHORIZED: Only platform owners can execute final payout approval.')
        }
        throw new Error(res.message || 'Failed to approve payout.')
      }

      showSuccess(
        'Payout approved by Owner. Status set to READY_FOR_EXECUTION (No money moved).',
        'Owner Approval Granted'
      )
      await fetchFinanceData({ showSpinner: false })
      setSelectedPayoutItem(null)
    } catch (err) {
      showError(err.message || 'Failed to approve payout.', 'Owner Authorization Error')
    } finally {
      setIsProcessingAction(false)
    }
  }

  // RPC Actions: Reject Payout
  const handleRejectPayoutSubmit = async () => {
    if (!selectedPayoutItem) return
    setIsProcessingAction(true)
    try {
      const res = await rejectPayoutProposal(
        selectedPayoutItem.id,
        rejectionReasonInput || 'Rejected by platform owner.'
      )
      if (res && res.success === false) {
        throw new Error(res.message || 'Failed to reject payout.')
      }

      showSuccess(
        `Payout ${selectedPayoutItem.id.slice(0, 6)} rejected and cancelled.`,
        'Payout Cancelled'
      )
      setShowRejectModal(false)
      setSelectedPayoutItem(null)
      setRejectionReasonInput('')
      await fetchFinanceData({ showSpinner: false })
    } catch (err) {
      showError(err.message || 'Failed to reject payout.', 'RPC Error')
    } finally {
      setIsProcessingAction(false)
    }
  }

  // Masking helpers for player withdrawal payout details
  const maskUpiForAdmin = (upi) => {
    if (!upi || typeof upi !== 'string') return '—'
    const parts = upi.split('@')
    if (parts.length !== 2) return upi
    const [handle, domain] = parts
    const visible = handle.slice(0, Math.min(2, handle.length))
    return `${visible}***@${domain}`
  }

  const maskAccountForAdmin = (acc) => {
    if (!acc || typeof acc !== 'string') return '—'
    const last4 = acc.slice(-4)
    return `••••••${last4}`
  }

  const formatAdminPayoutDetails = (method, details) => {
    if (!details) return '—'
    if (typeof details === 'string') return details
    if (method === 'UPI' || details.vpa || details.upi_id) {
      return `UPI: ${maskUpiForAdmin(details.vpa || details.upi_id)}`
    }
    if (method === 'BANK_TRANSFER' || details.account_number) {
      const bank = details.bank_name ? `${details.bank_name} ` : ''
      const holder = details.account_holder_name ? ` (${details.account_holder_name})` : ''
      return `${bank}${maskAccountForAdmin(details.account_number)}${holder}`
    }
    return JSON.stringify(details)
  }

  // Admin Withdrawal RPC Handlers
  const handleAdminApprove = async (withdrawal) => {
    setIsProcessingWithdrawal(true)
    try {
      const res = await adminApproveWithdrawal({
        withdrawalId: withdrawal.id,
        adminNotes: 'Approved for payout processing by platform admin.',
      })
      if (res && res.success === false) {
        throw new Error(res.message || res.error || 'Failed to approve withdrawal.')
      }

      showSuccess(
        `Withdrawal ${withdrawal.id.slice(0, 8)} approved. Awaiting manual payout & UTR record.`,
        'Withdrawal Approved'
      )
      await fetchFinanceData({ showSpinner: false })
    } catch (err) {
      showError(err.message || 'Failed to approve withdrawal.', 'RPC Error')
    } finally {
      setIsProcessingWithdrawal(false)
    }
  }

  const handleAdminRejectSubmit = async () => {
    if (!selectedWithdrawalForAction) return
    const reason = adminRejectReasonInput.trim()
    if (!reason) {
      showError(
        'Please enter a valid rejection reason for the player and audit trail.',
        'Reason Required'
      )
      return
    }

    setIsProcessingWithdrawal(true)
    try {
      const res = await adminRejectWithdrawal({
        withdrawalId: selectedWithdrawalForAction.id,
        rejectionReason: reason,
      })
      if (res && res.success === false) {
        throw new Error(res.message || res.error || 'Failed to reject withdrawal.')
      }

      showSuccess(
        `Withdrawal ${selectedWithdrawalForAction.id.slice(0, 8)} rejected. Funds returned to player wallet.`,
        'Withdrawal Rejected & Refunded'
      )
      setShowAdminRejectModal(false)
      setSelectedWithdrawalForAction(null)
      setAdminRejectReasonInput('')
      await fetchFinanceData({ showSpinner: false })
    } catch (err) {
      showError(err.message || 'Failed to reject withdrawal.', 'RPC Error')
    } finally {
      setIsProcessingWithdrawal(false)
    }
  }

  const handleAdminMarkPaidSubmit = async () => {
    if (!selectedWithdrawalForAction) return
    const utr = adminPaymentRefInput.trim()
    if (!utr) {
      showError('Please enter the bank UTR or payment reference number.', 'UTR Required')
      return
    }

    setIsProcessingWithdrawal(true)
    try {
      const res = await adminMarkWithdrawalPaid({
        withdrawalId: selectedWithdrawalForAction.id,
        paymentReference: utr,
        adminNotes: adminNotesInput.trim() || 'Paid via manual banking portal by admin.',
      })
      if (res && res.success === false) {
        throw new Error(res.message || res.error || 'Failed to mark withdrawal paid.')
      }

      showSuccess(
        `Withdrawal ${selectedWithdrawalForAction.id.slice(0, 8)} marked as PAID. Reference: ${utr}`,
        'Withdrawal Finalized'
      )
      setShowAdminMarkPaidModal(false)
      setSelectedWithdrawalForAction(null)
      setAdminPaymentRefInput('')
      setAdminNotesInput('')
      await fetchFinanceData({ showSpinner: false })
    } catch (err) {
      showError(err.message || 'Failed to mark withdrawal as paid.', 'RPC Error')
    } finally {
      setIsProcessingWithdrawal(false)
    }
  }

  // Export CSV strictly from live FamGateway + Refund Correlation data
  const handleExportCSV = () => {
    if (filteredGatewayOrders.length === 0) {
      showError('No gateway payment records match the current filter.', 'Nothing to Export')
      return
    }

    const headers = [
      'Order ID',
      'UTR / Settlement Ref',
      'Tournament ID',
      'Tournament Title',
      'User ID',
      'Registration ID',
      'Amount (INR)',
      'Gateway Status',
      'Refund Classification',
      'Refund Amount (INR)',
      'Refund Reason',
      'Created At',
      'Verified At',
      'Consumed At',
    ]

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`

    const rows = filteredGatewayOrders.map((order) => [
      escapeCsv(order.providerOrderId || ''),
      escapeCsv(order.utr || ''),
      escapeCsv(order.tournamentId || ''),
      escapeCsv(order.tournamentTitle || ''),
      escapeCsv(order.userId || ''),
      escapeCsv(order.registrationId || 'UNLINKED'),
      order.amount,
      escapeCsv(order.status),
      escapeCsv(order.refundLabel),
      order.refundRecord ? Number(order.refundRecord.amount || 0) : 0,
      escapeCsv(order.refundReason || ''),
      escapeCsv(order.createdAt || ''),
      escapeCsv(order.verifiedAt || ''),
      escapeCsv(order.consumedAt || ''),
    ])

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const link = document.createElement('a')
    link.setAttribute('href', encodeURI(csvContent))
    link.setAttribute('download', `MJ_ESPORTS_FamGateway_Ledger_${Date.now()}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="space-y-6 font-mono text-xs text-white">
      {/* 1. SAFETY LOCK & GOVERNANCE BANNER */}
      <div className="bg-[#141414] border border-white/10 border-l-4 border-l-[#f29a38] rounded-none p-4 sm:p-5 relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-none bg-[#181818] border border-[#f29a38]/40 flex items-center justify-center text-[#f29a38] shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-none text-[10px] font-headline font-black uppercase bg-[#f29a38]/15 text-[#f29a38] border border-[#f29a38]/40 tracking-wider">
                  FINANCE GOVERNANCE LOCK
                </span>
                <span className="px-2 py-0.5 rounded-none text-[10px] font-bold uppercase bg-[#090909] text-[#f5c518] border border-white/10">
                  FAMGATEWAY LEDGER ACTIVE
                </span>
                <span className="px-2 py-0.5 rounded-none text-[10px] font-bold uppercase bg-[#090909] text-red-400 border border-red-500/40">
                  REAL AUTO-PAYOUTS: DISABLED
                </span>
                <span
                  className={`px-2 py-0.5 rounded-none text-[10px] font-extrabold uppercase border flex items-center gap-1 ${
                    isOwnerSession
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                      : 'bg-[#f5c518]/10 text-[#f5c518] border-[#f5c518]/40'
                  }`}
                >
                  {isOwnerSession ? (
                    <Crown className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Shield className="w-3 h-3 text-[#f5c518]" />
                  )}
                  ROLE: {isOwnerSession ? 'OWNER' : 'ADMIN'}
                </span>
              </div>
              <p className="text-xs text-[#a3a3a3] mt-1.5 font-sans">
                Entry-fee collections and wallet refunds are strictly separated from winner prize payouts. Payment verification runs exclusively via server Edge Functions.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunGatewaySweep}
              disabled={isSweepingGateway || Boolean(reconcilingOrderId)}
              className="px-3.5 py-2.5 bg-[#f5c518] hover:bg-[#ffdc4b] active:bg-[#f29a38] text-[#090909] rounded-none text-xs font-headline font-black uppercase tracking-wider transition-colors flex items-center gap-1.5 min-h-[44px] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSweepingGateway ? 'animate-spin' : ''}`} />
              <span>{isSweepingGateway ? 'Reconciling...' : 'Reconcile Gateway'}</span>
            </button>
            <button
              type="button"
              onClick={() => fetchFinanceData({ showSpinner: true })}
              disabled={loading}
              className="px-3.5 py-2.5 bg-[#181818] hover:bg-[#090909] border border-white/15 hover:border-[#f5c518] text-[#f5c518] rounded-none text-xs font-bold uppercase transition-colors flex items-center gap-1.5 min-h-[44px] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Ledger</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3.5 py-2.5 bg-[#181818] hover:bg-[#090909] border border-white/15 hover:border-[#f5c518] text-white hover:text-[#f5c518] rounded-none text-xs font-bold uppercase transition-colors flex items-center gap-1.5 min-h-[44px] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#f5c518]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {loadError && (
        <div className="bg-red-950/40 border border-red-500/40 rounded-none p-3.5 text-xs text-red-300 flex items-center gap-2 font-sans">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* 2. SUB-NAV NAVIGATION TABS */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-2.5 overflow-x-auto text-xs font-bold">
        {[
          { id: 'overview', label: 'Gateway & Refunds Center', icon: Layers },
          { id: 'tournaments', label: 'Tournament Snapshots', icon: Trophy },
          {
            id: 'payouts',
            label: 'Winner Payout Queue',
            icon: UserCheck,
            count: winnerPayoutQueue.length,
          },
          {
            id: 'withdrawals',
            label: 'User Withdrawals',
            icon: ArrowUpRight,
            count: metrics.pendingWithdrawalRequests,
          },
          {
            id: 'reconciliation',
            label: 'Reconciliation & Anomalies',
            icon: ShieldAlert,
            count: reconciliationWarnings.length,
          },
          { id: 'audit', label: 'Ledger & Security Audit', icon: Shield },
        ].map((tab) => {
          const Icon = tab.icon
          const isActive = v2Tab === tab.id
          return (
            <button
              key={`fin-tab-${tab.id}`}
              type="button"
              onClick={() => setV2Tab(tab.id)}
              className={`px-4 py-2.5 rounded-none text-xs font-headline font-bold uppercase tracking-wider transition-all flex items-center gap-2 whitespace-nowrap min-h-[44px] cursor-pointer ${
                isActive
                  ? 'bg-[#f5c518] text-[#090909] font-black'
                  : 'text-[#a3a3a3] hover:text-white bg-[#181818] hover:bg-[#141414] border border-white/10'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-none text-[10px] font-mono ${
                    isActive
                      ? 'bg-[#090909] text-[#f5c518]'
                      : 'bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {loading ? (
        <FinanceLoadingSkeleton />
      ) : (
        <>
          {/* TAB 1: GATEWAY ORDERS & REFUNDS COMMAND CENTER */}
          {v2Tab === 'overview' && (
            <div className="space-y-8">
              {/* Executive KPI Cards (Strict Separation of Collections, Entry Refunds & Prize Payouts) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#141414] border border-white/10 border-l-4 border-l-[#f5c518] rounded-none p-5 space-y-2">
                  <span className="text-[10px] text-[#a3a3a3] uppercase tracking-widest block font-bold">
                    GROSS GATEWAY COLLECTION
                  </span>
                  <div className="text-2xl font-black text-[#f5c518]">
                    ₹{metrics.grossGatewayCollection.toLocaleString()}
                  </div>
                  <span className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {metrics.consumedCount} Consumed · {metrics.verifiedCount} Verified
                  </span>
                </div>

                <div className="bg-[#141414] border border-white/10 border-l-4 border-l-[#f29a38] rounded-none p-5 space-y-2">
                  <span className="text-[10px] text-[#a3a3a3] uppercase tracking-widest block font-bold">
                    ENTRY-FEE REFUNDS ISSUED
                  </span>
                  <div className="text-2xl font-black text-[#f29a38]">
                    ₹{metrics.totalEntryRefundsAmount.toLocaleString()}
                  </div>
                  <span className="text-[11px] text-[#a3a3a3] font-sans block">
                    {metrics.autoRefundCount} Auto-Refunds (₹{metrics.autoRefundAmount.toLocaleString()}) ·{' '}
                    {metrics.cancelledRefundCount} Cancelled (₹{metrics.cancelledRefundAmount.toLocaleString()})
                  </span>
                </div>

                <div className="bg-[#141414] border border-white/10 border-l-4 border-l-[#f5c518] rounded-none p-5 space-y-2">
                  <span className="text-[10px] text-[#a3a3a3] uppercase tracking-widest block font-bold">
                    GATEWAY ATTENTION QUEUE
                  </span>
                  <div className="text-2xl font-black text-white">
                    {metrics.pendingCount + metrics.unlinkedVerifiedCount}
                  </div>
                  <span className="text-[11px] text-[#f29a38] font-semibold block">
                    {metrics.pendingCount} Pending · {metrics.unlinkedVerifiedCount} Unlinked Verified ·{' '}
                    {metrics.failedCount} Failed
                  </span>
                </div>

                <div className="bg-[#141414] border border-white/10 border-l-4 border-l-emerald-500 rounded-none p-5 space-y-2">
                  <span className="text-[10px] text-[#a3a3a3] uppercase tracking-widest block font-bold">
                    PRIZE CREDITS (SEPARATE FROM REFUNDS)
                  </span>
                  <div className="text-2xl font-black text-emerald-400">
                    ₹{metrics.totalPrizeCredited.toLocaleString()}
                  </div>
                  <span className="text-[11px] text-[#a3a3a3] block">
                    {winnerPayoutQueue.length} Queue Entry(s) · Net Retained Entry: ₹
                    {metrics.netRetainedGatewayCollection.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Status & Refund Correlation Breakdown Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center">
                  <span className="text-[10px] text-[#a3a3a3] block">CONSUMED</span>
                  <span className="font-black text-emerald-400 text-base">{metrics.consumedCount}</span>
                </div>
                <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center">
                  <span className="text-[10px] text-[#a3a3a3] block">PENDING</span>
                  <span className="font-black text-[#f29a38] text-base">{metrics.pendingCount}</span>
                </div>
                <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center">
                  <span className="text-[10px] text-[#a3a3a3] block">UNLINKED VERIFIED</span>
                  <span className="font-black text-[#f5c518] text-base">
                    {metrics.unlinkedVerifiedCount}
                  </span>
                </div>
                <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center">
                  <span className="text-[10px] text-[#a3a3a3] block">AUTO-REFUND (REFUNDED)</span>
                  <span className="font-black text-[#f29a38] text-base">
                    {metrics.autoRefundCount}
                  </span>
                </div>
                <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center">
                  <span className="text-[10px] text-[#a3a3a3] block">CANCELLED REFUNDS</span>
                  <span className="font-black text-[#f29a38] text-base">
                    {metrics.cancelledRefundCount}
                  </span>
                </div>
                <div className="bg-[#181818] p-3 rounded-none border border-white/10 text-center">
                  <span className="text-[10px] text-[#a3a3a3] block">FAILED</span>
                  <span className="font-black text-red-400 text-base">{metrics.failedCount}</span>
                </div>
              </div>

              {/* Settlement Health & Entry-Fee Refund Separation Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-[#f5c518]" />
                      <span>Refund Mechanism Split</span>
                    </h3>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-[#181818] border border-white/10 rounded-none space-y-1">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-[#f29a38]">Capacity / Validation Auto-Refunds</span>
                        <span className="text-white">₹{metrics.autoRefundAmount.toLocaleString()}</span>
                      </div>
                      <p className="text-[11px] text-[#a3a3a3] font-sans">
                        `tournament_payments.status = &apos;REFUNDED&apos;` via `refund_unregistered_verified_payment`.
                      </p>
                    </div>
                    <div className="p-3 bg-[#181818] border border-white/10 rounded-none space-y-1">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-[#f5c518]">Cancelled Tournament Refunds</span>
                        <span className="text-white">
                          ₹{metrics.cancelledRefundAmount.toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#a3a3a3] font-sans">
                        Original `CONSUMED` payments remain preserved; `tournament_refunds` records credit via `cancel_tournament_and_refund`.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2">
                      <BarChart2 className="w-4 h-4 text-emerald-400" />
                      <span>Order Settlement Rate</span>
                    </h3>
                  </div>

                  {(() => {
                    const totalOrders = gatewayOrders.length
                    const settledPct =
                      totalOrders > 0 ? Math.round((metrics.settledCount / totalOrders) * 100) : 0
                    return (
                      <div className="space-y-3 pt-1">
                        <div className="flex items-baseline justify-between">
                          <span className="text-3xl font-black text-emerald-400">{settledPct}%</span>
                          <span className="text-xs text-[#a3a3a3]">
                            {metrics.settledCount} / {totalOrders} Settled Orders
                          </span>
                        </div>
                        <div className="w-full h-3 bg-[#090909] rounded-none overflow-hidden border border-white/10">
                          <div
                            className="h-full bg-emerald-500"
                            style={{ width: `${settledPct}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-[#a3a3a3] font-sans">
                          Live count of `VERIFIED` and `CONSUMED` rows across `public.tournament_payments`.
                        </p>
                      </div>
                    )
                  })()}
                </div>

                <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2">
                      <Percent className="w-4 h-4 text-[#f5c518]" />
                      <span>Net Collection Summary</span>
                    </h3>
                  </div>

                  {(() => {
                    const totalGatewayFees = Math.round(metrics.netRetainedGatewayCollection * 0.02)
                    const netAfterFee = metrics.netRetainedGatewayCollection - totalGatewayFees
                    return (
                      <div className="space-y-2 pt-1 text-xs">
                        <div className="flex justify-between py-1 border-b border-white/10">
                          <span className="text-[#a3a3a3]">Gross Gateway Collection:</span>
                          <span className="font-bold text-white">
                            ₹{metrics.grossGatewayCollection.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between py-1 border-b border-white/10">
                          <span className="text-[#a3a3a3]">Cancelled Gateway Refunds:</span>
                          <span className="font-bold text-[#f29a38]">
                            -₹
                            {(
                              metrics.grossGatewayCollection - metrics.netRetainedGatewayCollection
                            ).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between py-1 border-b border-white/10">
                          <span className="text-[#a3a3a3]">24h Settled Volume:</span>
                          <span className="font-bold text-emerald-400">
                            ₹{metrics.todayRev.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between py-1 pt-2 font-bold text-sm">
                          <span className="text-[#f5c518]">Net After 2% Est. Buffer:</span>
                          <span className="text-[#f5c518]">₹{netAfterFee.toLocaleString()}</span>
                        </div>
                      </div>
                    )
                  })()}
                </div>
              </div>

              {/* LIVE FAMGATEWAY PAYMENT ORDERS (public.tournament_payments + correlated tournament_refunds) */}
              <div className="bg-[#141414] border border-white/10 rounded-none p-4 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
                  <div className="flex items-start sm:items-center gap-2.5">
                    <CreditCard className="w-5 h-5 text-[#f5c518] shrink-0 mt-0.5 sm:mt-0" />
                    <div>
                      <h2 className="text-lg font-headline font-black text-white uppercase tracking-wider">
                        FAMGATEWAY PAYMENT ORDERS LEDGER
                      </h2>
                      <p className="text-[11px] text-[#a3a3a3] font-sans">
                        Live `public.tournament_payments` correlated with `public.tournament_refunds`. Reconcile `PENDING` or unlinked `VERIFIED` rows safely via Edge Functions.
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-[#a3a3a3] shrink-0">
                    Showing {filteredGatewayOrders.length} / {gatewayOrders.length} Orders
                  </span>
                </div>

                {/* Status Filter Pills (ALL, PENDING, VERIFIED, CONSUMED, REFUNDED, FAILED) */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {GATEWAY_STATUS_FILTERS.map((st) => {
                    const count =
                      st === 'ALL'
                        ? gatewayOrders.length
                        : gatewayOrders.filter((o) => o.status === st).length
                    const isActive = statusFilter === st
                    return (
                      <button
                        key={`gw-status-${st}`}
                        type="button"
                        onClick={() => {
                          setStatusFilter(st)
                          setCurrentPage(1)
                        }}
                        className={`px-3.5 py-2 rounded-none text-xs font-headline font-bold uppercase tracking-wider whitespace-nowrap min-h-[44px] cursor-pointer transition-colors border ${
                          isActive
                            ? 'bg-[#f5c518] text-[#090909] border-[#f5c518] font-black'
                            : 'bg-[#181818] text-[#a3a3a3] hover:text-white border-white/10'
                        }`}
                      >
                        {st} ({count})
                      </button>
                    )
                  })}
                </div>

                {/* Filter Controls Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="relative lg:col-span-2">
                    <Search className="w-4 h-4 text-[#a3a3a3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value)
                        setCurrentPage(1)
                      }}
                      placeholder="Search Order ID, UTR, User ID, Registration ID, Team..."
                      className="w-full pl-9 pr-3 py-2.5 bg-[#090909] border border-white/15 rounded-none text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-[#f5c518] min-h-[44px]"
                    />
                  </div>

                  <select
                    value={refundFilter}
                    onChange={(e) => {
                      setRefundFilter(e.target.value)
                      setCurrentPage(1)
                    }}
                    aria-label="Filter by refund type"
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

                  <select
                    value={tournamentFilter}
                    onChange={(e) => {
                      setTournamentFilter(e.target.value)
                      setCurrentPage(1)
                    }}
                    aria-label="Filter by tournament"
                    className="bg-[#090909] border border-white/15 text-white text-xs py-2.5 px-3 rounded-none focus:outline-none focus:border-[#f5c518] uppercase min-h-[44px]"
                  >
                    <option value="ALL">ALL TOURNAMENTS</option>
                    {tournaments.map((t) => (
                      <option key={`tf-${t.id}`} value={t.id}>
                        {t.title || t.id}
                      </option>
                    ))}
                  </select>

                  <select
                    value={dateFilter}
                    onChange={(e) => {
                      setDateFilter(e.target.value)
                      setCurrentPage(1)
                    }}
                    aria-label="Filter by date range"
                    className="bg-[#090909] border border-white/15 text-white text-xs py-2.5 px-3 rounded-none focus:outline-none focus:border-[#f5c518] uppercase min-h-[44px]"
                  >
                    <option value="ALL">ALL DATES</option>
                    <option value="TODAY">TODAY</option>
                    <option value="WEEK">LAST 7 DAYS</option>
                    <option value="MONTH">LAST 30 DAYS</option>
                  </select>
                </div>

                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                        <th className="p-3 pl-4">Order ID &amp; UTR</th>
                        <th className="p-3">Tournament</th>
                        <th className="p-3">User / Registration</th>
                        <th className="p-3 text-right">Amount</th>
                        <th className="p-3 text-center">Gateway Status &amp; Refund Correlation</th>
                        <th className="p-3">Timestamps</th>
                        <th className="p-3 text-right pr-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {paginatedGatewayOrders.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-[#a3a3a3] font-sans">
                            No `tournament_payments` records match the selected filters.
                          </td>
                        </tr>
                      ) : (
                        paginatedGatewayOrders.map((order) => (
                          <tr key={`gw-row-${order.id}`} className="hover:bg-[#181818] transition-colors">
                            <td className="p-3 pl-4 space-y-0.5">
                              <span className="font-bold text-[#f5c518] block">
                                {order.providerOrderId || '—'}
                              </span>
                              <span className="text-[11px] text-[#a3a3a3] block">
                                UTR:{' '}
                                <span className={order.utr ? 'text-white font-bold' : 'text-[#a3a3a3]'}>
                                  {order.utr || '—'}
                                </span>
                              </span>
                              <span className="text-[10px] text-[#a3a3a3] block">
                                {order.provider}
                              </span>
                            </td>

                            <td className="p-3 max-w-[190px]">
                              <span className="font-bold text-white block truncate">
                                {order.tournamentTitle}
                              </span>
                              <span className="text-[10px] text-[#a3a3a3] block truncate">
                                ID: {order.tournamentId}
                              </span>
                            </td>

                            <td className="p-3 space-y-0.5 max-w-[200px]">
                              <span className="text-white block truncate" title={order.userId}>
                                User: {order.userId ? `${order.userId.slice(0, 8)}…` : '—'}
                              </span>
                              {order.teamName && (
                                <span className="text-[11px] text-[#f5c518] font-bold block truncate">
                                  {order.teamName}
                                </span>
                              )}
                              <span
                                className={`text-[10px] block truncate ${
                                  order.registrationId ? 'text-emerald-400' : 'text-[#f29a38]'
                                }`}
                                title={order.registrationId || 'Not linked'}
                              >
                                Reg:{' '}
                                {order.registrationId
                                  ? `${String(order.registrationId).slice(0, 8)}…`
                                  : 'UNLINKED'}
                              </span>
                            </td>

                            <td className="p-3 text-right font-black text-emerald-400 whitespace-nowrap">
                              ₹{order.amount.toLocaleString()}
                            </td>

                            <td className="p-3 text-center space-y-1">
                              <div>
                                <span
                                  className={`px-2 py-0.5 rounded-none text-[10px] font-extrabold uppercase border inline-block ${getGatewayStatusBadgeClass(
                                    order.status
                                  )}`}
                                >
                                  {order.status}
                                </span>
                              </div>
                              {order.isUnlinkedVerified && (
                                <span className="px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#f5c518]/15 text-[#f5c518] border border-[#f5c518]/40 inline-block">
                                  UNLINKED SLOT
                                </span>
                              )}
                              {order.refundCategory === 'CAPACITY_VALIDATION_AUTO_REFUND' && (
                                <span className="px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40 inline-block">
                                  AUTO-REFUND
                                </span>
                              )}
                              {order.refundCategory === 'CANCELLED_TOURNAMENT_REFUND' && (
                                <span className="px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40 inline-block">
                                  CANCELLED REFUND
                                </span>
                              )}
                            </td>

                            <td className="p-3 text-[11px] text-[#a3a3a3] space-y-0.5 whitespace-nowrap">
                              <div>Created: {formatTimestamp(order.createdAt)}</div>
                              {order.verifiedAt && (
                                <div className="text-[#f5c518]">
                                  Verified: {formatTimestamp(order.verifiedAt)}
                                </div>
                              )}
                              {order.consumedAt && (
                                <div className="text-emerald-400">
                                  Consumed: {formatTimestamp(order.consumedAt)}
                                </div>
                              )}
                            </td>

                            <td className="p-3 text-right pr-4">
                              <div className="flex items-center justify-end gap-2">
                                {order.needsReconcileAction && (
                                  <button
                                    type="button"
                                    onClick={() => handleVerifyOrReconcileOrder(order)}
                                    disabled={
                                      reconcilingOrderId === order.id || isSweepingGateway
                                    }
                                    className="px-3 py-2 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] rounded-none text-[10px] font-headline font-black uppercase tracking-wider transition-colors min-h-[44px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <RefreshCw
                                      className={`w-3.5 h-3.5 ${
                                        reconcilingOrderId === order.id ? 'animate-spin' : ''
                                      }`}
                                    />
                                    <span>Verify / Reconcile Order</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedGatewayOrder(order)}
                                  className="px-2.5 py-2 bg-[#181818] hover:bg-[#090909] border border-white/15 hover:border-[#f5c518] text-white hover:text-[#f5c518] rounded-none min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                                  title="Inspect Order Metadata"
                                  aria-label={`Inspect order ${order.providerOrderId}`}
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

                {/* Mobile Cards (< 1024px) */}
                <div className="block lg:hidden space-y-3">
                  {paginatedGatewayOrders.length === 0 ? (
                    <div className="p-6 text-center bg-[#090909] border border-white/10 rounded-none text-[#a3a3a3] font-sans">
                      No `tournament_payments` records match the selected filters.
                    </div>
                  ) : (
                    paginatedGatewayOrders.map((order) => (
                      <div
                        key={`gw-mob-${order.id}`}
                        className="bg-[#181818] border border-white/10 rounded-none p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[#f5c518] font-bold block">
                              {order.providerOrderId || '—'}
                            </span>
                            <span className="text-[11px] text-[#a3a3a3] block">
                              UTR: {order.utr || '—'}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-none text-[10px] font-extrabold uppercase border ${getGatewayStatusBadgeClass(
                              order.status
                            )}`}
                          >
                            {order.status}
                          </span>
                        </div>

                        <div className="text-xs">
                          <div className="font-bold text-white">{order.tournamentTitle}</div>
                          <div className="text-[11px] text-[#a3a3a3]">
                            Amount: <span className="text-emerald-400 font-bold">₹{order.amount}</span>{' '}
                            · Reg: {order.registrationId ? `${String(order.registrationId).slice(0, 8)}…` : 'UNLINKED'}
                          </div>
                          {order.refundCategory !== 'NONE' && (
                            <div className="text-[11px] text-[#f29a38] font-bold mt-1">
                              {order.refundLabel}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {order.needsReconcileAction && (
                            <button
                              type="button"
                              onClick={() => handleVerifyOrReconcileOrder(order)}
                              disabled={reconcilingOrderId === order.id || isSweepingGateway}
                              className="flex-1 px-3 py-2.5 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] rounded-none text-xs font-headline font-black uppercase min-h-[44px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  reconcilingOrderId === order.id ? 'animate-spin' : ''
                                }`}
                              />
                              <span>Verify / Reconcile Order</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedGatewayOrder(order)}
                            className="px-4 py-2.5 bg-[#090909] border border-white/15 text-white hover:text-[#f5c518] rounded-none text-xs font-bold uppercase min-h-[44px] cursor-pointer"
                          >
                            Inspect
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Pagination Bar */}
                {totalPages > 1 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/10">
                    <span className="text-[11px] text-[#a3a3a3]">
                      Page {safePage} of {totalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safePage <= 1}
                        className="px-4 py-2 bg-[#181818] border border-white/15 text-white hover:border-[#f5c518] rounded-none text-xs font-bold uppercase min-h-[44px] cursor-pointer disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safePage >= totalPages}
                        className="px-4 py-2 bg-[#181818] border border-white/15 text-white hover:border-[#f5c518] rounded-none text-xs font-bold uppercase min-h-[44px] cursor-pointer disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* CORRELATED ENTRY-FEE REFUNDS LEDGER (public.tournament_refunds) */}
              <div className="bg-[#141414] border border-white/10 border-t-2 border-t-[#f29a38] rounded-none p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                  <div className="flex items-start sm:items-center gap-2.5">
                    <RotateCcw className="w-5 h-5 text-[#f29a38] shrink-0 mt-0.5 sm:mt-0" />
                    <div>
                      <h2 className="text-base font-headline font-black text-white uppercase tracking-wider">
                        ENTRY-FEE REFUNDS LEDGER (`public.tournament_refunds`)
                      </h2>
                      <p className="text-[11px] text-[#a3a3a3] font-sans">
                        Strictly isolated from prize payouts. Correlates auto-refunded unlinked orders (`status = REFUNDED`) vs cancelled tournament refunds (`status = CONSUMED` + `tournament_refunds`).
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1 bg-[#181818] border border-[#f29a38]/40 text-[#f29a38] rounded-none font-bold text-xs shrink-0">
                    {refundLedger.length} Refund Record(s)
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                        <th className="p-3 pl-4">Classification</th>
                        <th className="p-3">Tournament</th>
                        <th className="p-3">Order / Orig Ref</th>
                        <th className="p-3">Gateway State</th>
                        <th className="p-3 text-right">Refund Amount</th>
                        <th className="p-3">Reason</th>
                        <th className="p-3 text-right pr-4">Completed At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {refundLedger.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-[#a3a3a3] font-sans">
                            No entry-fee refund rows recorded in `public.tournament_refunds`.
                          </td>
                        </tr>
                      ) : (
                        refundLedger.map((r) => (
                          <tr key={`ref-row-${r.id}`} className="hover:bg-[#181818] transition-colors">
                            <td className="p-3 pl-4">
                              <span
                                className={`px-2 py-0.5 rounded-none text-[10px] font-extrabold uppercase border inline-block ${
                                  r.category === 'CAPACITY_VALIDATION_AUTO_REFUND'
                                    ? 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/50'
                                    : 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                                }`}
                              >
                                {r.categoryLabel}
                              </span>
                              <span className="text-[10px] text-[#a3a3a3] block mt-0.5">
                                {r.sourceRpc}
                              </span>
                            </td>
                            <td className="p-3 font-bold text-white max-w-[180px] truncate">
                              {r.tournamentTitle}
                            </td>
                            <td className="p-3 space-y-0.5">
                              <span className="text-[#f5c518] font-bold block">
                                {r.providerOrderId || r.originalPaymentReference || '—'}
                              </span>
                              {r.utr && (
                                <span className="text-[10px] text-[#a3a3a3] block">UTR: {r.utr}</span>
                              )}
                            </td>
                            <td className="p-3">
                              {r.correlatedPaymentStatus ? (
                                <span
                                  className={`px-2 py-0.5 rounded-none text-[10px] font-bold uppercase border ${getGatewayStatusBadgeClass(
                                    r.correlatedPaymentStatus
                                  )}`}
                                >
                                  {r.correlatedPaymentStatus}
                                </span>
                              ) : (
                                <span className="text-[#a3a3a3]">{r.paymentMethod}</span>
                              )}
                            </td>
                            <td className="p-3 text-right font-black text-[#f29a38]">
                              ₹{r.amount.toLocaleString()}
                            </td>
                            <td className="p-3 font-sans text-[#a3a3a3] max-w-[240px]">
                              {r.reason}
                            </td>
                            <td className="p-3 text-right pr-4 text-[#a3a3a3] whitespace-nowrap">
                              {formatTimestamp(r.completedAt || r.createdAt)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: TOURNAMENT FINANCIAL SNAPSHOT & PRIZE POOL MODEL */}
          {v2Tab === 'tournaments' && (
            <div className="space-y-6">
              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-base font-headline font-black text-white uppercase flex items-center gap-2">
                      <Trophy className="w-5 h-5 text-[#f29a38]" />
                      <span>TOURNAMENT FINANCIAL SNAPSHOT &amp; PRIZE LIABILITIES</span>
                    </h2>
                    <p className="text-xs text-[#a3a3a3] mt-0.5 font-sans">
                      Grounded in `tournament_payments` inflows and `tournament_refunds` outflows per tournament.
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-[#f5c518]/10 border border-[#f5c518]/35 text-[#f5c518] rounded-none font-bold text-xs">
                    {tournamentRevenueList.length} Tournaments Tracked
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                        <th className="p-3 pl-4">Tournament</th>
                        <th className="p-3 text-center">Entry Fee</th>
                        <th className="p-3 text-center">Paid Orders / Slots</th>
                        <th className="p-3 text-right">Gross Collected</th>
                        <th className="p-3 text-right">Refunds Issued</th>
                        <th className="p-3 text-right">Prize Pool</th>
                        <th className="p-3 text-right">Gateway 2%</th>
                        <th className="p-3 text-right">Prize Liability</th>
                        <th className="p-3 text-right pr-4">Est. Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {tournamentRevenueList.map((t) => (
                        <tr key={`t-snap-${t.id}`} className="hover:bg-[#181818] transition-colors">
                          <td className="p-3 pl-4 font-bold text-white max-w-[200px] truncate">
                            {t.title}
                            <span className="block text-[10px] text-[#a3a3a3] font-normal">
                              {t.status}
                            </span>
                          </td>
                          <td className="p-3 text-center font-bold text-white">{t.entryFee}</td>
                          <td className="p-3 text-center font-bold text-emerald-400">
                            {t.successfulPayments} / {t.maxSlots}
                          </td>
                          <td className="p-3 text-right font-extrabold text-[#f5c518]">
                            ₹{t.collectedAmount.toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-bold text-[#f29a38]">
                            ₹{t.refundedAmount.toLocaleString()}
                          </td>
                          <td className="p-3 text-right text-[#a3a3a3] font-bold">{t.prizePool}</td>
                          <td className="p-3 text-right text-red-400">
                            ₹{t.gatewayCharges.toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-bold text-[#f5c518]">
                            ₹{t.pendingPayoutLiability.toLocaleString()}
                          </td>
                          <td
                            className={`p-3 text-right pr-4 font-black text-sm ${
                              t.estimatedProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            ₹{t.estimatedProfit.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3">
                  <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3">
                    <Database className="w-4 h-4 text-[#f5c518]" />
                    <span>Prize Pool Business Model Architecture</span>
                  </h3>
                  <div className="space-y-2 text-xs font-sans text-[#a3a3a3]">
                    <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                      <span className="font-bold text-white font-mono block">
                        1. FIXED PRIZE POOL
                      </span>
                      <p>
                        Guaranteed prize amount regardless of total registrations. Platform absorbs deficit if slots do not fill.
                      </p>
                    </div>
                    <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                      <span className="font-bold text-[#f5c518] font-mono block">
                        2. ENTRY-FEE-DERIVED POOL
                      </span>
                      <p>
                        Prize pool calculated from paid registrations minus platform commission.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3">
                  <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3">
                    <AlertTriangle className="w-4 h-4 text-[#f5c518]" />
                    <span>Entry Refunds vs Prize Payout Accounting</span>
                  </h3>
                  <div className="space-y-2 text-xs text-[#a3a3a3] font-sans">
                    <p>
                      Cancelled tournaments issue full entry refunds via `cancel_tournament_and_refund` while retaining original `CONSUMED` gateway evidence.
                    </p>
                    <ul className="list-disc pl-4 space-y-1 font-mono text-[11px] text-white">
                      <li>Auto-Refunds: `tournament_payments.status = REFUNDED`</li>
                      <li>Cancelled Refunds: `tournament_refunds` + `wallet_ledger (REFUND)`</li>
                      <li>Winner Earnings: `payout_queue` + `wallet_ledger (PRIZE_CREDIT)`</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: WINNER -> PAYOUT QUEUE & OWNER APPROVAL PIPELINE (REAL DB ROWS ONLY) */}
          {v2Tab === 'payouts' && (
            <div className="space-y-6">
              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
                  <div>
                    <h2 className="text-base font-headline font-black text-white uppercase flex items-center gap-2">
                      <UserCheck className="w-5 h-5 text-emerald-400" />
                      <span>WINNER → PAYOUT APPROVAL PIPELINE</span>
                    </h2>
                    <p className="text-xs text-[#a3a3a3] font-sans mt-0.5">
                      Authoritative `public.payout_queue` rows only (synthetic fallbacks disabled). Owner approval (`is_owner()`) required prior to execution.
                    </p>
                  </div>
                  <span className="px-3 py-1.5 rounded-none bg-[#f29a38]/15 border border-[#f29a38]/40 text-[#f29a38] font-bold text-xs uppercase flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-[#f29a38]" />
                    <span>OWNER APPROVAL GATE ACTIVE</span>
                  </span>
                </div>

                {/* Canonical Pipeline Workflow Representation */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-center text-[10px] font-bold font-mono">
                  <div className="p-2.5 bg-[#181818] rounded-none border border-white/10 text-[#a3a3a3]">
                    1. VERIFIED SCORECARD
                  </div>
                  <div className="p-2.5 bg-[#181818] rounded-none border border-white/10 text-[#a3a3a3]">
                    2. PENDING_REVIEW QUEUE
                  </div>
                  <div className="p-2.5 bg-[#181818] rounded-none border border-[#f29a38]/50 text-[#f29a38]">
                    3. AWAITING OWNER APPROVAL
                  </div>
                  <div className="p-2.5 bg-[#181818] rounded-none border border-[#f5c518]/50 text-[#f5c518]">
                    4. APPROVED (READY)
                  </div>
                  <div className="p-2.5 bg-[#181818] rounded-none border border-white/10 text-[#a3a3a3]">
                    5. PROCESSING (LOCKED)
                  </div>
                  <div className="p-2.5 bg-[#181818] rounded-none border border-emerald-500/40 text-emerald-400">
                    6. COMPLETED LEDGER
                  </div>
                </div>

                {/* Winner Payout Queue Table */}
                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                        <th className="p-3 pl-4">Tournament</th>
                        <th className="p-3">Winner IGN / Team</th>
                        <th className="p-3">Game UID</th>
                        <th className="p-3 text-center">Rank</th>
                        <th className="p-3 text-right">Payout Amount</th>
                        <th className="p-3 text-center">Payout Status</th>
                        <th className="p-3 text-right pr-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {winnerPayoutQueue.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-[#a3a3a3] font-sans">
                            No real winner payout queue records exist in `public.payout_queue`. Finalize match results to generate verified payout proposals.
                          </td>
                        </tr>
                      ) : (
                        winnerPayoutQueue.map((item) => (
                          <tr
                            key={`payout-q-${item.id}`}
                            className="hover:bg-[#181818] transition-colors"
                          >
                            <td className="p-3 pl-4 font-bold text-white max-w-[180px] truncate">
                              {item.tournamentTitle}
                            </td>
                            <td className="p-3 font-bold text-[#f5c518]">{item.winnerTeam}</td>
                            <td className="p-3 text-white font-mono">{item.winnerGameUid}</td>
                            <td className="p-3 text-center font-bold text-white">#{item.rank}</td>
                            <td className="p-3 text-right font-black text-emerald-400">
                              ₹{item.payoutAmount.toLocaleString()}
                            </td>
                            <td className="p-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-none text-[9px] font-extrabold uppercase border ${
                                  item.status === 'READY_FOR_EXECUTION' ||
                                  item.status === 'APPROVED' ||
                                  item.status === 'COMPLETED'
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/35'
                                    : item.status === 'AWAITING_OWNER_APPROVAL'
                                    ? 'bg-[#f29a38]/20 text-[#f29a38] border-[#f29a38]/40'
                                    : item.status === 'PENDING_REVIEW'
                                    ? 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                                    : 'bg-red-950/60 text-red-400 border-red-500/40'
                                }`}
                              >
                                {item.status === 'READY_FOR_EXECUTION'
                                  ? 'READY FOR EXECUTION'
                                  : item.status}
                              </span>
                            </td>
                            <td className="p-3 text-right pr-4">
                              <button
                                type="button"
                                onClick={() => setSelectedPayoutItem(item)}
                                className="px-3.5 py-2 bg-[#181818] hover:bg-[#090909] border border-white/15 hover:border-[#f5c518] text-[#f5c518] hover:text-white rounded-none text-[10px] font-bold uppercase transition-colors min-h-[44px] cursor-pointer"
                              >
                                Review Proposal
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3">
                <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3">
                  <Key className="w-4 h-4 text-[#f5c518]" />
                  <span>Payout Recipient Data Security Policy</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-sans text-[#a3a3a3]">
                  <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                    <span className="font-bold text-white font-mono block">
                      1. IDENTITY VERIFICATION
                    </span>
                    <p>
                      Winner identity must match registered game character UID &amp; captain email prior to payout release.
                    </p>
                  </div>
                  <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                    <span className="font-bold text-[#f5c518] font-mono block">
                      2. ZERO EXCESS SENSITIVE STORAGE
                    </span>
                    <p>
                      Bank account and UPI details are masked in admin views and strictly scoped via RLS.
                    </p>
                  </div>
                  <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                    <span className="font-bold text-[#f29a38] font-mono block">
                      3. NO FRONTEND MONEY TRUST
                    </span>
                    <p>
                      Payout execution occurs strictly inside PostgreSQL SECURITY DEFINER RPCs.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: USER WALLET WITHDRAWALS */}
          {v2Tab === 'withdrawals' && (
            <div className="space-y-6">
              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
                  <div>
                    <h2 className="text-base font-headline font-black text-white uppercase flex items-center gap-2">
                      <ArrowUpRight className="w-5 h-5 text-[#f29a38]" />
                      <span>USER WALLET WITHDRAWAL REQUEST QUEUE</span>
                    </h2>
                    <p className="text-xs text-[#a3a3a3] font-sans mt-0.5">
                      Strict Architectural Separation: Player Wallet Withdrawals ≠ Tournament Prize Payout Queue ≠ Entry-Fee Refunds.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1.5 bg-[#f29a38]/15 border border-[#f29a38]/40 text-[#f29a38] rounded-none font-bold text-xs uppercase">
                      SECURE RPC GATE
                    </span>
                    <button
                      type="button"
                      onClick={() => fetchFinanceData({ showSpinner: true })}
                      disabled={loading}
                      className="p-2.5 bg-[#181818] hover:bg-[#090909] border border-white/15 text-[#a3a3a3] hover:text-[#f5c518] rounded-none transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                      title="Refresh Queue"
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${loading ? 'animate-spin text-[#f5c518]' : ''}`}
                      />
                    </button>
                  </div>
                </div>

                {/* Live Queue Overview KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div className="p-3 bg-[#181818] border border-white/10 rounded-none">
                    <span className="text-[#a3a3a3] text-[10px] uppercase block">Total Requests</span>
                    <span className="text-lg font-black text-white">{adminWithdrawals.length}</span>
                  </div>
                  <div className="p-3 bg-[#181818] border border-[#f5c518]/40 rounded-none">
                    <span className="text-[#f5c518] text-[10px] uppercase block">Pending Review</span>
                    <span className="text-lg font-black text-[#f5c518]">
                      {adminWithdrawals.filter((w) => w.status === 'PENDING').length}
                    </span>
                  </div>
                  <div className="p-3 bg-[#181818] border border-[#f29a38]/40 rounded-none">
                    <span className="text-[#f29a38] text-[10px] uppercase block">
                      Awaiting Disbursement
                    </span>
                    <span className="text-lg font-black text-[#f29a38]">
                      {adminWithdrawals.filter((w) => w.status === 'APPROVED').length}
                    </span>
                  </div>
                  <div className="p-3 bg-[#181818] border border-emerald-500/40 rounded-none">
                    <span className="text-emerald-400 text-[10px] uppercase block">
                      Total Disbursed (Paid)
                    </span>
                    <span className="text-lg font-black text-emerald-400">
                      ₹
                      {adminWithdrawals
                        .filter((w) => w.status === 'PAID')
                        .reduce((sum, w) => sum + Number(w.amount || 0), 0)
                        .toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Table of Wallet Withdrawals */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                        <th className="p-3 pl-4">Request ID</th>
                        <th className="p-3">User ID</th>
                        <th className="p-3">Method</th>
                        <th className="p-3">Payout Details</th>
                        <th className="p-3 text-right">Amount</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3">Ref / UTR</th>
                        <th className="p-3 text-right">Requested</th>
                        <th className="p-3 text-right pr-4">Admin Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {adminWithdrawals.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-8 text-center text-[#a3a3a3] font-sans">
                            No user wallet withdrawal requests recorded in `public.wallet_withdrawals`.
                          </td>
                        </tr>
                      ) : (
                        adminWithdrawals.map((w) => (
                          <tr
                            key={`w-row-${w.id}`}
                            className="hover:bg-[#181818] transition-colors font-mono"
                          >
                            <td className="p-3 pl-4 font-bold text-[#f5c518]">
                              {w.id.slice(0, 8)}…
                            </td>
                            <td className="p-3 text-white">{w.user_id?.slice(0, 8)}…</td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded-none text-[10px] font-bold uppercase bg-[#181818] border border-white/10 text-[#a3a3a3]">
                                {w.payout_method === 'BANK_TRANSFER' ? 'BANK' : 'UPI'}
                              </span>
                            </td>
                            <td
                              className="p-3 text-white max-w-[200px] truncate"
                              title={JSON.stringify(w.payout_details)}
                            >
                              {formatAdminPayoutDetails(w.payout_method, w.payout_details)}
                            </td>
                            <td className="p-3 text-right font-extrabold text-[#f29a38]">
                              ₹{Number(w.amount).toFixed(2)}
                            </td>
                            <td className="p-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-none text-[10px] font-bold uppercase border ${
                                  w.status === 'PAID'
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/35'
                                    : w.status === 'APPROVED' || w.status === 'PENDING'
                                    ? 'bg-[#f5c518]/15 text-[#f5c518] border-[#f5c518]/40'
                                    : 'bg-red-950/60 text-red-400 border-red-500/40'
                                }`}
                              >
                                {w.status}
                              </span>
                            </td>
                            <td className="p-3 text-[#a3a3a3] max-w-[140px] truncate font-sans text-[11px]">
                              {w.payment_reference ? (
                                <span className="text-emerald-400 font-mono font-bold">
                                  {w.payment_reference}
                                </span>
                              ) : w.rejection_reason ? (
                                <span className="text-red-400">{w.rejection_reason}</span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="p-3 text-right text-[#a3a3a3] text-[11px]">
                              {new Date(w.created_at).toLocaleDateString()}
                            </td>
                            <td className="p-3 text-right pr-4">
                              {w.status === 'PENDING' && (
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleAdminApprove(w)}
                                    disabled={isProcessingWithdrawal}
                                    className="px-3 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 rounded-none text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50 min-h-[44px]"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedWithdrawalForAction(w)
                                      setShowAdminRejectModal(true)
                                    }}
                                    disabled={isProcessingWithdrawal}
                                    className="px-3 py-2 bg-red-950/60 hover:bg-red-900/60 text-red-400 border border-red-500/40 rounded-none text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50 min-h-[44px]"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}

                              {w.status === 'APPROVED' && (
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedWithdrawalForAction(w)
                                      setShowAdminMarkPaidModal(true)
                                    }}
                                    disabled={isProcessingWithdrawal}
                                    className="px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-[#090909] font-extrabold rounded-none text-[10px] uppercase cursor-pointer disabled:opacity-50 min-h-[44px]"
                                  >
                                    Mark Paid
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedWithdrawalForAction(w)
                                      setShowAdminRejectModal(true)
                                    }}
                                    disabled={isProcessingWithdrawal}
                                    className="px-3 py-2 bg-red-950/60 hover:bg-red-900/60 text-red-400 border border-red-500/40 rounded-none text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50 min-h-[44px]"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}

                              {(w.status === 'PAID' || w.status === 'REJECTED') && (
                                <span className="text-[10px] text-[#a3a3a3]">Finalized</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: RECONCILIATION & ANOMALY DETECTION */}
          {v2Tab === 'reconciliation' && (
            <div className="space-y-6">
              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-base font-headline font-black text-white uppercase flex items-center gap-2">
                      <ShieldAlert className="w-5 h-5 text-[#f29a38]" />
                      <span>FINANCIAL RECONCILIATION &amp; ANOMALY DETECTION</span>
                    </h2>
                    <p className="text-xs text-[#a3a3a3] font-sans mt-0.5">
                      Automated cross-check: FamGateway Orders ↔ Refunds ↔ Registrations ↔ Payout Queue ↔ Owner Signatures.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRunGatewaySweep}
                      disabled={isSweepingGateway}
                      className="px-3.5 py-2 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] rounded-none font-headline font-black text-xs uppercase min-h-[44px] cursor-pointer disabled:opacity-50"
                    >
                      {isSweepingGateway ? 'Running Sweep...' : 'Run Gateway Sweep'}
                    </button>
                    <span
                      className={`px-3 py-2 rounded-none font-bold text-xs ${
                        reconciliationWarnings.length === 0
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/35'
                          : 'bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40'
                      }`}
                    >
                      {reconciliationWarnings.length} Discrepancy Flag(s)
                    </span>
                  </div>
                </div>

                {reconciliationWarnings.length === 0 ? (
                  <div className="p-8 text-center bg-[#090909] rounded-none border border-white/10 space-y-2">
                    <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                    <h3 className="text-sm font-bold text-white uppercase">
                      All Ledger Entries Reconciled
                    </h3>
                    <p className="text-xs text-[#a3a3a3] max-w-md mx-auto font-sans">
                      No unlinked verified orders, stale pending orders, refund gaps, duplicate keys, or payout mismatches detected.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {reconciliationWarnings.map((warn) => (
                      <div
                        key={warn.id}
                        className="p-4 bg-[#181818] border border-[#f29a38]/40 rounded-none flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-none text-[9px] font-extrabold bg-[#f29a38]/20 text-[#f29a38] border border-[#f29a38]/40">
                              {warn.severity} SEVERITY
                            </span>
                            <h4 className="font-bold text-white text-xs">{warn.title}</h4>
                          </div>
                          <p className="text-xs text-[#a3a3a3] font-sans">{warn.description}</p>
                        </div>
                        <span className="text-xs font-bold text-[#f29a38] whitespace-nowrap">
                          ₹{warn.amount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-3">
                <h3 className="text-sm font-headline font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3">
                  <Cpu className="w-4 h-4 text-[#f5c518]" />
                  <span>Idempotency &amp; Double Payment Prevention Strategy</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-sans text-[#a3a3a3]">
                  <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                    <span className="font-bold text-white font-mono block">
                      1. GLOBAL SETTLEMENT UNIQUENESS
                    </span>
                    <p>
                      `payment_settlements` and `tournament_refunds` enforce strict uniqueness against double crediting or double refunding.
                    </p>
                  </div>
                  <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                    <span className="font-bold text-[#f5c518] font-mono block">
                      2. ROW-LEVEL FOR UPDATE LOCKS
                    </span>
                    <p>
                      PostgreSQL FOR UPDATE locks serialize slot consumption, auto-refunds, and concurrent payout approvals.
                    </p>
                  </div>
                  <div className="p-3 bg-[#181818] rounded-none border border-emerald-500/40 font-mono block">
                    <span className="font-bold text-emerald-400 block">
                      3. ZERO CLIENT STATUS TRUST
                    </span>
                    <p className="text-[#a3a3a3] font-sans">
                      `tournament_payments` &amp; `tournament_refunds` reject direct browser mutations; verification executes strictly in Edge Functions.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: TRANSACTION LEDGER & SECURITY AUDIT */}
          {v2Tab === 'audit' && (
            <div className="space-y-6">
              <div className="bg-[#141414] border border-white/10 rounded-none p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-base font-headline font-black text-white uppercase flex items-center gap-2">
                      <Shield className="w-5 h-5 text-[#f5c518]" />
                      <span>TRANSACTION LEDGER &amp; SECURITY MATRIX AUDIT</span>
                    </h2>
                    <p className="text-xs text-[#a3a3a3] font-sans mt-0.5">
                      Immutable wallet_transactions, tournament_payments &amp; payout_queue audit with PostgreSQL RLS verification.
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-emerald-500/10 border border-emerald-500/35 text-emerald-400 rounded-none font-bold text-xs">
                    RLS ENFORCED
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-sans">
                  <div className="p-4 bg-[#181818] rounded-none border border-white/10 space-y-2">
                    <h4 className="font-bold text-white font-mono uppercase flex items-center gap-2">
                      <Lock className="w-4 h-4 text-[#f5c518]" />
                      <span>PostgreSQL RLS Policies Summary</span>
                    </h4>
                    <ul className="space-y-1 font-mono text-[11px] text-[#a3a3a3]">
                      <li className="flex items-center justify-between py-1 border-b border-white/10 gap-2">
                        <span>tournament_payments SELECT:</span>
                        <span className="text-emerald-400">is_admin() OR auth.uid() = user_id</span>
                      </li>
                      <li className="flex items-center justify-between py-1 border-b border-white/10 gap-2">
                        <span>tournament_refunds SELECT:</span>
                        <span className="text-emerald-400">is_admin() OR auth.uid() = user_id</span>
                      </li>
                      <li className="flex items-center justify-between py-1 border-b border-white/10 gap-2">
                        <span>payout_queue SELECT:</span>
                        <span className="text-emerald-400">is_admin() OR auth.uid() = winner_user_id</span>
                      </li>
                      <li className="flex items-center justify-between py-1 gap-2">
                        <span>Direct Table Writes:</span>
                        <span className="text-red-400">REVOKED from anon, authenticated</span>
                      </li>
                    </ul>
                  </div>

                  <div className="p-4 bg-[#181818] rounded-none border border-white/10 space-y-2">
                    <h4 className="font-bold text-white font-mono uppercase flex items-center gap-2">
                      <Database className="w-4 h-4 text-[#f29a38]" />
                      <span>SECURITY DEFINER RPC &amp; Edge Boundary</span>
                    </h4>
                    <ul className="space-y-1 font-mono text-[11px] text-[#a3a3a3]">
                      <li className="flex items-center justify-between py-1 border-b border-white/10">
                        <span>verify_and_settle_tournament_payment:</span>
                        <span className="text-white">service_role Only</span>
                      </li>
                      <li className="flex items-center justify-between py-1 border-b border-white/10">
                        <span>cancel_tournament_and_refund:</span>
                        <span className="text-white">Admin / service_role</span>
                      </li>
                      <li className="flex items-center justify-between py-1 border-b border-white/10">
                        <span>approve_payout (READY_FOR_EXECUTION):</span>
                        <span className="text-emerald-400 font-bold">Owner Only (is_owner())</span>
                      </li>
                      <li className="flex items-center justify-between py-1">
                        <span>reject_payout:</span>
                        <span className="text-white">Owner / Admin</span>
                      </li>
                    </ul>
                  </div>
                </div>

                {/* Wallet Ledger Records Table */}
                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090909] border-b border-white/10 text-[#a3a3a3] uppercase tracking-wider">
                        <th className="p-3 pl-4">Ledger ID</th>
                        <th className="p-3">User ID</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Description</th>
                        <th className="p-3 text-right">Amount</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-right pr-4">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10 font-mono">
                      {walletTxList.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-[#a3a3a3] font-sans">
                            No wallet transactions recorded in database.
                          </td>
                        </tr>
                      ) : (
                        walletTxList.map((tx) => (
                          <tr key={`ledger-${tx.id}`} className="hover:bg-[#181818] transition-colors">
                            <td className="p-3 pl-4 font-bold text-[#f5c518]">{tx.id.slice(0, 8)}…</td>
                            <td className="p-3 text-white">{tx.user_id?.slice(0, 8)}…</td>
                            <td className="p-3 font-bold text-[#f5c518]">{tx.type}</td>
                            <td className="p-3 text-white font-sans">{tx.description}</td>
                            <td className="p-3 text-right font-extrabold text-emerald-400">
                              ₹{Number(tx.amount).toFixed(2)}
                            </td>
                            <td className="p-3 text-center">
                              <span className="px-2 py-0.5 rounded-none text-[9px] font-bold uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/35">
                                {tx.status}
                              </span>
                            </td>
                            <td className="p-3 text-right pr-4 text-[#a3a3a3]">
                              {new Date(tx.created_at).toLocaleDateString()}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* GATEWAY ORDER METADATA INSPECT MODAL */}
      {selectedGatewayOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none max-w-xl w-full p-6 space-y-4 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelectedGatewayOrder(null)}
              className="absolute top-4 right-4 p-2 rounded-none bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close Order Details"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-headline font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3 pr-12">
              <CreditCard className="w-5 h-5 text-[#f5c518]" />
              <span>GATEWAY ORDER DETAILS</span>
            </h3>

            <div className="p-4 bg-[#181818] border border-white/10 rounded-none space-y-1.5 text-xs">
              <p className="text-[#a3a3a3]">
                Order ID:{' '}
                <span className="text-[#f5c518] font-bold">{selectedGatewayOrder.providerOrderId}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Verified UTR / Settlement Ref:{' '}
                <span className="text-white font-bold">{selectedGatewayOrder.utr || '—'}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Status:{' '}
                <span className="text-white font-bold">{selectedGatewayOrder.status}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Tournament ID:{' '}
                <span className="text-white">{selectedGatewayOrder.tournamentId}</span>
              </p>
              <p className="text-[#a3a3a3]">
                User ID: <span className="text-white">{selectedGatewayOrder.userId}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Registration ID:{' '}
                <span className="text-white">
                  {selectedGatewayOrder.registrationId || 'UNLINKED'}
                </span>
              </p>
              <p className="text-[#a3a3a3]">
                Amount: <span className="text-emerald-400 font-bold">₹{selectedGatewayOrder.amount}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Refund Correlation:{' '}
                <span className="text-[#f29a38] font-bold">{selectedGatewayOrder.refundLabel}</span>
              </p>
              {selectedGatewayOrder.refundReason && (
                <p className="text-[#a3a3a3] font-sans">
                  Refund Reason:{' '}
                  <span className="text-white">{selectedGatewayOrder.refundReason}</span>
                </p>
              )}
              <p className="text-[#a3a3a3]">
                Created: <span className="text-white">{formatTimestamp(selectedGatewayOrder.createdAt)}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Verified:{' '}
                <span className="text-white">{formatTimestamp(selectedGatewayOrder.verifiedAt)}</span>
              </p>
              <p className="text-[#a3a3a3]">
                Consumed:{' '}
                <span className="text-white">{formatTimestamp(selectedGatewayOrder.consumedAt)}</span>
              </p>
            </div>

            {selectedGatewayOrder.needsReconcileAction && (
              <button
                type="button"
                onClick={async () => {
                  await handleVerifyOrReconcileOrder(selectedGatewayOrder)
                  setSelectedGatewayOrder(null)
                }}
                disabled={reconcilingOrderId === selectedGatewayOrder.id || isSweepingGateway}
                className="w-full py-3 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black uppercase rounded-none min-h-[44px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    reconcilingOrderId === selectedGatewayOrder.id ? 'animate-spin' : ''
                  }`}
                />
                <span>Verify / Reconcile Order</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedGatewayOrder(null)}
              className="w-full py-2.5 bg-[#090909] hover:bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-white rounded-none text-xs font-bold uppercase min-h-[44px] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* 3. MODAL FOR REVIEWING / APPROVING PAYOUT PROPOSALS */}
      {selectedPayoutItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#141414] border border-white/15 border-t-2 border-t-[#f5c518] rounded-none max-w-lg w-full p-6 space-y-5 relative">
            <button
              type="button"
              onClick={() => setSelectedPayoutItem(null)}
              className="absolute top-4 right-4 p-2 rounded-none bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close Proposal Modal"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-headline font-black text-white uppercase flex items-center gap-2 border-b border-white/10 pb-3 pr-12">
              <UserCheck className="w-5 h-5 text-[#f5c518]" />
              <span>PAYOUT PROPOSAL REVIEW &amp; OWNER GATE</span>
            </h3>

            <div className="space-y-3 font-mono text-xs">
              <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                <p className="text-[#a3a3a3]">
                  Tournament:{' '}
                  <span className="text-white font-bold">{selectedPayoutItem.tournamentTitle}</span>
                </p>
                <p className="text-[#a3a3a3]">
                  Winner Team / IGN:{' '}
                  <span className="text-[#f5c518] font-bold">{selectedPayoutItem.winnerTeam}</span>
                </p>
                <p className="text-[#a3a3a3]">
                  Winner Game UID:{' '}
                  <span className="text-white font-bold">{selectedPayoutItem.winnerGameUid}</span>
                </p>
                <p className="text-[#a3a3a3]">
                  Calculated Payout Amount:{' '}
                  <span className="text-emerald-400 font-bold text-sm">
                    ₹{selectedPayoutItem.payoutAmount.toLocaleString()}
                  </span>
                </p>
                <p className="text-[#a3a3a3]">
                  Idempotency Key:{' '}
                  <span className="text-white font-mono text-[10px] break-all">
                    {selectedPayoutItem.idempotencyKey}
                  </span>
                </p>
                <p className="text-[#a3a3a3]">
                  Current Payout Status:{' '}
                  <span className="text-[#f29a38] font-bold uppercase">
                    {selectedPayoutItem.status}
                  </span>
                </p>
              </div>

              <div className="space-y-2 pt-2">
                {!selectedPayoutItem.isDbRecord && (
                  <button
                    type="button"
                    onClick={() => handleCreateProposal(selectedPayoutItem)}
                    disabled={isProcessingAction}
                    className="w-full py-3 bg-[#f5c518] hover:bg-[#ffdc4b] text-[#090909] font-headline font-black uppercase rounded-none transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                  >
                    <Send className="w-4 h-4" />
                    <span>Create Payout Queue Entry (PENDING_REVIEW)</span>
                  </button>
                )}

                {selectedPayoutItem.isDbRecord &&
                  selectedPayoutItem.status === 'PENDING_REVIEW' && (
                    <button
                      type="button"
                      onClick={() => handleRequestOwnerApproval(selectedPayoutItem.id)}
                      disabled={isProcessingAction}
                      className="w-full py-3 bg-[#f29a38] hover:bg-[#ffaa4f] text-[#090909] font-headline font-black uppercase rounded-none transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                    >
                      <Lock className="w-4 h-4" />
                      <span>Request Owner Approval (Lock Amount)</span>
                    </button>
                  )}

                {selectedPayoutItem.isDbRecord &&
                  selectedPayoutItem.status === 'AWAITING_OWNER_APPROVAL' &&
                  (isOwnerSession ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleApprovePayout(
                          selectedPayoutItem.id,
                          selectedPayoutItem.approvalRequestId
                        )
                      }
                      disabled={isProcessingAction}
                      className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-[#090909] font-extrabold uppercase rounded-none transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                    >
                      <Crown className="w-4 h-4" />
                      <span>Approve Payout (Owner Role Only)</span>
                    </button>
                  ) : (
                    <div className="p-3 bg-[#181818] border border-[#f29a38]/50 rounded-none text-center space-y-1">
                      <span className="text-[#f29a38] font-bold uppercase flex items-center justify-center gap-1">
                        <Lock className="w-3.5 h-3.5" />
                        OWNER APPROVAL REQUIRED
                      </span>
                      <p className="text-[10px] text-[#a3a3a3] font-sans">
                        Only authenticated Platform Owner accounts (`role = owner`) can execute final payout approval.
                      </p>
                    </div>
                  ))}

                {selectedPayoutItem.isDbRecord &&
                  selectedPayoutItem.status !== 'CANCELLED' &&
                  selectedPayoutItem.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => setShowRejectModal(true)}
                      disabled={isProcessingAction}
                      className="w-full py-2.5 bg-red-950/60 hover:bg-red-900/60 text-red-400 border border-red-500/40 font-bold uppercase rounded-none transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                    >
                      <Ban className="w-4 h-4" />
                      <span>Reject / Cancel Payout Proposal</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setSelectedPayoutItem(null)}
                  className="w-full py-2.5 bg-[#090909] hover:bg-[#181818] border border-white/15 text-[#a3a3a3] hover:text-white rounded-none text-xs font-bold uppercase transition-colors min-h-[44px] cursor-pointer"
                >
                  Close Review
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. MODAL FOR REJECTING PAYOUT PROPOSAL */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#141414] border border-red-500/50 rounded-none max-w-md w-full p-6 space-y-4 relative">
            <h3 className="text-base font-headline font-black text-red-400 uppercase flex items-center gap-2 border-b border-white/10 pb-3">
              <Ban className="w-5 h-5" />
              <span>Reject Payout Proposal</span>
            </h3>

            <div className="space-y-3 font-mono text-xs">
              <p className="text-[#a3a3a3]">
                Enter the official audit reason for rejecting this payout request:
              </p>
              <textarea
                value={rejectionReasonInput}
                onChange={(e) => setRejectionReasonInput(e.target.value)}
                placeholder="Reason for rejection..."
                className="w-full bg-[#090909] border border-white/15 rounded-none p-3 text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-red-500 min-h-[90px]"
              />

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRejectModal(false)}
                  className="flex-1 py-2.5 bg-[#090909] border border-white/15 text-[#a3a3a3] hover:text-white rounded-none text-xs font-bold uppercase min-h-[44px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRejectPayoutSubmit}
                  disabled={isProcessingAction}
                  className="flex-1 py-2.5 bg-red-950 hover:bg-red-900 text-red-400 border border-red-500/40 rounded-none text-xs font-extrabold uppercase min-h-[44px] disabled:opacity-50 cursor-pointer"
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL FOR REJECTING PLAYER WALLET WITHDRAWAL */}
      {showAdminRejectModal && selectedWithdrawalForAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md font-mono">
          <div className="bg-[#141414] border border-red-500/50 rounded-none max-w-md w-full p-6 space-y-4 relative">
            <button
              type="button"
              onClick={() => {
                setShowAdminRejectModal(false)
                setSelectedWithdrawalForAction(null)
                setAdminRejectReasonInput('')
              }}
              disabled={isProcessingWithdrawal}
              className="absolute top-4 right-4 p-2 text-[#a3a3a3] hover:text-white rounded-none bg-[#181818] border border-white/15 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close Reject Modal"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-headline font-black text-red-400 uppercase flex items-center gap-2 border-b border-white/10 pb-3 pr-12">
              <Ban className="w-5 h-5 text-red-400" />
              <span>Reject Withdrawal Request</span>
            </h3>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                <p className="text-[#a3a3a3]">
                  Request ID:{' '}
                  <span className="text-white font-bold">{selectedWithdrawalForAction.id}</span>
                </p>
                <p className="text-[#a3a3a3]">
                  Amount:{' '}
                  <span className="text-[#f29a38] font-bold text-sm">
                    ₹{Number(selectedWithdrawalForAction.amount).toFixed(2)}
                  </span>
                </p>
                <p className="text-[#a3a3a3]">
                  Channel:{' '}
                  <span className="text-white uppercase font-bold">
                    {selectedWithdrawalForAction.payout_method}
                  </span>
                </p>
                <p className="text-[#a3a3a3]">
                  Details:{' '}
                  <span className="text-white font-sans">
                    {formatAdminPayoutDetails(
                      selectedWithdrawalForAction.payout_method,
                      selectedWithdrawalForAction.payout_details
                    )}
                  </span>
                </p>
              </div>

              <div className="p-2.5 rounded-none bg-red-950/40 border border-red-500/40 text-red-300 text-[11px] font-sans">
                <strong>ATOMIC REVERSAL:</strong> Rejection immediately reverses the debit back to the player&apos;s wallet balance.
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] uppercase font-bold text-[#a3a3a3]">
                  Rejection Reason (Required)
                </label>
                <textarea
                  value={adminRejectReasonInput}
                  onChange={(e) => setAdminRejectReasonInput(e.target.value)}
                  placeholder="e.g. Invalid UPI VPA, Bank account verification failed..."
                  required
                  className="w-full bg-[#090909] border border-white/15 rounded-none p-3 text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-red-500 min-h-[80px]"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminRejectModal(false)
                    setSelectedWithdrawalForAction(null)
                    setAdminRejectReasonInput('')
                  }}
                  disabled={isProcessingWithdrawal}
                  className="flex-1 py-2.5 bg-[#090909] border border-white/15 text-[#a3a3a3] hover:text-white rounded-none text-xs font-bold uppercase transition-colors cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAdminRejectSubmit}
                  disabled={isProcessingWithdrawal || !adminRejectReasonInput.trim()}
                  className="flex-1 py-2.5 bg-red-950 hover:bg-red-900 text-red-400 border border-red-500/40 rounded-none text-xs font-extrabold uppercase disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 min-h-[44px]"
                >
                  {isProcessingWithdrawal ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    'Confirm Rejection'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. MODAL FOR MARKING WITHDRAWAL AS PAID */}
      {showAdminMarkPaidModal && selectedWithdrawalForAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md font-mono">
          <div className="bg-[#141414] border border-emerald-500/50 rounded-none max-w-md w-full p-6 space-y-4 relative">
            <button
              type="button"
              onClick={() => {
                setShowAdminMarkPaidModal(false)
                setSelectedWithdrawalForAction(null)
                setAdminPaymentRefInput('')
                setAdminNotesInput('')
              }}
              disabled={isProcessingWithdrawal}
              className="absolute top-4 right-4 p-2 text-[#a3a3a3] hover:text-white rounded-none bg-[#181818] border border-white/15 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close Mark Paid Modal"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-headline font-black text-emerald-400 uppercase flex items-center gap-2 border-b border-white/10 pb-3 pr-12">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              <span>Record Payment &amp; Finalize</span>
            </h3>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-[#181818] rounded-none border border-white/10 space-y-1">
                <p className="text-[#a3a3a3]">
                  Request ID:{' '}
                  <span className="text-white font-bold">{selectedWithdrawalForAction.id}</span>
                </p>
                <p className="text-[#a3a3a3]">
                  Payable Amount:{' '}
                  <span className="text-emerald-400 font-bold text-sm">
                    ₹{Number(selectedWithdrawalForAction.amount).toFixed(2)}
                  </span>
                </p>
                <p className="text-[#a3a3a3]">
                  Channel:{' '}
                  <span className="text-white uppercase font-bold">
                    {selectedWithdrawalForAction.payout_method}
                  </span>
                </p>
                <p className="text-[#a3a3a3]">
                  Destination:{' '}
                  <span className="text-white font-sans">
                    {formatAdminPayoutDetails(
                      selectedWithdrawalForAction.payout_method,
                      selectedWithdrawalForAction.payout_details
                    )}
                  </span>
                </p>
              </div>

              <div className="p-2.5 rounded-none bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-[11px] font-sans">
                <strong>EXTERNAL SETTLEMENT:</strong> Confirm bank transfer or UPI payment succeeded before recording the UTR reference.
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] uppercase font-bold text-[#a3a3a3]">
                  Bank UTR / Transaction Reference (Required)
                </label>
                <input
                  type="text"
                  value={adminPaymentRefInput}
                  onChange={(e) => setAdminPaymentRefInput(e.target.value)}
                  placeholder="e.g. 429184729104"
                  required
                  className="w-full bg-[#090909] border border-white/15 rounded-none px-3 py-2.5 text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-emerald-500 font-mono min-h-[44px]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] uppercase font-bold text-[#a3a3a3]">
                  Admin Notes (Optional)
                </label>
                <input
                  type="text"
                  value={adminNotesInput}
                  onChange={(e) => setAdminNotesInput(e.target.value)}
                  placeholder="e.g. Processed via corporate netbanking"
                  className="w-full bg-[#090909] border border-white/15 rounded-none px-3 py-2.5 text-xs text-white placeholder-[#a3a3a3] focus:outline-none focus:border-emerald-500 font-sans min-h-[44px]"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminMarkPaidModal(false)
                    setSelectedWithdrawalForAction(null)
                    setAdminPaymentRefInput('')
                    setAdminNotesInput('')
                  }}
                  disabled={isProcessingWithdrawal}
                  className="flex-1 py-2.5 bg-[#090909] border border-white/15 text-[#a3a3a3] hover:text-white rounded-none text-xs font-bold uppercase transition-colors cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAdminMarkPaidSubmit}
                  disabled={isProcessingWithdrawal || !adminPaymentRefInput.trim()}
                  className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-[#090909] font-black uppercase rounded-none text-xs disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 min-h-[44px]"
                >
                  {isProcessingWithdrawal ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    'Record & Mark Paid'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
