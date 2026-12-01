// src/services/playerStatsService.js
// Read-only authoritative data hydration and deterministic selectors for Player Statistics & Tournament History.

import { supabase, isSupabaseConfigured } from '../lib/supabase.js'
import { fetchAllUserPrizeCredits } from './walletService.js'

const REFUND_STATUS_PRIORITY = {
  COMPLETED: 3,
  PENDING: 2,
  FAILED: 1,
}

/**
 * Safely normalizes an integer placement rank; returns null when missing or invalid.
 *
 * @param {unknown} value
 * @returns {number|null}
 */
function normalizeRank(value) {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null
}

/**
 * Resolves a player's team entry from a tournament's public teams_list JSONB payload.
 * Used strictly as a secondary fallback when normalized match_slot_results rows are absent.
 *
 * @param {Object} tournament
 * @param {Object} identity
 * @param {Object|null} identity.user
 * @param {string} [identity.freeFireUid]
 * @returns {Object|null}
 */
export function getPlayerTeamFromTournament(tournament, { user = null, freeFireUid = '' } = {}) {
  if (!tournament || typeof tournament !== 'object') return null
  const teams = Array.isArray(tournament.teams_list)
    ? tournament.teams_list
    : Array.isArray(tournament.teamsList)
      ? tournament.teamsList
      : []

  if (teams.length === 0) return null

  const uidStr = freeFireUid ? String(freeFireUid).trim() : ''
  const userIdStr = user?.id ? String(user.id) : ''
  const emailLower = user?.email ? String(user.email).toLowerCase() : ''

  return (
    teams.find((team) => {
      if (!team || typeof team !== 'object') return false
      if (userIdStr && team.userId && String(team.userId) === userIdStr) return true
      if (emailLower && team.captain && String(team.captain).toLowerCase() === emailLower) return true
      if (emailLower && team.email && String(team.email).toLowerCase() === emailLower) return true
      if (uidStr && team.freeFireUid && String(team.freeFireUid).trim() === uidStr) return true
      return false
    }) || null
  )
}

/**
 * Fetches authoritative tournament_registrations rows for a user.
 * Note: public.tournament_registrations does not contain lobby_slot; lobby_slot lives on
 * public.match_checkins and public.match_slot_results.
 *
 * @param {string} userId
 * @returns {Promise<Array>}
 */
export async function fetchUserRegistrations(userId) {
  if (!isSupabaseConfigured || !userId) return []
  try {
    const { data, error } = await supabase
      .from('tournament_registrations')
      .select('id, tournament_id, status, payment_status, team_name, captain_name, free_fire_uid, registered_at, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    if (error) {
      console.warn('[playerStatsService] tournament_registrations fetch notice:', error.message)
      return []
    }
    return Array.isArray(data) ? data : []
  } catch (err) {
    console.warn('[playerStatsService] tournament_registrations exception:', err)
    return []
  }
}

/**
 * Fetches user-scoped check-ins from public.match_checkins to recover lobby_slot assignments
 * and check-in readiness states.
 *
 * @param {string} userId
 * @returns {Promise<Array>}
 */
export async function fetchUserMatchCheckins(userId) {
  if (!isSupabaseConfigured || !userId) return []
  try {
    const { data, error } = await supabase
      .from('match_checkins')
      .select('id, tournament_id, registration_id, status, uid_match_status, lobby_slot, team_name, checked_in_at')
      .eq('user_id', userId)

    if (error) {
      console.warn('[playerStatsService] match_checkins fetch notice:', error.message)
      return []
    }
    return Array.isArray(data) ? data : []
  } catch (err) {
    console.warn('[playerStatsService] match_checkins exception:', err)
    return []
  }
}

/**
 * Fetches normalized match_slot_results rows across the player's registrations/tournaments
 * and filters strictly to rows belonging to the player's registration, lobby slot, or team.
 *
 * @param {Object} params
 * @param {Array} params.registrations
 * @param {Array} params.checkins
 * @param {Array<string>} [params.extraTournamentIds]
 * @returns {Promise<Array>}
 */
export async function fetchUserSlotResults({
  registrations = [],
  checkins = [],
  extraTournamentIds = [],
} = {}) {
  if (!isSupabaseConfigured) return []

  const registrationIds = Array.from(
    new Set(registrations.map((r) => r?.id).filter(Boolean).map(String))
  )
  const tournamentIds = Array.from(
    new Set([
      ...registrations.map((r) => r?.tournament_id).filter(Boolean).map(String),
      ...checkins.map((c) => c?.tournament_id).filter(Boolean).map(String),
      ...extraTournamentIds.filter(Boolean).map(String),
    ])
  )

  if (registrationIds.length === 0 && tournamentIds.length === 0) {
    return []
  }

  const columns =
    'id, tournament_id, match_id, lobby_slot, registration_id, team_name, captain_name, kills, placement, placement_points, kill_points, bonus_points, total_points, prize_winnings, created_at'

  try {
    let query = supabase.from('match_slot_results').select(columns)
    if (tournamentIds.length > 0) {
      query = query.in('tournament_id', tournamentIds)
    } else {
      query = query.in('registration_id', registrationIds)
    }

    const { data, error } = await query
    if (error) {
      console.warn('[playerStatsService] match_slot_results fetch notice:', error.message)
      return []
    }
    if (!Array.isArray(data) || data.length === 0) return []

    const regIdSet = new Set(registrationIds)
    const regByTournament = new Map(registrations.map((r) => [String(r.tournament_id), r]))
    const checkinByTournament = new Map(checkins.map((c) => [String(c.tournament_id), c]))

    return data.filter((row) => {
      if (row.registration_id && regIdSet.has(String(row.registration_id))) {
        return true
      }

      const tid = String(row.tournament_id || '')
      const checkin = checkinByTournament.get(tid)
      if (
        checkin?.lobby_slot != null &&
        row.lobby_slot != null &&
        Number(checkin.lobby_slot) === Number(row.lobby_slot)
      ) {
        return true
      }

      const reg = regByTournament.get(tid)
      const rowTeam = String(row.team_name || '').trim().toLowerCase()
      const regTeam = String(reg?.team_name || '').trim().toLowerCase()
      if (regTeam && rowTeam && regTeam === rowTeam) {
        return true
      }

      const rowCaptain = String(row.captain_name || '').trim().toLowerCase()
      const regCaptain = String(reg?.captain_name || '').trim().toLowerCase()
      return Boolean(regCaptain && rowCaptain && regCaptain === rowCaptain)
    })
  } catch (err) {
    console.warn('[playerStatsService] match_slot_results exception:', err)
    return []
  }
}

/**
 * Fetches all tournament_refunds rows for the authenticated user without filtering out
 * PENDING or FAILED refunds, allowing UI reconciliation states to stay accurate.
 *
 * @param {string} userId
 * @returns {Promise<Array>}
 */
export async function fetchUserTournamentRefunds(userId) {
  if (!isSupabaseConfigured || !userId) return []
  try {
    const { data, error } = await supabase
      .from('tournament_refunds')
      .select('id, tournament_id, registration_id, amount, currency, status, reason, wallet_ledger_id, created_at, completed_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    if (error) {
      console.warn('[playerStatsService] tournament_refunds fetch notice:', error.message)
      return []
    }
    return Array.isArray(data) ? data : []
  } catch (err) {
    console.warn('[playerStatsService] tournament_refunds exception:', err)
    return []
  }
}

/**
 * Fetches only public teams_list JSONB for completed user tournaments whose context entries
 * omitted teams_list (since TOURNAMENT_SUMMARY_COLUMNS skips it) and lack match_slot_results.
 * Strictly excludes room_id and room_password.
 *
 * @param {Array<string>} tournamentIds
 * @returns {Promise<Map<string, Array>>}
 */
async function fetchCompletedTournamentTeamsFallback(tournamentIds = []) {
  const teamsMap = new Map()
  if (!isSupabaseConfigured || tournamentIds.length === 0) return teamsMap

  try {
    const { data, error } = await supabase
      .from('tournaments')
      .select('id, teams_list')
      .in('id', tournamentIds)

    if (error) {
      console.warn('[playerStatsService] teams_list fallback fetch notice:', error.message)
      return teamsMap
    }

    if (Array.isArray(data)) {
      data.forEach((row) => {
        if (row?.id && Array.isArray(row.teams_list)) {
          teamsMap.set(String(row.id), row.teams_list)
        }
      })
    }
  } catch (err) {
    console.warn('[playerStatsService] teams_list fallback exception:', err)
  }

  return teamsMap
}

/**
 * Builds a deterministic map of tournament_id -> highest-priority refund row.
 *
 * @param {Array} refundRows
 * @returns {Map<string, Object>}
 */
export function buildRefundByTournamentMap(refundRows = []) {
  const refundMap = new Map()
  if (!Array.isArray(refundRows)) return refundMap

  refundRows.forEach((row) => {
    if (!row?.tournament_id) return
    const tid = String(row.tournament_id)
    const statusKey = String(row.status || '').toUpperCase()
    const existing = refundMap.get(tid)

    if (!existing) {
      refundMap.set(tid, row)
      return
    }

    const existingScore = REFUND_STATUS_PRIORITY[String(existing.status || '').toUpperCase()] || 0
    const nextScore = REFUND_STATUS_PRIORITY[statusKey] || 0

    if (nextScore > existingScore) {
      refundMap.set(tid, row)
      return
    }

    if (nextScore === existingScore) {
      const existingTs = new Date(existing.completed_at || existing.created_at || 0).getTime()
      const nextTs = new Date(row.completed_at || row.created_at || 0).getTime()
      if (nextTs > existingTs) {
        refundMap.set(tid, row)
      }
    }
  })

  return refundMap
}

/**
 * Evaluates authoritative refund state for a cancelled tournament, keeping refunds strictly
 * separate from prize earnings and distinguishing COMPLETED, PENDING, FAILED, and free entries.
 *
 * @param {Object} tournament
 * @param {Object} params
 * @param {Map<string, Object>} params.refundByTournamentId
 * @param {Map<string, Object>} [params.registrationByTournamentId]
 * @returns {Object}
 */
export function getTournamentRefundInfo(
  tournament,
  { refundByTournamentId = new Map(), registrationByTournamentId = new Map() } = {}
) {
  const tid = String(tournament?.id || '')
  const refundRow = refundByTournamentId.get(tid) || null
  const registration = registrationByTournamentId.get(tid) || null
  const normalizedStatus = refundRow ? String(refundRow.status || '').toUpperCase() : null

  const rawEntryFee = String(tournament?.entry_fee ?? tournament?.entryFee ?? 'Free').trim().toLowerCase()
  const isFreeTournament = rawEntryFee === '' || rawEntryFee === 'free' || rawEntryFee === '₹0' || rawEntryFee === '0'
  const regPaymentStatus = String(registration?.payment_status || '').trim().toLowerCase()
  const isFreeRegistration = regPaymentStatus === 'free' || (isFreeTournament && regPaymentStatus !== 'paid' && regPaymentStatus !== 'refunded')

  if (normalizedStatus === 'COMPLETED') {
    return {
      status: 'COMPLETED',
      hasCompletedRefund: true,
      isPendingRefund: false,
      isFailedRefund: false,
      requiresRefund: true,
      amount: Math.abs(Number(refundRow.amount || 0)),
      currency: refundRow.currency || 'INR',
      reason: refundRow.reason || null,
      walletLedgerId: refundRow.wallet_ledger_id || null,
      refundId: refundRow.id || null,
      registrationId: refundRow.registration_id || registration?.id || null,
      timestamp: refundRow.completed_at || refundRow.created_at || null,
    }
  }

  if (normalizedStatus === 'PENDING') {
    return {
      status: 'PENDING',
      hasCompletedRefund: false,
      isPendingRefund: true,
      isFailedRefund: false,
      requiresRefund: true,
      amount: refundRow.amount != null ? Math.abs(Number(refundRow.amount)) : null,
      currency: refundRow.currency || 'INR',
      reason: refundRow.reason || null,
      walletLedgerId: refundRow.wallet_ledger_id || null,
      refundId: refundRow.id || null,
      registrationId: refundRow.registration_id || registration?.id || null,
      timestamp: refundRow.created_at || null,
    }
  }

  if (normalizedStatus === 'FAILED') {
    return {
      status: 'FAILED',
      hasCompletedRefund: false,
      isPendingRefund: false,
      isFailedRefund: true,
      requiresRefund: true,
      amount: refundRow.amount != null ? Math.abs(Number(refundRow.amount)) : null,
      currency: refundRow.currency || 'INR',
      reason: refundRow.reason || null,
      walletLedgerId: refundRow.wallet_ledger_id || null,
      refundId: refundRow.id || null,
      registrationId: refundRow.registration_id || registration?.id || null,
      timestamp: refundRow.created_at || null,
    }
  }

  if (isFreeRegistration) {
    return {
      status: 'FREE_ENTRY',
      hasCompletedRefund: false,
      isPendingRefund: false,
      isFailedRefund: false,
      requiresRefund: false,
      amount: 0,
      currency: 'INR',
      reason: null,
      walletLedgerId: null,
      refundId: null,
      registrationId: registration?.id || null,
      timestamp: null,
    }
  }

  return {
    status: 'UNRECORDED',
    hasCompletedRefund: false,
    isPendingRefund: true,
    isFailedRefund: false,
    requiresRefund: true,
    amount: null,
    currency: 'INR',
    reason: null,
    walletLedgerId: null,
    refundId: null,
    registrationId: registration?.id || null,
    timestamp: null,
  }
}

/**
 * Classifies player-registered tournaments into Completed, Active, Cancelled, and ALL.
 * Preserves existing production semantics: cancelled tournaments remain visible under ALL.
 *
 * @param {Array} tournaments
 * @param {Object} params
 * @param {Function} params.isUserRegistered
 * @param {Object|null} params.user
 * @param {Set<string>} [params.registrationTournamentIds]
 * @returns {Object}
 */
export function classifyUserTournaments(
  tournaments = [],
  { isUserRegistered, user = null, registrationTournamentIds = new Set() } = {}
) {
  if (!Array.isArray(tournaments) || !user) {
    return { all: [], active: [], completed: [], cancelled: [] }
  }

  const meta = user?.user_metadata || {}
  const identifier = user.email || user.id || meta.username

  const all = tournaments.filter((t) => {
    if (!t?.id) return false
    const tid = String(t.id)
    if (registrationTournamentIds.has(tid)) return true
    return typeof isUserRegistered === 'function' ? isUserRegistered(t.id, identifier) : false
  })

  return {
    all,
    active: all.filter((t) => t.status !== 'Completed' && t.status !== 'Cancelled'),
    completed: all.filter((t) => t.status === 'Completed'),
    cancelled: all.filter((t) => t.status === 'Cancelled'),
  }
}

/**
 * Resolves a user's per-tournament registration, check-in, and authoritative match result.
 * Prefers match_slot_results when present, falling back to tournament.teams_list.
 *
 * @param {Object} tournament
 * @param {Object} hydrated
 * @returns {Object}
 */
export function resolveAuthoritativeTournamentResult(tournament, hydrated = {}) {
  const tid = String(tournament?.id || '')
  const slotResult = hydrated.slotResultByTournamentId?.get(tid) || null
  const registration = hydrated.registrationByTournamentId?.get(tid) || null
  const checkin = hydrated.checkinByTournamentId?.get(tid) || null
  const hydratedTeams = hydrated.tournamentTeamsById?.get(tid)

  const existingTeams = Array.isArray(tournament?.teams_list)
    ? tournament.teams_list
    : Array.isArray(tournament?.teamsList)
      ? tournament.teamsList
      : []

  const effectiveTournament =
    existingTeams.length === 0 && Array.isArray(hydratedTeams) && hydratedTeams.length > 0
      ? { ...tournament, teams_list: hydratedTeams, teamsList: hydratedTeams }
      : tournament

  const fallbackTeam = getPlayerTeamFromTournament(effectiveTournament, {
    user: hydrated.user || null,
    freeFireUid: hydrated.freeFireUid || '',
  })

  const isCompleted = tournament?.status === 'Completed'
  const fallbackRank = fallbackTeam
    ? normalizeRank(
        fallbackTeam.rank ??
          fallbackTeam.position ??
          (() => {
            const list = Array.isArray(effectiveTournament?.teams_list) ? effectiveTournament.teams_list : []
            const idx = list.indexOf(fallbackTeam)
            return idx >= 0 ? idx + 1 : null
          })()
      )
    : null

  const rank = isCompleted ? normalizeRank(slotResult?.placement) ?? fallbackRank : null

  let kills = null
  if (isCompleted) {
    if (slotResult && slotResult.kills !== undefined && slotResult.kills !== null) {
      kills = Math.max(0, Number(slotResult.kills) || 0)
    } else if (fallbackTeam) {
      kills = Math.max(0, Number(fallbackTeam.kills ?? fallbackTeam.finishes ?? 0) || 0)
    } else {
      kills = 0
    }
  }

  return {
    tournamentId: tid,
    source: slotResult ? 'match_slot_results' : fallbackTeam ? 'teams_list' : 'none',
    rank,
    kills,
    placementPoints: slotResult?.placement_points ?? null,
    killPoints: slotResult?.kill_points ?? null,
    bonusPoints: slotResult?.bonus_points ?? null,
    totalPoints: slotResult?.total_points ?? null,
    slotResultPrizeWinnings: slotResult?.prize_winnings != null ? Number(slotResult.prize_winnings) : null,
    lobbySlot: slotResult?.lobby_slot ?? checkin?.lobby_slot ?? fallbackTeam?.slot ?? null,
    teamName: slotResult?.team_name || registration?.team_name || fallbackTeam?.teamName || null,
    registrationId: registration?.id || slotResult?.registration_id || null,
    registrationStatus: registration?.status || null,
    paymentStatus: registration?.payment_status || null,
    checkinStatus: checkin?.status || null,
    fallbackTeam,
    slotResult,
    registration,
    checkin,
  }
}

/**
 * Builds a mutually exclusive 5-tier placement distribution whose bucket counts strictly
 * sum to completedTournaments.length (100% coverage).
 *
 * @param {Array<Object>} resolvedCompletedResults
 * @returns {Object}
 */
export function computePlacementDistribution(resolvedCompletedResults = []) {
  let first = 0
  let second = 0
  let third = 0
  let fourthFifth = 0
  let sixthTenth = 0
  let unplaced = 0

  resolvedCompletedResults.forEach((result) => {
    const rank = normalizeRank(result?.rank)
    if (rank === 1) {
      first++
    } else if (rank === 2) {
      second++
    } else if (rank === 3) {
      third++
    } else if (rank === 4 || rank === 5) {
      fourthFifth++
    } else if (rank !== null && rank >= 6 && rank <= 10) {
      sixthTenth++
    } else {
      unplaced++
    }
  })

  const secondThird = second + third
  const sixthPlus = sixthTenth + unplaced
  const total = first + secondThird + fourthFifth + sixthTenth + unplaced

  return {
    first,
    second,
    third,
    secondThird,
    fourthFifth,
    sixthTenth,
    unplaced,
    sixthPlus,
    total,
  }
}

/**
 * Resolves confirmed PRIZE_CREDIT ledger entries and sum for a single tournament.
 * Never treats teams_list.prize or REFUND ledger entries as confirmed prize winnings.
 *
 * @param {string|number} tournamentId
 * @param {Array} prizeCredits
 * @returns {{ amount: number, entries: Array }|null}
 */
export function getConfirmedTournamentPrizeDetail(tournamentId, prizeCredits = []) {
  if (!tournamentId || !Array.isArray(prizeCredits) || prizeCredits.length === 0) {
    return null
  }

  const tid = String(tournamentId)
  const matchingCredits = prizeCredits.filter((entry) => {
    if (!entry || entry.transaction_type !== 'PRIZE_CREDIT' || entry.direction !== 'CREDIT') {
      return false
    }
    const meta = entry.metadata || {}
    const matchesSourceRef =
      (entry.source_reference_type === 'tournament' || entry.source_reference_type === 'TOURNAMENT') &&
      String(entry.source_reference_id) === tid
    const matchesDirectRef = String(entry.source_reference_id) === tid
    const matchesMetaId = String(meta.tournament_id || meta.tournamentId || '') === tid

    return matchesSourceRef || matchesDirectRef || matchesMetaId
  })

  if (matchingCredits.length === 0) return null

  const amount = matchingCredits.reduce((acc, entry) => acc + Math.abs(Number(entry.amount || 0)), 0)
  return amount > 0 ? { amount, entries: matchingCredits } : null
}

/**
 * Computes authoritative competitive statistics for a player from completed tournament results
 * and confirmed PRIZE_CREDIT wallet_ledger entries.
 *
 * @param {Object} params
 * @param {Array} params.completedTournaments
 * @param {Map<string, Object>} params.resolvedResultByTournamentId
 * @param {Array} params.prizeCredits
 * @returns {Object}
 */
export function computeAuthoritativePlayerStats({
  completedTournaments = [],
  resolvedResultByTournamentId = new Map(),
  prizeCredits = [],
} = {}) {
  const completedTournamentsCount = completedTournaments.length
  const resolvedCompleted = completedTournaments.map(
    (t) => resolvedResultByTournamentId.get(String(t.id)) || { tournamentId: String(t.id), rank: null, kills: 0 }
  )

  const wins = resolvedCompleted.filter((r) => r.rank === 1).length
  const totalKills = resolvedCompleted.reduce((acc, r) => acc + Math.max(0, Number(r.kills || 0)), 0)

  const winRate =
    completedTournamentsCount === 0
      ? '—'
      : `${((wins / completedTournamentsCount) * 100).toFixed(1)}%`

  const avgKills =
    completedTournamentsCount === 0
      ? '—'
      : (totalKills / completedTournamentsCount).toFixed(2)

  // DB has no verified_deaths / deaths column; true deaths-based K/D must honestly remain '—'.
  const kdRatio = '—'

  // Separate tournament-level elimination rate for legacy "Kills / Tourney" label until Step 4.4C-2.
  const killsPerTournament =
    completedTournamentsCount === 0
      ? '—'
      : (totalKills / completedTournamentsCount).toFixed(2)

  let totalPrize = 0
  let maxPrize = 0
  const validCredits = Array.isArray(prizeCredits)
    ? prizeCredits.filter((t) => t?.transaction_type === 'PRIZE_CREDIT' && t?.direction === 'CREDIT')
    : []

  validCredits.forEach((entry) => {
    const amt = Math.abs(Number(entry.amount || 0))
    totalPrize += amt
    if (amt > maxPrize) maxPrize = amt
  })

  const placementDistribution = computePlacementDistribution(resolvedCompleted)
  const podiumFinishes = placementDistribution.first + placementDistribution.secondThird
  const podiumRate =
    completedTournamentsCount === 0
      ? '—'
      : `${Math.round((podiumFinishes / completedTournamentsCount) * 100)}%`

  let minRank = Infinity
  let maxKills = 0
  resolvedCompleted.forEach((r) => {
    if (r.rank && r.rank < minRank) minRank = r.rank
    if (Number(r.kills || 0) > maxKills) maxKills = Number(r.kills || 0)
  })

  const bestPlacement = minRank !== Infinity ? `#${minRank}` : '—'
  const highestTournamentKills =
    maxKills > 0 ? maxKills : completedTournamentsCount > 0 ? 0 : '—'

  // Compute longest chronological win streak across completed tournaments
  const chronological = [...completedTournaments].sort((a, b) => {
    const tsA = new Date(a.start_date || a.startDate || a.created_at || 0).getTime()
    const tsB = new Date(b.start_date || b.startDate || b.created_at || 0).getTime()
    return tsA - tsB
  })

  let currentStreak = 0
  let bestWinStreak = 0
  chronological.forEach((t) => {
    const res = resolvedResultByTournamentId.get(String(t.id))
    if (res?.rank === 1) {
      currentStreak++
      if (currentStreak > bestWinStreak) bestWinStreak = currentStreak
    } else {
      currentStreak = 0
    }
  })

  return {
    completedTournamentsCount,
    wins,
    totalKills,
    winRate,
    avgKills,
    kdRatio,
    killsPerTournament,
    authoritativeEarnings: totalPrize > 0 ? totalPrize : null,
    highestConfirmedPrize: maxPrize > 0 ? maxPrize : null,
    hasEarningsData: totalPrize > 0,
    placementDistribution,
    podiumFinishes,
    podiumRate,
    bestPlacement,
    highestTournamentKills,
    bestWinStreak,
    validPrizeCredits: validCredits,
  }
}

/**
 * Creates an empty hydrated competitive history structure scoped optionally to a userId.
 *
 * @param {string|null} [userId]
 * @returns {Object}
 */
export function createEmptyHydratedHistory(userId = null) {
  return {
    userId: userId || null,
    user: userId ? { id: userId } : null,
    freeFireUid: '',
    registrations: [],
    checkins: [],
    slotResults: [],
    refunds: [],
    prizeCredits: [],
    registrationTournamentIds: new Set(),
    registrationByTournamentId: new Map(),
    checkinByTournamentId: new Map(),
    slotResultByTournamentId: new Map(),
    refundByTournamentId: new Map(),
    completedRefundTournamentIds: new Set(),
    tournamentTeamsById: new Map(),
  }
}

/**
 * Hydrates all read-only authoritative player telemetry from Supabase (registrations,
 * check-ins, match_slot_results, tournament_refunds, wallet_ledger PRIZE_CREDIT entries,
 * and missing completed teams_list fallback) cleanly without mutating backend state.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {Object|null} [params.user]
 * @param {string} [params.freeFireUid]
 * @param {Array} [params.tournaments]
 * @param {Function} [params.isUserRegistered]
 * @param {Function} [params.fetchPrizeCreditsFn]
 * @param {Function} [params.fetchRefundsFn]
 * @returns {Promise<Object>}
 */
export async function hydratePlayerCompetitiveHistory({
  userId,
  user = null,
  freeFireUid = '',
  tournaments = [],
  isUserRegistered = null,
  fetchPrizeCreditsFn = fetchAllUserPrizeCredits,
  fetchRefundsFn = fetchUserTournamentRefunds,
} = {}) {
  const emptyResult = createEmptyHydratedHistory(userId)

  if (!userId) return emptyResult

  const [registrations, checkins, refunds, prizeCredits] = await Promise.all([
    fetchUserRegistrations(userId),
    fetchUserMatchCheckins(userId),
    Promise.resolve(fetchRefundsFn(userId)).then((res) => (Array.isArray(res) ? res : [])),
    Promise.resolve(fetchPrizeCreditsFn(userId)).then((res) => (Array.isArray(res) ? res : [])),
  ])

  const registrationTournamentIds = new Set(
    registrations.map((r) => r?.tournament_id).filter(Boolean).map(String)
  )

  const classified = classifyUserTournaments(tournaments, {
    isUserRegistered,
    user: user || { id: userId },
    registrationTournamentIds,
  })

  const extraTournamentIds = classified.all.map((t) => t.id)

  const slotResults = await fetchUserSlotResults({
    registrations,
    checkins,
    extraTournamentIds,
  })

  const slotResultByTournamentId = new Map()
  slotResults.forEach((row) => {
    if (row?.tournament_id && !slotResultByTournamentId.has(String(row.tournament_id))) {
      slotResultByTournamentId.set(String(row.tournament_id), row)
    }
  })

  // Hydrate teams_list strictly for completed tournaments lacking normalized match_slot_results rows
  const completedIdsMissingSlotAndTeams = classified.completed
    .filter((t) => {
      const tid = String(t.id)
      if (slotResultByTournamentId.has(tid)) return false
      const hasLocalTeams =
        (Array.isArray(t.teams_list) && t.teams_list.length > 0) ||
        (Array.isArray(t.teamsList) && t.teamsList.length > 0)
      return !hasLocalTeams
    })
    .map((t) => String(t.id))

  const tournamentTeamsById = await fetchCompletedTournamentTeamsFallback(completedIdsMissingSlotAndTeams)

  const registrationByTournamentId = new Map()
  registrations.forEach((reg) => {
    if (reg?.tournament_id && !registrationByTournamentId.has(String(reg.tournament_id))) {
      registrationByTournamentId.set(String(reg.tournament_id), reg)
    }
  })

  const checkinByTournamentId = new Map()
  checkins.forEach((chk) => {
    if (chk?.tournament_id && !checkinByTournamentId.has(String(chk.tournament_id))) {
      checkinByTournamentId.set(String(chk.tournament_id), chk)
    }
  })

  const refundByTournamentId = buildRefundByTournamentMap(refunds)
  const completedRefundTournamentIds = new Set()
  refundByTournamentId.forEach((row, tid) => {
    if (String(row?.status || '').toUpperCase() === 'COMPLETED') {
      completedRefundTournamentIds.add(tid)
    }
  })

  return {
    userId,
    user: user || { id: userId },
    freeFireUid,
    registrations,
    checkins,
    slotResults,
    refunds,
    prizeCredits,
    registrationTournamentIds,
    registrationByTournamentId,
    checkinByTournamentId,
    slotResultByTournamentId,
    refundByTournamentId,
    completedRefundTournamentIds,
    tournamentTeamsById,
  }
}
