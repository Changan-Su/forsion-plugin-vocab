// 词单存成词书、查过的词进生词本：界面半对着假宿主走，词单由真的引擎半（list.mjs）存取。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { core, makeHost, sleep } from './fake-host.mjs'
import { createLists } from '../tangu-plugins/vocab/list.mjs'
const eq = assert.deepEqual, NB = 'Plugins/vocab/生词本.db', SID = 's1'
const row = (w, m = '意思', pos = 'n.') => [w, 'aɪ', pos, m, `Here is ${w}.`]
const dbs = (h) => [...h.vault.keys()].filter((p) => p.endsWith('.db'))
async function host() {
  const h = makeHost(), lists = createLists(mkdtempSync(join(tmpdir(), 'vocab-ui-')))
  h.engine = async (id, path, { method = 'GET', body } = {}) => {
    assert.equal(id, 'vocab'); assert.match(path, /^\/[a-zA-Z0-9/_-]*$/, '宿主会拒的路径') // 同宿主 engineRequest.ts 的 pluginRequestPath
    if (path === '/word') return { word: lists.card(body.id) }
    const [, kind, sid, what] = path.split('/')
    if (h.engineFails?.(path)) throw Object.assign(new Error('down'), { code: 'unavailable' })
    assert.equal(kind, 'list'); return { list: what ? await lists[what](decodeURIComponent(sid), body) : lists.read(decodeURIComponent(sid)) }
  }
  const app = await h.boot(), w = app.wl(SID); eq(app.S.books, [])
  return { h, app, lists, w, make: async (a) => { await lists.edit(SID, a); await app.pullWl(w) } }
}

test('存成词书：只存勾着的；英语音标用词典的，释义带词性', async () => {
  const { h, app, lists, w, make } = await host()
  await make({ language: 'en', name: '论文', add: [row('canal', '运河'), row('ferry', '渡船'), row('zzyzx', '怪词')] }); await lists.tick(SID, { id: 'en:ferry', on: false }); await app.pullWl(w)
  await app.saveWl(w); eq(dbs(h), ['Plugins/vocab/论文.db'])
  const rows = h.db('Plugins/vocab/论文.db').rows; eq(rows.map((r) => r.cells['vocab-word-en']), ['canal', 'zzyzx'])
  eq([rows[0].cells['vocab-mean'], rows[0].cells['vocab-ex']], ['n. 运河', 'Here is canal.']); assert.notEqual(rows[0].cells['vocab-ph'], 'aɪ'); eq(rows[1].cells['vocab-ph'], 'aɪ')
  eq(lists.read(SID).saved, { path: 'Plugins/vocab/论文.db', root: '/v' }); eq(app.savedIn(w).name, '论文')
})
test('存过以后再加的词进同一本；已有的不重复，书里改过的不动', async () => {
  const { h, app, w, make } = await host(), P = 'Plugins/vocab/论文.db'
  await make({ language: 'en', name: '论文', add: [row('canal', '运河')] }); await app.saveWl(w)
  h.edit(P, (d) => { d.rows[0].cells['vocab-mean'] = '我改过的' }); await make({ add: [row('canal', '新意思'), row('ferry', '渡船')] }); await app.saveWl(w)
  eq(dbs(h), [P]); eq(h.db(P).rows.map((r) => [r.cells['vocab-word-en'], r.cells['vocab-mean']]), [['canal', '我改过的'], ['ferry', 'n. 渡船']])
})
test('存成过的那本删了，再存就另建一本；没有勾着的词时什么都不建', async () => {
  const { h, app, lists, w, make } = await host(), P = 'Plugins/vocab/论文.db'
  await make({ language: 'en', name: '论文', add: [row('canal')] }); await app.saveWl(w); h.put(P, null); h.events([{ kind: 'delete', path: P }]); for (let i = 0; i < 100 && app.savedIn(w); i++) await sleep(10); assert.equal(app.savedIn(w), null)
  await lists.tick(SID, { id: 'en:canal', on: false }); await app.pullWl(w); await app.saveWl(w); eq(dbs(h), [])
  await lists.tick(SID, { id: 'en:canal', on: true }); await app.pullWl(w); await app.saveWl(w); eq(dbs(h).length, 1)
})
test('书建好了、引擎却没记下：书还在，按钮照样换成打开', async () => {
  const { h, app, w, make } = await host(); await make({ language: 'en', name: '论文', add: [row('canal')] })
  h.engineFails = (p) => p.endsWith('/saved'); await app.saveWl(w); eq(dbs(h), ['Plugins/vocab/论文.db']); eq(app.savedIn(w)?.name, '论文')
})
test('加进生词本：没有就建，有就往后加；别的书里已有的不再加', async () => {
  const { h, app } = await host(), word = (w) => ({ id: core.kid('en', w), w, ph: 'x', pos: 'n.', m: '意思', ex: '', lang: 'en' })
  await app.createBook({ name: '日常', lang: 'en', words: [{ w: 'anchor', mean: '锚' }] })
  eq((await app.keepWord(word('anchor'))).name, '日常'); assert.ok(!h.vault.has(NB))
  eq((await app.keepWord(word('canal'))).name, '生词本'); eq((await app.keepWord(word('ferry'))).name, '生词本'); eq((await app.keepWord(word('ferry'))).name, '生词本')
  eq(h.db(NB).rows.map((r) => r.cells['vocab-word-en']), ['canal', 'ferry'])
  await app.keepWord({ ...word('le canal'), id: core.kid('fr', 'le canal'), lang: 'fr' }); assert.ok(h.vault.has('Plugins/vocab/生词本 · 法语.db'), dbs(h).join())
})
test('手上的词单旧了也按最新的存：别的窗口刚取消的词不会存进去；读不到就停下，什么都不写', async () => {
  const { h, app, lists, w, make } = await host(); await make({ language: 'en', name: '论文', add: [row('canal'), row('ferry')] })
  await lists.tick(SID, { id: 'en:ferry', on: false }); eq(w.list.rows.map((r) => !!r.off), [false, false]) // 这个窗口还不知道
  h.engineFails = () => true; await app.saveWl(w); eq(dbs(h), []); assert.match(h.notes.at(-1)[0], /读不到/); assert.equal(w.saving, false)
  h.engineFails = null; await app.saveWl(w); eq(h.db('Plugins/vocab/论文.db').rows.map((r) => r.cells['vocab-word-en']), ['canal'])
})
test('勾选和刷新撞在一起：请求按次序走，刚点的不会被旧结果盖回去', async () => {
  const { h, app, w, make } = await host(); await make({ language: 'en', name: '论文', add: [row('canal'), row('ferry')] })
  const real = h.engine, sent = [], seen = []; let n = 0; w.subs.add(() => seen.push(w.list.rows.map((r) => !!r.off).join()))
  h.engine = async (...a) => { const k = n++; sent.push(`${k}>`); await sleep(k ? 1 : 25); const r = await real(...a); sent.push(`<${k}`); return r }
  const off = (id) => { w.list = { ...w.list, rows: w.list.rows.map((r) => (r.id === id ? { ...r, off: true } : r)) }; return app.postWl(w, 'tick', { id, on: false }) }
  await Promise.all([app.pullWl(w), off('en:canal'), app.pullWl(w), off('en:ferry')]); w.subs.clear()
  eq(sent, ['0>', '<0', '1>', '<1', '2>', '<2', '3>', '<3']); eq(seen, ['true,true'])
})
test('存的时候换了笔记库：不会把旧库里的词书记到新库名下', async () => {
  const { h, app, lists, w, make } = await host(); await make({ language: 'en', name: '论文', add: [row('canal')] })
  const real = h.engine; h.engine = async (...a) => { if (a[1].endsWith('/saved')) h.root = '/other'; return real(...a) }
  await app.saveWl(w); eq(lists.read(SID).saved.root, '/v'); assert.equal(app.savedIn(w), null)
})
