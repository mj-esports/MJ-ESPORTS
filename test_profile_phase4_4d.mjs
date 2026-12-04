/**
 * MJ ESPORTS — Phase 4.4D Verification Suite
 *
 * Verifies:
 * 1. AchievementsPage.jsx & TrophyDetailsModal.jsx:
 *    - Authoritative hydration via playerStatsService.js with no-op wallet/refund stubs
 *    - Strict zero wallet/ledger isolation, zero fabricated unlock dates/survival metrics
 *    - Interactive TrophyDetailsModal ARIA, Escape close, 44px touch targets
 * 2. Team Portal 2026 Obsidian-Gold Unification & Schema Safety:
 *    - Enforces #141414 / #181818 / #f5c518 palette with zero legacy #00f2ff/#0e1017/#0a0b10/#111215/#ffb900 classes
 *    - Strict zero /wallet/i substring across all 7 team portal UI files
 *    - TeamRosterList preserves Captain/Regular comment guards and emits strictly 'Member' | 'Substitute'
 * 3. Sharp-edge rounded-none & mobile overflow guards across all Phase 4.4D files
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createEmptyHydratedHistory,
  classifyUserTournaments,
  resolveAuthoritativeTournamentResult,
} from './src/services/playerStatsService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const achievementsPath = path.join(__dirname, 'src', 'pages', 'AchievementsPage.jsx')
const trophyModalPath = path.join(__dirname, 'src', 'components', 'profile', 'TrophyDetailsModal.jsx')
const teamPortalPath = path.join(__dirname, 'src', 'pages', 'PlayerTeamPortalPage.jsx')
const teamOverviewPath = path.join(__dirname, 'src', 'components', 'team', 'TeamOverviewCard.jsx')
const teamRosterPath = path.join(__dirname, 'src', 'components', 'team', 'TeamRosterList.jsx')
const teamTrayPath = path.join(__dirname, 'src', 'components', 'team', 'TeamInvitationsTray.jsx')
const teamInviteModalPath = path.join(__dirname, 'src', 'components', 'team', 'TeamInviteModal.jsx')
const createTeamModalPath = path.join(__dirname, 'src', 'components', 'team', 'CreateTeamModal.jsx')
const teamSettingsModalPath = path.join(__dirname, 'src', 'components', 'team', 'TeamSettingsModal.jsx')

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
console.log('PHASE 4.4D: ACHIEVEMENTS, TROPHY INSPECTOR & TEAM PORTAL SUITE')
console.log('==================================================================\n')

// ------------------------------------------------------------------
// SECTION 1: MODULE EXISTENCE
// ------------------------------------------------------------------
console.log('[SECTION 1] MODULE EXISTENCE')
assert(fs.existsSync(achievementsPath), 'AchievementsPage.jsx exists')
assert(fs.existsSync(trophyModalPath), 'TrophyDetailsModal.jsx exists')
assert(fs.existsSync(teamPortalPath), 'PlayerTeamPortalPage.jsx exists')
assert(fs.existsSync(teamOverviewPath), 'TeamOverviewCard.jsx exists')
assert(fs.existsSync(teamRosterPath), 'TeamRosterList.jsx exists')
assert(fs.existsSync(teamTrayPath), 'TeamInvitationsTray.jsx exists')
assert(fs.existsSync(teamInviteModalPath), 'TeamInviteModal.jsx exists')

const achievementsSrc = fs.readFileSync(achievementsPath, 'utf8')
const trophyModalSrc = fs.readFileSync(trophyModalPath, 'utf8')
const teamPortalSrc = fs.readFileSync(teamPortalPath, 'utf8')
const teamOverviewSrc = fs.readFileSync(teamOverviewPath, 'utf8')
const teamRosterSrc = fs.readFileSync(teamRosterPath, 'utf8')
const teamTraySrc = fs.readFileSync(teamTrayPath, 'utf8')
const teamInviteModalSrc = fs.readFileSync(teamInviteModalPath, 'utf8')
const createTeamModalSrc = fs.readFileSync(createTeamModalPath, 'utf8')
const teamSettingsModalSrc = fs.readFileSync(teamSettingsModalPath, 'utf8')

// ------------------------------------------------------------------
// SECTION 2: ACHIEVEMENTS HYDRATION & TROPHY INSPECTOR MODAL
// ------------------------------------------------------------------
console.log('\n[SECTION 2] ACHIEVEMENTS HYDRATION & TROPHY INSPECTOR')

assert(
  achievementsSrc.includes("from '../services/playerStatsService'") &&
    achievementsSrc.includes('hydratePlayerCompetitiveHistory') &&
    achievementsSrc.includes('resolveAuthoritativeTournamentResult') &&
    achievementsSrc.includes('classifyUserTournaments') &&
    achievementsSrc.includes('getPlayerTeamFromTournament'),
  'AchievementsPage imports and uses playerStatsService hydration and resolution APIs'
)

assert(
  achievementsSrc.includes('fetchPrizeCreditsFn: async () => []') &&
    achievementsSrc.includes('fetchRefundsFn: async () => []'),
  'AchievementsPage isolates telemetry hydration with no-op wallet/refund stubs'
)

const walletForbiddenTokens = [
  'walletService',
  'fetchAllUserPrizeCredits',
  'fetchWalletLedger',
  'wallet_ledger',
  'profiles.wallet_balance',
  'wallets.balance',
]

assert(
  walletForbiddenTokens.every(
    (tok) => !achievementsSrc.includes(tok) && !trophyModalSrc.includes(tok)
  ),
  'AchievementsPage & TrophyDetailsModal contain zero wallet/ledger dependencies or strings'
)

assert(
  achievementsSrc.includes('<TrophyDetailsModal') &&
    achievementsSrc.includes('setSelectedAchievement('),
  'AchievementsPage renders TrophyDetailsModal and wires interactive trophy selection'
)

assert(
  trophyModalSrc.includes('role="dialog"') &&
    trophyModalSrc.includes('aria-modal="true"') &&
    trophyModalSrc.includes("event.key === 'Escape'") &&
    trophyModalSrc.includes('min-h-[44px]') &&
    trophyModalSrc.includes('CLOSE INSPECTOR') &&
    trophyModalSrc.includes('UNLOCK CRITERIA') &&
    trophyModalSrc.includes('LIVE PROGRESS') &&
    trophyModalSrc.includes('COMPLETION REWARD'),
  'TrophyDetailsModal implements accessible dialog semantics, Escape close, 44px controls, and progress view'
)

const forbiddenAchievementFabrication = [
  'unlocked_at',
  'March 14, 2026',
  'verified_deaths',
  'survival_time',
  'survivalTime',
  'consecutive',
  'backend-authoritative achievement system',
]

assert(
  forbiddenAchievementFabrication.every(
    (tok) =>
      !trophyModalSrc.toLowerCase().includes(tok.toLowerCase()) &&
      !achievementsSrc.toLowerCase().includes(tok.toLowerCase())
  ) &&
    trophyModalSrc.includes('unlock timestamps are not stored in the database'),
  'TrophyDetailsModal & AchievementsPage avoid fabricated dates/metrics and disclose timestamp absence'
)

// Runtime check: simulate reload where TournamentContext has TOURNAMENT_SUMMARY_COLUMNS (teams_list empty)
const mockUser = { id: 'user-44d-1', email: 'pro44d@mjesports.in', user_metadata: { username: 'AceFF' } }
const summaryTournaments = [
  { id: 't-slot-win', title: 'FFI Royale', status: 'Completed', format: 'Squad', teams_list: [] },
  { id: 't-fallback-10', title: 'FFI Blitz', status: 'Completed', format: 'Duo', teams_list: [] },
]
const hydratedReload = {
  ...createEmptyHydratedHistory('user-44d-1'),
  user: mockUser,
  freeFireUid: '9001122334',
  registrationTournamentIds: new Set(['t-slot-win', 't-fallback-10']),
  slotResultByTournamentId: new Map([
    ['t-slot-win', { id: 'sr-1', tournament_id: 't-slot-win', placement: 1, kills: 11, lobby_slot: 2 }],
  ]),
  tournamentTeamsById: new Map([
    ['t-fallback-10', [{ userId: 'user-44d-1', rank: 2, kills: 4, teamName: 'Alpha' }]],
  ]),
}
const classified = classifyUserTournaments(summaryTournaments, {
  user: mockUser,
  registrationTournamentIds: hydratedReload.registrationTournamentIds,
})
const resolvedWin = resolveAuthoritativeTournamentResult(classified.completed[0], hydratedReload)
const resolvedFallback = resolveAuthoritativeTournamentResult(classified.completed[1], hydratedReload)
assert(
  classified.completed.length === 2 &&
    resolvedWin.source === 'match_slot_results' &&
    resolvedWin.rank === 1 &&
    resolvedWin.kills === 11 &&
    resolvedFallback.source === 'teams_list' &&
    resolvedFallback.rank === 2 &&
    resolvedFallback.kills === 4,
  'Runtime reload simulation resolves match_slot_results & completed teams_list fallback despite empty summary teams_list'
)

// ------------------------------------------------------------------
// SECTION 3: TEAM PORTAL DARK-GOLD UNIFICATION & SCHEMA SAFETY
// ------------------------------------------------------------------
console.log('\n[SECTION 3] TEAM PORTAL DARK-GOLD UNIFICATION & SCHEMA SAFETY')

const updatedTeamFiles = [
  { name: 'PlayerTeamPortalPage.jsx', content: teamPortalSrc },
  { name: 'TeamOverviewCard.jsx', content: teamOverviewSrc },
  { name: 'TeamRosterList.jsx', content: teamRosterSrc },
  { name: 'TeamInvitationsTray.jsx', content: teamTraySrc },
  { name: 'TeamInviteModal.jsx', content: teamInviteModalSrc },
]

const legacyCyanTokens = ['#00f2ff', '#0e1017', '#0a0b10', 'rgba(0,242,255', '#111215', '#ffb900']

assert(
  [
    { name: 'AchievementsPage.jsx', content: achievementsSrc },
    { name: 'TrophyDetailsModal.jsx', content: trophyModalSrc },
    ...updatedTeamFiles,
    { name: 'CreateTeamModal.jsx', content: createTeamModalSrc },
    { name: 'TeamSettingsModal.jsx', content: teamSettingsModalSrc },
  ].every(({ content }) =>
    legacyCyanTokens.every((tok) => !content.toLowerCase().includes(tok.toLowerCase()))
  ),
  'Zero legacy cyan (#00f2ff / #0e1017 / #0a0b10) or legacy (#111215 / #FFB900) tokens remain in Phase 4.4D files'
)

assert(
  [
    { name: 'AchievementsPage.jsx', content: achievementsSrc },
    { name: 'TrophyDetailsModal.jsx', content: trophyModalSrc },
    ...updatedTeamFiles,
    { name: 'CreateTeamModal.jsx', content: createTeamModalSrc },
    { name: 'TeamSettingsModal.jsx', content: teamSettingsModalSrc },
  ].every(
    ({ content }) =>
      content.includes('#141414') &&
      content.includes('#181818') &&
      content.includes('#f5c518')
  ),
  'All Achievements & Team Portal files use unified 2026 obsidian & gold tokens (#141414 / #181818 / #f5c518)'
)

const allSevenTeamFiles = [
  ...updatedTeamFiles,
  { name: 'CreateTeamModal.jsx', content: createTeamModalSrc },
  { name: 'TeamSettingsModal.jsx', content: teamSettingsModalSrc },
]

assert(
  allSevenTeamFiles.every(({ content }) => !/wallet/i.test(content)),
  'Strict zero /wallet/i substring across all 7 Team Portal UI files'
)

const captainStart = teamRosterSrc.indexOf('{/* 1. CAPTAIN */}')
const regularStart = teamRosterSrc.indexOf('{/* 2. REGULAR MEMBERS')
assert(
  captainStart !== -1 &&
    regularStart !== -1 &&
    captainStart < regularStart &&
    !teamRosterSrc.slice(captainStart, regularStart).includes('onRequestRemove'),
  'TeamRosterList preserves Captain/Regular section comments and excludes onRequestRemove from Captain section'
)

const unsupportedRoles = ['Starting Fragger', 'Starting Sniper', 'Starting Support']
assert(
  teamRosterSrc.includes('<select') &&
    teamRosterSrc.includes('<option value="Member">Member</option>') &&
    teamRosterSrc.includes('<option value="Substitute">Substitute</option>') &&
    teamRosterSrc.includes('min-h-[44px]') &&
    unsupportedRoles.every((r) => !teamRosterSrc.includes(r)),
  'TeamRosterList role selector enforces 44px touch target and restricts mutations strictly to Member | Substitute'
)

assert(
  teamRosterSrc.includes('Make Captain') &&
    teamRosterSrc.includes('Remove') &&
    !teamRosterSrc.includes('<span className="hidden md:inline">Transfer</span>') &&
    !teamRosterSrc.includes('<span className="hidden md:inline">Remove</span>'),
  'TeamRosterList renders visible Make Captain & Remove button labels on mobile (390px) and desktop'
)

// ------------------------------------------------------------------
// SECTION 4: SHARP-EDGE & MOBILE WIDTH GUARANTEES
// ------------------------------------------------------------------
console.log('\n[SECTION 4] SHARP-EDGE ROUNDED-NONE & VIEWPORT GUARDS')

const phase44DFiles = [
  { name: 'AchievementsPage.jsx', content: achievementsSrc },
  { name: 'TrophyDetailsModal.jsx', content: trophyModalSrc },
  ...updatedTeamFiles,
]

let radiusViolations = []
let fixedWidthViolations = []

for (const file of phase44DFiles) {
  const lines = file.content.split('\n')
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) return
    const roundedMatches =
      line.match(/(?<![-a-zA-Z0-9_])rounded(?:-[a-zA-Z0-9_-]+|-(?:\[[^\]]+\]))?/g) || []
    roundedMatches
      .filter((m) => m !== 'rounded-none')
      .forEach((m) => radiusViolations.push(`${file.name}:${idx + 1} (${m})`))

    const widthMatches = line.match(/\bw-\[(\d+)px\]/g) || []
    widthMatches.forEach((m) => {
      const px = parseInt(m.match(/\d+/)[0], 10)
      if (px >= 320) {
        fixedWidthViolations.push(`${file.name}:${idx + 1} (${m})`)
      }
    })
  })
}

assert(
  radiusViolations.length === 0,
  `All Phase 4.4D files strictly enforce rounded-none (violations: ${radiusViolations.length})`
)
assert(
  fixedWidthViolations.length === 0,
  `Zero fixed pixel widths >= 320px across Phase 4.4D files (violations: ${fixedWidthViolations.length})`
)

console.log('\n==================================================================')
console.log(`PHASE 4.4D TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`)
console.log('==================================================================\n')

if (failCount > 0) {
  process.exit(1)
} else {
  process.exit(0)
}
