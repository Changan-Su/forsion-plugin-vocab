/**
 * 动画检查：无头浏览器里跑真的 main.js（去掉大词典），宿主是假的（换位置用的 ctx.ui.slideFrom 是真的，所以 desktop 要比 2.15.16 新），不占屏幕，不用起服务。约 20 秒。
 *   GENESIS_DESKTOP=<装过依赖的 desktop 检出> node test/motion.cjs          全部；截图写进 .raw/motion/（VOCAB_SHOTS 可改）
 *   GENESIS_DESKTOP=<装过依赖的 desktop 检出> node test/motion.cjs --zoom=1.1  界面缩放不是 100% 时再跑一遍：位置差要按缩放折算
 *   GENESIS_DESKTOP=<装过依赖的 desktop 检出> node test/motion.cjs --neg    负对照：去掉「放到哪了」的判断，「同一状态重画不重放」应当变红，变红时退出码是 0
 * 每条动画停住、按 60 帧一格一格读位置和深浅。声音是假的 speechSynthesis，真的响不响要在有声音的窗口里听。
 */
const fs = require('fs'), path = require('path'), DESK = process.env.GENESIS_DESKTOP || path.resolve(__dirname, '../../../Forsion-Genesis/desktop')
const { chromium } = require(path.join(DESK, 'node_modules/playwright-core')), { findChromium } = require(path.join(DESK, 'scripts/lib/find-chromium.cjs'))
const ZOOM = process.argv.find((a) => a.startsWith('--zoom='))?.slice(7) || '' // 界面缩放，和 Forsion 一样写在 body 上
const NEG = process.argv.includes('--neg'), SHOTS = process.env.VOCAB_SHOTS || path.join(__dirname, '../.raw/motion')
let good = 0; const bad = []
const ok = (name, v, info = '') => { if (v) good++; else bad.push(name); console.log(`${v ? 'PASS' : 'FAIL'}  ${name}${info === '' ? '' : `  | ${info}`}`) }
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw new Error(`main.js 里要改的那处变了：${a}`); return s.replace(a, () => b) }

let src = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8').replace(/"dict":"[^"]*"/, '"dict":""')
src = swap(src, '\nreturn () => { S.gone = true', '\nctx.hook({ core, S, P, study, redraw, saveSet, begin, goto, speak, hush, mic, MIC, speakGo, X, A, readAnswers })\nreturn () => { S.gone = true')
if (NEG) src = swap(src, 'const gone = at - r.t0', 'const gone = 0')

// 换位置用的是宿主的 ctx.ui.slideFrom：放真的那份进来，不自己仿一个
const MOTION = path.join(DESK, 'frontend/src/amadeus/plugins/pluginMotion.ts'); if (!fs.existsSync(MOTION)) throw new Error(`这份 Forsion 没有 ctx.ui.slideFrom（要比 2.15.16 新）：${DESK}`)
const SLIDE = require(path.join(DESK, 'node_modules/esbuild')).buildSync({ entryPoints: [MOTION], bundle: true, format: 'iife', globalName: 'host', write: false, alias: { '@lcl': path.join(DESK, '../lcl') } }).outputFiles[0].text

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d.map((x) => `<path d="${x}"/>`).join('')}</svg>`
const ICONS = { volume: svg(['M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z', 'M16 9a5 5 0 0 1 0 6', 'M19.364 18.364a9 9 0 0 0 0-12.728']), check: svg(['M20 6 9 17l-5-5']), more: svg(['M5 12h.01', 'M12 12h.01', 'M19 12h.01']), other: svg(['M4 4h16v16H4z']) }
// 宿主那一侧：颜色和圆角、动效 token、减少动态效果的守卫（Genesis base.css 的 forsion-guard）。R.k 按倍数放慢
const HOST = `:root{color-scheme:light;--font-ui:system-ui,sans-serif;--ui-font-body:13px;--ui-font-meta:12px;--ui-font-caption:11px;--ui-font-heading:14px;--ui-font-display:20px;--text:#1c1c1c;--bg:#f8f7f6;--bg-card:#fdfdfc;--text-muted:#5f5f5d;--text-faint:#726c67;--action-fill:#383837;--on-action:#fbfbfa;--action-fill-hover:#1c1c1c;--overlay-light:rgba(28,28,28,.04);--overlay-medium:rgba(28,28,28,.07);--accent-ink:#1c1c1c;--green:#4f6f52;--danger:#a3503f;--border:#eae9e7;--card-shadow-low:0 1px 2px rgba(0,0,0,.025),0 4px 10px -6px rgba(0,0,0,.07);--card-shadow:0 8px 24px -6px rgba(0,0,0,.05);--radius-md:12px;--radius-sm:8px;--radius-xs:4px;--radius-pill:999px;
--duration-instant:100ms;--duration-fast:150ms;--duration-base:200ms;--duration-slow:250ms;--ease-surface:cubic-bezier(.22,1,.36,1);--ease-calm:cubic-bezier(.33,1,.68,1)}
:root[data-mode=dark]{color-scheme:dark;--text:#ededed;--bg:#1a1a1a;--bg-card:#2b2b2b;--text-muted:#a3a3a3;--text-faint:#969696;--action-fill:#d4d2ce;--on-action:#161018;--overlay-light:rgba(255,255,255,.05);--overlay-medium:rgba(255,255,255,.08);--accent-ink:#f8f7f6;--green:#8fb295;--danger:#d99080;--border:rgba(255,255,255,.08)}
@layer forsion-guard{@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.001ms!important;animation-iteration-count:1!important}}:root[data-motion-fade=on] *,:root[data-motion-fade=on] *::before,:root[data-motion-fade=on] *::after{animation-duration:.001ms!important;animation-iteration-count:1!important}}
html,body{height:100%;margin:0;background:var(--bg);overflow:hidden}#app{position:absolute;inset:0}`
const PIC = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220"><rect width="320" height="220" fill="#8aa0a8"/></svg>')}`
const WORDS = [['hinder', 'ˈhɪndə', 'vt. 阻碍，妨碍', 'Nothing could hinder her from finishing the race.'], ['resilient', 'rɪˈzɪliənt', 'adj. 有韧性的', 'The old lighthouse has stayed resilient through a century of storms.'], ['dwindle', 'ˈdwɪndl', 'vi. 逐渐减少', 'The glacier continues to dwindle year after year.'], ['reconcile', 'ˈrekənsaɪl', 'vt. 使和解', 'It took the two brothers years to reconcile.'], ['meander', 'miˈændə', 'vi. 蜿蜒而行', ''], ['internationalization', '', 'n. 国际化', '']].map(([w, ph, mean, ex]) => ({ w, ph, mean, ex }))

/** 在页面里跑：假声音、假宿主、摆到某一步的工具、逐格读数。 */
function boot({ src, ICONS, WORDS, PIC }) {
  const vs = [['Samantha', 'en-US'], ['Daniel', 'en-GB']].map(([name, lang]) => ({ name, lang, voiceURI: name, localService: true })), said = (window.said = []); let cur = null, timer = 0
  window.mumble = false // true：念完不报
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t } }
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => vs, addEventListener() {}, removeEventListener() {}, speak(u) { said.push(u.text); cur = u; setTimeout(() => cur === u && u.onstart?.(), 5); if (!window.mumble) timer = setTimeout(() => { cur = null; u.onend?.() }, 300) }, cancel() { clearTimeout(timer); const u = cur; cur = null; if (u) setTimeout(() => u.onerror?.(), 0) } } })
  const vault = new Map(), subs = new Set(), views = {}, parse = (t) => JSON.parse(t ?? 'null'), files = new Map(); window.files = files
  const store = { readText: async (p) => { if (p.startsWith('answers/')) { if (window.slow) await new Promise((r) => setTimeout(r, window.slow)); if (window.broken) throw new Error('EIO') } return files.get(p) ?? null }, write: async (p, x) => void files.set(p, x), append: async (p, x) => void files.set(p, (files.get(p) || '') + x), readBytes: async () => null, remove: async () => {}, url: () => PIC, list: async () => [], move: async () => {}, hostPath: async (p) => p }
  const emit = () => { for (const s of [...subs]) s() }
  let settings = null
  const ctx = {
    hook: (x) => { window.H = x }, getLocale: () => window.loc || 'zh', subscribeLocale: () => () => {}, viewLocations: ['left', 'main', 'right', 'bottom'], notify() {}, registerView: (v) => { views[v.id] = v }, registerCommand() {}, registerSettingsPage() {}, openView() {}, closeView() {},
    addStyle: (c) => { const s = document.createElement('style'); s.textContent = c; document.head.append(s) }, loadData: async () => settings, saveData: async (d) => { settings = structuredClone(d) },
    net: { request: async () => { throw new Error('不联网') } }, secrets: { get: async () => null, set: async () => {}, delete: async () => {}, has: async () => false }, tangu: { complete: async () => { throw new Error('没有模型') } }, tts: { available: () => false },
    ui: { slideFrom: host.slideFrom, contextMenu() {}, openDialog() {}, mountEmptyState: () => ({ dispose() {}, update() {} }), mountControl: () => ({ update() {}, dispose() {} }), icon: (n, { size }) => { const d = document.createElement('div'); d.innerHTML = ICONS[n] || ICONS.other; const v = d.firstChild; v.setAttribute('width', size); v.setAttribute('height', size); return v } },
    storage: { ...store, vault: () => store }, app: { vaultRoot: () => '/v', workFolder: () => 'Plugins/vocab', openFile() {}, openSpace: async () => {}, onVaultEvent: () => () => {}, readFile: async (p) => vault.get(p) ?? null, listFiles: async () => [...vault.keys()], readBytes: async () => null, writeBytes: async () => {}, writeFileScoped: async (p, x) => { vault.set(p, x); emit(); return true } },
    databases: { subscribe: (cb, paths) => { const s = () => cb({ ready: true, databases: (paths || [...vault.keys()]).map((p) => [p, parse(vault.get(p))]).filter((x) => x[1]?.columns).map(([path, d]) => ({ path, name: d.name, kind: 'table', columns: d.columns.map((c) => ({ id: c.id, name: c.name, base: c.type })), rows: d.rows.map((r) => ({ id: r.id, name: '', cells: r.cells })) })) }); subs.add(s); s(); return () => subs.delete(s) }, setCell: () => true, addRow: async () => 'x', mutate: (p, fn) => { const n = fn(parse(vault.get(p))); if (n) { vault.set(p, JSON.stringify(n)); emit() } return !!n } },
  }
  const kept = new Map(), core0 = new Function(`${src.split('/* @@HOST */')[0]};return core`)()
  vault.set('Plugins/vocab/试.db', JSON.stringify(core0.newTable({ name: '试', lang: 'en', words: WORDS })))
  new Function('ctx', 'navigator', 'BroadcastChannel', 'localStorage', src)(ctx, { locks: { request: async (n, cb) => cb({ name: n }) } }, class { postMessage() {} close() {} }, { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) })
  const { S, P, study, core } = H, app = document.getElementById('app'), $ = (s) => document.querySelector(s), kid = (w) => core.kid('en', w), wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const pics = (list) => { P.map.clear(); for (const w of list) P.map.set(kid(w), { id: kid(w), k: 'net', f: 'x', u: 1, t: 1, by: 'a', lic: 'CC0' }) }, PICS = ['resilient', 'dwindle']
  const R = (window.R = {
    wait, $, remount: () => { R.off?.(); R.off = views.main.mount(app, null) }, k: (k) => { for (const [n, ms] of Object.entries({ instant: 100, fast: 150, base: 200, slow: 250 })) document.documentElement.style.setProperty(`--duration-${n}`, `${ms * k}ms`) }, ui: ctx.ui,
    /** 摆到某一步，等前面的都放完。 */
    async at(word, { kind = 'mean', phase = 'ask', pick = 'ok', hits = {}, pic = true, v = '' } = {}) {
      S.cards.clear(); S.days.clear(); S.nav = true; pics(pic ? PICS : [])
      const all = new Map(S.books.flatMap((b) => b.words).map((x) => [x.id, x])), names = WORDS.map((x) => x.w), g = core.newGroup({ kind: 'new', words: names.map((w) => all.get(kid(w))), on: { audio: true, type: true }, prev: S.cards })
      for (const [w, n] of Object.entries(hits)) g.hits[kid(w)] = n
      if (kind !== 'mean' && kind !== 'type') { g.hits[kid(word)] = 1; g.force = kind }
      if (kind === 'type') { g.tail = true; for (const w of names) g.hits[kid(w)] = 2 }
      g.queue = [word, ...names.filter((w) => w !== word)].map(kid); study.g = g; study.next(); g.force = ''; const q = study.q; q.v = v
      if (phase !== 'ask') { q.pick = q.opts.findIndex((o) => (o.id === q.id) === (pick === 'ok')); core.settle(g, q, pick); q.phase = phase }
      S.page = 'learn'; H.redraw(); H.hush(); R.remount(); await wait(40)
    },
    pick: (how) => study.pick(study.q.opts.findIndex((o) => (o.id === study.q.id) === (how === 'ok'))), pic: () => { pics(PICS); H.redraw() },
    letter: (c) => { const i = $('.vw-key'); i.value += c; i.dispatchEvent(new InputEvent('input', { bubbles: true })) },
    sum: () => { const rows = WORDS.slice(0, 5).map(({ w }, i) => ({ w, wrong: i % 2, easy: false, days: 1 })); study.drop(); study.last = { kind: 'new', rows }; S.page = 'summary'; H.redraw() },
    /** 当成都学过了，停在某一页。 */
    /** 摆好本月的答题记录：每种题 [答对, 一共]；最近十几天都背过 */
    logs(o) { const now = Date.now(), out = [], day = core.dayOf(now); for (const [k, [a, n]] of Object.entries(o)) for (let i = 0; i < n; i++) out.push(JSON.stringify({ t: now - i, id: kid(WORDS[i % WORDS.length].w), k, r: i < a ? 'ok' : 'no', g: 'review', ms: 9000 })); files.set(`answers/${day.slice(0, 7)}.jsonl`, out.join('\n')); S.days = new Map(Array.from({ length: 12 }, (_, i) => [core.addDays(day, i > 8 ? -i - 2 : -i), { new: new Set(['a', 'b']), review: new Set(['c', 'd', 'e']) }])) },
    async learned(page = 'home') { study.drop(); const day = core.dayOf(Date.now()); S.cards.clear(); WORDS.forEach(({ w }, i) => S.cards.set(kid(w), { id: kid(w), t: i + 1, k: 'review', s: 3, d: 5, due: core.addDays(day, i % 5), last: core.addDays(day, -2), reps: 2, miss: i % 4 })); Object.assign(H.X, { scope: 'book', kinds: { type: true }, n: 10 }); S.page = page; H.redraw(); R.remount(); await wait(40) },
    click: (s) => $(s).click(),
    live: () => document.getAnimations().filter((a) => !(a instanceof CSSTransition) && app.contains(a.effect.target)), text: () => app.innerHTML,
    /** 把正在放的停住，一格一格读。 */
    film(sels = {}, ms = 420) {
      const as = R.live(); as.forEach((a) => a.pause()); const was = as.map((a) => a.currentTime), out = Object.fromEntries(Object.keys(sels).map((k) => [k, []]))
      for (let t = 0; t <= ms; t += 1000 / 60) { as.forEach((a) => { a.currentTime = t }); for (const [k, s] of Object.entries(sels)) { const n = $(s), r = R.box(s), c = getComputedStyle(n); out[k].push({ ...r, o: +c.opacity, mix: parseFloat(c.getPropertyValue('--vw-mix')) || 0, n: +c.getPropertyValue('--vw-n') || 0 }) } }
      const names = as.map((a) => { const e = a.effect.getComputedTiming(); return { name: a.animationName || 'slide', end: Math.round(e.endTime), delay: Math.round(e.delay), cls: a.effect.target.getAttribute('class') || a.effect.target.tagName } })
      as.forEach((a, i) => { a.currentTime = was[i]; a.play() }); return { out, names }
    },
    box: (s) => { const n = $(s), r = n?.getBoundingClientRect(), z = n?.currentCSSZoom || 1; return r && { x: r.left / z, y: r.top / z, w: r.width / z } }, // 折回元素自己的像素，各种界面缩放下用同一套数
  })
  R.remount(); return (async () => { for (let i = 0; i < 200 && S.phase !== 'ready'; i++) await wait(20); await H.saveSet({ group: 5, pics: false, auto: false }); return S.phase })()
}
const mono = (a, tol = 0.02) => { const d = a.slice(1).map((v, i) => v - a[i]); return d.every((v) => v >= -tol) || d.every((v) => v <= tol) }, near = (a, b, t = 1) => Math.abs(a - b) <= t, last = (a) => a[a.length - 1]

;(async () => {
  const t0 = Date.now(), b = await chromium.launch({ executablePath: findChromium() }), errs = []
  const open = async ({ reduce, size = { width: 760, height: 600 } } = {}) => { const c = await b.newContext({ viewport: { width: Math.round(size.width * (ZOOM || 1)), height: Math.round(size.height * (ZOOM || 1)) }, reducedMotion: reduce ? 'reduce' : 'no-preference' }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) }); await p.setContent(`<!doctype html><html lang="zh" data-mode="light"><style>${HOST}</style><body style="zoom:${ZOOM || 1}"><div id="app"></div></body></html>`); await p.addScriptTag({ content: SLIDE }); const s = await p.evaluate(boot, { src, ICONS, WORDS, PIC }); if (s !== 'ready') throw new Error(`插件没起来：${s}`); return p }
  const finish = async () => { ok('没有报错', !errs.length, errs.slice(0, 3).join(' | ')); console.log(`\n${good} 过 ${bad.length} 不过${bad.length ? `：${bad.join('；')}` : ''}，${((Date.now() - t0) / 1000).toFixed(0)} 秒`); await b.close() }
  const P = await open(), run = (f, a) => P.evaluate(f, a)
  /** 摆好 → 量 → 走一步 → 逐格读。prep / go 是写在页面里跑的代码。 */
  const act = (prep, go, sels = {}, p = P) => p.evaluate(async ([prep, go, sels]) => { const J = (s) => (0, eval)(`(async () => { ${s} })`)(); await J(prep); const was = Object.fromEntries(Object.entries(sels).map(([k, s]) => [k, R.box(s)])); await J(go); return { was, ...R.film(sels) } }, [prep, go, sels])
  const replay = async () => { const n = await run(async () => { await R.at('hinder', { phase: 'card' }); H.study.advance(); const first = R.live().length; await R.wait(900); H.redraw(); return [first, R.live().length] }); ok('同一状态重画不重放', n[0] > 0 && n[1] === 0, String(n)) }
  if (NEG) { await replay(); const red = bad.length > 0; await finish(); console.log(red ? '负对照变红，符合预期' : '负对照没变红，检查本身有问题'); process.exit(red ? 0 : 1) }

  const ends = (x) => Math.max(...x.names.map((n) => n.end)), by = (x, n) => x.names.filter((a) => a.name === n)
  let x = await act(`await R.at('hinder', { phase: 'card' })`, `H.study.advance()`, { head: '.vw-head', o4: '.vw-opt:nth-child(4)' }), ys = x.out.head.map((v) => v.y)
  ok('换题：单词从下方 8px 淡入', near(ys[0] - last(ys), 8, 0.2) && x.out.head[0].o === 0 && mono(ys) && mono(x.out.head.map((v) => v.o)))
  ok('换题：四个选项依次晚 25ms，250ms 内走完', String(x.names.filter((n) => n.cls === 'vw-opt').map((n) => n.delay)) === '25,50,75,100' && ends(x) <= 250 && mono(x.out.o4.map((v) => v.o)), `${ends(x)}ms`)
  x = await act(`await R.at('dwindle')`, `R.pick('ok')`, { w: '.vw-w', ok: '.vw-opt[data-r=ok]', dim: '.vw-opt[data-r=dim]' })
  ok('答对：底色渐变、勾落位、其余淡下去，单词和行都不动', mono(x.out.ok.map((v) => v.mix)) && x.out.ok[0].mix === 0 && last(x.out.ok).mix === 17 && x.out.dim[0].o === 1 && near(last(x.out.dim).o, 0.5, 0.01) && by(x, 'vw-tick').length === 1 && x.out.w.every((v) => v.y === x.out.w[0].y) && x.out.ok.every((v) => v.x === x.out.ok[0].x && v.y === x.out.ok[0].y) && ends(x) <= 250)
  x = await act(`await R.at('dwindle')`, `R.pick('no')`, { no: '.vw-opt[data-r=no]', ok: '.vw-opt[data-r=ok]' }); const xs = x.out.no.map((v) => v.x - last(x.out.no).x)
  ok('答错：选错的晃一次 ±4px，首尾在原位，每帧不超过 2px', near(Math.min(...xs), -4, 0.4) && near(Math.max(...xs), 4, 0.4) && near(xs[0], 0, 0.1) && xs.slice(1).filter((v, i) => v * xs[i] < 0).length === 1 && Math.max(...xs.slice(1).map((v, i) => Math.abs(v - xs[i]))) < 2, `${Math.min(...xs).toFixed(1)} / ${Math.max(...xs).toFixed(1)}`)
  ok('答错：正确的那行晚 90ms 才亮', x.out.ok[4].mix === 0 && x.out.ok[8].mix > 0 && last(x.out.ok).mix === 17 && ends(x) <= 250, `${ends(x)}ms`)
  /* 选项还在升上来就选错 */ x = await act(`await R.at('hinder', { phase: 'card' }); H.study.advance(); R.live().forEach((a) => { a.pause(); a.currentTime = 50 })`, `const i = H.study.q.opts.findIndex((o) => o.id !== H.study.q.id); window.y0 = R.box('.vw-opt:nth-child(' + (i + 1) + ')').y; R.pick('no')`, { no: '.vw-opt[data-r=no]' })
  ys = x.out.no.map((v) => v.y); const y0 = await run(() => window.y0); ok('进场还没放完就答错：从当时的位置接着落下，不跳', near(ys[0], y0, 0.2) && ys[0] - last(ys) > 1 && mono(ys) && by(x, 'vw-shake').length === 1, `${(y0 - last(ys)).toFixed(1)}px → ${(ys[0] - last(ys)).toFixed(1)}px`)
  x = await act(`await R.at('resilient', { phase: 'done' })`, `H.study.go()`, { w: '.vw-w', ph: '.vw-ph' }); ys = x.out.w.map((v) => v.y)
  ok('进词卡：单词和音标从题里的位置滑过去', near(ys[0], x.was.w.y) && near(x.out.ph[0].y, x.was.ph.y) && ys[0] - last(ys) > 5 && mono(ys) && mono(x.out.ph.map((v) => v.y)), `${ys[0].toFixed(0)} → ${last(ys).toFixed(0)}`)
  ok('进词卡：释义、例句、图各晚 30ms 淡入', String([...new Set(by(x, 'vw-fade').map((n) => n.delay))].sort((p, q) => p - q)) === '30,60,90' && ends(x) <= 250)
  x = await act(`await R.at('resilient', { phase: 'done' }); window.keep = R.ui.slideFrom; delete R.ui.slideFrom`, `H.study.go(); R.ui.slideFrom = window.keep`, { w: '.vw-w' })
  ok('没有 slideFrom 的旧版：单词直接到位，其余照常淡入', x.out.w.every((v) => v.y === x.out.w[0].y) && x.was.w.y - x.out.w[0].y > 5 && !by(x, 'slide').length && by(x, 'vw-fade').length > 1)
  x = await act(`await R.at('resilient', { kind: 'audio', phase: 'done', pick: 'no' })`, `H.study.go()`, { w: '.vw-w' }); const wx = x.out.w.map((v) => v.x)
  ok('听音题进词卡：单词从中间滑到左边', near(wx[0], x.was.w.x) && wx[0] - last(wx) > 100 && mono(wx), `${wx[0].toFixed(0)} → ${last(wx).toFixed(0)}`)
  x = await act(`await R.at('resilient', { kind: 'audio' })`, `R.pick('ok')`, { big: '.vw-big' }); ys = x.out.big.map((v) => v.y)
  ok('听音题答完：喇叭从原位让开', near(ys[0], x.was.big.y) && mono(ys), `${ys[0].toFixed(0)} → ${last(ys).toFixed(0)}`)
  x = await act(`await R.at('hinder', { kind: 'type' }); for (const c of 'hin') R.letter(c); await R.wait(300)`, `R.letter('d')`)
  ok('打字：只有新打的那个字母在动', x.names.length === 1 && x.names[0].name === 'vw-up' && x.names[0].end === 100)
  x = await act(`await R.at('resilient', { kind: 'type', v: 'resilient' })`, `H.study.submit()`); const sw = by(x, 'vw-mix').map((n) => n.delay)
  ok('打对：绿色从左到右，长词也在 250ms 内', sw.length === 9 && sw[0] === 0 && sw[8] > sw[0] && mono(sw) && ends(x) <= 250, `每格晚 ${sw[1]}ms`)
  x = await act(`await R.at('hinder', { kind: 'type', v: 'hindar' })`, `H.study.submit()`); const wrong = await run(() => document.querySelectorAll('.vw-slots s[data-r=no]').length)
  ok('打错：只晃错的那几格', wrong === 1 && by(x, 'vw-shake').length === 1 && ends(x) <= 250)
  x = await act(`await R.at('dwindle', { hits: { hinder: 1, resilient: 1 } })`, `R.pick('ok')`, { bar: '.vw-top .vw-bar i' }); const bw = x.out.bar.map((v) => v.w)
  ok('进度条从旧长度走到新长度', near(bw[0], x.was.bar.w, 0.6) && last(bw) - bw[0] > 3 && mono(bw), `${bw[0].toFixed(0)} → ${last(bw).toFixed(0)}px`)
  x = await act(`await R.at('dwindle', { phase: 'card', pic: false })`, `R.pic()`, { f: '.vw-fig', c: '.vw-scroll>.vw-c' })
  const cy = x.out.c.map((v) => v.y)
  ok('图后到：图淡入，例句卡从原位滑下去', near(cy[0], x.was.c.y) && last(cy) - cy[0] > 5 && mono(cy) && x.out.f[0].o === 0 && last(x.out.f).o === 1, `${cy[0].toFixed(0)} → ${last(cy).toFixed(0)}`)
  x = await act(`await R.at('meander', { kind: 'type' })`, `R.sum()`); ok('小结：五行依次淡入', String(x.names.map((n) => n.delay)) === '0,25,50,75,100' && ends(x) <= 250)
  x = await act(`H.study.drop(); H.S.page = 'home'; H.redraw(); await R.wait(20); window.n0 = +R.$('.vw-two b').textContent; await R.at('hinder'); H.study.drop(); H.S.page = 'home'; H.redraw(); H.S.page = 'modes'; H.redraw(); const w = H.S.books[0].words[0]; H.S.days.set(H.core.dayOf(Date.now()), { new: new Set([w.id, 'a', 'b']), review: new Set() }); H.S.set.daily = 6; H.S.last++`, `H.S.page = 'home'; H.redraw()`, { b: '.vw-two b' }); const hn = x.out.b.map((v) => v.n), seen = await run(() => +R.$('.vw-two b').textContent)
  ok('首页：数字从旧值滚到新值', hn[0] === 6 && last(hn) === seen && seen === 3 && mono(hn), `${hn[0]} → ${last(hn)}`)
  await run(() => { H.S.set.daily = 20 })

  await replay()
  x = await run(async () => { await R.at('hinder'); R.remount(); return R.live().length }); ok('重新打开视图时不放', x === 0)
  x = await run(async () => { R.k(2.5); await R.at('resilient', { phase: 'done' }); H.study.go(); await R.wait(120); const y = () => R.box('.vw-w').y, a = y(); H.redraw(); const b1 = y(); H.study.advance(); const ph = H.study.q.phase, n = document.querySelectorAll('button.vw-opt').length; await R.wait(160); const o = () => getComputedStyle(R.$('.vw-opt[data-r=dim]')).opacity, i = H.study.q.opts.findIndex((p) => p.id !== H.study.q.id), o1 = getComputedStyle(document.querySelectorAll('.vw-opt')[i]).opacity; R.pick('ok'); const o2 = o(), done = H.study.q.phase; R.k(1); return { a, b1, ph, n, o1: +o1, o2: +o2, done } })
  ok('放到一半重画，从半路接着放', near(x.a, x.b1, 1.5), `${x.a.toFixed(1)} / ${x.b1.toFixed(1)}`)
  ok('放到一半按键照常：新题出来，选项马上能选', x.ph === 'ask' && x.n === 4 && x.done === 'done')
  ok('选项还没升到位就答：从当时的深浅接着走', near(x.o1, x.o2, 0.05) && x.o1 > 0 && x.o1 < 1, `${x.o1.toFixed(2)} / ${x.o2.toFixed(2)}`)
  x = await run(async () => { R.k(2.5); const w = () => R.box('.vw-top .vw-bar i').w; await R.at('hinder'); R.pick('ok'); await R.wait(120); const a = w(); H.study.go(); const c = w(); H.study.advance(); R.pick('ok'); const d = w(); R.k(1); return [a, c, d] }); ok('进度条走到一半又答对一题，从半路接着走', near(x[0], x[1]) && near(x[1], x[2]), x.map((v) => v.toFixed(1)).join(' / '))

  x = await run(async () => { await R.at('hinder', { kind: 'type' }); const i = R.$('.vw-key'); i.focus(); for (const c of 'hin') R.letter(c); i.setSelectionRange(1, 2); H.redraw(); const n = R.$('.vw-key'), sel = [document.activeElement === n, n.selectionStart, n.selectionEnd]; n.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); n.value = 'hinx'; n.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true })); await R.wait(150); H.redraw(); const kept = R.$('.vw-key') === n && n.value === 'hinx' && R.live().length === 0; n.value = 'hind'; n.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); return { sel, kept, v: H.study.q.v, cells: [...document.querySelectorAll('.vw-slots s')].map((s) => s.textContent).join('') } })
  ok('光标和选区在重画后还在', String(x.sel) === 'true,1,2', String(x.sel)); ok('输入法组字时不重画、不放，提交后照常落字', x.kept && x.v === 'hind' && x.cells === 'hind', JSON.stringify(x))
  // 长词和日语、韩语用真的输入框，动画直接挂在它身上
  x = await run(async () => { await R.at('resilient', { phase: 'card' }); const g = H.study.g, id = H.core.kid('en', 'internationalization'); g.queue = [g.queue[0], id]; g.tail = true; for (const k of g.queue) g.hits[k] = 2; H.study.advance(); const i = R.$('.vw-inp'), rise = R.live().some((a) => a.effect.target === i), foc = document.activeElement === i; i.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); i.value = 'inte'; i.setSelectionRange(1, 3); H.redraw(); await R.wait(300); const kept = R.$('.vw-inp') === i && i.selectionStart === 1 && i.selectionEnd === 3 && i.value === 'inte'; i.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); const n = R.$('.vw-inp'), after = [n !== i, document.activeElement === n, n.value, n.selectionStart, n.selectionEnd, R.live().length]; H.study.submit(); return [rise, foc, kept, ...after, R.live().filter((a) => a.effect.target === R.$('.vw-inp')).map((a) => a.animationName).join('+')] })
  ok('整条输入框（长词）：进场时组字不断，光标和选区还在，打错晃一次', String(x) === 'true,true,true,true,true,inte,1,3,0,vw-mix+vw-shake', String(x))
  x = await run(async () => { const out = []; for (const [w, kind] of [['hinder', 'type'], ['dwindle', 'audio']]) { await R.at('resilient', { phase: 'card' }); const g = H.study.g, id = H.core.kid('en', w); g.queue = [g.queue[0], id, ...g.queue.slice(1).filter((k) => k !== id)]; if (kind === 'type') { g.tail = true; for (const k of g.queue) g.hits[k] = 2 } else g.hits[id] = 1; H.study.advance(); out.push([H.study.q.kind, H.study.q.phase, R.text().includes(w)].join()); await R.wait(300); H.redraw(); out.push(R.text().includes(w)) } return out })
  ok('答完前页面里没有答案', String(x) === 'type,ask,false,false,audio,ask,false,false', String(x))

  // 另外几种题型
  x = await act(`await R.at('resilient', { kind: 'pic' })`, `R.pick('no')`, { img: '.vw-qpic', late: '.vw-late', no: '.vw-opt[data-r=no]' })
  ok('看图选词答错：图不动，释义和出处晚 30ms 淡入，选错的晃一次', x.out.img.every((v) => v.x === x.out.img[0].x && v.y === x.out.img[0].y && v.y === x.was.img.y) && x.out.late[0].o === 0 && last(x.out.late).o === 1 && by(x, 'vw-shake').length === 1 && by(x, 'vw-fade').some((n) => n.delay === 30) && ends(x) <= 250, `${ends(x)}ms`)
  x = await act(`await R.at('hinder', { phase: 'card' }); const g = H.study.g; g.hits[g.queue[1]] = 1; g.force = 'word'`, `H.study.advance()`, { head: '.vw-head', o2: '.vw-opt:nth-child(2)' })
  ok('看义选词：题目升上来，两列选项依次跟上', x.out.head[0].o === 0 && near(x.out.head[0].y - last(x.out.head).y, 8, 0.2) && x.out.o2[0].x - x.out.head[0].x > 150 && String(x.names.filter((n) => n.cls === 'vw-opt').map((n) => n.delay)) === '25,50,75,100' && ends(x) <= 250)
  x = await act(`await R.at('hinder', { kind: 'cloze' }); for (const c of 'hin') R.letter(c); await R.wait(300)`, `R.letter('d')`, { s: '.vw-sent' }); ok('例句填空：只有新打的字母在动，句子不动', x.names.length === 1 && x.names[0].name === 'vw-up' && x.out.s.every((v) => v.y === x.out.s[0].y))
  x = await act(`await R.at('resilient', { kind: 'cloze', v: 'resilient' })`, `H.study.submit()`, { s: '.vw-sent' }); ok('例句填空打对：绿色从左到右，句子在原位', by(x, 'vw-mix').length === 9 && mono(by(x, 'vw-mix').map((n) => n.delay)) && near(x.was.s.y, last(x.out.s).y, 0.1) && ends(x) <= 250, `${x.was.s.y} / ${last(x.out.s).y}`)
  x = await act(`await R.at('dwindle', { kind: 'dict', v: 'dwindel' })`, `H.study.submit()`, { big: '.vw-big' }); ok('听写打错：喇叭不动，只晃错的那几格', x.out.big.every((v) => v.y === x.was.big.y) && by(x, 'vw-shake').length === 2 && ends(x) <= 250, String(by(x, 'vw-shake').length))
  x = await run(async () => { await R.at('resilient', { kind: 'dict' }); const w = document.querySelectorAll('.vw-slots s')[0].offsetWidth; await R.at('resilient', { kind: 'pic' }); const f = R.$('.vw-foot').getBoundingClientRect(), z = R.$('.vw-foot').currentCSSZoom || 1; return [w, f.bottom / z <= 600.5] }); ok('听写的格子和打单词一样大；看图选词在 600 高的窗口里放得下', x[0] >= 40 && x[1], String(x))
  x = await run(async () => { const out = []; for (const kind of ['cloze', 'dict', 'pic', 'word']) { await R.at('resilient', { kind }); const box = R.$('.vw-in').cloneNode(true); box.querySelectorAll('.vw-opts').forEach((n) => n.remove()); out.push([H.study.q.kind, H.study.q.phase, /resilient/i.test(box.outerHTML)].join()) } return out })
  ok('新题型答完前，选项以外没有答案（图的说明文字里也没有）', String(x) === 'cloze,ask,false,dict,ask,false,pic,ask,false,word,ask,false', String(x))
  x = await run(async () => { await R.at('hinder', { kind: 'dict' }); const i = R.$('.vw-key'); i.focus(); R.letter('h'); const n0 = said.length; R.$('.vw-big').click(); const a = [said.length - n0, document.activeElement === R.$('.vw-key')]; R.$('.vw-key').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); return [...a, said.length - n0, H.study.q.v] })
  ok('听写：点喇叭、按空格都再念一遍，光标还在输入框里', String(x) === '1,true,2,h', String(x))

  x = await run(async () => { // 假麦克风：响度由这里推
    H.mic.ready = true; window.tangu = { transcribeAudio: async () => window.say, asrLocalStatus: async () => ({ ready: true }) }; let level; H.MIC.open = async (f) => { level = f; return { cancel() {}, stop: async () => ({ audioBase64: '', url: 'blob:x', peak: 1 }) } }
    const bars = () => [...document.querySelectorAll('.vw-wave i')].map((n) => +(/scaleY\(([\d.]+)/.exec(n.style.transform) || [0, 1])[1]), out = []; await R.at('resilient', { kind: 'speak' }); out.push(H.study.q.kind, Math.max(...bars())); await H.speakGo(); level(0.1); level(0.02); out.push(bars()[11] > 4, bars()[12] < 2); H.redraw(); out.push(bars()[11] > 4)
    window.say = 'nothing'; H.speakGo(); await R.wait(20); out.push(H.study.q.sp, R.live().map((a) => a.animationName).join('+')); await R.wait(250); H.redraw(); out.push(R.live().length); H.speakGo(); await R.wait(20); window.say = 'resilient'; H.speakGo(); await R.wait(20); out.push(H.study.q.phase, R.live().some((a) => a.animationName === 'vw-up')); return out })
  ok('跟读：波形跟着响度走，重画不断；出结果时淡入一次', String(x) === 'speak,1,true,true,true,miss,vw-up,0,done,true', String(x))

  // 单词检验
  x = await act(`await R.learned('home')`, `H.goto('exam')`, { h: '.vw-h', go: '.vw-xgo' }); ok('进检验页：几块依次升上来，250ms 内走完', x.out.h[0].o === 0 && near(x.out.h[0].y - last(x.out.h).y, 8, 0.2) && last(x.out.go).o === 1 && mono(x.names.map((n) => n.delay)) && x.names.length === 6 && ends(x) <= 250, `${ends(x)}ms`)
  x = await act(`await R.learned('exam'); window.t0 = R.box('.vw-seg u').x`, `R.click('[data-sc=miss]')`, { u: '.vw-seg u', h: '.vw-h' }); const ux = x.out.u.map((v) => v.x), t0x = await run(() => window.t0)
  ok('换范围：选中的底色从旧位置滑过去，页面不重放', near(ux[0], t0x) && last(ux) - ux[0] > 100 && mono(ux) && x.out.h.every((v) => v.o === 1) && !by(x, 'vw-rise').length, `${ux[0].toFixed(0)} → ${last(ux).toFixed(0)}`)
  x = await act(`await R.learned('exam')`, `R.click('[data-xk=word]')`); ok('加一种题：只有这一枚变色，题数淡入', by(x, 'vw-chip1').length === 1 && by(x, 'vw-fade').length === 1 && x.names.length === 2, x.names.map((n) => n.name).join()); x = await act(``, `R.click('[data-xk=word]')`); ok('再点一次变回去', by(x, 'vw-chip0').length === 1 && !by(x, 'vw-chip1').length)
  x = await act(`await R.learned('exam'); await H.begin('exam')`, `const q = H.study.q; q.v = 'zzz'; H.study.submit()`, { head: '.vw-sp-m', bar: '.vw-top .vw-bar i' }); ok('检验答错：不出对错，直接换下一题', x.out.head[0].o === 0 && !by(x, 'vw-shake').length && !by(x, 'vw-mix').length && last(x.out.bar).w > x.out.bar[0].w && (await run(() => H.study.q.phase === 'ask' && !document.querySelector('[data-r],[data-a=hint],[data-a=easy]'))))
  x = await run(async () => { const out = []; for (const k of ['type', 'cloze', 'dict']) { await R.learned('exam'); H.X.kinds = { [k]: true }; await H.begin('exam'); out.push([H.study.q.kind, R.text().includes(H.study.word().w)].join()) } return out }); ok('检验答完前页面里没有答案', String(x) === 'type,false,cloze,false,dict,false', String(x))
  x = await act(`await R.learned('exam'); await H.begin('exam'); while (H.study.g.at < 5) { H.study.q.v = H.study.g.at % 2 ? 'zzz' : H.study.word().w; H.study.submit() }`, `H.study.q.v = 'zzz'; H.study.submit()`, { h: '.vw-h' }); ok('出成绩：几块依次升上来', x.out.h[0].o === 0 && by(x, 'vw-rise').length === 5 && mono(x.names.map((n) => n.delay)) && ends(x) <= 250 && /3 \/ 6/.test(await run(() => R.$('.vw-h').textContent)), `${ends(x)}ms`)

  // 看词选义那页有「美」「英」两个喇叭，只亮正在念的
  x = await run(async () => { await R.at('resilient'); const n = () => document.querySelectorAll('[data-live]').length, arcs = () => R.live().filter((a) => /^vw-arc/.test(a.animationName)), out = [n()]; H.study.say(); out.push(n()); await R.wait(60); out.push(n(), arcs().length); H.redraw(); out.push(n(), arcs().every((a) => a.currentTime >= 0 && a.effect.getTiming().delay < 0)); await R.wait(400); out.push(n(), document.querySelectorAll('[data-rest]').length); return out })
  ok('喇叭：真的出声才亮，两道弧依次，重画不断，念完停', String(x) === '0,0,1,2,1,true,0,1', String(x))
  x = await run(async () => { const n = () => document.querySelectorAll('[data-live]').length, out = []; await R.at('resilient'); H.study.say(); await R.wait(40); H.hush(); out.push(n()); H.study.say(); await R.wait(40); H.study.say('en-GB'); await R.wait(40); out.push(R.$('[data-live]').dataset.l); R.pick('ok'); H.study.go(); H.study.advance(); out.push(n()); await R.at('resilient'); window.mumble = true; H.study.say(); await R.wait(4000); out.push(n()); await R.wait(1200); out.push(n()); window.mumble = false; return out })
  ok('喇叭：关掉、换题就灭，再念一句换到那一个；念完不报时 5 秒灭', String(x) === '0,en-GB,0,1,0', String(x))

  // 进度页
  const LOG = `{ mean: [23, 25], audio: [13, 16], type: [16, 25] }`, bars = () => run(() => [...document.querySelectorAll('[data-rate]')].map((n) => `${n.dataset.rate} ${n.querySelector('.vw-bar i').style.width}${n.querySelector('button') ? ' 去练' : ''}`).join())
  x = await act(`await R.learned('home'); R.logs(${LOG}); H.A.v = null`, `H.goto('progress'); await R.wait(20)`, { h: '.vw-h', p: '.vw-p:last-child' }); ok('进进度页：几张卡依次升上来，比例条从 0 长出来，275ms 内走完', by(x, 'vw-rise').length === 7 && by(x, 'vw-bar').length === 3 && by(x, 'vw-fade').length === 4 && last(x.out.p).o === 1 && ends(x) <= 275, `${ends(x)}ms ${x.names.length}`)
  x = await bars(); ok('进度页：每种题的比例按记录算，最低的那种能「去练」', x === 'mean 92%,audio 81%,type 64% 去练', x)
  x = await run(async () => { await R.wait(900); H.redraw(); return R.live().length }); ok('进度页同一状态重画不重放', x === 0, String(x))
  x = await run(async () => { R.logs({ mean: [23, 25], audio: [13, 16], type: [20, 25] }); await H.readAnswers(); const w = (k) => { const i = R.$(`[data-rate=${k}] i`); return Math.round((100 * i.getBoundingClientRect().width) / i.parentNode.getBoundingClientRect().width) }, l = R.live(); l.forEach((a) => a.pause()); const at = (t) => { l.forEach((a) => (a.currentTime = t)); return [w('mean'), w('type')] }; const out = [at(0), at(1000)]; l.forEach((a) => a.finish()); return out }); ok('练完再看：比例条从原来的长度接着长，没变的不动', String(x) === '92,64,92,80', String(x))
  x = await run(async () => { await R.learned('home'); R.logs({ mean: [9, 10], type: [6, 10] }); H.A.v = null; window.slow = 500; H.goto('progress'); await R.wait(400); const y = () => R.$('.vw-p:last-child').getBoundingClientRect().y, a = [y(), R.$('[data-mins]').textContent]; const l0 = R.live().length; await R.wait(120); const l = R.live(); l.forEach((v) => { v.pause(); v.currentTime = 0 }); const at0 = y(), shot = l.length; l.forEach((v) => (v.currentTime = 1000)); const out = [l0, a[1], Math.abs(at0 - a[0]) < 1.5 || [at0, a[0], shot], y() > a[0] + 20, R.$('[data-mins]').textContent]; l.forEach((v) => v.finish()); window.slow = 0; return out }); ok('记录读得慢：先空着不写 0，到了以后下面的卡片从原位滑下去', String(x) === '0,–,true,true,3分钟', String(x))
  x = await run(async () => { await R.learned('home'); window.broken = true; H.goto('progress'); await R.wait(30); const out = [/读不出来/.test(R.text()), R.$('[data-mins]').textContent, !!R.$('[data-rate]')]; window.broken = false; return out }); ok('记录读不出来：写明，不显示 0', String(x) === 'true,–,false', String(x))
  x = await run(async () => { await R.learned('home'); R.logs({ mean: [9, 10], type: [6, 10] }); H.goto('progress'); await R.wait(30); R.click('[data-drillk]'); await R.wait(30); const out = [H.study.g?.kind, H.study.g?.force, H.study.q?.kind]; H.goto('progress'); await R.wait(30); const five = [...document.querySelectorAll('.vw-fg b')].map((n) => n.textContent); R.click('[data-a=drill]'); await R.wait(30); out.push(H.study.g?.kind, H.study.g?.force, String(H.study.g.ids.map((i) => H.study.g.words.get(i).w)) === String(five), five.length); return out }); ok('「去练」只出那种题，「单独练这几个」只练那几个词', /^drill,type,type,drill,,true,[1-5]$/.test(String(x)), String(x))
  x = await run(async () => { H.study.drop(); H.S.cards.clear(); H.S.days = new Map(); for (const k of [...files.keys()]) if (k.startsWith('answers/')) files.delete(k); H.S.page = 'home'; H.redraw(); H.goto('progress'); await R.wait(30); return [document.querySelectorAll('.vw-p').length, !!R.$('.vw-page [data-a=learn]')] }); ok('还没学过：只有一句说明和「新学」', String(x) === '0,true', String(x))

  const TOUR = async () => { let n = 0, late = 0; const see = () => { n += R.live().filter((a) => a.effect.getComputedTiming().endTime > 1).length; late += [...document.querySelectorAll('.vw-opt:not([data-r=dim]),.vw-w,.vw-means,.vw-c,.vw-fig,.vw-slots,.vw-sum>div,[data-seq]')].filter((e) => +getComputedStyle(e).opacity < 1).length }
    await R.at('resilient', { phase: 'card' }); H.study.advance(); see(); R.pick('no'); see(); H.study.go(); see(); await R.at('hinder', { kind: 'type' }); for (const c of 'hindar') R.letter(c); see(); H.study.submit(); see(); await R.at('dwindle', { phase: 'card', pic: false }); R.pic(); see(); H.study.say(); await R.wait(40); see(); R.sum(); see(); await R.learned('home'); H.goto('exam'); see(); R.click('[data-sc=miss]'); R.click('[data-xk=word]'); see(); await H.begin('exam'); see(); H.study.submit(true); H.study.finish(true); see(); R.logs({ mean: [3, 4], type: [1, 4] }); H.A.v = null; H.goto('progress'); see(); await R.wait(30); see(); return [n, late] }
  const S1 = await open(), S2 = await open({ reduce: true }); await S1.evaluate(() => { document.documentElement.dataset.motionFade = 'on' }); const s0 = await run(TOUR), s1 = await S1.evaluate(TOUR), s2 = await S2.evaluate(TOUR)
  ok('「只淡入淡出」：一条不挂，也没有晚一拍才冒出来的', String(s1) === '0,0', String(s1)); ok('系统「减少动态效果」：同上', String(s2) === '0,0', String(s2)); ok('对照：平时这几步都在动', s0[0] > 15, String(s0))

  fs.mkdirSync(SHOTS, { recursive: true })
  const N = await open({ size: { width: 390, height: 700 } })
  // 空格落在谁身上：鼠标点过喇叭再按空格，照样往下走；用 Tab 走到选项上按空格，选的是这一项
  {
    await P.evaluate(async () => { await R.at('dwindle', { phase: 'done' }) }); await P.locator('[data-a=say]').first().click(); await P.keyboard.press(' '); const a = await P.evaluate(() => H.study.q.phase)
    await P.evaluate(async () => { await R.at('dwindle'); document.querySelector('.vw').focus() }); for (let i = 0; i < 12 && !(await P.evaluate(() => document.activeElement?.matches('.vw-opt:nth-child(2)'))); i++) await P.keyboard.press('Tab'); await P.keyboard.press(' '); const b = await P.evaluate(() => H.study.q.pick)
    ok('空格：鼠标点过的按钮不抢，Tab 走到的按钮归按钮', a === 'card' && b === 1, `${a} ${b}`)
  }
  // 矮窗口、长句子：底下的按钮和输入框都还在窗口里
  const T1 = await open({ size: { width: 390, height: 540 } }), T2 = await open({ size: { width: 760, height: 460 } }), cut = []
  for (const [n, p] of [['390×540', T1], ['760×460', T2]]) for (const k of ['cloze', 'speak', 'pic', 'word', 'dict']) {
    const r = await p.evaluate(async (k) => { H.mic.ready = true; const x = H.S.books[0].byId.get('en:resilient'), ex = x.ex; x.ex = k === 'speak' ? 'She stayed calm and resilient through a very long winter in a small town by the sea far away from home.' : `${'The people in that old harbour town had seen many storms over the years, '.repeat(2)}and they were resilient enough to rebuild it all again.`
      await R.at('resilient', { kind: k }); await R.wait(k === 'pic' ? 250 : 60); const b = app.getBoundingClientRect(), out = [...app.querySelectorAll('.vw-foot button,.vw-opts button,.vw-slots,.vw-key,.vw-phr')].filter((e) => { const q = e.getBoundingClientRect(); return q.height && (q.bottom > b.bottom + 1 || q.top < b.top - 1) }).map((e) => e.className), f = app.querySelector('.vw-foot').getBoundingClientRect(), over = [...app.querySelectorAll('.vw-head>*,.vw-sent')].filter((e) => { const q = e.getBoundingClientRect(); return q.height && q.bottom > f.top + 2 }).map((e) => `压到底部 ${e.className || e.tagName}`); x.ex = ex; return [H.study.q.kind, ...new Set([...out, ...over])] }, k)
    if (r[0] !== k || r.length > 1) { cut.push(`${n} ${r.join(' ')}`) } await p.screenshot({ path: path.join(SHOTS, `low-${n.replace('×', 'x')}-${k}.png`) })
  }
  ok('矮窗口、长句子：按钮和输入框都在窗口里，题目不压到底部', !cut.length, cut.join('；'))
  // 中英文、宽窄窗口：整页的几处都不超出边界，字不叠在一起
  const wide = []
  for (const [name, p] of [['宽', P], ['窄', N]]) for (const loc of ['zh', 'en']) for (const page of ['home', 'modes', 'exam', 'examdone', 'progress']) {
    const out = await p.evaluate(async ([loc, page, log]) => {
      window.loc = loc; await R.learned('home'); R.logs((0, eval)(`(${log})`)); if (page === 'examdone') { H.X.kinds = { type: true, mean: true }; await H.begin('exam'); H.study.submit(true); H.study.finish(true) } else H.goto(page); await R.wait(300)
      const box = app.getBoundingClientRect(), out = [...app.querySelectorAll('.vw-main *')].filter((n) => { const b = n.getBoundingClientRect(); return b.width && !n.closest('svg') && (b.right > box.right + 1 || b.left < box.left - 1) }).map((n) => n.className || n.tagName)
      for (const n of app.querySelectorAll('.vw-main button,.vw-main h1,.vw-main h3,.vw-rate span,.vw-bars span,.vw-seg span')) if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth) out.push(`${n.className || n.tagName}「${n.textContent.slice(0, 12)}」`)
      const row = [...app.querySelectorAll('.vw-dock button')].map((n) => n.offsetTop), left = [...app.querySelectorAll('.vw-rate .vw-bar')].map((n) => n.offsetLeft); if (new Set(row).size > 1) out.push('底部那排折行'); if (new Set(left).size > 1) out.push('比例条没对齐')
      return out }, [loc, page, LOG]); if (out.length) wide.push(`${name} ${loc} ${page}: ${[...new Set(out)].slice(0, 4).join('/')}`); if (loc === 'en') { await p.screenshot({ path: path.join(SHOTS, `en-${name === '宽' ? 'wide' : 'phone'}-${page}.png`) }) }
  }
  for (const p of [P, N]) await p.evaluate(() => { window.loc = 'zh' }); ok('中英文、宽窄窗口，整页都不超出边界', !wide.length, wide.join('；'))
  for (const [name, p, dark] of [['light', P, false], ['dark', P, true], ['phone', N, false]]) {
    await p.evaluate((d) => { document.documentElement.dataset.mode = d ? 'dark' : 'light' }, dark); const snap = async (s, f) => { await p.evaluate(f); await p.evaluate(() => R.live().forEach((a) => { a.pause(); a.currentTime = 110 })); await p.screenshot({ path: path.join(SHOTS, `${name}-${s}.png`) }) }
    await snap('no', async () => { await R.at('dwindle'); R.pick('no') }); await snap('card', async () => { await R.at('resilient', { phase: 'done' }); H.study.go() }); await snap('type', async () => { await R.at('hinder', { kind: 'type', v: 'hinder' }); H.study.submit() })
    await p.evaluate(() => { H.mic.ready = true })
    await snap('exam', async () => { await R.learned('exam'); H.X.kinds = { type: true, mean: true }; H.redraw(); await R.wait(300) }); await snap('examdone', async () => { await R.learned('exam'); H.X.kinds = { type: true, mean: true }; await H.begin('exam'); while (H.study.g) { const q = H.study.q; if (q.opts) R.pick(H.study.g.at % 3 ? 'ok' : 'no'); else { q.v = H.study.g.at % 2 ? 'zzz' : H.study.word().w; H.study.submit() } } await R.wait(300) })
    await snap('progress', `(async () => { await R.learned('home'); R.logs(${LOG}); H.goto('progress'); await R.wait(350) })()`); await snap('progress2', async () => { R.$('.vw-page').scrollTop = 1e5 })
    for (const k of ['pic', 'word', 'cloze', 'dict', 'speak']) await snap(`k-${k}`, `(async () => { await R.at('resilient', { kind: '${k}', v: '${k === 'cloze' || k === 'dict' ? 'resi' : ''}' }); await R.wait(${k === 'pic' ? 200 : 50}) })()`)
  }
  await finish(); process.exit(bad.length ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(2) })
