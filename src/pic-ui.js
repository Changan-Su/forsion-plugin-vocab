// ── 配图的几处界面：换一张、三步引导、设置里的一组 ──
/** 图打不开（文件没了、网址失效）：换下一个来源，都没有就不显示。 */
function picBroken(e) { const k = e.target?.dataset?.pic; if (!k || P.dead.has(k)) return; P.dead.add(k); study.picLost(); redraw(); picAhead() }
/** 开关变了才管。关掉：正在写画面的模型立刻停；已经发给图库的收不回来，结果不要，再打开也不认。 */
function picSwitched() { if (P.seen === S.set.pics) return; P.seen = S.set.pics; P.gen++; if (S.set.pics !== true) return P.abort?.abort(); P.skip.clear(); P.asked.clear(); if (P.ok === null) void loadPics().then(picAhead); else picAhead() }
const picErr = (e) => (TEXT.zh[`e.${e?.code}`] ? errText(e) : t('e.pic_down'))
const mb = (n) => (n < 1e6 ? `${Math.max(n ? 1 : 0, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`)
const htm = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d }

function picDialog(x) {
  let shut = false, turn = 0, busy = false; const got = new Map(), urls = []
  const e0 = P.map.get(x.id), now = picFor(x), fixed = e0 && (e0.k === 'own' || e0.k === 'none' || e0.u)
  const box = htm('vwd', `${picsOn() ? `<form class="vw-find"><input class="vw-name" value="${esc(e0?.q || '')}" placeholder="${t('findP')}" aria-label="${t('findP')}" maxlength="90"><button class="btn sm">${t('find')}</button></form>` : ''}<div class="vw-cand"></div><p class="msg" role="status"></p>
    <div class="vw-acts"><button class="btn sm" data-p="own">${t('own')}</button>${fixed || (x.pic && now?.from !== 'book') ? `<button class="btn sm" data-p="auto">${t(x.pic ? 'useBook' : 'useAuto')}</button>` : ''}${e0?.k === 'none' ? '' : `<button class="btn sm" data-p="none">${t('noPic')}</button>`}${picsOn() ? '' : `<button class="btn sm" data-p="set">${t('toSet')}</button>`}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden></div>`)
  const [find, cand, msg] = [box.querySelector('form'), box.querySelector('.vw-cand'), box.querySelector('.msg')], file = box.querySelector('[type=file]'), tell = (s) => { msg.textContent = s; msg.hidden = !s }
  const run = async (f) => { if (busy) return; busy = true; try { await f(); if (!shut) dlg.close(); redraw(); picAhead() } catch (e) { tell(picErr(e)) } busy = false }
  async function search(q) {
    const my = ++turn, old = () => shut || my !== turn
    cand.replaceChildren(); urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); tell(t('finding'))
    let r; try { r = await picCands(x, core.cleanScene(q)) } catch (e) { return void (old() || tell(picErr(e))) }
    if (old()) return
    const inp = find.querySelector('input'); if (!inp.value) inp.value = r.q
    if (!r.list.length) return tell(t(r.q ? 'noCand' : 'noScene'))
    tell(t('candNote'))
    const jobs = r.list.map((c) => {
      const b = htm('one', `<button type="button" disabled aria-label="${esc(c.title || c.tags.slice(0, 3).join(', ') || c.by)}"></button><small title="${esc([c.src, c.lic, c.by].filter(Boolean).join(' · '))}">${esc([c.lic, c.by].filter(Boolean).join(' · '))}</small>`), btn = b.firstChild; cand.append(b)
      btn.onclick = () => run(async () => { tell(t('taking')); await picSave(x, c.small === c.img && got.get(c.id) ? got.get(c.id) : await picTake(c.img), { ...credit(c, r.q), u: 1 }) })
      return async () => { try { const g = await picTake(c.small); if (old()) return; got.set(c.id, g); const u = URL.createObjectURL(new Blob([g.bytes])); urls.push(u); btn.style.backgroundImage = `url("${u}")`; btn.disabled = false; btn.toggleAttribute('data-on', !!e0?.url && e0.url === c.url) } catch (e) { b.remove(); if (!old() && !cand.children.length) tell(picErr(e)) } }
    })
    await Promise.all([0, 1, 2].map(async () => { while (jobs.length && !old()) await jobs.shift()() }))
  }
  if (find) find.onsubmit = (e) => { e.preventDefault(); if (!busy) void search(find.querySelector('input').value) }
  file.onchange = () => { const f = file.files[0]; if (f) void run(() => picOwn(x, f)) }
  box.addEventListener('click', (e) => {
    const k = e.target.closest('[data-p]')?.dataset.p; if (!k) return
    if (k === 'own') { file.value = ''; file.click() } else if (k === 'none') void run(() => picNone(x)); else if (k === 'auto') void run(() => picAuto(x)); else { dlg.close(); ctx.app.openSettings?.('fplugin:vocab') }
  })
  const dlg = ctx.ui.openDialog({ title: t(now ? 'swapT' : 'addT', { w: disp(x) }), width: 'md', actions: [{ label: t('done') }], mount(el) { el.append(box); if (find) void search(find.querySelector('input').value); else tell(t(P.ok === false ? 'e.pics' : 'picOff')); return () => { shut = true; urls.forEach((u) => URL.revokeObjectURL(u)) } } })
}

// ── 首次引导：开着先用 → 拿 key → 当场搜一张 ──
/** 从正在背的词书里找一个能配上图的词，最多搜三次。 */
async function picTrial(tell) {
  P.pause = 0; const b = book(), from = await picSource(), dead = isDead, need = (x) => core.picNeed(x, P.map.get(x.id), Date.now(), dead), words = b.words.filter(need).slice(0, 6)
  tell(t('g3a')); const fresh = words.filter((x) => P.map.get(x.id)?.q === undefined); if (fresh.length) await picScenes(fresh)
  for (const x of words.filter((k) => P.map.get(k.id)?.q).slice(0, 3)) {
    tell(t('g3b', { w: disp(x), q: P.map.get(x.id).q }))
    try { await picOne(x, from) } catch (e) { if (!['pic_img', 'pic_changed'].includes(e.code)) throw e }
    if (picFor(x)) return x
  }
  const had = b.words.find((x) => picFor(x)); if (had) return had
  throw core.fail('pic_none')
}
function picGuide() {
  let shut = false, checking = false; const box = htm('vwd', ''), stay = (f) => () => { f(); return false }
  const line = (html, more = '') => `<div class="ln"><span style="flex:1;color:var(--text)">${html}</span>${more}</div>`
  const STEP = [
    () => { box.innerHTML = `<p>${t('g1D')}</p><p class="msg">${t('g1M')}</p>`; return { title: t('g1T'), actions: [{ label: t('gUse') }, { label: t('gNext'), primary: true, run: stay(() => go(1)) }] } },
    () => {
      box.innerHTML = `<p>${t('g2D')}</p><div>${line(`1　${t('g2a')}`, `<button type="button" class="btn sm" data-p="page">${t('keyGet')}</button>`)}${line(`2　${t('g2b')}`)}${line(`3　${t('g2c')}`)}</div><input class="vw-name" type="password" placeholder="${t('keyP')}" aria-label="Pixabay key" autocomplete="off" spellcheck="false"><p class="msg" role="status"></p>`
      box.querySelector('[data-p]').onclick = () => window.open(KEY_PAGE, '_blank')
      const inp = box.querySelector('input'), msg = box.querySelector('.msg'), check = async () => {
        if (checking) return; if (!inp.value.trim()) { msg.textContent = t('k_empty'); return }
        checking = true; msg.textContent = t('k_checking'); const r = await picSetKey(inp.value); checking = false
        if (shut) return; if (r === 'ok') return go(2); msg.textContent = t(`k_${r}`)
      }
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void check() } }; setTimeout(() => inp.focus(), 30)
      return { title: t('g2T'), actions: [{ label: t('skip'), run: stay(() => go(2)) }, { label: t('keyCheck'), primary: true, run: stay(() => void check()) }] }
    },
    () => {
      box.innerHTML = '<div class="vw-trial"></div><p class="msg" role="status"></p>'
      const at = box.firstChild, msg = box.lastChild, tell = (s) => { if (!shut) msg.textContent = s }
      picTrial(tell).then((x) => { if (shut) return; at.innerHTML = `<div><h1 class="vw-w" lang="${x.lang}">${esc(disp(x))}</h1><div>${esc(x.m[0] ? `${x.m[0].pos} ${core.brief(x.m[0].m)}` : '')}</div></div>${fig(x)}`; at.querySelector('.sw')?.remove(); at.querySelector('[data-go]')?.addEventListener('click', (e) => window.open(e.currentTarget.dataset.go, '_blank')); tell(t('g3c')) }, (e) => { console.warn('[vocab] 试搜没成', e?.code || 'other'); tell(picErr(e)) })
      return { title: t('g3T'), actions: [{ label: t('done'), primary: true }] }
    },
  ]
  const go = (n) => { if (!shut) dlg.update(STEP[n]()) }
  const first = STEP[0](), dlg = ctx.ui.openDialog({ ...first, width: 'md', mount(el) { el.append(box); return () => { shut = true; redraw() } } })
  void saveSet({ pics: true })
}

// ── 设置里的「配图」 ──
function picSettings(draw) {
  let key = '', state = '', use = null, gone = false
  const look = async () => {
    try { const v = await picKey(); state = v ? (P.stops.get('pixabay')?.why === 'bad' ? 'bad' : 'ok') : 'none' } catch { state = 'locked' }
    use = await picUsage().catch(() => null); if (!gone) draw()
  }
  const re = () => { void look() }; if (canPics()) { picPages.add(re); void Promise.resolve(P.ok === true ? null : loadPics()).then(re) }
  const check = async (v) => { if (!String(v || key).trim()) { state = 'empty'; return draw() } state = 'checking'; draw(); const r = await picSetKey(v || key); if (r === 'ok') key = ''; state = r; if (!gone) draw() }
  const has = () => ['ok', 'bad', 'locked'].includes(state)
  return {
    stop() { gone = true; picPages.delete(re) },
    group: () => (!canPics() ? [] : [{ id: 'pics', title: t('pics'), items: [
      { type: 'switch', id: 'pics', title: t('picsOn'), desc: P.ok === false ? t('e.pics') : t('picsD'), value: S.set.pics === true, onChange: (v) => saveSet({ pics: v }) },
      { type: 'input', id: 'key', inputType: 'password', title: 'Pixabay key', desc: state === 'none' ? t(P.stops.get('openverse')?.why === 'quota' && Date.now() < P.stops.get('openverse').until ? 'k_out' : 'k_none') : state ? t(`k_${state}`) : '', placeholder: t(state === 'ok' ? 'keyP2' : 'keyP'), value: key, onChange: (v) => { key = v }, button: { label: t('keyCheck'), kind: 'primary', onClick: (v) => void check(v) } },
      { type: 'button', id: 'keyops', title: t('keyT'), desc: t('keyD'), buttons: [{ label: t('keyGet'), onClick: () => window.open(KEY_PAGE, '_blank') }, ...(has() ? [{ label: t('keyDrop'), kind: 'danger', confirm: { title: t('keyDropQ'), message: t('keyDropD'), confirmLabel: t('keyDrop'), danger: true }, onClick: () => picDropKey().then(re, () => { state = 'unsaved'; draw() }) }] : [])] },
      { type: 'button', id: 'store', title: t('stored'), desc: use ? t(use.n ? 'storedN' : 'stored0', { n: fmt(use.n), s: mb(use.bytes) }) : t('storedX'), buttons: [{ label: t('clear'), disabled: !use?.n, confirm: { title: t('clearQ'), message: t('clearD'), confirmLabel: t('clear'), danger: true }, onClick: () => picClear().then(re, (e) => { say(picErr(e), { level: 'warning', key: 'vocab-pic' }); re() }) }] },
    ] }]),
  }
}
const picPages = new Set()
