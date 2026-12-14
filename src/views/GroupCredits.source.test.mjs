import { localizedPattern } from '../i18n/sourceAssertions.mjs'
import { readFileSync, existsSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const srcRoot = join(__dirname, '..')
const routerSource = readFileSync(join(srcRoot, 'router/index.js'), 'utf8')
const appSource = readFileSync(join(srcRoot, 'App.vue'), 'utf8')
const apiPath = join(srcRoot, 'api/group.js')
const viewPath = join(__dirname, 'GroupCredits.vue')

assert.ok(existsSync(apiPath), 'src/api/group.js should exist')
assert.ok(existsSync(viewPath), 'GroupCredits.vue should exist')

const apiSource = readFileSync(apiPath, 'utf8')
const viewSource = readFileSync(viewPath, 'utf8')

assert.match(
  routerSource,
  /const GroupCredits = \(\) => import\('@\/views\/GroupCredits\.vue'\)/,
  'router should lazy-load GroupCredits.vue'
)

assert.match(
  routerSource,
  /path:\s*'\/group'[\s\S]*name:\s*'groupCredits'[\s\S]*requiresAuth:\s*true/s,
  'router should expose authenticated hidden /group route'
)

assert.doesNotMatch(
  appSource,
  /path:\s*'\/group'|to="\/group"/,
  'App navigation should not expose /group'
)

assert.match(viewSource, /<div v-if="canAllocate" v-show="groupView === 'subusers'">\s*<Subusers :user="user"\s*\/>/)

for (const exportName of [
  'getGroupTeams',
  'getGroupTeamMembers',
  'updateGroupBillingPolicy',
  'allocateGroupCredits',
  'revokeGroupAllocation',
  'revokeGroupMemberCredits',
  'revokeAllGroupMemberCredits',
  'getGroupLedger'
]) {
  assert.match(apiSource, localizedPattern(new RegExp(`export async function ${exportName}\\(`)), `api/group.js should export ${exportName}`)
}

assert.match(apiSource, /getApiUrl\('\/api\/group\/teams'\)/, 'API should call /api/group/teams')
assert.match(apiSource, /getTenantHeaders\(\)/, 'API should include tenant headers')
assert.match(apiSource, /Authorization:\s*`Bearer \$\{token\}`/, 'API should include bearer token')
assert.match(apiSource, /error\.status = response\.status/, 'API errors should expose HTTP status')
assert.match(apiSource, /error\.body = data/, 'API errors should expose response body')
assert.match(apiSource, /members\/\$\{encodeURIComponent\(userId\)\}\/revoke/, 'API should call partial member revoke endpoint')
assert.match(apiSource, /body:\s*JSON\.stringify\(\{ amount \}\)/, 'API should submit partial revoke amount')

assert.match(viewSource, /billingPolicies\s*=\s*\[/, 'GroupCredits should define billing policy controls')
assert.match(viewSource, /team_only/, 'GroupCredits should expose team-only policy')
assert.match(viewSource, /team_first/, 'GroupCredits should expose team-first policy')
assert.match(viewSource, /showAllocationModal/, 'GroupCredits should implement allocation modal state')
assert.match(viewSource, /allocateGroupCredits\(/, 'GroupCredits should call allocateGroupCredits')
assert.match(viewSource, /showRevokeMemberModal/, 'GroupCredits should implement a dedicated partial member revoke modal state')
assert.match(viewSource, /revokeMemberForm/, 'GroupCredits should track partial member revoke form input')
assert.match(viewSource, /async function submitRevokeMemberCredits\(\)/, 'GroupCredits should submit partial member revoke from the custom modal')
assert.match(viewSource, /revokeGroupMemberCredits\(/, 'GroupCredits should call revokeGroupMemberCredits for partial member revoke')
assert.match(viewSource, localizedPattern(/部分收回/), 'GroupCredits should label the member action as partial revoke')
assert.match(viewSource, localizedPattern(/收回积分数量/), 'GroupCredits should ask for an amount instead of an allocation id')
assert.match(viewSource, localizedPattern(/确认收回/), 'GroupCredits should render a confirm action for revoke-by-ID')
assert.doesNotMatch(viewSource, /window\.prompt/, 'GroupCredits should not use native prompt for revoke-by-ID')
assert.doesNotMatch(viewSource, localizedPattern(/分配记录 ID/), 'GroupCredits partial member revoke should not ask for allocation id')
assert.doesNotMatch(viewSource, /revokeGroupAllocation\(/, 'GroupCredits should not use allocation-id revocation from the member row')
assert.match(viewSource, /revokeAllGroupMemberCredits\(/, 'GroupCredits should call revokeAllGroupMemberCredits')
assert.match(viewSource, /getGroupLedger\(/, 'GroupCredits should load ledger data')
assert.match(viewSource, /ledgerDrawerOpen/, 'GroupCredits should implement ledger drawer state')
assert.match(viewSource, /function closeLedgerDrawer\(\)/, 'GroupCredits should expose a dedicated ledger drawer collapse handler')
const ledgerHeader = viewSource.match(localizedPattern(/<h3 class="text-lg font-semibold">团队积分流水<\/h3>[\s\S]*?<div class="flex gap-2 border-b/))
assert.ok(ledgerHeader, 'Ledger drawer header should be present')
assert.doesNotMatch(ledgerHeader[0], localizedPattern(/>\s*收起\s*</), 'Ledger drawer collapse control should not be in the header')
const ledgerFooter = viewSource.match(/<span>\{\{ translateUi\('uiMessages\.m85ad0e047775', \{ value1: \(ledgerPagination\.total\) \}\) \}\}<\/span>[\s\S]*?translateUi\('uiMessages\.m8a8542f69648'\)[\s\S]*?<\/div>\n\s*<\/div>\n\s*<\/aside>/)
assert.ok(ledgerFooter, 'Ledger drawer footer should be present')
assert.match(ledgerFooter[0], localizedPattern(/>\s*收起\s*</), 'Ledger drawer should include a visible collapse control in the footer')
assert.match(viewSource, /previousPolicy/, 'GroupCredits should rollback failed policy saves')
assert.match(viewSource, /forbidden|unauthorized|403/, 'GroupCredits should render unauthorized state')

console.log('GroupCredits source tests passed')
