import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quotaFor } from '../lib/quota.mjs'

const NOW = Date.now()
const DAY = 864e5
const AUTH = { access: 'tok', uid: 'ai-uid', accountId: '示例AI' }
const SUMMARY_PATH = '/billing/meter/get-user-resource-summary'
const FREE_PATH = '/billing/meter/get-user-resource-free-packages'
const PAID_PATH = '/billing/meter/get-user-resource-paid-packages'
const OLD_PATH = '/billing/meter/get-user-resource'

const summaryBody = {
  code: 0,
  data: {
    TotalCredits: 375,
    Packages: [
      { PackageCode: 'TCACA_code_006_aaa', CycleTotalCapacity: '250', CycleRemainCapacity: '250', CycleUsedCapacity: '0' },
      { PackageCode: 'TCACA_code_035_bbb', CycleTotalCapacity: '100', CycleRemainCapacity: '100', CycleUsedCapacity: '0' },
      { PackageCode: 'TCACA_code_053_ccc', CycleTotalCapacity: '25', CycleRemainCapacity: '25', CycleUsedCapacity: '0' },
    ],
  },
}
const freeBody = {
  code: 0,
  data: {
    TotalCount: 3,
    Accounts: [
      { PackageName: 'Bonus Pack', CapacityType: 1, Status: 0, CycleCapacitySizePrecise: '250', CycleCapacityRemainPrecise: '250', CycleCapacityUsedPrecise: '0', DeductionEndTime: NOW + 12 * DAY },
      { PackageName: 'Free Plan Subscription', CapacityType: 4, Status: 0, CycleCapacitySizePrecise: '100', CycleCapacityRemainPrecise: '100', CycleCapacityUsedPrecise: '0', CycleEndTime: '2026-12-31 23:59:59' },
      { PackageName: 'Buddy AI Check-in Bonus Credits', CapacityType: 1, Status: 0, CycleCapacitySizePrecise: '25', CycleCapacityRemainPrecise: '25', CycleCapacityUsedPrecise: '0', DeductionEndTime: NOW + 14 * DAY },
    ],
  },
}
const paidBody = { code: 0, data: { TotalCount: 0, Accounts: [] } }

const jsonRes = (obj, status = 200) => ({ status, text: async () => JSON.stringify(obj) })

function mockFetch(routes) {
  const calls = []
  const impl = async (url, init) => {
    const path = new URL(url).pathname
    calls.push({ path, body: JSON.parse(init.body) })
    const handler = routes[path]
    if (!handler) return jsonRes({ code: 404, msg: 'not found' }, 404)
    return typeof handler === 'function' ? handler(init, calls.length) : jsonRes(handler)
  }
  impl.calls = calls
  return impl
}

test('国际版走新接口：summary 给 PackageCode，paid/free 取明细并汇总', async () => {
  const fetchImpl = mockFetch({ [SUMMARY_PATH]: summaryBody, [FREE_PATH]: freeBody, [PAID_PATH]: paidBody })
  const r = await quotaFor('workbuddy-ai', async () => AUTH, { fetchImpl })

  assert.equal(r.error, undefined)
  assert.equal(r.balance, 375)
  assert.equal(r.size, 375)
  assert.equal(r.used, 0)
  assert.equal(r.detail.length, 3)
  assert.deepEqual(r.detail.map((p) => p.name).sort(), ['Bonus Pack', 'Buddy AI Check-in Bonus Credits', 'Free Plan Subscription'])
  assert.equal(r.windows.length > 0, true)

  const paths = fetchImpl.calls.map((c) => c.path).sort()
  assert.deepEqual(paths, [FREE_PATH, PAID_PATH, SUMMARY_PATH].sort())
  const free = fetchImpl.calls.find((c) => c.path === FREE_PATH).body
  assert.deepEqual(free.PackageCodes, ['TCACA_code_006_aaa', 'TCACA_code_035_bbb', 'TCACA_code_053_ccc'])
  assert.deepEqual(free.Status, [0, 3])
  assert.equal(free.PageSize, 200)
  assert.match(free.SlicePeriodStartTime, /^\d{4}-\d{2}-\d{2} 00:00:00$/)
  assert.equal(fetchImpl.calls.some((c) => c.path === OLD_PATH), false, '新接口成功时不该再打旧接口')
})

test('新接口不可用（summary 返回非 0）时回退旧 get-user-resource', async () => {
  const oldBody = {
    code: 0,
    data: {
      Response: {
        Data: {
          Accounts: [
            { PackageName: '旧接口包', CapacitySize: 100, CapacityRemain: 40, CapacityUsed: 60, CycleEndTime: '2026-12-31 23:59:59' },
          ],
        },
      },
    },
  }
  const fetchImpl = mockFetch({
    [SUMMARY_PATH]: { code: 10001, msg: 'unsupported' },
    [FREE_PATH]: freeBody,
    [PAID_PATH]: paidBody,
    [OLD_PATH]: oldBody,
  })
  const r = await quotaFor('workbuddy-ai', async () => ({ ...AUTH, uid: 'ai-uid-fallback' }), { fetchImpl })
  assert.equal(r.error, undefined)
  assert.equal(r.balance, 40)
  assert.equal(r.size, 100)
  assert.equal(r.detail[0].name, '旧接口包')
  assert.equal(fetchImpl.calls.some((c) => c.path === OLD_PATH), true)
})

test('网络超时重试一次，失败结果不进缓存', async () => {
  let failing = true
  const fetchImpl = mockFetch({
    [SUMMARY_PATH]: () => {
      if (failing) throw new Error('The operation timed out.')
      return jsonRes(summaryBody)
    },
    [FREE_PATH]: freeBody,
    [PAID_PATH]: paidBody,
    [OLD_PATH]: () => {
      if (failing) throw new Error('The operation timed out.')
      return jsonRes({ code: 0, data: { Response: { Data: { Accounts: [] } } } })
    },
  })
  const auth = { ...AUTH, uid: 'ai-uid-retry' }

  const first = await quotaFor('workbuddy-ai', async () => auth, { fetchImpl })
  assert.match(first.error, /timed out/)
  // summary 第一次失败后应重试一次（共 2 次 summary 请求）
  assert.equal(fetchImpl.calls.filter((c) => c.path === SUMMARY_PATH).length, 2)

  failing = false
  const second = await quotaFor('workbuddy-ai', async () => auth, { fetchImpl })
  assert.equal(second.error, undefined, '失败没进缓存，下一次请求应该重新取到成功结果')
  assert.equal(second.balance, 375)
})

test('401 交给调用方标记账号（signIn = expired）', async () => {
  const fetchImpl = mockFetch({
    [SUMMARY_PATH]: () => jsonRes({ code: 401, msg: 'unauthorized' }, 401),
  })
  await assert.rejects(
    () => quotaFor('workbuddy-ai', async () => ({ ...AUTH, uid: 'ai-uid-401' }), { fetchImpl }),
    (e) => e.signIn === 'expired',
  )
})
