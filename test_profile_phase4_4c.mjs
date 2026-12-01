/**
 * MJ ESPORTS — Phase 4.4C Verification Suite
 *
 * Verifies:
 * 1. playerStatsService.js runtime contracts (match_slot_results precedence over teams_list,
 *    mutually exclusive 5-tier placement distribution summing to 100%, zero-match '—' guards,
 *    honest kdRatio === '—', strict PRIZE_CREDIT separation from refunds, and refund state separation)
 * 2. TournamentScoresheetModal.jsx accessibility & anti-mock compliance
 * 3. StatisticsPage.jsx & TournamentHistoryPage.jsx UI upgrades, 3-tab preservation, and wiring
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createEmptyHydratedHistory,
  classifyUserTournaments,
  resolveAuthoritativeTournamentResult,
  computePlacementDistribution,
  computeAuthoritativePlayerStats,
  buildRefundByTournamentMap,
  getTournamentRefundInfo,
  getConfirmedTournamentPrizeDetail,
} from './src/services/playerStatsService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const servicePath = path.join(__dirname, 'src', 'services', 'playerStatsService.js')
const modalPath = path.join(__dirname, 'src', 'components', 'profile', 'TournamentScoresheetModal.jsx')
const statsPath = path.join(__dirname, 'src', 'pages', 'StatisticsPage.jsx')
const historyPath = path.join(__dirname, 'src', 'pages', 'TournamentHistoryPage.jsx')

let passCount = 0
let failCount = 0

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`)
    passCount++
  } else {
    console.error(`  FAIL: ${message}`)
    failCount++
  }
}

console.log('\n==================================================================')
console.log('PHASE 4.4C: STATISTICS, TOURNAMENT HISTORY & SCORESHEET SUITE')
console.log('==================================================================\n')

// ------------------------------------------------------------------
// SECTION 1: EXISTENCE & MODULE EXPORTS
// ------------------------------------------------------------------
console.log('[SECTION 1] MODULE EXISTENCE')
assert(fs.existsSync(servicePath), 'playerStatsService.js exists')
assert(fs.existsSync(modalPath), 'TournamentScoresheetModal.jsx exists')
assert(fs.existsSync(statsPath), 'StatisticsPage.jsx exists')
assert(fs.existsSync(historyPath), 'TournamentHistoryPage.jsx exists')

// ------------------------------------------------------------------
// SECTION 2: RUNTIME PLAYER STATS HYDRATION & SELECTOR CONTRACTS
// ------------------------------------------------------------------
console.log('\n[SECTION 2] PLAYER STATS SERVICE RUNTIME CONTRACTS')

const testUser = { id: 'user-44c-1', email: 'player44c@mjesports.in', user_metadata: { username: 'MjPro' } }
const mockTournaments = [
  { id: 't-slot-override', title: 'Masters Qualifier', status: 'Completed', format: 'Squad', entry_fee: '₹100', start_date: '2026-11-01', teams_list: [{ userId: 'user-44c-1', rank: 4, kills: 3, teamName: 'Alpha' }] },
  { id: 't-fallback-1st', title: 'Diwali Cup', status: 'Completed', format: 'Squad', entry_fee: '₹50', start_date: '2026-11-05', teams_list: [] },
  { id: 't-podium-2nd', title: 'Weekend Scrim #2', status: 'Completed', format: 'Duo', entry_fee: 'Free', start_date: '2026-11-06', teams_list: [{ userId: 'user-44c-1', rank: 2, kills: 7, teamName: 'Alpha' }] },
  { id: 't-top5-4th', title: 'Weekend Scrim #3', status: 'Completed', format: 'Squad', entry_fee: 'Free', start_date: '2026-11-07', teams_list: [{ userId: 'user-44c-1', rank: 4, kills: 5, teamName: 'Alpha' }] },
  { id: 't-top10-8th', title: 'Weekend Scrim #4', status: 'Completed', format: 'Squad', entry_fee: 'Free', start_date: '2026-11-08', teams_list: [{ userId: 'user-44c-1', rank: 8, kills: 2, teamName: 'Alpha' }] },
  { id: 't-unplaced-12th', title: 'Weekend Scrim #5', status: 'Completed', format: 'Solo', entry_fee: 'Free', start_date: '2026-11-09', teams_list: [{ userId: 'user-44c-1', rank: 12, kills: 1, teamName: 'Alpha' }] },
  { id: 't-active-live', title: 'Friday Live Arena', status: 'Live Now', format: 'Squad', entry_fee: '₹200', prize_pool: '₹5,000', teams_list: [] },
  { id: 't-cancel-refunded', title: 'Monsoon Cancelled', status: 'Cancelled', format: 'Squad', entry_fee: '₹200', teams_list: [] },
  { id: 't-cancel-pending', title: 'Pending Cancelled', status: 'Cancelled', format: 'Duo', entry_fee: '₹150', teams_list: [] },
  { id: 't-cancel-free', title: 'Free Cancelled', status: 'Cancelled', format: 'Solo', entry_fee: 'Free', teams_list: [] },
]

const regIds = new Set(mockTournaments.map((t) => t.id))
const classified = classifyUserTournaments(mockTournaments, { user: testUser, registrationTournamentIds: regIds })

assert(classified.all.length === 10, 'ALL classification includes all 10 user registrations (including Cancelled)')
assert(classified.active.length === 1, 'ACTIVE classification isolates active/live non-cancelled tournaments')
assert(classified.completed.length === 6, 'COMPLETED classification isolates strictly Completed tournaments')
assert(classified.cancelled.length === 3, 'CANCELLED tournaments isolated cleanly from ACTIVE and COMPLETED')

const hydratedContext = {
  ...createEmptyHydratedHistory('user-44c-1'),
  user: testUser,
  freeFireUid: '5189204120',
  registrationByTournamentId: new Map([
    ['t-slot-override', { id: 'reg-1', tournament_id: 't-slot-override', status: 'Completed', payment_status: 'Paid', team_name: 'Alpha' }],
    ['t-cancel-pending', { id: 'reg-pend', tournament_id: 't-cancel-pending', status: 'Cancelled', payment_status: 'Paid', team_name: 'Alpha' }],
    ['t-cancel-free', { id: 'reg-free', tournament_id: 't-cancel-free', status: 'Cancelled', payment_status: 'Free', team_name: 'Alpha' }],
  ]),
  checkinByTournamentId: new Map([
    ['t-active-live', { id: 'chk-1', tournament_id: 't-active-live', lobby_slot: 7, status: 'CHECKED_IN' }],
  ]),
  slotResultByTournamentId: new Map([
    ['t-slot-override', { id: 'sr-1', tournament_id: 't-slot-override', lobby_slot: 4, placement: 1, kills: 12, placement_points: 12, kill_points: 12, bonus_points: 2, total_points: 26, team_name: 'Alpha' }],
  ]),
  tournamentTeamsById: new Map([
    ['t-fallback-1st', [{ userId: 'user-44c-1', rank: 1, kills: 9, teamName: 'Alpha', slot: 3 }]],
  ]),
  refundByTournamentId: buildRefundByTournamentMap([
    { id: 'ref-failed', tournament_id: 't-cancel-refunded', amount: 200, currency: 'INR', status: 'FAILED', reason: 'Retry', created_at: '2026-11-10T09:00:00Z' },
    { id: 'ref-comp', tournament_id: 't-cancel-refunded', amount: 200, currency: 'INR', status: 'COMPLETED', reason: 'Server patch', wallet_ledger_id: 'wl-ref-1', completed_at: '2026-11-10T10:00:00Z' },
    { id: 'ref-pend', tournament_id: 't-cancel-pending', amount: 150, currency: 'INR', status: 'PENDING', reason: 'Processing', created_at: '2026-11-10T11:00:00Z' },
  ]),
}

const resolvedById = new Map()
classified.all.forEach((t) => {
  resolvedById.set(t.id, resolveAuthoritativeTournamentResult(t, hydratedContext))
})

const slotOverride = resolvedById.get('t-slot-override')
assert(
  slotOverride.source === 'match_slot_results' &&
  slotOverride.rank === 1 &&
  slotOverride.kills === 12 &&
  slotOverride.placementPoints === 12 &&
  slotOverride.killPoints === 12 &&
  slotOverride.bonusPoints === 2 &&
  slotOverride.totalPoints === 26,
  'match_slot_results overrides stale teams_list values with full points breakdown'
)

const fallbackResult = resolvedById.get('t-fallback-1st')
assert(
  fallbackResult.source === 'teams_list' && fallbackResult.rank === 1 && fallbackResult.kills === 9,
  'Hydrated tournamentTeamsById fallback resolves rank and kills when match_slot_results absent'
)

const activeResult = resolvedById.get('t-active-live')
assert(
  activeResult.rank === null && activeResult.kills === null && activeResult.lobbySlot === 7,
  'Active tournament preserves check-in lobbySlot without exposing fake rank or kills'
)

const dist = computePlacementDistribution(classified.completed.map((t) => resolvedById.get(t.id)))
assert(
  dist.first === 2 &&
  dist.secondThird === 1 &&
  dist.fourthFifth === 1 &&
  dist.sixthTenth === 1 &&
  dist.unplaced === 1 &&
  dist.first + dist.secondThird + dist.fourthFifth + dist.sixthTenth + dist.unplaced === 6 &&
  dist.total === 6,
  'Mutually exclusive 5-tier placement distribution sums strictly to 100% of completed tournaments'
)

const ledgerEntries = [
  { id: 'wl-prize-1', transaction_type: 'PRIZE_CREDIT', direction: 'CREDIT', amount: 2500, source_reference_type: 'tournament', source_reference_id: 't-slot-override' },
  { id: 'wl-prize-2', transaction_type: 'PRIZE_CREDIT', direction: 'CREDIT', amount: 1000, metadata: { tournament_id: 't-fallback-1st' } },
  { id: 'wl-refund-1', transaction_type: 'REFUND', direction: 'CREDIT', amount: 200, source_reference_type: 'tournaments', source_reference_id: 't-cancel-refunded' },
  { id: 'wl-entry-1', transaction_type: 'ENTRY_FEE_DEBIT', direction: 'DEBIT', amount: 100, source_reference_id: 't-slot-override' },
  { id: 'wl-deposit-1', transaction_type: 'DEPOSIT', direction: 'CREDIT', amount: 500 },
]

const stats = computeAuthoritativePlayerStats({
  completedTournaments: classified.completed,
  resolvedResultByTournamentId: resolvedById,
  prizeCredits: ledgerEntries,
})

assert(stats.completedTournamentsCount === 6, 'Computes completedTournamentsCount = 6')
assert(stats.wins === 2, 'Computes wins = 2 (verified 1st place finishes)')
assert(stats.totalKills === 36, 'Computes totalKills = 36 across match_slot_results and teams_list')
assert(stats.winRate === '33.3%', 'Computes winRate formatted cleanly to 1 decimal place (33.3%)')
assert(stats.avgKills === '6.00', 'Computes avgKills = 6.00 across 6 completed tournaments')
assert(stats.kdRatio === '—', 'kdRatio strictly remains "—" when verified_deaths is not tracked in DB')
assert(stats.authoritativeEarnings === 3500, 'authoritativeEarnings sums PRIZE_CREDIT + CREDIT only (excludes REFUND, DEPOSIT, ENTRY_FEE_DEBIT)')
assert(stats.highestConfirmedPrize === 2500, 'highestConfirmedPrize tracks largest single PRIZE_CREDIT entry')
assert(getConfirmedTournamentPrizeDetail('t-cancel-refunded', ledgerEntries) === null, 'Cancelled refund ledger row never counts as confirmed tournament prize')

const zeroStats = computeAuthoritativePlayerStats({ completedTournaments: [], prizeCredits: [] })
assert(
  zeroStats.winRate === '—' &&
  zeroStats.avgKills === '—' &&
  zeroStats.kdRatio === '—' &&
  zeroStats.podiumRate === '—' &&
  zeroStats.bestPlacement === '—' &&
  zeroStats.highestTournamentKills === '—' &&
  zeroStats.authoritativeEarnings === null,
  'Zero completed tournaments strictly yields "—" guards and null earnings'
)

const compRefundInfo = getTournamentRefundInfo(mockTournaments[7], hydratedContext)
assert(
  compRefundInfo.status === 'COMPLETED' && compRefundInfo.hasCompletedRefund === true && compRefundInfo.amount === 200 && compRefundInfo.walletLedgerId === 'wl-ref-1',
  'buildRefundByTournamentMap prioritizes COMPLETED over FAILED and extracts real amount & ledger ref'
)

const pendingRefundInfo = getTournamentRefundInfo(mockTournaments[8], hydratedContext)
assert(
  pendingRefundInfo.status === 'PENDING' && pendingRefundInfo.isPendingRefund === true && pendingRefundInfo.hasCompletedRefund === false,
  'PENDING refund row is surfaced accurately without claiming completion'
)

const freeRefundInfo = getTournamentRefundInfo(mockTournaments[9], hydratedContext)
assert(
  freeRefundInfo.status === 'FREE_ENTRY' && freeRefundInfo.requiresRefund === false && freeRefundInfo.hasCompletedRefund === false,
  'Free cancelled tournament resolves FREE_ENTRY with requiresRefund = false'
)

// ------------------------------------------------------------------
// SECTION 3: UI & ANTI-MOCK STRUCTURAL INVARIANTS
// ------------------------------------------------------------------
console.log('\n[SECTION 3] UI & ANTI-MOCK STRUCTURAL INVARIANTS')

const stripJsComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const modalSrc = fs.readFileSync(modalPath, 'utf8')
const statsSrc = fs.readFileSync(statsPath, 'utf8')
const historySrc = fs.readFileSync(historyPath, 'utf8')

const antiMockForbidden = [
  'survivalTime',
  'survival_time',
  'Survival Time',
  'SURVIVAL TIME',
  '21m 45s',
  'DEMO-TXN_REF',
  '[MOCK DATA]',
  '[DEMO RECORD]',
  'FF MAX UID',
  'verified_deaths',
  '142 Kills ÷ 28 Deaths',
]

assert(
  [modalSrc, statsSrc, historySrc].every((src) => {
    const executableAndJsx = stripJsComments(src)
    return antiMockForbidden.every((token) => !executableAndJsx.includes(token))
  }),
  'Zero fabricated survival_time, verified_deaths, mock strings, or stale FF MAX UID across Phase 4.4C files'
)

assert(
  modalSrc.includes('role="dialog"') &&
  modalSrc.includes('aria-modal="true"') &&
  modalSrc.includes("event.key === 'Escape'") &&
  modalSrc.includes('min-h-[44px]') &&
  modalSrc.includes('to={`/tournaments/${tournament.id}`}'),
  'TournamentScoresheetModal implements dialog ARIA, Escape handling, 44px mobile touch targets, and tournament deep link'
)

assert(
  statsSrc.includes('TournamentScoresheetModal') &&
  statsSrc.includes('FF INDIA UID') &&
  statsSrc.includes('Unavailable (deaths not tracked)') &&
  statsSrc.includes('placementDistribution.sixthTenth') &&
  statsSrc.includes('placementDistribution.unplaced') &&
  statsSrc.includes('to="/profile/history"'),
  'StatisticsPage wires TournamentScoresheetModal, FF INDIA UID, honest K/D sub-label, 5-tier distribution, and History link'
)

assert(
  historySrc.includes('TournamentScoresheetModal') &&
  historySrc.includes('overflow-x-auto scrollbar-none') &&
  historySrc.includes('border-l-emerald-500') &&
  historySrc.includes('border-l-[#FFB900]') &&
  historySrc.includes('border-l-red-500') &&
  historySrc.includes("filterTab === 'ALL'") &&
  historySrc.includes("filterTab === 'ACTIVE'") &&
  historySrc.includes("filterTab === 'COMPLETED'") &&
  !historySrc.includes("filterTab === 'CANCELLED'") &&
  historySrc.includes('Refund Pending') &&
  historySrc.includes('Refund Failed') &&
  historySrc.includes('REFUNDED TO WALLET'),
  'TournamentHistoryPage wires TournamentScoresheetModal, mobile horizontal scroll tabs (3 tabs only), left-accent borders, and refund separation'
)

console.log('\n==================================================================')
console.log(`PHASE 4.4C TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`)
console.log('==================================================================\n')

if (failCount > 0) {
  process.exit(1)
} else {
  process.exit(0)
}
