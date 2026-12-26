// 进度页的数：从答题记录和进度文件现算，坏行跳过，读不出来不当成没答过，打开这一页什么都不写。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, makeHost, sleep } from './fake-host.mjs'
const eq = assert.deepEqual, D = core.dayOf(Date.now()), day = (n) => core.addDays(D, n), at = (d, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime()
const line = (d, k, r, id = 'en:canal', x = {}) => JSON.stringify({ t: at(d), id, k, r, g: 'review', ms: 3000, ...x })
const WORDS = [['canal', 'n. 运河'], ['ferry', 'n. 渡船'], ['harbour', 'n. 港口'], ['narrow', 'adj. 狭窄的'], ['drift', 'v. 漂流'], ['anchor', 'n. 锚']]
async function host(t, { cards = [], answers = {}, more } = {}) {
  const h = makeHost(); if (cards.length) h.data.set('cards.jsonl', `{"v":1,"kind":"vocab-cards"}\n${cards.map((x) => JSON.stringify(x)).join('\n')}\n`)
  for (const [m, l] of Object.entries(answers)) h.data.set(`answers/${m}.jsonl`, l)
  const app = await h.boot(); t.after(() => app.dispose()); const mk = (name, words) => app.createBook({ name, lang: 'en', words: words.map(([w, mean]) => ({ w, mean })), extra: [] })
  await mk('日常', WORDS); if (more) await mk('第二本', more); await app.settled(); await app.flush(); await sleep(20); h.writes.length = 0; return { h, app }
}
const card = (w, due, x = {}) => ({ id: `en:${w}`, t: at(day(-1)), k: 'review', s: 5, d: 5, due, last: day(-1), reps: 2, miss: 0, ...x })

test('近 30 天的记录在哪几份文件：跨月两份，二月前后三份，早的在前', () => {
  eq(core.answerFiles('2026-12-30'), ['answers/2026-12.jsonl']); eq(core.answerFiles('2026-12-29'), ['answers/2026-11.jsonl', 'answers/2026-12.jsonl'])
  eq(core.answerFiles('2027-03-01'), ['answers/2027-01.jsonl', 'answers/2027-02.jsonl', 'answers/2027-03.jsonl'])
})
test('算比例：只认近 30 天、全对才算对，跟读和不认识的题型不算；用时只算今天，一题最多 1 分钟', () => {
  const day0 = '2026-12-26', at0 = (d, k, r, id, ms = 3000) => JSON.stringify({ t: at(d), id, k, r, g: 'new', ms })
  const nov = [at0('2026-11-26', 'mean', 'no', 'en:old'), at0('2026-11-27', 'mean', 'no', 'en:a')].join('\n'), dec = [at0(day0, 'mean', 'ok', 'en:b'), at0(day0, 'type', 'near', 'en:c', 6e5), at0(day0, 'type', 'no', 'en:d'), at0(day0, 'type', 'ok', 'en:d'), at0(day0, 'speak', 'pass', 'en:d', 5000), at0(day0, 'future', 'ok', 'en:d'), at0(day0, 'constructor', 'ok', 'en:d')].join('\n\n')
  const v = core.tally([nov, dec], day0); eq(v.kinds, { mean: { n: 2, ok: 1, bad: ['en:a'] }, type: { n: 3, ok: 1, bad: ['en:d', 'en:c'] } }); assert.equal(v.ms, 3000 + 6e4 + 3000 + 3000 + 5000 + 3000 + 3000)
  eq(core.tally([null, null], day0), { kinds: {}, ms: 0 }, '还没有文件 = 没答过'); assert.throws(() => core.tally([''], day0), /answers/, '文件在、里面是空的：断电截掉的，不是没答过')
})
test('写到一半的行、缺字段的行跳过；整份都认不出就报错，不当成没答过', () => {
  const ok = line(D, 'mean', 'ok'); eq(core.tally([`\n${ok}\n\n{"t":17981\n\n{"id":"en:x"}\nnull\n${ok}\n\n{"t":1,"id"`], D).kinds.mean, { n: 2, ok: 2, bad: [] })
  assert.throws(() => core.tally([ok, '\0\0\0\0'], D), /answers/); assert.throws(() => core.tally(['{"t":179'], D), /answers/)
  eq(core.tally([line(D, 'mean', 'ok', 'en:canal', { ms: 'x' }), line(D, 'mean', 'ok', 'en:canal', { ms: -5 })], D).ms, 0)
})
test('字段不对的行：没有结果的不算次数，时长不是数的不算时间，别的行照算', () => {
  const raw = [{ t: at(D), id: 'en:a', k: 'mean' }, { t: at(D), id: 'en:a', k: 'mean', r: '???', ms: 10 }, { t: at(D), id: 'en:a', k: 'mean', r: 'ok', ms: { toString: 1 } }, { t: 1e300, id: 'en:a', k: 'mean', r: 'no' }, { t: at(D), id: '', k: 'mean', r: 'no' }].map((x) => JSON.stringify(x)).join('\n')
  eq(core.tally([raw], D), { kinds: { mean: { n: 1, ok: 1, bad: [] } }, ms: 10 }); assert.throws(() => core.tally(['{"id":"en:a","k":"mean","r":"ok","t":1e300}'], D), /answers/)
})
test('日历：周一开头，前面空几格，天数对', () => {
  const f = (d) => { const m = core.monthOf(d); return [m.lead, m.days.length, m.days[0], m.days.at(-1)] }
  eq(f('2026-12-26'), [1, 31, '2026-12-01', '2026-12-31']); eq(f('2027-02-10'), [0, 28, '2027-02-01', '2027-02-28']); eq(f('2028-02-01'), [1, 29, '2028-02-01', '2028-02-29']); eq(f('2026-11-30')[0], 6)
})

test('未来 7 天：从明天数起，过期的和第 8 天不算，太简单的不算，两本里都有的只算一次', async (t) => {
  const { app } = await host(t, { cards: [card('canal', day(1)), card('ferry', day(7)), card('harbour', day(8)), card('narrow', D), card('drift', day(2), { easy: true }), card('anchor', day(1))], more: [['canal', 'n. 运河'], ['ferry', 'n. 渡船']] })
  eq(app.weekAhead(), [2, 0, 0, 0, 0, 0, 1])
})
test('打开进度页：老记录读得进来，刚答的也算上，什么都不写', async (t) => {
  const m = D.slice(0, 7), { h, app } = await host(t, { cards: [card('canal', D)], answers: { [m]: `\n${line(D, 'mean', 'no')}\n\n{"t":17\n` } })
  await app.play('review'); h.writes.length = 0; const before = [...h.data]; app.goto('progress'); await app.readAnswers()
  const n = Object.values(app.A.v.kinds).reduce((s, k) => s + k.n, 0); eq([n, app.A.v.kinds.mean.bad, app.A.bad, app.A.day], [2, ['en:canal'], false, D]); eq([[...h.data], h.writes], [before, []])
})
test('答题记录读不出来：说读不出来，不当成 0；修好了再打开就有，学习不受影响', async (t) => {
  const m = D.slice(0, 7), { h, app } = await host(t, { cards: [card('canal', D)], answers: { [m]: line(D, 'mean', 'ok') } })
  h.readFails = (p) => p.startsWith('answers/'); await app.readAnswers(); eq([app.A.v, app.A.bad], [null, true]); await app.play('review'); assert.ok(h.cards().get('en:canal').t > at(day(-1)))
  h.readFails = null; await app.readAnswers(); eq([app.A.bad, Object.values(app.A.v.kinds).reduce((s, k) => s + k.n, 0)], [false, 2])
  h.data.set(`answers/${m}.jsonl`, '\0\0\0'); await app.readAnswers(); eq([app.A.v, app.A.bad, h.data.get(`answers/${m}.jsonl`)], [null, true, '\0\0\0'], '坏文件原样留着')
})
test('去练：近来这种题答错的在前，再是记错过的；出不了这种题的词不要；练完不改复习安排', async (t) => {
  const m = D.slice(0, 7), log = ['en:drift', 'en:gone', 'en:harbour', 'en:drift'].map((id) => line(D, 'type', 'no', id)).join('\n')
  const { h, app } = await host(t, { cards: [card('canal', day(3)), card('ferry', day(3), { miss: 4 }), card('harbour', day(3)), card('drift', day(3))], answers: { [m]: log } })
  await app.readAnswers(); const w = (k) => app.kindWords(k).map((x) => x.w); eq(w('type'), ['drift', 'harbour', 'ferry', 'canal']); eq(w('cloze'), [], '没有例句'); eq(w('pic'), [])
  const was = h.data.get('cards.jsonl'); let n = 0; await app.play('drill', () => (n++ < 3 ? 'no' : 'ok'), Infinity, 'type', app.kindWords('type')); assert.equal(h.data.get('cards.jsonl'), was); assert.ok(app.study.last.rows.length === 4)
})
test('去练：最近练习里答错、又没记错过的词，在别的词书里也找得到', async (t) => {
  const m = D.slice(0, 7), { app } = await host(t, { cards: [card('canal', day(3)), card('weir', day(3))], more: [['weir', 'n. 堰']], answers: { [m]: line(D, 'type', 'no', 'en:weir', { g: 'drill' }) } })
  await app.readAnswers(); app.useBook('Plugins/vocab/日常.db'); eq(app.kindWords('type').map((x) => x.w), ['weir', 'canal'])
})
test('还没学过：不报错，全是空的', async (t) => { const { app } = await host(t); app.goto('progress'); await app.readAnswers(); eq([app.A.v, app.A.bad, app.weekAhead()], [{ kinds: {}, ms: 0 }, false, Array(7).fill(0)]) })
