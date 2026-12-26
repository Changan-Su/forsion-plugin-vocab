// 单词检验：出题单、范围、答错怎样写进进度、答对什么都不写、老进度读得进来。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, makeHost, sleep } from './fake-host.mjs'
const eq = assert.deepEqual, P = 'Plugins/vocab/日常.db', D = core.dayOf(Date.now()), day = (n) => core.addDays(D, n)
const WORDS = [['canal', 'n. 运河'], ['ferry', 'n. 渡船'], ['harbour', 'n. 港口'], ['narrow', 'adj. 狭窄的'], ['drift', 'v. 漂流'], ['anchor', 'n. 锚']]
const cell = (h, w, id, p = P) => h.db(p).rows.find((r) => r.cells['vocab-word-en'] === w).cells[id]
const card = (h, w) => { const { t: _, id: __, ...c } = h.cards().get(`en:${w}`) || {}; return c }
// 0.1.0 写的进度文件，照原样：在学、过期没复习、已掌握、太简单、从头再学过
const OLD = [
  { id: 'en:canal', t: 1000, k: 'new', s: 3.7145, d: 5.1618, due: day(4), last: day(-1), reps: 1, miss: 0 },
  { id: 'en:ferry', t: 2000, k: 'review', s: 1.2, d: 7.1, due: day(-3), last: day(-6), reps: 3, miss: 2 },
  { id: 'en:harbour', t: 3000, k: 'review', s: 60.5, d: 4.2, due: day(40), last: day(-20), reps: 6, miss: 1 },
  { id: 'en:narrow', t: 4000, k: 'easy', s: 2, d: 5, due: day(1), last: day(-1), reps: 1, miss: 1, easy: true },
  { id: 'en:drift', t: 5000, k: 'user', s: 0, d: 0, reps: 0, miss: 0 },
]
const RAW = `{"v":1,"kind":"vocab-cards"}\n${OLD.map((x) => JSON.stringify(x)).join('\n')}\n`
async function host(t, { raw, words = WORDS } = {}) {
  const h = makeHost(); if (raw) h.data.set('cards.jsonl', raw)
  const app = await h.boot(); t.after(() => app.dispose()); await app.createBook({ name: '日常', lang: 'en', words: words.map(([w, mean]) => ({ w, mean })), extra: [] }); await app.settled(); await app.flush(); await sleep(20)
  h.writes.length = 0; Object.assign(app.X, { scope: 'book', kinds: { type: true }, n: 10 }); return { h, app }
}
const files = (h) => h.writes.filter((p) => !/^(answers\/|v:)/.test(p))

test('出题单：每个词先各考一次，题型轮着来；不够数再换一种考第二次', () => {
  const words = WORDS.slice(0, 3).map(([w, m]) => ({ id: w, w, lang: 'en', art: '', m: core.parseMean(m), ex: w === 'canal' ? 'On the canal.' : '' })), env = { voice: () => true }, go = (k, n) => core.examItems(words, k, n, env).map((x) => x.join(' '))
  eq(go(['type'], 10), ['canal type', 'ferry type', 'harbour type']); eq(go(['mean', 'type'], 0), ['canal mean', 'ferry type', 'harbour mean', 'canal type', 'ferry mean', 'harbour type']); eq(go(['mean', 'type'], 4).length, 4)
  eq(go(['cloze', 'word'], 0), ['canal cloze', 'ferry word', 'harbour word', 'canal word'], '出不了的题型换成能出的，不漏词'); eq([go(['cloze'], 0), go([], 0), go(['pic'], 0)], [['canal cloze'], [], []])
})
test('答错：只把下次复习提前到明天，记错加一；别的都不改', () => {
  const [learning, late, known, easy, reset] = OLD
  eq(core.missed(learning, D), { s: 3.7145, d: 5.1618, due: day(1), last: day(-1), reps: 1, miss: 1, easy: false }); assert.equal(core.missed(late, D).due, day(-3), '已经到期的不往后推'); assert.equal(core.missed({ ...late, due: D }, D).due, D)
  assert.equal(core.statusOf(core.missed(known, D)), 'known'); eq([core.missed(easy, D), core.missed(reset, D), core.missed(undefined, D)], [null, null, null])
})

test('老进度接着用：答错的提前复习，过期的不推迟，已掌握的还是已掌握；词书里三格跟上', async (t) => {
  const { h, app } = await host(t, { raw: RAW }); app.X.scope = 'book'; eq(app.scopeWords('book').map((x) => x.w), ['canal', 'ferry', 'harbour']); const counts = app.counts(), days = structuredClone(app.S.days)
  await app.play('exam', () => 'no'); eq([app.S.page, app.study.exam.ans.length, app.study.exam.ans.some((a) => a.ok)], ['examdone', 3, false])
  const by = (w) => OLD.find((x) => x.id === `en:${w}`), was = (w) => { const { t: _, id: __, k: ___, ...c } = by(w); return c }
  eq(card(h, 'canal'), { ...was('canal'), k: 'exam', due: day(1), miss: 1 }); eq(card(h, 'ferry'), { ...was('ferry'), k: 'exam', miss: 3 }); eq(card(h, 'harbour'), { ...was('harbour'), k: 'exam', due: day(1), miss: 2 }); eq([card(h, 'narrow'), card(h, 'drift')].map((c) => c.k), ['easy', 'user'])
  eq(['canal', 'ferry', 'harbour'].map((w) => [cell(h, w, core.COL.status), cell(h, w, core.COL.due), cell(h, w, core.COL.miss)]), [['在学', day(1), 1], ['在学', day(-3), 3], ['已掌握', day(1), 2]])
  assert.ok(h.data.get('cards.jsonl').startsWith(RAW), '原来的行一个字不动，只往后加'); const now = app.counts(); eq([now.new, now.streak, app.S.days], [counts.new, counts.streak, days], '不占今天的量，也不算背过一天')
  const again = await h.boot(); t.after(() => again.dispose()); eq([again.S.phase, again.S.bad, again.S.cards.get('en:harbour').due], ['ready', 0, day(1)])
})
test('答对：进度文件和词书一个字不动', async (t) => {
  const { h, app } = await host(t, { raw: RAW }), db = h.vault.get(P); await app.play('exam'); eq([h.data.get('cards.jsonl'), h.vault.get(P), files(h), app.study.exam.ans.every((a) => a.ok)], [RAW, db, [], true])
  const log = h.data.get(`answers/${D.slice(0, 7)}.jsonl`).split('\n').filter(Boolean).map((l) => JSON.parse(l)); eq(log.map((l) => [l.k, l.r, l.g]), Array(3).fill(['type', 'ok', 'exam']))
})
test('同一个词一场里错两次，只记一次', async (t) => {
  const { h, app } = await host(t, { raw: RAW }); Object.assign(app.X, { kinds: { type: true, word: true }, n: 0 }); await app.play('exam', () => 'no'); eq([app.study.exam.ans.length, card(h, 'canal').miss, h.data.get('cards.jsonl').match(/"k":"exam"/g).length], [6, 1, 3])
})
test('做到一半退出：出成绩，做过的照算；一题没做就回到检验页', async (t) => {
  const { h, app } = await host(t, { raw: RAW }); await app.play('exam', () => 'no', 1); assert.equal(h.data.get('cards.jsonl').match(/"k":"exam"/g).length, 1, '答错当场就记，不等做完'); app.study.finish(true); eq([app.S.page, app.study.exam.ans.length, app.study.exam.all], ['examdone', 1, 3]); await app.settled()
  await app.begin('exam'); app.study.finish(true); eq([app.S.page, app.study.g], ['exam', null]); await app.settled(); assert.equal(h.data.get('cards.jsonl').match(/"k":"exam"/g).length, 1)
})
test('考到一半，另一个窗口刚复习过这个词：接着它写的往下记，不盖回旧的', async (t) => {
  const { h, app } = await host(t, { raw: RAW }), b = await h.boot(); t.after(() => b.dispose()); await app.begin('exam'); const id = app.study.q.id, w = id.slice(3)
  await b.setStatus(id, 'known'); await sleep(30); const now = card(h, w); app.study.submit(true); await sleep(20); eq(card(h, w), { ...now, k: 'exam', due: now.due < day(1) ? now.due : day(1), miss: now.miss + 1 }); app.study.finish(true); await app.settled()
})
test('考到一半，别处把这个词标成太简单：答错也不改', async (t) => {
  const { h, app } = await host(t, { raw: RAW }), b = await h.boot(); t.after(() => b.dispose()); await app.begin('exam'); const id = app.study.q.id; await b.setStatus(id, 'easy'); await sleep(30); const now = card(h, id.slice(3)); app.study.submit(true); await sleep(20); eq(card(h, id.slice(3)), now); app.study.finish(true); await app.settled()
})
test('范围：今天学的、错得多的在前，从所有词书里找；太简单和没学过的不考', async (t) => {
  const { app } = await host(t, { raw: RAW }); await app.createBook({ name: '另一本', lang: 'en', words: [{ w: 'quay', mean: 'n. 码头' }, { w: 'ferry', mean: 'n. 渡船' }], extra: [] })
  const w = (s) => app.scopeWords(s).map((x) => x.w); eq([w('miss'), w('today')], [['ferry', 'harbour'], []]); app.useBook('Plugins/vocab/另一本.db'); await app.play('new', () => 'ok'); eq([w('today'), w('book'), w('miss')], [['quay'], ['quay', 'ferry'], ['ferry', 'harbour']]); app.useBook(P); eq(w('today'), ['quay'])
  Object.assign(app.X, { scope: 'miss', n: 1 }); await app.begin('exam'); eq([app.study.g.items.length, app.study.word().w], [1, 'ferry'], '题数不够全考时，先考错得最多的'); app.study.drop()
})
test('检验里不给提示、不能标太简单、不自动念题目；成绩和「你答的」对得上', async (t) => {
  const { app } = await host(t, { raw: RAW }); Object.assign(app.X, { kinds: { mean: true, word: true, type: true }, n: 0 }); await app.begin('exam'); const wrong = []
  for (let n = 0; app.study.g; n++) {
    const q = app.study.q; app.study.hint(); app.study.easy(); eq([q.hint, q.cut.length, app.study.q === q], [false, 0, true]); assert.ok(!q.opts || q.opts.length > 1)
    if (n % 2) { if (q.opts) app.study.pick(q.opts.findIndex((o) => o.id === q.id)); else { q.v = app.study.word().w; app.study.submit() } } else if (q.opts) { const i = q.opts.findIndex((o) => o.id !== q.id); wrong.push(q.kind === 'word' ? q.opts[i].w : q.opts[i].m); app.study.pick(i) } else { q.v = 'zzz'; wrong.push('zzz'); app.study.submit() }
  }
  const e = app.study.exam; eq([e.ans.length, e.ans.filter((a) => a.ok).length, e.ans.filter((a) => !a.ok).map((a) => a.got)], [9, 4, wrong]); await app.settled()
})
test('把错的再练一遍：练对了，明天照样复习', async (t) => {
  const { h, app } = await host(t, { raw: RAW }); await app.play('exam', () => 'no'); const cards = h.data.get('cards.jsonl'), e = app.study.exam; await app.play('drill', () => 'ok', Infinity, '', e.ans.map((a) => e.words.get(a.id))); eq([h.data.get('cards.jsonl'), app.study.last.rows.map((r) => r.days)], [cards, app.study.last.rows.map(() => 1)])
})
test('预告几题就出几题：错得最多的词出不了这种题，就往后找', async (t) => {
  const { app } = await host(t, { raw: RAW }); const w = app.book().byId; w.get('en:harbour').ex = 'We walked to the harbour.'; Object.assign(app.X, { scope: 'miss', kinds: { cloze: true }, n: 1 }); eq(app.examWords().map((x) => x.w), ['harbour']); assert.equal(await app.begin('exam'), true); eq([app.study.g.items.length, app.study.word().w], [1, 'harbour']); app.study.drop()
})
test('打对了又点跳过：算错，成绩页不把打了一半的当成你答的', async (t) => {
  const { app } = await host(t, { raw: RAW }); Object.assign(app.X, { n: 1 }); await app.begin('exam'); app.study.q.v = app.study.word().w; app.study.submit(true); eq(app.study.exam.ans.map((a) => [a.ok, a.got]), [[false, '']]); await app.settled()
})
test('练习组里不能标「太简单」，一行都不写', async (t) => {
  const { h, app } = await host(t, { raw: RAW }); await app.begin('drill', '', [app.book().byId.get('en:canal')]); const q = app.study.q; app.study.easy(); await sleep(10); eq([app.study.q === q, h.data.get('cards.jsonl')], [true, RAW]); app.study.finish(true); await app.settled(); assert.equal(h.data.get('cards.jsonl'), RAW)
})
test('连点两次开始、等的时候去了别的页：只认最后那一下', async (t) => {
  const { app } = await host(t, { raw: RAW }); const two = [app.begin('exam'), app.begin('exam')]; eq(await Promise.all(two), [false, true]); app.study.drop(); const p = app.begin('exam'); app.goto('books'); eq([await p, app.S.page, app.study.g], [false, 'books', null])
})
test('在表里改「记错」：沿用上次学它的时间，别的词书里清空的日期不会被填回去', async (t) => {
  const { h, app } = await host(t, { raw: RAW }), Q = 'Plugins/vocab/第二本.db', set = (p, id, v) => h.edit(p, (d) => { d.rows.find((r) => r.cells['vocab-word-en'] === 'canal').cells[id] = v })
  await app.createBook({ name: '第二本', lang: 'en', words: [{ w: 'canal', mean: 'n. 运河' }], extra: [] }); await app.settled(); await app.flush(); await sleep(30); assert.ok(cell(h, 'canal', 'vocab-due', Q))
  set(Q, 'vocab-due', ''); await sleep(40); await app.settled(); set(P, 'vocab-miss', '5'); await app.until(() => app.S.cards.get('en:canal').miss === 5); assert.equal(app.S.cards.get('en:canal').t, OLD[0].t); await app.settled(); await app.flush(); await sleep(30); assert.equal(cell(h, 'canal', 'vocab-due', Q), '')
})
test('新学到一半，在表里改了「记错」：这一组还是只记一次', async (t) => {
  const { h, app } = await host(t), b = await h.boot(); t.after(() => b.dispose()); app.S.set.group = 1; app.S.set.on.type = true; await app.begin('new'); const id = app.study.q.id, w = id.slice(3)
  for (let n = 0; n < 9 && !app.study.g.tail; n++) { const q = app.study.q; if (q.opts) app.study.pick(q.opts.findIndex((o) => o.id === q.id)); else { q.v = w; app.study.submit() } app.study.go(); if (app.study.q.phase === 'card') app.study.advance() }
  await sleep(20); assert.equal(card(h, w).reps, 1, `${app.study.q?.kind} ${JSON.stringify(app.study.g?.hits)}`); h.edit(P, (d) => { d.rows.find((r) => r.cells['vocab-word-en'] === w).cells['vocab-miss'] = '5' }); await app.until(() => app.S.cards.get(id).miss === 5)
  app.study.q.v = w; app.study.submit(); await app.settled(); assert.equal(card(h, w).reps, 1)
})
test('还没学过词：检验不开始', async (t) => { const { app } = await host(t); assert.equal(await app.begin('exam'), false); eq([app.study.g, ['today', 'book', 'miss'].map((s) => app.scopeWords(s).length)], [null, [0, 0, 0]]) })
