// ── 单词模式：对话里出词单 ────────────────────────────────────────────────
// 词单由引擎半存（tangu-plugins/vocab，一条对话一份），这里只读它、勾选、改名，和把它存成词书。对话本身是 Forsion 的。
const MODE = 'words'
const canWords = () => !!(ctx.tangu?.request && (ctx.tangu.chatModeLock || ctx.tangu.startChatMode))
/** 路径里只能有字母、数字、`_`、`-`，别的宿主会拒；词的编号带冒号，走请求体。 */
async function eng(path, body) {
  const r = await ctx.tangu.request('vocab', path, body ? { method: 'POST', body } : undefined)
  if (r?.error) throw Object.assign(new Error(String(r.error)), { code: String(r.error) })
  return r
}
/** 等词书和词典读好；没有笔记库、版本太旧就说原因。 */
async function booksReady() {
  wake(); for (let i = 0; i < 100 && S.phase === 'loading'; i++) await wait(100)
  if (S.phase !== 'ready') throw S.error || core.fail(S.phase === 'novault' ? 'novault' : 'notready')
  await loadDict()
}

// 会话 → 它的词单。有人看着才去读：Agent 在忙时一秒一次，停下来时再读一次。
const WL = new Map()
const wl = (sid) => { if (!WL.has(sid)) WL.set(sid, { sid, list: null, err: '', asked: false, busy: false, saving: false, subs: new Set(), line: Promise.resolve(), wait: 0, again: 0, kept: null, stop: null }); return WL.get(sid) }
const paintWl = (w) => { for (const f of [...w.subs]) f() }
/** 一份词单的请求排着队发，一个回来再发下一个，读到的不会比刚改的旧。后面还有排着的，这次的样子就不画，免得刚点的勾闪回去。 */
function askWl(w, job) {
  w.wait++
  return (w.line = w.line.then(async () => {
    let list = null, err = ''
    try { list = (await job()).list } catch (e) { err = e?.code || 'unavailable' }
    if (--w.wait) return !err
    if (!err) w.list = list
    w.err = err; w.asked = true; paintWl(w)
    clearTimeout(w.again); if (err) w.again = setTimeout(() => { if (!S.gone && w.subs.size) void pullWl(w) }, 3000)
    return !err
  }))
}
const pullWl = (w) => askWl(w, () => eng(`/list/${w.sid}`))
const postWl = (w, what, body) => askWl(w, () => eng(`/list/${w.sid}/${what}`, body))
function followWl(sid, f) {
  const w = wl(sid); w.subs.add(f)
  if (w.subs.size === 1) {
    let timer = 0
    const at = (s) => { const b = !!s && !['idle', 'done', 'error'].includes(s.phase); if (b === w.busy) return; w.busy = b; clearInterval(timer); if (b) timer = setInterval(() => { if (!w.wait) void pullWl(w) }, 1000); void pullWl(w) }
    const look = () => void pullWl(w); addEventListener('focus', look) // 别的窗口里也能改这份
    const off = ctx.tangu.subscribeAgentStatus?.(at, sid); w.stop = () => { off?.(); removeEventListener('focus', look); clearInterval(timer); w.busy = false }
    at(ctx.tangu.agentStatus?.(sid)); void pullWl(w)
  } else if (w.asked) queueMicrotask(f)
  void loadDict().then(() => { if (w.subs.has(f)) f() })
  return () => { if (w.subs.delete(f) && !w.subs.size) { w.stop?.(); w.stop = null } }
}

/** 英语音标以词典为准；词典里没有的标出来。 */
const rowOf = (l, r) => { const d = l.lang === 'en' ? dict(r.id) : null; return { ...r, lang: l.lang, ph: d?.ph || r.ph, ai: l.lang === 'en' && !!dictMap?.size && !d } }
const ticked = (l) => l.rows.filter((r) => !r.off)
const senseOf = (r) => `${r.pos} ${r.m}`.trim()
const asWord = (r) => ({ w: r.w, mean: senseOf(r), ph: r.ph, ex: r.ex })
const phOf = (r) => (r.ph ? (r.lang === 'ja' ? r.ph : `/${r.ph}/`) : '')
const markEx = (r) => { const [a, w, z] = core.splitEx(r.ex, core.splitArt(r.lang, r.w).w); return `${esc(a)}${w ? `<b>${esc(w)}</b>` : ''}${esc(z || '')}` }
/** 这份词单存成过的那本，还在才算。引擎没记下时用这个窗口记着的 `kept`；整份换过、一个词都对不上了就不认。 */
function savedIn(w) {
  const l = w.list, k = l?.saved || w.kept; if (!l || !k || k.root !== root() || S.phase !== 'ready') return null
  const b = book(k.path); return b && (l.saved || l.rows.some((r) => b.byId.has(r.id))) ? b : null
}

/** 往已有的词书后面加词，书里有的跳过。 */
async function addTo(b, rows) {
  const home = S.home, more = rows.filter((x) => !b.byId.has(core.kid(b.lang, x.w))).map((x) => ({ ...x, row: core.rid(Math.random) })), ids = more.map((x) => core.kid(b.lang, x.w)); if (!more.length) return 0
  await navigator.locks.request(LOCK, async () => {
    if (root() !== home) throw core.fail('vault')
    // 回调只看给它的表：落盘时宿主可能在新内容上重放一遍
    if (!ctx.databases.mutate(b.path, (d) => core.addRows(d, b.map, more, [], uiLang())) && !ids.every((id) => book(b.path)?.byId.has(id))) throw core.fail('write')
    if (!(await wordsOnDisk(b, ids, home))) throw core.fail('write')
  })
  return more.length
}
async function saveWl(w) {
  if (w.saving || !w.list) return
  w.saving = true; paintWl(w)
  try {
    await booksReady()
    await navigator.locks.request(`${LOCK}-words`, async () => {
      // 先重新读一遍：别的窗口可能刚改过。读不到就停下，不拿手上的旧样子去存
      let ok = await pullWl(w); while (w.wait) ok = await w.line
      if (!ok || !w.list) throw core.fail('wlist')
      const l = w.list, rows = ticked(l).map((r) => asWord(rowOf(l, r))), b = savedIn(w), home = S.home; if (!rows.length) return
      if (b) { const n = await addTo(b, rows); return say(t('w_added', { n, b: b.name }), { key: 'vocab' }) }
      const path = await createBook({ name: l.name || t('w_name'), lang: l.lang, words: rows }); w.kept = { path, root: home }
      if (await postWl(w, 'saved', w.kept)) w.kept = null
      say(t('w_saved', { b: book(path)?.name || l.name }), { key: 'vocab' })
    })
  } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }) } finally { w.saving = false; paintWl(w) }
}

// ── 词单的样子：单词 Space 里、Tangu 右侧、对话里的卡片，都从同一份读 ──
/** 一份能勾选的词单，画进 box。返回收尾函数。 */
function mountWl(box, sid) {
  const w = wl(sid), rows = new Map(); let shape = '', fresh = true, dead = false // fresh：第一次画，行不做进场；dead：收掉了，排在后面的重画不许再动 box
  const doneLine = (l) => `<span class="vw-num">${t('w_on', { n: ticked(l).length })}${l.known.length ? `<i>${t('w_known', { n: l.known.length })}</i>` : ''}</span>`
  const button = (l) => {
    const b = savedIn(w), more = b ? ticked(l).filter((r) => !b.byId.has(r.id)).length : 0
    if (b && !more) return `<button class="vw-btn fill lg" data-wl="book">${t('w_open')}</button>`
    return `<button class="vw-pri" data-wl="save" ${w.saving || w.busy || !ticked(l).length ? 'disabled' : ''}>${w.saving ? t('w_saving') : b ? t('w_more', { n: more }) : t('saveBook')}</button>`
  }
  const rowHtml = (r) => { return `<input type="checkbox" data-tick="${esc(r.id)}" aria-label="${esc(r.w)}"><u>${ic('check', 12)}</u><span class="w"><b lang="${r.lang}">${esc(r.w)}</b><small>${esc(phOf(r))}</small></span><span class="m">${esc(senseOf(r))}${r.ai ? `<small>${t('w_ai')}</small>` : ''}</span><span class="e" lang="${r.lang}">${markEx(r)}</span>` }
  /** 一行一个节点，认词不认位置：别的行加进来、去掉、改了意思，这一行都不重画，勾选的动画也不断。 */
  function drawRows(list, l) {
    const now = new Set(l.rows.map((r) => r.id)); let at = null
    for (const [id, n] of rows) if (!now.has(id)) { rows.delete(id); n.dataset.out = ''; setTimeout(() => n.remove(), 160) }
    for (const r0 of l.rows) {
      const r = rowOf(l, r0), html = rowHtml(r); let n = rows.get(r.id)
      if (!n) { n = document.createElement('label'); n.className = 'vw-wl'; if (!fresh) n.dataset.new = ''; rows.set(r.id, n) }
      if (n._was !== html) { n.innerHTML = html; n._was = html; icons(n) }
      n.firstChild.checked = !r.off
      if ((at ? at.nextSibling : list.firstChild) !== n && !n.isConnected) list.insertBefore(n, at ? at.nextSibling : list.firstChild)
      at = n
    }
    fresh = false
  }
  function draw() {
    if (dead) return
    const l = w.list
    if (!l || !l.rows.length) {
      const [head, line] = w.err ? [t('w_errT'), t(TEXT.zh[`w_e_${w.err}`] ? `w_e_${w.err}` : 'w_e_unavailable')] : !w.asked ? ['', ''] : [t('w_noneT'), t('w_noneD')]
      if (shape !== 'none') { box.innerHTML = '<div class="vw-mid2"><div class="vw-wl0"><b></b><p class="vw-mut"></p></div></div>'; shape = 'none'; rows.clear(); fresh = false }
      box.querySelector('.vw-wl0 b').textContent = head; box.querySelector('.vw-wl0 p').textContent = line; return
    }
    if (shape !== 'list') { box.innerHTML = `<div class="vw-wlt"><input class="vw-wln" data-wln spellcheck="false" aria-label="${esc(t('name'))}" placeholder="${esc(t('w_name'))}"></div><div class="vw-wls"></div><div class="vw-wlf"><span class="st"></span><span class="sp"></span><span class="bt"></span></div>`; shape = 'list' }
    const name = box.querySelector('[data-wln]'); if (document.activeElement !== name) name.value = l.name
    drawRows(box.querySelector('.vw-wls'), l)
    box.querySelector('.st').innerHTML = w.err ? esc(t('w_stale')) : w.busy ? `<span class="vw-num">${t('w_busy', { n: l.rows.length })}</span>` : doneLine(l)
    const bt = box.querySelector('.bt'), b = button(l); if (bt._was !== b) { bt.innerHTML = b; bt._was = b }
  }
  const onChange = (e) => {
    const id = e.target.dataset?.tick
    if (id) { const on = e.target.checked, r = w.list?.rows.find((x) => x.id === id); if (!r) return; w.list = { ...w.list, rows: w.list.rows.map((x) => (x === r ? { ...x, off: on ? undefined : true } : x)) }; paintWl(w); void postWl(w, 'tick', { id, on }).then((ok) => { if (!ok) { say(t('w_notSaved'), { level: 'warning', key: 'vocab' }); void pullWl(w) } }) }
    if (e.target.matches?.('[data-wln]')) { const v = core.clean(e.target.value); if (!v) { e.target.value = w.list?.name || ''; return } if (v !== w.list?.name) void postWl(w, 'rename', { name: v }).then((ok) => { if (!ok) { say(t('w_notSaved'), { level: 'warning', key: 'vocab' }); void pullWl(w) } }) }
  }
  const onClick = (e) => { const a = e.target.closest('[data-wl]')?.dataset.wl; if (a === 'save') void saveWl(w); if (a === 'book') openSaved(w) }
  const onKey = (e) => { if (e.target.matches?.('[data-wln]') && e.key === 'Enter' && !e.isComposing) e.target.blur() }
  box.addEventListener('change', onChange); box.addEventListener('click', onClick); box.addEventListener('keydown', onKey)
  const off = followWl(sid, draw); listeners.add(draw); wake(); draw()
  return () => { dead = true; off(); listeners.delete(draw); for (const [k, f] of [['change', onChange], ['click', onClick], ['keydown', onKey]]) box.removeEventListener(k, f); box.replaceChildren() }
}
const openSaved = (w) => { const b = savedIn(w); if (b) openIn('words', b.path) }
/** 去单词 Space 的某一页。 */
const openIn = (page, path) => void whenReady(() => { if (page === 'learn') return void begin('new'); if (page === 'review') return void begin('review'); if (path) Object.assign(W, { path, q: '', f: 'all', adding: false }); goto(page) })

// ── 单词 Space 里的「让 AI 出一本」：左边对话，右边词单 ──
const Make = { sid: '', tab: 'chat', live: null }
/** 对话挂在 .vw 外面的 dock 里：.vw 里给按钮、输入框定的样式不能落到 Forsion 的对话上。 */
function mountMake(wrap, main) {
  const dock = document.createElement('div'); dock.className = 'vw-dockchat'; wrap.append(dock)
  let off = null, on = null, sid = ''
  const side = () => main.querySelector('.vw-mk')
  const draw = () => {
    const has = !!(sid && wl(sid).list?.rows.length); wrap.dataset.mk = has ? 'list' : 'ask'; wrap.dataset.mt = has ? Make.tab : 'chat'
    for (const b of main.querySelectorAll('[data-mt]')) b.toggleAttribute('data-on', b.dataset.mt === wrap.dataset.mt)
  }
  const attach = (id) => { if (id === sid) return; off?.(); on?.(); sid = Make.sid = id; Make.tab = 'chat'; const n = side(); if (n) off = mountWl(n, id); on = followWl(id, draw); draw() }
  const chat = ctx.tangu.mountChat(dock, { mode: MODE, onSession: attach })
  draw()
  return (Make.live = { draw, renew: () => void chat.renew?.(), dispose() { Make.live = null; Make.sid = ''; off?.(); on?.(); chat.dispose(); dock.remove(); delete wrap.dataset.mk; delete wrap.dataset.mt } })
}
async function openMaker() {
  if (ctx.tangu.chatModeLock) { ctx.openView('main'); return goto('make') }
  const r = await ctx.tangu.startChatMode(MODE).catch(() => null); if (!r?.ok) say(t('w_off'), { level: 'warning', key: 'vocab' }) // 还不能锁定模式的版本：去 Tangu 里开一条
}
/** 从对话里的卡片打开整份词单：已经在单词 Space 里并排着就不另开。 */
function showWl(sid) { if (Make.live && Make.sid === sid) { Make.tab = 'list'; Make.live.draw(); return } ctx.openView('list', { location: 'right', params: { sessionId: sid } }) }

// ── 词卡和小组件 ──
const SIDOK = /^[A-Za-z0-9_-]{1,128}$/, IDOK = /^[a-z]{2}:[^\n]{1,80}$/
/** 生词本：每种语言一本，按名字认。 */
const nbNames = (lang) => ['zh', 'en'].map((u) => `${TEXT[u].w_nb}${lang === 'en' ? '' : ` · ${L(lang)[u]}`}`)
const holding = (id) => S.books.find((b) => b.byId.has(id)) || null
async function keepWord(r) {
  await booksReady(); const had = holding(r.id); if (had) return had
  const names = nbNames(r.lang), b = S.books.find((x) => x.lang === r.lang && names.includes(x.name)), row = asWord(rowOf({ lang: r.lang }, r))
  if (b) { await addTo(b, [row]); return b }
  return book(await createBook({ name: names[uiLang() === 'en' ? 1 : 0], lang: r.lang, words: [row] }))
}
/** 卡片的盒子：在对话里按内容高，在主页和仪表盘里占满给它的格子。 */
function cardBox(el, surface, cls, paint) {
  const box = document.createElement('div'); box.className = `vw vwc ${cls}`; const full = ['home', 'dashboard'].includes(surface); if (full) el.style.height = '100%'; box.toggleAttribute('data-full', full); el.append(box)
  const draw = () => { box.innerHTML = paint(); icons(box) }
  return [box, draw]
}
const needBooks = (f) => () => (S.phase === 'ready' && S.books.length ? f() : `<p class="vw-mut vwc-no">${S.phase === 'loading' ? '' : t('w_noBooks')}</p>`)
/** 今日一词：正在背的那本里，记错过的先来，每天换一个；点「换一个」往后翻。 */
const Day = { shift: 0 }
function dayWord() {
  const b = book(); if (!b) return null
  const l = b.words.filter((x) => core.usable(x)), k = l.filter((x) => (S.cards.get(x.id)?.miss || 0) > 0).sort((x, y) => S.cards.get(y.id).miss - S.cards.get(x.id).miss), list = k.length ? k : l
  return list.length ? list[([...today()].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) + Day.shift) % list.length] : null
}
const CARD = {
  list: {
    title: ['词单', 'Word list'], sizes: ['md', 'wide', 'lg'], tool: ['word_list', (r) => (SIDOK.test(r.list) ? { list: r.list } : null)],
    mount(el, w) {
      const sid = w.params.list; if (!SIDOK.test(sid)) throw new Error('bad params')
      // 「没有了」只认这张卡出现以后读到的：对话刚开时先读过一次，那时词单还没出，而报过「已删除」就收不回来
      let told = false, read = false, dead = false
      const x = wl(sid), [box, draw] = cardBox(el, w.surface, 'c-list', () => {
        const l = x.list; if (!l && !told && read && !x.wait && !x.err) { told = true; w.markDeleted?.() }
        if (!l) return `<p class="vw-mut vwc-no">${x.err ? t('w_cant') : told ? t('w_gone') : ''}</p>`
        const on = ticked(l), b = savedIn(x), more = b ? on.filter((r) => !b.byId.has(r.id)).length : on.length
        return `<div class="tt"><b>${esc(l.name || t('w_name'))}</b><small class="vw-num">${t('words', { n: on.length })}</small></div>${on.slice(0, 3).map((r) => `<div class="ln"><b lang="${l.lang}">${esc(r.w)}</b><span>${esc(senseOf(r))}</span></div>`).join('')}${on.length > 3 ? `<div class="ln"><span>${t('w_rest', { n: on.length - 3 })}</span></div>` : ''}<div class="ac"><button class="vw-btn fill" data-c="open">${t('w_list')}</button>${b && !more ? `<button class="vw-btn fill" data-c="book">${t('w_open')}</button>` : `<button class="vw-btn fill" data-c="save" ${x.saving || x.busy || !on.length ? 'disabled' : ''}>${x.saving ? t('w_saving') : b ? t('w_more', { n: more }) : t('saveBook')}</button>`}</div>`
      })
      box.addEventListener('click', (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c === 'open') showWl(sid); if (c === 'save') void saveWl(x); if (c === 'book') openSaved(x) })
      const off = followWl(sid, draw); listeners.add(draw); wake(); draw(); void pullWl(x).then(() => { read = true; if (!dead) draw() })
      return () => { dead = true; off(); listeners.delete(draw); box.remove() }
    },
  },
  word: {
    title: ['词卡', 'Word card'], sizes: ['md', 'wide'], tool: ['word_card', (r) => (IDOK.test(r.id) ? { id: r.id } : null)],
    mount(el, w) {
      const id = w.params.id; if (!IDOK.test(id)) throw new Error('bad params')
      let x = null, busy = false, asked = false, gone = false; try { const r = JSON.parse(w.call.result); if (r.id === id && Object.hasOwn(core.LANGS, r.lang)) x = r } catch { /* 钉在别处的没有这次调用，下面去读 */ }
      const [box, draw] = cardBox(el, w.surface, 'c-one', () => {
        if (!x) return `<p class="vw-mut vwc-no">${asked ? t('w_cant') : ''}</p>`
        const r = rowOf(x, x), b = S.phase === 'ready' ? holding(id) : null
        return `<div class="hd"><b lang="${r.lang}">${esc(r.w)}</b>${env.voice(r.lang) ? `<button class="vw-btn sq" data-c="say" aria-label="${t('play')}">${ic('volume', 15)}</button>` : ''}<small>${esc(phOf(r))}</small><span class="sp"></span>${b ? `<small class="in">${t('w_in', { b: esc(b.name) })}</small>` : `<button class="vw-btn fill" data-c="keep" ${busy ? 'disabled' : ''}>${t('w_keep')}</button>`}</div><div>${esc(senseOf(r))}</div>${r.ex ? `<p lang="${r.lang}">${markEx(r)}</p>` : ''}`
      })
      box.addEventListener('click', async (e) => {
        const c = e.target.closest('[data-c]')?.dataset.c
        if (c === 'say') speak(x.w, L(x.lang).tag)
        if (c === 'keep' && !busy) { busy = true; draw(); try { const b = await keepWord(x); say(t('w_kept', { w: x.w, b: b?.name || '' }), { key: 'vocab' }) } catch (err) { say(errText(err), { level: 'warning', key: 'vocab' }) } busy = false; if (!gone) draw() }
      })
      listeners.add(draw); wake(); draw(); void loadDict().then(() => { if (!gone) draw() })
      eng('/word', { id }).then((r) => { if (r.word) x = r.word; else if (!x) w.markDeleted?.() }, () => {}).then(() => { asked = true; if (!gone) draw() })
      return () => { gone = true; listeners.delete(draw); box.remove() }
    },
  },
  today: {
    title: ['单词 · 今天', 'Words · Today'], sizes: ['sm', 'md', 'wide'], lib: true,
    mount: (el, w) => liveCard(el, w, 'c-today', () => { const c = counts(), week = Array.from({ length: 7 }, (_, i) => core.addDays(today(), i - 6)); return `<div class="nums"><button data-go="learn"><b>${fmt(c.new)}</b><span>${t('learn')}</span></button><button data-go="review"><b>${fmt(c.review)}</b><span>${t('review')}</span></button></div><div class="wk">${week.map((d) => `<i ${S.days.has(d) ? 'data-d' : ''}></i>`).join('')}<span>${c.streak ? t('w_streak', { n: c.streak }) : t('w_start')}</span></div>` }),
    data() { const c = counts(); return { layout: 'stat', value: fmt(c.new + c.review), unit: t('todo'), label: t('w_todo'), delta: `${t('learn')} ${fmt(c.new)} · ${t('review')} ${fmt(c.review)}`, tone: 'muted' } },
  },
  daily: {
    title: ['今日一词', 'Word of the day'], sizes: ['md', 'wide', 'lg'], lib: true,
    mount(el, w) {
      let open = false, just = false // just：刚点开的那一次才放动画，之后跟着进度重画不重放
      return liveCard(el, w, 'c-word', () => { const x = dayWord(); if (!x) return `<p class="vw-mut vwc-no">${t('w_noUse')}</p>`; const f = picFor(x), src = f && picSrc(f); return `<div class="tx"><div class="hd"><b lang="${x.lang}">${esc(disp(x))}</b>${env.voice(x.lang) ? `<button class="vw-btn sq" data-c="say" aria-label="${t('play')}">${ic('volume', 15)}</button>` : ''}</div><small>${esc(x.ph ? (x.lang === 'ja' ? x.ph : `/${x.ph}/`) : '')}</small>${open ? `<div class="mn" ${just ? 'data-new' : ''}><div>${esc(x.m.slice(0, 2).map(sense).join('；'))}</div><p lang="${x.lang}">${exMark(x)}</p></div>` : `<div class="mn"><button class="vw-btn fill" data-c="open">${t('w_see')}</button></div>`}<button class="vw-btn sq nx" data-c="next" title="${t('w_next')}" aria-label="${t('w_next')}">${ic('refresh', 14)}</button></div>${src ? `<img src="${esc(src)}" alt="" draggable="false">` : ''}` },
        (c, draw) => { const x = dayWord(); if (!x) return; if (c === 'say') speak(disp(x), L(x.lang).tag); if (c === 'open') { open = just = true; draw(); just = false } if (c === 'next') { Day.shift++; open = false; draw() } })
    },
    data() { const x = dayWord(); if (!x) return { layout: 'list', rows: [], empty: t('w_noUse') }; return { layout: 'item', title: disp(x), text: [x.m.slice(0, 2).map(sense).join('；'), x.ex].filter(Boolean).join('\n'), source: book().name } },
  },
  books: {
    title: ['词书进度', 'Word book progress'], sizes: ['md', 'wide', 'lg'], lib: true,
    mount: (el, w) => liveCard(el, w, 'c-books', () => S.books.slice(0, 6).map((b) => { const n = b.words.length, a = learnedOf(b); return `<button data-book="${esc(b.path)}"><span>${esc(b.name)}</span><small class="vw-num">${fmt(a)} / ${fmt(n)}</small>${bar(n ? a / n : 0)}</button>` }).join('')),
    data: () => ({ layout: 'list', rows: S.books.slice(0, 6).map((b) => ({ id: b.path, title: b.name, meta: `${fmt(learnedOf(b))} / ${fmt(b.words.length)}` })) }),
  },
}
const exMark = (x) => { const [a, w, z] = core.splitEx(x.ex || '', x.w); return `${esc(a)}${w ? `<b>${esc(w)}</b>` : ''}${esc(z || '')}` }
/** 主页和仪表盘上的三张：跟着词书和进度走，点了去单词 Space。 */
function liveCard(el, w, cls, paint, act) {
  const [box, draw] = cardBox(el, w.surface, cls, needBooks(paint))
  box.addEventListener('click', (e) => { const d = e.target.closest('button')?.dataset; if (!d) return; if (d.go) openIn(d.go); if (d.book) openIn('words', d.book); if (d.c) act?.(d.c, draw) })
  box.addEventListener('error', picBroken, true)
  listeners.add(draw); wake(); draw(); return () => { listeners.delete(draw); box.remove() }
}
function installWords() {
  if (canWords()) {
    ctx.tangu.registerChatMode?.({ id: MODE, icon: 'languages', process: 'folded', composer: { placeholder: { zh: TEXT.zh.w_ask, en: TEXT.en.w_ask } }, surround: { side: { view: 'list' } } })
    ctx.registerView({
      id: 'list', title: { zh: '词单', en: 'Word list' }, icon: 'languages', layout: { minWidth: 300, preferredWidth: 430 },
      mount(el, view) {
        const box = document.createElement('div'); box.className = 'vw vw-side'; el.append(box); let off = null, sid = null
        const follow = () => { const id = view?.getParams?.()?.sessionId, next = SIDOK.test(id) ? id : ''; if (next === sid) return; off?.(); off = null; sid = next; if (sid) off = mountWl(box, sid); else box.innerHTML = `<div class="vw-mid2"><div class="vw-wl0"><b>${t('w_noneT')}</b><p class="vw-mut">${t('w_noChat')}</p></div></div>` }
        const un = view?.onParamsChanged?.(follow); follow()
        return () => { un?.(); off?.(); box.remove() }
      },
    })
    ctx.registerToolLabel?.({
      tool: ['word_list', 'word_card'],
      describe({ tool, args, result, phase, locale }) {
        const T = (k, v) => (TEXT[locale] || TEXT.zh)[k].replace(/\{(\w+)\}/g, (_, x) => String(v?.[x] ?? '')), run = phase === 'running'
        if (tool === 'word_card') return typeof args?.word === 'string' ? { text: T(run ? 'w_l_card1' : 'w_l_card', { w: args.word.slice(0, 60) }) } : null
        let r = {}; try { r = JSON.parse(result) } catch { /* 还没有结果，或者没成 */ }
        const bits = [r.added && T('w_l_add', { n: r.added }), r.removed && T('w_l_del', { n: r.removed })].filter(Boolean)
        const s = bits.join(locale === 'en' ? ', ' : '，')
        return { text: run || !s ? T('w_l_list') : s[0].toUpperCase() + s.slice(1) }
      },
    })
    ctx.registerCommand({ id: 'vocab-make', title: () => t('w_make'), keywords: 'words ai generate list 单词 词书 出词 生成', run: () => void (ctx.tangu.chatModeLock ? whenReady(openMaker) : openMaker()) })
  }
  for (const [id, c] of Object.entries(CARD)) {
    if (c.tool && !canWords()) continue
    ctx.registerWidget?.({
      id, title: { zh: c.title[0], en: c.title[1] }, sizes: c.sizes, mount: (el, w) => c.mount(el, w), ...(c.lib ? { library: { params: {} } } : {}),
      ...(c.tool ? { tools: [{ tool: c.tool[0], params: (call) => c.tool[1](JSON.parse(call.result)) }] } : {}),
      ...(c.data ? { async data() { await booksReady().catch((e) => { if (S.phase !== 'novault') throw e }); return S.phase === 'ready' && S.books.length ? c.data() : { layout: 'list', rows: [], empty: t('w_noBooks') } } } : {}),
    })
  }
  // 只交数据的那几处不会自己更新：数变了告诉宿主再来取一次
  let was = '', timer = 0
  listeners.add(() => { clearTimeout(timer); timer = setTimeout(() => { if (S.gone || S.phase !== 'ready') return; const c = counts(), now = JSON.stringify([c.new, c.review, c.streak, S.cur, today(), S.books.map((b) => [b.name, learnedOf(b), b.words.length])]); if (now === was) return; if (was) for (const k of ['today', 'daily', 'books']) ctx.widgets?.invalidate?.(k); was = now }, 1500) })
}
