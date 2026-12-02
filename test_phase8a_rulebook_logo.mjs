// test_phase8a_rulebook_logo.mjs
// Automated verification for Phase 8A: Rulebook Page Logo Fix (MJ ESPORTS)

import fs from 'fs'
import path from 'path'
import assert from 'assert'

const ROOT = process.cwd()

console.log('================================================================================')
console.log('MJ ESPORTS — PHASE 8A: RULEBOOK PAGE LOGO FIX TEST SUITE')
console.log('================================================================================\n')

let passed = 0
let failed = 0

function test(description, fn) {
  try {
    fn()
    console.log(`  ✅ [PASS] ${description}`)
    passed++
  } catch (err) {
    console.error(`  ❌ [FAIL] ${description}`)
    console.error(`     Reason: ${err.message}`)
    failed++
  }
}

const aboutPageContent = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'AboutPage.jsx'), 'utf8')
const navbarContent = fs.readFileSync(path.join(ROOT, 'src', 'components', 'common', 'Navbar.jsx'), 'utf8')
const logoPath = path.join(ROOT, 'public', 'mj-esports-logo.png')
const webpLogoPath = path.join(ROOT, 'public', 'mj-esports-logo.webp')

// 1. Logo Asset Verification
test('1.1. Official MJ ESPORTS logo assets exist in public directory (PNG fallback & optimized WebP)', () => {
  assert(fs.existsSync(logoPath), 'public/mj-esports-logo.png must exist')
  const buf = fs.readFileSync(logoPath)
  assert.strictEqual(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Must be a valid PNG file')
  assert(buf.length > 100000, 'Logo PNG must be high-res production asset')

  assert(fs.existsSync(webpLogoPath), 'public/mj-esports-logo.webp must exist')
  const webpBuf = fs.readFileSync(webpLogoPath)
  assert.strictEqual(webpBuf.subarray(0, 4).toString('utf8'), 'RIFF', 'Must be a valid RIFF file')
  assert.strictEqual(webpBuf.subarray(8, 12).toString('utf8'), 'WEBP', 'Must be a valid WebP file')
  assert(webpBuf.length > 10000 && webpBuf.length < 200000, 'Logo WebP must be properly optimized')
})

test('1.2. Delivers high-performance WebP with universal PNG fallback in Navbar and AboutPage', () => {
  assert(navbarContent.includes('srcSet="/mj-esports-logo.webp"'), 'Navbar must include WebP srcSet')
  assert(navbarContent.includes('src="/mj-esports-logo.png"'), 'Navbar must provide PNG fallback')
  assert(aboutPageContent.includes('srcSet="/mj-esports-logo.webp"'), 'AboutPage must include WebP srcSet')
  assert(aboutPageContent.includes('src="/mj-esports-logo.png"'), 'AboutPage must provide PNG fallback')
})

// 2. Replacement of Generic Icon & Design System Conformance
test('2.1. Generic crossed-swords icon in circular badge has been removed from header banner', () => {
  assert(!aboutPageContent.includes('<Swords className="w-6 h-6 sm:w-7 sm:h-7"'), 'Generic swords icon in header must be removed')
})

test('2.2. Official MJ ESPORTS logo is placed in top-center position of header banner', () => {
  assert(aboutPageContent.includes('{/* Header Banner */}'), 'Header banner must exist')
  assert(aboutPageContent.includes('alt="MJ ESPORTS"'), 'Logo must have accessible alt text')
  assert(aboutPageContent.includes('object-contain'), 'Proportions must be preserved with object-contain')
})

test('2.3. Logo is appropriately sized for brand presence with sharp-edge visual policy', () => {
  assert(aboutPageContent.includes('w-16 h-16'), 'Must have mobile size')
  assert(aboutPageContent.includes('sm:w-20 sm:h-20'), 'Must have tablet size')
  assert(aboutPageContent.includes('md:w-24 md:h-24'), 'Must have desktop size')
  assert(aboutPageContent.includes('rounded-none'), 'Must respect sharp-edge policy with rounded-none')
  assert(!aboutPageContent.includes('rounded-full'), 'Obsolete circular framing rounded-full must be absent')
})

test('2.4. Logo enforces approved brand design system (neutral border, zero cyan, zero glows)', () => {
  assert(aboutPageContent.includes('border-[#27272A]'), 'Must use approved neutral border #27272A')
  assert(!aboutPageContent.includes('border-[#00f2ff]'), 'Legacy cyan accent border #00f2ff must be absent')
  assert(!aboutPageContent.includes('shadow-['), 'Decorative glowing drop shadows must be absent')
})

// 3. Tab and Structure Preservation
test('3.1. All 4 tabs remain intact and unchanged', () => {
  assert(aboutPageContent.includes("id: 'about', label: 'Platform & Rules'"), 'Platform & Rules tab preserved')
  assert(aboutPageContent.includes("id: 'privacy', label: 'Privacy Policy'"), 'Privacy Policy tab preserved')
  assert(aboutPageContent.includes("id: 'terms', label: 'Terms of Service'"), 'Terms of Service tab preserved')
  assert(aboutPageContent.includes("id: 'contact', label: 'Support & Contact'"), 'Support & Contact tab preserved')
})

test('3.2. Title and descriptive text remain unchanged', () => {
  assert(aboutPageContent.includes('MJ ESPORTS ARENA'), 'Title preserved')
  assert(aboutPageContent.includes("India's premier tournament platform engineered for competitive gamers"), 'Subtitle preserved')
})

console.log('\n================================================================================')
console.log(`PHASE 8A TEST RESULTS: ${passed} PASSED | ${failed} FAILED`)
console.log('================================================================================')

if (failed > 0) {
  process.exit(1)
} else {
  process.exit(0)
}
