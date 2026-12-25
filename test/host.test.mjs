// 写用户的表、记进度这两条路，对着假宿主走。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { core, makeHost, sleep } from './fake-host.mjs'
const eq = assert.deepEqual, P = 'Plugins/vocab/日常.db', ST = core.COL.status, DUE = core.COL.due, MISS = core.COL.miss
const WORDS = [['canal', 'n. 运河'], ['ferry', 'n. 渡船'], ['harbour', 'n. 港口'], ['narrow', 'adj. 狭窄的'], ['drift', 'v. 漂流'], ['anchor', 'n. 锚']]
const words = (n = 6) => WORDS.slice(0, n).map(([w, mean]) => ({ w, mean, own: { 2: '我的笔记' } }))
const cell = (h, w, id = ST, p = P) => h.db(p).rows.find((r) => Object.values(r.cells).includes(w))?.cells[id]
const setCell = (w, id, v) => (d) => { const c = d.rows.find((r) => Object.values(r.cells).includes(w)).cells; if (v === undefined) delete c[id]; else c[id] = v }
const tomorrow = core.addDays(core.dayOf(Date.now()), 1)
async function host({ n = 6, boot = true } = {}) {
  const h = makeHost(), app = await h.boot(); assert.equal(app.S.phase, 'ready'); eq(app.S.books, [])
  await app.createBook({ name: '日常', lang: 'en', words: words(n), extra: [{ i: 2, name: '笔记' }] })
  h.writes.length = 0; if (!boot) app.dispose()
  return { h, app }
}
const done = (t) => (...a) => t.after(() => a.forEach((x) => x.dispose()))

test('背完一组：每题都记进度，表只在结束时写一次；重启后接着来', async (t) => {
  const { h, app } = await host(); done(t)(app); let mid = 0
  await app.play('new', (q, x) => { if (h.writes.includes(P)) mid++; return x.w === 'ferry' && !q.done && !app.study.g.wrong[x.id] ? 'no' : 'ok' })
  eq([mid, h.writes.filter((x) => x === P).length, app.S.page, app.S.late, app.S.note], [0, 1, 'summary', false, ''])
  eq([cell(h, 'canal'), cell(h, 'ferry'), cell(h, 'ferry', DUE), cell(h, 'ferry', MISS), cell(h, 'canal', MISS)], ['在学', '在学', tomorrow, 1, undefined])
  eq(h.cards().size, 6); assert.equal([...h.data.keys()].filter((k) => k.startsWith('answers/')).length, 1); assert.equal(app.counts().new, 0)
  const b = await h.boot(); done(t)(b); eq([b.counts().new, b.counts().streak, core.statusOf(b.S.cards.get('en:canal'))], [0, 1, 'learning'])
  h.writes.length = 0; await sleep(60); eq(h.writes.filter((x) => x === P), [])
})
test('没点过「背这本」：再加一本，正在背的不变', async (t) => {
  const { app } = await host(); done(t)(app); app.S.cur = ''; await app.createBook({ name: 'AAA', lang: 'en', words: words(2), extra: [] }); eq(app.book().path, P)
})
test('半路关掉窗口：已经会了的都在进度里，下次打开再写回表', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new', () => 'ok', 9); assert.equal(h.cards().size, 3); app.dispose()
  eq(cell(h, 'canal'), undefined); const b = await h.boot(); done(t)(b); assert.equal(b.counts().fresh, 3); eq(cell(h, 'canal'), '在学')
})
test('中途离开：已经会了的写回表，没会的不算', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new', () => 'ok', 7); const got = h.cards().size; assert.ok(got > 0 && got < 6); app.goto('home'); await app.settled()
  assert.equal(h.db(P).rows.filter((r) => r.cells[ST]).length, got)
})
test('用户在表里改了状态：照着换进度，不再改回去', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new'); h.writes.length = 0
  h.edit(P, setCell('canal', ST, '太简单')); h.edit(P, setCell('ferry', ST, '未学')); await sleep(60); await app.settled()
  eq([core.statusOf(app.S.cards.get('en:canal')), core.statusOf(app.S.cards.get('en:ferry'))], ['easy', 'new'])
  await app.flush(); eq([cell(h, 'canal'), cell(h, 'ferry'), app.counts().fresh], ['太简单', '未学', 1])
  const b = await h.boot(); done(t)(b); eq(core.statusOf(b.S.cards.get('en:canal')), 'easy')
})
test('学到一半用户改了表：结束时用户那格留着，别的词照写', async (t) => {
  const { h, app } = await host(); done(t)(app); let k = 0
  await app.play('new', () => { if (++k === 14) h.edit(P, setCell('canal', ST, '太简单')); return 'ok' }); await app.settled()
  eq([cell(h, 'canal'), cell(h, 'ferry'), core.statusOf(app.S.cards.get('en:canal'))], ['太简单', '在学', 'easy'])
})
test('写回那一刻表刚被改过：在新内容上重放，用户的格子和新加的行都在', async (t) => {
  const { h, app } = await host(); done(t)(app)
  h.beforeFlush = () => { h.beforeFlush = null; const d = h.db(P); setCell('canal', ST, '已掌握')(d); d.rows.push({ id: 'zz', cells: { 'vocab-word-en': 'brand new' } }); setCell('ferry', core.COL.mean, '轮渡')(d); h.vault.set(P, JSON.stringify(d)) }
  await app.play('new'); await app.settled(); eq([cell(h, 'canal'), cell(h, 'ferry'), cell(h, 'ferry', core.COL.mean), !!cell(h, 'brand new', 'vocab-word-en')], ['已掌握', '在学', '轮渡', true])
  assert.equal(core.statusOf(app.S.cards.get('en:canal')), 'known')
})
test('写表没落盘：说一声，进度不丢，下次再写', async (t) => {
  const { h, app } = await host(); done(t)(app); h.dropFlush = true; await app.play('new'); await app.settled()
  assert.equal(app.S.late, true); assert.ok(app.S.note); assert.equal(h.cards().size, 6); assert.equal(cell(h, 'canal'), undefined)
  h.dropFlush = false; await app.flush(); eq([cell(h, 'canal'), app.S.note], ['在学', ''])
})
test('写表没落盘又重启：下次打开后还能写上，不会当成用户清空', async (t) => {
  const { h, app } = await host(); h.dropFlush = true; await app.play('new'); await app.settled(); app.dispose(); h.dropFlush = false
  const b = await h.boot(); done(t)(b); eq([cell(h, 'canal'), core.statusOf(b.S.cards.get('en:canal'))], ['在学', 'learning'])
})
test('进度文件读不出来或坏了：停下说明，不当成没学过，也不写任何东西', async (t) => {
  const { h } = await host({ boot: false }); h.writes.length = 0
  h.readFails = (p) => p === 'cards.jsonl'; const a = await h.boot(); done(t)(a); eq([a.S.phase, a.S.error.code, h.writes.length], ['error', 'cards', 0])
  h.readFails = null; h.data.set('cards.jsonl', '\u0000\u0000\u0000'); const b = await h.boot(); done(t)(b); eq([b.S.phase, h.writes.length, h.data.get('cards.jsonl')], ['error', 0, '\u0000\u0000\u0000'])
})
test('进度没存上：说一声，留在内存里，下次一起写', async (t) => {
  const { h, app } = await host(); done(t)(app); h.writeFails = (p) => p === 'cards.jsonl'; await app.play('new'); eq([app.S.saveFail, app.S.unsaved.length, h.data.has('cards.jsonl')], [true, 6, false])
  h.writeFails = null; await app.setStatus('en:canal', 'easy'); await app.settled(); eq([app.S.saveFail, h.cards().size], [false, 6])
})
test('sync.json 读不到：这次不写表也不写回；坏了：留原件再重建', async (t) => {
  const { h, app } = await host(); await app.play('new'); await app.settled(); app.dispose(); const was = h.vdata.get('sync.json'); assert.ok(was)
  h.readFails = (p) => p === 'sync.json'; h.writes.length = 0; const a = await h.boot(); await a.setStatus('en:canal', 'easy'); await a.settled(); eq([h.vdata.get('sync.json') === was, h.writes.includes(P), a.S.cards.get('en:canal').easy], [true, false, true]); a.dispose()
  h.readFails = null; h.vdata.set('sync.json', '{"v":1,"boo'); const b = await h.boot(); done(t)(b); assert.ok([...h.vdata.keys()].some((k) => k.startsWith('sync.json.broken-')))
})
test('同一个词在两本词书里：进度共用，两张表都写，各写一次', async (t) => {
  const { h, app } = await host(); done(t)(app); const p2 = await app.createBook({ name: '另一本', lang: 'en', words: [{ w: 'Canal', mean: '水道' }, { w: 'quay', mean: '码头' }] }); h.writes.length = 0
  await app.play('new'); eq([cell(h, 'canal'), cell(h, 'Canal', ST, p2), cell(h, 'quay', ST, p2)], ['在学', '在学', undefined]); eq([h.writes.filter((x) => x === P).length, h.writes.filter((x) => x === p2).length], [1, 1])
})
test('换到别的智库：手上这组放下，不往新库写；回来进度还在', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new', () => 'ok', 8); const n = h.cards().size; h.writes.length = 0
  const keep = h.vault; h.root = '/w'; h.vault = new Map([['x.db', JSON.stringify(core.newTable({ name: 'X', lang: 'en', words: [{ w: 'canal', mean: '运河' }] }))]]); h.snap.clear(); h.events([{ kind: 'vault' }]); await app.until(() => app.S.home === '/w' && app.S.phase === 'ready', '换库')
  eq([app.study.g, app.S.books.length, h.writes.filter((x) => x.endsWith('.db'))], [null, 1, []])
  h.root = '/v'; h.vault = keep; h.snap.clear(); h.events([{ kind: 'vault' }]); await app.until(() => app.S.home === '/v' && app.S.phase === 'ready', '换回来'); assert.equal(app.S.cards.size, n)
})
test('库还没读完：不当成没有词书', async (t) => {
  const { h } = await host({ boot: false }); h.ready = false; const a = await h.boot(false); done(t)(a); await sleep(40); assert.equal(a.S.phase, 'loading'); h.ready = true; for (const s of [...h.subs]) s(); await a.settled(); assert.equal(a.S.books.length, 1)
})
test('已有的表当词书：只多三列；换电脑（没有进度文件）时从表里接着来', async (t) => {
  const h = makeHost(), raw = { version: 2, name: '生词', columns: [{ id: 'a', name: '词', type: 'text' }, { id: 'b', name: '意思', type: 'text' }], rows: [{ id: 'r1', cells: { a: 'canal', b: '运河' } }, { id: 'r2', cells: { a: 'ferry', b: '渡船' } }], views: [{ id: 'v', x: 1 }] }
  h.vault.set('生词.db', JSON.stringify(raw)); const app = await h.boot(); eq(app.S.books, []); await app.linkBook('生词.db', { lang: 'en', word: 'a', mean: 'b', ph: '', ex: '' }); await app.settled()
  const d = h.db('生词.db'); eq([d.columns.slice(0, 2), d.rows, d.views, d.columns.length], [raw.columns, raw.rows, raw.views, 5]); await app.play('new'); eq(cell(h, 'canal', ST, '生词.db'), '在学'); app.dispose()
  h.data.clear(); const links = JSON.parse(h.vdata.get('books.json')); h.vdata.clear(); h.vdata.set('books.json', JSON.stringify(links)); const b = await h.boot(); done(t)(b); eq([b.counts().new, core.statusOf(b.S.cards.get('en:canal'))], [0, 'learning'])
})
test('太简单：以后不再出现，撤销就回到原样', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.begin('new'); const id = app.study.q.id; app.study.easy(); assert.notEqual(app.study.q.id, id); assert.equal(app.S.cards.get(id).easy, true)
  h.notes.at(-1)[1].action.run(); await sleep(20); eq([app.study.q.id, core.statusOf(app.S.cards.get(id)), core.statusOf(h.cards().get(id))], [id, 'new', 'new'])
  app.study.easy(); app.goto('home'); await app.settled(); eq(h.db(P).rows.find((r) => `en:${r.cells['vocab-word-en']}` === id).cells[ST], '太简单')
})
test('每天的量：新学到数为止，还想背可以多背；复习有上限', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.saveSet({ daily: 4, group: 3 }); assert.equal(app.counts().new, 4); await app.play('new'); assert.equal(app.counts().new, 1); await app.play('new'); eq([app.counts().new, app.counts().fresh], [0, 2]); await app.play('new'); assert.equal(app.counts().fresh, 0); assert.equal(h.settings.daily, 4)
})
test('设置读不出来：先用缺省值，但不写回盖掉', async (t) => { const h = makeHost(); h.settings = { daily: 50 }; h.setFails = true; const a = await h.boot(); done(t)(a); await a.saveSet({ daily: 10 }); eq([a.S.set.daily, h.settings.daily], [10, 50]) })
test('词书改名或删掉：不报错，进度留着', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new'); const d = h.db(P); h.put(P, null); h.put('别处/新名.db', d); h.events([{ kind: 'rename', path: '别处/新名.db', from: P }]); await sleep(60); await app.until(() => app.S.phase === 'ready' && app.S.books[0]?.path === '别处/新名.db', '认出新名字'); eq([app.counts().new, app.S.cards.size], [0, 6])
})
test('加词、改释义：重复的不加，格子刚被别处改过就不覆盖', async (t) => {
  const { h, app } = await host(); done(t)(app); assert.equal(await app.addWord(app.book(), ' Canal ', ''), false); assert.equal(await app.addWord(app.book(), 'quay', '码头'), true); await app.until(() => app.book().byId.has('en:quay'), '新词')
  const x = app.book().byId.get('en:canal'); h.edit(P, setCell('canal', core.COL.mean, '别处改的')); app.setMean(app.book(), x, '我改的'); eq(cell(h, 'canal', core.COL.mean), '别处改的')
})
test('sync.json 没了，表里的状态又和进度不一样：先不动那一行，再次答到才写', async (t) => {
  const { h, app } = await host(); await app.play('new'); await app.settled(); app.dispose(); h.vdata.delete('sync.json'); const d = h.db(P); setCell('canal', ST, '已掌握')(d); h.vault.set(P, JSON.stringify(d)); h.snap.clear()
  const b = await h.boot(); done(t)(b); await b.flush(); await b.settled(); eq([cell(h, 'canal'), cell(h, 'ferry')], ['已掌握', '在学']); await b.setStatus('en:canal', 'easy'); await b.settled(); eq(cell(h, 'canal'), '太简单')
})
test('整张表被同步退回旧版：进度不丢，也不把旧状态当成用户改的', async (t) => {
  const { h, app } = await host(); done(t)(app); const old = h.vault.get(P); await app.play('new'); await app.settled(); const was = JSON.stringify([...app.S.cards].map(([k, c]) => [k, c.s, c.due]))
  h.put(P, old); await sleep(60); await app.settled(); assert.equal(JSON.stringify([...app.S.cards].map(([k, c]) => [k, c.s, c.due])), was); assert.equal(app.counts().fresh, 0)
})
test('退回到一份带旧状态和旧日期的表：进度不倒退，那几格等再次答到才更新', async (t) => {
  const { h, app } = await host(); await app.play('new'); await app.settled(); app.dispose()
  const day = core.dayOf(Date.now()), old = core.addDays(day, -2), next = core.addDays(day, 30), card = { id: 'en:canal', t: Date.now() + 5, k: 'review', s: 30, d: 5, due: next, last: day, reps: 4, miss: 0 }
  h.data.set('cards.jsonl', `${h.data.get('cards.jsonl')}${JSON.stringify(card)}\n`); const b = await h.boot(); done(t)(b); eq([cell(h, 'canal'), cell(h, 'canal', DUE)], ['已掌握', next])
  h.edit(P, (d) => { setCell('canal', ST, '在学')(d); setCell('canal', DUE, old)(d) }); await sleep(60); await b.settled(); eq([b.S.cards.get('en:canal').due, core.statusOf(b.S.cards.get('en:canal'))], [next, 'known'])
  await b.flush(); await b.settled(); eq([cell(h, 'canal'), cell(h, 'canal', DUE)], ['在学', old]); await b.setStatus('en:canal', 'easy'); await b.settled(); eq([cell(h, 'canal'), cell(h, 'canal', DUE)], ['太简单', undefined])
})
test('学到一半用户清空了刚答过的词：这次不填回去，再次答到才写', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.saveSet({ on: { audio: false, type: false } }); await app.play('new'); await app.settled(); assert.equal(cell(h, 'canal'), '在学')
  await app.setStatus('en:canal', 'new'); await app.settled(); assert.equal(cell(h, 'canal'), undefined); let k = 0
  h.edit(P, setCell('canal', ST, '以后再说')); await sleep(60); await app.play('new', () => { if (++k === 2) h.edit(P, setCell('canal', ST, undefined)); return 'ok' }); await app.settled()
  eq([cell(h, 'canal'), core.statusOf(app.S.cards.get('en:canal'))], [undefined, 'learning']); await app.setStatus('en:canal', 'easy'); await app.settled(); eq(cell(h, 'canal'), '太简单')
})
test('两个窗口：一边在背，另一边标了太简单，结束时不盖掉；词书关联也不互相丢', async (t) => {
  const { h, app } = await host(); const b = await h.boot(); done(t)(app, b)
  await app.play('new', () => 'ok', 3); await b.setStatus('en:canal', 'easy'); await sleep(40); while (app.study.g) { const q = app.study.q; if (q.kind === 'type') { q.v = app.study.word().w; app.study.submit() } else app.study.pick(q.opts.findIndex((o) => o.id === q.id)); app.study.go(); if (app.study.q?.phase === 'card') app.study.advance() }
  await app.settled(); eq([core.statusOf(h.cards().get('en:canal')), cell(h, 'canal'), cell(h, 'ferry')], ['easy', '太简单', '在学']); eq(core.statusOf(b.S.cards.get('en:ferry')), 'learning'); assert.ok(!h.data.get('cards.jsonl').split('\n').some((l) => /"en:canal"/.test(l) && /"k":"new"/.test(l)), '标过太简单以后又记了一条')
  h.put('生词.db', { version: 2, name: '生词', columns: [{ id: 'a', name: '词', type: 'text' }], rows: [{ id: 'r1', cells: { a: 'quay' } }] }); await app.linkBook('生词.db', { lang: 'en', word: 'a', mean: '', ph: '', ex: '' }); b.useBook(P); await sleep(40); assert.ok(JSON.parse(h.vdata.get('books.json')).links['生词.db'])
})
test('开着的时候改名：用户随后在新路径上改的状态照样当真', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new'); await app.settled(); const d = h.db(P); h.put(P, null); setCell('canal', ST, '已掌握')(d); h.put('新/名.db', d); h.events([{ kind: 'rename', path: '新/名.db', from: P }]); await sleep(60)
  await app.until(() => app.S.books[0]?.path === '新/名.db' && core.statusOf(app.S.cards.get('en:canal')) === 'known', '认出改动')
})
test('词书文件读坏又修好：自己回来，中间不写它', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new'); await app.settled(); const good = h.vault.get(P); h.put(P, '{"version":2,"colu'); await sleep(60); await app.until(() => app.S.phase === 'ready' && !app.S.books.length, '看不到坏表'); assert.equal(h.vault.get(P), '{"version":2,"colu')
  h.put(P, good); h.events([{ kind: 'modify', path: P }]); await app.until(() => app.S.books.length === 1, '修好后回来'); assert.equal(app.counts().new, 0)
})
test('笔记视图不当词书；断电留下的半行不粘坏后面的', async (t) => {
  const { h, app } = await host({ boot: false }); h.notes_ = new Set([P]); const a = await h.boot(); eq(a.S.books, []); a.dispose(); h.notes_ = null
  const b = await h.boot(); await b.setStatus('en:canal', 'easy'); await b.settled(); b.dispose(); h.data.set('cards.jsonl', `${h.data.get('cards.jsonl')}{"id":"en:ferry","t":17`); const c = await h.boot(); done(t)(c); await c.setStatus('en:harbour', 'easy'); await c.settled(); eq([h.cards().size, core.parseCards(h.data.get('cards.jsonl')).bad], [2, 1])
})
test('两个窗口同时导入同名词书：各建各的，不覆盖', async (t) => {
  const { h, app } = await host(); const b = await h.boot(); done(t)(app, b); const [x, y] = await Promise.all([app, b].map((w, i) => w.createBook({ name: '同名', lang: 'en', words: [{ w: `w${i}`, mean: '意' }] }))); assert.notEqual(x, y); eq([h.db(x).rows.length, h.db(y).rows.length], [1, 1])
})
test('带上词典时：只有一列单词的 TXT 补得上音标和释义，补的写进词书；没查到的先空着', async (t) => {
  const h = makeHost(); h.dict = gzipSync('canal\tkəˈnæl\tn. 运河, 水道；vt. 开凿\t1\nferry\tˈferi\tn. 渡船\t9\nquay\t\tn. 码头\t8').toString('base64'); const a = await h.boot(); done(t)(a)
  a.impRead(core.parseText('Canal\nferry\nzzzz\n', '词.txt'), '词'); eq([a.I.sum.filled, a.I.sum.noM], [['Canal', 'ferry'], ['zzzz']]); await a.impSave(); const p = 'Plugins/vocab/词.db'
  eq([cell(h, 'Canal', core.COL.mean, p), cell(h, 'Canal', core.COL.ph, p), cell(h, 'zzzz', core.COL.mean, p)], ['n. 运河, 水道；vt. 开凿', 'kəˈnæl', undefined]); eq([a.counts().new, a.book().words.length], [2, 3])
  await a.begin('new'); assert.equal(a.study.q.opts.length, 3) // 词书里只有两个能出题的词，第三个选项从词典里借
})
test('写表没落盘时用户清空了格子：重试时不填回去', async (t) => {
  const { h, app } = await host(); done(t)(app); await app.play('new'); await app.settled(); h.dropFlush = true; await app.setStatus('en:ferry', 'known'); await app.settled(); eq([app.S.late, cell(h, 'ferry')], [true, '在学'])
  h.edit(P, (d) => { setCell('ferry', ST, undefined)(d); setCell('ferry', DUE, undefined)(d) }); await sleep(40); h.dropFlush = false; await app.flush(); await app.settled(); eq([cell(h, 'ferry'), cell(h, 'ferry', DUE), core.statusOf(app.S.cards.get('en:ferry'))], [undefined, undefined, 'known'])
})
test('进度没存上就重载：下次打开补回来', async (t) => {
  const { h, app } = await host(); h.writeFails = (p) => p === 'cards.jsonl'; await app.play('new'); app.dispose(); assert.equal(h.data.has('cards.jsonl'), false); h.writeFails = null
  const b = await h.boot(); done(t)(b); await sleep(30); eq([h.cards().size, b.counts().fresh, b.S.unsaved.length], [6, 0, 0]); b.dispose(); const c = await h.boot(); done(t)(c); eq(h.data.get('cards.jsonl').split('\n').filter((l) => /"en:canal"/.test(l)).length, 1)
})
test('撤销太简单：别的窗口又记了新进度，就不盖回去', async (t) => {
  const { h, app } = await host(); const b = await h.boot(); done(t)(app, b); await app.begin('new'); const id = app.study.q.id; app.study.easy(); await sleep(30); await b.setStatus(id, 'new'); await sleep(30); await b.setStatus(id, 'easy'); await sleep(30); const n = h.cards().get(id).t; h.notes.find((x) => x[1]?.undo)[1].action.run(); await sleep(30); assert.equal(h.cards().get(id).t, n)
})
test('刚启动就改设置：不会被随后读到的旧值盖掉', async (t) => { const h = makeHost(); h.settings = { daily: 50, group: 5 }; h.slowSet = 40; const a = await h.boot(false); done(t)(a); await a.saveSet({ daily: 10 }); await a.settled(); await sleep(50); eq([a.S.set.daily, a.S.set.group, h.settings.daily], [10, 5, 10]) })
test('随包带的词典：六份考试词表的词数对得上，每个词都有释义', async (t) => {
  const h = makeHost(), a = await h.boot(); done(t)(a); const map = await a.loadDict(), n = (bit) => [...map.values()].filter((d) => d.tag & bit).length
  eq([1, 2, 4, 8, 16, 32].map(n), [3849, 5407, 4801, 6974, 5040, 7504]); assert.ok([...map.values()].every((d) => core.parseMean(d.m).length)); eq([map.get('en:canal').ph, core.parseMean(map.get('en:canal').m)[0]], ['kəˈnæl', { pos: 'n.', m: '运河, 水道, 管, 沟渠' }])
})

/** 假的系统语音：记下读了什么，'×' 是停。 */
const voiced = async (set) => {
  const h = makeHost(), said = []; globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  h.window = { speechSynthesis: { getVoices: () => [{ name: 'Samantha', lang: 'en-US' }], addEventListener() {}, cancel: () => said.push('×'), speak: (u) => { said.push(u.text); h.spoken = u } } }
  if (set) h.settings = set
  const app = await h.boot(); await app.createBook({ name: '日常', lang: 'en', words: words(4), extra: [] }); said.length = 0
  return { h, app, words: () => said.filter((x) => x !== '×'), said }
}
test('自动朗读：每题读一遍；打单词答完才读，不漏答案', async (t) => {
  const v = await voiced(), { app } = v; done(t)(app); assert.equal(app.S.set.auto, true); const seen = new Set()
  await app.begin('new')
  for (let n = 0; n < 60 && app.study.g; n++) {
    const q = app.study.q, w = app.study.word().w, typed = q.kind === 'type'; seen.add(q.kind)
    eq(v.words(), typed ? [] : [w], `${q.kind} 出题时`)
    if (typed) { q.v = w; app.study.submit() } else app.study.pick(q.opts.findIndex((o) => o.id === q.id))
    eq(v.words(), [w], `${q.kind} 答完时`); v.said.length = 0; app.study.go()
    if (app.study.q?.phase === 'card') { eq(v.words(), [], '词卡不再读'); app.study.advance() }
  }
  eq([...seen].sort(), ['audio', 'mean', 'type']); assert.equal(app.study.g, null); assert.equal(v.said.at(-1), '×', '学完就停')
})
test('自动朗读：关掉马上停，只有听音题还读；再打开当场读一遍；答案没出来不读', async (t) => {
  const v = await voiced(), { h, app } = v; done(t)(app); await app.begin('new')
  assert.equal(app.study.q.kind, 'mean'); v.said.length = 0; app.study.toggleAuto(); eq(v.said, ['×']); await app.settled(); assert.equal(h.settings.auto, false)
  app.study.toggleAuto(); eq(v.words(), [app.study.word().w]); app.study.toggleAuto(); v.said.length = 0
  let typed = 0
  for (let n = 0; n < 60 && app.study.g; n++) {
    const q = app.study.q, w = app.study.word().w
    if (q.kind === 'type' && !typed++) { app.study.toggleAuto(); eq(v.words(), [], '打单词时打开，不把答案读出来'); app.study.toggleAuto() }
    if (q.kind === 'type') { q.v = w; app.study.submit() } else app.study.pick(q.opts.findIndex((o) => o.id === q.id))
    eq(v.words(), q.kind === 'audio' ? [w] : [], q.kind); v.said.length = 0; app.study.go(); if (app.study.q?.phase === 'card') app.study.advance()
    if (app.study.q && app.study.q.kind !== 'audio') eq(v.words(), [])
  }
  assert.ok(typed)
})
test('自动朗读：切到不出声的下一题、换笔记库、卸载，都马上停', async (t) => {
  const v = await voiced(), { h, app } = v, timers = () => process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length; done(t)(app); await app.begin('new'); let quiet = 0
  for (let n = 0; n < 60 && app.study.g; n++) {
    const q = app.study.q, w = app.study.word().w; if (q.kind === 'type') { q.v = w; app.study.submit() } else app.study.pick(q.opts.findIndex((o) => o.id === q.id))
    app.study.go(); if (app.study.q?.phase === 'card') app.study.advance()
    if (app.study.q?.kind === 'type') { quiet++; assert.equal(v.said.at(-1), '×', '上一题的读音没停') }
  }
  assert.ok(quiet > 1); await app.settled();
  await app.begin('try', 'mean'); v.said.length = 0; app.study.drop(); eq(v.said, ['×'], '换笔记库')
  v.said.length = 0; app.study.drop(); eq(v.said, [], '自己没在读就不去停，免得打断别处的朗读')
  await app.begin('try', 'mean'); v.said.length = 0; app.dispose(); eq(v.said, ['×'], '卸载'); const n = timers(); h.spoken.onstart(); assert.equal(timers(), n, '卸载后迟到的回调不再起定时器')
})
test('自动朗读：以前没有这一项的设置按打开算，关过的照旧关着', async (t) => {
  const a = await voiced({ daily: 50 }), b = await voiced({ daily: 50, auto: false }); done(t)(a.app, b.app); eq([a.app.S.set.auto, a.app.S.set.daily, b.app.S.set.auto], [true, 50, false])
})
