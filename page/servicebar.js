// 快照条（0.5.0）：只有「刷新」，没有后台服务了。
// 面板数据是插件加载时写的一份快照；点刷新 = 改一次 options（refreshAt）→ 宿主重载插件
// → 重新生成 page/data.js → 稍后整页重载拿新快照。沙盒页自己连不了网，只能这么刷。
;(async () => {
  if (typeof document === 'undefined') return
  const mp = globalThis.magpie
  let opts = {}
  try {
    if (mp?.ready) await mp.ready
    if (mp?.options?.get) opts = (await mp.options.get()) || {}
  } catch {}

  const V = globalThis.WBKIT || {}
  const generated = V.generatedAt ? new Date(V.generatedAt).toLocaleString('zh-CN', { hour12: false }) : '无'

  const host = document.querySelector('header.top')
  if (!host) return

  const bar = document.createElement('section')
  bar.className = 'snap'
  bar.innerHTML = `
    <div class="snap-text">快照时间 <b data-gen>${escapeHtml(generated)}</b>
      <span class="snap-hint">　页面只读快照，点刷新重新生成</span></div>
    <button type="button" class="btn" data-refresh><span class="spin" data-spin hidden></span><span data-label>刷新</span></button>`
  host.insertAdjacentElement('afterend', bar)
  const genEl = bar.querySelector('[data-gen]')
  const btn = bar.querySelector('[data-refresh]')
  const spin = bar.querySelector('[data-spin]')
  const label = bar.querySelector('[data-label]')
  const setBusy = (busy) => {
    if (spin) spin.hidden = !busy
    if (label) label.textContent = busy ? '刷新中…' : '刷新'
    if (btn) btn.disabled = busy
  }

  btn?.addEventListener('click', async () => {
    setBusy(true)
    try {
      if (genEl) genEl.textContent = '刷新中，重载插件并重生成快照'
      if (mp?.options?.set) {
        const cur = (await mp.options.get?.()) || opts || {}
        await mp.options.set({ ...cur, refreshAt: Date.now() })
        setTimeout(() => { try { location.reload() } catch {} }, 2500)
      } else {
        try { location.reload() } catch {}
      }
    } catch (e) {
      setBusy(false)
      if (genEl) genEl.textContent = '刷新失败：' + (e?.message ?? e)
    }
  })

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  }
})()
