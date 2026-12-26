// ── 动画 ──────────────────────────────────────────────────────────────────
// 除了打字，每次变化都整页重画，节点全是新的，CSS transition 跨不过去。所以重画前量一遍（look），重画后比「刚才那一步」和「现在这一步」（after）：
// 刚发生的事记成一条 run，挂上 style.css 里的关键帧；放到一半又重画，就用负延迟从走到的地方接着放；放完了、或已经是下一步，就删掉，不会重放。
function mountMotion(main) {
  const LIVE = 700 // 一条记多久。比最长的动画长就行，只为了到点清掉
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const $ = (s) => main.querySelector(s), $$ = (s) => [...main.querySelectorAll(s)], cells = () => $$('.vw-slots s:not(.fix)')
  const runs = new Map(), births = new Map(), ids = new WeakMap(); let idn = 0, at = 0, hung = [], homeWas = null
  const idOf = (q) => { if (!q) return 0; if (!ids.has(q)) ids.set(q, ++idn); return ids.get(q) }
  const now = () => { const q = S.page === 'learn' ? study.q : null, id = idOf(q); return { page: S.page, id, q, kind: q?.kind, phase: q?.phase, shown: !!q?.shown, sp: q?.sp || '', v: q ? [...core.letters(q.v)] : [], fig: !!$('.vw-fig'), key: [S.page, id, q?.phase, !!q?.shown, q?.sp || ''].join('|') } }
  let prev = null
  const clock = () => document.timeline.currentTime ?? performance.now() // 用动画自己的钟，和画面上的那一帧对得上

  /** 给元素挂动画，gone = 已经走了多少毫秒。每项是 [关键帧, 时长, 缓动, 晚多少毫秒]。 */
  const DUR = { instant: 'var(--duration-instant,.1s)', fast: 'var(--duration-fast,.15s)', base: 'var(--duration-base,.2s)', slow: 'var(--duration-slow,.25s)', shake: 'calc(var(--duration-slow,.25s)*.96)' }
  const EASE = { surface: 'var(--ease-surface,cubic-bezier(.22,1,.36,1))', calm: 'var(--ease-calm,cubic-bezier(.33,1,.68,1))', shake: 'ease-in-out' }
  function fx(el, gone, ...list) {
    if (!el) return
    el.style.animation = [el.style.animation, ...list.map(([name, dur, ease, wait = 0]) => `${name} ${DUR[dur]} ${EASE[ease]} ${Math.round(wait - gone)}ms backwards`)].filter(Boolean).join(',')
    hung.push(el)
  }
  /** 宿主「减少动态效果」和「只淡入淡出」把时长压成 0，但不压延迟，错开的那几条会晚一拍冒出来。量一下实际时长，被压过就全撤掉。 */
  const squashed = (el) => parseFloat(getComputedStyle(el).animationDuration) < 0.01
  function settle() {
    const el = hung.find((n) => n.isConnected)
    if (el && squashed(el)) { for (const n of hung) { n.style.animation = ''; delete n.dataset.roll } runs.clear(); births.clear() }
    hung = []
  }

  const rectOf = (el) => el?.getBoundingClientRect() ?? null
  /** 从重画前的位置滑到现在的位置：交给宿主，界面缩放和减少动态效果它会处理。叠加在关键帧上，互不影响。Forsion 2.15.16 和更早的版本没有这个函数，直接到位。 */
  const slide = (el, was) => ctx.ui?.slideFrom?.(el, was)
  const veil = (n) => { const c = getComputedStyle(n); return { o: +c.opacity, y: parseFloat(c.translate.split(' ')[1]) || 0 } }
  /** 进场还没放完就换了状态：从当时的深浅和位置接着走。 */
  const from = (n, v) => { if (!n || !v) return; n.style.setProperty('--vw-o0', v.o); n.style.setProperty('--vw-y0', `${v.y}px`) }
  const carry = (n, v, g) => { if (v && (v.o < 1 || v.y)) { from(n, v); fx(n, g, ['vw-on', 'fast', 'calm']) } }

  /** 检验页上选了什么：几排各选中第几个，亮着哪几种题。 */
  const picks = () => ({ segs: $$('.vw-seg').map((s) => [...s.children].findIndex((b) => 'on' in b.dataset)), chips: $$('.vw-chips button').map((b) => 'on' in b.dataset), n: $('[data-n]')?.dataset.n })
  /** 进度页上几条比例现在画到多长（百分比）。 */
  const rates = () => Object.fromEntries($$('[data-rate]').map((n) => { const i = n.querySelector('.vw-bar i'); return [n.dataset.rate, (rectOf(i).width / rectOf(i.parentNode).width) * 100] }))
  const BLOCKS = '.vw-scroll>.vw-c,.vw-scroll>.vw-sec', TITLE = ['.vw-kana', '.vw-w', '.vw-ph'], BAR = '.vw-top .vw-bar i'
  /** 重画之前量一遍。动到一半的，量到的就是半路上的位置。 */
  function look() {
    if (reduced.matches) return {}
    if (prev?.page === 'exam') return { ...picks(), thumbs: $$('.vw-seg u').map(rectOf) }
    if (prev?.page === 'progress') return { rates: rates(), mins: $('[data-mins]')?.dataset.mins, cards: $$('.vw-p').map(rectOf) }
    if (prev?.page !== 'learn') return {}
    for (const r of runs.values()) { const now = r.el?.getAnimations().find((x) => x.animationName)?.currentTime; if (now != null) r.t0 = clock() - now - r.gone } // 挂上到真的开始会晚一帧，以动画自己走到的地方为准，接着放时才不往前蹦
    const w = $('.vw-w'), i = $(BAR), opts = $$('.vw-opt'), head = $('.vw-head')
    return { title: TITLE.map((s) => rectOf($(s))), size: w && getComputedStyle(w).fontSize, big: rectOf($('.vw-big')), blocks: $$(BLOCKS).map(rectOf), bar: i ? (rectOf(i).width / rectOf(i.parentNode).width) * 100 : null, head: head && veil(head), opts: opts.map(veil), hot: opts.findIndex((n) => n.matches('button:hover')) }
  }

  const step = (n) => Math.min(25, 100 / Math.max(1, n - 1)) // 一个比一个晚多少：缺省 25ms，个数多就压短，最后一个最晚 100ms 起步
  /** g = 已经放了多少毫秒，m = 这件事发生时记下的，w = 这次重画前刚量的。滑到一半又重画，就从 w 里的半路位置接着滑。 */
  const PAINT = {
    /** 换题：新题从下面升上来，选项依次跟上 */
    ask(g) {
      const typed = $('.vw-slots,.vw-inp')
      if (typed && $('.vw-sp-m')) { fx($('.vw-sp-m'), g, ['vw-rise', 'fast', 'surface']); fx(typed, g, ['vw-rise', 'fast', 'surface', 25]) } else fx($('.vw-head'), g, ['vw-rise', 'fast', 'surface'])
      $$('.vw-opt').forEach((n, i) => fx(n, g, ['vw-rise', 'fast', 'surface', 25 * (i + 1)]))
    },
    /** 选完：选错的晃一下，对的晚一点亮，眼睛从错的带到对的；其余淡下去 */
    opts(g, m, w) {
      const late = m.wrong ? 90 : 0
      carry($('.vw-head'), m.head, g)
      $$('.vw-opt').forEach((n, i) => {
        const r = n.dataset.r
        if (i === m.hot) n.style.setProperty('--vw-ov0', 'var(--overlay-light)') // 鼠标还在上面：悬停的底色一起褪掉
        if (r === 'dim') { from(n, m.opts[i]); return fx(n, g, ['vw-on', 'fast', 'calm']) }
        carry(n, m.opts[i], g)
        if (r === 'ok') { fx(n, g, ['vw-mix', 'fast', 'calm', late]); fx(n.querySelector('svg'), g, ['vw-tick', 'fast', 'surface', late]) }
        if (r === 'no') { fx(n, g, ['vw-mix', 'fast', 'calm'], ['vw-shake', 'shake', 'shake']); fx(n.querySelector('em'), g, ['vw-fade', 'fast', 'calm']) }
      })
      $$('.vw-late').forEach((n) => fx(n, g, ['vw-fade', 'fast', 'calm', 30])) // 看图选词答完才写的释义和出处
      if (!m.big) return
      slide($('.vw-big'), w.big)
      fx($('.vw-w'), g, ['vw-fade', 'fast', 'calm']); fx($('.vw-kana'), g, ['vw-fade', 'fast', 'calm'])
    },
    /** 题 → 词卡：单词从题里的位置滑过来，其余随后淡入。题里没有这个词（打单词）就从下面升上来 */
    card(g, m, w) {
      TITLE.forEach((s, i) => { const n = $(s); if (m.title[i]) slide(n, w.title?.[i]); else if (s === '.vw-ph') fx(n, g, ['vw-fade', 'fast', 'calm', 30]); else fx(n, g, ['vw-rise', 'fast', 'surface']) })
      fx($('.vw-means'), g, ['vw-fade', 'fast', 'calm', 30]); $$(BLOCKS).forEach((n) => fx(n, g, ['vw-fade', 'fast', 'calm', 60])); if (m.fig) fx($('.vw-fig'), g, ['vw-fade', 'fast', 'calm', 90])
    },
    /** 打单词出对错：全对从左到右绿过去，打错只晃错的那几格 */
    slots(g, m) {
      const all = cells(), gap = step(all.length), bad = [['vw-mix', 'fast', 'calm'], ...(m.shake ? [['vw-shake', 'shake', 'shake']] : [])]
      all.forEach((n, i) => { if (n.dataset.r === 'ok') fx(n, g, ['vw-mix', 'fast', 'calm', m.sweep ? gap * i : 0]); if (n.dataset.r === 'no') fx(n, g, ...bad) })
      fx($('.vw-inp'), g, ...bad); $$('.vw-sp-r>*').forEach((n) => fx(n, g, ['vw-fade', 'fast', 'calm', 30]))
    },
    /** 跟读出了结果 */
    said(g) { $$('.vw-sp-r>*').forEach((n) => fx(n, g, ['vw-up', 'fast', 'calm'])) },
    bar(g, m) { const i = $(BAR); if (i) { i.style.setProperty('--vw-from', `${m.from}%`); fx(i, g, ['vw-bar', 'slow', 'calm']) } },
    /** 图比词卡晚到：图淡入，下面的几块从原位滑下去 */
    pic(g, m, w) { fx($('.vw-fig'), g, ['vw-fade', 'base', 'calm']); $$(BLOCKS).forEach((n, i) => slide(n, w.blocks?.[i])) },
    /** 换到检验、成绩这样的整页：标记了 data-seq 的几块依次升上来 */
    page(g) { const list = $$('[data-seq]'), gap = step(Math.min(list.length, 8)); list.forEach((n, i) => fx(n, g, ['vw-rise', 'fast', 'surface', gap * Math.min(i, 7)])) },
    /** 检验页换了选项：选中的底色从旧位置滑过去，题型的颜色褪变，题数淡入 */
    picks(g, m, w) {
      $$('.vw-seg u').forEach((n, i) => { if (m.segs.includes(i)) slide(n, w.thumbs?.[i]) })
      $$('.vw-chips button').forEach((n, i) => { if (m.chips.includes(i)) fx(n, g, ['on' in n.dataset ? 'vw-chip1' : 'vw-chip0', 'fast', 'calm']) })
      if (m.n) fx($('[data-n]'), g, ['vw-fade', 'fast', 'calm'])
    },
    /** 答题记录读到了：几条比例从原来的长度长到现在的，刚出来的那几行淡入；读得慢、别的卡片已经摆好时，下面的卡片滑下去让位 */
    rates(g, m, w) {
      $$('[data-rate]').forEach((n) => { const was = m.from[n.dataset.rate]; n.style.setProperty('--vw-from', `${was ?? 0}%`); fx(n.querySelector('.vw-bar i'), g, ['vw-bar', 'slow', 'calm']); if (was === undefined) fx(n, g, ['vw-fade', 'fast', 'calm']) })
      if (m.mins) fx($('[data-mins]'), g, ['vw-fade', 'fast', 'calm'])
      if (m.move) $$('.vw-p').forEach((n, i) => slide(n, w.cards?.[i]))
    },
    sum(g) { const rows = $$('.vw-sum>div'), gap = step(Math.min(rows.length, 10)); rows.forEach((n, i) => fx(n, g, ['vw-up', 'fast', 'surface', gap * Math.min(i, 9)])) },
    /** 首页的数字从上次看到的滚到现在的 */
    home(g, m) { $$('.vw-two b').forEach((b, i) => { if (m.from[i] === m.to[i]) return; b.dataset.roll = ''; b.style.setProperty('--vw-n0', m.from[i]); b.style.setProperty('--vw-n1', m.to[i]); fx(b, g, ['vw-roll', 'slow', 'calm']) }) },
  }

  const PAGES = ['exam', 'examdone', 'progress']
  /** 刚才（a）→ 现在（b），发生了哪几件事。 */
  function decide(a, b, m) {
    const start = (name, x = {}, key = b.key) => runs.set(name, { t0: at, key, m: x }), same = a.id === b.id
    if (b.q) {
      const answered = same && a.phase === 'ask' && b.phase !== 'ask', typed = core.KINDS[b.kind].typed
      if (!same && b.phase === 'ask') start('ask')
      if (answered && b.q.opts) start('opts', { wrong: b.q.pick >= 0 && b.q.r === 'no', hot: m.hot, opts: m.opts || [], head: m.head, big: b.kind === 'audio' && m.big })
      if (same && typed && (answered || (a.phase === 'retype' && (b.phase === 'done' || (b.shown && !a.shown))))) start('slots', { sweep: b.phase === 'done', shake: b.phase !== 'done' && b.v.length > 0 })
      if (same && a.sp !== b.sp) start('said')
      if (same && a.phase === 'done' && b.phase === 'card') start('card', { title: m.title?.[1] && m.size === getComputedStyle($('.vw-w')).fontSize ? m.title : [], fig: b.fig })
      if (same && a.phase === 'card' && b.phase === 'card' && !a.fig && b.fig) start('pic')
      const i = $(BAR), to = i ? parseFloat(i.style.width) : null, run = runs.get('bar')
      if (to === null || m.bar == null || (run && run.m.to !== to)) runs.delete('bar')
      if (a.q && to !== null && m.bar != null && !runs.has('bar') && Math.abs(to - m.bar) > 0.6) start('bar', { from: m.bar, to }, '')
    } else runs.delete('bar')
    if (PAGES.includes(b.page) && a.page !== b.page) start('page')
    if (b.page === 'exam' && a.page === 'exam' && m.segs) { const was = m, now = picks(), diff = (p, q) => q.flatMap((v, i) => (v !== p[i] ? [i] : [])), segs = diff(was.segs, now.segs), chips = diff(was.chips, now.chips); if (segs.length || chips.length) start('picks', { segs, chips, n: was.n !== now.n }) }
    if (b.page === 'progress' && a.page === 'progress' && m.rates && !runs.has('rates')) {
      const now = Object.fromEntries($$('[data-rate]').map((n) => [n.dataset.rate, parseFloat(n.querySelector('.vw-bar i').style.width)])), mins = m.mins !== $('[data-mins]')?.dataset.mins
      if (mins || Object.keys(now).some((k) => Math.abs(now[k] - (m.rates[k] ?? 0)) > 0.6)) start('rates', { from: m.rates, mins, move: at - (runs.get('page')?.t0 ?? -LIVE) > 250 }) // 进场的 250ms 里直接到位
    }
    if (b.page === 'summary' && a.page !== 'summary') start('sum')
    if (b.page === 'home' && a.page !== 'home' && homeWas && String(homeWas) !== String(nums())) start('home', { from: homeWas, to: nums() })
  }
  const nums = () => $$('.vw-two b').map((n) => +n.textContent)

  /** 只有新打的那个字母淡入。只包格子里的字，不碰真的输入框，光标、选区和输入法组字都不受影响。 */
  function letters(a, b) {
    const all = cells()
    if (!all.length || a.id !== b.id || b.phase === 'done' || b.shown) return births.clear()
    for (const i of [...births.keys()]) if (!b.v[i]) births.delete(i)
    const t = clock(); b.v.forEach((c, i) => { if (c !== a.v[i]) births.set(i, t) })
    if (reduced.matches) return births.clear()
    for (const [i, t0] of births) {
      const n = all[i], g = t - t0; if (g >= 100 || !n?.textContent) { births.delete(i); continue }
      const e = document.createElement('i'); e.textContent = n.textContent; n.replaceChildren(e); fx(e, g, ['vw-up', 'instant', 'calm'])
    }
  }

  /** 喇叭跟着真的发音亮。重画后按已经念了多久接着亮；念完从当时的深浅回到原样。 */
  function lamp() {
    const all = $$('[data-a=say]'), on = talk?.at && talk.q && talk.q === study.q && !reduced.matches
    for (const n of all) {
      const was = 'live' in n.dataset, is = on && (all.length === 1 || !n.dataset.l || n.dataset.l === talk.tag), arcs = [...n.querySelectorAll('svg path')]
      if (is && !was) { n.style.setProperty('--vw-ld', `${Math.round(talk.at - performance.now())}ms`); delete n.dataset.rest; n.dataset.live = ''; if (arcs[1] && squashed(arcs[1])) delete n.dataset.live }
      if (!is && was) { const o = arcs.map((p) => getComputedStyle(p).opacity); delete n.dataset.live; arcs.forEach((p, i) => p.style.setProperty('--vw-o', o[i])); n.dataset.rest = '' }
    }
  }
  lamps.add(lamp)

  /** 跟读时的波形：最近十几次的响度，从右边进来。 */
  const wave = () => { if (reduced.matches || ctx.app.motion?.().reduce) return; $$('.vw-wave[data-on] i').forEach((n, i) => { n.style.transform = `scaleY(${(1 + mic.level[i] * 4.6).toFixed(2)})` }) }
  waves.add(wave)

  return {
    look,
    /** 重画之后。m 是 look() 量到的。 */
    after(m) {
      const a = prev, b = prev = now(); at = clock()
      if (a && !reduced.matches) { // 刚打开视图时没有「刚才」，什么都不放
        decide(a, b, m)
        for (const [name, r] of runs) {
          const gone = at - r.t0
          if (gone > LIVE || (r.key && r.key !== b.key)) { runs.delete(name); continue }
          const n = hung.length; PAINT[name](gone, r.m, m); r.el = hung[n]; r.gone = gone
        }
        letters(a, b); settle()
      }
      if (b.page === 'home') homeWas = nums()
      lamp(); wave()
    },
    /** 打了一个字，没有整页重画。 */
    typed() { if (!prev?.q) return; const a = prev; prev = { ...a, v: [...core.letters(study.q.v)] }; letters(a, prev); settle() },
    stop() { lamps.delete(lamp); waves.delete(wave) },
  }
}
