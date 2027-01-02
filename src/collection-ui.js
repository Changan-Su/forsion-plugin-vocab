// 设置和侧栏沿用宿主的表单、对话框与图标。生词本和学习本是两份选择。
const collectionError = (e) => say(errText(e), { level: 'warning', key: 'vocab-collect' })
const collectionSettings = () => ctx.app.openPluginSettings ? ctx.app.openPluginSettings() : ctx.app.openSettings?.('fplugin:vocab')
const bookNames = (books) => books.map((b) => t('clIn', { b: b.name })).join(uiLang() === 'en' ? ', ' : '、')
const collectionLabel = (b, books) => `${books.some((x) => x !== b && x.name === b.name) ? b.path : b.name} · ${langMark(b.lang)}`

function newCollectionDialog(home, lang = 'en', after) {
  let name = '', busy = false
  ctx.ui.openDialog({ title: t('clNew'), mount(el) {
    const box = document.createElement('div'); box.className = 'vwd'; el.append(box)
    const inp = document.createElement('input'); inp.className = 'vw-name'; inp.maxLength = 32
    inp.setAttribute('aria-label', t('name')); inp.oninput = () => { name = inp.value }
    const [s, ctl] = slot({ value: lang, label: t('lang'), options: langOpts(), onChange(v) { lang = v; ctl.update({ value: v }) } })
    field(box, t('name'), inp); field(box, t('lang'), s)
    const timer = setTimeout(() => inp.focus(), 30)
    return () => { clearTimeout(timer); ctl.dispose() }
  }, actions: [{ label: t('cancel') }, { label: t('create'), primary: true, async run() {
    if (busy) return false
    busy = true
    try {
      const b = await newCollection(home, name, lang)
      if (after) setTimeout(() => { if (!S.gone && root() === home) after(b) }, 0)
    } catch (e) { busy = false; collectionError(e); return false }
  } }] })
}
function manageCollections(home) {
  const c = collectionState(), books = collectionBooks(c)
  const other = availableCollections(c)
  let selected = ''
  ctx.ui.openDialog({ title: t('clManage'), mount(el) {
    const box = document.createElement('div'); box.className = 'vwd'; el.append(box)
    box.innerHTML = `<div class="vw-cl-list">${books.map((b) => `<div class="vw-cl-line"><span>${esc(collectionLabel(b, books))}</span><small>${b.readonly ? t('clRead') : b.path === c.preferred ? t('clDefault') : fmt(b.words.length)}</small></div>`).join('')}</div>`
    if (!other.length) return
    const [s, ctl] = slot({ value: '', label: t('clPromote'), options: [{ value: '', label: t('clNone') }, ...other.map((b) => ({ value: b.path, label: collectionLabel(b, other) }))], onChange(v) { selected = v; ctl.update({ value: v }) } })
    field(box, t('clPromote'), s); return () => ctl.dispose()
  }, actions: [{ label: t('done') }, ...(other.length ? [{ label: t('clPick'), async run() {
    if (!selected) return false
    try { await includeCollection(home, other.find((b) => b.path === selected)); say(t('clUsed')) } catch (e) { collectionError(e); return false }
  } }] : []), { label: t('clNew'), primary: true, run() { setTimeout(() => { if (!S.gone && root() === home) newCollectionDialog(home) }, 0) } }] })
}
function collectionGroup() {
  const home = S.home, c = collectionState(), books = collectionBooks(c).filter((b) => !b.readonly)
  const group = { id: 'capture', title: t('clGroup'), items: [] }
  if (S.phase !== 'ready' || S.collections === null) {
    const desc = S.phase === 'loading' ? t('loading') : S.phase === 'novault' ? t('e.novault') : S.error ? errText(S.error) : t('e.collections')
    group.items.push({ type: 'button', id: 'retryBooks', title: t('clTarget'), desc, buttons: [{ label: t('retry'), onClick: () => void load() }] })
    return group
  }
  const value = books.find((b) => b.path === c.preferred)?.path || ''
  const options = books.map((b) => ({ value: b.path, label: collectionLabel(b, books) }))
  if (!value) options.unshift({ value: '', label: t(c.preferred === '' ? 'clAuto' : 'clChooseD') })
  group.items.push({ type: 'select', id: 'target', title: t('clTarget'), desc: t('clD'), value, options, onChange(path) {
    const b = books.find((x) => x.path === path)
    if (b) void preferCollection(b, home).catch((e) => { collectionError(e); redraw() })
  } }, { type: 'button', id: 'manage', title: t('w_nb'), buttons: [{ label: t('clManage'), onClick: () => manageCollections(home) }] })
  return group
}
function collectionNav(books, c) {
  const icon = (key, i, label) => `<button class="vw-btn sq" data-a="${key}" aria-label="${t(label)}" title="${t(label)}">${ic(i, 14)}</button>`
  return `<div class="vw-lg vw-cl-head"><span>${t('w_nb')}</span>${icon('clSettings', 'settings', 'clSet')}${icon('clNew', 'plus', 'clNew')}</div>
    ${books.map((b) => `<button class="vw-li" data-cl="${esc(b.path)}" title="${esc(b.path)}" ${S.page === 'words' && W.path === b.path ? 'data-on' : ''}>${ic('book-open', 15)}<span>${esc(b.name)}</span>${b.path === c.preferred ? `<small class="vw-cl-default">${t('clDefault')}</small>` : ''}<small>${langMark(b.lang)}　${fmt(b.words.length)}</small></button>`).join('')}`
}
function collectionFeedback(trigger, saved) {
  const title = t('clWhere', { books: bookNames(saved) })
  if (trigger && !trigger.signal.aborted) trigger.confirm(t('clSaved'), title)
  else if (!S.gone) say(title, { key: 'vocab-collect' })
}
async function collectionPicker(home, w, trigger, initial = {}, previous) {
  if (S.gone || root() !== home) return
  const { list, preferred, reason } = collectionChoices(w)
  const chosen = new Set(previous || (initial.failed?.length ? initial.failed.map((b) => b.path) : !reason ? [preferred.path] : []))
  const active = trigger && !trigger.signal.aborted
  const confirmed = await confirmedCollections(list, w)
  if (S.gone || root() !== home || (active && trigger.signal.aborted)) return
  const held = (b) => !initial.failed?.some((x) => sameBook(x, b)) && (confirmed.has(b) || initial.saved?.some((x) => sameBook(x, b)))
  const blocked = (b) => b.readonly || !fitsBook(b, w) || held(b)
  for (const b of list) if (blocked(b)) chosen.delete(b.path)
  const anchored = trigger?.anchor.isConnected && !trigger.signal.aborted && ctx.ui.popover
  let handle, busy = false, closed = false
  const close = () => handle?.dispose()
  const cleanup = () => { closed = true; trigger?.signal.removeEventListener('abort', close) }
  const mount = (el) => {
    const box = document.createElement('div')
    box.className = 'vw-pick'; el.append(box)
    const draw = (focus) => {
      const selected = list.filter((b) => chosen.has(b.path) && !blocked(b))
      const failed = initial.failed || [], notice = failed.length ? t('clFailed', { books: bookNames(failed) }) : reason ? t(`e.${reason}`) : ''
      const retry = failed.length && selected.every((b) => failed.some((x) => sameBook(x, b)))
      const d = dict(core.kid('en', w))
      box.innerHTML = `<div class="vw-cl-line"><b>${esc(w)}</b>${d?.ph ? `<small>/${esc(d.ph)}/</small>` : ''}<button data-k="close" aria-label="${t('clClose')}">${ic('x', 14)}</button></div>
        ${notice ? `<p role="alert">${esc(notice)}</p>` : ''}
        <div class="vw-cl-list">${list.map((b, i) => {
          const checked = chosen.has(b.path) || held(b)
          const hint = held(b) ? t('clSaved') : b.readonly ? t('clRead') : b === preferred ? t('clDefault') : ''
          return `<button data-k="${i}" role="checkbox" aria-checked="${!!checked}" ${busy || blocked(b) ? 'disabled' : ''} title="${esc(b.path || t('clAuto'))}">
            ${ic('book-open', 15)}<span>${esc(collectionLabel(b, list))}</span><small>${hint}</small>${checked ? ic('check', 15) : ''}</button>`
        }).join('')}</div>
        <button data-k="new" ${busy ? 'disabled' : ''}>${ic('plus', 15)}${t('clNew')}</button>
        <div class="vw-cl-foot"><button data-k="settings">${ic('settings', 14)}${t('clSet')}</button><button data-k="save" ${busy || !selected.length ? 'disabled' : ''}>${busy ? t('clSaving') : selected.length ? t(retry ? 'clTry' : 'clAdd', { n: selected.length }) : t('clSave')}</button></div>`
      icons(box)
      if (focus != null) box.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true })
      handle?.update?.()
    }
    box.onmousedown = (e) => { if (e.target.closest('button')) e.preventDefault() }
    box.onclick = async (e) => {
      const k = e.target.closest('button')?.dataset.k
      if (!k || closed) return
      if (k === 'close') return close()
      if (k === 'settings') { close(); return collectionSettings() }
      if (busy) return
      if (k === 'new') {
        close()
        return newCollectionDialog(home, preferred && fitsBook(preferred, w) ? preferred.lang : core.guessLang([w]), (b) => {
          chosen.add(b.path); void collectionPicker(home, w, trigger, initial, chosen).catch(collectionError)
        })
      }
      if (k !== 'save') {
        const b = list[+k]; if (!b || blocked(b)) return
        if (chosen.has(b.path)) chosen.delete(b.path); else chosen.add(b.path)
        return draw(e.detail === 0 ? k : undefined)
      }
      const selected = list.filter((b) => chosen.has(b.path) && !blocked(b))
      if (!selected.length) return
      busy = true; draw()
      try {
        const result = await collect(home, w, selected)
        if (!closed) close()
        if (result.failed.length) {
          if (trigger?.signal.aborted && anchored) return say(t('clFailed', { books: bookNames(result.failed) }), { level: 'warning' })
          if (!S.gone && root() === home) await collectionPicker(home, w, trigger, result)
        } else collectionFeedback(trigger, result.saved)
      } catch (err) { close(); collectionError(err) }
    }
    draw()
    if (anchored && document.activeElement === trigger.anchor) box.querySelector('[role=checkbox]:enabled, [data-k=new]')?.focus()
    return cleanup
  }
  if (anchored) {
    handle = ctx.ui.popover(trigger.anchor, { mount, label: t('clChoose'), side: 'top', align: 'end' })
    trigger.signal.addEventListener('abort', close, { once: true })
  } else handle = ctx.ui.openDialog({ title: t('clChoose'), mount, actions: [{ label: t('cancel') }] })
}
async function captureWord({ text, trigger }) {
  const home = root()
  try {
    const w = selectedWord(text)
    await booksReady(); collectionHome(home)
    if (trigger?.secondary || (!trigger && collectionChoices(w).list.length > 1)) {
      await collectionLock(() => collectionsNow(home))
      if (!trigger?.signal.aborted) await collectionPicker(home, w, trigger)
      return
    }
    const result = await collect(home, w)
    if (result.reason || result.failed.length) {
      if (trigger?.signal.aborted) return say(result.reason ? t(`e.${result.reason}`) : t('clFailed', { books: bookNames(result.failed) }), { level: 'warning' })
      await collectionPicker(home, w, trigger, result)
    }
    else collectionFeedback(trigger, result.saved)
  } catch (e) { if (!S.gone) collectionError(e) }
}
