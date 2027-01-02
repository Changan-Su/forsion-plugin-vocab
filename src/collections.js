// 一本生词本仍是普通词书。另存路径和语言，不把临时勾选或正在学习的词书写进这里。
// preferred 为 '' 表示首次划词时建默认本，null 表示必须重新选择默认本。
const COLLECTIONS = 'collections.json'
const collectionLock = (fn) => navigator.locks.request(`${LOCK}-${COLLECTIONS}`, fn)
const collectionRef = ({ path, lang }) => ({ path, lang })
const legacyBook = (b) => !b.map.linked && nbNames(b.lang).includes(b.name)
const sameBook = (a, b) => !!a && !!b && a.path === b.path && a.lang === b.lang
const inferred = () => {
  const books = S.books.filter(legacyBook).map(collectionRef)
  return { v: 1, books, preferred: !books.length ? '' : books.length === 1 ? books[0].path : null }
}
function collectionHome(home) {
  if (S.gone || !home || home !== S.home || home !== root()) throw core.fail('vault')
}
function validCollectionPath(path) {
  return typeof path === 'string' && /\.db$/i.test(path) && !/[\\:\x00-\x1f]/.test(path)
    && path.split('/').every((part) => part && part !== '.' && part !== '..')
}
function validCollections(c) {
  return Array.isArray(c.books) && c.books.every((b) => validCollectionPath(b?.path) && typeof b.lang === 'string' && Object.hasOwn(core.LANGS, b.lang))
    && new Set(c.books.map((b) => b.path)).size === c.books.length
    && (c.preferred === null || c.preferred === '' || c.books.some((b) => b.path === c.preferred))
}
async function readCollections(home) {
  collectionHome(home)
  const r = await readSmall(COLLECTIONS, true)
  collectionHome(home)
  S.collections = !r.ok || (r.data && !validCollections(r.data)) ? null : r.data || undefined
  return S.collections
}
// 旧版对话词卡仍可能在设置之后新增不同语言的生词本。
function collectionState() {
  if (S.collections === null) return { ...inferred(), preferred: null }
  if (!S.collections) return inferred()
  const c = structuredClone(S.collections)
  for (const b of S.books) if (legacyBook(b) && !c.books.some((k) => k.path === b.path)) c.books.push(collectionRef(b))
  return c
}
function collectionBooks(c = collectionState()) {
  return c.books.map((ref) => book(ref.path)).filter((b, i) => sameBook(b, c.books[i]) && !b.map.linked)
}
async function refreshCollections() {
  const home = S.home
  try { await collectionLock(() => collectionsNow(home)); redraw() } catch (e) { if (home === root() && !S.gone) collectionError(e) }
}
async function saveCollections(home, c) {
  collectionHome(home)
  if (!validCollections(c) || S.collections === null) throw core.fail('collections')
  try { await ctx.storage.vault().write(COLLECTIONS, JSON.stringify(c)) } catch { throw core.fail('collectionWrite') }
  collectionHome(home)
  S.collections = c; bus?.postMessage('collections'); redraw()
}
async function moveCollections(at) {
  const home = S.home
  try {
    await collectionLock(async () => {
      const c = structuredClone(await readCollections(home))
      if (!c) return
      let changed = false
      for (const ref of c.books) {
        const p = at(ref.path)
        if (!p || c.books.some((b) => b.path === p)) continue
        if (c.preferred === ref.path) c.preferred = p
        ref.path = p; changed = true
      }
      if (changed) await saveCollections(home, c)
    })
  } catch (e) { if (root() === home && !S.gone) say(errText(e), { level: 'warning' }) }
}
// 改动前在锁里重读，不用设置窗打开时的旧值。加载失败不推断、不覆盖。
async function collectionsNow(home) {
  collectionHome(home)
  const current = await readCollections(home)
  if (current === null) { redraw(); throw core.fail('collections') }
  // 空库的窗口此前没有订阅任何表。另一窗口刚建好词书，不能只同步设置。
  if (current?.books.some((b) => !book(b.path))) {
    const tables = await allTables(home)
    collectionHome(home)
    take(tables); watch()
  }
  return collectionState()
}
function preferCollection(ref, home) {
  return collectionLock(async () => {
    const c = await collectionsNow(home)
    if (!collectionBooks(c).some((b) => sameBook(b, ref) && !b.readonly)) throw core.fail('collectionGone')
    c.preferred = ref.path
    await saveCollections(home, c)
  })
}
function availableCollections(c) {
  return S.books.filter((b) => !b.map.linked && !b.readonly && !c.books.some((x) => sameBook(x, b)))
}
function includeCollection(home, ref) {
  return collectionLock(async () => {
    const c = await collectionsNow(home), b = book(ref.path)
    if (!sameBook(b, ref) || !availableCollections(c).includes(b)) throw core.fail('collectionGone')
    // 用户明确加入同路径的新语种后才替换旧记录，原默认本不自动转给新语种。
    c.books = c.books.filter((x) => x.path !== b.path)
    if (c.preferred === b.path) c.preferred = null
    c.books.push(collectionRef(b))
    await saveCollections(home, c)
  })
}
const defaultName = (lang) => nbNames(lang)[uiLang() === 'en' ? 1 : 0]
const pendingBook = (lang) => ({ name: defaultName(lang), path: '', lang, byId: new Map() })
async function makeCollection(home, c, name, lang, first) {
  const clean = core.fileName(name)
  if (!clean || typeof lang !== 'string' || !Object.hasOwn(core.LANGS, lang)) throw core.fail('collectionName')
  if (!first && S.books.some((b) => b.name.toLowerCase() === clean.toLowerCase())) throw core.fail('collectionName')
  collectionHome(home)
  const path = await createBook({ name: clean, lang, words: [], collection: true })
  collectionHome(home)
  const b = book(path)
  if (!b || b.lang !== lang || c.books.some((x) => x.path === path)) throw core.fail('collectionGone')
  c.books.push(collectionRef(b))
  if (first) c.preferred = path
  await saveCollections(home, c)
  return b
}
const newCollection = (home, name, lang) => collectionLock(async () => makeCollection(home, await collectionsNow(home), name, lang, false))

function selectedWord(text) {
  const w = core.clean(text).replace(/^[^\p{L}\p{N}+#]+|[^\p{L}\p{M}\p{N}+#]+$/gu, '').trim()
  if (!/\p{L}/u.test(w) || w.length > 80 || w.split(' ').length > 8 || /[\r\n]/.test(text.trim()) || /[。！？!?]|[.;；]\s/.test(w)) throw core.fail('shorter')
  return w
}
// 只拦文字体系明显不同的情况，不把同用拉丁字母的语言硬判成英语。
function scriptOf(w) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(w)) return 'ja'
  if (/\p{Script=Hangul}/u.test(w)) return 'ko'
  if (/\p{Script=Cyrillic}/u.test(w)) return 'ru'
  return /\p{Script=Latin}/u.test(w) ? 'latin' : ''
}
const fitsBook = (b, w) => scriptOf(w) === (['ru', 'ja', 'ko'].includes(b.lang) ? b.lang : 'latin')
function collectionChoices(w, c = collectionState()) {
  const list = collectionBooks(c)
  let preferred = list.find((b) => b.path === c.preferred)
  if (c.preferred === '') {
    const next = pendingBook(core.guessLang([w]))
    const matches = list.filter((b) => b.lang === next.lang && legacyBook(b))
    if (!matches.length) list.unshift(next)
    preferred = matches.length > 1 ? undefined : matches[0] || next
  }
  const reason = !preferred ? 'collectionGone' : preferred.readonly ? 'collectionRead' : !fitsBook(preferred, w) ? 'collectionLang' : ''
  return { list, preferred, reason }
}
async function readCollectionTable(b) {
  const raw = await ctx.app.readFile(b.path), db = raw && JSON.parse(raw)
  if (!db || core.bookMap(db)?.word !== b.map.word) throw core.fail('collectionGone')
  return db
}
// 只核对缓存中命中的本。写入超时或读不到词书时，保留用户重试的入口。
async function confirmedCollections(list, w) {
  const confirmed = new Set()
  await Promise.all(list.map(async (b) => {
    const id = core.kid(b.lang, w)
    if (!b.byId.has(id)) return
    try {
      if (core.hasWords(await readCollectionTable(b), b.map, [id])) confirmed.add(b)
    } catch { /* 保存时再校验并提示具体错误 */ }
  }))
  return confirmed
}
async function storeSelected(home, b, w) {
  collectionHome(home)
  const id = core.kid(b.lang, w), d = b.lang === 'en' && dict(id)
  if (!id || !fitsBook(b, w) || b.readonly) throw core.fail('write')
  // 先核对盘上仍是这一语言的词书，不能拿刚加完、还没落盘的缓存报成功。
  const db = await readCollectionTable(b)
  collectionHome(home)
  const wasOnDisk = core.hasWords(db, b.map, [id]), inMemory = book(b.path)?.byId.has(id)
  if (inMemory && wasOnDisk) return
  const row = { w, row: core.rid(Math.random), mean: d?.m, ph: d?.ph }, ui = uiLang()
  const ok = ctx.databases.mutate(b.path, (table) => {
    const map = core.bookMap(table)
    if (map?.word !== b.map.word) return null
    // 缓存中已有但尚未落盘，再次提交现有行，不重复添加或覆盖用户填写的释义。
    return core.addRows(table, map, [row], [], ui) || (inMemory && !wasOnDisk ? table : null)
  })
  if (!ok && !book(b.path)?.byId.has(id)) throw core.fail('write')
  // 若表里刚删了这个词，旧文件还带着它。此时等新行本身落盘，不能只按单词认。
  if (wasOnDisk && ok) {
    for (let i = 0; i < 20; i++) {
      await wait(i ? 500 : 300)
      collectionHome(home)
      const fresh = JSON.parse(await ctx.app.readFile(b.path))
      if (fresh?.rows.some((r) => r.id === row.row && core.kid(b.lang, r.cells[b.map.word]) === id)) return
    }
    throw core.fail('write')
  }
  if (!(await wordsOnDisk(b, [id], home))) throw core.fail('write')
}
// 同一窗口连点、跨窗口同时首次收藏都串行。未指定目标时只在锁内解析一次默认本。
function collect(home, w, targets) {
  return collectionLock(async () => {
    const c = await collectionsNow(home)
    const { list, preferred, reason } = collectionChoices(w, c)
    if (!targets && reason) return { reason, saved: [], failed: [] }
    if (!targets && preferred.path && c.preferred === '') {
      c.preferred = preferred.path
      await saveCollections(home, c)
    } else if (!S.collections && c.books.length) await saveCollections(home, c)
    const saved = [], failed = []
    for (const target of targets || [preferred]) {
      collectionHome(home)
      let b = list.find((x) => sameBook(x, target))
      try {
        if (!b || b.readonly || !fitsBook(b, w)) throw core.fail('collectionGone')
        if (!b.path) b = await makeCollection(home, c, b.name, b.lang, true)
        await navigator.locks.request(LOCK, () => storeSelected(home, b, w))
        saved.push(b)
      } catch (e) {
        collectionHome(home)
        if (e.code === 'collectionWrite') throw e
        failed.push(b || target)
      }
    }
    return { saved, failed }
  })
}
