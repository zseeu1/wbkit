// 版面照 wb-switch 的账号页：一行汇总、按区域分档、账号卡里放大号余额和
// 陆续到期的积分包。数据全部来自插件写的 page/data.js —— 页面在沙盒里没有网络，
// 也读不到账号。
const V = globalThis.WBKIT || null
const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}

const DAY = 864e5
const days = (ms) => (ms ? Math.ceil((ms - Date.now()) / DAY) : null)
const md = (ms) => {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 }))
const tone = (ms) => {
  const d = days(ms)
  if (d == null) return ''
  if (d <= 2) return 'urgent'
  if (d <= 10) return 'soon'
  return ''
}

const OUTCOME = { claimed: '已签到', done: '今天已签过', captcha: '要验证码', ineligible: '无资格', inactive: '未开启', failed: '失败' }
const outcomeText = (o) => OUTCOME[o] || o || '—'

const DENSITY = [
  { id: 'card', label: '卡片', icon: '▤' },
  { id: 'compact', label: '紧凑', icon: '☰' },
]
let density = 'card'
let firstPaint = true

const TABS = [
  { id: 'all', label: '全部' },
  { id: 'cn', label: '国内版' },
  { id: 'intl', label: '国际版' },
]
let tab = 'all'

function accounts() {
  const rows = V?.accounts ?? []
  return tab === 'all' ? rows : rows.filter((a) => a.region === tab)
}

// 状态记录按账号键对齐：宿主新建的账号只有令牌，uid 与 accountId 都是空，
// 只按 uid / 昵称对会让这些账号认不到自己的记录（甚至互相串）。老记录没有 key
// 时退回 uid，最后才用昵称兜底。
function rowOf(rows, a) {
  const list = rows || []
  return (
    (a?.key && list.find((x) => x.key === a.key)) ||
    (a?.uid && list.find((x) => x.uid === a.uid)) ||
    (a?.label && list.find((x) => x.accountId === a.label)) ||
    null
  )
}
const travelRowOf = (a) => rowOf(V?.travel?.accounts, a)
const checkinRowOf = (a) => rowOf(V?.checkin?.accounts, a)

function paintTabs() {
  const host = document.getElementById('seg')
  host.replaceChildren()
  for (const t of TABS) {
    const b = el('button', `seg-btn${t.id === tab ? ' on' : ''}`, t.label)
    b.type = 'button'
    b.setAttribute('role', 'tab')
    b.setAttribute('aria-selected', String(t.id === tab))
    b.onclick = () => {
      tab = t.id
      paintTabs()
      paintOverview()
      paintAccounts()
      magpie.options.get().then((o) => magpie.options.set({ ...o, tab })).catch(() => {})
    }
    host.append(b)
  }
}

function paintOverview() {
  const host = document.getElementById('overview')
  host.replaceChildren()
  const rows = accounts()
  const balance = rows.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const size = rows.reduce((s, a) => s + (Number(a.size) || 0), 0)
  // 最近作废：不只给时间，还给出是哪个账号、多少积分
  const soonPkgs = rows
    .flatMap((a) => (a.packages ?? []).filter((p) => p.runsOutAt).map((p) => ({ at: p.runsOutAt, bal: Number(p.balance) || 0, label: a.label })))
    .sort((x, y) => x.at - y.at)
  const soonest = soonPkgs[0]?.at || 0
  const soonAt = soonPkgs.filter((x) => x.at === soonest)
  const soonBal = Math.round(soonAt.reduce((s, x) => s + x.bal, 0) * 100) / 100
  const soonWho = [...new Set(soonAt.map((x) => x.label))].filter(Boolean)
  const soonSub = soonest
    ? `${days(soonest)} 天后 · ${soonWho.join(' / ') || '未知账号'} ${num(soonBal)} 积分`
    : '无临期积分'
  const cells = [
    { k: '可用积分', v: num(Math.round(balance * 100) / 100), sub: size ? `总量 ${num(size)}` : '' },
    { k: '账号', v: String(rows.length), sub: `可用 ${rows.filter((a) => a.health === 'ok').length}` },
    { k: '最早到期', v: soonest ? md(soonest) : '—', sub: soonSub },
  ]
  for (const c of cells) {
    const box = el('div', 'ov')
    box.append(el('span', 'ov-k', c.k))
    const v = el('span', 'ov-v')
    v.append(el('strong', null, c.v))
    if (c.sub) v.append(el('span', 'ov-sub', c.sub))
    box.append(v)
    host.append(box)
  }
}

function packageRow(p) {
  const row = el('div', 'pkg')
  const head = el('div', 'pkg-head')
  head.append(el('span', 'pkg-name', p.name))
  head.append(el('span', `pkg-when ${tone(p.runsOutAt)}`, md(p.runsOutAt)))
  const amount = el('div', 'pkg-amount')
  amount.append(el('strong', null, num(p.balance ?? p.remain)), el('span', null, ' 积分'))
  const bar = el('div', 'pkg-bar')
  const fill = el('span', `pkg-fill ${tone(p.runsOutAt)}`)
  const sizeN = Number(p.size) || 0, balN = Number(p.balance ?? p.remain) || 0
  const pct = sizeN > 0 ? Math.max(2, Math.min(100, (balN / sizeN) * 100)) : 2
  fill.style.setProperty('--w', `${pct}%`)
  bar.append(fill)
  row.append(head, amount, bar)
  return row
}

function actionZh(a) {
  return { checkin: '签到', travel: '旅行', growth: '成长', auto: '自动成长' }[a] || a
}

// API key / 桌面登录本来就没有可查询的余额接口：a.error 里只是说明，不是登录失效。
const QUOTA_ONLY_KINDS = new Set(['api', 'desktop'])
const quotaOnlyError = (a) => !!(a?.error && QUOTA_ONLY_KINDS.has(a.kind))

// 国际版只有签到：没有国内成长任务中心，也没有猫猫旅行。
const isIntl = (a) => a?.provider === 'workbuddy-ai' || a?.region === 'intl'
const accountActions = (a) => (isIntl(a) ? ['checkin'] : ['checkin', 'travel', 'growth'])

function healthPill(a) {
  if (quotaOnlyError(a)) return { cls: '', text: a.kind === 'api' ? 'API key' : '桌面登录' }
  if (a.kind === 'none') return { cls: 'warn', text: '登录态缺失' }
  if (a.error || a.health === 'error') return { cls: 'warn', text: '登录异常' }
  if (a.health === 'ok') return { cls: 'ok', text: '可用' }
  return { cls: 'warn', text: a.healthNote || '待实测' }
}

// 今天是否已签到：已签到时不再显示「签到」按钮，避免和状态胶囊重复
// 成长的唯一口径：按钮和状态点都从这里取，避免「按钮已完成、点还是橙色」。
// manual（unforgeable）任务必须本人去点，自动流水线永远做不完，不能算进完成度。
function growthState(a) {
  const ts = a.taskStats
  if (!ts) return { known: false, done: false, progress: false }
  const total = Number(ts.autoTotal ?? ts.total) || 0
  const done = Number(ts.autoDone ?? ts.done) || 0
  const active = Number(ts.active) || 0
  return { known: true, done: total > 0 && done >= total, progress: done > 0 || active > 0 }
}

const actionDone = (action, a) => {
  if (action === 'checkin') return checkedToday(a)
  if (action === 'travel') {
    const tv = travelRowOf(a)
    const isTraveling = !!(tv && tv.state === 'traveling')
    const la = a.lastAction
    return isTraveling || (la && la.action === 'travel' && la.ok)
  }
  if (action === 'growth') return growthState(a).done
  return false
}

// 动作按钮的状态与文案（签到/成长/旅行统一；旅行区分 旅行中 / 已达上限）
function actionStateFor(a, action) {
  if (action === 'checkin') return checkedToday(a) ? { label: '已签到', done: true } : { label: '签到', done: false }
  if (action === 'growth') return actionDone('growth', a) ? { label: '已完成', done: true } : { label: '成长', done: false }
  const tv = travelRowOf(a)
  if (tv?.state === 'traveling') return { label: '旅行中', done: true }
  if (tv?.dailyLimitReached) return { label: '已达上限', done: true }
  const la = a.lastAction
  if (la && la.action === 'travel' && la.ok) return { label: '今日已旅行', done: true }
  return { label: '旅行', done: false }
}

function checkedToday(a) {
  const today = V?.checkin?.today
  const isDone = (x) => {
    if (!x || (x.outcome !== 'done' && x.outcome !== 'claimed')) return false
    if (x.date) return x.date === today
    if (x.at) return new Date(x.at).toDateString() === new Date().toDateString()
    return true
  }
  if (isDone(a?.checkin)) return true
  const la = a?.lastAction
  if (la && la.action === 'checkin' && la.ok) {
    const at = Number(la.at) || Date.parse(la.atIso || '')
    if (Number.isFinite(at) && new Date(at).toDateString() === new Date().toDateString()) return true
  }
  // 账号卡上的 checkin 可能为空；再和签到记录快照对齐，避免按钮和胶囊打架
  const ci = checkinRowOf(a)
  return isDone(ci)
}

async function triggerAction(a, action) {
  try {
    const opts = (await magpie.options.get()) || {}
    await magpie.options.set({ ...opts, pendingAction: { at: Date.now(), uid: a.key || a.uid, action } })
    setTimeout(() => { try { location.reload() } catch {} }, 10000)
  } catch {}
}

// 删除：面板沙盒不保证 confirm 弹得出来，改成按钮自己两段确认——
// 第一下变「确认删除」，4 秒内再点才提交，超时复原。
async function triggerDelete(a) {
  try {
    const opts = (await magpie.options.get()) || {}
    await magpie.options.set({ ...opts, pendingDelete: { at: Date.now(), key: a.key || a.uid } })
    setTimeout(() => { try { location.reload() } catch {} }, 10000)
  } catch {}
}

function deleteButton(a, { compact = false } = {}) {
  const btn = el('button', compact ? 'btn ghost c-act del' : 'btn ghost del', '删除')
  btn.type = 'button'
  let armed = false
  let timer = 0
  const reset = () => {
    armed = false
    clearTimeout(timer)
    btn.classList.remove('armed')
    btn.textContent = '删除'
  }
  btn.onclick = (e) => {
    e.stopPropagation()
    if (!a.key && !a.uid) return
    if (!armed) {
      armed = true
      btn.textContent = '确认删除'
      btn.classList.add('armed')
      timer = setTimeout(reset, 4000)
      return
    }
    clearTimeout(timer)
    btn.disabled = true
    btn.textContent = '已提交'
    triggerDelete(a)
  }
  return btn
}

function accountCard(a) {
  const card = el('article', 'card')
  const head = el('div', 'card-top')
  const who = el('div', 'who')
  who.append(el('span', 'avatar', String(a.label || '?').slice(0, 1)))
  const names = el('div', 'names')
  names.append(el('strong', null, a.label))
  names.append(el('span', 'sub', [a.regionLabel, a.domain].filter(Boolean).join(' · ')))
  who.append(names)
  const flags = el('div', 'flags')
  const hp = healthPill(a)
  flags.append(el('span', `pill ${hp.cls}`, hp.text))
  head.append(who, flags)

  const hero = el('div', 'balance')
  const packs = a.packagesTotal ?? a.packages?.length ?? 0
  const noBalance = a.error && a.balance == null
  hero.append(el('span', 'balance-v', noBalance ? '—' : num(a.balance)))
  hero.append(el('span', 'balance-k', quotaOnlyError(a) ? '不显示余额' : noBalance ? '读取失败' : `${packs} 个积分包`))

  const body = el('div', 'card-body')
  if (a.error) {
    body.append(el('p', `notice${quotaOnlyError(a) ? '' : ' warn'}`, a.error))
  } else {
    const label = packs > 5 ? `积分包 · 前 5 / 共 ${packs} 个` : packs ? `积分包 · ${packs} 个` : '积分包'
    body.append(el('div', 'sect-label', label))
    const packList = el('div', 'pkgs')
    if (!packs) packList.append(el('p', 'muted', '没有可用的积分包'))
    else for (const p of a.packages.slice(0, 5)) packList.append(packageRow(p))
    body.append(packList)
  }

  const tokenLine = el('div', 'token-line')
  if (quotaOnlyError(a)) {
    tokenLine.append(el('span', null, a.kind === 'api' ? 'API key 登录' : '桌面登录（令牌由客户端管理）'))
  } else {
    const d = days(a.expiresAt)
    tokenLine.append(el('span', null, `登录态 ${md(a.expiresAt)}`))
    if (d != null) tokenLine.append(el('span', `pill ${d <= 7 ? 'warn' : ''}`, d < 0 ? `已过期 ${-d} 天` : `${d} 天`))
  }

  const acts = el('div', 'card-actions')
  for (const action of accountActions(a)) {
    const st = actionStateFor(a, action)
    const btn = el('button', 'btn ghost card-act', st.label)
    btn.type = 'button'
    btn.disabled = st.done
    if (!st.done) btn.onclick = () => {
      btn.disabled = true
      btn.textContent = '已提交'
      triggerAction(a, action)
    }
    acts.append(btn)
  }
  acts.append(deleteButton(a))
  card.append(head, hero, body, tokenLine, acts)
  return card
}

function paintDensity() {
  const host = document.getElementById('density')
  host.replaceChildren()
  for (const d of DENSITY) {
    const b = el('button', `density-btn${d.id === density ? ' on' : ''}`, d.label)
    b.type = 'button'
    b.title = d.id === 'card' ? '卡片视图' : '紧凑视图：一行一个账号'
    b.setAttribute('aria-pressed', String(d.id === density))
    b.onclick = () => {
      density = d.id
      paintDensity()
      paintAccounts()
      magpie.options.get().then((o) => magpie.options.set({ ...o, density })).catch(() => {})
    }
    host.append(b)
  }
}

// 紧凑模式：一行一个账号，账号多了也不占屏
function compactRow(a, initialOpen = false) {
  const row = el('div', 'crow')
  const who = el('div', 'c-who')
  who.append(el('span', 'avatar sm', String(a.label || '?').slice(0, 1)))
  const names = el('div', 'c-names')
  names.append(el('strong', null, a.label))
  const sub = el('span', 'sub', [a.regionLabel, days(a.expiresAt) != null ? `登录态 ${days(a.expiresAt)} 天` : a.domain].filter(Boolean).join(' · '))
  names.append(sub)
  who.append(names)

  // 折叠态：余额 + 剩余/总量进度条（展开后不再重复显示）
  const bal = el('div', 'c-bal')
  const noBalance = a.error && a.balance == null
  const balNum = el('strong', null, noBalance ? '—' : num(a.balance))
  const sizeNum = Number(a.size) || 0
  const balSub = el('span', 'c-bal-sub', noBalance
    ? (quotaOnlyError(a) ? '不显示余额' : '读取失败')
    : sizeNum > 0 ? `/ ${num(sizeNum)}` : `· ${a.packagesTotal ?? 0} 包`)
  const balTop = el('div', 'c-bal-top')
  balTop.append(balNum, balSub)
  bal.append(balTop)
  if (!noBalance) {
    const balMeter = el('div', 'c-bal-meter')
    const balFill = el('span')
    const balN = Number(a.balance) || 0
    const pct = sizeNum > 0 ? Math.max(2, Math.min(100, (balN / sizeNum) * 100)) : (balN > 0 ? 100 : 2)
    balFill.style.width = `${pct}%`
    // 快到期的积分类似卡片：进度条末段用即将到期的颜色
    const soonPkgs = (a.packages || []).filter((p) => tone(p.runsOutAt) !== '')
    const soonBal = soonPkgs.reduce((s, p) => s + (Number(p.balance ?? p.remain) || 0), 0)
    if (soonBal > 0 && balN > 0) {
      const urgent = soonPkgs.some((p) => tone(p.runsOutAt) === 'urgent')
      const soonColor = urgent ? 'var(--orange)' : 'color-mix(in srgb, var(--green) 55%, var(--orange))'
      const longShare = Math.max(0, Math.min(100, ((balN - Math.min(soonBal, balN)) / balN) * 100))
      balFill.style.background = `linear-gradient(90deg, var(--accent) 0%, var(--green) ${longShare}%, ${soonColor} ${longShare}%, ${soonColor} 100%)`
      balMeter.title = `${num(soonBal)} 积分即将到期`
    }
    balMeter.append(balFill)
    bal.append(balMeter)
  }

  // 四个状态点：健康 / 签到 / 成长 / 旅行；绿=正常或已完成，橙=需注意，灰=未开始/未知
  const dots = el('div', 'c-dots')
  const addDot = (cls, title) => {
    const d = el('span', `c-dot ${cls}`)
    d.title = title
    d.dataset.tip = title
    d.setAttribute('role', 'img')
    d.setAttribute('aria-label', title)
    dots.append(d)
  }
  const hCls = quotaOnlyError(a) ? '' : a.error || a.health === 'error' ? 'warn' : a.health === 'ok' ? 'ok' : ''
  addDot(hCls, quotaOnlyError(a) ? '不显示余额' : a.error ? '登录异常' : a.health === 'ok' ? '可用' : a.healthNote || '待实测')
  const signed = checkedToday(a)
  addDot(signed ? 'ok' : '', signed ? '已签到' : '未签到')
  if (!isIntl(a)) {
    const gs = growthState(a)
    const tsDot = a.taskStats
    addDot(
      gs.done ? 'ok' : gs.progress ? 'warn' : '',
      gs.done
        ? (tsDot && tsDot.manual ? `成长完成，另有 ${tsDot.manual} 项需本人完成` : '成长完成')
        : tsDot
          ? `成长 ${tsDot.autoDone ?? tsDot.done}/${tsDot.autoTotal ?? tsDot.total}${tsDot.manual ? `，需本人 ${tsDot.manual}` : ''}`
          : '无成长任务',
    )
    const tvDot = travelRowOf(a)
    const travelCls = tvDot?.state === 'traveling' ? 'ok' : tvDot?.dailyLimitReached ? 'ok' : ''
    addDot(travelCls, tvDot?.state === 'traveling' ? '旅行中' : tvDot?.dailyLimitReached ? '今日已达上限' : '可旅行')
  }

  const chev = el('button', 'c-chevron')
  chev.type = 'button'
  chev.setAttribute('aria-label', '展开详情')
  chev.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'

  row.append(who, bal, dots, chev)
  const detail = el('div', 'c-detail')
  const inner = el('div', 'c-detail-in')
  const grid = el('div', 'c-detail-grid')

  const sec = (title) => {
    const w = el('div', 'c-sec')
    w.append(el('div', 'c-sec-h', title))
    return w
  }
  const kv = (...nodes) => {
    const d = el('div', 'c-kv')
    for (const n of nodes) if (n != null) d.append(n)
    return d
  }
  // 分区标题 + 右侧状态/动作按钮（三块统一：标题左、状态按钮右）
  const secAct = (title, action) => {
    const w = el('div', 'c-sec')
    const h = el('div', 'c-sec-h')
    h.append(el('span', 'c-sec-t', title))
    const st = actionStateFor(a, action)
    const btn = el('button', 'btn ghost c-act', st.label)
    btn.type = 'button'
    btn.disabled = st.done
    if (!st.done) btn.onclick = () => { btn.disabled = true; btn.textContent = '已提交'; triggerAction(a, action) }
    h.append(btn)
    w.append(h)
    return w
  }

  // 左：登录态 + 积分包（展开后的详细区，不再重复积分概览条）
  const left = el('div', 'c-col')
  const dExp = days(a.expiresAt)
  const acct = sec('登录态')
  let expRow
  if (quotaOnlyError(a)) {
    expRow = kv(el('span', null, a.kind === 'api' ? 'API key 登录' : '桌面登录'), el('span', 'c-muted', '不显示余额'))
  } else {
    expRow = kv(
      el('span', null, a.expiresAt ? `到期 ${md(a.expiresAt)}` : '到期 —'),
      el('span', 'c-muted', dExp != null ? (dExp < 0 ? `已过期 ${-dExp} 天` : `剩 ${dExp} 天`) : ''),
    )
  }
  expRow.append(deleteButton(a, { compact: true }))
  acct.append(expRow)
  if (a.error && !quotaOnlyError(a)) acct.append(kv(el('span', 'c-muted', a.error)))
  if (a.regionLabel || a.domain) acct.append(kv(el('span', 'c-muted', [a.regionLabel, a.domain].filter(Boolean).join(' · '))))
  left.append(acct)

  const groups = new Map()
  for (const p of a.packages || []) {
    const k = p.name || '积分包'
    const g = groups.get(k) || { name: k, balance: 0, count: 0, runsOutAt: 0 }
    g.balance += Number(p.balance) || 0
    g.count++
    const t = Number(p.runsOutAt) || 0
    if (t && (!g.runsOutAt || t < g.runsOutAt)) g.runsOutAt = t
    groups.set(k, g)
  }
  const list = [...groups.values()].sort((x, y) => (x.runsOutAt || Infinity) - (y.runsOutAt || Infinity))
  const pk = sec(`积分包 · 共 ${a.packagesTotal ?? 0} 个`)
  if ((a.packagesTotal ?? 0) > (a.packages?.length ?? 0)) pk.append(el('div', 'c-pkg-sub', `已载入最近到期的 ${a.packages.length} 个`))
  if (list.length) {
    for (const g of list.slice(0, 4)) {
      const box = el('div', 'c-pkg-group')
      const top = el('div', 'c-pkg-top')
      top.append(el('span', 'c-pkg-name', g.name), el('span', 'c-pkg-amt', `${num(g.balance)} 积分`))
      box.append(top, el('div', 'c-pkg-sub', `${g.count} 个包${g.runsOutAt ? ` · 最近 ${md(g.runsOutAt)} 到期` : ' · 长期有效'}`))
      pk.append(box)
    }
    if (list.length > 4) pk.append(el('div', 'c-pkg-sub', `另有 ${list.length - 4} 类积分包`))
  } else pk.append(el('p', 'muted', '没有可用的积分包'))
  left.append(pk)

  // 右：每日签到 / 成长 / 猫猫旅行（标题右侧直接是状态/动作，视觉统一）
  const right = el('div', 'c-col')
  const ckSec = secAct('每日签到', 'checkin')
  const ckRow = checkinRowOf(a)
  const ckAt = ckRow?.at || a.checkin?.at || (a.lastAction?.action === 'checkin' && a.lastAction?.ok ? Number(a.lastAction.at) || Date.parse(a.lastAction.atIso || '') : 0)
  ckSec.append(el('div', 'c-muted', checkedToday(a) ? (ckAt ? `上次签到 · ${md(ckAt)}` : '今天已签到') : '今天还没签到'))
  right.append(ckSec)

  if (isIntl(a)) {
    right.append(el('div', 'c-muted', '国际版没有成长任务和猫猫旅行'))
  } else {
    const ts = a.taskStats
    const gr = secAct('成长', 'growth')
    gr.append(kv(
      el('span', null, ts ? `任务 ${ts.autoDone ?? ts.done}/${ts.autoTotal ?? ts.total}` : a.tasksError ? '读取失败' : '暂无任务快照'),
      el('span', 'c-muted', ts ? `进行中 ${ts.active}，待接取 ${ts.notAccepted}${ts.manual ? `，需本人 ${ts.manual}` : ''}` : ''),
    ))
    for (const t of (a.tasks || []).filter((x) => !(x.target > 0 && x.current >= x.target)).slice(0, 3)) {
      const trow = el('div', 'c-task-row')
      trow.append(el('span', 'c-task-name', t.title))
      if (t.manual) trow.append(el('span', 'c-manual', '需本人'))
      trow.append(el('span', 'c-task-meta', `${t.current}/${t.target}${t.reward ? ` · +${t.reward}` : ''}`))
      gr.append(trow)
    }
    right.append(gr)

    right.append(secAct('猫猫旅行', 'travel'))
  }

  grid.append(left, right)
  inner.append(grid)
  detail.append(inner)
  detail.id = `detail-${Math.random().toString(36).slice(2, 9)}`
  chev.setAttribute('aria-controls', detail.id)
  detail.setAttribute('aria-hidden', 'true')

  let open = !!initialOpen
  const apply = () => {
    detail.classList.toggle('open', open)
    detail.setAttribute('aria-hidden', String(!open))
    detail.inert = !open
    row.setAttribute('aria-expanded', String(open))
    chev.setAttribute('aria-expanded', String(open))
    chev.setAttribute('aria-label', open ? '收起详情' : '展开详情')
  }
  row.addEventListener('click', (e) => {
    if (e.target.closest('button')) return
    open = !open
    apply()
  })
  chev.addEventListener('click', (e) => {
    e.stopPropagation()
    open = !open
    apply()
  })
  apply()

  return [row, detail]
}

function paintAccounts() {
  const host = document.getElementById('accounts')
  host.replaceChildren()
  const rows = accounts()
  document.getElementById('count').textContent = String(rows.length)
  host.className = density === 'compact' ? 'rows' : 'cards'
  if (density === 'card' && firstPaint) host.classList.add('animate-in')
  const hint = document.getElementById('density-hint')
  if (!rows.length) {
    if (hint) hint.textContent = ''
    const empty = el('div', 'empty')
    const filtered = tab !== 'all' && (V?.accounts?.length ?? 0) > 0
    const tabLabel = TABS.find((t) => t.id === tab)?.label || tab
    empty.append(
      el('strong', null, filtered ? `「${tabLabel}」暂无账号` : '还没有账号'),
      el('span', null, filtered ? '切回「全部」查看其他账号。' : '用 wbkit_pool 导入导出文件，或在供应商页登录 WorkBuddy。'),
    )
    host.append(empty)
    firstPaint = false
    return
  }
  if (hint) {
    if (density !== 'compact') hint.textContent = ''
    else {
      const anyIntl = rows.some(isIntl)
      const anyCn = rows.some((a) => !isIntl(a))
      hint.textContent = !anyCn
        ? '状态点：健康 · 签到'
        : anyIntl
          ? '状态点：健康 · 签到 · 成长 · 旅行（国际版仅前两项）'
          : '状态点：健康 · 签到 · 成长 · 旅行'
    }
  }
  rows.forEach((a, i) => {
    if (density === 'compact') {
      const [r, d] = compactRow(a, i === 0 && window.innerWidth > 760)
      host.append(r, d)
    } else {
      const card = accountCard(a)
      card.style.setProperty('--i', String(Math.min(i, 6)))
      host.append(card)
    }
  })
  firstPaint = false
}

function paintControl() {
  const ck = V?.checkin ?? { enabled: false, at: '09:05' }
  const toggle = document.getElementById('ck-toggle')
  const time = document.getElementById('ck-time')
  const sub = document.getElementById('ck-sub')
  const rows = document.getElementById('ck-accounts')
  const now = document.getElementById('ck-now')

  toggle.checked = ck.enabled === true
  if (ck.at) time.value = ck.at
  const isOn = ck.enabled === true

  const all = V?.accounts ?? []
  const signed = all.filter((a) => checkedToday(a)).length
  const total = all.length
  const base = isOn ? `已开，${ck.at}（±3 分钟防风控）` : '关'
  sub.textContent = total ? `${base}。今天已签 ${signed}/${total}` : base
  // 每个账号一行状态：原生插件 / 插件钩子签过也算，不用 wbkit 自己跑过
  rows.replaceChildren()
  for (const a of all) {
    const ckRow = checkinRowOf(a)
    const ok = checkedToday(a)
    const line = el('span', 'ck-acc')
    line.append(el('span', 'ck-name', a.label))
    line.append(el('span', `pill ${ok ? 'ok' : 'warn'}`, ok ? '已签到' : '未签到'))
    if (ckRow?.at) line.append(el('span', 'ck-when', md(ckRow.at)))
    else if (a.checkin?.at) line.append(el('span', 'ck-when', md(a.checkin.at)))
    rows.append(line)
  }

  const save = async (patch) => {
    try {
      const opts = (await magpie.options.get()) || {}
      await magpie.options.set({ ...opts, ...patch })
      sub.textContent = '已保存，下一次加载生效'
    } catch {
      sub.textContent = '保存失败（页面无写权限）'
    }
  }
  toggle.onchange = () => save({ autoCheckin: toggle.checked })
  time.onchange = () => save({ checkinAt: time.value || '09:05' })
  now.onclick = async () => {
    now.disabled = true; now.textContent = '已提交…'; sub.textContent = '已提交，宿主重载后开始签到'
    try {
      const opts = (await magpie.options.get()) || {}
      await magpie.options.set({ ...opts, pendingCheckin: { at: Date.now() } })
      setTimeout(() => location.reload(), 6000)
    } catch {
      now.disabled = false; now.textContent = '立即签到'; sub.textContent = '提交失败（页面没有写权限）'
    }
  }
}

function paintTravel() {
  const tv = V?.travel ?? { enabled: false, everyMin: 30, accounts: [] }
  const toggle = document.getElementById('tv-toggle')
  const every = document.getElementById('tv-every')
  const sub = document.getElementById('tv-sub')
  const rows = document.getElementById('tv-accounts')
  const now = document.getElementById('tv-now')

  toggle.checked = tv.enabled === true
  every.value = String(tv.everyMin || 30)
  const scope = (V?.accounts ?? []).some(isIntl) ? ' · 仅国内版账号' : ''
  sub.textContent = (tv.enabled ? `已开，每 ${tv.everyMin} 分钟（±20%）` : '关') + scope
  rows.replaceChildren()

  const save = async (patch) => {
    try {
      const opts = (await magpie.options.get()) || {}
      await magpie.options.set({ ...opts, ...patch })
      sub.textContent = '已保存，下一次加载生效'
    } catch { sub.textContent = '保存失败（页面无写权限）' }
  }
  toggle.onchange = () => save({ autoTravel: toggle.checked })
  every.onchange = () => {
    const v = Math.max(5, Math.min(720, Number(every.value) || 30))
    every.value = String(v)
    save({ travelEveryMin: v })
  }
  now.onclick = async () => {
    now.disabled = true; now.textContent = '已提交…'; sub.textContent = '已提交，宿主重载后推进一步'
    try {
      const opts = (await magpie.options.get()) || {}
      await magpie.options.set({ ...opts, pendingTravel: { at: Date.now() } })
      setTimeout(() => location.reload(), 6000)
    } catch {
      now.disabled = false; now.textContent = '推进一步'; sub.textContent = '提交失败（页面没有写权限）'
    }
  }
}

function paintTransfer() {
  const tf = V?.transfer ?? {}
  const sub = document.getElementById('tf-sub')
  const status = document.getElementById('tf-status')
  const importBtn = document.getElementById('tf-import')
  const exportBtn = document.getElementById('tf-export')
  const area = document.getElementById('tf-text')
  const toggle = document.getElementById('tf-toggle')
  const bodyEls = [area]
  const setOpen = (open) => {
    for (const node of bodyEls) if (node) node.hidden = !open
    if (toggle) { toggle.textContent = open ? '收起' : '展开'; toggle.setAttribute('aria-expanded', String(open)) }
  }
  if (toggle && !toggle.dataset.bound) {
    toggle.dataset.bound = '1'
    toggle.addEventListener('click', () => setOpen(toggle.textContent === '展开'))
  }
  setOpen(false)

  status.replaceChildren()
  const lastImport = tf.lastImport
  const lastExport = tf.lastExport
  const eventHead = (text, ok, at) => {
    const h = el('div', 'ck-event-head')
    h.append(el('span', `pill ${ok ? 'ok' : 'warn'}`, text), el('span', 'ck-when', md(at)))
    return h
  }
  if (lastImport?.at) {
    const ok = lastImport.ok !== false
    let text
    if (!ok) text = '导入失败'
    else if ((lastImport.added ?? 0) === 0 && !lastImport.renamed && !lastImport.dropped) text = `已是最新（${lastImport.imported} 个账号都在）`
    else {
      const bits = [`导入 ${lastImport.imported} 个`]
      if (lastImport.added) bits.push(`新增 ${lastImport.added}`)
      if (lastImport.renamed) bits.push(`改名 ${lastImport.renamed}`)
      text = bits.join(' · ')
    }
    const ev = el('div', 'ck-event')
    ev.append(eventHead(text, ok, lastImport.at))
    if (ok && lastImport.dropped) ev.append(el('div', 'ck-note', `已删除 ${lastImport.dropped} 个旧账号（本次导入里没有的）`))
    if (!ok && lastImport.error) ev.append(el('div', 'ck-note', String(lastImport.error).slice(0, 120)))
    status.append(ev)
  }
  if (lastExport?.at) {
    const ok = lastExport.ok !== false
    const ev = el('div', 'ck-event')
    ev.append(eventHead(ok ? `导出 ${lastExport.count} 个` : '导出失败', ok, lastExport.at))
    if (lastExport.file) {
      const p = el('div', 'ck-path', lastExport.file)
      p.title = lastExport.file
      ev.append(p)
    }
    status.append(ev)
  }
  if (!status.children.length) sub.textContent = '把 wb-switch 的导出整份粘进来，或者把 magpie 里的账号导回去。'

  const submit = async (patch, label) => {
    importBtn.disabled = true
    exportBtn.disabled = true
    sub.textContent = `${label}，宿主重载插件后执行…`
    try {
      const opts = (await magpie.options.get()) || {}
      await magpie.options.set({ ...opts, ...patch })
      setTimeout(() => location.reload(), 7000)
    } catch {
      importBtn.disabled = false
      exportBtn.disabled = false
      sub.textContent = '提交失败（页面没有写权限）'
    }
  }

  importBtn.onclick = () => {
    const text = area.value.trim()
    if (!text) {
      setOpen(true)
      area.focus()
      sub.textContent = '先把导出 JSON 粘到上面的框里'
      return
    }
    submit({ pendingImport: { at: Date.now(), text } }, '已提交导入')
  }
  exportBtn.onclick = () => submit({ pendingExport: { at: Date.now() } }, '已提交导出')
}

function paintFooter() {
  const fetched = document.getElementById('fetched')
  if (fetched) fetched.textContent = V?.generatedAt ? md(Date.parse(V.generatedAt)) : '—'
  const stamp = document.getElementById('stamp')
  if (stamp) stamp.textContent = V?.generatedAt ? `快照 ${md(Date.parse(V.generatedAt))}` : '还没有快照'
}

async function boot() {
  try {
    await magpie.ready
    const opts = (await magpie.options.get()) || {}
    if (opts.tab && TABS.some((t) => t.id === opts.tab)) tab = opts.tab
    if (opts.density && DENSITY.some((d) => d.id === opts.density)) density = opts.density
  } catch {
    /* 沙盒外直接渲染 */
  }
  paintTabs()
  paintDensity()
  paintOverview()
  paintAccounts()
  // 没有账号时，签到与旅行没有意义，只留导入入口
  const hasAccounts = (V?.accounts?.length ?? 0) > 0
  const hasCnAccounts = (V?.accounts ?? []).some((a) => !isIntl(a))
  document.getElementById('control').hidden = !hasAccounts
  document.getElementById('travel').hidden = !hasCnAccounts
  if (hasAccounts) paintControl()
  if (hasCnAccounts) paintTravel()
  paintTransfer()
  paintFooter()
}

boot()
