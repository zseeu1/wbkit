// 面板只读区块（0.5.0）：成长任务自动面板 + 任务进度表（猫猫旅行下方）。
// 数据来自插件加载时写的 page/data.js（globalThis.WBKIT）。
// 沙盒页无网络，这里只负责渲染，不发任何请求。
;(function () {
  if (typeof document === 'undefined') return
  const V = globalThis.WBKIT
  if (!V || !V.totals) return
  const travelPanel = document.getElementById('travel')
  if (!travelPanel) return

  const mp = globalThis.magpie
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e }
  const isIntl = (a) => a?.provider === 'workbuddy-ai' || a?.region === 'intl'
  // 成长任务与猫猫旅行都只对国内版账号生效；只有国际版账号时整块隐藏
  const hasCn = (V.accounts || []).some((a) => !isIntl(a))
  if (!hasCn) { travelPanel.hidden = true; return }

  // ---- 成长任务每日自动（与签到/旅行统一的 control 面板）----
  const auto = V.panel || {}
  const autoPanel = el('section', 'control')
  autoPanel.innerHTML = `
    <div class="ctl-left">
      <span class="ctl-title">成长任务</span>
      <span class="ctl-sub">${auto.autoTasks ? `已开，每天 ${esc(auto.taskAt || '09:10')}（±5 分钟防风控）` : '关（打开后到点自动对所有国内版账号跑一轮成长任务）'}</span>
    </div>
    <div class="ctl-right ctl-row">
      <label class="time">
        <input type="time" data-a-at value="${esc(auto.taskAt || '09:10')}"/>
        <span>±5 分</span>
      </label>
      <label class="switch">
        <input type="checkbox" data-a-auto ${auto.autoTasks ? 'checked' : ''}/>
        <span class="track"><span class="knob"></span></span>
      </label>
    </div>`
  travelPanel.insertAdjacentElement('afterend', autoPanel)

  const autoCb = autoPanel.querySelector('[data-a-auto]')
  const autoAt = autoPanel.querySelector('[data-a-at]')
  const autoSub = autoPanel.querySelector('.ctl-sub')
  let saving = false
  const saveAuto = async () => {
    if (saving) return; saving = true
    try {
      if (mp?.options?.get && mp?.options?.set) {
        const cur = (await mp.options.get()) || {}
        await mp.options.set({ ...cur, autoTasks: !!autoCb.checked, taskAt: autoAt.value || '09:10' })
        if (autoSub) autoSub.textContent = autoCb.checked ? `已开，每天 ${autoAt.value || '09:10'}（±5 分钟防风控）` : '关（打开后到点自动对所有国内版账号跑一轮成长任务）'
      }
    } catch {} finally { saving = false }
  }
  autoCb?.addEventListener('change', saveAuto)
  autoAt?.addEventListener('change', saveAuto)

  // ---- 任务进度表（成长任务面板下方）----
  const withTasks = (V.accounts || []).filter((a) => !isIntl(a) && a.taskStats && a.taskStats.total > 0)
  if (withTasks.length) {
    const rows = withTasks.map((a) => {
      const st = a.taskStats
      // 未完成列把「需本人完成」的任务也列出来并标注，否则待接取 2 却看不出是哪两个
      const open = (a.tasks || []).filter((t) => !(t.target > 0 && t.current >= t.target)).slice(0, 4)
      const openHtml = open.length
        ? open.map((t) => `<span class="task-chip${t.manual ? ' manual' : ''}">
            <span class="task-chip-title">${esc(t.title)}</span>
            <span class="task-chip-meta">${esc(t.current)}/${esc(t.target)}${t.reward ? ` · +${esc(t.reward)}` : ''}</span>
            ${t.manual ? '<span class="task-chip-tag">需本人</span>' : ''}
          </span>`).join('')
        : `<span class="c-muted">${a.tasksError ? esc(a.tasksError) : '无'}</span>`
      return `<tr>
        <td class="t-acc" data-label="账号">${esc(a.label)}</td>
        <td class="t-done" data-label="已完成">${esc(st.autoDone ?? st.done)}/${esc(st.autoTotal ?? st.total)}</td>
        <td class="t-active" data-label="进行中">${esc(st.active)}</td>
        <td class="t-todo" data-label="待接取">${esc(st.notAccepted)}</td>
        <td class="t-open" data-label="未完成">${openHtml}</td>
      </tr>`
    }).join('')
    const sec = el('section', 'tasks-section')
    sec.innerHTML = `<h2 class="tasks-title">任务进度</h2>
      <div class="tasks-wrap">
        <table class="tasks-table">
          <thead><tr>
            <th>账号</th><th>已完成</th><th>进行中</th><th>待接取</th><th>未完成</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="tasks-note">已完成只统计插件能自动做的任务；标「需本人」的要你自己去 WorkBuddy 里点。</p>`
    autoPanel.insertAdjacentElement('afterend', sec)
  }
})()
