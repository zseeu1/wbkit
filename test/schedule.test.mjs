import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beijingNow, consumePending, checkinSummary, journalDoneOn } from '../lib/schedule.mjs'

const dir = mkdtempSync(join(tmpdir(), 'wbkit-sched-'))

test('北京时间按 Asia/Shanghai 取，不受本机时区影响', () => {
  const c = beijingNow(Date.parse('2026-10-28T01:05:00Z'))
  assert.equal(c.date, '2026-10-28')
  assert.equal(c.time, '09:05')
})

test('没有请求时 consumePending 直接跳过', async () => {
  const stateFile = join(dir, 'a.json')
  assert.deepEqual(await consumePending({}, { stateFile }), { skipped: 'no-request' })
})

test('同一个时间戳只消费一次', async () => {
  const stateFile = join(dir, 'b.json')
  const at = Date.now()
  writeFileSync(stateFile, JSON.stringify({ version: 1, accounts: {}, lastPendingAt: at }))
  assert.deepEqual(await consumePending({ pendingCheckin: { at } }, { stateFile }), { skipped: 'no-request' })
})

test('摘要给出日期、最近一次与每个账号的结果', () => {
  const stateFile = join(dir, 'c.json')
  writeFileSync(stateFile, JSON.stringify({
    version: 1, doneOn: '2026-10-28', lastRunAt: 1793172400000,
    accounts: { u1: { date: '2026-10-28', at: 1793172400000, outcome: 'done', accountId: '账号A' } },
  }))
  const s = checkinSummary(Date.parse('2026-10-28T15:32:00+08:00'), stateFile)
  assert.equal(s.doneOn, '2026-10-28')
  assert.equal(s.accounts[0].accountId, '账号A')
  assert.equal(s.accounts[0].outcome, 'done')
})

test('journalDoneOn 按 provider 读国际版签到记录', () => {
  const file = join(dir, 'plugin-checkin.json')
  const cnKey = ['workbuddy', 'workbuddy'].join('|')
  const intlKey = ['workbuddy-ai', 'workbuddy-ai'].join('|')
  writeFileSync(file, JSON.stringify({
    [cnKey]: { day: '2026-12-19', outcome: 'claimed' },
    [intlKey]: { day: '2026-12-19', at: '2026-12-19T00:00:50+08:00', outcome: 'claimed', credit: 75 },
  }))
  assert.equal(journalDoneOn('workbuddy-ai', '2026-12-19', file, 'workbuddy-ai'), true)
  assert.equal(journalDoneOn('workbuddy-ai', '2026-12-18', file, 'workbuddy-ai'), false)
  assert.equal(journalDoneOn('workbuddy', '2026-12-19', file), true)
  // 国际版账号不能拿国内键顶数
  assert.equal(journalDoneOn('other', '2026-12-19', file, 'workbuddy-ai'), false)
})

test('view 的 journalRow 支持国际版 provider|key 并带出积分', async () => {
  const { journalRow } = await import('../lib/view.mjs')
  const intlKey = ['workbuddy-ai', 'workbuddy-ai'].join('|')
  const cnKey = ['workbuddy', 'workbuddy'].join('|')
  const data = {
    [intlKey]: { day: '2026-12-19', at: '2026-12-19T00:00:50.035208+08:00', outcome: 'claimed', credit: 75 },
    [cnKey]: { day: '2026-12-19', at: '2026-12-19T00:01:00+08:00', outcome: 'claimed', credit: 100 },
  }
  const intl = journalRow(data, 'workbuddy-ai', 'workbuddy-ai')
  assert.equal(intl.outcome, 'claimed')
  assert.equal(intl.credit, 75)
  assert.equal(intl.at, Date.parse('2026-12-19T00:00:50.035208+08:00'))
  const cn = journalRow(data, 'workbuddy', 'workbuddy')
  assert.equal(cn.credit, 100)
  assert.equal(journalRow(data, 'missing', 'workbuddy-ai'), null)
})
