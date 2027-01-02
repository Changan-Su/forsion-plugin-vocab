// ── 宿主：智库、插件数据、词书 ────────────────────────────────────────────
// 进度写在插件自己的数据里（ctx.storage，跟着这台电脑上的 Forsion，不分智库）；
// 每个智库另有几份小文件：books.json 正在背哪本、哪些表被指定成词书；sync.json 上次看到的状态格子；packs.json 打过和收过的词书包。
const CARDS = 'cards.jsonl', BOOKS = 'books.json', SYNC = 'sync.json', PACKS = 'packs.json', LOCK = 'forsion-vocab-write'
const uiLang = () => (ctx.getLocale?.() === 'en' ? 'en' : 'zh')
const t = (key, vars = {}) => (TEXT[uiLang()][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
const errText = (e) => (TEXT.zh[`e.${e?.code}`] ? t(`e.${e.code}`, { d: e.detail ?? '' }) : t('e.other', { d: e?.message || '?' }))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const root = () => ctx.app.vaultRoot?.() || null
const today = () => core.dayOf(Date.now())
const supported = () => !!(ctx.databases?.mutate && ctx.storage?.append && ctx.app.writeFileScoped && ctx.app.workFolder && ctx.ui?.contextMenu && ctx.ui?.openDialog && ctx.ui?.icon && navigator.locks)
// pics：null 没动过，true 开，false 关（点过「不用了」也算关）
const DEFAULTS = { daily: 20, group: 10, cap: 100, on: { audio: true, pic: true, type: true }, auto: true, bg: 'paper', rich: false, left: false, pics: null }

// 一个窗口一份状态，几个视图共用
const S = {
  gone: false, home: undefined, phase: 'loading', error: null, books: [], cur: '', links: {}, sync: {}, packs: {}, found: null, unread: [], readable: { books: true, sync: true, packs: true },
  cards: new Map(), days: new Map(), bad: 0, last: 0, fresh: true, unsaved: [], saveFail: false, late: false, note: '', page: 'home', set: structuredClone(DEFAULTS), setOk: true,
}
const listeners = new Set()
const redraw = () => { for (const f of [...listeners]) f() }
const say = (msg, opts = {}) => ctx.notify?.(msg, opts)

// ── 词典（考试词表和英语释义，随包带，用到才解开）─────────────────────────
let dictMap = null, dictLoad = null
function loadDict() {
  return dictLoad ||= (async () => {
    if (!DATA.dict) return (dictMap = new Map())
    const raw = Uint8Array.from(atob(DATA.dict), (c) => c.charCodeAt(0)), map = new Map()
    for (const l of new TextDecoder().decode(await core.inflate(raw, 'gzip')).split('\n')) { const [w, ph, m, tag] = l.split('\t'); if (w) map.set(core.kid('en', w), { w, ph, m, tag: +tag }) }
    return (dictMap = map)
  })().catch((e) => { console.error('[vocab] 词典解不开', e); return (dictMap = new Map()) })
}
const dict = (id) => dictMap?.get(id)
/** 选项不够时从词典里借几个词。 */
let spare = null
const spareWords = (lang) => (lang !== 'en' || !dictMap ? [] : (spare ||= [...dictMap].slice(0, 4000).map(([id, d]) => ({ id, lang: 'en', w: d.w, art: '', m: core.parseMean(d.m) }))))

// ── 进度文件：只追加 ──────────────────────────────────────────────────────
async function readCards() {
  let raw
  try { raw = await ctx.storage.readText(CARDS) } catch { throw core.fail('cards', await fileAt(CARDS)) }
  try { return core.parseCards(raw) } catch (e) { throw core.fail(e.code, await fileAt(CARDS)) }
}
const fileAt = async (p) => (await ctx.storage.hostPath?.(p).catch(() => null)) || p
/** 读的这会儿自己又记了几条，就留更晚的那条。 */
function takeCards(c) {
  for (const [id, x] of S.cards) if (!(c.cards.get(id)?.t >= x.t)) c.cards.set(id, x)
  for (const [d, x] of S.days) { const y = c.days.get(d); if (!y) c.days.set(d, x); else for (const k of ['new', 'review']) for (const id of x[k]) y[k].add(id) }
  S.cards = c.cards; S.days = c.days; S.bad = c.bad; S.last = Math.max(S.last, c.last); S.fresh = c.fresh
}
/** 别的窗口也可能在写，开始一组之前重读一遍；还没存上的几条补回来。 */
async function refreshCards() { const c = await readCards(); takeCards(c); for (const l of S.unsaved) remember(l) }
function remember(l) {
  S.cards.set(l.id, l); S.last = Math.max(S.last, l.t)
  if (l.k === 'new' || l.k === 'review') { const d = core.dayOf(l.t), x = S.days.get(d) || { new: new Set(), review: new Set() }; x[l.k].add(l.id); S.days.set(d, x) }
}
/** list = [[词 id, 进度, 缘由]]。先记在内存里再追加到文件；写失败的留着，下次一起写。
 *  进度里带着原来的 t（在表里只改日期或记错）就沿用它：t 表示最近一次学到它的时候，换成新的，别处清空的日期会被填回去，学到一半的这个词也会再记一次。 */
function saveCards(list) {
  for (const [id, c, k] of list) { const l = { id, t: Math.max(Date.now(), S.last + 1), k, ...c }; if (!l.easy) delete l.easy; remember(l); S.unsaved.push(l) }
  return pushCards()
}
/** 没存上的几条在浏览器存储里也留一份：这时重载或停用插件，下次打开还能补上。 */
const STASH = 'forsion-vocab-unsaved'
function stash() { try { if (S.unsaved.length) localStorage.setItem(STASH, JSON.stringify(S.unsaved)); else localStorage.removeItem(STASH) } catch { /* 存不下就只留在内存里 */ } }
function unstash() {
  let list = []
  try { list = JSON.parse(localStorage.getItem(STASH)) || [] } catch { return }
  for (const l of list) if (l?.id && !S.unsaved.some((x) => x.id === l.id && x.t === l.t) && !(S.cards.get(l.id)?.t >= l.t)) { S.unsaved.push(l); remember(l) }
  if (S.unsaved.length) void pushCards()
}
let pushing = Promise.resolve()
const pushCards = () => (pushing = pushing.then(async () => {
  const batch = S.unsaved.slice(); if (!batch.length) return
  // 每条前面都换行：上次断电留下的半行不会粘坏这一条
  const text = `${S.fresh ? `${core.HEADER}` : ''}\n${batch.map((x) => JSON.stringify(x)).join('\n')}\n`
  try { await ctx.storage.append(CARDS, text); S.fresh = false; S.unsaved.splice(0, batch.length); if (S.saveFail || S.unsaved.length) stash(); S.saveFail = false; bus?.postMessage('cards') } catch (e) { stash(); console.error('[vocab] 进度没存上', e); if (!S.saveFail) { S.saveFail = true; redraw() } }
}))
/** 每答一题一行，按月分文件，进度页用。没存上不拦学习。 */
let logged = Promise.resolve()
function logAnswer(q, r, kind) {
  const now = Date.now(), line = { t: now, id: q.id, k: q.kind, r, g: kind, ...(q.hint ? { h: 1 } : {}), ms: Math.min(6e5, now - q.at) }
  logged = ctx.storage.append(`answers/${core.dayOf(now).slice(0, 7)}.jsonl`, `\n${JSON.stringify(line)}\n`).catch((e) => console.warn('[vocab] 作答记录没存上', e))
}
const bus = typeof BroadcastChannel === 'function' ? new BroadcastChannel('forsion-vocab') : null
if (bus) bus.onmessage = ({ data }) => { if (S.gone) return; if (data === 'set') void loadSet(); else if (data === 'collections') { if (S.phase === 'ready') void refreshCollections() } else if (data === 'packs') { if (S.phase === 'ready') void readPacks().then(redraw) } else if (data === 'pics') loadPics().then(() => { for (const f of picPages) f(); study.picLost(); redraw() }); else if (data === 'key') { P.key = undefined; P.pause = 0; P.told.clear(); for (const f of picPages) f(); picAhead() } else if (S.phase === 'ready') refreshCards().then(redraw, () => {}) }

// ── 智库里的几份小文件 ────────────────────────────────────────────────────
/** 读不到（readable = false）：这次不写回，免得盖掉。内容坏了：原件改名留着，再写新的；keep 的那份不动它，也不写新的。 */
async function readSmall(name, keep) {
  let raw
  try { raw = await ctx.storage.vault().readText(name) } catch { return { data: null, ok: false } }
  if (raw === null) return { data: null, ok: true }
  try { const d = JSON.parse(raw); if (d?.v === 1) return { data: d, ok: true } } catch { /* 往下走 */ }
  if (keep) return { data: null, ok: false }
  try { await ctx.storage.vault().move(name, `${name}.broken-${Date.now()}`); return { data: null, ok: true } } catch { return { data: null, ok: false } }
}
let writing = Promise.resolve() // 一份一份写；重读之前也等它写完，免得读回上一版
/** key 那一层按词书的路径合并（join 可以换一种合法）：别的窗口记下、这个窗口还不知道的词书留着。读不出来就不写。写成了返回合好的那一层。 */
function writeSmall(name, key, data, home, join = (was, now) => ({ ...was, ...now }), moveBook) {
  const mine = structuredClone(data), ok = () => S.readable[{ [BOOKS]: 'books', [SYNC]: 'sync', [PACKS]: 'packs' }[name]] && root() === home
  return (writing = writing.then(() => navigator.locks.request(`${LOCK}-${name}`, async () => {
    if (!ok()) return false
    try {
      const raw = await ctx.storage.vault().readText(name), was = raw === null ? { v: 1 } : JSON.parse(raw)
      if (!ok() || was?.v !== 1) return false
      // 设置窗口可能仍缓存旧学习本。只有主动选本或移动当前词书时才改写盘上的选择。
      if (name === BOOKS && was.cur) mine.cur = moveBook?.(was.cur) || was.cur
      const all = join(was[key], mine[key]); await ctx.storage.vault().write(name, JSON.stringify({ v: 1, ...mine, [key]: all })); return all
    } catch (e) { console.error('[vocab] 没存上', name, e); return false }
  })))
}
const saveBooks = (move) => writeSmall(BOOKS, 'links', { cur: S.cur, links: S.links }, S.home, undefined, move)
const saveSync = () => writeSmall(SYNC, 'books', { books: S.sync }, S.home)

// ── 找词书、盯着它们 ──────────────────────────────────────────────────────
/** 等宿主把库读完再拿一份全的。没读完时的空列表不是「没有表」。 */
function allTables(home, ms = 60000) {
  return new Promise((ok, no) => {
    let off = null, over = false
    const end = (f) => { if (over) return; over = true; clearTimeout(timer); setTimeout(() => off?.(), 0); f() }
    const timer = setTimeout(() => end(() => no(core.fail('tables'))), ms)
    off = ctx.databases.subscribe(({ ready, databases }) => { if (root() !== home) end(() => no(core.fail('vault'))); else if (ready) end(() => ok(databases)) })
  })
}
// 设置窗口里也会跑一份插件。画过界面的那份才读词书、写进度，免得几份一起忙
let awake = false
function wake() { if (!awake) { awake = true; void load() } }
let turn = 0, offDb = null
const unwatch = () => { offDb?.(); offDb = null }
async function load() {
  const my = ++turn, home = root(), stale = () => S.gone || my !== turn || root() !== home
  if (home !== S.home) { unwatch(); study.drop(); study.exam = null; pending.clear(); moves.length = 0; S.collections = undefined; Object.assign(S, { home, books: [], cur: '', links: {}, sync: {}, packs: {}, found: null, unread: [], error: null, phase: 'loading', note: '' }) }
  if (!home) { S.phase = 'novault'; return redraw() }
  if (!supported()) { S.phase = 'unsupported'; return redraw() }
  redraw()
  try {
    for (let i = 0; !ctx.storage.vault(); i++) { if (i > 40) throw core.fail('tables'); await wait(250); if (stale()) return }
    await writing
    const [cards, books, sync, packs] = await Promise.all([readCards(), readSmall(BOOKS), readSmall(SYNC), readSmall(PACKS, true)])
    if (stale()) return
    if (!study.busy()) { takeCards(cards); for (const l of S.unsaved) remember(l); unstash() }
    S.readable = { books: books.ok, sync: sync.ok, packs: packs.ok }; S.packs = packs.data?.packs || {}
    if (!books.ok) S.note = t('n.books')
    S.links = books.data?.links || {}; S.sync = sync.data?.books || {}; S.cur = books.data?.cur || S.cur
    await Promise.all([loadDict(), P.ok === true ? null : loadPics()])
    const tables = await allTables(home); if (stale()) return
    for (const m of moves.splice(0)) void applyMove(...m)
    relink(tables)
    take(tables)
    await readCollections(home); if (stale()) return
    S.phase = 'ready'; watch(); redraw(); void findPacks()
    if (!study.busy() && S.books.some((b) => b.map.status && core.editsFor(b, S.cards, S.sync[b.path]?.at, S.sync[b.path]?.hold).length)) void flush() // 上次学到一半关掉、或没落盘的，补写一次
  } catch (e) { if (!stale()) { unwatch(); S.phase = 'error'; S.error = e; redraw() } }
}
/** 宿主说改名了：指定关系、上次看到的格子、正在背哪本都跟着换到新路径。folder = 整个文件夹改名。还在读的先记着，读完再换。 */
const moves = []
function moved(...m) { if (S.phase === 'ready') return applyMove(...m); if (S.phase === 'loading') moves.push(m) }
function applyMove(from, to, folder) {
  const at = (p) => (p === from ? to : folder && p.startsWith(`${from}/`) ? to + p.slice(from.length) : '')
  for (const map of [S.links, S.sync]) for (const p of Object.keys(map)) { const n = at(p); if (n && !map[n]) map[n] = map[p] }
  if (at(S.cur)) S.cur = at(S.cur)
  const pk = {}; for (const [uid, e] of Object.entries(S.packs)) for (const k of ['path', 'made']) if (e[k] && at(e[k])) (pk[uid] ||= {})[k] = at(e[k])
  if (Object.keys(pk).length) { S.packs = core.joinPacks(S.packs, pk); void savePacks(pk).catch(() => {}) }
  return Promise.all([moveCollections(at), saveBooks(at), S.unsaved.length || flushing || S.late ? null : saveSync()])
}
/** Forsion 没开着的时候改的名：那条路径上没有表了，而别处恰好只有一张带着状态列、又有同一列的表。原来那条留着，表回来了照样认得。 */
function relink(tables) {
  const paths = new Set(tables.map((d) => d.path))
  for (const [p, l] of Object.entries(S.links)) {
    if (paths.has(p)) continue
    const c = tables.filter((d) => !S.links[d.path] && d.kind === 'table' && d.columns.some((k) => k.id === core.COL.status) && d.columns.some((k) => k.id === l.word) && !core.bookMap(d))
    if (c.length === 1) { S.links[c[0].path] = l; if (S.cur === p) S.cur = c[0].path; void saveBooks((cur) => cur === p ? c[0].path : cur) }
  }
}
function take(tables) {
  S.books = tables.map((d) => { const m = core.bookMap(d, S.links[d.path]); return m && { ...core.readBook(d, m, dict), readonly: !!d.readonly } }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name))
  align()
}
function watch() {
  unwatch()
  const paths = S.books.map((b) => b.path); if (!paths.length) return
  const home = S.home; let first = true
  offDb = ctx.databases.subscribe(({ ready, databases }) => {
    if (first) { first = false; if (ready && databases.length === paths.length) return } // 刚读过同一份
    if (!ready || S.gone || root() !== home) return
    if (databases.length < paths.length) return void setTimeout(() => { if (root() === home) load() }, 400) // 改名、挪走或删掉
    take(databases); redraw()
  }, paths)
}
const book = (path) => S.books.find((b) => b.path === (path || S.cur)) || (path ? null : S.books[0]) || null

// ── 对齐：用户在表里改了状态，就照着换进度 ────────────────────────────────
let syncTimer = 0
/** 正在写、还没落盘的行：路径 → 行 → 写之前的三格。没写成时宿主会把表退回这个样子，那不是用户改的。 */
const pending = new Map()
function align() {
  if (study.busy()) return // 一组中间不动进度，结束时再对
  const list = [], day = today(); let changed = false
  for (const b of S.books) {
    if (!b.map.status) continue
    const led = S.sync[b.path], rows = led?.rows || {}, next = {}, hold = {}, quiet = !led || !flushing
    for (const r of b.rows) {
      const back = pending.get(b.path)?.get(r.row) === r.now.join('|'), c = back ? undefined : core.mergeRow(S.cards.get(r.id), led ? rows[r.row] || ['', '', ''] : null, r.now, day)
      if (c) { list.push([r.id, c, 'user']); S.cards.set(r.id, { ...c, id: r.id, t: S.last }) } // 同一轮里别的词书要看到换过的
      if (r.now.some(Boolean)) next[r.row] = r.now
      // 格子变过、又没当成用户的意思（清空、旧版表格、头一次见这张表就对不上）：先不写，等再次答到。正在写表时的来回不算
      const k = S.cards.get(r.id), was = led?.hold?.[r.row] || 0
      if (k && quiet && !c && !back && r.now.join('|') !== (led ? rows[r.row] || ['', '', ''] : ['', '', '']).join('|') && core.cellsOf(k).join('|') !== [core.stKey(r.now[0]), r.now[1], r.now[2]].join('|')) hold[r.row] = S.last
      else if (k && k.t <= was) hold[r.row] = was
    }
    if (!led || JSON.stringify([next, hold]) !== JSON.stringify([rows, led.hold || {}])) changed = true
    S.sync[b.path] = { at: led?.at ?? 0, rows: next, hold }
  }
  // 先记进度，再记「看到了哪些格子」：反过来的话，中间断掉这次改动就再也认不出来了
  const save = () => { if (!S.unsaved.length && !flushing && !S.late) void saveSync() } // 上次写表没落盘时，内存里看到的格子还不作数
  if (list.length) void saveCards(list).then(save)
  else if (changed) { clearTimeout(syncTimer); syncTimer = setTimeout(save, 800) }
}

// ── 写回表：每组结束一次 ──────────────────────────────────────────────────
let flushing = null, flushAgain = false
function flush() {
  if (flushing) { flushAgain = true; return flushing }
  return (flushing = doFlush().catch((e) => { console.error('[vocab] 写回表', e); S.note = t('n.flush') }).then(() => { flushing = null; redraw(); if (flushAgain) { flushAgain = false; return flush() } }))
}
async function doFlush() {
  const home = S.home
  if (S.phase !== 'ready' || !S.readable.sync) return
  await navigator.locks.request(LOCK, async () => {
    let late = false
    for (const path of S.books.map((b) => b.path)) {
      const b = book(path); if (!b?.map.status || S.gone || root() !== home) continue
      const led = () => (S.sync[path] ||= { at: 0, rows: {} }), upto = S.last, edits = core.editsFor(b, S.cards, led().at, led().hold)
      if (!edits.length) { led().at = upto; continue }
      let nothing = false; pending.set(path, new Map(edits.map((e) => [e.row, e.from.join('|')])))
      const ok = ctx.databases.mutate(path, (d) => { if (root() !== home) return null; const x = core.applyEdits(d, edits, b.map, uiLang()); nothing = !x; return x })
      if (!ok && nothing) { pending.delete(path); led().at = upto; continue } // 这几格刚被用户改过：不写，等下一份快照来对
      const db = ok && (await onDisk(path, edits, home, b.map))
      if (!db) { late = true; continue }
      pending.delete(path)
      const now = new Map(db.rows.map((r) => [r.id, r]))
      for (const e of edits) { const r = now.get(e.row); if (r) led().rows[e.row] = [core.COL.status, core.COL.due, core.COL.miss].map((k) => core.text(r.cells[k])) }
      led().at = upto
    }
    if (S.gone || root() !== home) return
    S.late = late; S.note = late ? t('n.flush') : S.note === t('n.flush') ? '' : S.note
    if (!late) await saveSync()
  })
}
/** 等宿主落盘，返回盘上的表；对不上返回 null，下次再写。 */
async function onDisk(path, edits, home, map) {
  for (let i = 0; i < 20; i++) {
    await wait(i ? 500 : 700)
    if (S.gone || root() !== home) return null
    try { const raw = await ctx.app.readFile(path), db = raw && JSON.parse(raw); if (db && core.landed(db, edits, map)) return db } catch { /* 再看 */ }
  }
  return null
}

// ── 建词书、加词、改格子 ──────────────────────────────────────────────────
/** 文件名撞了就在后面加数字，不覆盖。 */
async function createBook({ name, lang, words, extra, collection = false }) {
  const home = S.home, base = core.fileName(name) || t('blankName'), dir = ctx.app.workFolder()
  for (let i = 1; i < 100; i++) {
    const nm = i > 1 ? `${base} ${i}` : base, path = `${dir}/${nm}.db`
    if (S.gone || root() !== home) throw core.fail('vault')
    if ((await ctx.app.readFile(path)) !== null) continue
    const table = core.newTable({ name: nm, lang, ui: uiLang(), words, extra })
    if (!(await ctx.app.writeFileScoped(path, JSON.stringify(table, null, 2), home, { create: true }))) continue
    if (S.gone || root() !== home) throw core.fail('vault')
    S.cur ||= S.books[0]?.path || path // 没点过「背这本」时背的是第一本，新加的不顶掉它
    await untilListed(path, home, collection)
    return path
  }
  throw core.fail('exists')
}
/** 新文件要等宿主认出来。 */
async function untilListed(path, home, collection) {
  for (let i = 0; i < 40; i++) {
    if (S.gone || root() !== home) throw core.fail('vault')
    const tables = await allTables(home)
    if (tables.some((d) => d.path === path)) {
      relink(tables); take(tables); watch()
      // 新建生词本可能来自设置窗口。保留另一窗口刚选的学习本。
      if (collection) {
        await navigator.locks.request(`${LOCK}-${BOOKS}`, async () => {
          const prev = await readSmall(BOOKS, true)
          if (!prev.ok || !S.readable.books || root() !== home || S.gone || prev.data?.cur) return
          await ctx.storage.vault().write(BOOKS, JSON.stringify({ v: 1, ...prev.data, cur: S.cur }))
        })
      } else await saveBooks()
      redraw(); return
    }
    await wait(250)
  }
  throw core.fail('unlisted')
}
/** 指定一张已有的表当词书：只加三列，别的一格不动。 */
async function linkBook(path, link) {
  const home = S.home, ui = uiLang()
  if (!S.readable.books) throw core.fail('books')
  await navigator.locks.request(LOCK, async () => {
    let same = false
    const ok = ctx.databases.mutate(path, (d) => { if (root() !== home) return null; const x = core.addStatusCols(d, ui); same = !x; return x })
    if (!ok && !same) throw core.fail('write')
  })
  S.links[path] = link; S.cur ||= S.books[0]?.path || path
  if (!(await saveBooks())) throw core.fail('books')
  await load()
}
const useBook = (path) => { S.cur = path; void saveBooks(() => path); redraw() }
async function addWord(b, w, mean) {
  const id = core.kid(b.lang, w); if (!id) return false
  if (b.byId.has(id)) { say(t('hasWord', { w: core.clean(w) }), { key: 'vocab' }); return false }
  const cells = { [b.map.word]: core.clean(w) }, d = b.lang === 'en' ? dict(id) : null
  if (b.map.mean && (mean || d?.m)) cells[b.map.mean] = core.clean(mean) || d.m
  if (b.map.ph && d?.ph) cells[b.map.ph] = d.ph
  const row = await ctx.databases.addRow(b.path, cells, core.clean(w))
  if (!row) say(t('e.write'), { level: 'warning', key: 'vocab' })
  return !!row
}
function setMean(b, x, v) {
  if (!b.map.mean || v === x.raw) return
  if (!ctx.databases.setCell(b.path, x.row, b.map.mean, v || undefined, { value: x.raw || null })) say(t('cellChanged'), { level: 'warning', key: 'vocab' })
}
/** 在词表里或答题时改状态：先记进度，再写回表。 */
async function setStatus(id, key) { const c = core.applyStatus(S.cards.get(id), key, today()); await saveCards([[id, c, key === 'easy' ? 'easy' : 'user']]); redraw(); return flush() }

// ── 今天的量 ──────────────────────────────────────────────────────────────
const done = () => S.days.get(today()) || { new: new Set(), review: new Set() }
const freshOf = (b) => (b ? b.words.filter((x) => core.usable(x) && core.statusOf(S.cards.get(x.id)) === 'new') : [])
const learnedOf = (b) => b.words.filter((x) => core.statusOf(S.cards.get(x.id)) !== 'new').length
/** 到期的词，从所有词书里找；正在背的那本优先给内容。 */
function dueWords() {
  const day = today(), seen = new Set(), out = [], cur = book()
  for (const b of [cur, ...S.books.filter((x) => x !== cur)].filter(Boolean)) for (const x of b.words) {
    const c = S.cards.get(x.id)
    if (seen.has(x.id) || !(c?.s > 0) || c.easy || c.due > day || !core.usable(x)) continue
    seen.add(x.id); out.push(x)
  }
  return out.sort((a, b) => (S.cards.get(a.id).due < S.cards.get(b.id).due ? -1 : 1))
}
/** 明天起 7 天，每天有几个词到期。今天该背还没背的不算在里面。 */
function weekAhead() {
  const day = today(), seen = new Set(), out = Array(7).fill(0)
  for (const b of S.books) for (const x of b.words) {
    const c = S.cards.get(x.id); if (seen.has(x.id) || !(c?.s > 0) || c.easy || !core.usable(x)) continue
    seen.add(x.id); const i = core.diffDays(day, c.due) - 1; if (i >= 0 && i < 7) out[i]++
  }
  return out
}
/** 进度页要的答题记录。v 是算出来的，bad 是读不出来；每次打开这一页重读一遍，day 对不上（过了零点）也重读。 */
const A = { v: null, bad: false, day: '', n: 0 }
async function readAnswers() {
  const n = ++A.n, day = (A.day = today()); let v = null
  try { await logged; v = core.tally(await Promise.all(core.answerFiles(day).map((f) => ctx.storage.readText(f))), day) } catch (e) { console.warn('[vocab] 作答记录读不出来', e) }
  if (n !== A.n) return
  A.v = v; A.bad = !v; if (S.page === 'progress') redraw()
}
let memo = {}
function counts() {
  const key = [S.last, S.cur, today(), S.set.daily, S.set.cap].join('|')
  return memo.key === key && memo.books === S.books && memo.cards === S.cards ? memo.v : (memo = { key, books: S.books, cards: S.cards, v: count() }).v
}
function count() {
  const d = done(), due = dueWords().length, room = Math.max(0, S.set.cap - d.review.size)
  return { new: Math.min(Math.max(0, S.set.daily - d.new.size), freshOf(book()).length), review: Math.min(due, room), later: Math.max(0, due - room), fresh: freshOf(book()).length, streak: core.streak(S.days, today()) }
}

// ── 声音 ──────────────────────────────────────────────────────────────────
const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
let voices = []
const readVoices = () => { voices = synth?.getVoices?.() || []; redraw() }
if (synth) { voices = synth.getVoices() || []; synth.addEventListener?.('voiceschanged', readVoices) }
const voiceFor = (tag) => (synth ? core.pickVoice(voices, tag) : null)
const env = { voice: (lang) => !!voiceFor(core.LANGS[lang]?.tag || lang), pic: (x) => { const p = picFor(x); return !!p && !!picSrc(p) }, mic: (lang) => mic.ready === true && SPEAK_LANGS.includes(lang) }
// 正在念的那一句，喇叭按它亮。at 是真的出声的时刻，没出声是 0；q 是当时那道题，换了题就不再亮。有的声音念完不报，最多亮 5 秒
let talk = null, talkTimer = 0
const lamps = new Set()
const setTalk = (x) => { clearTimeout(talkTimer); talk = x; if (x?.at) talkTimer = setTimeout(() => { x.at = 0; for (const f of lamps) f() }, 5000); for (const f of lamps) f() } // 到点只熄灯，talk 留着，还在念的话 hush 照样停得掉
function speak(text, tag) {
  const v = voiceFor(tag); if (!v || !text) return
  try {
    synth.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 0.92
    const me = { u, tag, q: study.q, at: 0 } // 被打断的上一句会晚一点才报 error，所以只认自己这一句
    u.onstart = () => { if (talk === me) { me.at = performance.now(); setTalk(me) } }
    u.onend = u.onerror = () => { if (talk === me) setTalk(null) }
    setTalk(me); synth.speak(u)
  } catch { setTalk(null) /* 没有声音就不出声 */ }
}
/** 停下自己在读的。没在读就不碰：系统语音整个窗口共用，cancel 会把别处的朗读也停掉。 */
const hush = () => { if (!talk) return; setTalk(null); try { synth.cancel() } catch { /* 已经停了 */ } }

// ── 检验：范围、题型、题数 ────────────────────────────────────────────────
const X = { scope: 'book', kinds: { type: true }, n: 10 } // 选过的留到关窗口为止
/** 学过、能考的词。book 正在背的这本；today 今天新学的、miss 记错过的（错得多的在前）、all 不限，这三样从所有词书里找。 */
function scopeWords(s) {
  const cur = book(), seen = new Set(), day = done().new, out = []
  for (const b of s === 'book' ? [cur] : [cur, ...S.books.filter((x) => x !== cur)]) for (const x of b?.words || []) {
    const c = S.cards.get(x.id); if (seen.has(x.id) || !(c?.s > 0) || c.easy || !core.usable(x) || (s === 'today' && !day.has(x.id)) || (s === 'miss' && !(c.miss > 0))) continue
    seen.add(x.id); out.push(x)
  }
  return s === 'miss' ? out.sort((a, b) => S.cards.get(b.id).miss - S.cards.get(a.id).miss || S.cards.get(b.id).t - S.cards.get(a.id).t) : out
}
/** 单独练一种题时用哪些词：近来这种题答错的在前，再是记错过的，最后是这本里学过的。 */
function kindWords(k) {
  const map = (...s) => new Map(s.flatMap(scopeWords).map((x) => [x.id, x])), all = map('all'), bad = new Set(A.v?.kinds[k]?.bad)
  return [...[...bad].map((id) => all.get(id)).filter(Boolean), ...[...map('miss', 'book').values()].filter((x) => !bad.has(x.id))].filter((x) => core.KINDS[k].can(x, env)).slice(0, S.set.group)
}
/** 这场检验考哪些词：先去掉选中的题型出不了的；「最容易忘的」再按题数留下错得最多的。预告题数和真的开考都用它。 */
function examWords(list = scopeWords(X.scope)) {
  const ks = examKinds(), can = list.filter((x) => ks.some((k) => core.KINDS[k].can(x, env)))
  return X.scope === 'miss' && X.n ? can.slice(0, X.n) : can
}
const examKinds = () => Object.keys(core.KINDS).filter((k) => X.kinds[k] && !core.KINDS[k].aloud)

// ── 学一组 ────────────────────────────────────────────────────────────────
const study = {
  g: null, q: null, last: null, exam: null, undo: null, turn: 0,
  busy: () => !!study.g && study.g.kind !== 'try',
  drop() { study.turn++; micStop(); study.g = null; study.q = null; hush() },
  pool: (lang) => S.books.filter((b) => b.lang === lang).sort((a, b) => (a.path === S.cur ? -1 : b.path === S.cur ? 1 : 0)).flatMap((b) => b.words).filter(core.usable),
  /** kind：new / review / drill / exam / try。force 先出这一种题，这个词出不了就换看词选义；list 是 drill 要练的词。 */
  async start(kind, force, list = []) {
    const b = book(), my = ++study.turn; if (!b) return false
    if (kind !== 'try') { try { await refreshCards() } catch (e) { S.phase = 'error'; S.error = e; redraw(); return false } align() }
    if (S.set.on.speak || force === 'speak') await micCheck()
    if (my !== study.turn) return false // 等的这会儿又点了一次，或者去了别的页
    const c = counts(), n = S.set.group
    const words = kind === 'new' ? freshOf(b).slice(0, c.new > 0 ? Math.min(n, c.new) : n) : kind === 'review' ? dueWords().slice(0, Math.min(n, c.review)) : kind === 'drill' ? list : kind === 'exam' ? core.shuffle(examWords()) : b.words.filter((x) => core.KINDS[force].can(x, env)).slice(0, 1)
    const items = kind === 'exam' ? core.examItems(words, examKinds(), X.n, env) : null; if (items && !items.length) { say(t('exNone'), { key: 'vocab' }); return false }
    if (!words.length) { say(t(kind === 'new' ? 'noNew' : kind === 'review' ? 'noReview' : 'cantTry'), { key: 'vocab' }); return false }
    study.g = core.newGroup({ kind, words, on: S.set.on, force, prev: S.cards, items }); study.last = study.exam = null
    study.next(); return true
  },
  next() {
    micStop()
    const g = study.g; if (g.items) { const [id, kind] = g.items[g.at]; g.queue = [id]; g.force = kind }
    const x = g.words.get(g.queue[0])
    study.q = { ...core.ask(g, { env, pool: study.pool(x.lang), more: spareWords(x.lang) }), at: Date.now() }
    if (g.items ? core.KINDS[study.q.kind].sound : core.sayAt(study.q.kind, S.set.auto) === 'ask') study.say(); else hush() // 上一题的读音不带进这一题
    picAhead()
  },
  word: () => study.g?.words.get(study.q?.id),
  /** 看图选词答到一半图没了（文件删了、网址失效）：同一个词换一种题重出。 */
  picLost() { const q = study.q; if (q?.kind === 'pic' && q.phase === 'ask' && !env.pic(study.word())) study.next() },
  /** 会漏答案的时候不出声，按键、喇叭、自动朗读都走这里。 */
  say(tag) {
    const x = study.word(), q = study.q; if (!x || !core.canSay(q.kind, q.phase) || q.sp === 'rec') return
    mic.audio?.pause() // 正在放自己念的那段：换成示范
    const p = core.KINDS[q.kind].aloud && core.phraseOf(x); speak(p ? p.a + p.w + p.b : x.art + x.w, tag || core.LANGS[x.lang]?.tag || x.lang)
  },
  /** 学习页顶上的开关。打开时当场读一遍（答案还没出来就不读），关上马上停。 */
  toggleAuto() {
    const on = !S.set.auto, q = study.q
    void saveSet({ auto: on })
    if (!on) hush(); else if (q && q.phase !== 'retype') study.say()
  },
  settle(r) {
    if (study.g.items) return study.mark(r)
    const { g, q } = study, ready = core.settle(g, q, r)
    if (g.kind !== 'try') logAnswer(q, r, g.kind)
    if (ready) study.record(q.id)
    if (core.sayAt(q.kind, S.set.auto) === 'done') study.say()
    redraw()
  },
  /** 检验答完一题：记下来，直接下一题。答错的当场写进进度，一个词一场只写一次，中途关掉窗口也不丢；答对的什么都不写。 */
  mark(r) {
    const { g, q } = study, ok = r === 'ok', o = q.opts?.[q.pick], c = S.cards.get(q.id)
    g.ans.push({ id: q.id, kind: q.kind, ok, got: q.opts ? (o ? (core.KINDS[q.kind].pick === 'word' ? o.w : o.m) : '') : q.v })
    logAnswer(q, r, g.kind)
    if (!ok && !g.wrong[q.id]) { g.wrong[q.id] = 1; const to = core.missed(c, today()); if (to) void saveCards([[q.id, to, 'exam']]) }
    if (++g.at >= g.items.length) return study.finish()
    study.next(); redraw()
  },
  /** 从这个词开始前的进度算起，所以同一组里记几次都不会叠加；结果没变就不再记。 */
  record(id) {
    const { g } = study, now = S.cards.get(id)
    if (now?.t !== (g.mine[id] ?? g.prev.get(id)?.t)) { if (now?.easy) return; g.prev.set(id, now); g.saved[id] = '' } // 别的窗口刚记过这个词：接着它往下算，不盖掉
    const key = `${core.gradeOf(g, id)}|${g.wrong[id] || 0}`; if (g.saved[id] === key) return; g.saved[id] = key; void saveCards([[id, core.grade(g.prev.get(id), core.gradeOf(g, id), today(), g.wrong[id] || 0), g.kind]])
    g.mine[id] = S.cards.get(id).t
  },
  /** 跟读先跳过：不出结果，直接往下走。 */
  pass() { const { g, q } = study; if (!q || q.phase !== 'ask' || !core.KINDS[q.kind].aloud) return; micStop(); core.settle(g, q, 'pass'); if (g.kind !== 'try') logAnswer(q, 'pass', g.kind); return study.advance() },
  pick(i) { const q = study.q; if (q?.phase !== 'ask' || !q.opts || i >= q.opts.length || q.cut.includes(i)) return; q.pick = i; study.settle(i >= 0 && q.opts[i].id === q.id ? 'ok' : 'no') },
  submit(give) {
    const q = study.q, x = study.word(); if (!q) return
    if (q.phase === 'retype') {
      if (q.shown) { q.shown = false; q.v = '' } else if (core.judge(x, q.v) === 'ok') { q.phase = 'done'; q.redo = true } else if (core.letters(q.v)) q.shown = true
      return redraw()
    }
    if (q.phase !== 'ask' || (!give && !core.letters(q.v))) return
    if (give && study.g.items) q.v = '' // 检验里跳过：打了一半的不算答案
    const r = give ? 'no' : core.judge(x, q.v)
    if (r !== 'ok') q.shown = true
    study.settle(r)
  },
  hint() {
    const q = study.q, x = study.word(); if (q?.phase !== 'ask' || study.g.items) return
    q.hint = true
    if (core.KINDS[q.kind].typed) { // 至少留一个字母自己打
      const ja = x.lang === 'ja', a = [...(ja ? x.ph || x.w : core.letters(x.w))], v = [...(ja ? q.v : core.letters(q.v))]; let k = 0
      while (k < v.length && k < a.length && core.fold(v[k]) === core.fold(a[k])) k++
      q.v = a.slice(0, Math.min(k + 1, a.length - 1)).join('')
    } else if (q.kind === 'mean' && !x.ex && !q.cut.length && q.opts.length > 2) q.cut = q.opts.map((o, i) => (o.id === q.id ? -1 : i)).filter((i) => i >= 0).slice(0, q.opts.length - 2) // 没有例句，就去掉几个错的
    redraw()
  },
  go() { const { g, q } = study; if (!g || q.phase === 'ask' || q.phase === 'retype') return; if (core.showCard(g, q)) { q.phase = 'card'; return redraw() } study.advance() },
  advance() { if (core.advance(study.g)) study.next(); else return study.finish(); redraw() },
  /** 学完，或者中途离开：把已经记下的写回表。 */
  finish(quit) {
    const { g } = study; if (!g) return
    micStop(); study.g = null; study.q = null; hush()
    if (g.kind === 'try') { S.page = 'modes'; onStudyEnd(); return redraw() }
    // 检验只要答过一题就有成绩
    if (g.items) { study.exam = { ans: g.ans, all: g.items.length, words: g.words }; S.page = g.ans.length ? 'examdone' : 'exam' } else if (quit) { S.page = 'home' } else { study.last = { kind: g.kind, rows: g.ids.map((id) => { const x = g.words.get(id), c = S.cards.get(id); return { w: x.art + x.w, easy: !!g.easy[id], wrong: g.wrong[id] || 0, hint: !!g.hint[id], near: !!g.near[id], days: c?.due ? Math.max(1, core.diffDays(today(), c.due)) : 1 } }) }; S.page = 'summary' }
    align(); onStudyEnd(); redraw(); void flush()
  },
  easy() {
    const { g, q } = study; if (!g || g.dry || g.items) return // 只练不记的几组不改进度
    micStop(); const id = q.id, x = study.word(), was = S.cards.get(id), snap = structuredClone({ ...g, words: null, prev: null }), qs = structuredClone(q), keep = { words: g.words, prev: g.prev }
    g.easy[id] = 1; g.last = true
    void saveCards([[id, core.applyStatus(was, 'easy', today()), 'easy']]); const mine = S.cards.get(id).t
    say(t('easyToast', { w: x.art + x.w }), { key: 'vocab', undo: true, action: { label: t('undo'), run: () => {
      if (S.cards.get(id)?.t !== mine) return // 之后又有了新的进度（别的窗口、表里改过），旧的不盖回去
      const back = was ? { ...was } : core.applyStatus(null, 'new', today()); delete back.id; delete back.t; delete back.k
      void saveCards([[id, { easy: false, ...back }, 'undo']])
      if (study.g === g) { micStop(); hush(); Object.assign(g, snap, keep); study.q = qs; redraw() } else { redraw(); void flush() }
    } } })
    study.advance()
  },
}
