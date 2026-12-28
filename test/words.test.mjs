// 单词模式：词单存取（引擎半）、工具和路由。界面在 test/ui.cjs，真模型在 test/live-words.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCore } from '../tools/build.mjs'
import { createLists, MAX_ADD } from '../tangu-plugins/vocab/list.mjs'
import plugin from '../tangu-plugins/vocab/index.mjs'
const eq = assert.deepEqual, at = (p) => new URL(`../${p}`, import.meta.url), text = (p) => readFileSync(at(p), 'utf8')
const fresh = () => { const dir = mkdtempSync(join(tmpdir(), 'vocab-list-')); return { dir, l: createLists(dir), file: (s) => join(dir, 'lists', `${s}.json`) } }
const row = (w, m = '意思') => [w, 'x', 'n.', m, `about ${w}`], code = (c) => (e) => e.message === c
const words = (l) => l.rows.map((r) => r.w)

test('引擎半用的 core.mjs 和 src/core.js 是同一份；模式声明合规矩', () => {
  assert.equal(text('tangu-plugins/vocab/core.mjs'), buildCore())
  const m = JSON.parse(text('tangu-plugins/vocab/tangu-plugin.json')), run = m.modes[0].run
  // 引擎半的版本号算进对话的指纹，一变，旧对话就只能看：引擎半有改动时才跟着 manifest.json 升，没改就留着旧号
  const num = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0)
  assert.ok(num(m.version) <= num(JSON.parse(text('manifest.json')).version), m.version)
  assert.ok(Buffer.byteLength(text(`tangu-plugins/vocab/${run.contract}`)) <= 8192)
  eq([run.approvalCeiling, run.entry, run.memory.write, run.tools.own], ['readonly', ['local'], 'none', ['word_list', 'word_card']])
  for (const k of ['write_file', 'run_shell', 'web_fetch']) assert.ok(!run.tools.host.includes(k))
})

test('加词：去重、去掉斜杠、没有意思的不要；再加一次是改', async () => {
  const { l } = fresh()
  eq(await l.edit('s', { name: '论文', language: 'EN-us', add: [['address', '/əˈdrɛs/', 'v.', '处理', 'x'], ['Address', '', 'v.', '处理（问题）', ''], ['', '', '', 'x', ''], ['robust', '', 'adj.', '', '']] }), { list: 's', words_in_list: 1, added: 1, replaced: 1, left_out_no_word_or_meaning: 2, order: '1 Address' })
  await l.edit('t', { language: 'en', add: [row('the quay'), row('the other day')] }); eq(words(l.read('t')), ['quay', 'the other day'])
  const x = l.read('s'); eq([x.name, x.lang, x.rev, x.rows], ['论文', 'en', 1, [{ id: 'en:address', w: 'Address', ph: '', pos: 'v.', m: '处理（问题）', ex: '' }]])
  eq(l.read('other'), null)
})
test('用户勾掉的、让去掉的，之后不会再加回来；点名要才回来', async () => {
  const { l } = fresh()
  await l.edit('s', { language: 'en', add: ['a1', 'b1', 'c1'].map((w) => row(w)) })
  await l.tick('s', { id: 'en:b1', on: false })
  eq(await l.edit('s', { remove: ['a1', 'zz'] }), { list: 's', words_in_list: 1, removed: 1, not_in_list: ['zz'], order: '1 b1 (unticked), 2 c1' })
  eq(await l.edit('s', { add: [row('a1'), row('b1', '新意思'), row('d1')] }), { list: 's', words_in_list: 2, added: 1, skipped_user_took_out: ['a1', 'b1'], order: '1 b1 (unticked), 2 c1, 3 d1' })
  eq(l.read('s').rows.find((r) => r.w === 'b1').off, true) // 改了意思，还是勾掉的
  eq((await l.edit('s', { bring_back: ['a1', 'b1'], add: [row('a1')] })).words_in_list, 4)
  eq(words(l.read('s')), ['b1', 'c1', 'd1', 'a1'])
})
test('回给模型的顺序和用户看到的一样，长词单只给头尾', async () => {
  const { l } = fresh(); let r
  for (let i = 0; i < 7; i++) r = await l.edit('s', { language: 'en', add: Array.from({ length: 10 }, (_, k) => row(`w${70 - i * 10 - k}`)) })
  const o = r.order.split(', '); eq([o.length, o[0], o[39], o[40], o[41], o[60]], [61, '1 w70', '40 w31', '…', '51 w20', '70 w1'])
})
test('一批词按字母排来的就打散，相邻的词不再挨着；按用处排的、零星几个不动', async () => {
  const { l } = fresh(), go = async (sid, lang, ws) => { await l.edit(sid, { language: lang, add: ws.map((w) => (Array.isArray(w) ? [w[0], w[1], 'v.', '意思', ''] : row(w))) }); return words(l.read(sid)) }
  const az = ['assume', 'baseline', 'capture', 'derive', 'empirical', 'induce', 'notably', 'prior', 'robust', 'salient'], few = az.slice(0, 5), own = ['robust', 'assume', 'prior', 'derive', 'notably', 'baseline', 'induce', 'capture', 'empirical']
  const r = await go('a', 'en', az), at = r.map((w) => az.indexOf(w)); eq([...at].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]); assert.ok(at.slice(1).every((x, i) => Math.abs(x - at[i]) > 1), r.join())
  eq([await go('b', 'en', few), await go('c', 'en', own)], [few, own])
  const fr = ['le billet', "l'addition", 'la carte', 'le départ', "l'entrée", 'la gare', 'le quai', 'la rue', 'la sortie', 'le vol'], ja = [['諦める', 'あきらめる'], ['預ける', 'あずける'], ['現れる', 'あらわれる'], ['祝う', 'いわう'], ['植える', 'うえる'], ['受け取る', 'うけとる'], ['埋める', 'うめる'], ['選ぶ', 'えらぶ']]
  assert.notDeepEqual(await go('d', 'fr', fr), fr); assert.notDeepEqual(await go('e', 'ja', ja), ja.map((x) => x[0])) // 冠词不算，日语看假名
  for (let n = 8; n <= MAX_ADD; n++) { const ws = Array.from({ length: n }, (_, i) => `w${String(i).padStart(2, '0')}x`); eq((await go(`n${n}`, 'en', ws)).sort(), ws) } // 不管一批几个，都不丢不重
  await l.edit('a', { add: ['x1', 'x2'].map((w) => row(w)) }); eq(words(l.read('a')).slice(0, 10), r) // 前面几批的位置不变
})
test('日语的读音不是假名就退回，报出是哪几个；词本身是假名的不用写', async () => {
  const { l } = fresh(), r = await l.edit('s', { language: 'ja', add: [['慣れる', 'naɾeɾɯ', 'v.', '习惯', ''], ['走る', 'はしる', 'v.', '跑', ''], ['コーヒー', '', 'n.', '咖啡', ''], ['増える', '', 'v.', '增加', '']] })
  eq(r.left_out_reading_must_be_kana, ['慣れる', '増える']); eq(words(l.read('s')), ['走る', 'コーヒー'])
  await assert.rejects(async () => l.look({ word: '慣れる', language: 'ja', reading: 'nareru', meaning: '习惯' }), code('kana'))
})
test('学过的词跳过并数出来；进度读不出来就说不知道，不当成都没学过', async () => {
  const { l, dir } = fresh(), cards = join(dir, 'cards.jsonl')
  writeFileSync(cards, `{"kind":"vocab-cards","v":1}\n{"id":"en:known","t":1,"s":3,"due":"2026-12-30","last":"2026-12-26"}\n{"id":"en:looked","t":1,"s":0}\n`)
  eq(await l.edit('s', { language: 'en', add: [row('known'), row('looked'), row('new1')] }), { list: 's', words_in_list: 2, added: 2, skipped_already_learned: ['known'], order: '1 looked, 2 new1' })
  eq(l.read('s').known, ['en:known'])
  eq((await l.edit('s', { include_learned: true, add: [row('known')] })).added, 1); eq(l.read('s').known, [])
  writeFileSync(cards, 'not a progress file\n')
  const r = await l.edit('s2', { language: 'en', add: [row('known')] }); eq(r.added, 1); assert.match(r.note, /Could not read/)
})
test('换语言要另起一份；另起一份就全换掉', async () => {
  const { l } = fresh()
  await assert.rejects(l.edit('s', { add: [row('a')] }), code('no_language')); await assert.rejects(l.edit('s', { language: 'xx' }), code('language'))
  await l.edit('s', { language: 'en', name: 'A', add: [row('a1')] }); await l.tick('s', { id: 'en:a1', on: false })
  await assert.rejects(l.edit('s', { language: 'ja', add: [['走る', 'はしる', 'v.', '跑', '']] }), code('other_language')); eq(words(l.read('s')), ['a1'])
  await l.edit('s', { start_over: true, language: 'ja', name: 'B', add: [['走る', 'はしる', 'v.', '跑', '']] })
  const x = l.read('s'); eq([x.name, x.lang, words(x), x.gone], ['B', 'ja', ['走る'], []])
  await assert.rejects(l.edit('s', { add: Array.from({ length: MAX_ADD + 1 }, (_, i) => row(`w${i}`)) }), code('many'))
})
test('文件坏了、版本更新、读不了：报错停下，原文件一个字不动', async () => {
  const { l, dir, file } = fresh(); mkdirSync(join(dir, 'lists'), { recursive: true })
  for (const [raw, c] of [['', 'damaged'], ['{"v":1}', 'damaged'], ['[]', 'damaged'], ['{"v":1,"name":"x","lang":"en","rev":1,"rows":[{"id":1}],"gone":[],"known":[]}', 'damaged'], ['{"v":2,"rows":[]}', 'newer']]) {
    writeFileSync(file('s'), raw)
    assert.throws(() => l.read('s'), code(c)); await assert.rejects(l.edit('s', { language: 'en', add: [row('a')] }), code(c)); await assert.rejects(l.tick('s', { id: 'en:a', on: true }), code(c))
    assert.equal(readFileSync(file('s'), 'utf8'), raw)
  }
  eq(readdirSync(join(dir, 'lists')), ['s.json'])
})
test('写不进去：报错，原来那份还在，不留临时文件', { skip: process.getuid?.() === 0 }, async () => {
  const { l, dir } = fresh(); await l.edit('s', { language: 'en', add: [row('a')] }); chmodSync(join(dir, 'lists'), 0o500)
  try { await assert.rejects(l.edit('s', { add: [row('b')] }), code('write')); eq(words(l.read('s')), ['a']); eq(readdirSync(join(dir, 'lists')), ['s.json']) } finally { chmodSync(join(dir, 'lists'), 0o700) }
})
test('同时来的改动排队，一个都不丢；会话编号不能带路径', async () => {
  const { l, dir } = fresh(); await l.edit('s', { language: 'en', add: [row('w0')] })
  await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? l.edit('s', { add: [row(`w${i}`)] }) : l.rename('s', { name: `n${i}` }))))
  eq([words(l.read('s')).length, l.read('s').rev], [11, 21])
  for (const s of ['../x', 'a/b', '', null, 'x'.repeat(200)]) assert.throws(() => l.read(s), code('session'))
  assert.ok(!existsSync(join(dir, 'x.json')))
})
test('词卡：查过的留一份，再查就换新的', async () => {
  const { l } = fresh(); eq(l.card('en:derelict'), null)
  await l.look({ word: 'derelict', language: 'en', reading: '/d/', part_of_speech: 'adj.', meaning: '破败的', example: 'x' }); await l.look({ word: 'derelict', language: 'en', meaning: '荒废的' })
  eq(l.card('en:derelict'), { id: 'en:derelict', w: 'derelict', ph: '', pos: '', m: '荒废的', ex: '', lang: 'en' })
  assert.throws(() => l.look({ word: 'x', language: 'en' }), code('args'))
})

/** 装进一个最小的引擎：拿到工具和路由。 */
function load(on = () => true) {
  const dir = mkdtempSync(join(tmpdir(), 'vocab-eng-')), routes = {}; let p
  plugin.activate({ paths: { dataDir: '/nope', bundleDataDir: dir }, sdk: { pluginStore: { isPluginEnabledSync: on } }, registerPlugin: (x) => { p = x }, registerScopedRoutes: (f) => f({ get: (r, h) => { routes[`GET ${r}`] = h }, post: (r, h) => { routes[`POST ${r}`] = h } }) })
  const call = (r, params, body) => new Promise((done) => { let s = 200; const res = { status(c) { s = c; return res }, json(b) { done([s, b]) } }; void routes[r]({ params, body }, res) })
  return { dir, tools: Object.fromEntries(p.toolProvider.tools().map((t) => [t.name, t])), call, p }
}
test('工具只在单词模式里出现；出错时说清楚，不抛', async () => {
  let on = true; const { tools, call } = load(() => on), host = { capabilities: { hostExec: true } }, { word_list: a, word_card: b } = tools
  eq([a, b].map((t) => [t.isEnabledFor(host, { modeFace: { plugin: 'vocab' } }), t.isEnabledFor(host, {}), t.isEnabledFor(host, { modeFace: { plugin: 'study' } }), t.isEnabledFor({ capabilities: {} }, { modeFace: { plugin: 'vocab' } })]), [[true, false, false, false], [true, false, false, false]])
  eq(JSON.parse(await a.execute({ language: 'en', add: [row('a')] }, { sessionId: 's' })), { list: 's', words_in_list: 1, added: 1, order: '1 a' })
  eq(JSON.parse(await b.execute({ word: 'b', language: 'en', meaning: 'x' }, { sessionId: 's' })).id, 'en:b')
  assert.match(await a.execute({ language: 'ja' }, { sessionId: 's' }), /^Error: This list is in another language/); assert.match(await a.execute(null, {}), /^Error: /); assert.match(await b.execute({}, {}), /^Error: /)
  eq((await call('GET /list/:sid', { sid: 's' }))[1].list.rows.length, 1); eq(await call('GET /list/:sid', { sid: 'none' }), [200, { list: null }]); eq(await call('GET /list/:sid', { sid: '../x' }), [409, { error: 'session' }])
  eq((await call('POST /list/:sid/tick', { sid: 's' }, { id: 'en:a', on: false }))[1].list.rows[0].off, true); eq(await call('POST /list/:sid/tick', { sid: 's' }, {}), [409, { error: 'args' }]); eq(await call('POST /list/:sid/rename', { sid: 'none' }, { name: 'x' }), [409, { error: 'args' }])
  eq((await call('POST /list/:sid/saved', { sid: 's' }, { path: 'p.db', root: '/v' }))[1].list.saved, { path: 'p.db', root: '/v' }); eq((await call('POST /word', {}, { id: 'en:b' }))[1].word.w, 'b'); eq(await call('POST /word', {}, { id: 'en:zz' }), [200, { word: null }])
  on = false; assert.match(await a.execute({ add: [row('c')] }, { sessionId: 's' }), /turned off/); eq(await call('GET /list/:sid', { sid: 's' }), [409, { error: 'disabled' }])
})

test('界面里用到的每条文案都有中英两份', () => {
  const src = readdirSync(at('src')).filter((f) => f.endsWith('.js')).map((f) => text(`src/${f}`)).join('\n'), TEXT = new Function(`${text('src/text.js').split('\n').filter((l) => !/^import /.test(l)).join('\n')};return TEXT`)()
  const used = [...new Set([...src.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]))]
  for (const l of ['zh', 'en']) eq(used.filter((k) => !(k in TEXT[l])), [], l)
  eq(Object.keys(TEXT.zh).filter((k) => !(k in TEXT.en)).concat(Object.keys(TEXT.en).filter((k) => !(k in TEXT.zh))), [])
})
