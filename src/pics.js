// ── 配图：图和画面都存在插件数据里；整个插件只有这个文件会联网、会用模型 ──
// 顺序在 core.picOf 一处定。联网走 picGet，用模型走 picAsk，开关关着时都先被 picsOn 拦下；例外只有用户自己点的「检查并保存」key。
// 放自己的图、「不要图」不联网，开关关着也能用。
const PICS = 'pics.jsonl', PIC_LOCK = 'forsion-vocab-pics', PIC_KEY = 'pixabay-key', KEY_PAGE = 'https://pixabay.com/api/docs/'
/** ok：null 没读过，true 能用，false 读不出来（不写、不搜）。skip / asked / told 只管这次打开。 */
const P = { ok: null, map: new Map(), stops: new Map(), last: 0, fresh: true, dead: new Set(), skip: new Set(), asked: new Set(), told: new Set(), key: undefined, gen: 0, seen: undefined, job: null, pause: 0, abort: null, blobs: new Map() }
const canPics = () => !!(ctx.net?.request && ctx.secrets?.get && ctx.tangu?.complete && ctx.storage?.write && ctx.storage.list)
const picsOn = () => S.set.pics === true && P.ok === true && !S.gone && canPics()
const isDead = (k) => P.dead.has(k)
const picFor = (x) => { const p = core.picOf(x, P.map.get(x.id), isDead); return p && p.from !== 'none' ? p : null }
const picKeyOf = (p) => p.file || p.path || p.url

async function loadPics() {
  try {
    const r = core.parsePics(await ctx.storage.readText(PICS))
    for (const k of ['map', 'stops']) for (const [id, e] of P[k]) if (!(r[k].get(id)?.t >= e.t)) r[k].set(id, e) // 读的这会儿自己又记了几条
    Object.assign(P, { ok: true, map: r.map, stops: r.stops, last: Math.max(P.last, r.last), fresh: r.fresh && P.fresh })
  } catch (e) { P.ok = false; console.error('[vocab] 图片索引读不出来，配图先停用', e?.code || 'read') }
}
/** 往索引里加几条。读不出来时一条也不写。 */
async function putPics(rows) {
  if (P.ok !== true) throw core.fail('pics')
  const list = rows.map((e) => ({ ...e, t: (P.last = Math.max(Date.now(), P.last + 1)) }))
  try { await ctx.storage.append(PICS, `${P.fresh ? core.PIC_HEADER : ''}\n${list.map((e) => JSON.stringify(e)).join('\n')}\n`) } catch { throw core.fail('pic_save') }
  P.fresh = false
  for (const e of list) if (e.id[0] === '*') P.stops.set(e.id.slice(1), e); else P.map.set(e.id, e)
  bus?.postMessage('pics')
}
/** 给 <img> 用的地址。宿主给不出地址时读字节，读好了再重画一次。 */
function picSrc(p) {
  if (p.from === 'book') return p.url || ctx.app.assetUrl?.(p.path) || ''
  const u = ctx.storage.url?.(p.file); if (u) return u
  if (!P.blobs.has(p.file)) { P.blobs.set(p.file, ''); ctx.storage.readBytes(p.file).then((b) => { if (S.gone) return; if (b) P.blobs.set(p.file, URL.createObjectURL(new Blob([b]))); else P.dead.add(p.file); redraw() }, () => {}) }
  return P.blobs.get(p.file)
}

// ── 出口：图库和模型 ──
/** 报错只留代码。带 key 的网址不进日志，也不进界面。 */
async function picGet(url, asked = false) {
  const g = P.gen, ok = () => asked || (picsOn() && P.gen === g); if (!ok()) throw core.fail('pic_off')
  if (!core.stockUrl(url)) throw core.fail('pic_img')
  let r
  try { r = await ctx.net.request(url, { timeoutMs: 20000 }) } catch (e) { throw core.fail('pic_net', /^net_\w+$/.test(e?.code) ? e.code : 'net_failed') }
  if (!ok()) throw core.fail('pic_off')
  return r
}
async function picAsk(req) {
  if (!picsOn()) throw core.fail('pic_off')
  const g = P.gen, off = () => !picsOn() || P.gen !== g, stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000); P.abort = stop
  try { const r = await ctx.tangu.complete({ ...req, signal: stop.signal }); if (off()) throw core.fail('pic_off'); return r.text } catch (e) { throw e?.code === 'pic_off' || off() ? core.fail('pic_off') : core.fail('pic_model', core.clean(e?.message).slice(0, 120)) } finally { clearTimeout(timer); if (P.abort === stop) P.abort = null }
}
/** null = 没填过。钥匙串读不到就抛错：不当成没填，也不改走另一家。 */
async function picKey() {
  if (P.key !== undefined) return P.key
  try { return (P.key = (await ctx.secrets.get(PIC_KEY)) || null) } catch (e) {
    if (e?.code === 'secrets_unavailable' && (await ctx.secrets.has?.(PIC_KEY).catch(() => true)) === false) return (P.key = null)
    throw core.fail('pic_key')
  }
}
/** 现在能向哪家搜；不能搜就抛错，调用方在用模型之前先问这里。 */
async function picSource() {
  const key = await picKey(), src = key ? 'pixabay' : 'openverse', s = P.stops.get(src)
  if (s?.why === 'bad') throw core.fail('pic_bad')
  if (s?.why === 'quota' && Date.now() < s.until) throw core.fail('pic_quota')
  if (Date.now() < P.pause) throw core.fail('pic_wait')
  return { src, key }
}
/** 停到图库说的时间；它没说就到明天零点。一天里反复撞上同一件事只提示一次。 */
async function picStop(src, why, secs) {
  const old = P.stops.get(src), night = new Date(); night.setHours(24, 0, 0, 0)
  await putPics([{ id: `*${src}`, k: 'stop', why, until: secs > 0 ? Date.now() + Math.min(secs, 172800) * 1000 : night.getTime() }])
  if (why && !(old?.why === why && Date.now() - old.t < 72e6)) picTell(why)
}
/** 同一句画面一天内只搜一次，结果留在缓存文件夹里。 */
async function picSearch({ src, key }, q) {
  const at = `cache/cand/${core.hash(`${src}|${q}`)}.json`, was = await ctx.storage.readText(at).then((r) => JSON.parse(r)).catch(() => null)
  if (was?.v === 1 && Date.now() - was.t < 864e5 && Array.isArray(was.list)) return was.list.filter((c) => core.stockUrl(c?.img) && core.stockUrl(c.small) && Array.isArray(c.tags))
  const r = await picGet(core.STOCK[src].url(q, key)), body = r.status === 200 ? '' : String(r.text() || '').slice(0, 300), what = core.STOCK[src].say(r.status, body, r.headers || {})
  if (key && what !== 'ok' && (await picKey().catch(() => null)) !== key) throw core.fail('pic_wait') // 等回应的时候换了 key：旧 key 的回应不算在新的头上
  if (what === 'bad' || what === 'quota') { await picStop(src, what, what === 'quota' ? +r.headers?.['retry-after'] : 0); throw core.fail(`pic_${what}`) }
  if (what === 'busy') { P.pause = Date.now() + 60000; throw core.fail('pic_wait') }
  let list; try { if (what === 'ok') list = core.readStock(src, r.json()) } catch { /* 不是 JSON */ }
  if (!list) throw core.fail('pic_down')
  await ctx.storage.write(at, JSON.stringify({ v: 1, t: Date.now(), list })).catch(() => {})
  if (core.STOCK[src].left(r.headers || {}) === 0) await picStop(src, 'quota')
  return list
}
async function picTake(url) {
  const r = await picGet(url), kind = r.status === 200 ? core.picKind(r.bytes) : ''
  if (!kind) throw core.fail('pic_img')
  return { bytes: r.bytes, kind }
}
/** 先存图再记索引。was = 动手时那一条的时间，中途被用户改过就不盖。 */
async function picSave(x, got, e, was) {
  const old = P.map.get(x.id), f = `pics/${e.k}/${core.hash(x.id)}-${Date.now().toString(36)}${core.rid(Math.random).slice(0, 4)}.${got.kind}`
  await navigator.locks.request(PIC_LOCK, async () => {
    if (was !== undefined && P.map.get(x.id)?.t !== was) throw core.fail('pic_changed')
    if (P.ok !== true) throw core.fail('pics')
    try { await ctx.storage.write(f, got.bytes) } catch { throw core.fail('pic_save') }
    try { await putPics([{ id: x.id, ...e, f }]) } catch (e) { await ctx.storage.remove(f).catch(() => {}); throw e }
  })
  if (old?.k === 'net' && old.f !== f) ctx.storage.remove(old.f).catch(() => {})
}
const credit = (c, q) => ({ k: 'net', q, by: c.by, lic: c.lic, src: c.src, url: core.webUrl(c.url) })

// ── 学习时提前搜好 ──
async function picScenes(words) {
  const was = words.map((x) => P.map.get(x.id)?.t), got = core.readScenes(await picAsk(core.askScenes(words)), words.length)
  if (!got) throw core.fail('pic_model', 'reply')
  const rows = [...got].filter(([i]) => P.map.get(words[i].id)?.t === was[i]).map(([i, q]) => ({ id: words[i].id, k: q ? 'todo' : 'miss', q }))
  if (rows.length) await putPics(rows)
}
/** 搜一个词，画面已经写好。没有合适的也记下来，一个月内不再搜。 */
async function picOne(x, from) {
  const { q, t: was } = P.map.get(x.id), list = await picSearch(from, q)
  const order = list.length ? core.readPick(await picAsk(core.askPick(x, q, list)), list.length) : []
  if (!order) throw core.fail('pic_model', 'reply')
  for (const i of order) {
    let got; try { got = await picTake(list[i].img) } catch (e) { if (e.code === 'pic_off' || (e.code === 'pic_net' && e.detail !== 'net_domain_not_declared')) throw e; continue }
    return picSave(x, got, credit(list[i], q), was)
  }
  if (order.length) throw core.fail('pic_img')
  if (P.map.get(x.id)?.t === was) await putPics([{ id: x.id, k: 'miss', q }])
}
/** 当前这个词和后面两个。答题不等它：到了就显示，没到就没有。 */
function picAhead() {
  const g = study.g; if (P.job || !g || g.kind === 'try' || g.items || !picsOn()) return
  P.job = picRun(g).catch(picFail).then(() => { P.job = null; if (study.g && study.g !== g) picAhead() })
}
async function picRun(g) {
  const need = (id) => { const x = g.words.get(id); return x && !g.easy[id] && !P.skip.has(id) && core.picNeed(x, P.map.get(id), Date.now(), isDead) ? x : null }
  const all = g.ids.map(need).filter(Boolean); if (!all.length) return
  await picSource()
  const fresh = all.filter((x) => P.map.get(x.id)?.q === undefined && !P.asked.has(x.id)); fresh.forEach((x) => P.asked.add(x.id))
  if (fresh.length) await picScenes(fresh)
  while (study.g === g && picsOn()) {
    const x = [...new Set([study.q?.id, ...g.queue])].slice(0, 3).map((id) => (P.map.get(id)?.q ? need(id) : null)).find(Boolean); if (!x) return
    try { await picOne(x, await picSource()) } catch (e) { if (!['pic_img', 'pic_changed'].includes(e.code)) throw e; P.skip.add(x.id) }
    if (study.q?.id === x.id && ['done', 'card'].includes(study.q.phase)) redraw()
  }
}
function picFail(e) {
  const c = e?.code || 'other'; if (['pic_off', 'pic_wait'].includes(c)) return
  console.warn('[vocab] 配图没成', c, c === 'pic_net' ? e.detail : '')
  if (!['pic_bad', 'pic_quota'].includes(c)) P.pause = Date.now() + 180000
  if (c === 'pic_model') { P.asked.clear(); picTell('model') } else if (c === 'pic_key') picTell('key')
}
/** 每种原因只提示一次。「当天用完」和「key 不对」记在索引里，重开也不再提。 */
/** 插件设置的列表页。从商店装时插件的编号是 market-…，插件自己拿不到，写 fplugin:vocab 会落空。 */
const goSettings = () => ctx.app.openSettings?.('plugin-settings')
function picTell(k) { if (P.told.has(k)) return; P.told.add(k); say(t(`pt_${k}`), { key: 'vocab-pic', action: { label: t('toSet'), run: () => goSettings() } }) }

// ── 用户自己定 ──
async function picCands(x, q) {
  const from = await picSource()
  if (!q) { const e = P.map.get(x.id); q = e?.q ?? core.readScenes(await picAsk(core.askScenes([x])), 1)?.get(0); if (q && e?.q === undefined) await putPics([{ ...e, id: x.id, k: e?.k || 'todo', q }]) }
  return { q: q || '', list: q ? await picSearch(from, q) : [] }
}
const picChoose = async (x, c, q) => picSave(x, await picTake(c.img), { ...credit(c, q), u: 1 })
/** 打不开的不收；边长或大小超过的缩一缩，动图保持原样。 */
async function picFit(bytes, kind, side, most) {
  if (typeof createImageBitmap !== 'function') return { bytes, kind }
  let b; try { b = await createImageBitmap(new Blob([bytes])) } catch { throw core.fail('pic_file') }
  try {
    const k = Math.min(1, side / Math.max(b.width, b.height)); if (kind === 'gif' || !(k < 1 || bytes.length > most || kind === 'avif')) return { bytes, kind }
    const c = new OffscreenCanvas(Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k))); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height)
    return { bytes: new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.86 })).arrayBuffer()), kind: 'webp' }
  } finally { b.close() }
}
async function picOwn(x, file) {
  if (file.size > 30 * 1024 * 1024) throw core.fail('pic_big')
  const raw = new Uint8Array(await file.arrayBuffer()), kind = core.picKind(raw); if (!kind) throw core.fail('pic_file')
  const got = await picFit(raw, kind, 1600, 2e6); if (got.bytes.length > 1e7) throw core.fail('pic_big')
  await picSave(x, got, { k: 'own', q: P.map.get(x.id)?.q })
}
const picNone = (x) => putPics([{ id: x.id, k: 'none', q: P.map.get(x.id)?.q }])
/** 收回上面的决定，回到缺省的顺序。 */
const picAuto = (x) => putPics([{ id: x.id, k: 'todo', q: P.map.get(x.id)?.q }])

// ── 设置里用的：key、占用、清掉 ──
/** 先拿 key 试一次，图库认了才存。返回 ok / bad / busy / net / unsaved。 */
async function picSetKey(v) {
  const key = String(v || '').trim(); if (!/^[\w-]{8,200}$/.test(key)) return 'bad'
  let what; try { const r = await picGet(core.STOCK.pixabay.url('flower', key), true); what = core.STOCK.pixabay.say(r.status, r.status === 200 ? '' : String(r.text() || ''), r.headers || {}) } catch { return 'net' }
  if (what !== 'ok') return what === 'down' ? 'net' : what
  try { await ctx.secrets.set(PIC_KEY, key) } catch { return 'unsaved' }
  await picKeyChanged(); return 'ok'
}
async function picDropKey() { await ctx.secrets.delete(PIC_KEY); await picKeyChanged() }
async function picKeyChanged() { P.key = undefined; P.pause = 0; P.told.delete('bad'); P.told.delete('key'); if (P.stops.get('pixabay')?.why) await picStop('pixabay', '').catch(() => {}); bus?.postMessage('key') }
async function picUsage() { const l = (await ctx.storage.list('pics/net')).filter((e) => e.kind === 'file'); return { n: l.length, bytes: l.reduce((a, e) => a + e.size, 0) } }
/** 只清搜来的。用户自己的图、「不要图」和写好的画面都留着。 */
async function picClear() {
  await navigator.locks.request(PIC_LOCK, async () => {
    await loadPics(); if (!P.ok) throw core.fail('pics')
    const rows = [...P.map.values()].filter((e) => e.k === 'net').map((e) => ({ id: e.id, k: 'todo', q: e.q }))
    if (rows.length) await putPics(rows) // 先记索引再删文件：中间断掉，剩下的文件再点一次就清了
    await ctx.storage.remove('pics/net'); await ctx.storage.remove('cache/cand')
  })
}
