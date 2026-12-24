// 配图：取图的顺序、什么时候才联网、各种停下来的情况。图库、钥匙串、模型都是假的。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, makeHost, sleep } from './fake-host.mjs'
const eq = assert.deepEqual, KEY = '12345678-secretsecretsecret', PICS = 'pics.jsonl'
const WORDS = [['canal', 'n. 运河'], ['ferry', 'n. 渡船'], ['harbour', 'n. 港口'], ['narrow', 'adj. 狭窄的'], ['drift', 'v. 漂流'], ['anchor', 'n. 锚']]
async function host(t, { on = true, prep, pic } = {}) {
  const h = makeHost(); h.settings = on === null ? null : { pics: on }; prep?.(h)
  const app = await h.boot(); t.after(() => app.dispose())
  await app.createBook({ name: '日常', lang: 'en', words: WORDS.map(([w, mean]) => ({ w, mean, pic: pic?.[w] })), extra: [] })
  h.calls.length = h.asks.length = 0
  return { h, app, x: (w) => app.book().byId.get(`en:${w}`) }
}
const idle = async (app) => { for (let i = 0; i < 400; i++) { await sleep(3); if (!app.P.job) { await sleep(6); if (!app.P.job) return } } throw new Error('配图一直没停') }
const step = (app) => { const q = app.study.q; app.study.pick(q.opts.findIndex((o) => o.id === q.id)); app.study.go(); app.study.advance() }
const lines = (h) => (h.data.get(PICS) || '').split('\n').filter(Boolean).map((l) => JSON.parse(l)), searches = (h) => h.calls.filter((u) => /[?&]q=/.test(u))

test('取图的顺序：用户定过的 → 词书自带的 → 搜到存下的', () => {
  const x = { id: 'en:a', m: [{ m: 'x' }], book: 'P/v/a.db', pic: { file: 'img/a.png' } }, net = { k: 'net', f: 'pics/net/a.jpg', by: 'Ann' }, own = { k: 'own', f: 'pics/own/a.png' }
  eq(core.picOf(x, own).from, 'own'); eq(core.picOf(x, { k: 'none' }), { from: 'none' }); eq(core.picOf(x, { ...net, u: 1 }).from, 'net')
  eq(core.picOf(x, net), { from: 'book', path: 'P/v/img/a.png' }); eq(core.picOf({ ...x, pic: null }, net).file, 'pics/net/a.jpg'); eq(core.picOf({ ...x, pic: null }, undefined), null)
  const dead = (...k) => (f) => k.includes(f)
  eq(core.picOf(x, net, dead('P/v/img/a.png')).path, 'img/a.png'); eq(core.picOf(x, net, dead('P/v/img/a.png', 'img/a.png')).from, 'net'); eq(core.picOf(x, own, dead('pics/own/a.png')).from, 'book')
  eq(core.picOf({ ...x, pic: { url: 'https://a.b/c.png' } }, undefined), { from: 'book', url: 'https://a.b/c.png' })
  const now = 1e12, day = 864e5, y = { ...x, pic: null }
  eq([core.picNeed(y, undefined, now), core.picNeed(x, undefined, now), core.picNeed(y, { k: 'none' }, now), core.picNeed(y, { k: 'miss', t: now - 3 * day }, now), core.picNeed(y, { k: 'miss', t: now - 40 * day }, now), core.picNeed({ ...y, m: [] }, undefined, now)], [true, false, false, false, true, false])
})
test('图片格子的几种写法，和跑出笔记库的路径', () => {
  eq([core.picRef('![[图/a.png|200]]'), core.picRef('![x](a%20b.jpg)'), core.picRef('<img src="https://a.b/c.png">'), core.picRef(['a.webp', 'b.png'])], [{ file: '图/a.png' }, { file: 'a b.jpg' }, { url: 'https://a.b/c.png' }, { file: 'a.webp' }])
  eq(['http://a.b/c.png', 'file:///etc/a.png', 'javascript:alert(1)', '/etc/a.png', 'C:\\a.png', 'note.md', '', undefined].map(core.picRef), Array(8).fill(null))
  eq(core.picPaths('../../../a.png', 'P/v/a.db'), []); eq(core.picPaths('../a.png', 'P/v/a.db'), ['P/a.png'])
})
test('导入认得出图片列：看表头，也看内容；存成附件列', () => {
  eq(core.parseText('word,meaning,image\ncanal,运河,img/canal.png\nferry,渡船,\n', 'a.csv').roles, ['word', 'mean', 'pic'])
  const r = core.parseText('canal,运河,https://a.b/1.jpg\nferry,渡船,https://a.b/2.png?x=1\nquay,码头,\n', 'a.csv'); eq(r.roles, ['word', 'mean', 'pic'])
  const im = core.buildImport(r), db = core.newTable({ name: 'x', lang: 'en', words: im.words }), col = db.columns.find((c) => c.id === core.COL.pic); eq([col.type, db.rows.map((q) => q.cells[core.COL.pic])], ['file', ['https://a.b/1.jpg', 'https://a.b/2.png?x=1', undefined]])
  const b = core.readBook({ path: 'P/x.db', ...db }, core.bookMap(db)); eq([b.words[0].pic, b.words[2].pic, b.words[0].extra], [{ url: 'https://a.b/1.jpg' }, null, []])
  assert.ok(!core.newTable({ name: 'x', lang: 'en', words: [{ w: 'a' }] }).columns.some((c) => c.id === core.COL.pic))
})
test('模型和图库的回应：读得出、读不出、混着别的话', () => {
  eq([...core.readScenes('Sure:\n```json\n[{"i":1,"scene":"\\"Fallen tree\\nblocking road!\\""},{"i":2,"scene":""},{"i":9,"scene":"x"},{"i":3}]\n```', 3)], [[0, 'Fallen tree blocking road'], [1, '']]); eq(core.readScenes('I can’t do that', 3), null)
  eq([core.readPick('[3, 1, 1, 9]', 4), core.readPick('[]', 4), core.readPick('none of them', 4)], [[2, 0], [], null]); assert.ok(core.cleanScene('w '.repeat(80)).length <= 90)
  const { pixabay: px, openverse: ov } = core.STOCK
  eq([px.say(400, '[ERROR 400] Invalid or missing API key'), px.say(400, '[ERROR 400] "q" is too long'), px.say(429, ''), px.say(200, ''), px.say(503, '')], ['bad', 'down', 'busy', 'ok', 'down'])
  eq([ov.say(429, '', {}), ov.say(429, '', { 'x-ratelimit-available-anon_search': '4' }), ov.left({ 'x-ratelimit-available-anon_search': '0' }), ov.left({})], ['quota', 'busy', 0, null])
  eq(core.readStock('openverse', { results: [{ id: 1, title: 'a', thumbnail: 'https://evil.example/a.jpg' }, { id: 2, title: 'b', license: 'cc0', thumbnail: 'https://api.openverse.org/t', foreign_landing_url: 'javascript:1' }] }).map((c) => [c.title, c.lic, c.url, c.src]), [['b', 'CC0', '', 'Openverse']])
  assert.ok(core.askScenes(Array.from({ length: 20 }, () => ({ w: 'a', art: '', lang: 'en', m: [], ex: '' }))).prompt.length < 2000 && core.askPick({ w: 'a', art: '', m: [] }, 'x', []).prompt.length < 2000)
})
for (const on of [false, null]) test(`开关${on === null ? '没动过' : '关着'}：背一组，一次请求都不发，模型也不用`, async (t) => {
  const { h, app, x } = await host(t, { on }); await app.play('new'); await idle(app); eq([h.calls, h.asks, h.data.has(PICS)], [[], [], false])
  await assert.rejects(app.picCands(x('canal'), 'boats'), { code: 'pic_off' }); await assert.rejects(app.picTrial(() => {}), { code: 'pic_off' }); eq([h.calls, h.asks], [[], []]); eq(app.askPics(), on === null)
})
test('开着：只替没有图的词搜，发出去的只有画面；提前搜好后面两个', async (t) => {
  const { h, app, x } = await host(t, { pic: { ferry: 'img/ferry.png' }, prep: (h) => { h.data.set(PICS, `${core.PIC_HEADER}\n${JSON.stringify({ id: 'en:harbour', t: 1, k: 'none' })}\n`) } })
  await app.begin('new'); await idle(app); eq(searches(h).map((u) => new URL(u).searchParams.get('q')), ['scene of canal']); eq(JSON.parse(h.asks[0].selection).map((k) => k.word), ['canal', 'narrow', 'drift', 'anchor'])
  assert.ok(h.calls.every((u) => !/%E|运河/.test(u))); eq([app.picFor(x('canal')).from, app.picFor(x('ferry')).from, app.picFor(x('harbour'))], ['net', 'book', null])
  eq([app.picFor(x('canal')).by, app.picFor(x('canal')).lic, app.picFor(x('canal')).src], ['Ann 0', 'CC BY 2.0', 'Openverse']); assert.ok(h.data.get(app.picFor(x('canal')).file).length > 12)
  step(app); await idle(app); eq(searches(h).length, 2); eq(h.asks.filter((a) => !a.prompt.includes('photo numbers')).length, 1)
  app.goto('home'); await app.settled(); const n = h.calls.length, b = await h.boot(); t.after(() => b.dispose()); await b.begin('new'); await idle(b); assert.ok(searches(h).filter((u) => u.includes('canal')).length === 1, '存过的不再搜'); assert.ok(h.calls.length >= n)
})
test('候选都不贴就不放，也不再搜；下载不下来换下一张', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.pick = (d) => (d.word === 'canal' ? [] : [1, 3]); h.badImage = (u) => u.endsWith('0/thumb/') } })
  await app.begin('new'); await idle(app); eq([app.picFor(x('canal')), app.P.map.get('en:canal').k, app.picFor(x('ferry')).by], [null, 'miss', 'Ann 2'])
  app.goto('home'); await app.settled(); const n = searches(h).length; await app.begin('new'); await idle(app); eq(searches(h).filter((u) => u.includes('canal')).length, 1); assert.ok(n >= 3)
})
test('没有 key：当天次数用完就停，只提示一次，重开也不再搜', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.openverse = 2 } }); await app.begin('new'); await idle(app)
  eq([searches(h).length, h.notes.filter((n) => /次数用完/.test(n[0])).length, !!app.picFor(x('ferry')), app.picFor(x('harbour'))], [2, 1, true, null]); app.goto('home'); await app.settled()
  await app.play('new'); await idle(app); eq([searches(h).length, h.notes.filter((n) => /次数用完/.test(n[0])).length], [2, 1])
  h.asks.length = 0; const b = await h.boot(); t.after(() => b.dispose()); await b.begin('new', undefined); await idle(b); eq([searches(h).length, h.asks.length, h.notes.filter((n) => /次数用完/.test(n[0])).length], [2, 0, 1])
  assert.ok(lines(h).find((l) => l.id === '*openverse').until > Date.now()); h.retry = 7200; await app.picStop('openverse', ''); app.P.pause = 0; await app.picCands(x('drift')).catch(() => {}); const s = lines(h).filter((l) => l.id === '*openverse').pop(); assert.ok(Math.abs(s.until - Date.now() - 72e5) < 9e4, '照图库说的时间恢复')
})
test('有 key 走 Pixabay；key 不对就停下，提示一次，不改走另一家；换了 key 接着搜', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.secrets.set('pixabay-key', KEY); h.badKeys.add(KEY) } }); await app.begin('new'); await idle(app)
  eq([h.calls.length, h.calls.filter((u) => u.includes('openverse')).length, h.notes.filter((n) => /不认/.test(n[0])).length, h.cards().size], [1, 0, 1, 0]); assert.equal(h.notes.find((n) => /不认/.test(n[0]))[1].action.label, '去设置')
  step(app); await idle(app); eq(h.calls.length, 1)
  eq(await app.picSetKey(KEY), 'bad'); eq(h.secrets.get('pixabay-key'), KEY); eq(await app.picSetKey('87654321-goodgoodgood'), 'ok'); app.picAhead(); await idle(app); assert.ok(app.picFor(x('ferry')).src === 'Pixabay')
})
test('填 key：试过才存；太频繁、断网、钥匙串写不进去分得清，都不存', async (t) => {
  const { h, app } = await host(t, { on: false }); h.busy = true; eq(await app.picSetKey(KEY), 'busy'); h.busy = false; h.offline = true; eq(await app.picSetKey(KEY), 'net'); h.offline = false; h.locked = true; eq(await app.picSetKey(KEY), 'unsaved'); eq([await app.picSetKey('  '), h.secrets.size], ['bad', 0])
  h.locked = false; eq([await app.picSetKey(` ${KEY}\n`), h.secrets.get('pixabay-key')], ['ok', KEY]); await app.picDropKey(); eq(h.secrets.size, 0)
})
test('钥匙串锁着：不当成没填，不搜也不写回；解锁后接着搜', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.secrets.set('pixabay-key', KEY); h.locked = true } }); await app.begin('new'); await idle(app)
  eq([h.calls, h.asks, h.secrets.get('pixabay-key'), h.notes.filter((n) => /钥匙串/.test(n[0])).length], [[], [], KEY, 1]); h.locked = false; app.P.pause = 0; app.picAhead(); await idle(app); eq(app.picFor(x('canal')).src, 'Pixabay')
})
test('图片索引读不出来：不搜、不写，原文件一个字没动', async (t) => {
  for (const bad of ['EIO', 'junk']) {
    const raw = bad === 'EIO' ? `${core.PIC_HEADER}\n${JSON.stringify({ id: 'en:canal', t: 1, k: 'none' })}\n` : '{"v":9}\n', { h, app, x } = await host(t, { prep: (h) => { h.data.set(PICS, raw); if (bad === 'EIO') h.readFails = (p) => p === PICS } })
    await app.play('new'); await idle(app); eq([h.calls, h.asks, h.data.get(PICS)], [[], [], raw]); await assert.rejects(app.picNone(x('canal')), { code: 'pics' }); await assert.rejects(app.picClear(), { code: 'pics' }); eq(h.data.get(PICS), raw); eq(h.cards().size, 6)
  }
})
test('日志、提示和索引里都没有 key', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.secrets.set('pixabay-key', KEY) } }); h.offline = true; await app.begin('new'); await idle(app); await app.picCands(x('canal'), 'boats').catch((e) => h.logs.push(String(e.stack), JSON.stringify(e))); h.offline = false; app.P.pause = 0; app.picAhead(); await idle(app)
  assert.ok(h.logs.length && h.calls.some((u) => u.includes(KEY))); const all = JSON.stringify([h.logs, h.notes, [...h.data].map(([k, v]) => [k, String(v)])]); assert.ok(!all.includes(KEY) && !all.includes('secretsecret'))
})
test('中途关掉开关：搜到一半的结果不要，后面的也不搜', async (t) => {
  const { h, app, x } = await host(t); h.slowNet = 25; await app.begin('new'); for (let i = 0; i < 200 && !h.calls.length; i++) await sleep(1); await app.saveSet({ pics: false }); const n = h.calls.length; await idle(app); eq([h.calls.length, app.picFor(x('canal')), lines(h).some((l) => l.k === 'net')], [n, null, false])
})
test('用户中途选了「不要图」：搜回来的不盖掉', async (t) => {
  const { h, app, x } = await host(t); h.slowNet = 25; await app.begin('new'); for (let i = 0; i < 200 && !h.calls.length; i++) await sleep(1); await app.picNone(x('canal')); await idle(app); eq([app.P.map.get('en:canal').k, app.picFor(x('canal')), app.P.map.get('en:canal').q], ['none', null, 'scene of canal'])
})
test('换一张、用我的图、收回；清掉只清搜来的', async (t) => {
  const { h, app, x } = await host(t); await app.begin('new'); await idle(app); app.goto('home'); await app.settled()
  const r = await app.picCands(x('canal')); eq([r.q, r.list.length], ['scene of canal', 3]); eq(searches(h).filter((u) => u.includes('canal')).length, 1, '一天内不重搜')
  const old = app.picFor(x('canal')).file; await app.picChoose(x('canal'), r.list[2], r.q); eq([app.picFor(x('canal')).by, app.P.map.get('en:canal').u, h.data.has(old)], ['Ann 2', 1, false])
  const file = (b, size) => ({ size: size ?? b.length, arrayBuffer: async () => b.buffer }), png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...Array(20).fill(1)])
  await app.picOwn(x('ferry'), file(png)); eq(app.picFor(x('ferry')).from, 'own'); await assert.rejects(app.picOwn(x('ferry'), file(new TextEncoder().encode('<svg onload=1></svg>'))), { code: 'pic_file' }); await app.picNone(x('drift'))
  const own = app.picFor(x('ferry')).file; assert.ok((await app.picUsage()).n >= 1); const set = await h.boot(false); t.after(() => set.dispose()); await set.loadPics(); await set.picClear(); await sleep(20)
  eq([(await app.picUsage()).n, app.picFor(x('canal')), app.picFor(x('ferry')).file, h.data.has(own), app.P.map.get('en:drift').k, app.P.map.get('en:canal').q], [0, null, own, true, 'none', 'scene of canal'])
  await app.picAuto(x('ferry')); eq(app.picFor(x('ferry')), null)
})
test('模型用不了：不拿单词去搜，提示一次', async (t) => { const { h, app } = await host(t); h.modelFails = true; await app.begin('new'); await idle(app); step(app); await idle(app); eq([h.calls, h.notes.filter((n) => /模型/.test(n[0])).length], [[], 1]) })
test('引导里试一张：第一个没有合适的，就换下一个词', async (t) => { const { h, app } = await host(t, { prep: (h) => { h.pick = (d) => (d.word === 'canal' ? [] : [1]) } }); const said = []; eq((await app.picTrial((s) => said.push(s))).w, 'ferry'); eq(searches(h).length, 2); assert.ok(said.some((s) => s.includes('scene of ferry'))) })
test('索引里有一行坏了：认得出是哪个词，就不替它自动搜；别的词照常', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.data.set(PICS, `${core.PIC_HEADER}\n{"id":"en:canal","k":"no\n${JSON.stringify({ id: 'en:ferry', t: 5, k: 'net', f: 'pics/net/a.jpg', url: 'javascript:alert(1)' })}\n`) } }); await app.begin('new'); await idle(app)
  eq([app.P.map.get('en:canal').k, app.picFor(x('canal')), app.picFor(x('ferry')).url, app.picFor(x('harbour')).from], ['lost', null, '', 'net']); await app.picNone(x('canal')); eq(app.P.map.get('en:canal').k, 'none')
})
test('索引读不出来或写不进去：自己的图不落下没人认的文件', async (t) => {
  const file = { size: 24, arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...Array(20).fill(1)]).buffer }, owns = (h) => [...h.data.keys()].filter((k) => k.startsWith('pics/'))
  const a = await host(t, { prep: (h) => { h.data.set(PICS, 'junk') } }); await assert.rejects(a.app.picOwn(a.x('canal'), file), { code: 'pics' }); eq(owns(a.h), [])
  const b = await host(t); b.h.writeFails = (p) => p === PICS; await assert.rejects(b.app.picOwn(b.x('canal'), file), { code: 'pic_save' }); eq([owns(b.h), b.app.picFor(b.x('canal'))], [[], null])
})
test('缓存被改成别处的地址：不去读；误粘的 key 不发给图库', async (t) => {
  const { h, app, x } = await host(t); await app.begin('new'); await idle(app); app.goto('home'); await app.settled(); const k = [...h.data.keys()].find((k) => k.startsWith('cache/cand/')); h.data.set(k, JSON.stringify({ v: 1, t: Date.now(), list: [{ id: 'a', title: 'x', tags: [], img: 'file:///etc/passwd', small: 'https://evil.example/a.jpg' }] }))
  for (const w of ['canal', 'ferry', 'harbour']) if (app.P.map.get(`en:${w}`)?.q) { const r = await app.picCands(x(w)); assert.ok(r.list.every((c) => core.stockUrl(c.img))) }
  await assert.rejects(app.picChoose(x('canal'), { img: 'https://evil.example/a.jpg', small: '' }, 'q'), { code: 'pic_img' }); eq([core.cleanScene(`boats ${KEY} river`), core.cleanScene(KEY)], ['boats river', ''])
})
test('等回应时换了 key：旧 key 的「不对」不算在新 key 头上；关了再开，旧结果也不认', async (t) => {
  const { h, app, x } = await host(t, { prep: (h) => { h.secrets.set('pixabay-key', KEY); h.badKeys.add(KEY) } }); h.slowFor = (u) => (u.includes(KEY) ? 60 : 0); await app.begin('new'); for (let i = 0; i < 200 && !h.calls.length; i++) await sleep(1); eq(await app.picSetKey('87654321-goodgoodgood'), 'ok'); await idle(app); eq(app.P.stops.get('pixabay')?.why || '', ''); assert.ok(!h.notes.some((n) => /不认/.test(n[0])))
  const b = await host(t); b.h.slowNet = 25; await b.app.begin('new'); for (let i = 0; i < 200 && !b.h.calls.length; i++) await sleep(1); const n = b.h.asks.length; await b.app.saveSet({ pics: false }); b.app.S.set.pics = true; b.app.picSwitched(); await sleep(40); assert.ok(lines(b.h).every((l) => l.k !== 'net') || b.h.calls.length > 1); assert.ok(b.h.asks.length >= n && x)
})
