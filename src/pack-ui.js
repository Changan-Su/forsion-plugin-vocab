// ── 词书包的界面：打包的对话框、词书页下面那一栏、新词的询问 ──
function packDialog(b) {
  if (!b.words.length) return say(t('packNone'), { key: 'vocab' })
  const cols = [...new Set(b.words.flatMap((x) => x.extra.map((e) => e[0])))], on = new Set(), { list, web } = packPics(b); let name = b.name, busy = false
  const box = htm('vwd', `<div><label>${t('name')}</label><input class="vw-name" value="${esc(b.name)}" aria-label="${t('name')}"></div>${cols.length ? `<div><label>${t('packCols')}</label>${cols.map((c, i) => `<div class="ln"><b>${esc(c)}</b><button type="button" class="vw-sw" role="switch" aria-checked="false" aria-label="${esc(c)}" data-i="${i}"></button></div>`).join('')}</div>` : ''}<p class="msg">${t('packHas', { n: fmt(b.words.length), p: fmt(list.length) })}${web ? ` ${t('packWeb', { n: fmt(web) })}` : ''}</p><p class="msg">${t('packNot')}</p><p class="msg" role="status"></p>`)
  box.querySelector('input').oninput = (e) => { name = e.target.value }
  for (const n of box.querySelectorAll('.vw-sw')) n.onclick = () => { const c = cols[+n.dataset.i], v = !on.has(c), most = core.PACK_MAX.cols; if (v && on.size >= most) return tell(t('packCols20', { n: most })); if (v) on.add(c); else on.delete(c); n.toggleAttribute('data-on', v); n.setAttribute('aria-checked', String(v)) }
  const tell = (s) => { box.lastChild.textContent = s }
  const dlg = ctx.ui.openDialog({ title: t('packT'), body: t('packD'), width: 'md', mount(el) { el.append(box) }, actions: [{ label: t('cancel') }, { label: t('packGo'), primary: true, run: () => { void go(); return false } }] })
  async function go() {
    if (busy) return; busy = true; tell(t('packing'))
    try { const r = await makePack(book(b.path) || b, { name, cols: cols.filter((c) => on.has(c)) }); dlg.close(); download(r.file, r.zip, 'application/zip', picsLeft(r.left) + (r.cut ? ` ${t('packCut', { n: fmt(r.cut) })}` : '')) } catch (e) { tell(picErr(e)) }
    busy = false
  }
}
/** 词书页下面：智库里找到的词书包。 */
function packsHtml() {
  if (!S.found?.length && !S.unread.length) return ''
  const bad = S.unread.slice(0, 5).map(({ path, e }) => `<p class="vw-mut">${esc(path.split('/').pop())} · ${esc(errText(e))}</p>`).join('') + (S.unread.length > 5 ? `<p class="vw-mut">${t('moreRows', { n: fmt(S.unread.length - 5) })}</p>` : '')
  return `<div class="vw-sec" style="margin-top:44px">${t([...S.found, ...S.unread].some((f) => /(^|\/)market-/.test(f.path)) ? 'fromMarket' : 'fromVault')}</div>${S.readable.packs ? '' : `<p class="vw-mut">${t('e.packs')}</p>`}${S.found.length ? `<div class="vw-card vw-rows">${S.found.map((f, i) => { const s = packState(f), n = f.pack.words.length; return `<div class="vw-row">${ic('book-open', 18)}<span><b>${esc(f.pack.name || t('blankName'))}</b><small>${langName(f.pack.lang)} · ${t('words', { n: fmt(n) })}${s.k === 'lost' ? ` · ${t('packLost')}` : s.k === 'news' ? ` · ${t('packNew', { n: fmt(s.news.length) })}` : ''}</small></span>${s.k === 'had' ? `<span class="vw-mut" style="flex:none">${t('packHad')}</span>` : `<button class="vw-btn fill" data-pack="${i}" ${S.readable.packs && !Pk.busy ? '' : 'disabled'}>${t(Pk.busy === f.pack.uid ? 'making' : s.k === 'news' ? 'packSee' : 'packAdd')}</button>`}</div>` }).join('')}</div>` : ''}${bad && `<div style="margin-top:14px">${bad}</div>`}`
}
const Pk = { busy: '' }, picsLeft = (n) => (n ? ` ${t('packLeft', { n: fmt(n) })}` : '')
async function onPack(i) {
  const f = S.found?.[i], s = f && packState(f); if (!f || Pk.busy) return
  if (s.k === 'news') return newsDialog(f, s)
  Pk.busy = f.pack.uid; redraw()
  try { const left = await addPack(f.pack, fromVault(f.path)); say(t('packDone', { b: f.pack.name }) + picsLeft(left), { key: 'vocab' }) } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }) }
  Pk.busy = ''; redraw()
}
function newsDialog(f, s) {
  const run = (yes) => async () => { try { const { n, left } = await mergePack(f, yes); if (yes) say(t('newsDone', { n, b: s.book.name }) + picsLeft(left), { key: 'vocab' }) } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }); return false } }
  ctx.ui.openDialog({ title: t('newsT', { b: s.book.name, n: fmt(s.news.length) }), body: t('newsD'), width: 'md', actions: [{ label: t('newsNo'), run: run(false) }, { label: t('newsYes'), primary: true, run: run(true) }], mount(el) { el.append(htm('vwd', `<div class="vw-news">${s.news.slice(0, 200).map((x) => `<div class="ln"><b>${esc(x.w)}</b><span>${esc(core.parseMean(x.mean)[0]?.m || '')}</span></div>`).join('')}</div>${s.news.length > 200 ? `<p class="msg">${t('moreRows', { n: fmt(s.news.length - 200) })}</p>` : ''}`)) } })
}
