// 词书包：打包不带什么、收进来、新版只列新增的词、宿主认不认。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, makeHost, sleep } from './fake-host.mjs'
import { available, hostCheck } from './content-addon.mjs'
const eq = assert.deepEqual, P = 'Plugins/vocab/河边.db', PNG = (n) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...Array(30).fill(n)]), JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(30).fill(9)]), txt = (b) => new TextDecoder().decode(b)
const WORDS = [['canal', 'n. 运河'], ['ferry', 'n. 渡船'], ['harbour', 'n. 港口'], ['narrow', 'adj. 狭窄的'], ['drift', 'v. 漂流']]
async function author(t) { // 一本背过一组、带着三种图和一列笔记的词书
  const h = makeHost(), app = await h.boot(); t.after(() => app.dispose()); h.vault.set('Plugins/vocab/图/f.png', PNG(1))
  await app.createBook({ name: '河边', lang: 'en', words: WORDS.map(([w, mean], i) => ({ w, mean, ex: i ? '' : 'a canal boat', pic: { ferry: '图/f.png', harbour: 'https://a.b/h.png' }[w], own: { 0: '第一课', 1: `我的笔记 ${w}` } })), extra: [{ i: 0, name: '分组' }, { i: 1, name: '笔记' }] })
  const x = (w) => app.book().byId.get(`en:${w}`); await app.play('new'); await app.picOwn(x('canal'), { size: 34, arrayBuffer: async () => PNG(2).buffer }); h.data.set('pics/net/n.jpg', JPG); h.data.set('pics.jsonl', `${h.data.get('pics.jsonl')}\n${JSON.stringify({ id: 'en:narrow', t: Date.now() + 9, k: 'net', f: 'pics/net/n.jpg', u: 1 })}\n`); await app.loadPics()
  return { h, app, x }
}
const jsonIn = async (zip) => (await core.openPack(zip, 'a.zip')).pack
/** 商店把 content/ 里的文件放进这个智库。 */
const subscribe = async (h, zip, dir = 'Plugins/market-9') => { const C = await hostCheck(), r = await C.readContentPackage(Buffer.from(zip)); assert.ok(r.ok, JSON.stringify(r)); for (const f of r.files) h.vault.set(`${dir}/${f.rel}`, /\.json$/.test(f.rel) ? f.bytes.toString() : new Uint8Array(f.bytes)) }

test('打包：不带学习状态、下次复习、记错；自建列要点名才带；搜来的图和网址图不带', { skip: !available }, async (t) => {
  const { app } = await author(t), r = await app.makePack(app.book(), { name: '河边的词', cols: [] }), C = await hostCheck(), got = await C.readContentPackage(Buffer.from(r.zip))
  eq([got.ok, got.manifest.extends, got.manifest.apiVersion, got.manifest.content, got.manifest.main, C.contentIntent(got.manifest).kind], [true, { id: 'vocab' }, 2, { root: 'content' }, undefined, 'candidate']); assert.match(got.manifest.id, /^[a-z0-9][a-z0-9-]{0,63}$/)
  const f = got.files.find((x) => core.PACK_FILE.test(x.rel)), raw = f.bytes.toString(), d = JSON.parse(raw); eq([d.kind, d.v, d.lang, d.name, d.words.length, d.cols], ['forsion-vocab-book', 1, 'en', '河边的词', 5, undefined])
  for (const no of ['vocab-status', 'vocab-due', 'vocab-miss', '在学', '下次复习', '我的笔记', '第一课', 'https://a.b', app.S.cards.get('en:canal').due]) assert.ok(!raw.includes(no), no)
  eq([r.pics, r.left, got.files.length, d.words.map((x) => !!x.pic)], [2, 0, 3, [true, true, false, false, false]]); assert.ok(got.files.every((x) => /^[\x20-\x7e]+$/.test(x.rel)))
  const p = await jsonIn((await app.makePack(app.book(), { name: 'x', cols: ['分组', '状态'] })).zip); eq([p.cols, p.words[0].own], [['分组'], { 0: '第一课' }])
})
test('同一本再打一次：编号不变、版次变大、版本号往上走；换了名字也认得', { skip: !available }, async (t) => {
  const { h, app } = await author(t), a = await app.makePack(app.book(), { name: 'x', cols: [] }), db = h.db(P); h.vault.delete(P); h.put('Plugins/vocab/新名字.db', db); app.moved(P, 'Plugins/vocab/新名字.db', false); await app.load(); await app.settled(); await sleep(3)
  const b = await app.makePack(app.book(), { name: 'x', cols: [] }), [x, y] = [await jsonIn(a.zip), await jsonIn(b.zip)], C = await hostCheck(), ver = async (z) => (await C.readContentPackage(Buffer.from(z))).manifest.version
  assert.equal(x.uid, y.uid); assert.ok(y.rev > x.rev); eq([await ver(a.zip), await ver(b.zip)], ['1.0.0', '1.0.1'])
})
test('收进来：建成自己的一本，图拷到旁边，能背；退订后图还在', { skip: !available }, async (t) => {
  const { app: a } = await author(t), pack = await a.makePack(a.book(), { name: '河边', cols: ['分组'] }), h = makeHost(), app = await h.boot(); t.after(() => app.dispose()); await subscribe(h, pack.zip); await app.findPacks()
  eq([app.S.found.length, app.packState(app.S.found[0]).k, app.S.books.length], [1, 'add', 0]); const f = app.S.found[0]; await app.addPack(f.pack, app.fromVault(f.path)); await app.settled()
  const b = app.book(); eq([b.name, b.lang, b.words.length, b.words[0].extra, app.packState(f).k], ['河边', 'en', 5, [['分组', '第一课']], 'had']); eq(h.db(b.path).columns.filter((c) => c.id === core.COL.pic).length, 1); assert.ok(h.db(b.path).rows.every((r) => !r.cells[core.COL.status]))
  for (const k of [...h.vault.keys()]) if (k.startsWith('Plugins/market-9/')) h.vault.delete(k)
  const at = core.picPaths(b.words[0].pic.file, b.path).find((p) => h.vault.has(p)); eq([...h.vault.get(at)], [...PNG(2)]); eq(app.picFor(b.words[0]).from, 'book'); assert.ok(await app.play('new')); eq(h.cards().size, 5)
  const again = await h.boot(); t.after(() => again.dispose()); eq(again.S.packs[f.pack.uid].path, b.path)
})
test('作者出了新版：只列新增的词，用户点了才并；删掉的词不再冒出来，改过的释义不动', { skip: !available }, async (t) => {
  const { h: ah, app: a } = await author(t), one = await a.makePack(a.book(), { name: '河边', cols: ['分组'] }), h = makeHost(), app = await h.boot(); t.after(() => app.dispose()); await subscribe(h, one.zip); await app.findPacks(); let f = app.S.found[0]; await app.addPack(f.pack, app.fromVault(f.path)); await app.settled()
  const path = app.book().path; h.edit(path, (d) => { d.rows = d.rows.filter((r) => r.cells['vocab-word-en'] !== 'drift'); d.rows[0].cells['vocab-mean'] = '我改过的' }); await sleep(20)
  await a.addWord(a.book(), 'quay', 'n. 码头'); await a.addWord(a.book(), 'pier', 'n. 栈桥'); await sleep(20); await a.picOwn(a.book().byId.get('en:quay'), { size: 34, arrayBuffer: async () => PNG(5).buffer }); await subscribe(h, (await a.makePack(a.book(), { name: '河边', cols: ['分组'] })).zip, 'Plugins/market-9 (1.0.1)'); await app.findPacks()
  f = app.S.found[0]; eq([app.S.found.length, app.packState(f).k, app.packState(f).news.map((x) => x.w)], [1, 'news', ['quay', 'pier']]); eq(h.db(path).rows.length, 4)
  eq(await app.mergePack(f, true), { n: 2, left: 0 }); await app.settled(); const rows = h.db(path).rows; eq([rows.length, rows[0].cells['vocab-mean'], rows[4].cells['vocab-word-en'], app.packState(f).k], [6, '我改过的', 'quay', 'had'])
  assert.ok(h.vault.has(`Plugins/vocab/${rows[4].cells[core.COL.pic]}`)); assert.ok(ah)
  await a.addWord(a.book(), 'weir', 'n. 堰'); await sleep(20); await subscribe(h, (await a.makePack(a.book(), { name: '河边', cols: [] })).zip, 'Plugins/market-9 (1.0.2)'); await app.findPacks(); f = app.S.found[0]; eq(app.packState(f).news.map((x) => x.w), ['weir']); await app.mergePack(f, false); eq([app.packState(f).k, h.db(path).rows.length], ['had', 6])
})
test('导入页直接选 zip 或里面的 JSON；不是词书包的说清楚', { skip: !available }, async (t) => {
  const { app: a } = await author(t), zip = (await a.makePack(a.book(), { name: '河边', cols: [] })).zip, h = makeHost(), app = await h.boot(); t.after(() => app.dispose()); const file = (b, name) => ({ name, size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) })
  await app.impFile(file(zip, '河边.zip')); eq([app.I.name, app.I.pack.img.size, app.I.err], ['河边', 2, '']); await app.impSave(); await app.settled(); eq([app.S.page, app.book().words.length, app.picFor(app.book().words[0]).from], ['books', 5, 'book'])
  const C = await hostCheck(), json = (await C.readContentPackage(Buffer.from(zip))).files.find((x) => /json$/.test(x.rel)).bytes; await app.impFile(file(new Uint8Array(json), 'a.vocab.json')); eq([app.I.pack.pack.words.length, app.I.pack.img.size], [5, 0])
  for (const [b, name, re] of [['{"a":1}', 'a.json', /不是 Forsion 的词书包/], ['{"kind":"forsion-vocab-book","v":2}', 'a.json', /更新版本/], ['not json', 'a.json', /不是 Forsion/]]) { await app.impFile(file(new TextEncoder().encode(b), name)); assert.match(app.I.err, re); eq(app.I.pack, null) }
  await app.impFile(file(await core.makeZip([{ name: 'x.txt', data: 'hi' }]), 'x.zip')); assert.match(app.I.err, /不是 Forsion/)
})
test('别人写的包不当真：危险路径、网址图、超长、重复、多余的字段都去掉', () => {
  const ok = { kind: 'forsion-vocab-book', v: 1, uid: 'abc123', lang: 'en', name: '../../x', cols: ['分组', '状态', 'Status', '__proto__'], words: [{ w: 'a', pic: '../../../etc/a.png', own: { 分组: 1, 状态: '太简单' } }, { w: 'b', pic: 'https://evil.example/x.png' }, { w: 'A' }, { w: 'c', mean: 'x'.repeat(30000), pic: 'img/ok.png', status: 'easy' }, null, { w: 5 }] }
  const p = core.readPack(JSON.stringify(ok)); eq([p.name, p.cols, p.words.map((x) => [x.w, x.pic, x.own]), p.words[2].mean.length], ['.. x', ['分组', '状态 2', 'Status 2', '__proto__'], [['a', '', { 1: '太简单' }], ['b', '', {}], ['c', 'img/ok.png', {}]], 20000])
  for (const bad of [{ uid: '../x' }, { lang: 'xx' }, { lang: 'constructor' }, { words: {} }, { uid: undefined }]) assert.throws(() => core.readPack(JSON.stringify({ ...ok, ...bad })), { code: 'pack' }); assert.throws(() => core.readPack(JSON.stringify({ ...ok, v: 2 })), { code: 'pack_newer' })
})
test('记录读不出来：不打包、不收，原文件不动', async (t) => {
  const h = makeHost(); h.readFails = (p) => p === 'packs.json'; const app = await h.boot(); t.after(() => app.dispose()); await app.createBook({ name: 'x', lang: 'en', words: [{ w: 'a', mean: 'b' }], extra: [] })
  await assert.rejects(app.makePack(app.book(), { name: 'x', cols: [] }), { code: 'packs' }); await assert.rejects(app.addPack({ uid: 'abc123', name: 'y', lang: 'en', cols: [], words: [] }, async () => null), { code: 'packs' }); eq([h.vdata.has('packs.json'), app.S.books.length], [false, 1])
})
const PACK = (o = {}) => ({ kind: 'forsion-vocab-book', v: 1, uid: 'abc123', rev: 1, name: '港口', lang: 'en', words: [{ w: 'quay', mean: 'n. 码头', pic: 'img/a.png' }, { w: 'pier', mean: 'n. 栈桥' }], ...o })
const drop = (h, o, dir = 'Plugins/market-9', pic = PNG(1)) => { h.vault.set(`${dir}/${o.uid}.vocab.json`, JSON.stringify(o)); if (pic) h.vault.set(`${dir}/img/a.png`, pic) }
const take = async (t, o, pic) => { const h = makeHost(), app = await h.boot(); t.after(() => app.dispose()); drop(h, o, undefined, pic); await app.findPacks(); const f = app.S.found[0], left = await app.addPack(f.pack, app.fromVault(f.path)); await app.settled(); return { h, app, left, b: app.book() } }
test('packs.json 坏了、空了、是更新版本写的：不改名、不盖掉，也不当成没有记录', async (t) => {
  for (const raw of ['', '{"v":1,"packs":{"abc', '{"v":2,"packs":{}}']) {
    const h = makeHost(); h.vdata.set('packs.json', raw); const app = await h.boot(); t.after(() => app.dispose()); await app.createBook({ name: 'x', lang: 'en', words: [{ w: 'a', mean: 'b' }], extra: [] }); drop(h, PACK()); await app.findPacks()
    await assert.rejects(app.makePack(app.book(), { name: 'x', cols: [] }), { code: 'packs' }); await assert.rejects(app.addPack(app.S.found[0].pack, async () => null), { code: 'packs' }); app.moved('Plugins/vocab/x.db', 'Plugins/vocab/y.db', false); await sleep(20)
    eq([h.vdata.get('packs.json'), [...h.vdata.keys()].filter((k) => /broken/.test(k)), app.S.books.length], [raw, [], 1])
  }
})
test('上一版留下的 packs.json 照常用：编号不变，版次比记下的大；时钟往回拨也变大', async (t) => {
  const h = makeHost(), app = await h.boot(); await app.createBook({ name: 'x', lang: 'en', words: [{ w: 'a', mean: 'b' }], extra: [] }); app.dispose(); h.vdata.set('packs.json', JSON.stringify({ v: 1, packs: { olduid123: { made: 'Plugins/vocab/x.db', ver: '1.0.4' }, abc123: { path: 'Plugins/vocab/x.db', seen: ['en:quay'] } } }))
  const b = await h.boot(); t.after(() => b.dispose()); const one = await jsonIn((await b.makePack(b.book(), { name: 'x', cols: [] })).zip), rec = () => JSON.parse(h.vdata.get('packs.json')).packs; eq([one.uid, rec().olduid123.ver, rec().abc123.seen], ['olduid123', '1.0.5', ['en:quay']])
  const far = Date.now() + 9e9; h.vdata.set('packs.json', JSON.stringify({ v: 1, packs: { olduid123: { ...rec().olduid123, rev: far } } })); eq((await jsonIn((await b.makePack(b.book(), { name: 'x', cols: [] })).zip)).rev, far + 1)
})
test('两个窗口各记各的：见过的词取并集，版本不倒退，别的窗口马上看到', async (t) => {
  const { h, app } = await take(t, PACK()), two = await h.boot(); t.after(() => two.dispose()); eq(app.packState(app.S.found[0]).k, 'had'); app.S.packs = { abc123: { path: app.book().path, seen: ['en:quay', 'en:pier'] } }
  h.vdata.set('packs.json', JSON.stringify({ v: 1, packs: { abc123: { path: app.book().path, seen: ['en:quay', 'en:pier', 'en:weir'] }, zzz999: { made: 'q.db', ver: '1.0.10' } } }))
  drop(h, PACK({ rev: 2, words: [...PACK().words, { w: 'weir' }, { w: 'mole' }] })); await two.findPacks(); eq(two.packState(two.S.found[0]).news.map((x) => x.w), ['weir', 'mole']); await two.mergePack(two.S.found[0], false); await sleep(20)
  const p = JSON.parse(h.vdata.get('packs.json')).packs; eq([p.abc123.seen, p.zzz999.ver], [['en:quay', 'en:pier', 'en:weir', 'en:mole'], '1.0.10']); eq(app.S.packs, p); eq(core.joinPacks({ a: { seen: ['x'] }, b: { made: 'b' } }, { a: { seen: ['y'] } }), { a: { seen: ['x', 'y'] }, b: { made: 'b' } }); eq(core.joinPacks({ a: { ver: '1.0.10', rev: 9 } }, { a: { ver: '1.0.9', rev: 3, path: 'x' } }), { a: { ver: '1.0.10', rev: 9, path: 'x' } })
})
test('压缩炸弹、坏图、假图：算没带上，不收；文字太大、合计太大：说超过上限', async () => {
  const pack = (n) => ({ name: 'content/abc123.vocab.json', data: JSON.stringify(PACK({ words: Array.from({ length: n }, (_, i) => ({ w: `w${String.fromCharCode(97 + i)}`, pic: `img/${i}.gif` })) })) }), gif = (n) => `GIF89a${'x'.repeat(n)}`, img = (i, data) => ({ name: `content/img/${i}.gif`, data })
  const zip = await core.makeZip([pack(4), img(0, gif(50)), img(1, gif(11 * 1024 * 1024)), img(2, 'not a picture at all'), img(3, new TextEncoder().encode(gif(60)))]); zip[new TextDecoder('latin1').decode(zip).lastIndexOf('GIF89a') + 20] ^= 1
  eq([...(await core.openPack(zip, 'a.zip')).img.keys()], ['img/0.gif'])
  await assert.rejects(core.openPack(await core.makeZip([pack(6), ...Array.from({ length: 6 }, (_, i) => img(i, gif(9e6)))]), 'a.zip'), { code: 'pack_big' })
  const fat = JSON.stringify(PACK({ words: [{ w: 'a', mean: 'x'.repeat(11 * 1024 * 1024) }] })); await assert.rejects(core.openPack(await core.makeZip([{ name: 'a.vocab.json', data: fat }]), 'a.zip'), { code: 'pack_big' }); await assert.rejects(core.openPack(new TextEncoder().encode(fat), 'a.json'), { code: 'pack_big' }); assert.throws(() => core.readPack(fat), { code: 'pack_big' })
})
test('打出来的包不超过宿主的上限：太大的图不带、太长的格子截短，都报出来；文字超了不打', { skip: !available }, async (t) => {
  const { h, app } = await author(t), C = await hostCheck(), big = new Uint8Array(11 * 1024 * 1024); big.set(new TextEncoder().encode('GIF89a')); h.vault.set('Plugins/vocab/图/f.png', big); h.edit(P, (d) => { d.rows[2].cells['vocab-mean'] = `n. ${'长'.repeat(30000)}` }); await sleep(20)
  const r = await app.makePack(app.book(), { name: 'x', cols: [] }); eq([r.pics, r.left, r.cut, (await C.readContentPackage(Buffer.from(r.zip))).ok], [1, 1, 1, true])
  await assert.rejects(app.makePack(app.book(), { name: 'x', cols: Array(21).fill('分组') }), { code: 'pack_big' })
  h.edit(P, (d) => { for (let i = 0; i < 200; i++) d.rows.push({ id: `z${i}`, cells: { 'vocab-word-en': `z${'ab'.repeat(i + 1)}`, 'vocab-ex': '长'.repeat(19000) } }) }); await sleep(20); await assert.rejects(app.makePack(app.book(), { name: 'x', cols: [] }), { code: 'pack_big' })
})
test('自己建的列就叫「状态」也带得走，收到的人那边是普通文字，不算学习状态', { skip: !available }, async (t) => {
  const { h, app } = await author(t); h.edit(P, (d) => { d.columns.push({ id: 'x-mine', name: '状态', type: 'text' }); d.rows[0].cells['x-mine'] = '太简单' }); await sleep(20)
  const p = await jsonIn((await app.makePack(app.book(), { name: 'x', cols: ['状态'] })).zip); eq([p.cols, p.words[0].own], [['状态 2'], { 0: '太简单' }]); const { b, app: to } = await take(t, PACK({ cols: ['状态'], words: [{ w: 'a', own: { 状态: '太简单' } }] })); eq([b.words[0].extra, to.S.cards.size], [[['状态 2', '太简单']], 0])
})
test('并进来的图放在那本词书旁边；同名同样大小、内容不同的图不会认错', async (t) => {
  const { h, app, b } = await take(t, PACK()), to = 'Notes/深/港口.db', file = (w) => h.vault.get(core.picPaths(app.book().byId.get(w).pic.file, to).find((p) => h.vault.has(p))); h.vault.set(to, h.vault.get(b.path)); for (const [k, v] of [...h.vault]) if (k.startsWith('Plugins/vocab/pics-')) { h.vault.set(k.replace('Plugins/vocab', 'Notes/深'), v); h.vault.delete(k) }
  h.vault.delete(b.path); h.put(to, h.db(to)); await app.moved(b.path, to, false); await app.load(); await app.settled(); drop(h, PACK({ rev: 2, words: [...PACK().words, { w: 'weir', pic: 'img/a.png' }] }), undefined, PNG(7)); await app.findPacks(); eq(await app.mergePack(app.S.found[0], true), { n: 1, left: 0 }); await app.settled()
  assert.match(app.book().byId.get('en:weir').pic.file, /^pics-abc123\//); assert.ok([...h.vault.keys()].every((k) => !k.startsWith('Plugins/vocab/pics-'))); eq([[...file('en:quay')], [...file('en:weir')]], [[...PNG(1)], [...PNG(7)]])
})
test('没拷成的图报张数；记录写不进去就不建书；新词要全部落了盘才算并好', async (t) => {
  eq((await take(t, PACK(), null)).left, 1); const h = makeHost(); h.writeFails = (p) => p === 'packs.json'; const app = await h.boot(); t.after(() => app.dispose()); drop(h, PACK()); await app.findPacks(); await assert.rejects(app.addPack(app.S.found[0].pack, app.fromVault(app.S.found[0].path)), { code: 'packs' }); eq([app.S.books.length, [...h.vault.keys()].filter((k) => k.startsWith('Plugins/vocab/'))], [0, []])
  const db = core.newTable({ name: 'x', lang: 'en', words: [{ w: 'a' }, { w: 'b' }] }), map = core.bookMap(db); eq([core.hasWords(db, map, ['en:a', 'en:b']), core.hasWords(db, map, ['en:a', 'en:c'])], [true, false])
})
test('还在读的时候词书改了名：读完照新路径记', async (t) => {
  const { h, app, b } = await take(t, PACK()), to = 'Plugins/vocab/新.db', raw = h.vault.get(b.path); app.dispose(); h.ready = false; const two = await h.boot(false); t.after(() => two.dispose()); await sleep(20); eq(two.S.phase, 'loading'); h.vault.delete(b.path); two.moved(b.path, to, false); h.ready = true; h.put(to, raw); await two.settled(); await sleep(20)
  eq([two.S.packs.abc123.path, JSON.parse(h.vdata.get('packs.json')).packs.abc123.path, two.packState({ pack: core.readPack(JSON.stringify(PACK())) }).k], [to, to, 'had'])
})
test('找词书包：正在找时又多一个，会再找一遍；排在很后面的也找得到；读不出来的列出来', async (t) => {
  const h = makeHost(); for (let i = 0; i < 400; i++) h.vault.set(`a/${i}.vocab.json`, JSON.stringify(PACK({ uid: `uid${String(i).padStart(5, '0')}`, words: [{ w: 'a' }] }))); const app = await h.boot(); t.after(() => app.dispose()); await app.findPacks(); eq(app.S.found.length, 400)
  const p = app.findPacks(); drop(h, PACK({ uid: 'later1' })); h.vault.set('a/bad.vocab.json', '{'); h.vault.set('a/new.vocab.json', JSON.stringify(PACK({ v: 9 }))); void app.findPacks(); await p; eq([app.S.found.some((f) => f.pack.uid === 'later1'), app.S.unread.map((x) => [x.path, x.e.code])], [true, [['a/bad.vocab.json', 'pack'], ['a/new.vocab.json', 'pack_newer']]])
})
