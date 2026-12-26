// 另外几种题型：例句挖空、什么时候能出哪一种、什么时候能念出来、只练不记进度的一组。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, makeHost, sleep } from './fake-host.mjs'
const eq = assert.deepEqual, P = 'Plugins/vocab/日常.db'
const W = (w, m, ex = '', lang = 'en', ph = '') => ({ id: core.kid(lang, w), lang, w, art: '', m: core.parseMean(m), ph, ex, extra: [] })
const gap = (w, ex, lang) => { const g = core.gapOf(W(w, 'x', ex, lang)); return g && `${g.a}_${g.b}` }
const LIST = [['canal', 'n. 运河', 'A boat on the canal sounded its horn.'], ['ferry', 'n. 渡船', 'The ferries are late.'], ['harbour', 'n. 港口', ''], ['narrow', 'adj. 狭窄的', 'The street narrowed near the narrow gate.'], ['drift', 'v. 漂流', 'We drifted out.'], ['anchor', 'n. 锚', '']]
const PICS = { harbour: 'https://a.b/harbour.png', drift: 'https://a.b/drift.png' }
const ALL = { audio: true, pic: true, word: true, type: true, cloze: true, dict: true }

async function host(t, { set, voice } = {}) {
  const h = makeHost(), said = []; if (set) h.settings = set
  if (voice) { globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }; h.window = { speechSynthesis: { getVoices: () => [{ name: 'Samantha', lang: 'en-US' }], addEventListener() {}, cancel() {}, speak: (u) => said.push(u.text) } } }
  const app = await h.boot(); t.after(() => app.dispose())
  await app.createBook({ name: '日常', lang: 'en', words: LIST.map(([w, mean, ex]) => ({ w, mean, ex, pic: PICS[w] })), extra: [] })
  h.writes.length = 0; said.length = 0
  return { h, app, said, x: (w) => app.book().byId.get(`en:${w}`) }
}

test('例句挖空：整个词才算，词尾留在空格后面，别处还有这个词就不用', () => {
  eq(gap('canal', 'A boat on the canal sounded its horn.'), 'A boat on the _ sounded its horn.')
  eq([gap('canal', 'Canals freeze.'), gap('hinder', 'It hindered us.'), gap('canal', "The canal's edge.")], ['_s freeze.', 'It _ed us.', "The _'s edge."])
  eq([gap('can', 'The canal froze.'), gap('car', 'She cared a lot.'), gap('narrow', 'narrowness is a word'), gap('art', 'A party.')], [null, null, null, null], '别的词的一段不算')
  eq([gap('canal', 'From canal to canal.'), gap('canal', 'The canal and other canals.'), gap('art', 'The party had art.')], [null, null, 'The party had _.'], '剩下的那个会漏答案')
  eq([gap('canal', ''), gap('canal', 'No such word.'), gap('canal', 'canal'), gap('canal', `canal ${'x'.repeat(300)}`)], [null, null, null, null])
  eq([gap('橋', '橋を渡る。', 'ja'), gap('운하', '운하를 건넜다.', 'ko'), gap('pont', 'Les ponts sont vieux.', 'fr'), gap('pont', 'Le pont est vieux.', 'fr')], ['_を渡る。', '_를 건넜다.', null, 'Le _ est vieux.'])
  eq(gap('look after', 'They look after the garden.'), 'They _ the garden.')
  const ja = core.gapOf(W('橋', 'x', '橋（はし）を渡る。', 'ja', 'はし')); eq([gap("don't", 'I don\'t know. I don’t mind.'), gap('café', 'The café is no cafe.', 'fr'), ja], [null, null, null], '换个写法再出现一次，也会漏答案')
})
test('提示：打字题最后一个字母留给自己', async (t) => {
  const { app } = await host(t); await app.begin('drill', 'type', [app.book().byId.get('en:canal')]); for (let i = 0; i < 9; i++) app.study.hint(); eq([app.study.q.v, app.study.q.phase], ['cana', 'ask']); app.study.drop()
})

test('什么时候能念：题目没写出这个词、又不是声音题的，答完才行', () => {
  const at = (k, auto) => core.sayAt(k, auto), kinds = Object.keys(core.KINDS)
  eq(kinds.filter((k) => core.canSay(k, 'ask')), ['mean', 'audio', 'dict', 'speak']); assert.ok(kinds.every((k) => core.canSay(k, 'done') && core.canSay(k, 'card')))
  eq(kinds.map((k) => at(k, true)), ['ask', 'ask', 'done', 'done', 'done', 'done', 'ask', 'ask']); eq(kinds.filter((k) => at(k, false)), ['audio', 'dict'], '关了自动朗读，声音题照样出声')
})

function run(g, env) { const log = []; for (let n = 0; n < 500; n++) { const q = core.ask(g, { env, pool: [...g.words.values()] }); core.settle(g, q, 'ok'); log.push([q.id.slice(3), q.kind]); if (!core.advance(g)) return log } throw new Error('停不下来') }
test('新词第二遍：有图的先看图，其余轮着来；没有图、没有例句的不出那两种', () => {
  const words = LIST.map(([w, m, ex]) => W(w, m, ex)), env = { voice: () => true, pic: (x) => x.w in PICS }, log = run(core.newGroup({ kind: 'new', words, on: ALL }), env), second = log.slice(6, 12)
  eq(log.slice(0, 6).map((x) => x[1]), Array(6).fill('mean')); eq(second.filter((x) => x[1] === 'pic').map((x) => x[0]), ['harbour', 'drift']); eq(new Set(second.map((x) => x[1])).size, 5); eq(log.slice(12).map((x) => x[1]), Array(6).fill('type'))
  const can = (k, e = env) => words.filter((x) => core.KINDS[k].can(x, e)).map((x) => x.w)
  eq([can('pic'), can('cloze'), can('dict', { voice: () => false }), can('word').length], [['harbour', 'drift'], ['canal', 'drift'], [], 6]) // ferries 变了形、narrow 出现两次，都不挖
  eq(core.KINDS.pic.can(words[2], { voice: () => true }), false, '不知道有没有图就当没有')
  eq(run(core.newGroup({ kind: 'new', words, on: { type: true } }), env).slice(6, 12).map((x) => x[1]), Array(6).fill('mean'), '没开的一种都不出')
})

test('每种题都能单独试一题，答对答错都不记进度', async (t) => {
  const { h, app } = await host(t, { voice: true })
  for (const k of Object.keys(core.KINDS).filter((k) => !core.KINDS[k].aloud)) for (const how of ['ok', 'no']) {
    assert.equal(await app.play('try', () => how, Infinity, k), true, k); assert.equal(app.S.page, 'modes')
  }
  eq([h.cards().size, h.writes.filter((p) => !p.startsWith('v:'))], [0, []])
})
test('各种题混着学一组：一个词都不漏，进度照记', async (t) => {
  const { h, app } = await host(t, { set: { on: ALL }, voice: true }), seen = new Set()
  await app.play('new', (q) => { seen.add(q.kind); return 'ok' })
  eq([h.cards().size, app.S.page], [6, 'summary']); assert.ok(['mean', 'pic', 'type'].every((k) => seen.has(k)) && seen.size >= 5, [...seen].join())
})

test('没答完不念：看图、看义、填空按 P 没声音；听写随时能再听', async (t) => {
  const { app, said } = await host(t, { voice: true })
  for (const k of ['pic', 'word', 'cloze', 'type']) {
    await app.begin('try', k); assert.equal(app.study.q.kind, k); app.study.say(); app.study.toggleAuto(); app.study.toggleAuto(); eq(said, [], `${k} 漏了答案`)
    const w = app.study.word().w; if (app.study.q.opts) app.study.pick(-1); else app.study.submit(true); eq(said, [w], `${k} 答完读一遍`); app.study.drop(); said.length = 0
  }
  await app.begin('try', 'dict'); const w = app.study.word().w; eq(said, [w]); app.study.say(); eq(said, [w, w])
})

test('看图选词答到一半图没了：换一种题，同一个词接着答', async (t) => {
  const { app } = await host(t, { set: { on: ALL }, voice: true }); await app.begin('drill', 'pic', [app.book().byId.get('en:harbour')])
  assert.equal(app.study.q.kind, 'pic'); app.P.dead.add(PICS.harbour); app.study.picLost(); eq([app.study.q.kind, app.study.q.id, app.study.q.phase], ['mean', 'en:harbour', 'ask'])
  app.study.pick(app.study.q.opts.findIndex((o) => o.id === 'en:harbour')); const q = app.study.q; app.study.picLost(); assert.equal(app.study.q, q, '答完了就不换')
})

test('单独练几个：错的练到对为止，进度、日期、词书一概不动', async (t) => {
  const { h, app, x } = await host(t); await app.play('new', (q) => (q.id === 'en:canal' && !app.study.g.wrong[q.id] ? 'no' : 'ok')); const cards = h.data.get('cards.jsonl'), db = h.vault.get(P), days = structuredClone(app.S.days)
  h.writes.length = 0; let n = 0; await app.play('drill', () => (n++ ? 'ok' : 'no'), Infinity, '', [x('canal'), x('ferry')])
  eq([h.data.get('cards.jsonl'), h.vault.get(P), app.S.days, app.S.page, app.study.last.kind, app.study.last.rows.map((r) => [r.w, r.wrong])], [cards, db, days, 'summary', 'drill', [['canal', 1], ['ferry', 0]]])
  assert.equal(n, 3); eq(h.writes.filter((p) => !/^(answers\/|v:)/.test(p)), []); const log = [...h.data].find(([k]) => k.startsWith('answers/'))[1].trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); eq(log.filter((l) => l.g === 'drill').map((l) => l.r), ['no', 'ok', 'ok'])
})
test('以前的设置没有看图选词这一项：按打开算；关过的照旧关着，别的开关不动', async (t) => {
  const a = await host(t, { set: { on: { audio: false, type: true } } }), b = await host(t, { set: { on: { audio: true, type: false, pic: false } } }); await sleep(5)
  eq([a.app.S.set.on, b.app.S.set.on], [{ audio: false, pic: true, type: true }, { audio: true, pic: false, type: false }])
})
