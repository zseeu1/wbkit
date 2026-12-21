// 国际版只有签到：没有国内成长任务中心，也没有猫猫旅行。
// 快照、旅行快照与单账号动作入口都不应该把它算进去，也不应发出上游请求。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'wbkit-intl-'))
const cfg = join(dir, 'magpie')
mkdirSync(cfg, { recursive: true })
const authFile = join(cfg, 'plugin-auth.json')
writeFileSync(authFile, JSON.stringify({
  'workbuddy-ai#intl': {
    type: 'oauth',
    access: 'INTL_TOKEN',
    refresh: 'INTL_REFRESH',
    expires: Date.now() + 864e5,
    accountId: '国际账号',
    uid: 'u-intl',
    domain: 'www.workbuddy.ai',
  },
}))

const oldCfg = process.env.MAGPIE_CONFIG_DIR
process.env.MAGPIE_CONFIG_DIR = cfg

// 守卫命中时不应该碰网络；一旦有请求直接判失败
let fetched = 0
globalThis.fetch = async () => {
  fetched++
  throw new Error('国际版不应发出上游请求')
}

const { consumePendingAction } = await import('../lib/actions.mjs')
const { travelSnapshot } = await import('../lib/pet.mjs')
const { viewOf } = await import('../lib/view.mjs')

test.after(() => {
  if (oldCfg === undefined) delete process.env.MAGPIE_CONFIG_DIR
  else process.env.MAGPIE_CONFIG_DIR = oldCfg
  rmSync(dir, { recursive: true, force: true })
})

test('国际版没有猫猫旅行：travelSnapshot 不包含它，也不发请求', async () => {
  assert.deepEqual(await travelSnapshot(), [])
  assert.equal(fetched, 0)
})

test('国际版单账号动作：travel / growth 直接拒绝且不发请求', async () => {
  const travel = await consumePendingAction({
    pendingAction: { at: Date.now(), uid: 'workbuddy-ai#intl', action: 'travel' },
  })
  assert.equal(travel.result.ok, false)
  assert.match(travel.result.message, /国际版没有猫猫旅行/)

  const growth = await consumePendingAction({
    pendingAction: { at: Date.now() + 1, uid: 'workbuddy-ai#intl', action: 'growth' },
  })
  assert.equal(growth.result.ok, false)
  assert.match(growth.result.message, /国际版没有成长任务/)
  assert.equal(fetched, 0)
})

test('国际版快照不带成长任务数据', async () => {
  const view = await viewOf({ authFile, stateFile: join(dir, 'pool-state.json'), fetchQuota: false })
  const intl = view.accounts.find((a) => a.provider === 'workbuddy-ai')
  assert.ok(intl)
  assert.equal(intl.taskStats, undefined)
  assert.equal(intl.tasks, undefined)
  assert.equal(fetched, 0)
})
