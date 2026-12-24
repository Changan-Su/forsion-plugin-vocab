// ── 词书包：打成一个 zip 给别人，收进别人给的 ──
// 每个智库一份 packs.json，按包的编号记：made / ver 自己打过的那本和版本，path / seen 加进来的那本和当时见过的词。
/** S.found：智库里找到的词书包，同一个编号只留最新的一版。null = 还没找过。 */
const savePacks = async () => { if (!(await writeSmall(PACKS, 'packs', { packs: S.packs }, S.home))) throw core.fail('packs') }
const packIn = (uid) => { const e = S.packs[uid]; return e?.path ? { e, book: book(e.path) } : null }
/** add 没加过；lost 加过，那本找不到了；news 有新词；had 都有了。 */
function packState({ pack }) {
  const had = packIn(pack.uid); if (!had) return { k: 'add' }
  if (!had.book) return { k: 'lost' }
  const news = core.packNews(pack, had.e.seen || [], had.book.byId); return news.length ? { k: 'news', news, ...had } : { k: 'had', ...had }
}
let finding = null
function findPacks() {
  if (!ctx.app.listFiles) return
  const home = S.home
  return (finding ||= (async () => {
    const by = new Map(), all = (await ctx.app.listFiles()).filter((p) => core.PACK_FILE.test(p)).slice(0, 300)
    for (const path of all) {
      let pack; try { const raw = await ctx.app.readFile(path); if (raw === null) continue; pack = core.readPack(raw) } catch { continue }
      if (!(by.get(pack.uid)?.pack.rev >= pack.rev)) by.set(pack.uid, { path, pack })
    }
    if (S.gone || root() !== home) return
    S.found = [...by.values()].sort((a, b) => a.pack.name.localeCompare(b.pack.name)); redraw()
  })().catch((e) => console.error('[vocab] 找词书包', e?.message)).then(() => { finding = null }))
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
/** 返回 { zip, file, pics, left }，left = 有几张图没带上。 */
async function makePack(b, { name, cols }) {
  if (!S.readable.packs) throw core.fail('packs'); if (P.ok === false) throw core.fail('pics')
  const mine = Object.entries(S.packs).find(([, e]) => e.made === b.path), uid = mine?.[0] || `${core.hash(`${b.path}|${Date.now()}`)}${core.rid(Math.random)}`.slice(0, 20), version = core.nextVer(mine?.[1].ver)
  const { list } = packPics(b), pics = new Map(), files = new Map(), done = new Map(); let bytes = 0, left = 0
  for (const p of list) {
    if (!done.has(p.key)) {
      let at = ''; const raw = await p.read().catch(() => null), kind = core.picKind(raw)
      if (kind) { const g = await picFit(raw, kind, 1000, 3e5).catch(() => null); if (g && g.kind !== 'avif' && files.size < core.PACK_MAX.files && bytes + g.bytes.length < core.PACK_MAX.bytes) { at = `img/${core.hash(Array.from(g.bytes.subarray(0, 4096)).join() + g.bytes.length)}-${g.bytes.length.toString(36)}.${g.kind}`; if (!files.has(at)) { files.set(at, g.bytes); bytes += g.bytes.length } } }
      done.set(p.key, at)
    }
    if (done.get(p.key)) pics.set(p.id, done.get(p.key)); else left++
  }
  const nm = core.fileName(name) || b.name, zip = await core.makeZip([{ name: 'manifest.json', data: core.packManifest({ uid, name: nm, version, n: b.words.length }) }, { name: `content/${uid}.vocab.json`, data: core.toPack(b, { uid, rev: Date.now(), name: nm, cols, pics }) }, ...[...files].map(([k, v]) => ({ name: `content/${k}`, data: v }))])
  S.packs[uid] = { ...S.packs[uid], made: b.path, ver: version }; await savePacks()
  return { zip, file: `${nm}.zip`, pics: pics.size, left }
}

// ── 收进来 ──
/** 图拷到词书旁边：包所在的文件夹会随退订一起进回收站。名字按内容取，拷过的不重拷。 */
async function takePics(pack, words, readImg, home) {
  const dir = `pics-${pack.uid}`, to = new Map()
  for (const k of new Set(words.map((x) => x.pic).filter(Boolean))) {
    const b = await readImg(k).catch(() => null), kind = core.picKind(b); if (!kind || b.length > 1e7) continue
    const f = `${dir}/${k.slice(4).replace(/\.\w+$/, '')}.${kind}`, at = `${ctx.app.workFolder()}/${f}`
    if (root() !== home) throw core.fail('vault')
    try { if ((await ctx.app.readBytes(at))?.length !== b.length) await ctx.app.writeBytes(at, b); to.set(k, f) } catch { throw core.fail('write') }
  }
  return to
}
const fromVault = (path) => (k) => ctx.app.readBytes(`${path.replace(/[^/]*$/, '')}${k}`)
/** 建成自己的一本普通词书。 */
async function addPack(pack, readImg) {
  if (!S.readable.packs) throw core.fail('packs')
  const home = S.home, to = await takePics(pack, pack.words, readImg, home)
  const path = await createBook({ name: pack.name, lang: pack.lang, words: pack.words.map((x) => ({ ...x, pic: to.get(x.pic) || '' })), extra: pack.cols.map((name, i) => ({ i, name })) })
  S.packs[pack.uid] = { ...S.packs[pack.uid], path, seen: pack.words.map((x) => x.id) }; await savePacks(); redraw(); return path
}
/** 作者后来加的词：并进去，或者记成看过了、不再问。书里已有的行一格不动。 */
async function mergePack({ pack, path }, yes) {
  const { news, e, book: b } = packState({ pack }), home = S.home; if (!news) return 0
  if (!S.readable.packs) throw core.fail('packs')
  if (yes) {
    const to = await takePics(pack, news, fromVault(path), home), dir = b.path.replace(/[^/]*$/, ''), work = `${ctx.app.workFolder()}/`, rel = (f) => (dir === work ? f : `${work}${f}`)
    const rows = news.map((x) => ({ ...x, row: core.rid(Math.random), pic: to.has(x.pic) ? rel(to.get(x.pic)) : '' })), cols = pack.cols.map((name) => ({ name, id: `x-${core.rid(Math.random)}` }))
    await navigator.locks.request(LOCK, async () => {
      let none = false; const ok = ctx.databases.mutate(b.path, (d) => { if (root() !== home) return null; const r = core.addRows(d, b.map, rows, cols, uiLang()); none = !r; return r })
      if (!ok && !none) throw core.fail('write')
      if (ok && !(await rowsOnDisk(b.path, rows[0].row, home))) throw core.fail('write')
    })
  }
  S.packs[pack.uid] = { ...e, seen: [...new Set([...(e.seen || []), ...pack.words.map((x) => x.id)])] }; await savePacks(); redraw(); return news.length
}
async function rowsOnDisk(path, row, home) {
  for (let i = 0; i < 20; i++) { await wait(i ? 500 : 300); if (S.gone || root() !== home) return false; try { if (JSON.parse(await ctx.app.readFile(path)).rows.some((r) => r.id === row)) return true } catch { /* 再看 */ } }
  return false
}
