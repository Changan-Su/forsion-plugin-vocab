// ── 词书包：打成一个 zip 给别人，收进别人给的 ──
// 每个智库一份 packs.json，按包的编号记：made / ver 自己打过的那本和版本，path / seen 加进来的那本和当时见过的词。
/** S.found：智库里找到的词书包，同一个编号只留最新的一版。null = 还没找过。 */
/** 只写这次改的几项，和盘上的合在一起；写成了，这个窗口也换成合好的，再告诉别的窗口。 */
async function savePacks(patch) {
  const home = S.home, all = await writeSmall(PACKS, 'packs', { packs: patch }, home, core.joinPacks); if (!all) throw core.fail('packs')
  if (S.home === home) S.packs = all; bus?.postMessage('packs')
}
/** 别的窗口可能刚记过：动手之前重读一遍。 */
async function readPacks() { await writing; const home = S.home, r = await readSmall(PACKS, true); if (S.home === home && root() === home) { S.readable.packs = r.ok; if (r.ok) S.packs = r.data?.packs || {} } }
const packIn = (uid) => { const e = S.packs[uid]; return e?.path ? { e, book: book(e.path) } : null }
/** add 没加过；lost 加过，那本找不到了；news 有新词；had 都有了。 */
function packState({ pack }) {
  const had = packIn(pack.uid); if (!had) return { k: 'add' }
  if (!had.book) return { k: 'lost' }
  const news = core.packNews(pack, had.e.seen || [], had.book.byId); return news.length ? { k: 'news', news, ...had } : { k: 'had', ...had }
}
let finding = null, findAgain = false
/** 正在找的时候又有变动，找完再找一遍。 */
function findPacks() {
  if (!ctx.app.listFiles) return
  if (finding) { findAgain = true; return finding }
  return (finding = scanPacks().catch((e) => console.error('[vocab] 找词书包', e?.message)).then(() => { finding = null; if (findAgain && !S.gone) { findAgain = false; return findPacks() } }))
}
async function scanPacks() {
  const home = S.home, off = () => S.gone || root() !== home, by = new Map(), unread = []
  for (const path of (await ctx.app.listFiles()).filter((p) => core.PACK_FILE.test(p))) {
    if (off()) return
    let pack; try { const raw = await ctx.app.readFile(path); if (raw === null) continue; pack = core.readPack(raw) } catch (e) { unread.push({ path, e }); continue }
    if (!(by.get(pack.uid)?.pack.rev >= pack.rev)) by.set(pack.uid, { path, pack })
  }
  if (off()) return
  S.found = [...by.values()].sort((a, b) => a.pack.name.localeCompare(b.pack.name)); S.unread = unread; redraw()
}

// ── 打包 ──
/** 哪些词的图能带走：用户自己放的，和词书里自带的文件。搜来的不带（各家许可不同），写成网址的带不走。 */
function packPics(b) {
  const list = []; let web = 0
  for (const x of b.words) {
    const e = P.map.get(x.id); if (e?.k === 'none') continue
    if (e?.k === 'own' && !isDead(e.f)) list.push({ id: x.id, read: () => ctx.storage.readBytes(e.f), key: e.f })
    else if (x.pic?.file) list.push({ id: x.id, read: async () => { for (const p of core.picPaths(x.pic.file, x.book)) { const got = await ctx.app.readBytes?.(p); if (got) return got } return null }, key: `${x.book}|${x.pic.file}` })
    else if (x.pic?.url) web++
  }
  return { list, web }
}
/** 返回 { zip, file, pics, left, cut }，left = 有几张图没带上，cut = 有几格太长没带全。 */
async function makePack(b, { name, cols }) {
  if (P.ok === false) throw core.fail('pics')
  await readPacks(); if (!S.readable.packs) throw core.fail('packs')
  const enc = new TextEncoder(), M = core.PACK_MAX; if (b.words.length > M.words || cols.length > M.cols) throw core.fail('pack_big')
  const mine = Object.entries(S.packs).find(([, e]) => e.made === b.path), uid = mine?.[0] || `${core.hash(`${b.path}|${Date.now()}`)}${core.rid(Math.random)}`.slice(0, 20), version = core.nextVer(mine?.[1].ver), rev = Math.max((mine?.[1].rev || 0) + 1, Date.now()), nm = core.fileName(name) || b.name
  if (!mine) await savePacks({ [uid]: { made: b.path } }) // 先把编号记下：别的窗口这时也打这本，用的是同一个
  const { list } = packPics(b), pics = new Map(), files = new Map(), done = new Map(), text = (p) => core.toPack(b, { uid, rev, name: nm, cols, pics: p }), size = (s) => enc.encode(s).length, bare = size(text(new Map()).text); if (bare > M.file) throw core.fail('pack_big')
  let room = M.total - 65536 - bare - list.length * 90, left = 0 // 文字和清单先占地方，剩下的给图；90 = 一个词写上图名多出来的字节，往多里算
  for (const p of list) {
    if (!done.has(p.key)) {
      let at = ''; const raw = await p.read().catch(() => null), kind = core.picKind(raw)
      if (kind) { const g = await picFit(raw, kind, 1000, 3e5).catch(() => null); if (g && g.kind !== 'avif' && g.bytes.length <= M.file) { const f = `img/${core.picName(g.bytes)}.${g.kind}`; if (files.has(f)) at = f; else if (files.size < M.files && g.bytes.length <= room) { files.set(f, g.bytes); room -= g.bytes.length; at = f } } }
      done.set(p.key, at)
    }
    if (done.get(p.key)) pics.set(p.id, done.get(p.key)); else left++
  }
  const { text: body, cut } = text(pics); if (size(body) > M.file) throw core.fail('pack_big')
  const zip = await core.makeZip([{ name: 'manifest.json', data: core.packManifest({ uid, name: nm, version, n: b.words.length }) }, { name: `content/${uid}.vocab.json`, data: body }, ...[...files].map(([k, v]) => ({ name: `content/${k}`, data: v }))])
  await savePacks({ [uid]: { made: b.path, ver: version, rev } })
  return { zip, file: `${nm}.zip`, pics: pics.size, left, cut }
}

// ── 收进来 ──
const dirOf = (path) => path.replace(/[^/]*$/, '')
/** 图拷到词书旁边：包所在的文件夹会随退订一起进回收站。名字按内容取，拷过的不重拷。返回 { to: 包里的图 → 相对词书的路径, left: 没拷成的张数 }。 */
async function takePics(pack, words, readImg, home, dir) {
  const to = new Map(); let left = 0
  for (const k of new Set(words.map((x) => x.pic).filter(Boolean))) {
    const b = await readImg(k).catch(() => null), kind = core.picKind(b); if (!kind || b.length > core.PACK_MAX.file) { left++; continue }
    const f = `pics-${pack.uid}/${core.picName(b)}.${kind}`, at = `${dir}${f}`
    if (root() !== home) throw core.fail('vault')
    try { if ((await ctx.app.readBytes(at))?.length !== b.length) await ctx.app.writeBytes(at, b); to.set(k, f) } catch { throw core.fail('write') }
  }
  return { to, left }
}
const fromVault = (path) => (k) => ctx.app.readBytes(`${dirOf(path)}${k}`)
/** 建成自己的一本普通词书。返回没拷成的图有几张。 */
async function addPack(pack, readImg) {
  if (!S.readable.packs) throw core.fail('packs')
  await savePacks({ [pack.uid]: {} }) // 先确认记录写得进去，免得书建好了却没记下
  const home = S.home, { to, left } = await takePics(pack, pack.words, readImg, home, `${ctx.app.workFolder()}/`)
  const path = await createBook({ name: pack.name, lang: pack.lang, words: pack.words.map((x) => ({ ...x, pic: to.get(x.pic) || '' })), extra: pack.cols.map((name, i) => ({ i, name })) })
  const e = { [pack.uid]: { path, seen: pack.words.map((x) => x.id) } }; S.packs = core.joinPacks(S.packs, e); await savePacks(e); redraw(); return left
}
/** 作者后来加的词：并进去，或者记成看过了、不再问。书里已有的行一格不动。返回 { n, left }。 */
async function mergePack({ pack, path }, yes) {
  await readPacks(); if (!S.readable.packs) throw core.fail('packs')
  const { news, book: b } = packState({ pack }), home = S.home; if (!news) return { n: 0, left: 0 }
  let left = 0
  if (yes) {
    const got = await takePics(pack, news, fromVault(path), home, dirOf(b.path)), ids = news.map((x) => x.id); left = got.left
    const rows = news.map((x) => ({ ...x, row: core.rid(Math.random), pic: got.to.get(x.pic) || '' })), cols = pack.cols.map((name) => ({ name, id: `x-${core.rid(Math.random)}` })), ui = uiLang()
    await navigator.locks.request(LOCK, async () => {
      if (root() !== home) throw core.fail('vault')
      // 回调只看给它的表：落盘时宿主可能在新内容上重放一遍
      if (!ctx.databases.mutate(b.path, (d) => core.addRows(d, b.map, rows, cols, ui)) && !ids.every((id) => book(b.path)?.byId.has(id))) throw core.fail('write')
      if (!(await wordsOnDisk(b, ids, home))) throw core.fail('write')
    })
  }
  await savePacks({ [pack.uid]: { seen: pack.words.map((x) => x.id) } }); redraw(); return { n: news.length, left }
}
async function wordsOnDisk(b, ids, home) {
  for (let i = 0; i < 20; i++) { await wait(i ? 500 : 300); if (S.gone || root() !== home) return false; try { if (core.hasWords(JSON.parse(await ctx.app.readFile(b.path)), b.map, ids)) return true } catch { /* 再看 */ } }
  return false
}
