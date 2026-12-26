// 跟读：念哪一句、怎样算听出来、麦克风什么时候开和关、不影响进度。麦克风和识别都是假的。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, makeHost, sleep } from './fake-host.mjs'
const eq = assert.deepEqual, W = (w, ex, lang = 'en', ph = '') => ({ id: core.kid(lang, w), lang, w, art: '', m: core.parseMean('n. x'), ph, ex, extra: [] })
const LIST = [['canal', 'n. 运河', 'A boat on the canal sounded its horn. 运河上一条船鸣了笛。'], ['ferry', 'n. 渡船', ''], ['harbour', 'n. 港口', 'We walked to the harbour.']]

/** 假麦克风：level() 由测试来推；asks 是每次送去识别的请求。 */
async function host(t, { ready = true, on = { speak: true }, say = 'the canal', lang = 'en' } = {}) {
  const h = makeHost(); Object.assign(h, { asks2: [], open: 0, say, settings: { on: { audio: false, type: false, pic: false, ...on } } })
  h.navigator = { mediaDevices: { getUserMedia: async () => { throw new Error('测试里不该真的开麦克风') } } }
  h.window = { tangu: { asrLocalStatus: async () => ({ ready }), transcribeAudio: async (r) => { h.asks2.push(r); await sleep(h.slow || 1); if (h.asrFails) throw new Error('no'); return h.say } } }
  const app = await h.boot(); t.after(() => app.dispose())
  app.MIC.open = async (level) => { if (h.wait) await sleep(h.wait); if (h.deny) throw Object.assign(new Error('x'), { name: h.deny }); h.open++; h.level = level; let off = false; const cancel = () => { if (!off) { off = true; h.open-- } }; return { cancel, stop: async () => { cancel(); return { audioBase64: 'UklGRg==', url: 'blob:x', peak: h.peak ?? 0.4 } } } }
  await app.createBook({ name: '日常', lang, words: LIST.map(([w, mean, ex]) => ({ w, mean, ex })), extra: [] })
  return { h, app, q: () => app.study.q, x: (w) => app.book().byId.get(`${lang}:${w}`) }
}
const said = async (a) => { await a.app.speakGo(); await a.app.speakGo(); await sleep(15) } // 开始，念完

test('念的是带这个词的例句，混在里面的中文翻译去掉；没有例句的不出', () => {
  const p = (...a) => { const r = core.phraseOf(W(...a)); return r && [r.a, r.w, r.b] }
  eq(p('canal', 'A boat on the canal sounded. 运河上一条船鸣了笛。'), ['A boat on the ', 'canal', ' sounded.']); eq(p('canal', 'Canals freeze.'), ['', 'Canal', 's freeze.'])
  eq(p('橋', '橋を渡る。', 'ja'), ['', '橋', 'を渡る。']); eq([p('canal', ''), p('canal', '运河 canal 运河'), p('canal', `canal ${'very '.repeat(30)}long`)], [null, null, null])
})
test('听出来：词形变化、差一个字母、大小写都算；短词差一个字母不算', () => {
  const ok = (w, said, lang, ph) => core.heard(W(w, '', lang, ph), said)
  eq([ok('canal', 'A boat on the Canal sounded its horn.'), ok('canal', 'boats on canals'), ok('harbour', 'to the harbor'), ok('look after', 'They look after it.')], [true, true, true, true]); eq([ok('ice cream', 'I like ice creams'), ok('ice cream', 'a nice cream'), ok('look after', 'look at after')], [true, false, false])
  eq([ok('ship', 'a big sheep'), ok('ship', 'a big shop'), ok('canal', 'can all'), ok('canal', ''), ok('canal', undefined)], [false, false, false, false, false])
  eq([ok('橋', '橋を渡る。', 'ja', 'はし'), ok('橋', 'ハシを渡る', 'ja', 'はし'), ok('橋', '箸', 'ja', 'はし'), ok('운하', '운하를 건넜다', 'ko'), ok('橋', '', 'ja', '—')], [true, true, false, true, false])
})
test('录音打成 16 位单声道 WAV', () => {
  const b = Buffer.from(core.wav64(new Float32Array([0, 1, -1, 2]), 16000), 'base64')
  eq([b.toString('latin1', 0, 4), b.toString('latin1', 8, 16), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34), b.readUInt32LE(40), b.length], ['RIFF', 'WAVEfmt ', 1, 16000, 16, 8, 52]); eq([0, 1, 2, 3].map((i) => b.readInt16LE(44 + i * 2)), [0, 32767, -32768, 32767])
})

test('一组里插进跟读：不算答过，这个词照样再答一题；进度和没有跟读时一样', async (t) => {
  const a = await host(t), b = await host(t, { on: { speak: false } }), kinds = []
  const go = async (o) => { await o.app.begin('new'); for (let n = 0; n < 60 && o.app.study.g; n++) { const q = o.q(); if (o === a) kinds.push(`${q.id.slice(3)} ${q.kind}`); if (q.kind === 'speak') { o.h.say = o.app.study.word().w; await said(o); assert.equal(q.sp, 'ok') } else o.app.study.pick(q.opts.findIndex((k) => k.id === q.id)); o.app.study.go(); if (o.q()?.phase === 'card') o.app.study.advance() } await o.app.settled() }
  await go(a); await go(b); const cards = (o) => [...o.h.cards().values()].map(({ t: _, ...c }) => c).sort((p, q) => (p.id < q.id ? -1 : 1)); eq(cards(a), cards(b)); eq(cards(a).map((c) => c.reps), [1, 1, 1])
  eq(kinds, ['canal mean', 'ferry mean', 'harbour mean', 'canal speak', 'ferry mean', 'harbour speak', 'canal mean', 'harbour mean']); assert.equal(a.h.open, 0)
  const log = [...a.h.data].find(([k]) => k.startsWith('answers/'))[1].split('\n').filter(Boolean).map((l) => JSON.parse(l)); eq(log.filter((l) => l.k === 'speak').map((l) => l.r), ['said', 'said'])
})
test('没听出来、跳过，都不算错', async (t) => {
  const a = await host(t, { say: 'something else' }); await a.app.begin('new'); while (a.q().kind !== 'speak') { a.app.study.pick(a.q().opts.findIndex((k) => k.id === a.q().id)); a.app.study.go(); if (a.q().phase === 'card') a.app.study.advance() }
  const q = a.q(); await said(a); eq([q.sp, q.phase, a.app.mic.mine], ['miss', 'ask', 'blob:x']); await said(a); eq([q.sp, a.app.study.g.wrong], ['miss', {}])
  a.app.study.pass(); assert.notEqual(a.q(), q); eq([a.app.study.g.wrong, a.app.mic.mine, a.h.open], [{}, '', 0])
})
test('识别只走本机，带上语言', async (t) => {
  const a = await host(t); await a.app.begin('try', 'speak'); await said(a); eq(a.h.asks2, [{ audioBase64: 'UklGRg==', mime: 'audio/wav', backend: 'local', language: 'en' }]); eq([a.q().phase, a.h.cards().size], ['done', 0])
})
test('念完静下来自己停；一直没声音也会停', async (t) => {
  const a = await host(t), real = Date.now; let now = real(); t.after(() => { Date.now = real }); await a.app.begin('try', 'speak'); await a.app.speakGo(); Date.now = () => now
  const feed = async (v, ms) => { for (let i = 0; i < ms; i += 60) { now += 60; a.h.level(v) } await sleep(12) }
  await feed(0.004, 300); await feed(0.2, 1200); eq(a.q().sp, 'rec'); await feed(0.004, 600); eq(a.q().sp, 'rec', '停顿一下不算念完'); await feed(0.004, 600); eq([a.q().sp, a.h.asks2.length], ['ok', 1])
  Date.now = real; a.app.study.drop(); await a.app.begin('try', 'speak'); a.h.peak = 0.001; await a.app.speakGo(); now = real(); Date.now = () => now; await feed(0.001, 7000); eq([a.q().sp, a.h.asks2.length, a.h.open], ['noSound', 1, 0], '没有声音就不送去识别')
})
test('换题、离开、标成太简单、卸载：麦克风马上关；还在等权限的，等到了也不录', async (t) => {
  const toSpeak = async (a) => { await a.app.begin('new'); while (a.q().kind !== 'speak') { a.app.study.pick(a.q().opts.findIndex((k) => k.id === a.q().id)); a.app.study.go(); if (a.q().phase === 'card') a.app.study.advance() } }
  for (const leave of ['pass', 'drop', 'finish', 'easy', 'dispose']) {
    const a = await host(t); await toSpeak(a); await a.app.speakGo(); assert.equal(a.h.open, 1)
    if (leave === 'dispose') a.app.dispose(); else a.app.study[leave](leave === 'finish'); assert.equal(a.h.open, 0, leave)
  }
  const a = await host(t); a.h.wait = 20; await a.app.begin('drill', 'speak', [a.x('canal'), a.x('harbour')]); const p = a.app.speakGo(); await sleep(3); eq(a.q().sp, 'rec'); a.app.study.pass(); await p; eq([a.h.open, a.app.mic.take, a.q().sp], [0, null, undefined])
  a.h.wait = 0; a.h.slow = 20; await a.app.speakGo(); void a.app.speakGo(); await sleep(5); eq(a.q().sp, 'wait'); a.app.study.pass(); await sleep(30); assert.equal(a.app.study.g?.wrong['en:harbour'], undefined, '迟到的识别结果不认')
})
test('录着的时候撤销「太简单」、切到别的页：麦克风也马上关', async (t) => {
  const a = await host(t); await a.app.begin('new'); const id = a.q().id; a.app.study.easy(); while (a.q().kind !== 'speak') { a.app.study.pick(a.q().opts.findIndex((k) => k.id === a.q().id)); a.app.study.go(); if (a.q().phase === 'card') a.app.study.advance() }
  await a.app.speakGo(); assert.equal(a.h.open, 1); a.h.notes.map((n) => n.at(-1)?.action || n.action).find(Boolean).run(); eq([a.h.open, a.app.mic.take, a.q().id], [0, null, id])
  const b = await host(t); await b.app.begin('try', 'speak'); await b.app.speakGo(); b.app.S.page = 'books'; b.h.level(0.2); eq([b.h.open, b.app.mic.take], [0, null], '人已经不在答题页，下一次采样就停')
})
test('等权限等很久：从录上的那一刻开始算，不会当成一直没声音', async (t) => {
  const a = await host(t), real = Date.now; let now = real(); t.after(() => { Date.now = real }); await a.app.begin('try', 'speak'); a.h.wait = 10; Date.now = () => now; const p = a.app.speakGo(); now += 20000; await p; a.h.level(0.004); now += 60; a.h.level(0.2); await sleep(5); eq([a.q().sp, a.h.open], ['rec', 1]); a.app.study.drop()
})
test('没有权限、没有麦克风、识别出错：说清楚原因，都不算错', async (t) => {
  const a = await host(t); await a.app.begin('try', 'speak')
  for (const [name, sp] of [['NotAllowedError', 'noPerm'], ['NotFoundError', 'noMic'], ['AbortError', 'noRec']]) { a.h.deny = name; await a.app.speakGo(); eq([a.q().sp, a.q().phase], [sp, 'ask']) }
  a.h.deny = ''; a.h.asrFails = true; await said(a); eq([a.q().sp, a.q().phase], ['noAsr', 'ask'])
})
test('本机识别没下载、语言不支持：不出跟读', async (t) => {
  const a = await host(t, { ready: false }); assert.equal(await a.app.begin('try', 'speak'), false); await a.app.begin('new'); assert.equal(a.app.mic.ready, false); a.app.study.drop()
  const b = await host(t, { lang: 'fr' }); assert.equal(await b.app.begin('try', 'speak'), false); eq(core.KINDS.speak.can(W('canal', 'A boat on the canal.'), {}), false)
})
