// 假宿主：内存里的智库。databases 有自己的快照，mutate 先在快照上试跑、稍后才落盘，落盘撞上别人改过的文件就在新内容上重放一次。
import { readFileSync } from 'node:fs'
const SRC = readFileSync(new URL('../main.js', import.meta.url), 'utf8')
export const core = new Function(`${SRC.split('/* @@HOST */')[0]};return core`)()
const real = globalThis.setTimeout, SPEED = 60
export const sleep = (ms) => new Promise((r) => real(r, ms))
const END = '\nreturn () => { S.gone = true'
if (SRC.split(END).length !== 2) throw new Error('main.js 的结尾变了，测试钩子插不进去')
const HOOKED = SRC.replace(END, `\nctx.test({ DATA, I, impSave, impSum, impRead, loadDict, S, study, load, wake, flush, begin, goto, counts, createBook, linkBook, addWord, setMean, setStatus, saveSet, book, useBook, isFlushing: () => !!flushing, P, picFor, picSrc, picAhead, picSetKey, picDropKey, picClear, picUsage, picNone, picAuto, picOwn, picCands, picChoose, picTrial, picStop, picSwitched, loadPics, makePack, packPics, addPack, mergePack, findPacks, packState, fromVault, moved, impFile, askPics, mic, MIC, speakGo, micStop, X, scopeWords, examWords, kindWords, weekAhead, readAnswers, A, wl, pullWl, postWl, saveWl, savedIn, keepWord, collect, selectedWord, collectionChoices, preferCollection, includeCollection, availableCollections, newCollection, collectionGroup })${END}`)

function makeLocks() { // 够用的排他锁：同名的一个个来
  const tail = new Map()
  return { request(name, cb) { const p = (tail.get(name) || Promise.resolve()).then(() => cb({ name })); tail.set(name, p.catch(() => {})); return p } }
}
/** 同一台电脑上几个窗口之间的广播。 */
const makeBus = () => { const all = new Set(); return class { constructor() { all.add(this) } postMessage(data) { for (const x of all) if (x !== this) real(() => x.onmessage?.({ data }), 1) } close() { all.delete(this) } } }
export function makeHost() {
  const h = { root: '/v', vault: new Map(), data: new Map(), vdata: new Map(), notes: [], writes: [], locks: makeLocks(), subs: new Set(), snap: new Map(), locale: 'zh', ready: true, settings: null, events: null, closed: 0, calls: [], asks: [], secrets: new Map(), openverse: 10, badKeys: new Set(), logs: [] }
  const parse = (t) => { try { return JSON.parse(t) } catch { return null } }
  const emit = () => { for (const s of [...h.subs]) s() }
  /** 磁盘变了（别的窗口、同步、用户）：快照跟着刷新。 */
  h.put = (p, db) => { if (db === null) h.vault.delete(p); else h.vault.set(p, typeof db === 'string' ? db : JSON.stringify(db)); h.snap.delete(p); emit() }
  h.edit = (p, fn) => { const d = h.db(p); fn(d); h.put(p, d) }
  h.db = (p) => parse(h.vault.get(p) ?? 'null')
  h.cards = () => core.parseCards(h.data.get('cards.jsonl') ?? null).cards
  h.sync = () => parse(h.vdata.get('sync.json') ?? 'null')
  const table = (p) => { if (!h.snap.has(p)) { const d = parse(h.vault.get(p) ?? 'null'); if (!d) return null; h.snap.set(p, d) } return h.snap.get(p) }
  const store = (map, tag) => ({
    readText: async (p) => { if (h.readFails?.(p)) throw new Error('EIO'); return map().get(p) ?? null },
    write: async (p, x) => { if (h.writeFails?.(p)) throw new Error('EIO'); map().set(p, x); h.writes.push(tag + p) },
    append: async (p, x) => { if (h.writeFails?.(p)) throw new Error('EIO'); map().set(p, (map().get(p) || '') + x); h.writes.push(tag + p) },
    readBytes: async (p) => map().get(p) ?? null, remove: async (p) => { if (h.writeFails?.(p)) throw new Error('EIO'); for (const k of [...map().keys()]) if (k === p || k.startsWith(`${p}/`)) map().delete(k) }, url: (p) => `forsion-plugin://${p}`,
    list: async (d) => [...map()].filter(([k]) => k.startsWith(`${d}/`)).map(([k, v]) => ({ name: k.split('/').pop(), path: k, kind: 'file', size: v.length, mtime: 0 })),
    move: async (a, b) => { map().set(b, map().get(a)); map().delete(a) }, hostPath: async (p) => `/home/${p}`,
  })
  const Bus = makeBus(), kept = new Map(), local = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) }
  // 图库、钥匙串、模型。h.calls = 每次联网的网址；h.asks = 每次用模型的请求
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(60).fill(7)]), res = (status, body, headers = {}) => ({ status, headers, url: '', bytes: body instanceof Uint8Array ? body : new TextEncoder().encode(body), text() { return new TextDecoder().decode(this.bytes) }, json() { return JSON.parse(this.text()) } })
  h.photos = (q) => [`${q} photo`, 'a cat', q].map((title, i) => ({ id: `${core.hash(q)}${i}`, title, tags: [{ name: 'outdoor' }], creator: `Ann ${i}`, license: 'by', license_version: '2.0', foreign_landing_url: `https://example.org/${core.hash(q)}/${i}`, thumbnail: `https://api.openverse.org/v1/images/${core.hash(q)}${i}/thumb/` }))
  h.request = async (url) => {
    h.calls.push(url); await sleep(h.slowFor?.(url) || h.slowNet || 1)
    if (h.offline) throw Object.assign(new Error(`connect failed: ${url}`), { code: 'net_failed' })
    const u = new URL(url), q = u.searchParams.get('q')
    if (u.host === 'pixabay.com' && u.pathname === '/api/') return h.badKeys.has(u.searchParams.get('key')) ? res(400, '[ERROR 400] Invalid or missing API key') : h.busy ? res(429, 'API rate limit exceeded') : res(200, JSON.stringify({ hits: [0, 1].map((i) => ({ id: i + 1, pageURL: `https://pixabay.com/photos/${i}`, tags: `${q}, nature`, user: 'bob', webformatURL: `https://pixabay.com/get/${i}.jpg`, previewURL: `https://cdn.pixabay.com/${i}.jpg` })) }))
    if (u.pathname === '/v1/images/') { if (h.openverse <= 0) return res(429, '{}', { 'x-ratelimit-available-anon_search': '0', ...(h.retry ? { 'retry-after': String(h.retry) } : {}) }); h.openverse--; return res(200, JSON.stringify({ results: h.photos(q) }), { 'x-ratelimit-available-anon_search': String(h.openverse) }) }
    return h.badImage?.(url) ? res(424, 'no') : res(200, JPG)
  }
  h.model = ({ prompt, selection }) => { const d = JSON.parse(selection); return prompt.includes('photo numbers') ? JSON.stringify(h.pick ? h.pick(d) : [1]) : JSON.stringify(d.map((x) => ({ i: x.i, scene: h.scene ? h.scene(x) : `scene of ${x.word}` }))) }
  const secret = (f) => async (...a) => { if (h.locked) throw Object.assign(new Error('locked'), { code: 'secrets_locked' }); return f(...a) }
  h.boot = async (wait = true) => {
    let t; const root0 = {}
    const ctx = {
      test: (x) => { t = x }, getLocale: () => h.locale, notify: (m, o) => h.notes.push([m, o]), registerView() {}, registerCommand() {}, registerSelectionAction(action) { h.action = action }, registerSettingsPage() {}, addStyle() {}, openView() {}, closeView() {}, viewLocations: ['left', 'main', 'right', 'bottom'],
      loadData: async () => { const was = structuredClone(h.settings); if (h.slowSet) await sleep(h.slowSet); if (h.setFails) throw new Error('EIO'); return was }, saveData: async (d) => { h.settings = structuredClone(d) },
      net: { request: (u) => h.request(u) }, secrets: { get: secret((k) => h.secrets.get(k) ?? null), set: secret((k, v) => void h.secrets.set(k, v)), delete: async (k) => void h.secrets.delete(k), has: async (k) => h.secrets.has(k) },
      tangu: { request: (...x) => (h.engine ? h.engine(...x) : Promise.reject(new Error('no engine'))), complete: async (r) => { h.asks.push(r); await sleep(1); if (h.modelFails) throw new Error('no model'); return { text: h.model(r) } } },
      ui: { contextMenu() {}, openDialog() {}, icon: () => null },
      storage: { ...store(() => h.data, ''), vault: () => { const r = h.root; return r ? store(() => { if (h.root !== r) throw new Error('库已经换了'); return (root0[r] ||= r === '/v' ? h.vdata : new Map()) }, 'v:') : null } },
      app: {
        vaultRoot: () => h.root, workFolder: () => 'Plugins/vocab', openFile() {}, onVaultEvent: (f) => { h.events = f; return () => {} },
        readFile: async (p) => h.vault.get(p) ?? null, listFiles: async () => [...h.vault.keys()], readBytes: async (p) => { const v = h.vault.get(p); return v === undefined ? null : typeof v === 'string' ? new TextEncoder().encode(v) : v }, writeBytes: async (p, b) => { h.vault.set(p, b); h.writes.push(p) },
        writeFileScoped: async (p, x, root, { create } = {}) => { if (root !== h.root) return false; if (create && h.vault.has(p)) return false; h.put(p, x); h.writes.push(p); return true },
      },
      databases: {
        subscribe: (cb, paths) => {
          const s = () => cb({ ready: h.ready, databases: h.ready ? (paths || [...h.vault.keys()].filter((p) => /\.db$/.test(p))).map((p) => [p, table(p)]).filter((x) => x[1]).map(([path, d]) => ({ path, name: d.name, readonly: h.readonly?.has(path), kind: h.notes_?.has(path) ? 'notes' : 'table', columns: d.columns.map((c) => ({ id: c.id, name: c.name, base: c.type })), rows: d.rows.map((r) => ({ id: r.id, name: '', cells: r.cells })) })) : [] })
          h.subs.add(s); s(); return () => h.subs.delete(s)
        },
        setCell: (p, row, col, v, exp) => { const d = table(p), r = d?.rows.find((x) => x.id === row); if (!r || (exp && (r.cells[col] ?? null) !== exp.value)) return false; h.edit(p, (q) => { const c = q.rows.find((x) => x.id === row).cells; if (v === undefined) delete c[col]; else c[col] = v }); return true },
        addRow: async (p, cells) => { h.edit(p, (d) => d.rows.push({ id: `n${d.rows.length}`, cells })); return `n${h.db(p).rows.length - 1}` },
        mutate: (p, fn) => {
          const run = (d) => { const a = fn(structuredClone(d)); if (JSON.stringify(fn(structuredClone(d))) !== JSON.stringify(a)) throw new Error('mutate 回调不是纯函数'); return a }
          const cur = table(p); if (!cur || h.refuse) return false
          const base = h.vault.get(p), next = run(cur); if (!next) return false
          h.snap.set(p, next); emit()
          real(() => { h.beforeFlush?.(); if (h.dropFlush) { h.snap.delete(p); emit(); return } const now = h.vault.get(p), out = now === base ? next : run(parse(now)); if (out) { h.vault.set(p, JSON.stringify(out)); h.snap.set(p, out); h.writes.push(p); emit() } }, 5)
          return true
        },
      },
    }
    const intervals = [], st = (fn, ms) => real(fn, ms / SPEED), si = (fn, ms) => { const i = setInterval(fn, ms / SPEED); i.unref(); intervals.push(i); return i }
    const dispose = new Function('ctx', 'setTimeout', 'setInterval', 'navigator', 'window', 'BroadcastChannel', 'localStorage', 'console', h.dict ? HOOKED.replace(/"dict":"[^"]*"/, `"dict":"${h.dict}"`) : HOOKED)(ctx, st, si, { locks: h.locks, ...h.navigator }, h.window || {}, Bus, local, { ...console, error: (...a) => h.logs.push(a.map((x) => x?.stack || String(x)).join(' ')), warn: (...a) => h.logs.push(a.map((x) => x?.stack || String(x)).join(' ')) })
    await sleep(1); t.wake()
    const until = async (f, what) => { for (let i = 0; i < 1500; i++) { if (f()) return; await sleep(2) } throw new Error(`等不到：${what}；现在是 ${t.S.phase}`) }
    const settled = async () => { await until(() => t.S.phase !== 'loading', '读完'); await until(() => !t.isFlushing(), '写完'); await sleep(30) }
    if (wait) await settled()
    /** 照 answer(q, word) 的意思背完一组。 */
    const play = async (kind, answer = () => 'ok', stop = Infinity, ...more) => {
      if (!(await t.begin(kind, ...more))) return false
      for (let n = 0; n < 400 && t.study.g; n++) {
        if (n === stop) return true
        const q = t.study.q, r = answer(q, t.study.word())
        if (core.KINDS[q.kind].typed) { q.v = r === 'ok' ? t.study.word().w : 'zzzzzz'; t.study.submit(); while (q.phase === 'retype') { t.study.submit(); q.v = t.study.word().w; t.study.submit() } } else t.study.pick(r === 'ok' ? q.opts.findIndex((o) => o.id === q.id) : q.opts.findIndex((o) => o.id !== q.id))
        t.study.go(); if (t.study.q?.phase === 'card') t.study.advance()
      }
      await settled(); return true
    }
    return { ...t, ctx, dispose: () => { dispose(); intervals.forEach(clearInterval) }, settled, until, play }
  }
  return h
}
