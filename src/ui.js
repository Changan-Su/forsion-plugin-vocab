// ── 画面 ──────────────────────────────────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',')
const ic = (n, s) => `<s data-ic="${n}" data-s="${s || 16}" style="text-decoration:none;display:contents"></s>`
// 宿主词表里没有的几个，线条取自 lucide（ISC 许可）
const LUCIDE = {
  'volume-off': '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
  back: '<path d="m15 18-6-6 6-6"/>', ear: '<path d="M6 8.500a6.500 6.500 0 1 1 13 0c0 6-6 6-6 10a3.500 3.500 0 1 1-7 0"/><path d="M15 8.500a2.500 2.500 0 0 0-5 0v1a2 2 0 1 1 0 4"/>',
  keyboard: '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
  headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  'search-check': '<path d="m8 11 2 2 4-4"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  activity: '<path d="M22 12h-2.480a2 2 0 0 0-1.930 1.460l-2.350 8.360a.250.250 0 0 1-.480 0L9.240 2.180a.250.250 0 0 0-.480 0l-2.350 8.360A2 2 0 0 1 4.490 12H2"/>',
  mic: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
  'text-cursor-input': '<path d="M12 20h-1a2 2 0 0 1-2-2 2 2 0 0 1-2 2H6"/><path d="M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7"/><path d="M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1"/><path d="M6 4h1a2 2 0 0 1 2 2 2 2 0 0 1 2-2h1"/><path d="M9 6v12"/>',
}
function icons(at) {
  for (const n of at.querySelectorAll('[data-ic]')) {
    const k = n.dataset.ic, z = +n.dataset.s
    if (LUCIDE[k]) n.innerHTML = `<svg width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LUCIDE[k]}</svg>`
    else { const s = ctx.ui.icon(k, { size: z }); if (s) n.replaceChildren(s) }
  }
}
const L = (lang) => core.LANGS[lang] || { zh: lang, en: lang, s: lang, S: lang.toUpperCase(), tag: lang }
const langName = (lang) => L(lang)[uiLang()], langMark = (lang) => (uiLang() === 'zh' ? L(lang).s : L(lang).S)
const shade = (b) => `c${([...b.path].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 5) + 1}`
const bar = (p) => `<div class="vw-bar"><i style="width:${Math.round(p * 100)}%"></i></div>`
const disp = (x) => x.art + x.w
const exHtml = (x) => { if (!x.ex) return ''; const [a, w, z] = core.splitEx(x.ex, x.w); return `<div class="vw-ex"><p lang="${x.lang}">${esc(a)}${w ? `<b>${esc(w)}</b>` : ''}${esc(z)}</p></div>` }
const pairs = (list) => list.map((p) => `<div class="vw-pair"><b>${esc(p[0])}</b><span>${esc(p[1])}</span></div>`).join('')
const title = (x) => `${x.lang === 'ja' && x.ph ? `<div class="vw-kana" lang="ja">${esc(x.ph)}</div>` : ''}<h1 class="vw-w" lang="${x.lang}">${esc(disp(x))}</h1>`
const means = (x) => `<div class="vw-means">${x.m.map((k, i) => `<div><small>${esc(k.pos)}</small><span class="${i ? 'n' : ''}">${i ? esc(k.m) : `<b>${esc(k.m)}</b>`}</span></div>`).join('')}</div>`
const picBy = (p) => (p.from === 'own' ? t('picMine') : p.from === 'book' ? t('picBook') : [p.src, p.lic, p.by].filter(Boolean).join(' · '))
/** 配图。没有就什么都不画，也不留空位。 */
function fig(x) {
  const p = picFor(x), src = p && picSrc(p); if (!src) return ''
  const by = picBy(p)
  return `<figure class="vw-fig"><img src="${esc(src)}" data-pic="${esc(picKeyOf(p))}" alt="${esc(disp(x))}" draggable="false"><button class="sw" data-a="swap" data-id="${esc(x.id)}" aria-label="${t('swap')}"><span>${t('swap')}</span></button><figcaption>${p.url && p.from === 'net' ? `<button data-go="${esc(p.url)}" title="${esc(by)}">${esc(by)}</button>` : esc(by)}</figcaption></figure>`
}
function phon(x) {
  const v = ic('volume', 15), ph = x.lang !== 'ja' && x.ph ? `/${esc(x.ph)}/` : '', one = (tag, s, sm) => `<button data-a="say" data-l="${tag}" aria-label="${t('play')} ${esc(sm || '')}">${sm ? `<small>${sm}</small>` : ''}${s}${v}</button>`
  const uk = x.lang === 'en' && voiceFor('en-GB'), us = x.lang === 'en' && voiceFor('en-US')
  const plain = ph ? `<span style="padding:0 8px;line-height:28px">${ph}</span>` : ''
  // 音标是哪国读法说不准（词典里的偏英式），不挂在「美」「英」哪一边
  if (uk && us) return `<div class="vw-ph">${plain}${one('en-US', '', t('us'))}${one('en-GB', '', t('uk'))}</div>`
  if (!env.voice(x.lang)) return plain && `<div class="vw-ph">${plain}</div>`
  return `<div class="vw-ph">${one(L(x.lang).tag, ph)}</div>`
}
const canSay = () => { const x = study.word(), q = study.q; return !!x && env.voice(x.lang) && core.canSay(q.kind, q.phase) }

// ── 两侧的开合。开始学习时左栏收起、资料关掉，学完还原。收起过这件事记在设置里，学到一半关掉窗口，下次打开也会还原 ──
const desktop = () => !!ctx.viewLocations?.includes('bottom')
let info = null, mainView = null, mainBox = null
/** 宿主打开右栏时会把焦点带过去，那样空格和 I 就不灵了。还给答题区；已经点进笔记的不抢。 */
const refocus = () => [0, 80, 260].forEach((ms) => setTimeout(() => { const a = document.activeElement; if (info?.isOpen && mainBox && !mainBox.contains(a) && !a?.closest?.('[contenteditable="true"],input,textarea,select')) mainBox.focus({ preventScroll: true }) }, ms))
function onStudyStart() { closeInfo(); if (desktop() && S.nav) { void saveSet({ left: true }); ctx.closeView?.('nav', { collapse: true }) } }
function onStudyEnd() { closeInfo(); leftBack() }
function leftBack() { if (S.set.left && !study.g) { void saveSet({ left: false }); ctx.openView('nav', { location: 'left' }) } }
const closeInfo = () => { info?.close(); info = null }
function toggleInfo() {
  if (info?.isOpen) return closeInfo()
  try { info = mainView?.extendView?.open({ id: 'info', title: () => t('info'), side: 'right', mount: mountInfo, onClose: () => { info = null; redraw() } }) || null; refocus() } catch { info = null }
  redraw()
}
async function begin(kind, force, list) { if (!(await study.start(kind, force, list))) return false; S.page = 'learn'; if (kind !== 'try') onStudyStart(); redraw(); return true }
function goto(page) { study.turn++; if (study.g) study.finish(true); S.page = page; if (page === 'modes') void micCheck(); if (page === 'progress') A.day = ''; redraw() }

// ── 各页 ──
const top = (mid = '', right = '', back = 'home') => `<div class="vw-top">${back ? `<button class="vw-btn sq" data-a="${back}" aria-label="${t('back')}">${ic('back', 18)}</button>` : ''}${mid}<div class="sp"></div>${right}</div>`
const autoBtn = (x) => (env.voice(x.lang) ? `<button class="vw-btn" data-a="auto" aria-pressed="${!!S.set.auto}" aria-label="${t('auto')}" title="${t(S.set.auto ? 'autoOn' : 'autoOff')}" ${S.set.auto ? 'data-on' : ''}>${ic(S.set.auto ? 'volume' : 'volume-off')}<span class="lb">${t('auto')}</span></button>` : '')
const foot = (btns, keys = '') => `<div class="vw-foot"><div>${btns}</div><div class="vw-keys">${keys}</div></div>`
/** 选项。选释义的一行一个，选单词的两列；答完，选错的那个后面写出它的另一面。 */
function optsHtml(q) {
  const dn = q.phase !== 'ask', tg = dn ? 'div' : 'button', word = core.KINDS[q.kind].pick === 'word', lang = study.word().lang
  const face = (o) => (word ? `<span lang="${lang}">${esc(o.w)}</span>` : `<small>${esc(o.pos)}</small><span>${esc(o.m)}</span>`)
  return `<div class="vw-opts${word ? ' two' : ''}">${q.opts.map((o, i) => { const r = !dn ? '' : o.id === q.id ? 'ok' : i === q.pick ? 'no' : 'dim'; return `<${tg} class="vw-opt" ${dn ? '' : `data-pick="${i}"`} ${r ? `data-r="${r}"` : ''} ${!dn && q.cut.includes(i) ? 'data-cut tabindex="-1"' : ''}><kbd>${i + 1}</kbd>${face(o)}${r === 'no' ? `<em>${esc(word ? o.m : o.w)}</em>` : r === 'ok' ? ic('check', 18) : ''}</${tg}>` }).join('')}</div>`
}
function slots(q, x) { // 一格一个字母，连字符和撇号不用打
  const isL = (c) => /[\p{L}\p{N}]/u.test(c), val = [...core.letters(q.v)], ans = [...x.w].filter(isL), show = q.phase === 'done' ? ans : val, bad = q.phase === 'retype' && q.shown
  let i = -1
  const cells = [...x.w].map((c) => { if (!isL(c)) return `<s class="fix">${esc(c)}</s>`; i++; const got = show[i] || '', r = q.phase === 'done' ? 'ok' : bad ? (got && core.fold(got) === core.fold(ans[i]) ? 'ok' : 'no') : ''; return `<s ${r ? `data-r="${r}"` : i === val.length ? 'data-cur' : ''}>${esc(got)}</s>` }).join('')
  return `<label class="vw-slots">${cells}${q.phase === 'done' ? '' : `<input class="vw-key" data-k="key" value="${esc(q.v)}" maxlength="${ans.length + 8}" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label="${t(`t_${q.kind}`)}" ${bad ? 'readonly' : ''}>`}</label>`
}
const wide = (x) => x.lang === 'ja' || x.lang === 'ko' || core.letters(x.w).length > 18
const typer = (q, x) => (wide(x) ? `<input class="vw-key vw-inp" data-k="key" lang="${x.lang}" value="${esc(q.phase === 'done' ? (q.r === 'ok' && !q.redo ? q.v || x.w : x.w) : q.v)}" ${q.phase === 'done' ? 'data-r="ok" readonly' : q.shown ? 'data-r="no" readonly' : ''} spellcheck="false" autocomplete="off" aria-label="${t(`t_${q.kind}`)}" placeholder="${x.lang === 'ja' ? t('jaP') : ''}">` : slots(q, x))
function typeRes(q, x) {
  const full = `<b lang="${x.lang}">${esc(disp(x))}</b>${x.lang === 'ja' && x.ph ? `<span class="vw-mut">${esc(x.ph)}</span>` : ''}`
  if (q.phase === 'done') return `<span class="g">${ic('check', 18)}${t('right1')}</span>${full}`
  return q.phase === 'retype' ? `<span class="vw-mut">${q.r === 'near' && q.shown ? `${t('near1')}　` : ''}${t('correct')}</span>${full}` : ''
}
const sense = (k) => `${k.pos ? `${k.pos} ` : ''}${core.brief(k.m)}`
/** 例句里把这个词换成一道横线。没有能挖的例句返回空。 */
const gapped = (x) => { const g = core.gapOf(x); return g ? `<span lang="${x.lang}">${esc(g.a)}<i></i>${esc(g.b)}</span>` : '' }
const first = (x) => `${esc([...(x.lang === 'ja' && x.ph ? x.ph : x.w)][0])}…`
// 每种题的画法，键和 core.KINDS 对应。没答完时页面里不出现答案（选项里的单词除外），图也不写出处：出处里可能就有这个词
const BODY = {
  mean: (q, x) => `<div class="vw-head">${title(x)}${phon(x)}<div class="vw-hintline">${q.hint && q.phase === 'ask' ? exHtml(x) : ''}</div></div>${optsHtml(q)}`,
  audio: (q, x) => `<div class="vw-head vw-ctr">${q.phase === 'ask' ? `<p class="vw-qt">${t('q_audio')}</p>` : `<div>${title(x)}</div>`}<button class="vw-big" data-a="say" aria-label="${t('play')}">${ic('volume', 38)}</button><div class="vw-hintline" style="margin:0">${q.hint && q.phase === 'ask' ? first(x) : ''}</div></div>${optsHtml(q)}`,
  pic: (q, x) => { const p = picFor(x), src = p && picSrc(p), dn = q.phase !== 'ask'; return `<div class="vw-head vw-ctr pic"><p class="vw-qt">${t('q_pic')}</p>${src ? `<img class="vw-qpic" src="${esc(src)}" data-pic="${esc(picKeyOf(p))}" alt="" draggable="false">` : ''}<div class="vw-hintline">${q.hint || dn || !src ? `<span ${q.hint ? '' : 'class="vw-late"'}>${esc(sense(x.m[0]))}</span>` : ''}${dn && src ? `<small class="vw-late">${esc(picBy(p))}</small>` : ''}</div></div>${optsHtml(q)}` },
  word: (q, x) => `<div class="vw-head low"><p class="vw-qt">${t('q_word')}</p><h1 class="vw-sp-m big"><small>${esc(x.m[0].pos)}</small>${esc(core.brief(x.m[0].m))}</h1>${x.m.length > 1 ? `<div class="vw-sp-s">${x.m.slice(1, 3).map((k) => esc(sense(k))).join('　')}</div>` : ''}<div class="vw-hintline vw-sp-s">${q.hint && q.phase === 'ask' ? gapped(x) || first(x) : ''}</div></div>${optsHtml(q)}`,
  type: (q, x) => `<div class="vw-head low"><h1 class="vw-sp-m"><small>${esc(x.m[0].pos)}</small>${esc(x.m[0].m)}</h1>${typer(q, x)}<div class="vw-sp-r">${typeRes(q, x)}</div></div><div style="flex:1"></div>`,
  cloze: (q, x) => { const g = core.gapOf(x); return `<div class="vw-head low"><p class="vw-sent" lang="${x.lang}">${esc(g.a)}${typer(q, x)}${esc(g.b)}</p><div class="vw-sp-s">${esc(sense(x.m[0]))}</div><div class="vw-sp-r">${typeRes(q, x)}</div></div><div style="flex:1"></div>` },
  dict: (q, x) => `<div class="vw-head low vw-ctr"><p class="vw-qt">${t('q_dict')}</p><button class="vw-big" data-a="say" aria-label="${t('play')}">${ic('volume', 38)}</button>${typer(q, x)}<div class="vw-sp-r">${typeRes(q, x)}${q.phase === 'done' ? `<span class="vw-mut">${esc(sense(x.m[0]))}</span>` : ''}</div></div><div style="flex:1"></div>`,
  speak: (q, x) => { const p = core.phraseOf(x), said = q.sp === 'ok' ? `<span class="g">${ic('check', 18)}${t('sp_ok')}</span>` : q.sp === 'miss' ? `<span>${t('sp_miss', { w: esc(x.w) })}</span>` : q.sp === 'wait' ? `<span class="vw-mut">${t('sp_wait')}</span>` : /^no/.test(q.sp || '') ? `<span>${t(`sp_${q.sp}`)}</span>` : ''; return `<div class="vw-head vw-ctr aloud"><p class="vw-qt">${t('q_speak')}</p><h1 class="vw-phr" lang="${x.lang}">${esc(p.a)}<b>${esc(p.w)}</b>${esc(p.b)}</h1><div class="vw-wave" ${q.sp === 'rec' ? 'data-on' : ''}>${'<i></i>'.repeat(13)}</div><div class="vw-sp-r">${said}</div><div class="vw-said">${env.voice(x.lang) ? `<button class="vw-btn fill" data-a="say" ${q.sp === 'rec' ? 'disabled' : ''}>${ic('volume', 15)}${t('sp_demo')}</button>` : ''}${mic.mine ? `<button class="vw-btn fill" data-a="mine">${t('sp_mine')}</button>` : ''}</div></div><div style="flex:1"></div>` },
}
function footOf(q) {
  if (q.phase === 'done') return foot(`<button class="vw-btn lg vw-hide" data-a="info" ${info?.isOpen ? 'data-on' : ''}>${ic('book-open')}${t('info')}</button><button class="vw-pri" data-a="go">${t('go')}</button>`, t(canSay() ? 'kDone' : 'kDoneM'))
  if (q.phase === 'retype') return foot(`<button class="vw-txt" data-a="skip">${t('skip')}</button><button class="vw-pri" data-a="submit">${t(q.shown ? 'retype' : 'check')}</button>`, t('kRe'))
  const typed = core.KINDS[q.kind].typed
  if (study.g.items) return foot(`<button class="vw-txt" data-a="reveal">${t('skip')}</button>${typed ? `<button class="vw-pri" data-a="submit">${t('check')}</button>` : ''}`, t(q.kind === 'dict' && !wide(study.word()) ? 'kDict' : typed ? 'kType' : 'kExam'))
  if (core.KINDS[q.kind].aloud) return foot(`<button class="vw-txt" data-a="pass">${t('sp_pass')}</button><button class="vw-pri" data-a="speak" ${q.sp === 'wait' ? 'disabled' : ''}>${ic('mic')}${t(q.sp === 'rec' ? 'sp_end' : q.sp && q.sp !== 'wait' ? 'sp_more' : 'sp_go')}</button>`, t(q.sp === 'rec' ? 'kRec' : canSay() ? 'kSpeak' : 'kSpeakM'))
  return foot(`<button class="vw-txt" data-a="hint">${t('hint')}</button><button class="vw-txt" data-a="reveal">${t('reveal')}</button>${typed ? `<button class="vw-pri" data-a="submit">${t('check')}</button>` : ''}`, t(q.kind === 'dict' && !wide(study.word()) ? 'kDict' : typed ? 'kType' : canSay() ? 'kAsk' : 'kAskM'))
}
const extraHtml = (x) => (x.extra.length ? pairs(x.extra) : '')
/** 正在背的这本现在出不了这种题，返回原因那条文案；能出返回空。 */
function kindOff(k) {
  const b = book(), d = core.KINDS[k]; if (!b) return ''
  if (d.sound && !env.voice(b.lang)) return 'd_audioNo'
  if (d.aloud) return !SPEAK_LANGS.includes(b.lang) ? 'd_speakLang' : mic.ready === false ? 'd_speakNo' : b.words.some((x) => core.phraseOf(x)) ? '' : 'd_clozeNo'
  return ['pic', 'cloze'].includes(k) && !b.words.some((x) => d.can(x, env)) ? `d_${k}No` : ''
}
/** 一排里选一个。list：[值, 文字, 数量, 不能选]。选中的底色单独一层，换选项时从旧位置滑过去。 */
const seg = (name, list, val) => `<div class="vw-seg" role="group">${list.map(([v, s, n, off]) => `<button data-${name}="${v}" data-k="${name}${v}" aria-pressed="${v === val}" ${v === val ? 'data-on' : ''} ${off ? 'disabled' : ''}>${v === val ? '<u></u>' : ''}<span>${s}${n === undefined ? '' : `<small>${fmt(n)}</small>`}</span></button>`).join('')}</div>`
const KIND_AT = Object.fromEntries(Object.keys(core.KINDS).map((k, i) => [k, i]))
const PAGE = {
  home() {
    const b = book(), c = counts(), d = new Date(), loc = uiLang() === 'zh' ? 'zh-CN' : 'en-US', gone = !S.nav || !desktop(), lack = b ? b.words.filter((x) => !core.usable(x)).length : 0
    return `<div class="vw-in vw-home" ${gone ? 'data-dock' : ''}><div style="position:absolute;left:0;right:0;top:0">${top('', `<button class="vw-btn sq" data-a="look" aria-label="${t('more')}">${ic('more')}</button>`, '')}</div><div class="vw-date vw-card"><b>${d.toLocaleDateString(loc, { month: 'long', day: 'numeric' })}</b><span>${d.toLocaleDateString(loc, { weekday: 'long' })} · ${c.streak ? t('streak', { n: c.streak }) : t('firstDay')}</span></div>
      <div class="vw-two"><button class="vw-card" data-a="learn"><i>${t('learn')}<small>${esc(b?.name || '')}</small></i><b>${c.new}</b><em>${t('todo')}</em>${!c.new && c.fresh ? `<u>${t('allDone')} · ${t('moreGroup')}</u>` : lack ? `<u>${t('needMean', { n: lack })}</u>` : ''}</button><button class="vw-card" data-a="review"><i>${t('review')}</i><b>${c.review}</b><em>${t('todo')}</em>${c.later ? `<u>${t('later', { n: c.later })}</u>` : ''}</button></div>
      ${askPics() ? `<div class="vw-ask vw-card"><span>${t('askPics')}</span><button class="vw-btn" data-a="nopics">${t('askNo')}</button><button class="vw-btn fill" data-a="yespics">${t('askYes')}</button></div>` : ''}${gone ? `<div class="vw-dock vw-card">${[['books', 'book-open'], ['modes', 'list-checks'], ['exam', 'search-check'], ['progress', 'activity']].map((a) => `<button class="vw-btn" data-a="${a[0]}">${ic(a[1])}${t(a[0])}</button>`).join('')}</div>` : ''}${warn()}</div>`
  },
  learn() {
    const { g, q } = study; if (!q) return ''
    const x = study.word(), [at, n] = core.steps(g), tr = g.kind === 'try'
    if (g.items) return `<div class="vw-in">${top(`<span class="vw-num vw-mut">${t('exRest', { n: g.items.length - g.at })}</span>${bar(g.at / g.items.length)}`, '', 'quit')}<div class="vw-col">${BODY[q.kind](q, x)}${footOf(q)}</div></div>`
    const mid = tr ? `<b>${t(`t_${q.kind}`)}</b>` : `<span class="vw-num vw-mut">${g.tail ? `${t('t_type')}　` : ''}${at} / ${n}</span>${bar(at / n)}`
    const head = top(mid, autoBtn(x) + (study.g.dry ? '' : `<button class="vw-btn" data-a="easy">${ic('check')}<span class="lb">${t('easy')}</span></button>`) + (tr ? '' : `<button class="vw-btn sq" data-a="cardmode" aria-label="${t('more')}">${ic('more')}</button>`), 'quit')
    if (q.phase !== 'card') return `<div class="vw-in">${head}<div class="vw-col">${BODY[q.kind](q, x)}${footOf(q)}</div></div>`
    const more = extraHtml(x), side = !!info?.isOpen, open = !side && more && (S.set.rich || narrow())
    return `<div class="vw-in">${head}<div class="vw-col"><div class="vw-scroll" data-keep="card"><div class="vw-chead"><div>${title(x)}${phon(x)}${means(x)}</div>${fig(x)}</div>${x.ex ? `<div class="vw-c vw-card">${exHtml(x)}</div>` : ''}${open ? `<div class="vw-sec">${t('extra')}</div><div class="vw-c vw-card vw-stack">${more}</div>` : ''}</div>
      ${foot(`<button class="vw-btn lg" data-a="info" ${side ? 'data-on' : ''}>${ic('book-open')}${t('info')}</button><button class="vw-pri" data-a="next">${t('next')}</button>`, t(canSay() ? 'kCard' : 'kCardM'))}</div></div>`
  },
  summary() {
    const l = study.last; if (!l) return PAGE.home()
    const c = counts(), again = l.kind === 'drill' ? 0 : l.kind === 'review' ? c.review : c.fresh
    return `<div class="vw-in">${top()}<div class="vw-col" style="max-width:728px"><div class="vw-head" style="padding-top:max(10px,5cqh);padding-bottom:26px"><h1 class="vw-h">${t(l.kind === 'new' ? 'sumT' : l.kind === 'drill' ? 'sumDr' : 'sumRev')}</h1><div class="vw-mut" style="margin-top:7px">${t('sumS', { n: l.rows.length, m: l.rows.filter((r) => r.wrong).length })}</div></div>
      <div class="vw-scroll" style="flex:0 1 auto" data-keep="sum"><div class="vw-sum vw-card">${l.rows.map((r) => `<div><b>${esc(r.w)}</b><span>${r.easy ? t('easy') : r.wrong ? t('miss', { n: r.wrong }) : r.hint ? t('hinted') : r.near ? t('neared') : ''}</span><em>${l.kind === 'drill' ? '' : r.easy ? t('dueE') : r.days === 1 ? t('due1') : t('dueN', { n: r.days })}</em></div>`).join('')}</div></div>
      <div class="vw-foot" style="margin-top:auto"><div class="vw-meta vw-mut vw-num" style="min-height:0">${warnText() || t('leftN', { a: c.new, b: c.review })}</div><div><button class="${again ? 'vw-btn fill lg' : 'vw-pri'}" data-a="home">${t('rest')}</button>${again ? `<button class="vw-pri" data-a="again">${t('again')}</button>` : ''}</div></div></div></div>`
  },
  exam() {
    const list = Object.fromEntries(['today', 'book', 'miss'].map((s) => [s, scopeWords(s)])); if (!list[X.scope].length) X.scope = Object.keys(list).find((s) => list[s].length) || X.scope
    const words = list[X.scope], can = Object.entries(core.KINDS).filter(([, d]) => !d.aloud).map(([k, d]) => [k, d, words.some((x) => d.can(x, env))]), ks = examKinds(), n = core.examItems(examWords(words), ks, X.n, env).length
    const head = `<h1 class="vw-h" data-seq>${t('exT')}</h1><p class="vw-mut" style="margin:6px 0 28px" data-seq>${t('exD')}</p>`, wrap = (s) => `<div class="vw-in">${top()}<div class="vw-page" data-keep="exam"><div class="vw-wrap" style="max-width:640px">${head}${s}</div></div></div>`
    if (!words.length) return wrap(`<p data-seq>${t('exEmpty')}</p><button class="vw-pri" data-a="learn" style="margin-top:14px" data-seq>${t('learn')}</button>`)
    return wrap(`<div class="vw-f" data-seq><label>${t('scope')}</label>${seg('sc', Object.keys(list).map((s) => [s, t(`sc_${s}`), list[s].length, !list[s].length]), X.scope)}</div>
      <div class="vw-f" data-seq><label>${t('kinds')}</label><div class="vw-chips">${can.map(([k, d, ok]) => `<button data-xk="${k}" data-k="xk${k}" aria-pressed="${!!(X.kinds[k] && ok)}" ${X.kinds[k] && ok ? 'data-on' : ''} ${ok ? '' : 'disabled'}>${ic(d.icon, 15)}${t(`t_${k}`)}</button>`).join('')}</div><div class="vw-faint vw-meta" style="margin-top:9px">${t('noScore')}</div></div>
      <div class="vw-f" data-seq><label>${t('exN')}</label>${seg('xn', [[10, '10'], [20, '20'], [0, t('all')]], X.n)}</div>
      <div class="vw-xgo" data-seq><button class="vw-pri" data-a="xstart" ${n ? '' : 'disabled'}>${t('start')}</button><span class="vw-mut vw-num" data-n="${n}">${n ? t('exWill', { n: fmt(n) }) : t(ks.length ? 'exNoKind' : 'exPick')}</span></div>`)
  },
  examdone() {
    const e = study.exam; if (!e) return PAGE.exam()
    const ok = e.ans.filter((a) => a.ok).length, bad = [...Map.groupBy(e.ans.filter((a) => !a.ok), (a) => a.id)], ks = Object.keys(core.KINDS).filter((k) => e.ans.some((a) => a.kind === k)), w = warnText()
    return `<div class="vw-in">${top()}<div class="vw-page" data-keep="examdone"><div class="vw-wrap" style="max-width:728px;padding-top:4cqh"><h1 class="vw-h vw-num" data-seq>${t('exR', { a: ok, b: e.ans.length })}</h1><p class="vw-mut" style="margin:7px 0 24px" data-seq>${e.ans.length < e.all ? `${t('exPart', { n: fmt(e.all) })} ` : ''}${t('exRule')}</p>
      <div class="vw-card vw-xr vw-num" data-seq>${ks.map((k) => { const l = e.ans.filter((a) => a.kind === k); return `<div data-xr="${k}"><span>${t(`t_${k}`)}</span><span class="vw-mut">${l.filter((a) => a.ok).length} / ${l.length}</span></div>` }).join('')}</div>
      ${bad.length ? `<div class="vw-sec" style="margin-top:26px" data-seq>${t('exWrong')}</div><div class="vw-card" data-seq>${bad.map(([id, l]) => { const x = e.words.get(id); return `<div class="vw-xw"><b lang="${x.lang}">${esc(disp(x))}</b><span class="vw-mut">${esc(sense(x.m[0]))}</span><em>${t('yourAns', { w: esc([...new Set(l.map((a) => a.got || t('blank')))].join(uiLang() === 'zh' ? '、' : ', ')) })}</em></div>` }).join('')}</div>` : `<p class="vw-mut" style="margin-top:22px" data-seq>${t('exAll')}</p>`}</div></div>
      <div class="vw-foot">${w ? `<div class="vw-meta vw-mut" style="min-height:0">${esc(w)}</div>` : ''}<div>${bad.length ? `<button class="vw-btn fill lg" data-a="home">${t('done')}</button><button class="vw-pri" data-a="redo">${t('redo')}</button>` : `<button class="vw-pri" data-a="home">${t('done')}</button>`}</div></div></div>`
  },
  progress() {
    const b = book(), day = today(); if (A.day !== day) void readAnswers()
    const loc = uiLang() === 'zh' ? 'zh-CN' : 'en-US', name = (d, o) => new Date(`${d}T00:00:00`).toLocaleDateString(loc, o), wrap = (s) => `<div class="vw-in">${top()}<div class="vw-page" data-keep="progress"><div class="vw-wrap" style="max-width:828px"><h1 class="vw-h" style="margin-bottom:18px" data-seq>${t('progress')}</h1>${s}</div></div></div>`
    if (!S.days.size && ![...S.cards.values()].some((c) => c.s > 0)) return wrap(`<p data-seq>${t('pgEmpty')}</p><button class="vw-pri" data-a="learn" style="margin-top:14px" data-seq>${t('learn')}</button>`)
    const d = done(), a = learnedOf(b), n = b.words.length, box = (s, cls = '') => `<div class="vw-p vw-card ${cls}" data-seq>${s}</div>`
    const rate = Object.entries(A.v?.kinds || {}).map(([k, x]) => ({ k, ...x, p: x.ok < x.n ? Math.min(99, Math.round((100 * x.ok) / x.n)) : 100 })).sort((x, y) => KIND_AT[x.k] - KIND_AT[y.k]), low = rate.filter((x) => x.p < 100).sort((x, y) => x.ok / x.n - y.ok / y.n).find((x) => kindWords(x.k).length)
    const miss = scopeWords('miss').slice(0, 5), cal = core.monthOf(day), week = weekAhead(), most = Math.max(...week, 1), run = core.streak(S.days, day)
    return wrap(`<div class="vw-grid vw-num">
      ${box(`<h3>${t('current')}</h3><div class="vw-now"><div class="vw-cover ${shade(b)}"><b>${esc(b.name)}</b></div><div><strong>${esc(b.name)}</strong>${bar(n ? a / n : 0)}<span class="vw-meta vw-mut">${t('learnedN', { a: fmt(a), b: fmt(n) })}</span></div></div>`)}
      ${box(`<h3>${t('today')}</h3><div class="vw-3"><div><b>${fmt(d.new.size)}</b><span>${t('learn')}</span></div><div><b>${fmt(d.review.size)}</b><span>${t('review')}</span></div><div><b data-mins="${A.v ? 1 : ''}">${A.v ? `${fmt(Math.ceil(A.v.ms / 6e4))}<small>${t('minU')}</small>` : '–'}</b><span>${t('mins')}</span></div></div>`)}
      ${box(`<h3>${t('rate')}</h3>${A.bad ? `<p class="vw-mut">${t('rateBad')}</p>` : A.v && !rate.length ? `<p class="vw-mut">${t('rateNone')}</p>` : `<div class="vw-rate">${rate.map((x) => `<div data-rate="${x.k}" title="${x.ok} / ${x.n}"><span>${t(`t_${x.k}`)}</span>${bar(x.p / 100)}<em>${x.p}%</em><span>${x === low ? `<button class="vw-btn fill" data-drillk="${x.k}" data-k="drillk">${t('toDrill')}</button>` : ''}</span></div>`).join('')}</div>`}`, 'wide')}
      ${box(`<h3>${t('sc_miss')}</h3>${miss.length ? `<div class="vw-fg">${miss.map((x) => `<div><b lang="${x.lang}">${esc(disp(x))}</b><span>${t('miss', { n: S.cards.get(x.id).miss })}</span></div>`).join('')}<button class="vw-btn fill lg" data-a="drill" data-k="drill">${t('drill')}</button></div>` : `<p class="vw-mut">${t('missNone')}</p>`}`, 'wide')}
      ${box(`<h3><span>${name(day, { month: 'long' })}</span>${run ? `<span>${t('streak', { n: run })}</span>` : ''}</h3><div class="vw-cal">${Array.from({ length: 7 }, (_, i) => `<i>${name(`2024-01-0${i + 1}`, { weekday: 'narrow' })}</i>`).join('')}${'<u></u>'.repeat(cal.lead)}${cal.days.map((x, i) => `<span ${x === day ? 'data-t aria-current="date"' : ''} ${S.days.has(x) ? 'data-d' : ''}>${i + 1}</span>`).join('')}</div>`)}
      ${box(`<h3>${t('week')}</h3><div class="vw-bars">${week.map((x, i) => `<div>${fmt(x)}<i style="--h:${x / most}"></i><span>${name(core.addDays(day, i + 1), { weekday: 'short' })}</span></div>`).join('')}</div>`, 'col')}</div>`)
  },
  modes: () => `<div class="vw-in">${top()}<div class="vw-page"><div class="vw-wrap" style="max-width:720px"><h1 class="vw-h">${t('modes')}</h1><p class="vw-mut" style="margin:6px 0 20px">${t('modesNote')}</p><div class="vw-card vw-rows">${Object.entries(core.KINDS).map(([k, d]) => { const mute = kindOff(k), on = d.always || S.set.on[k]; return `<div class="vw-row">${ic(d.icon, 18)}<span><b>${t(`t_${k}`)}</b><small>${t(mute || `d_${k}`)}</small></span>${mute ? '' : `<button class="vw-btn" data-try="${k}">${t('try1')}</button>`}<button class="vw-sw" role="switch" aria-checked="${!!on}" aria-label="${t(`t_${k}`)}" data-kd="${k}" ${on ? 'data-on' : ''} ${d.always ? `disabled title="${t('always')}"` : ''}></button></div>` }).join('')}</div></div></div></div>`,
  make: () => `<div class="vw-in">${top(`<div class="vw-seg vw-mt">${[['chat', 'w_chat'], ['list', 'w_list']].map(([k, s]) => `<button data-mt="${k}">${t(s)}</button>`).join('')}</div>`, `<button class="vw-btn" data-a="renew">${ic('new-page')}${t('w_renew')}</button>`, 'books')}<div class="vw-mk vw-card"></div></div>`,
  books: () => `<div class="vw-in">${top()}<div class="vw-page" data-keep="books"><div class="vw-wrap"><div class="vw-ph1"><h1 class="vw-h">${t('books')}</h1><button class="vw-pri" data-a="add" style="min-width:0;padding:0 14px!important">${ic('plus')}${t('addBook')}</button></div>
    <div class="vw-books">${S.books.map((b) => { const n = b.words.length, a = learnedOf(b), cur = b === book(); return `<div class="vw-bk"><button class="vw-cover ${shade(b)}" data-open="${esc(b.path)}"><b>${esc(b.name)}</b><i>${t('words', { n: fmt(n) })}</i><u>${langMark(b.lang)}</u></button><h4><span style="overflow:hidden;text-overflow:ellipsis">${esc(b.name)}</span>${cur ? `<span class="vw-tag">${t('current')}</span>` : ''}</h4>${bar(n ? a / n : 0)}<div class="r vw-num"><span>${fmt(a)} / ${fmt(n)}</span><span style="display:flex;margin-right:-6px">${cur ? '' : `<button class="vw-btn" data-use="${esc(b.path)}">${t('use')}</button>`}<button class="vw-btn sq" data-bm="${esc(b.path)}" aria-label="${t('more')}">${ic('more')}</button></span></div></div>` }).join('')}</div>
    ${packsHtml()}<p class="vw-mut" style="margin:40px 0 0">${t('booksNote')}</p></div></div></div>`,
  words() {
    const b = book(W.path); if (!b) { S.page = 'books'; return PAGE.books() }
    return `<div class="vw-in">${top(`<b>${esc(b.name)}</b><span class="vw-num vw-mut vw-meta vw-hide" style="margin-left:10px">${t('words', { n: fmt(b.words.length) })}</span>`, `<button class="vw-btn sq" data-bm="${esc(b.path)}" aria-label="${t('more')}">${ic('more')}</button>${b === book() ? `<span class="vw-tag" style="margin:0 8px">${t('current')}</span>` : `<button class="vw-pri" data-use="${esc(b.path)}" style="height:30px;min-width:0;padding:0 14px!important">${t('use')}</button>`}`, 'books')}
      <div class="vw-tools"><input class="vw-name" data-k="q" data-in="q" value="${esc(W.q)}" placeholder="${t('search')}" aria-label="${t('search')}"><div data-ctl="filter"></div><div class="sp"></div><button class="vw-btn" data-a="adding" ${W.adding ? 'data-on' : ''}>${ic('plus', 15)}${t('addW')}</button></div>
      ${W.adding ? `<form class="vw-addrow" data-f="add"><input class="vw-name" data-k="aw" data-in="aw" value="${esc(W.aw)}" placeholder="${t('wW')}" aria-label="${t('wW')}" lang="${b.lang}"><input class="vw-name" data-k="am" data-in="am" value="${esc(W.am)}" placeholder="${t(DATA.dict ? 'wM' : 'r_mean')}" aria-label="${t('r_mean')}"><button class="vw-btn fill" style="height:32px">${t('add')}</button></form>` : ''}
      <div class="vw-list" data-keep="list" data-list><div></div></div></div>`
  },
  imp: () => `<div class="vw-in">${top(`<b>${t('imT')}</b>`, '', 'books')}<div class="vw-page" data-keep="imp"><div class="vw-wrap"><div class="vw-imp"><div class="vw-drop"><textarea spellcheck="false" data-k="raw" data-in="raw" aria-label="${t('drop')}" placeholder="${t('drop')}">${esc(I.raw)}</textarea><div><button class="vw-btn fill" data-a="pickfile">${ic('upload', 15)}${t('pick')}</button><span class="vw-mut vw-meta" style="margin-left:6px">${esc(I.file)}</span></div></div>
    <div class="vw-sup"><div class="vw-mut vw-meta">${t('kindsT')}</div>${['txt', 'csv', 'xls', 'anki', 'pack'].map((k) => `<div>${t(`f_${k}`)}<small>${t(`f_${k}D`)}</small></div>`).join('')}</div></div><div class="vw-out">${impHtml()}</div></div></div></div>`,
}
/** 首页那张小卡：有词书、开关没动过、这台设备上用得了，才出现。 */
const askPics = () => S.set.pics === null && S.setOk && P.ok === true && S.books.length > 0 && canPics()
const warnText = () => (S.saveFail ? t('n.save') : S.note || (S.bad ? t('n.bad', { n: S.bad }) : !S.setOk ? t('n.set') : ''))
const warn = () => { const w = warnText(); return w ? `<div class="vw-warn">${esc(w)}</div>` : '' }
let narrow = () => false

// ── 导入页的三步：认格式 → 对列 → 汇总 ──
const I = { raw: '', file: '', r: null, pack: null, name: '', err: '', busy: false, sum: null }
const W = { path: '', q: '', f: 'all', adding: false, aw: '', am: '', rows: [] }
function impSum() { I.sum = I.r ? core.buildImport(I.r, { have: new Set(S.books.flatMap((b) => [...b.byId.keys()])), dict, colName: (n) => t('colN', { n }) }) : null }
function impRead(r, name) { I.r = r; I.err = r ? '' : t('noParse'); if (r) I.name = core.fileName(name || r.name || '') || t('pasted'); impSum() }
async function impFile(f) {
  Object.assign(I, { raw: '', file: f.name, r: null, pack: null, sum: null, err: '', busy: true }); redraw()
  try {
    if (f.size > core.MAX) throw core.fail('too_big')
    const bytes = new Uint8Array(await f.arrayBuffer()), pack = await core.openPack(bytes, f.name), r = pack ? null : await core.parseFile(bytes, f.name)
    if (pack) { I.pack = pack; I.name = pack.pack.name || t('blankName') } else impRead(r, f.name.replace(/\.\w+$/, ''))
  } catch (e) { I.err = errText(e) }
  I.busy = false; redraw()
}
function impHtml() {
  const r = I.r, B = I.sum
  if (I.busy) return `<div class="vw-step"><p>${t('reading')}</p></div>`
  if (I.pack) return packImp()
  if (!r) return I.err ? `<div class="vw-step"><p>${esc(I.err)}</p></div>` : ''
  const li = (k, list) => (list.length ? `<div data-sum="${k}"><b>${t(`m_${k}`, { n: fmt(list.length) })}</b><span class="vw-mut" style="margin-left:10px">${esc([...new Set(list)].slice(0, 6).join(uiLang() === 'zh' ? '、' : ', '))}${new Set(list).size > 6 ? '…' : ''}</span></div>` : ''), cls = (i) => ({ word: 'w', skip: 'skip' })[r.roles[i]] || 'mut'
  return `<div class="vw-step"><h3 style="display:flex;align-items:center;gap:10px">${t('got', { f: r.fmt, c: r.n, r: fmt(r.rows.length) })}<span data-ctl="lang"></span></h3><p>${t('gotS')}</p><div class="vw-tw"><table class="vw-t"><tr>${r.roles.map((q, i) => `<th>${r.head ? `<div style="padding:8px 0 5px">${esc(r.head[i])}</div>` : ''}<div data-ctl="role" data-i="${i}" style="margin:${r.head ? 0 : 8}px 0 8px"></div></th>`).join('')}</tr>${r.rows.slice(0, 6).map((w) => `<tr>${w.map((c, i) => `<td class="${cls(i)}">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>${r.rows.length > 6 ? `<div class="vw-faint vw-meta" style="margin-top:8px">${t('moreRows', { n: fmt(r.rows.length - 6) })}</div>` : ''}</div>
    <div class="vw-step"><div class="vw-card vw-tot">${B.bad ? `<div>${t('needWord')}</div>` : `<div data-sum="total"><b>${t('m_total', { n: fmt(B.words.length) })}</b></div>${li('dup', B.dup)}${li('in', B.inb)}${li('fill', B.filled)}${li('no', B.noM)}`}</div>
    <div style="display:flex;align-items:center;gap:12px;margin-top:16px;flex-wrap:wrap"><input class="vw-name" data-k="name" data-in="name" value="${esc(I.name)}" aria-label="${t('name')}" placeholder="${t('name')}"><button class="vw-pri" data-a="impsave" ${B.bad || !B.words.length || I.saving ? 'disabled' : ''}>${t('saveBook')}</button></div></div>`
}
function packImp() {
  const { pack: p, img } = I.pack, had = packIn(p.uid)?.book, lost = p.words.filter((x) => x.pic && !img.has(x.pic)).length
  return `<div class="vw-step"><h3>${t('packGot', { l: langName(p.lang), n: fmt(p.words.length) })}</h3>${had ? `<p>${t('packIn', { b: esc(had.name) })}</p>` : ''}${lost ? `<p>${t(img.size ? 'packLeft' : 'packNoImg', { n: fmt(lost) })}</p>` : ''}<div class="vw-tw"><table class="vw-t">${p.words.slice(0, 6).map((x) => `<tr><td class="w">${esc(x.w)}</td><td class="mut">${esc(x.mean)}</td></tr>`).join('')}</table></div>${p.words.length > 6 ? `<div class="vw-faint vw-meta" style="margin-top:8px">${t('moreRows', { n: fmt(p.words.length - 6) })}</div>` : ''}</div>
    <div class="vw-step"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><input class="vw-name" data-k="name" data-in="name" value="${esc(I.name)}" aria-label="${t('name')}" placeholder="${t('name')}"><button class="vw-pri" data-a="impsave" ${!p.words.length || I.saving ? 'disabled' : ''}>${t('saveBook')}</button></div></div>`
}
async function impSave() {
  if (I.pack && !I.saving) {
    I.saving = true; redraw()
    try { await addPack({ ...I.pack.pack, name: core.fileName(I.name) || I.pack.pack.name }, async (k) => I.pack.img.get(k)); Object.assign(I, { file: '', pack: null, name: '' }); S.page = 'books' } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }) }
    I.saving = false; return redraw()
  }
  const B = I.sum; if (!B || B.bad || !B.words.length || I.saving) return
  I.saving = true; redraw()
  try { await createBook({ name: I.name, lang: I.r.lang, words: B.words, extra: B.extra }); Object.assign(I, { raw: '', file: '', r: null, sum: null, name: '' }); S.page = 'books' } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }) }
  I.saving = false; redraw()
}
function download(name, text, type = 'text/plain;charset=utf-8', more = '') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); say(t('exported', { f: name }) + more, { key: 'vocab' }) }

// ── 对话框：考试词表、空白词书、已有的数据库 ──
const field = (el, label, node) => { const d = document.createElement('div'), l = document.createElement('label'); l.textContent = label; d.append(l, node); el.append(d) }
const slot = (opts) => { const s = document.createElement('div'); return [s, ctx.ui.mountControl(s, { type: 'select', ...opts })] }
const langOpts = () => Object.keys(core.LANGS).map((k) => ({ value: k, label: langName(k) }))
const EXAMS = [['cet4', 1], ['cet6', 2], ['ky', 4], ['toefl', 8], ['ielts', 16], ['gre', 32]]
async function examDialog() {
  await loadDict()
  const n = new Map(EXAMS.map(([k, bit]) => [k, [...dictMap.values()].filter((d) => d.tag & bit)]))
  const dlg = ctx.ui.openDialog({ title: t('examT'), body: t('examNote'), actions: [{ label: t('cancel') }], mount(el) {
    const box = document.createElement('div'); box.className = 'vwd'; box.style.gap = '0'; el.append(box)
    for (const [k] of EXAMS) {
      const list = n.get(k), name = t(`ex_${k}`), had = S.books.some((b) => b.name === name), ln = document.createElement('div'); ln.className = 'ln'
      ln.innerHTML = `<b>${name}</b><span>${had ? t('examHas') : t('words', { n: fmt(list.length) })}</span><button type="button" class="btn sm" data-ex="${k}">${t('examMake')}</button>`
      const btn = ln.querySelector('button'); btn.disabled = !list.length
      btn.onclick = async () => {
        for (const b of box.querySelectorAll('button')) b.disabled = true
        ln.querySelector('span').textContent = t('making')
        try { await createBook({ name, lang: 'en', words: list.map((d) => ({ w: d.w, mean: d.m, ph: d.ph })) }); S.page = 'books' } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }) }
        dlg.close(); redraw()
      }
      box.append(ln)
    }
  } })
}
function blankDialog() {
  let name = t('blankName'), lang = 'en'
  ctx.ui.openDialog({ title: t('sBlank'), mount(el) {
    const box = document.createElement('div'); box.className = 'vwd'; el.append(box)
    const inp = document.createElement('input'); inp.className = 'vw-name'; inp.value = name; inp.oninput = () => { name = inp.value }
    field(box, t('name'), inp); const [s, c] = slot({ value: lang, label: t('lang'), options: langOpts(), onChange: (v) => { lang = v; c.update({ value: v }) } }); field(box, t('lang'), s)
    setTimeout(() => inp.select(), 30); return () => c.dispose()
  }, actions: [{ label: t('cancel') }, { label: t('create'), primary: true, run: async () => {
    try { W.path = await createBook({ name, lang, words: [], extra: [] }); Object.assign(W, { q: '', f: 'all', adding: true }); S.page = 'words'; redraw() } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }); return false }
  } }] })
}
async function linkDialog() {
  let tables
  try { tables = (await allTables(S.home)).filter((d) => d.kind === 'table' && !core.bookMap(d, S.links[d.path])) } catch (e) { return say(errText(e), { level: 'warning', key: 'vocab' }) }
  if (!tables.length) return say(t('linkNone'), { key: 'vocab' })
  const p = { path: tables[0].path }, texts = (d) => d.columns.filter((c) => ['text', 'url', 'file'].includes(c.base)), T = () => tables.find((d) => d.path === p.path)
  const guess = () => { const d = T(), cs = texts(d), r = core.shape(d.rows.slice(0, 200).map((x) => cs.map((c) => core.clean(core.text(x.cells[c.id])))).filter((x) => x.some(Boolean)), { head: cs.map((c) => c.name) }), at = (k) => (r ? cs[r.roles.indexOf(k)]?.id || '' : ''); Object.assign(p, { word: at('word') || cs[0]?.id || '', mean: at('mean'), ph: at('ph'), ex: at('ex'), pic: at('pic'), lang: r?.lang || 'en' }) }
  guess()
  ctx.ui.openDialog({ title: t('linkT'), body: t('linkNote'), width: 'md', mount(el) {
    const box = document.createElement('div'); box.className = 'vwd'; el.append(box); let ctl = []
    const paint = () => {
      ctl.forEach((c) => c.dispose()); ctl = []; box.replaceChildren()
      const cols = texts(T()).map((c) => ({ value: c.id, label: c.name || '—' })), add = (label, o) => { const [s, c] = slot({ label, ...o }); ctl.push(c); field(box, label, s) }
      add(t('linkDb'), { value: p.path, options: tables.map((d) => ({ value: d.path, label: d.name || d.path })), onChange: (v) => { p.path = v; guess(); paint() } })
      add(t('c_word'), { value: p.word, options: cols, onChange: (v) => { p.word = v; if (p.mean === v) p.mean = ''; paint() } })
      add(t('c_mean'), { value: p.mean, options: [{ value: '', label: t('none') }, ...cols.filter((c) => c.value !== p.word)], onChange: (v) => { p.mean = v; paint() } })
      add(t('lang'), { value: p.lang, options: langOpts(), onChange: (v) => { p.lang = v; paint() } })
    }
    paint(); return () => ctl.forEach((c) => c.dispose())
  }, actions: [{ label: t('cancel') }, { label: t('linkGo'), primary: true, run: async () => {
    if (!p.word) return false
    try { const { path, ...link } = p; for (const k of ['mean', 'ph', 'ex', 'pic']) if (link[k] === link.word) link[k] = ''; await linkBook(path, link); S.page = 'books'; redraw() } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }); return false }
  } }] })
}
const addMenu = (anchor) => ctx.ui.contextMenu({ anchor, align: 'end' }, [
  ...(canWords() ? [{ icon: 'sparkles', label: t('w_make'), run: () => void openMaker() }] : []),
  { icon: 'upload', label: t('sFile'), run: () => goto('imp') }, ...(DATA.dict ? [{ icon: 'graduation-cap', label: t('sExam'), run: () => void examDialog() }] : []),
  { icon: 'database', label: t('sLink'), run: () => void linkDialog() }, { icon: 'new-page', label: t('sBlank'), run: blankDialog },
])
function bookMenu(anchor, path) {
  const b = book(path); if (!b) return
  ctx.ui.contextMenu({ anchor, align: 'end' }, [
    { icon: 'database', label: t('openDb'), run: () => ctx.app.openFile(b.path) },
    { icon: 'download', label: t('expT'), run: () => download(`${core.fileName(b.name)}.txt`, core.toTxt(b)) }, { icon: 'download', label: t('expC'), run: () => download(`${core.fileName(b.name)}.csv`, core.toCsv(b, uiLang())) }, { separator: true }, { icon: 'package', label: t('packMenu'), run: () => packDialog(b) },
  ])
}

// ── 设置 ──
let setRead = false
async function loadSet() {
  try { const d = await ctx.loadData?.(), left = S.set.left; if (d && typeof d === 'object') S.set = { ...DEFAULTS, ...d, on: { ...DEFAULTS.on, ...d.on }, ...(setRead ? { left } : {}) }; setRead = S.setOk = true } catch (e) { S.setOk = false; console.error('[vocab] 设置读不出来', e) }
  redraw(); picSwitched()
}
async function saveSet(patch) {
  if (!setRead && S.setOk) await setReady // 刚启动还没读完就改：等读完再改，不然会被读到的旧值盖掉
  Object.assign(S.set, patch); redraw(); if ('pics' in patch) picSwitched()
  if (!S.setOk) return
  try { await ctx.saveData?.(S.set); bus?.postMessage('set') } catch (e) { console.error('[vocab] 设置没存上', e); say(t('n.set'), { level: 'warning', key: 'vocab' }) }
}
const BGS = ['paper', 'ink', 'none'], pickOf = (list, value, onChange) => ({ value: String(value), options: [...new Set([...list, value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: String(n) })), onChange: (v) => saveSet(onChange(+v)) })
const lookMenu = (anchor) => ctx.ui.contextMenu({ anchor, align: 'end' }, [{ section: t('bg') }, ...BGS.map((k) => ({ label: t(`bg_${k}`), checked: S.set.bg === k, run: () => saveSet({ bg: k }) })), { section: t('daily') }, ...[10, 20, 30, 50].map((n) => ({ label: t('words', { n }), checked: S.set.daily === n, run: () => saveSet({ daily: n }) }))])
const cardMenu = (anchor) => ctx.ui.contextMenu({ anchor, align: 'end' }, [...(study.q?.phase === 'card' && study.word() ? [{ icon: 'image', label: t(picFor(study.word()) ? 'swap' : 'addPic'), run: () => picDialog(study.word()) }] : []), { section: t('mode') }, ...[false, true].map((r) => ({ label: t(r ? 'rich' : 'simple'), checked: S.set.rich === r, run: () => saveSet({ rich: r }) }))])
function mountSettings(page) {
  wake()
  let pic = null
  const draw = () => page.update({ groups: [
    { id: 'set', title: t('set'), items: [
      { type: 'segmented', id: 'daily', title: t('daily'), desc: t('dailyD'), ...pickOf([10, 20, 30, 50], S.set.daily, (n) => ({ daily: n })) }, { type: 'segmented', id: 'group', title: t('group'), ...pickOf([5, 10, 15, 20], S.set.group, (n) => ({ group: n })) },
      { type: 'segmented', id: 'cap', title: t('cap'), desc: t('capD'), ...pickOf([50, 100, 200], S.set.cap, (n) => ({ cap: n })) },
    ] },
    collectionGroup(),
    { id: 'kinds', title: t('kinds'), items: Object.entries(core.KINDS).filter(([, d]) => !d.always).map(([k]) => ({ type: 'switch', id: k, title: t(`t_${k}`), desc: t(`d_${k}`), value: !!S.set.on[k], onChange: (v) => saveSet({ on: { ...S.set.on, [k]: v } }) })) },
    { id: 'sound', title: t('sound'), items: [{ type: 'switch', id: 'auto', title: t('auto'), desc: t('autoD'), value: !!S.set.auto, onChange: (v) => { if (!v) hush(); void saveSet({ auto: v }) } }] },
    { id: 'look', title: t('look'), items: [{ type: 'segmented', id: 'bg', title: t('bg'), value: S.set.bg, options: BGS.map((k) => ({ value: k, label: t(`bg_${k}`) })), onChange: (v) => saveSet({ bg: v }) }] },
    ...(pic?.group() || []),
  ] })
  pic = picSettings(draw); draw(); listeners.add(draw); return () => { listeners.delete(draw); pic.stop() }
}

// ── 主视图 ──
function mountMain(el, view) {
  mainView = view || null
  const wrap = document.createElement('div'), box = document.createElement('div'); wrap.className = 'vw-wrapv'; box.className = 'vw'; box.tabIndex = 0
  box.innerHTML = '<img class="vw-bg" alt="" draggable="false" hidden><div class="vw-main" style="position:absolute;inset:0"></div><input type="file" accept=".txt,.csv,.tsv,.xlsx,.xls,.apkg,.json,.zip" hidden>'
  wrap.append(box); el.append(wrap); mainBox = box
  const [bg, main, file] = box.children, motion = mountMotion(main)
  let ctl = [], empty = null, make = null, composing = false, late = false, lastKey = '', rawTimer = 0
  const small = () => main.clientWidth > 0 && main.clientWidth <= 620; narrow = small
  const mid = (o) => { main.innerHTML = '<div class="vw-mid2"><div></div></div>'; empty = ctx.ui.mountEmptyState(main.firstChild.firstChild, o) }
  function draw() {
    // 正在用输入法组字，或正在词表里改释义：等这一下结束再画，不然没提交的字会丢
    if (composing || (S.page === 'words' && S.phase === 'ready' && editing())) { late = true; return }
    if (S.phase === 'ready' && S.set.left && !study.g) queueMicrotask(leftBack)
    ctl.forEach((c) => c.dispose()); ctl = []; empty?.dispose(); empty = null
    if (S.page === 'learn' && !study.q) S.page = 'home'
    const none = S.phase === 'ready' && !S.books.length && !['imp', 'make'].includes(S.page), pg = S.phase === 'ready' && !none ? S.page : 'state', src = ['home', 'learn', 'summary', 'exam', 'examdone'].includes(pg) ? DATA.bg[S.set.bg] : ''
    bg.hidden = !src; if (src && bg.getAttribute('src') !== src) bg.src = src; bg.dataset.bg = S.set.bg; box.toggleAttribute('data-dim', pg !== 'home'); box.dataset.page = pg
    if (pg !== 'make' && make) { make.dispose(); make = null }
    if (pg === 'make' && make) return make.draw() // 对话挂在旁边，这一页只画一次，词单自己更新
    if (pg === 'state') {
      if (S.phase === 'loading') return mid({ icon: 'languages', title: t('loading') })
      if (S.phase === 'novault') return mid({ icon: 'languages', title: t('noVaultT'), line: t('noVaultD') })
      if (S.phase === 'unsupported') return mid({ icon: 'languages', title: t('oldT'), line: t('oldD') })
      if (S.phase === 'error') return mid({ icon: 'warning', title: t('errT'), line: errText(S.error), action: { label: t('retry'), run: () => { S.phase = 'loading'; void load() } } })
      mid({ icon: 'languages', title: t('emptyT'), line: t(canWords() ? 'w_emptyD' : DATA.dict ? 'emptyD' : 'emptyD0'), action: { label: t('sFile'), icon: 'upload', run: () => goto('imp') }, secondary: DATA.dict ? { label: t('sExam'), run: () => void examDialog() } : { label: t('sBlank'), run: blankDialog } })
      return
    }
    // 重画前后守住光标、选区和滚动位置
    const a = document.activeElement, k = box.contains(a) && a.dataset?.k, sel = k && [a.selectionStart, a.selectionEnd], key = pg + (study.q ? study.q.id + study.q.phase + study.q.kind : '') + (pg === 'words' ? W.path : ''), keep = key === lastKey ? main.querySelector('[data-keep]')?.scrollTop || 0 : 0
    const was = motion.look()
    main.innerHTML = PAGE[pg](); icons(main); controls(); lastKey = key
    if (pg === 'make') make = mountMake(wrap, main)
    const kp = main.querySelector('[data-keep]'); if (kp && keep) kp.scrollTop = keep
    if (pg === 'words') { W.rows = rowsOf(); drawList() }
    const again = k && main.querySelector(`[data-k="${k}"]:not([readonly])`), typing = pg === 'learn' && main.querySelector('.vw-key:not([readonly])')
    if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(...sel) } catch { /* 没有选区的输入框 */ } } else if (typing) { if (!a || a === document.body || box.contains(a) || !a.isConnected) { typing.focus({ preventScroll: true }); typing.setSelectionRange(99, 99) } }
    else if (pg === 'learn' && (!a || a === document.body || !a.isConnected)) box.focus({ preventScroll: true })
    motion.after(was)
  }
  const put = (n, o) => ctl.push(ctx.ui.mountControl(n, { type: 'select', ...o }))
  function controls() {
    for (const n of main.querySelectorAll('[data-ctl]')) {
      if (n.dataset.ctl === 'filter') put(n, { value: W.f, label: t('status'), options: ['all', 'new', 'learning', 'known', 'easy'].map((k) => ({ value: k, label: t(k === 'all' ? 'f_all' : `s_${k}`) })), onChange: (v) => { W.f = v; draw() } })
      if (n.dataset.ctl === 'lang') put(n, { value: I.r.lang, label: t('lang'), options: langOpts(), onChange: (v) => { I.r.lang = v; impSum(); draw() } })
      if (n.dataset.ctl === 'role') {
        const i = +n.dataset.i
        put(n, { value: I.r.roles[i], label: t('colN', { n: i + 1 }), options: ['word', 'mean', 'ph', 'ex', 'pic', 'own', 'skip'].map((k) => ({ value: k, label: t(k === 'ph' && I.r.lang === 'ja' ? 'r_kana' : `r_${k}`) })), onChange: (v) => { if (!['own', 'skip'].includes(v)) I.r.roles = I.r.roles.map((q) => (q === v ? 'own' : q)); I.r.roles[i] = v; impSum(); draw() } })
      }
    }
  }
  // 词表：固定行高，只画看得见的
  const RH = 46; let drawn = [0, 0]
  const editing = () => { const a = document.activeElement; return !!a?.dataset?.mean && main.contains(a) }
  const rowsOf = () => { const b = book(W.path), q = W.q.trim().toLowerCase(); return b ? b.words.filter((x) => (W.f === 'all' || core.statusOf(S.cards.get(x.id)) === W.f) && (!q || disp(x).toLowerCase().includes(q) || x.ph.includes(q) || x.m.some((k) => k.m.toLowerCase().includes(q)))) : [] }
  function drawList() {
    const list = main.querySelector('[data-list]'); if (!list) return
    const inner = list.firstElementChild, from = Math.max(0, Math.floor(list.scrollTop / RH) - 8), to = Math.min(W.rows.length, from + Math.ceil(list.clientHeight / RH) + 16)
    if (editing()) { // 正在改释义，先不换行；滚到没画的地方就当改完了
      const a = Math.floor(list.scrollTop / RH), b = Math.min(W.rows.length, a + Math.ceil(list.clientHeight / RH))
      if (a >= drawn[0] && b <= drawn[1]) return
      return document.activeElement.blur()
    }
    drawn = [from, to]
    inner.style.height = `${Math.max(1, W.rows.length) * RH}px`
    inner.innerHTML = W.rows.length ? W.rows.slice(from, to).map((x, i) => { const c = S.cards.get(x.id), st = core.statusOf(c); return `<div class="vw-wr" style="top:${(from + i) * RH}px" data-id="${esc(x.id)}"><b lang="${x.lang}">${esc(disp(x))}${x.ph ? `<small>${esc(x.ph)}</small>` : ''}</b><input data-mean="${esc(x.id)}" value="${esc(x.raw)}" placeholder="${esc(x.m.length ? x.m.map((k) => (k.pos ? `${k.pos} ` : '') + k.m).join('；') : t('noMean'))}" aria-label="${t('r_mean')}" ${book(W.path).map.mean ? '' : 'readonly'}><span>${t(`s_${st}`)}</span><span>${st === 'learning' || st === 'known' ? c.due : ''}</span><button class="vw-btn sq" data-wm="${esc(x.id)}" aria-label="${t('more')}">${ic('more')}</button></div>` }).join('') : `<div class="vw-empty" style="height:160px">${t('noHit')}</div>`
    icons(inner)
  }
  const wordMenu = (anchor, id) => {
    const st = core.statusOf(S.cards.get(id)), x = book(W.path)?.byId.get(id); if (!x) return
    ctx.ui.contextMenu({ anchor, align: 'end' }, [
      ...(env.voice(x.lang) ? [{ icon: 'volume', label: t('play'), run: () => speak(disp(x), L(x.lang).tag) }] : []), { icon: 'page', label: t('openRow'), run: () => recordDialog(book(W.path), x) }, { icon: 'image', label: t(picFor(x) ? 'swap' : 'addPic'), run: () => picDialog(x) }, { separator: true },
      ...(st === 'easy' ? [] : [{ icon: 'check', label: t('easy'), run: () => setStatus(id, 'easy') }]), ...(st === 'new' ? [] : [{ icon: 'refresh', label: t('setNew'), run: () => setStatus(id, 'new') }]),
    ])
  }

  const ACT = {
    home: () => goto('home'), books: () => goto('books'), modes: () => goto('modes'), exam: () => goto('exam'), progress: () => goto('progress'), make: () => void openMaker(), renew: () => make?.renew(), drill: () => begin('drill', '', scopeWords('miss').slice(0, 5)), xstart: () => begin('exam'), redo: () => { const e = study.exam; if (e) void begin('drill', '', [...new Set(e.ans.filter((a) => !a.ok).map((a) => a.id))].map((id) => e.words.get(id))) }, quit: () => (study.g?.kind === 'try' ? study.finish() : study.finish(true)), learn: () => begin('new'), review: () => begin('review'), again: () => begin(study.last?.kind || 'new'),
    say: (d) => study.say(d.l), speak: () => void speakGo(), pass: study.pass, mine: speakMine, auto: study.toggleAuto, hint: study.hint, reveal: () => (core.KINDS[study.q.kind].typed ? study.submit(true) : study.pick(-1)), submit: () => study.submit(), go: study.go, next: study.advance, easy: study.easy, info: toggleInfo,
    swap: (d) => { const x = study.word()?.id === d.id ? study.word() : null; if (x) picDialog(x) }, nopics: () => saveSet({ pics: false }), yespics: () => picGuide(),
    skip: () => { study.q.phase = 'done'; study.q.redo = true; redraw() }, add: (d, n) => addMenu(n), look: (d, n) => lookMenu(n), cardmode: (d, n) => cardMenu(n), pickfile: () => { file.value = ''; file.click() }, impsave: impSave, adding: () => { W.adding = !W.adding; draw(); main.querySelector('[data-k="aw"]')?.focus() },
  }
  box.addEventListener('click', (e) => {
    const n = e.target.closest('button'); if (!n || !box.contains(n) || n.disabled) return
    const d = n.dataset
    if (d.a === 'say') main.querySelector('.vw-key:not([readonly])')?.focus({ preventScroll: true }) // 听写时点喇叭，光标还留在输入框里
    if (d.pick !== undefined) return study.pick(+d.pick)
    if (d.drillk) return void begin('drill', d.drillk, kindWords(d.drillk))
    if (d.open) { Object.assign(W, { path: d.open, q: '', f: 'all', adding: false }); return goto('words') }
    if (d.use) { useBook(d.use); return say(t('using', { b: book().name }), { key: 'vocab' }) }
    if (d.bm) return bookMenu(n, d.bm)
    if (d.wm) return wordMenu(n, d.wm)
    if (d.go) return void window.open(core.webUrl(d.go), '_blank')
    if (d.pack) return void onPack(+d.pack)
    if (d.kd) return saveSet({ on: { ...S.set.on, [d.kd]: !S.set.on[d.kd] } })
    if (d.sc) { X.scope = d.sc; return redraw() }
    if (d.xk) { X.kinds = { ...X.kinds, [d.xk]: !X.kinds[d.xk] }; return redraw() }
    if (d.xn) { X.n = +d.xn; return redraw() }
    if (d.try) return begin('try', d.try)
    if (d.mt) { Make.tab = d.mt; return make?.draw() }
    if (d.a) ACT[d.a]?.(d, n)
  })
  const onIn = (n) => {
    const k = n.dataset?.in
    if (n.classList.contains('vw-key')) {
      const q = study.q, x = study.word(); if (!q || !x) return
      if (wide(x)) { q.v = n.value; return }
      q.v = [...core.letters(n.value)].slice(0, [...core.letters(x.w)].length).join(''); if (n.value !== q.v) n.value = q.v
      const v = [...q.v]; main.querySelectorAll('.vw-slots s:not(.fix)').forEach((s, i) => { s.textContent = v[i] || ''; s.toggleAttribute('data-cur', i === v.length) }); motion.typed()
    } else if (k === 'q') { W.q = n.value; W.rows = rowsOf(); const l = main.querySelector('[data-list]'); l.scrollTop = 0; drawList() } else if (k === 'aw' || k === 'am') W[k] = n.value
    else if (k === 'name') I.name = n.value
    else if (k === 'raw') { I.raw = n.value; I.file = ''; clearTimeout(rawTimer); rawTimer = setTimeout(() => { I.pack = null; if (I.raw.trim()) impRead(core.parseText(I.raw, ''), ''); else Object.assign(I, { r: null, sum: null, err: '' }); draw() }, 260) }
  }
  box.addEventListener('input', (e) => { if (!e.isComposing) onIn(e.target) })
  box.addEventListener('compositionstart', () => { composing = true })
  box.addEventListener('compositionend', (e) => { composing = false; onIn(e.target); if (late) { late = false; draw() } })
  box.addEventListener('error', picBroken, true)
  box.addEventListener('submit', async (e) => { e.preventDefault(); const b = book(W.path); if (b && (await addWord(b, W.aw, W.am))) { W.aw = ''; W.am = ''; draw(); main.querySelector('[data-k="aw"]')?.focus() } })
  box.addEventListener('focusout', (e) => { const id = e.target.dataset?.mean; if (!id) return; const b = book(W.path), x = b?.byId.get(id); if (x) setMean(b, x, core.clean(e.target.value)); setTimeout(() => { if (late) { late = false; draw() } else drawList() }, 0) })
  box.addEventListener('scroll', (e) => { if (e.target.matches?.('[data-list]')) requestAnimationFrame(drawList) }, true)
  file.addEventListener('change', () => { if (file.files[0]) void impFile(file.files[0]) })
  for (const k of ['dragover', 'dragleave', 'drop']) box.addEventListener(k, (e) => { const z = e.target.closest?.('.vw-drop'); if (!z || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); z.toggleAttribute('data-over', k === 'dragover'); if (k === 'drop' && e.dataTransfer.files[0]) void impFile(e.dataTransfer.files[0]) })
  let tabbed = false; box.addEventListener('pointerdown', () => { tabbed = false }, true)
  box.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return
    const n = e.target, key = n.classList?.contains('vw-key'), k = e.key.toLowerCase(), q = study.q
    if (n.dataset?.mean) { if (k === 'enter') n.blur(); if (k === 'escape') { n.value = book(W.path)?.byId.get(n.dataset.mean)?.raw ?? ''; n.blur() } return }
    if (S.page !== 'learn' || !q || (!key && /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName))) return
    if (k === 'tab') tabbed = true
    if (tabbed && (k === ' ' || k === 'enter') && n.closest('button')) return // 用 Tab 走到按钮上的：按的是这个按钮。用鼠标点过的不算，空格照样往下走
    const onBtn = n.closest('button'), typed = core.KINDS[q.kind].typed
    if (q.phase === 'retype' && q.shown && k.length === 1 && k !== ' ') return study.submit() // 直接开始重打：先清空，这个字母落进新的输入框
    if (q.kind === 'dict' && q.phase === 'ask' && k === ' ' && !onBtn && !wide(study.word())) { e.preventDefault(); if (!e.repeat) study.say(); return } // 空格在格子里打不出东西，拿来再听一遍
    if (typed && (q.phase === 'ask' || q.phase === 'retype')) { if (k === 'enter' && !onBtn) { e.preventDefault(); study.submit() } return }
    if (e.repeat) return
    if (core.KINDS[q.kind].aloud && q.phase === 'ask') { if (k === 'p') study.say(); else if ((k === ' ' || k === 'enter') && !onBtn) { e.preventDefault(); void speakGo() } return }
    if (k === 'p') study.say()
    else if (k === 'i' && (q.phase === 'done' || q.phase === 'card')) toggleInfo()
    else if (k === 'h' && q.phase === 'ask') study.hint()
    else if (/^[1-4]$/.test(k) && q.phase === 'ask') { e.preventDefault(); study.pick(+k - 1) } // 不拦的话，下一题是打字时这个数字会落进输入框
    else if (k === ' ' || (k === 'enter' && !onBtn)) { e.preventDefault(); if (q.phase === 'ask') { if (k === ' ') study.pick(-1) } else if (q.phase === 'card') study.advance(); else study.go() }
  })
  let was = null; const ro = new ResizeObserver(() => { const s = small(); wrap.toggleAttribute('data-narrow', main.clientWidth > 0 && main.clientWidth <= 760); if (s !== was) { was = s; draw() } else drawList() }); ro.observe(main)
  listeners.add(draw); draw()
  wake()
  return () => { listeners.delete(draw); motion.stop(); ro.disconnect(); clearTimeout(rawTimer); ctl.forEach((c) => c.dispose()); empty?.dispose(); if (mainView === view) { mainView = null; info = null } if (mainBox === box) { mainBox = null; micStop(); hush() } make?.dispose(); wrap.remove() }
}

// ── 左栏 ──
function mountNav(el, view) {
  const box = document.createElement('div'); box.className = 'vw'; box.style.cssText = 'overflow:auto;padding:14px 8px;background:transparent;scrollbar-width:none'; el.append(box)
  const draw = () => {
    if (S.phase !== 'ready') { box.replaceChildren(); return }
    const state = collectionState(), collections = collectionBooks(state)
    const c = counts(), g = study.g, li = (a, i, s, n, on) => `<button class="vw-li" data-a="${a}" ${on ? 'data-on' : ''}>${ic(i)}<span>${s}</span>${n != null ? `<small>${n}</small>` : ''}</button>`, some = S.books.length > 0
    box.innerHTML = `${some ? `<div class="vw-lg">${t('today')}</div>${li('learn', 'sparkles', t('learn'), c.new, g?.kind === 'new')}${li('review', 'refresh', t('review'), c.review, g?.kind === 'review')}<div class="vw-lg">${t('prac')}</div>${li('exam', 'search-check', t('exam'), null, g?.kind === 'exam' || ['exam', 'examdone'].includes(S.page))}${li('modes', 'list-checks', t('modes'), null, S.page === 'modes')}` : ''}
      ${collectionNav(collections, state)}
      <button class="vw-lg" data-a="books">${t('books')}<span>${some ? t('all') : ''}</span></button>${S.books.filter((b) => !collections.includes(b)).map((b) => `<button class="vw-li" data-open="${esc(b.path)}" ${b === book() && ['home', 'books'].includes(S.page) || S.page === 'words' && W.path === b.path ? 'data-on' : ''}><i class="cv ${shade(b)}"></i><span ${b === book() ? 'style="font-weight:600"' : ''}>${esc(b.name)}</span><small>${langMark(b.lang)}　${fmt(learnedOf(b))}/${fmt(b.words.length)}</small></button>`).join('')}${li('add', 'plus', t('addBook'))}${some ? `<div class="vw-gap"></div>${li('progress', 'activity', t('progress'), null, S.page === 'progress')}` : ''}`
    icons(box)
  }
  box.addEventListener('click', (e) => {
    const n = e.target.closest('button'); if (!n) return
    const d = n.dataset
    if (d.a === 'clSettings') return collectionSettings()
    if (d.a === 'clNew') return newCollectionDialog(S.home)
    if (d.a !== 'add') ctx.openView('main')
    if (d.cl) { Object.assign(W, { path: d.cl, q: '', f: 'all', adding: false }); return goto('words') }
    if (d.open) { if (study.g) study.finish(true); if (d.open !== book()?.path) { useBook(d.open); say(t('using', { b: book().name }), { key: 'vocab' }) } return goto('home') }
    if (d.a === 'add') return addMenu(n)
    if (d.a === 'learn' || d.a === 'review') { const k = d.a === 'learn' ? 'new' : 'review'; if (study.g?.kind === k) return; if (study.g) study.finish(true); return begin(k) }
    goto(d.a)
  })
  const seen = (v) => { if (S.nav !== v) { S.nav = v; redraw() } }
  const off = view?.onLayout?.((l) => seen(!!l.visible && l.width > 0)); if (!off) seen(true)
  listeners.add(draw); draw(); wake()
  return () => { listeners.delete(draw); off?.(); S.nav = false; box.remove(); queueMicrotask(redraw) }
}

// ── 右边的资料，跟着当前的词换 ──
function mountInfo(el) {
  const box = document.createElement('div'); box.className = 'vw'; box.style.cssText = 'overflow:auto;background:transparent'; el.append(box)
  let rec = null, at = ''
  // 图单独换：整块重画会打断正在写的笔记
  const pic = (x) => { const n = box.querySelector('[data-fig]'), h = x ? fig(x) : ''; if (n && n._h !== h) { n._h = h; n.innerHTML = h } }
  box.addEventListener('error', picBroken, true)
  box.addEventListener('click', (e) => { const d = e.target.closest('button')?.dataset, x = study.word(); if (d?.go) window.open(core.webUrl(d.go), '_blank'); else if (d?.a === 'swap' && x) picDialog(x) })
  const draw = () => {
    const q = study.q, x = study.word(), b = x && S.books.find((k) => k.byId.get(x.id)?.row === x.row), lock = !x ? 'noWord' : q.phase === 'ask' || q.phase === 'retype' ? 'after' : '', key = lock || `${x.id}|${q.phase === 'card'}|${uiLang()}`
    if (key === at) return pic(lock || q.phase === 'card' ? null : x)
    at = key; rec?.dispose(); rec = null
    if (lock) { box.innerHTML = `<div class="vw-empty">${t(lock)}</div>`; return }
    const lean = q.phase === 'card'
    box.innerHTML = `<div class="vw-info"><div data-fig></div>${title(x)}${lean ? '' : means(x)}${x.ex && !lean ? `<h4>${t('examples')}</h4>${exHtml(x)}` : ''}${x.extra.length ? `<h4>${t('extra')}</h4>${pairs(x.extra)}` : ''}<h4>${t('notes')}</h4><div class="vw-body"></div></div>`
    if (!lean) pic(x)
    rec = b && note(box.querySelector('.vw-body'), b, x)
  }
  listeners.add(draw); draw()
  return () => { listeners.delete(draw); rec?.dispose(); box.remove() }
}
/** 笔记就是这条记录的正文，用宿主自己的编辑器写。 */
function note(el, b, x) { try { return ctx.ui.mountRecord?.(el, { path: b.path, rowId: x.row, body: true, hideColumns: b.cols }) || null } catch { return null } }
function recordDialog(b, x) { let r = null; ctx.ui.openDialog({ title: disp(x), width: 'md', actions: [{ label: t('done'), primary: true }], mount(el) { try { r = ctx.ui.mountRecord?.(el, { path: b.path, rowId: x.row, body: true }) } catch { /* 这张表刚被挪走 */ } return () => r?.dispose() } }) }

// ── 接进 Forsion ──────────────────────────────────────────────────────────
ctx.addStyle(CSS)
ctx.registerView({ id: 'main', title: { zh: '单词', en: 'Words' }, icon: 'languages', mount: mountMain, layout: { minWidth: 340 } })
ctx.registerView({ id: 'nav', title: { zh: '单词', en: 'Words' }, icon: 'languages', mount: mountNav })
ctx.registerSettingsPage?.({ title: () => t('app'), keywords: 'words vocabulary flashcards 单词 背单词 词书 生词', mount: mountSettings })
const openSpace = async () => { await ctx.app.openSpace?.('vocab'); ctx.openView('main') }
const whenReady = async (f) => { await openSpace(); for (let i = 0; i < 60 && S.phase === 'loading'; i++) await wait(100); if (S.phase === 'ready') f() }
ctx.registerCommand({ id: 'vocab-open', title: () => t('cmdOpen'), keywords: 'words vocabulary 单词 背单词', run: () => void openSpace() })
ctx.registerCommand({ id: 'vocab-learn', title: () => t('cmdLearn'), keywords: 'words learn 单词 新学', run: () => void whenReady(() => begin('new')) })
ctx.registerCommand({ id: 'vocab-review', title: () => t('cmdReview'), keywords: 'words review 单词 复习', run: () => void whenReady(() => begin('review')) })
ctx.registerCommand({ id: 'vocab-import', title: () => t('cmdImport'), keywords: 'words import csv anki txt excel 导入 词书', run: () => void whenReady(() => goto('imp')) })

installWords()
ctx.registerSelectionAction?.({ id: 'collect', title: () => t('clTitle'), secondaryTitle: () => t('clChoose'), icon: 'book-open', placement: 'bar', scope: 'all', output: 'none', run: captureWord })
const offs = []
offs.push(ctx.subscribeLocale?.(redraw))
let rescan = 0, refind = 0
offs.push(ctx.app.onVaultEvent?.((events) => {
  if (!awake) return
  if (events.some((e) => e.kind === 'vault')) return void load()
  for (const e of events) if (e.kind === 'rename' && (e.folder || /\.db$/i.test(e.path))) void moved(e.from, e.path, e.folder)
  if (events.some((e) => core.PACK_FILE.test(e.path || '') || core.PACK_FILE.test(e.from || '') || (e.kind === 'rename' && e.folder))) { clearTimeout(refind); refind = setTimeout(() => { if (!S.gone && S.phase === 'ready') void findPacks() }, 1600) } // 宿主的文件清单缓存 1.5 秒，早了可能拿到旧的
  // 改动已有的表由订阅通知；只有一种例外：之前读坏、现在修好的词书
  if (events.some((e) => (/\.db$/i.test(e.path || '') && (e.kind !== 'modify' || (!book(e.path) && (S.links[e.path] || S.sync[e.path])))) || (e.kind === 'rename' && e.folder))) { clearTimeout(rescan); rescan = setTimeout(() => { if (!S.gone && S.phase === 'ready') void load() }, 700) }
}))
// 智库是启动后才恢复的；日期过了零点，今天的量也要跟着换
let day = today()
const timer = setInterval(() => { if (!awake) return; if (S.saveFail) void pushCards().then(redraw); if (root() !== S.home) void load(); else if (day !== today()) { day = today(); redraw() } }, 2500)
const setReady = loadSet()
return () => { S.gone = true; clearInterval(timer); clearTimeout(rescan); clearTimeout(refind); clearTimeout(syncTimer); micStop(); hush(); unwatch(); bus?.close(); synth?.removeEventListener?.('voiceschanged', readVoices); offs.forEach((f) => f?.()); listeners.clear() }
