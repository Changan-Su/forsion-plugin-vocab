// 单词：背词插件。上半部分不碰宿主，单测直接取用；main.js 由 tools/build.mjs 拼出来，别直接改。
const core = (() => {
  const fail = (code, detail) => Object.assign(new Error(code), { code, detail })
  const MAX = 100 * 1024 * 1024 // 单个文件和解压后内容的上限

  // ── 语言和词 ────────────────────────────────────────────────────────────
  const LANGS = {
    en: { tag: 'en-US', zh: '英语', en: 'English', s: '英', S: 'EN' }, ja: { tag: 'ja-JP', zh: '日语', en: 'Japanese', s: '日', S: 'JA' }, fr: { tag: 'fr-FR', zh: '法语', en: 'French', s: '法', S: 'FR' },
    de: { tag: 'de-DE', zh: '德语', en: 'German', s: '德', S: 'DE' }, es: { tag: 'es-ES', zh: '西班牙语', en: 'Spanish', s: '西', S: 'ES' }, it: { tag: 'it-IT', zh: '意大利语', en: 'Italian', s: '意', S: 'IT' },
    pt: { tag: 'pt-PT', zh: '葡萄牙语', en: 'Portuguese', s: '葡', S: 'PT' }, ko: { tag: 'ko-KR', zh: '韩语', en: 'Korean', s: '韩', S: 'KO' }, ru: { tag: 'ru-RU', zh: '俄语', en: 'Russian', s: '俄', S: 'RU' },
  }
  const clean = (s) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\ufeff\u00a0\u200b]+/g, ' ').replace(/ {2,}/g, ' ').trim()
  /** 法语的冠词单独拿出来：「le canal」和「canal」是同一个词。 */
  function splitArt(lang, w) {
    w = clean(w)
    const m = lang === 'fr' && /^(le |la |les |l['’])\s*(\S.*)$/i.exec(w)
    return m ? { art: m[1].toLowerCase().replace('’', "'"), w: m[2] } : { art: '', w }
  }
  /** 进度、去重、「在不在别的词书里」都按「语言:词」认。 */
  const kid = (lang, w) => { const x = splitArt(lang, w).w; return x ? `${lang}:${x.replace(/’/g, "'").toLowerCase()}` : '' }

  const POS = /^((?:n|v|vt|vi|adj|a|adv|ad|prep|conj|pron|int|interj|num|phr|abbr|aux|art|det|pl|vbl|名|动|形|副)\.?(?:\s?[mf]\.)?(?:\s?[&/]\s?(?:vt|vi|n|v|adj|adv)\.)?)\s*(.+)$/i
  /** 「n. 运河；水道；vt. 开凿」→ [{ pos, m }]。没写词性的跟着前一项。 */
  function parseMean(text) {
    const out = []
    for (const p of String(text ?? '').split(/[；;\n]|\\n/)) {
      const s = clean(p); if (!s) continue
      const m = POS.exec(s), ok = m && /\./.test(m[1])
      out.push(ok ? { pos: m[1], m: m[2] } : { pos: '', m: s })
    }
    return out
  }
  const parts = (m) => m.split(/[，,、]/).map((x) => x.trim()).filter(Boolean)
  /** 选项里只放前三个意思，太长的一行看不完。 */
  const brief = (m) => { const p = parts(m); return p.length > 3 ? p.slice(0, 3).join('，') : m }

  // ── 读文件 ──────────────────────────────────────────────────────────────
  const u16 = (b, i) => b[i] | (b[i + 1] << 8)
  const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
  async function inflate(data, how = 'deflate-raw') {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(how)).getReader()
    const list = []
    let n = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      n += value.byteLength
      if (n > MAX) { reader.cancel().catch(() => {}); throw fail('too_big') }
      list.push(value)
    }
    const out = new Uint8Array(n)
    let at = 0
    for (const p of list) { out.set(p, at); at += p.byteLength }
    return out
  }
  function decode(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('gb18030').decode(b) }
  }
  function zipEntries(b) {
    let end = -1
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { end = i; break }
    if (end < 0) throw fail('broken')
    const out = []
    let p = u32(b, end + 16)
    for (let k = 0; k < u16(b, end + 10) && u32(b, p) === 0x02014b50; k++) {
      const len = u16(b, p + 28)
      out.push({ name: decode(b.subarray(p + 46, p + 46 + len)), locked: !!(u16(b, p + 8) & 1), method: u16(b, p + 10), size: u32(b, p + 20), local: u32(b, p + 42) })
      p += 46 + len + u16(b, p + 30) + u16(b, p + 32)
    }
    return out
  }
  async function unzip(b, e) {
    if (e.locked || e.method === 99) throw fail('locked')
    const from = e.local + 30 + u16(b, e.local + 26) + u16(b, e.local + 28), data = b.subarray(from, from + e.size)
    if (e.method === 0) return data
    if (e.method !== 8) throw fail('broken')
    try { return await inflate(data) } catch (x) { throw x.code ? x : fail('broken') }
  }
  const unxml = (s) => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, e) => {
    if (e[0] === '#') { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '' }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[e.toLowerCase()]
  })
  // rPh 是日文表格里标在汉字上面的读音，不去掉会和正文连在一起
  const texts = (xml) => [...xml.replace(/<(\w+:)?rPh\b[\s\S]*?<\/(\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unxml(m[1])).join('')
  const colNo = (ref) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
  /** 只读第一张表的文字和数字，不管样式和公式。 */
  async function readXlsx(b) {
    const entries = zipEntries(b)
    if (!entries.some((e) => /^xl\//i.test(e.name))) throw fail('unknown')
    const get = async (re) => { const e = entries.find((x) => re.test(x.name)); return e ? decode(await unzip(b, e)) : '' }
    const shared = [...(await get(/^xl\/sharedStrings\.xml$/i)).matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => texts(m[1]))
    const sheet = (await get(/^xl\/worksheets\/sheet1\.xml$/i)) || (await get(/^xl\/worksheets\/[^/]+\.xml$/i))
    if (!sheet) throw fail('broken')
    return [...sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)].map((r) => {
      const out = []
      for (const m of (r[1] || '').matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const at = /\sr="([A-Z]+\d+)"/.exec(m[1] || ''), type = (/\st="(\w+)"/.exec(m[1] || '') || [])[1]
        const v = (/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(m[2] || '') || [])[1]
        out[at ? colNo(at[1]) : out.length] = clean(type === 's' ? shared[+v] : type === 'inlineStr' ? texts(m[2] || '') : v === undefined ? '' : unxml(v))
      }
      return Array.from(out, (x) => x ?? '')
    }).filter((r) => r.some(Boolean))
  }

  // ── 认格式、猜列、猜语言 ────────────────────────────────────────────────
  function splitRows(s, d) {
    const out = []; let row = [], c = '', q = false
    const cell = () => { row.push(clean(c)); c = '' }
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { c += '"'; i++ } else q = false } else c += ch }
      else if (d && ch === '"' && !c.trim()) { q = true; c = '' }
      else if (d && ch === d) cell()
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; cell(); out.push(row); row = [] }
      else c += ch
    }
    if (c || row.length) { cell(); out.push(row) }
    return out.filter((r) => r.some(Boolean))
  }
  const HEAD = [
    ['word', /^(单词|词|生词|词汇|单字|word|words|term|front|vocabulary|単語|言葉|mot)$/i], ['mean', /^(释义|解释|意思|中文|中文释义|翻译|词义|meaning|definition|translation|back|意味)$/i],
    ['ph', /^(音标|假名|读音|发音|phonetic|phonetics|pronunciation|ipa|kana|reading|読み|よみ)$/i], ['ex', /^(例句|句子|example|examples|sentence|例文)$/i], ['own', /^(笔记|备注|标签|分组|添加时间|note|notes|tags?|date|time)$/i],
  ]
  const headRole = (c) => (HEAD.find((h) => h[1].test(clean(c))) || [])[0]
  const SEP = { tab: '\t', comma: ',', semicolon: ';', space: ' ', pipe: '|', colon: ':' }
  const strip = (c) => clean(unxml(c.replace(/<br\s*\/?>|<\/(div|p|li)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\[sound:[^\]]*\]/g, '')))
  /** 文字 → { fmt, rows, head, roles, lang }；认不出返回 null。 */
  function parseText(raw, name) {
    let s = String(raw).replace(/^\uFEFF/, ''), d = null, plain = false, html = false, anki = false, colNames = null
    for (let m; (m = /^#([\w ]+):([^\r\n]*)(\r?\n|$)/.exec(s));) {
      const k = m[1].toLowerCase(), v = m[2]; anki = true
      if (k === 'separator') d = SEP[v.trim().toLowerCase()] || v[0] || null
      else if (k === 'html') html = v.trim() === 'true'
      else if (k === 'columns') colNames = v
      s = s.slice(m[0].length)
    }
    if (/\u0000/.test(s)) return null
    if (!d) {
      for (const c of ['\t', ',', ';', '，', '|']) { const r = splitRows(s, c); if (r.length && r.filter((x) => x.length > 1).length >= Math.max(1, r.length * 0.7)) { d = c; break } }
      if (!d) { // 「canal 运河」：外文后面空一格接中文
        const ls = s.split(/\r?\n|\r/).filter((x) => x.trim()), re = /^(\S.*?)\s+((?:[a-z]{1,5}\.\s*)?[\u4e00-\u9fff（].*)$/i
        if (ls.length && ls.filter((x) => re.test(x.trim()) && !/^[\u3040-\u30ff\u4e00-\u9fff]/.test(x.trim())).length >= ls.length * 0.7) { d = '\t'; plain = true; s = ls.map((x) => x.trim().replace(re, '$1\t$2')).join('\n') }
      }
    }
    let rows = splitRows(s, d)
    if (html || anki) rows = rows.map((r) => r.map(strip)).filter((r) => r.some(Boolean))
    const ext = (/\.(\w+)$/.exec(name || '') || [])[1]?.toLowerCase()
    return shape(rows, { name, head: colNames && d ? splitRows(colNames, d)[0] : null, fmt: anki ? 'Anki' : plain ? 'TXT' : d === '\t' ? (ext === 'csv' ? 'CSV' : 'TSV') : d ? 'CSV' : 'TXT' })
  }
  const KANA = /[\u3040-\u30ff]/, HAN = /[\u4e00-\u9fff]/, IPA = /[ˈˌəɪʊɔæɑʃʒθðŋɛʁɡː̃]|^[/[].*[/\]]$/
  const frac = (a, re) => (a.length ? a.filter((x) => re.test(x)).length / a.length : 0)
  function guessLang(words) {
    const all = words.join(' ')
    if (frac(words, KANA) > 0.05) return 'ja'
    if (frac(words, /[\uac00-\ud7af]/) > 0.3) return 'ko'
    if (frac(words, /[\u0400-\u04ff]/) > 0.3) return 'ru'
    if (words.length && !/[a-z]/i.test(all) && HAN.test(all)) return 'ja'
    if (frac(words, /[ßäöü]|^(der|die|das) /i) >= 0.15) return 'de'
    if (frac(words, /[ñ¿¡]|^(el|los|las) /i) >= 0.15) return 'es'
    return frac(words, /[àâçéèêëîïôûùœ]|^(le|la|les|un|une) |^l['’]/i) >= 0.25 ? 'fr' : 'en'
  }
  /** 一行行的格子 → 猜每列放到哪里。 */
  function shape(rows, { name = '', head = null, fmt = '' } = {}) {
    if (!rows.length) return null
    const n = Math.max(...rows.map((r) => r.length)); rows = rows.map((r) => r.concat(Array(n - r.length).fill('')))
    if (!head && rows.length > 1 && rows[0].some((c) => headRole(c) === 'word')) head = rows.shift()
    const cols = Array.from({ length: n }, (_, i) => rows.map((r) => r[i]).filter(Boolean)), avg = (a) => (a.length ? a.reduce((x, y) => x + y.length, 0) / a.length : 0)
    const roles = Array(n).fill(null), used = {}, put = (i, r) => { roles[i] = r; if (r !== 'own' && r !== 'skip') used[r] = 1 }
    if (head) head.forEach((c, i) => { const r = headRole(c); if (i < n && r && (r === 'own' || !used[r])) put(i, r) })
    const kana = cols.some((c) => frac(c, KANA) > 0.3)
    cols.forEach((c, i) => {
      if (roles[i]) return
      if (!c.length) return put(i, 'skip')
      if (!used.word && frac(c, IPA) <= 0.6 && frac(c, /^[\d\s.,:/-]+$/) < 0.6) return put(i, 'word')
      if (!used.ph && (frac(c, IPA) > 0.5 || (kana && frac(c, /^[\u3040-\u30ffー]+$/) > 0.6))) return put(i, 'ph')
      if (!used.ex && avg(c) > (kana ? 4.5 : 18) && (kana ? frac(c, KANA) > 0.6 : frac(c, /^[\x20-\u024f’“”—]+$/) > 0.6)) return put(i, 'ex')
      if (!used.mean && frac(c, HAN) > 0.5) return put(i, 'mean')
      put(i, 'own')
    })
    const book = String(name).replace(/\.\w+$/, '')
    return { name: book, fmt, n, rows, head, roles, lang: kana ? 'ja' : guessLang(cols[roles.indexOf('word')] || []) }
  }
  /** 文件 → 同 parseText。 */
  async function parseFile(bytes, name) {
    if (bytes.length > MAX) throw fail('too_big')
    if (u32(bytes, 0) === 0xe011cfd0) throw fail(/\.xls$/i.test(name) ? 'old_xls' : 'locked') // 老的 .xls 和加了密码的 .xlsx 是同一种壳
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      if (/\.(apkg|colpkg)$/i.test(name)) throw fail('apkg')
      return shape(await readXlsx(bytes), { name, fmt: 'Excel' })
    }
    return parseText(decode(bytes), name)
  }

  // ── 导入：汇总，生成新词书。只算，不写 ──────────────────────────────────
  /** have = 别的词书里已有的词 id；dict(id) = 词典里的 { ph, m }，没有返回 undefined。 */
  function buildImport(im, { have = new Set(), dict = () => undefined, colName = (n) => `#${n}` } = {}) {
    const at = (r) => im.roles.indexOf(r), wi = at('word'), seen = new Map(), words = [], dup = [], inb = [], noM = [], filled = []
    const extra = im.roles.map((r, i) => (r === 'own' ? { i, name: (im.head && im.head[i]) || colName(i + 1) } : null)).filter(Boolean)
    if (wi < 0) return { words, dup, inb, noM, filled, extra, bad: true }
    for (const r of im.rows) {
      const id = kid(im.lang, r[wi]); if (!id) continue
      const g = (role) => (at(role) < 0 ? '' : r[at(role)] || ''), own = Object.fromEntries(extra.filter((c) => r[c.i]).map((c) => [c.i, r[c.i]]))
      const now = { mean: g('mean'), ph: g('ph').replace(/^[/[]|[/\]]$/g, ''), ex: g('ex') }, old = seen.get(id)
      if (old) { // 重复的合成一行：前面空着的才拿后面的补
        dup.push(old.w)
        for (const k of ['mean', 'ph', 'ex']) if (!old[k]) old[k] = now[k]
        for (const k in own) if (!old.own[k]) old.own[k] = own[k]
        continue
      }
      const x = { id, w: clean(r[wi]), ...now, own }
      seen.set(id, x); words.push(x)
      if (have.has(id)) inb.push(x.w)
    }
    for (const x of words) {
      const d = im.lang === 'en' && (!x.mean || !x.ph) ? dict(x.id) : undefined
      if (!x.mean) { if (d?.m) { x.mean = d.m; filled.push(x.w) } else noM.push(x.w) }
      if (!x.ph && d?.ph) x.ph = d.ph
    }
    return { words, dup, inb, noM, filled, extra }
  }

  // ── 词书 = 数据库 ───────────────────────────────────────────────────────
  // 语言写在单词列的 id 里：表发给别人、改名、挪走以后还认得出来。
  const WORD_COL = /^vocab-word-([a-z]{2,3})$/
  const COL = { mean: 'vocab-mean', ph: 'vocab-ph', ex: 'vocab-ex', status: 'vocab-status', due: 'vocab-due', miss: 'vocab-miss' }
  const NAMES = {
    zh: { word: '单词', mean: '释义', ph: '音标', kana: '假名', ex: '例句', status: '状态', due: '下次复习', miss: '记错' },
    en: { word: 'Word', mean: 'Meaning', ph: 'Phonetic', kana: 'Kana', ex: 'Example', status: 'Status', due: 'Next review', miss: 'Missed' },
  }
  const ST = { new: ['未学', 'New'], learning: ['在学', 'Learning'], known: ['已掌握', 'Known'], easy: ['太简单', 'Too easy'] }
  const stKey = (v) => (v === undefined || v === null || v === '' ? '' : Object.keys(ST).find((k) => ST[k].includes(v)) || `?${v}`)
  const stCols = (ui) => [
    { id: COL.status, name: NAMES[ui].status, type: 'select', options: Object.values(ST).map((x) => x[ui === 'zh' ? 0 : 1]) },
    { id: COL.due, name: NAMES[ui].due, type: 'date' }, { id: COL.miss, name: NAMES[ui].miss, type: 'number' },
  ]
  const rid = (rnd) => { let s = ''; while (s.length < 10) s += Math.floor(rnd() * 36).toString(36); return s }
  /** 新词书。状态留空就是没学过：表格被同步或备份退回旧版时，空格子不会被当成「用户要重新学」。 */
  function newTable({ name, lang, ui = 'zh', words = [], extra = [], rnd = Math.random }) {
    const n = NAMES[ui], ids = new Set(), next = () => { let id; do id = rid(rnd); while (ids.has(id)); ids.add(id); return id }
    const xs = extra.map((c) => ({ i: c.i, id: `x-${next()}`, name: c.name })), word = `vocab-word-${lang}`
    return {
      version: 2, name,
      columns: [
        { id: word, name: n.word, type: 'text' }, { id: COL.mean, name: n.mean, type: 'text' }, { id: COL.ph, name: lang === 'ja' ? n.kana : n.ph, type: 'text' }, { id: COL.ex, name: n.ex, type: 'text' },
        ...xs.map((c) => ({ id: c.id, name: c.name, type: 'text' })), ...stCols(ui),
      ],
      rows: words.map((x) => {
        const cells = { [word]: x.w }
        if (x.mean) cells[COL.mean] = x.mean
        if (x.ph) cells[COL.ph] = x.ph
        if (x.ex) cells[COL.ex] = x.ex
        for (const c of xs) if (x.own?.[c.i]) cells[c.id] = x.own[c.i]
        return { id: next(), cells }
      }),
    }
  }
  /** 给已有的表加三列，只加没有的，不动任何已有的列和格子。 */
  function addStatusCols(db, ui) {
    const have = new Set(db.columns.map((c) => c.id)), add = stCols(ui).filter((c) => !have.has(c.id))
    return add.length ? { ...db, columns: [...db.columns, ...add] } : null
  }
  /** 这张表是不是词书；是就给出各列在哪。link = 用户指定过的 { lang, word, mean, ph, ex }。 */
  function bookMap(db, link) {
    if (!db || db.kind === 'notes') return null
    const has = (id) => (id && db.columns.some((c) => c.id === id) ? id : ''), own = db.columns.find((c) => WORD_COL.test(c.id)), st = { status: has(COL.status), due: has(COL.due), miss: has(COL.miss) }
    if (own) return { lang: WORD_COL.exec(own.id)[1], word: own.id, mean: has(COL.mean), ph: has(COL.ph), ex: has(COL.ex), ...st }
    if (!link || !has(link.word)) return null
    return { lang: link.lang, word: link.word, mean: has(link.mean), ph: has(link.ph), ex: has(link.ex), ...st, linked: true }
  }
  const text = (v) => (Array.isArray(v) ? v.join('，') : v === undefined || v === null || typeof v === 'boolean' ? '' : String(v))
  const rowWord = (db, map, r) => text(r.cells[map.word] ?? (db.columns[0]?.id === map.word ? r.name : ''))
  /** 快照里的一张表 → 词书。没有词的行跳过；同一个词的第二行只参与状态对齐，不重复考。 */
  function readBook(db, map, dict = () => undefined) {
    const words = [], byId = new Map(), rows = [], known = new Set(Object.values(map)), extra = db.columns.filter((c) => !known.has(c.id) && !Object.values(COL).includes(c.id))
    for (const r of db.rows) {
      const { art, w } = splitArt(map.lang, rowWord(db, map, r)), id = kid(map.lang, w)
      if (!id) continue
      rows.push({ id, row: r.id, now: [text(r.cells[map.status]), text(r.cells[map.due]), text(r.cells[map.miss])] })
      if (byId.has(id)) continue
      const g = (k) => (map[k] ? clean(text(r.cells[map[k]])) : ''), raw = map.mean ? text(r.cells[map.mean]) : '', d = map.lang === 'en' && (!raw || !g('ph')) ? dict(id) : undefined
      const x = { id, row: r.id, lang: map.lang, w, art, raw, m: parseMean(raw || d?.m || ''), ph: g('ph') || d?.ph || '', ex: g('ex'), extra: extra.map((c) => [c.name, text(r.cells[c.id])]).filter((e) => e[1]) }
      words.push(x); byId.set(id, x)
    }
    return { path: db.path, name: db.name, lang: map.lang, map, words, byId, rows, cols: db.columns.map((c) => c.id) }
  }

  // ── 排期：FSRS-4.5 的缺省参数 ────────────────────────────
  // 组内重复已经是学习步，所以间隔只按天算：重来 = 明天，其余 = 稳定度取整，至少一天。
  const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755]
  const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d), MAX_IVL = 36500, KNOWN = 21
  const clampD = (d) => Math.min(10, Math.max(1, d)), r4 = (x) => Math.round(x * 10000) / 10000
  const initD = (g) => clampD(W[4] - (g - 3) * W[5]), nextD = (d, g) => clampD(W[7] * W[4] + (1 - W[7]) * (d - W[6] * (g - 3)))
  const recall = (days, s) => Math.pow(1 + (19 / 81) * Math.max(0, days) / Math.max(0.01, s), -0.5)
  const recallS = (d, s, r, g) => s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1))
  const forgetS = (d, s, r) => Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)))
  const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
  const isDay = (s) => { const m = DATE.exec(s || ''); if (!m) return false; const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return t.toISOString().slice(0, 10) === s }
  const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
  const diffDays = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5)
  /** 本地日期。 */
  const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  /** g：1 重来、2 困难、3 记得。missed = 这一组里答错几次。 */
  function grade(c, g, today, missed = 0) {
    const had = c && c.s > 0
    let s, d
    if (!had) { d = initD(g); s = W[g - 1] } else {
      const s0 = Math.min(MAX_IVL, Math.max(0.01, num(c.s, W[2]))), d0 = clampD(num(c.d, initD(3))), r = recall(isDay(c.last) ? diffDays(c.last, today) : 0, s0)
      d = nextD(d0, g); s = g === 1 ? forgetS(d0, s0, r) : recallS(d0, s0, r, g)
    }
    s = r4(Math.min(MAX_IVL, Math.max(0.01, num(s, 1))))
    return { s, d: r4(d), due: addDays(today, g === 1 ? 1 : Math.max(1, Math.round(s))), last: today, reps: Math.max(0, num(c?.reps, 0)) + 1, miss: Math.max(0, num(c?.miss, 0)) + missed, easy: false }
  }
  const statusOf = (c) => (c?.easy ? 'easy' : !(c?.s > 0) ? 'new' : c.s >= KNOWN ? 'known' : 'learning')

  // ── 进度文件：每行一条，只往后加，同一个词以最后一条为准 ────────────────
  const HEADER = JSON.stringify({ v: 1, kind: 'vocab-cards' })
  /** null = 还没有文件。开头不对、坏行太多都抛错：不知道 ≠ 没学过。 */
  function parseCards(raw) {
    const cards = new Map(), days = new Map()
    if (raw === null || raw === undefined) return { cards, days, bad: 0, last: 0, fresh: true }
    const lines = String(raw).split('\n').filter((l) => l.trim())
    let head
    try { head = JSON.parse(lines[0]) } catch { throw fail('cards') }
    if (head?.kind !== 'vocab-cards') throw fail('cards')
    if (head.v !== 1) throw fail('cards_newer')
    let bad = 0, last = 0
    for (const l of lines) {
      let o
      try { o = JSON.parse(l) } catch { bad++; continue }
      if (o?.kind === 'vocab-cards') continue
      if (!o || typeof o.id !== 'string' || !Number.isFinite(o.t) || !(o.s === 0 || (o.s > 0 && isDay(o.due) && isDay(o.last)) || o.easy)) { bad++; continue }
      cards.set(o.id, o); last = Math.max(last, o.t)
      if (o.k === 'new' || o.k === 'review') { const d = dayOf(o.t), x = days.get(d) || { new: new Set(), review: new Set() }; x[o.k].add(o.id); days.set(d, x) }
    }
    if (bad > 3 && bad > lines.length * 0.02) throw fail('cards')
    return { cards, days, bad, last, fresh: false }
  }
  /** 连续天数：今天还没背的，从昨天数起。 */
  function streak(days, today) {
    let d = days.has(today) ? today : addDays(today, -1), n = 0
    while (days.has(d)) { n++; d = addDays(d, -1) }
    return n
  }

  // ── 表和进度对齐 ────────────────────────────────────────────────────────
  /** 卡片在表里应有的样子：[状态, 下次复习, 记错]。没学过的三格都空。 */
  const cellsOf = (c) => { const k = statusOf(c); return [k === 'new' ? '' : k, k === 'new' || k === 'easy' ? '' : c.due, c?.miss ? String(c.miss) : ''] }
  const eqSt = (a, b) => (a || 'new') === (b || 'new')
  /** 用户把状态改成 key：当真，换成对应的进度。 */
  function applyStatus(c, key, today, due = '') {
    const b = { s: num(c?.s, 0), d: num(c?.d, initD(3)), due: c?.due, last: isDay(c?.last) ? c.last : today, reps: num(c?.reps, 0), miss: num(c?.miss, 0), easy: false }, ok = isDay(due) ? due : ''
    if (key === 'easy') return { ...b, easy: true }
    if (key === 'new') return { s: 0, d: 0, reps: 0, miss: 0, easy: false }
    if (key === 'known') { const s = Math.max(b.s, ok ? diffDays(today, ok) : 0, KNOWN); return { ...b, s, due: ok || addDays(today, KNOWN) } }
    const s = b.s > 0 && b.s < KNOWN ? b.s : Math.min(KNOWN - 1, Math.max(1, ok ? diffDays(today, ok) : 1))
    return { ...b, s, due: ok || today }
  }
  /**
   * 一行的对齐。base = 上次看到的三格（没有 = 这张表还没对齐过），now = 现在的三格原文。
   * 返回要换上的进度；没有要换的返回 undefined。
   * - 和上次一样：不动。空格子不算用户的意思。
   * - 表被同步或备份退回旧版：旧的「下次复习」不会晚于上次学它的那天，这样的行整行不算数，进度不跟着倒退。
   * - 不认识的写法（用户自己加的选项、不是日期的内容）：不动，也不会被覆盖。
   * - 没对齐过、插件也没有这个词的进度：表里写着什么就从什么开始（换电脑、智库从别处同步过来）。
   */
  function mergeRow(card, base, now, today) {
    const mine = cellsOf(card), st = stKey(now[0]), due = isDay(now[1]) ? now[1] : '', has = card && (card.s > 0 || card.easy)
    if (!base) {
      if (st && st[0] !== '?' && st !== 'new' && !has) return { ...applyStatus(card, st, today, due), miss: Math.max(0, Math.round(num(now[2], 0))) }
      return st === 'easy' && !card.easy ? applyStatus(card, 'easy', today) : undefined
    }
    if (due && due !== base[1] && has && (card.easy || (due <= card.last && !(due === today && eqSt(st, mine[0]))))) return undefined
    let c
    if (st && st[0] !== '?' && now[0] !== base[0] && !eqSt(st, mine[0])) c = applyStatus(card, st, today, now[1] !== base[1] ? due : '')
    else if (due && now[1] !== base[1] && due !== mine[1] && has && !card.easy) c = { ...card, due }
    const n = num(now[2], NaN)
    if (now[2] !== base[2] && Number.isInteger(n) && n >= 0 && String(n) !== mine[2] && (c || has) && (c || card).s > 0) c = { ...(c || card), miss: n }
    return c
  }
  /** 要写回表的格子。from = 现在的原文，落盘那一刻对不上就跳过。hold[行] = 这一行等到比它更晚的作答才写。 */
  function editsFor(book, cards, since = 0, hold = {}) {
    const out = []
    for (const r of book.rows) {
      const c = cards.get(r.id); if (!c || c.t <= Math.max(since, hold[r.row] || 0)) continue
      const to = cellsOf(c), st = stKey(r.now[0]), e = { row: r.row, id: r.id, from: r.now, to, set: [] }
      if (st[0] !== '?' && !eqSt(st, to[0])) e.set.push(0)
      if ((r.now[1] === '' || isDay(r.now[1])) && r.now[1] !== to[1]) e.set.push(1)
      if ((r.now[2] === '' || Number.isFinite(+r.now[2])) && r.now[2] !== to[2]) e.set.push(2)
      if (e.set.length) out.push(e)
    }
    return out
  }
  /** 写表的唯一入口，纯函数：只改三列里「还是刚才那个值」的格子；这一行的词已经换成别的，就整行跳过。没有要改的返回 null。 */
  function applyEdits(db, edits, map, ui = 'zh') {
    const todo = new Map(edits.map((e) => [e.row, e])), ids = [COL.status, COL.due, COL.miss], have = ids.map((id) => db.columns.some((c) => c.id === id))
    const opts = db.columns.find((c) => c.id === COL.status)?.options || [], i = opts.some((o) => Object.values(ST).some((x) => x[0] === o)) ? 0 : opts.some((o) => Object.values(ST).some((x) => x[1] === o)) ? 1 : ui === 'zh' ? 0 : 1
    const used = new Set(); let n = 0
    const rows = db.rows.map((r) => {
      const e = todo.get(r.id); if (!e || kid(map.lang, rowWord(db, map, r)) !== e.id) return r
      const cells = { ...r.cells }; let hit = false
      for (const k of e.set) {
        if (!have[k] || text(cells[ids[k]]) !== e.from[k]) continue
        hit = true
        if (e.to[k] === '') delete cells[ids[k]]
        else if (k === 0) { cells[ids[0]] = ST[e.to[0]][i]; used.add(cells[ids[0]]) } else cells[ids[k]] = k === 2 ? +e.to[2] : e.to[1]
      }
      if (hit) n++
      return hit ? { ...r, cells } : r
    })
    if (!n) return null
    const more = [...used].filter((o) => !opts.includes(o))
    return { ...db, columns: more.length ? db.columns.map((c) => (c.id === COL.status ? { ...c, options: [...opts, ...more] } : c)) : db.columns, rows }
  }
  /** 盘上的表里，这批改动是不是都有了着落（写成了，或者那一格、那一行的词已经被别人改成别的）。 */
  function landed(db, edits, map) {
    const rows = new Map((db?.rows || []).map((r) => [r.id, r])), ids = [COL.status, COL.due, COL.miss]
    return edits.every((e) => { const r = rows.get(e.row); return !r || kid(map.lang, rowWord(db, map, r)) !== e.id || e.set.every((k) => !db.columns.some((c) => c.id === ids[k]) || text(r.cells[ids[k]]) !== e.from[k]) })
  }

  // ── 判分 ────────────────────────────────────────────────────────────────
  const letters = (s) => String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N}\p{M}]/gu, '')
  const fold = (s) => letters(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase()
  const hira = (s) => String(s ?? '').normalize('NFKC').replace(/[\s・〜～~]/g, '').replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).toLowerCase()
  const LOOSE = { fr: 1, en: 1 } // 这两种不计重音
  const sameWord = (lang, a, b) => (LOOSE[lang] ? fold(a) === fold(b) : letters(a).toLowerCase() === letters(b).toLowerCase())
  const dist = (a, b) => { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c } return p[b.length] }
  /** 打字题：ok 对、near 差一个字母、no 错。日语写汉字或假名都对。 */
  function judge(x, v) {
    if (x.lang === 'ja') return hira(v) && (hira(v) === hira(x.w) || (x.ph && hira(v) === hira(x.ph))) ? 'ok' : 'no'
    if (!letters(v)) return 'no'
    if (sameWord(x.lang, v, x.w) || (x.art && sameWord(x.lang, v, x.art + x.w))) return 'ok'
    const a = [...(LOOSE[x.lang] ? fold(v) : letters(v).toLowerCase())], b = [...(LOOSE[x.lang] ? fold(x.w) : letters(x.w).toLowerCase())]
    return b.length > 2 && dist(a, b) === 1 ? 'near' : 'no'
  }

  // ── 题型表。加一种题 = 加一行，流程不用动 ──────────────────────────────
  /** typed 要打字；pick 从选项里挑；can 这个词能不能出；env = { voice(lang) }。 */
  const KINDS = {
    mean: { pick: 'mean', always: true, icon: 'languages', can: (x) => x.m.length > 0 },
    audio: { pick: 'mean', sound: true, icon: 'ear', can: (x, env) => x.m.length > 0 && env.voice(x.lang) },
    type: { typed: true, tail: true, icon: 'keyboard', can: (x) => x.m.length > 0 && letters(x.w).length > 0 },
  }
  const usable = (x) => x.m.length > 0
  /** 三个干扰项：同语言，意思不重叠，先挑同词性的。 */
  function options(x, pool, rnd = Math.random, more = []) {
    const mine = new Set(x.m.flatMap((k) => parts(k.m))), took = new Set([x.id]), shown = new Set([brief(x.m[0].m)]), out = [], pos = x.m[0].pos.replace(/^v[ti]\./, 'v.')
    const add = (y, strict) => {
      if (out.length > 2 || !y || y.lang !== x.lang || took.has(y.id) || !y.m.length || (strict && y.m[0].pos.replace(/^v[ti]\./, 'v.') !== pos)) return
      const s = brief(y.m[0].m)
      if (shown.has(s) || y.m.some((k) => parts(k.m).some((p) => mine.has(p)))) return
      took.add(y.id); shown.add(s); out.push(y)
    }
    for (const list of [pool, more]) {
      if (!list.length || out.length > 2) continue
      const from = Math.floor(rnd() * list.length), some = []
      for (let i = 0, step = Math.max(1, Math.floor(list.length / 160)); i < Math.min(list.length, 160); i++) some.push(list[(from + i * step) % list.length])
      for (let i = some.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [some[i], some[j]] = [some[j], some[i]] }
      some.forEach((y) => add(y, true)); some.forEach((y) => add(y, false))
    }
    out.splice(Math.floor(rnd() * (out.length + 1)), 0, x)
    return out.map((y) => ({ id: y.id, w: y.art + y.w, pos: y.m[0].pos, m: brief(y.m[0].m) }))
  }

  // ── 一组 ────────────────────────────────────────────────────────────────
  /** kind：new 新学、review 复习、try 试一题。words = 这一组的词；prev = 各词开始前的进度。 */
  const newGroup = ({ kind, words, on = {}, force = '', prev = new Map() }) => ({
    kind, ids: words.map((x) => x.id), words: new Map(words.map((x) => [x.id, x])), prev: new Map(words.map((x) => [x.id, prev.get(x.id)])),
    queue: words.map((x) => x.id), need: kind === 'new' ? 2 : 1, hits: {}, wrong: {}, hint: {}, near: {}, easy: {}, seen: {}, saved: {}, mine: {}, tail: false, rot: 0, force, on: { ...on, mean: true }, last: true,
  })
  function nextKind(g, x, env) {
    const can = (k) => g.on[k] && KINDS[k].can(x, env)
    if (g.tail) return 'type'
    if (g.force) return KINDS[g.force].can(x, env) ? g.force : 'mean'
    if (g.kind === 'new') { // 第一遍都是看词选义，隔开的第二遍换一种
      if (!g.hits[x.id]) return 'mean'
      const p = Object.keys(KINDS).filter((k) => !KINDS[k].tail && k !== 'mean' && can(k)); return p.length ? p[g.rot++ % p.length] : 'mean'
    }
    const p = Object.keys(KINDS).filter(can); return p[g.rot++ % p.length] || 'mean'
  }
  function ask(g, { env, pool, more, rnd }) {
    const x = g.words.get(g.queue[0]), kind = nextKind(g, x, env), q = { id: x.id, kind, phase: 'ask', v: '', r: null, hint: false, cut: [] }
    if (KINDS[kind].pick) {
      q.opts = options(x, pool, rnd, more)
      if (q.opts.length < 2 && KINDS.type.can(x, env)) { q.kind = 'type'; delete q.opts }
    }
    return q
  }
  /** 答完一题。r：ok / near / no。返回这个词是不是可以记进度了。 */
  function settle(g, q, r) {
    const id = q.id
    q.r = r; g.last = r !== 'no'
    if (q.hint) g.hint[id] = 1
    if (r === 'no') g.wrong[id] = (g.wrong[id] || 0) + 1
    else { g.hits[id] = (g.hits[id] || 0) + 1; if (r === 'near') g.near[id] = 1 }
    q.phase = KINDS[q.kind].typed && r !== 'ok' ? 'retype' : 'done'
    return g.kind !== 'try' && !g.easy[id] && (g.tail || g.hits[id] >= g.need)
  }
  /** 答错过 = 重来；用过提示或差一个字母 = 困难；其余 = 记得。 */
  const gradeOf = (g, id) => (g.wrong[id] ? 1 : g.hint[id] || g.near[id] ? 2 : 3)
  /** 先看一遍词卡：答错了，或者新词第一次答对。 */
  const showCard = (g, q) => g.kind !== 'try' && !g.tail && q.phase === 'done' && (!g.last || (g.kind === 'new' && g.hits[q.id] === 1))
  /** 往下走一题。返回 false = 这一组完了。 */
  function advance(g) {
    if (g.kind === 'try') return false
    const id = g.queue.shift()
    g.seen[id] = (g.seen[id] || 0) + 1
    if (!g.tail && !g.easy[id] && (g.hits[id] || 0) < g.need) { if (g.last) g.queue.push(id); else g.queue.splice(Math.min(2, g.queue.length), 0, id) }
    if (!g.queue.length && !g.tail && g.kind === 'new' && g.on.type) { g.tail = true; g.queue = g.ids.filter((i) => !g.easy[i] && KINDS.type.can(g.words.get(i))) }
    return g.queue.length > 0
  }
  /** 走到第几步，一共几步。新词每个要答对两次，所以按「答对的次数」数，不然头一遍一直停在第一个。 */
  const steps = (g) => { const n = g.ids.length; return g.tail ? [n - g.queue.length, n] : [g.ids.reduce((a, i) => a + Math.min(g.need, g.easy[i] ? g.need : g.hits[i] || 0), 0), n * g.need] }

  // ── 声音 ────────────────────────────────────────────────────────────────
  // 系统列表里排第一的常是趣味音色（Albert、Bad News……），所以点名挑。
  const VOICES = {
    'en-US': ['Ava', 'Samantha', 'Allison', 'Evan', 'Nathan', 'Joelle', 'Aria', 'Jenny', 'Guy', 'Zira', 'David', 'Google US English', 'Alex'], 'en-GB': ['Serena', 'Kate', 'Daniel', 'Stephanie', 'Sonia', 'Ryan', 'Hazel', 'George', 'Google UK English Female'],
    'ja-JP': ['O-ren', 'Kyoko', 'Otoya', 'Hattori', 'Nanami', 'Keita', 'Haruka', 'Ayumi', 'Google 日本語'], 'fr-FR': ['Audrey', 'Aurelie', 'Aurélie', 'Thomas', 'Marie', 'Denise', 'Henri', 'Hortense', 'Julie', 'Google français'],
    'de-DE': ['Anna', 'Petra', 'Markus', 'Katja', 'Hedda'], 'es-ES': ['Mónica', 'Monica', 'Marisol', 'Elvira', 'Helena'], 'it-IT': ['Alice', 'Federica', 'Elsa'], 'pt-PT': ['Joana', 'Catarina', 'Raquel'], 'ko-KR': ['Yuna', 'SunHi', 'Heami'], 'ru-RU': ['Milena', 'Katya', 'Svetlana', 'Irina'],
  }
  const FUN = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Good News|Hysterical|Jester|Junior|Organ|Pipe Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Ralph|Kathy|Princess|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i
  /** 没有合适的返回 null，调用方不出声、不出听音题。 */
  function pickVoice(list, tag) {
    const norm = (l) => String(l || '').replace('_', '-').toLowerCase(), base = tag.slice(0, 2)
    const at = list.filter((v) => norm(v.lang) === tag.toLowerCase()), near = list.filter((v) => norm(v.lang).slice(0, 2) === base)
    for (const n of VOICES[tag] || []) { const v = at.find((k) => k.name === n || k.name.startsWith(`${n} `) || new RegExp(`\\b${n}\\b`).test(k.name)); if (v) return v }
    return at.find((v) => !FUN.test(v.name)) || near.find((v) => !FUN.test(v.name)) || null
  }

  // ── 导出 ────────────────────────────────────────────────────────────────
  const csvCell = (c) => { const s = String(c ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const toTxt = (b) => `${b.words.map((x) => x.art + x.w).join('\n')}\n`
  function toCsv(b, ui) {
    const n = NAMES[ui], xs = [...new Set(b.words.flatMap((x) => x.extra.map((e) => e[0])))]
    const mean = (x) => x.raw || x.m.map((k) => (k.pos ? `${k.pos} ` : '') + k.m).join('；')
    return `\uFEFF${[[n.word, n.mean, b.lang === 'ja' ? n.kana : n.ph, n.ex, ...xs], ...b.words.map((x) => [x.art + x.w, mean(x), x.ph, x.ex, ...xs.map((k) => x.extra.find((e) => e[0] === k)?.[1] || '')])].map((r) => r.map(csvCell).join(',')).join('\n')}\n`
  }
  /** 例句里标出这个词：前 / 词 / 后。找不到就整句放在前面。 */
  function splitEx(s, w) { const i = s.toLowerCase().indexOf(w.toLowerCase()); return i < 0 ? [s, '', ''] : [s.slice(0, i), s.slice(i, i + w.length), s.slice(i + w.length)] }
  const fileName = (s) => clean(s).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/^\.+/, '').replace(/ {2,}/g, ' ').trim().slice(0, 80)

  return {
    fail, MAX, LANGS, COL, NAMES, ST, KINDS, HEADER, KNOWN, clean, splitArt, kid, parseMean, brief, parseText, parseFile, shape, guessLang, inflate, buildImport, newTable, addStatusCols, bookMap, readBook, text, stKey,
    grade, statusOf, parseCards, streak, isDay, addDays, diffDays, dayOf, cellsOf, applyStatus, mergeRow, editsFor, applyEdits, landed, letters, fold, judge, options, usable, newGroup, nextKind, ask, settle, gradeOf, showCard, advance, steps, pickVoice, toTxt, toCsv, splitEx, fileName,
  }
})()

/* @@HOST */

// ── 文案 ──────────────────────────────────────────────────────────────────
const TEXT = {
  zh: {
    app: '单词', learn: '新学', review: '复习', todo: '个词', today: '今天', prac: '练习', books: '词书', all: '全部', modes: '练习方式', info: '资料', addBook: '加词书', back: '返回', more: '更多', streak: '连续 {n} 天', firstDay: '今天开始',
    easy: '太简单', hint: '提示', reveal: '看答案', go: '继续', next: '下一词', check: '检查', skip: '跳过', retype: '重打一遍', play: '播放', done: '完成', undo: '撤销', cancel: '取消',
    allDone: '今天的学完了', moreGroup: '点一下再学一组', later: '另有 {n} 个排到明天', noNew: '这本词书里没有要学的词了', noReview: '现在没有要复习的词', cantTry: '这本词书里没有能用这种题的词', needMean: '{n} 个词缺释义，补上才会考',
    kAsk: '1–4 选　空格 看答案　H 提示　P 发音', kAskM: '1–4 选　空格 看答案　H 提示', kCard: '空格 下一词　P 发音　I 资料', kCardM: '空格 下一词　I 资料', kDone: '空格 继续　P 发音　I 资料', kDoneM: '空格 继续　I 资料', kType: '回车 检查', kRe: '照着正确写法再打一遍，回车',
    uk: '英', us: '美', status: '状态', extra: '词书里的其他列', examples: '例句', notes: '我的笔记', after: '答完再看', noWord: '学习时，这里跟着当前的词换', simple: '简洁', rich: '丰富', mode: '词卡内容', openRow: '打开这条记录',
    t_mean: '看词选义', t_audio: '听音选义', t_type: '打单词', d_mean: '给单词，选意思。新词的第一遍都是它', d_audio: '只放声音，选意思', d_audioNo: '这台设备上没有能用的语音，暂时不出这种题', d_type: '看释义，把词逐字母打出来。新词放在一组的最后', always: '一直开着', try1: '试一题', modesNote: '开着的题型会混着出，改了从下一组开始算。', q_audio: '听到的是哪个意思？',
    jaP: '写汉字或假名都可以', right1: '对了', near1: '差一个字母', correct: '正确写法', easyToast: '{w} 标成了太简单，不再出现',
    sumT: '这一组学完了', sumRev: '这一组复习完了', sumS: '{n} 个词，记错过 {m} 个', due1: '明天', dueN: '{n} 天后', dueE: '不再出现', miss: '记错 {n} 次', hinted: '用了提示', neared: '差一个字母', rest: '休息一下', again: '再来一组', leftN: '今天还剩 新学 {a} · 复习 {b}',
    words: '{n} 词', current: '正在背', use: '背这本', using: '换成《{b}》了', expT: '导出 TXT', expC: '导出 CSV', openDb: '在数据库里打开', exported: '已导出 {f}', booksNote: '一本词书就是笔记库里的一个数据库文件，点封面翻词。',
    sExam: '考试词表', sFile: '导入', sLink: '用已有的数据库', sBlank: '空白词书', blankName: '新词书', name: '书名', lang: '语言', create: '新建', 
    ex_cet4: '四级', ex_cet6: '六级', ex_ky: '考研', ex_toefl: '托福', ex_ielts: '雅思', ex_gre: 'GRE', examT: '考试词表', examNote: '词表、音标和释义来自开源词典 ECDICT，常用的排在前面。', examMake: '加这本', making: '正在建词书…', examHas: '已经有了',
    imT: '导入词书', drop: '把文件拖进来，或者直接粘贴', pick: '选文件', kindsT: '支持这些', f_txt: 'TXT 一行一个词', f_txtD: '不背单词的自定义词书就是这种', f_csv: 'CSV / TSV', f_csvD: '生词本导出的表、自己做的表', f_xls: 'Excel', f_xlsD: '.xlsx，读第一张表', f_anki: 'Anki 导出的文本', f_ankiD: '在 Anki 里选「导出 → 纯文本」',
    got: '{f} · {c} 列 · {r} 行', gotS: '每一列放到哪里，已经先猜好了，不对就改。', r_word: '单词', r_mean: '释义', r_ph: '音标', r_kana: '假名', r_ex: '例句', r_own: '作为自己的列', r_skip: '不导入', colN: '第 {n} 列', moreRows: '下面还有 {n} 行', needWord: '选一列当单词，才能存。',
    m_total: '共 {n} 个词', m_dup: '重复 {n} 个，合并成一行', m_in: '{n} 个已经在别的词书里，进度共用，不会从头背', m_fill: '{n} 个缺释义，由词典补上', m_no: '{n} 个缺释义，先空着，补上才会考', saveBook: '存成词书', pasted: '粘贴的词书', noParse: '没认出内容，换一份试试', reading: '正在读…',
    linkT: '用已有的数据库', linkNote: '会在这张表的最后加三列：状态、下次复习、记错。已有的列和内容不动。', linkDb: '数据库', linkNone: '库里没有别的数据库', c_word: '单词是哪一列', c_mean: '释义是哪一列', none: '没有', linkGo: '加三列，当词书用',
    search: '搜词或释义', f_all: '全部', s_new: '未学', s_learning: '在学', s_known: '已掌握', s_easy: '太简单', addW: '加一个词', wW: '单词', wM: '释义，英语可以不填', add: '加上', noMean: '缺释义', noHit: '没有符合的词', setNew: '从头再学', hasWord: '{w} 已经在这本里了', cellChanged: '这一格刚被改过，没有覆盖',
    emptyT: '还没有词书', emptyD: '导入一份词表，或者从考试词表里挑一本。', emptyD0: '导入一份 TXT、CSV、Excel 或 Anki 文本。', noVaultT: '先打开一个笔记库', noVaultD: '词书存在笔记库里。', oldT: '这个版本用不了', oldD: '需要新一些的 Forsion。', loading: '正在读词书…', retry: '再试一次', errT: '先停在这里',
    bg: '底图', bg_paper: '宣纸浮光', bg_ink: '水墨流韵', bg_none: '纯色', set: '每天的量', daily: '每天新学', group: '一组几个词', cap: '一天最多复习', dailyD: '所有词书合在一起算', capD: '多出来的顺延到第二天', kinds: '题型', look: '外观',
    'n.flush': '这次的状态还没写进词书表格，进度已经记好，下次学完会再写。', 'n.save': '进度没存上：插件的数据文件夹写不进去。先别关 Forsion，会一直重试。', 'n.bad': '进度文件里有 {n} 行读不出来，已跳过，原文件没有动。', 'n.books': '词书设置这次没读出来，改动不会保存，原文件没有动。', 'n.set': '插件设置没读出来，先用默认的，改动不会保存。',
    'e.cards': '进度文件读不出来：{d}。没有当成没学过，也没有往里写。文件恢复以后点「再试一次」。', 'e.cards_newer': '进度文件是更新版本的插件写的：{d}。先把插件更新到最新。', 'e.tables': '笔记库还没读完，等一会儿再试。', 'e.vault': '中途换了笔记库，这一步没有做。', 'e.exists': '同名的词书太多了，换个名字。', 'e.unlisted': '词书已经写好，但 Forsion 还没认出来。重新打开这一页看看。', 'e.write': '没写进去，这张表可能是只读的。', 'e.books': '词书设置写不进去，这一步没有完成。',
    'e.too_big': '文件太大（超过 100 MB）', 'e.broken': '文件打不开，可能没下载完整', 'e.locked': '这是带密码的文件，先去掉密码再试', 'e.old_xls': '这是老的 .xls，用 Excel 另存为 .xlsx 再试', 'e.apkg': 'Anki 的牌组包还不能直接读。在 Anki 里选「导出 → 纯文本」再试', 'e.unknown': '不认识这种文件', 'e.other': '没有成功：{d}',
    cmdOpen: '打开单词', cmdLearn: '单词：新学一组', cmdReview: '单词：复习', cmdImport: '单词：导入词书',
  },
  en: {
    app: 'Words', learn: 'New', review: 'Review', todo: 'words', today: 'Today', prac: 'Practice', books: 'Word books', all: 'All', modes: 'Practice types', info: 'Details', addBook: 'Add word book', back: 'Back', more: 'More', streak: '{n}-day streak', firstDay: 'Starts today',
    easy: 'Too easy', hint: 'Hint', reveal: 'Show answer', go: 'Continue', next: 'Next word', check: 'Check', skip: 'Skip', retype: 'Type it again', play: 'Play', done: 'Done', undo: 'Undo', cancel: 'Cancel',
    allDone: 'Done for today', moreGroup: 'Click for one more group', later: '{n} more moved to tomorrow', noNew: 'No new words left in this book', noReview: 'Nothing to review right now', cantTry: 'No word in this book fits this type', needMean: '{n} words have no meaning yet, so they are not asked',
    kAsk: '1–4 choose   Space show answer   H hint   P play', kAskM: '1–4 choose   Space show answer   H hint', kCard: 'Space next word   P play   I details', kCardM: 'Space next word   I details', kDone: 'Space continue   P play   I details', kDoneM: 'Space continue   I details', kType: 'Enter to check', kRe: 'Type the correct spelling once, then Enter',
    uk: 'UK', us: 'US', status: 'Status', extra: 'Other columns', examples: 'Examples', notes: 'My notes', after: 'Answer first, then look', noWord: 'Shows the current word while you study', simple: 'Simple', rich: 'Rich', mode: 'Card content', openRow: 'Open this record',
    t_mean: 'Word to meaning', t_audio: 'Sound to meaning', t_type: 'Type the word', d_mean: 'See the word, pick the meaning. Always first for new words', d_audio: 'Hear it, pick the meaning', d_audioNo: 'No usable voice on this device, so this type is off for now', d_type: 'Type it letter by letter. For new words it comes at the end of a group', always: 'Always on', try1: 'Try one', modesNote: 'Types that are on get mixed. Changes apply from the next group.', q_audio: 'Which meaning did you hear?',
    jaP: 'Kanji or kana, both are fine', right1: 'Correct', near1: 'One letter off', correct: 'Correct spelling', easyToast: '{w} is marked too easy and won’t come back',
    sumT: 'Group finished', sumRev: 'Review finished', sumS: '{n} words, {m} missed', due1: 'Tomorrow', dueN: 'In {n} days', dueE: 'Won’t come back', miss: 'Missed {n}×', hinted: 'Used a hint', neared: 'One letter off', rest: 'Take a break', again: 'Another group', leftN: 'Left today: {a} new · {b} to review',
    words: '{n} words', current: 'Studying', use: 'Study this', using: 'Now studying {b}', expT: 'Export TXT', expC: 'Export CSV', openDb: 'Open as database', exported: 'Exported {f}', booksNote: 'Each word book is a database file in your vault. Click a cover to browse its words.',
    sExam: 'Exam lists', sFile: 'Import', sLink: 'Use an existing database', sBlank: 'Blank word book', blankName: 'New word book', name: 'Name', lang: 'Language', create: 'Create', 
    ex_cet4: 'CET-4', ex_cet6: 'CET-6', ex_ky: 'Postgraduate exam', ex_toefl: 'TOEFL', ex_ielts: 'IELTS', ex_gre: 'GRE', examT: 'Exam lists', examNote: 'Lists, phonetics and Chinese meanings come from the open dictionary ECDICT. Common words first.', examMake: 'Add', making: 'Making the word book…', examHas: 'Already added',
    imT: 'Import a word book', drop: 'Drop a file here, or paste', pick: 'Choose file', kindsT: 'Supported', f_txt: 'TXT, one word per line', f_txtD: 'Same as custom lists in other word apps', f_csv: 'CSV / TSV', f_csvD: 'Exported word lists, or your own table', f_xls: 'Excel', f_xlsD: '.xlsx, first sheet', f_anki: 'Text exported from Anki', f_ankiD: 'In Anki, choose Export, then plain text',
    got: '{f} · {c} columns · {r} rows', gotS: 'Each column has a first guess. Change it if it is wrong.', r_word: 'Word', r_mean: 'Meaning', r_ph: 'Phonetic', r_kana: 'Kana', r_ex: 'Example', r_own: 'Keep as own column', r_skip: 'Don’t import', colN: 'Column {n}', moreRows: '{n} more rows', needWord: 'Pick a column for the word first.',
    m_total: '{n} words', m_dup: '{n} repeated, merged', m_in: '{n} already in other books. They share progress', m_fill: '{n} without a meaning, filled from the dictionary', m_no: '{n} without a meaning. They stay empty and are not asked until you add one', saveBook: 'Save as word book', pasted: 'Pasted words', noParse: 'Nothing recognized. Try another file', reading: 'Reading…',
    linkT: 'Use an existing database', linkNote: 'Adds three columns at the end of the table: Status, Next review, Missed. Existing columns and content stay as they are.', linkDb: 'Database', linkNone: 'There is no other database in this vault', c_word: 'Word column', c_mean: 'Meaning column', none: 'None', linkGo: 'Add columns and use it',
    search: 'Search words or meanings', f_all: 'All', s_new: 'New', s_learning: 'Learning', s_known: 'Known', s_easy: 'Too easy', addW: 'Add a word', wW: 'Word', wM: 'Meaning, optional for English', add: 'Add', noMean: 'No meaning', noHit: 'No matching words', setNew: 'Learn again from the start', hasWord: '{w} is already in this book', cellChanged: 'This cell was just changed elsewhere, so it was left alone',
    emptyT: 'No word books yet', emptyD: 'Import a word list, or pick an exam list.', emptyD0: 'Import a TXT, CSV, Excel or Anki text file.', noVaultT: 'Open a vault first', noVaultD: 'Word books are stored in your vault.', oldT: 'Not available in this version', oldD: 'This needs a newer Forsion.', loading: 'Reading word books…', retry: 'Try again', errT: 'Stopped here',
    bg: 'Background', bg_paper: 'Paper light', bg_ink: 'Ink tide', bg_none: 'Plain', set: 'Daily amount', daily: 'New words a day', group: 'Words in a group', cap: 'Reviews a day, at most', dailyD: 'Counted across all word books', capD: 'The rest move to the next day', kinds: 'Question types', look: 'Appearance',
    'n.flush': 'The status columns were not saved to the table this time. Your progress is recorded, and the next group will write them again.', 'n.save': 'Progress was not saved: the plugin data folder can’t be written. Keep Forsion open while it keeps trying.', 'n.bad': '{n} lines in the progress file can’t be read and were skipped. The file was left as it is.', 'n.books': 'Word book settings can’t be read right now. Changes won’t be saved, and the file was left as it is.', 'n.set': 'Plugin settings can’t be read. Using the defaults, and changes won’t be saved.',
    'e.cards': 'The progress file can’t be read: {d}. Nothing was treated as unlearned, and nothing was written to it. Once the file is back, click Try again.', 'e.cards_newer': 'The progress file was written by a newer version of this plugin: {d}. Update the plugin first.', 'e.tables': 'The vault is still loading. Try again in a moment.', 'e.vault': 'The vault was switched, so this step was not done.', 'e.exists': 'Too many word books share this name. Pick another.', 'e.unlisted': 'The word book was written, but Forsion has not listed it yet. Reopen this page.', 'e.write': 'Not saved. This table may be read-only.', 'e.books': 'Word book settings can’t be saved, so this step was not finished.',
    'e.too_big': 'The file is too large (over 100 MB)', 'e.broken': 'The file can’t be opened. The download may be incomplete', 'e.locked': 'This file has a password. Remove it and try again', 'e.old_xls': 'This is an old .xls file. Save it as .xlsx in Excel and try again', 'e.apkg': 'Anki deck packages can’t be read directly yet. In Anki, choose Export, then plain text', 'e.unknown': 'Unknown file type', 'e.other': 'That did not work: {d}',
    cmdOpen: 'Open Words', cmdLearn: 'Words: learn a group', cmdReview: 'Words: review', cmdImport: 'Words: import a word book',
  },
}

// ── 宿主：智库、插件数据、词书 ────────────────────────────────────────────
// 进度写在插件自己的数据里（ctx.storage，跟着这台电脑上的 Forsion，不分智库）；
// 每个智库另有两份小文件：books.json 正在背哪本、哪些表被指定成词书；sync.json 上次看到的状态格子。
const CARDS = 'cards.jsonl', BOOKS = 'books.json', SYNC = 'sync.json', LOCK = 'forsion-vocab-write'
const uiLang = () => (ctx.getLocale?.() === 'en' ? 'en' : 'zh')
const t = (key, vars = {}) => (TEXT[uiLang()][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
const errText = (e) => (TEXT.zh[`e.${e?.code}`] ? t(`e.${e.code}`, { d: e.detail ?? '' }) : t('e.other', { d: e?.message || '?' }))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const root = () => ctx.app.vaultRoot?.() || null
const today = () => core.dayOf(Date.now())
const supported = () => !!(ctx.databases?.mutate && ctx.storage?.append && ctx.app.writeFileScoped && ctx.app.workFolder && ctx.ui?.contextMenu && ctx.ui?.openDialog && ctx.ui?.icon && navigator.locks)
const DEFAULTS = { daily: 20, group: 10, cap: 100, on: { audio: true, type: true }, bg: 'paper', rich: false, left: false }

// 一个窗口一份状态，几个视图共用
const S = {
  gone: false, home: undefined, phase: 'loading', error: null, books: [], cur: '', links: {}, sync: {}, readable: { books: true, sync: true },
  cards: new Map(), days: new Map(), bad: 0, last: 0, fresh: true, unsaved: [], saveFail: false, late: false, note: '', page: 'home', set: structuredClone(DEFAULTS), setOk: true,
}
const listeners = new Set()
const redraw = () => { for (const f of [...listeners]) f() }
const say = (msg, opts = {}) => ctx.notify?.(msg, opts)

// ── 词典（考试词表和英语释义，随包带，用到才解开）─────────────────────────
let dictMap = null, dictLoad = null
function loadDict() {
  return dictLoad ||= (async () => {
    if (!DATA.dict) return (dictMap = new Map())
    const raw = Uint8Array.from(atob(DATA.dict), (c) => c.charCodeAt(0)), map = new Map()
    for (const l of new TextDecoder().decode(await core.inflate(raw, 'gzip')).split('\n')) { const [w, ph, m, tag] = l.split('\t'); if (w) map.set(core.kid('en', w), { w, ph, m, tag: +tag }) }
    return (dictMap = map)
  })().catch((e) => { console.error('[vocab] 词典解不开', e); return (dictMap = new Map()) })
}
const dict = (id) => dictMap?.get(id)
/** 选项不够时从词典里借几个词。 */
let spare = null
const spareWords = (lang) => (lang !== 'en' || !dictMap ? [] : (spare ||= [...dictMap].slice(0, 4000).map(([id, d]) => ({ id, lang: 'en', w: d.w, art: '', m: core.parseMean(d.m) }))))

// ── 进度文件：只追加 ──────────────────────────────────────────────────────
async function readCards() {
  let raw
  try { raw = await ctx.storage.readText(CARDS) } catch { throw core.fail('cards', await fileAt(CARDS)) }
  try { return core.parseCards(raw) } catch (e) { throw core.fail(e.code, await fileAt(CARDS)) }
}
const fileAt = async (p) => (await ctx.storage.hostPath?.(p).catch(() => null)) || p
/** 读的这会儿自己又记了几条，就留更晚的那条。 */
function takeCards(c) {
  for (const [id, x] of S.cards) if (!(c.cards.get(id)?.t >= x.t)) c.cards.set(id, x)
  for (const [d, x] of S.days) { const y = c.days.get(d); if (!y) c.days.set(d, x); else for (const k of ['new', 'review']) for (const id of x[k]) y[k].add(id) }
  S.cards = c.cards; S.days = c.days; S.bad = c.bad; S.last = Math.max(S.last, c.last); S.fresh = c.fresh
}
/** 别的窗口也可能在写，开始一组之前重读一遍；还没存上的几条补回来。 */
async function refreshCards() { const c = await readCards(); takeCards(c); for (const l of S.unsaved) remember(l) }
function remember(l) {
  S.cards.set(l.id, l); S.last = Math.max(S.last, l.t)
  if (l.k === 'new' || l.k === 'review') { const d = core.dayOf(l.t), x = S.days.get(d) || { new: new Set(), review: new Set() }; x[l.k].add(l.id); S.days.set(d, x) }
}
/** list = [[词 id, 进度, 缘由]]。先记在内存里再追加到文件；写失败的留着，下次一起写。 */
function saveCards(list) {
  for (const [id, c, k] of list) { const l = { id, t: Math.max(Date.now(), S.last + 1), k, ...c }; if (!l.easy) delete l.easy; remember(l); S.unsaved.push(l) }
  return pushCards()
}
/** 没存上的几条在浏览器存储里也留一份：这时重载或停用插件，下次打开还能补上。 */
const STASH = 'forsion-vocab-unsaved'
function stash() { try { if (S.unsaved.length) localStorage.setItem(STASH, JSON.stringify(S.unsaved)); else localStorage.removeItem(STASH) } catch { /* 存不下就只留在内存里 */ } }
function unstash() {
  let list = []
  try { list = JSON.parse(localStorage.getItem(STASH)) || [] } catch { return }
  for (const l of list) if (l?.id && !S.unsaved.some((x) => x.id === l.id && x.t === l.t) && !(S.cards.get(l.id)?.t >= l.t)) { S.unsaved.push(l); remember(l) }
  if (S.unsaved.length) void pushCards()
}
let pushing = Promise.resolve()
const pushCards = () => (pushing = pushing.then(async () => {
  const batch = S.unsaved.slice(); if (!batch.length) return
  // 每条前面都换行：上次断电留下的半行不会粘坏这一条
  const text = `${S.fresh ? `${core.HEADER}` : ''}\n${batch.map((x) => JSON.stringify(x)).join('\n')}\n`
  try { await ctx.storage.append(CARDS, text); S.fresh = false; S.unsaved.splice(0, batch.length); if (S.saveFail || S.unsaved.length) stash(); S.saveFail = false; bus?.postMessage('cards') } catch (e) { stash(); console.error('[vocab] 进度没存上', e); if (!S.saveFail) { S.saveFail = true; redraw() } }
}))
/** 每答一题一行，按月分文件。进度页用，这一步只记不读。 */
function logAnswer(q, r, kind) {
  const now = Date.now(), line = { t: now, id: q.id, k: q.kind, r, g: kind, ...(q.hint ? { h: 1 } : {}), ms: Math.min(6e5, now - q.at) }
  ctx.storage.append(`answers/${core.dayOf(now).slice(0, 7)}.jsonl`, `\n${JSON.stringify(line)}\n`).catch((e) => console.warn('[vocab] 作答记录没存上', e))
}
const bus = typeof BroadcastChannel === 'function' ? new BroadcastChannel('forsion-vocab') : null
if (bus) bus.onmessage = ({ data }) => { if (S.gone) return; if (data === 'set') void loadSet(); else if (S.phase === 'ready') refreshCards().then(redraw, () => {}) }

// ── 智库里的两份小文件 ────────────────────────────────────────────────────
/** 读不到（readable = false）：这次不写回，免得盖掉。内容坏了：原件改名留着，再写新的。 */
async function readSmall(name) {
  let raw
  try { raw = await ctx.storage.vault().readText(name) } catch { return { data: null, ok: false } }
  if (raw === null) return { data: null, ok: true }
  try { const d = JSON.parse(raw); if (d?.v === 1) return { data: d, ok: true } } catch { /* 往下走 */ }
  try { await ctx.storage.vault().move(name, `${name}.broken-${Date.now()}`); return { data: null, ok: true } } catch { return { data: null, ok: false } }
}
let writing = Promise.resolve() // 一份一份写；重读之前也等它写完，免得读回上一版
/** key 那一层按词书的路径合并：别的窗口记下、这个窗口还不知道的词书留着。读不出来就不写。 */
function writeSmall(name, key, data, home) {
  const mine = structuredClone(data), ok = () => S.readable[name === BOOKS ? 'books' : 'sync'] && root() === home
  return (writing = writing.then(() => navigator.locks.request(`${LOCK}-${name}`, async () => {
    if (!ok()) return false
    try {
      const raw = await ctx.storage.vault().readText(name), was = raw === null ? {} : JSON.parse(raw)
      if (!ok()) return false
      await ctx.storage.vault().write(name, JSON.stringify({ v: 1, ...mine, [key]: { ...was[key], ...mine[key] } })); return true
    } catch (e) { console.error('[vocab] 没存上', name, e); return false }
  })))
}
const saveBooks = () => writeSmall(BOOKS, 'links', { cur: S.cur, links: S.links }, S.home)
const saveSync = () => writeSmall(SYNC, 'books', { books: S.sync }, S.home)

// ── 找词书、盯着它们 ──────────────────────────────────────────────────────
/** 等宿主把库读完再拿一份全的。没读完时的空列表不是「没有表」。 */
function allTables(home, ms = 60000) {
  return new Promise((ok, no) => {
    let off = null, over = false
    const end = (f) => { if (over) return; over = true; clearTimeout(timer); setTimeout(() => off?.(), 0); f() }
    const timer = setTimeout(() => end(() => no(core.fail('tables'))), ms)
    off = ctx.databases.subscribe(({ ready, databases }) => { if (root() !== home) end(() => no(core.fail('vault'))); else if (ready) end(() => ok(databases)) })
  })
}
// 设置窗口里也会跑一份插件。画过界面的那份才读词书、写进度，免得几份一起忙
let awake = false
function wake() { if (!awake) { awake = true; void load() } }
let turn = 0, offDb = null
const unwatch = () => { offDb?.(); offDb = null }
async function load() {
  const my = ++turn, home = root(), stale = () => S.gone || my !== turn || root() !== home
  if (home !== S.home) { unwatch(); study.drop(); pending.clear(); Object.assign(S, { home, books: [], cur: '', links: {}, sync: {}, error: null, phase: 'loading', note: '' }) }
  if (!home) { S.phase = 'novault'; return redraw() }
  if (!supported()) { S.phase = 'unsupported'; return redraw() }
  redraw()
  try {
    for (let i = 0; !ctx.storage.vault(); i++) { if (i > 40) throw core.fail('tables'); await wait(250); if (stale()) return }
    await writing
    const [cards, books, sync] = await Promise.all([readCards(), readSmall(BOOKS), readSmall(SYNC)])
    if (stale()) return
    if (!study.busy()) { takeCards(cards); for (const l of S.unsaved) remember(l); unstash() }
    S.readable = { books: books.ok, sync: sync.ok }
    if (!books.ok) S.note = t('n.books')
    S.links = books.data?.links || {}; S.sync = sync.data?.books || {}; S.cur = books.data?.cur || S.cur
    await loadDict()
    const tables = await allTables(home); if (stale()) return
    relink(tables)
    take(tables)
    S.phase = 'ready'; watch(); redraw()
    if (!study.busy() && S.books.some((b) => b.map.status && core.editsFor(b, S.cards, S.sync[b.path]?.at, S.sync[b.path]?.hold).length)) void flush() // 上次学到一半关掉、或没落盘的，补写一次
  } catch (e) { if (!stale()) { unwatch(); S.phase = 'error'; S.error = e; redraw() } }
}
/** 宿主说改名了：指定关系、上次看到的格子、正在背哪本都跟着换到新路径。folder = 整个文件夹改名。 */
function moved(from, to, folder) {
  if (S.phase !== 'ready') return
  const at = (p) => (p === from ? to : folder && p.startsWith(`${from}/`) ? to + p.slice(from.length) : '')
  for (const map of [S.links, S.sync]) for (const p of Object.keys(map)) { const n = at(p); if (n && !map[n]) map[n] = map[p] }
  if (at(S.cur)) S.cur = at(S.cur)
  return Promise.all([saveBooks(), S.unsaved.length || flushing || S.late ? null : saveSync()])
}
/** Forsion 没开着的时候改的名：那条路径上没有表了，而别处恰好只有一张带着状态列、又有同一列的表。原来那条留着，表回来了照样认得。 */
function relink(tables) {
  const paths = new Set(tables.map((d) => d.path))
  for (const [p, l] of Object.entries(S.links)) {
    if (paths.has(p)) continue
    const c = tables.filter((d) => !S.links[d.path] && d.kind === 'table' && d.columns.some((k) => k.id === core.COL.status) && d.columns.some((k) => k.id === l.word) && !core.bookMap(d))
    if (c.length === 1) { S.links[c[0].path] = l; if (S.cur === p) S.cur = c[0].path; void saveBooks() }
  }
}
function take(tables) {
  S.books = tables.map((d) => { const m = core.bookMap(d, S.links[d.path]); return m && core.readBook(d, m, dict) }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name))
  align()
}
function watch() {
  unwatch()
  const paths = S.books.map((b) => b.path); if (!paths.length) return
  const home = S.home; let first = true
  offDb = ctx.databases.subscribe(({ ready, databases }) => {
    if (first) { first = false; if (ready && databases.length === paths.length) return } // 刚读过同一份
    if (!ready || S.gone || root() !== home) return
    if (databases.length < paths.length) return void setTimeout(() => { if (root() === home) load() }, 400) // 改名、挪走或删掉
    take(databases); redraw()
  }, paths)
}
const book = (path) => S.books.find((b) => b.path === (path || S.cur)) || (path ? null : S.books[0]) || null

// ── 对齐：用户在表里改了状态，就照着换进度 ────────────────────────────────
let syncTimer = 0
/** 正在写、还没落盘的行：路径 → 行 → 写之前的三格。没写成时宿主会把表退回这个样子，那不是用户改的。 */
const pending = new Map()
function align() {
  if (study.busy()) return // 一组中间不动进度，结束时再对
  const list = [], day = today(); let changed = false
  for (const b of S.books) {
    if (!b.map.status) continue
    const led = S.sync[b.path], rows = led?.rows || {}, next = {}, hold = {}, quiet = !led || !flushing
    for (const r of b.rows) {
      const back = pending.get(b.path)?.get(r.row) === r.now.join('|'), c = back ? undefined : core.mergeRow(S.cards.get(r.id), led ? rows[r.row] || ['', '', ''] : null, r.now, day)
      if (c) { list.push([r.id, c, 'user']); S.cards.set(r.id, { ...c, id: r.id, t: S.last }) } // 同一轮里别的词书要看到换过的
      if (r.now.some(Boolean)) next[r.row] = r.now
      // 格子变过、又没当成用户的意思（清空、旧版表格、头一次见这张表就对不上）：先不写，等再次答到。正在写表时的来回不算
      const k = S.cards.get(r.id), was = led?.hold?.[r.row] || 0
      if (k && quiet && !c && !back && r.now.join('|') !== (led ? rows[r.row] || ['', '', ''] : ['', '', '']).join('|') && core.cellsOf(k).join('|') !== [core.stKey(r.now[0]), r.now[1], r.now[2]].join('|')) hold[r.row] = S.last
      else if (k && k.t <= was) hold[r.row] = was
    }
    if (!led || JSON.stringify([next, hold]) !== JSON.stringify([rows, led.hold || {}])) changed = true
    S.sync[b.path] = { at: led?.at ?? 0, rows: next, hold }
  }
  // 先记进度，再记「看到了哪些格子」：反过来的话，中间断掉这次改动就再也认不出来了
  const save = () => { if (!S.unsaved.length && !flushing && !S.late) void saveSync() } // 上次写表没落盘时，内存里看到的格子还不作数
  if (list.length) void saveCards(list).then(save)
  else if (changed) { clearTimeout(syncTimer); syncTimer = setTimeout(save, 800) }
}

// ── 写回表：每组结束一次 ──────────────────────────────────────────────────
let flushing = null, flushAgain = false
function flush() {
  if (flushing) { flushAgain = true; return flushing }
  return (flushing = doFlush().catch((e) => { console.error('[vocab] 写回表', e); S.note = t('n.flush') }).then(() => { flushing = null; redraw(); if (flushAgain) { flushAgain = false; return flush() } }))
}
async function doFlush() {
  const home = S.home
  if (S.phase !== 'ready' || !S.readable.sync) return
  await navigator.locks.request(LOCK, async () => {
    let late = false
    for (const path of S.books.map((b) => b.path)) {
      const b = book(path); if (!b?.map.status || S.gone || root() !== home) continue
      const led = () => (S.sync[path] ||= { at: 0, rows: {} }), upto = S.last, edits = core.editsFor(b, S.cards, led().at, led().hold)
      if (!edits.length) { led().at = upto; continue }
      let nothing = false; pending.set(path, new Map(edits.map((e) => [e.row, e.from.join('|')])))
      const ok = ctx.databases.mutate(path, (d) => { if (root() !== home) return null; const x = core.applyEdits(d, edits, b.map, uiLang()); nothing = !x; return x })
      if (!ok && nothing) { pending.delete(path); led().at = upto; continue } // 这几格刚被用户改过：不写，等下一份快照来对
      const db = ok && (await onDisk(path, edits, home, b.map))
      if (!db) { late = true; continue }
      pending.delete(path)
      const now = new Map(db.rows.map((r) => [r.id, r]))
      for (const e of edits) { const r = now.get(e.row); if (r) led().rows[e.row] = [core.COL.status, core.COL.due, core.COL.miss].map((k) => core.text(r.cells[k])) }
      led().at = upto
    }
    if (S.gone || root() !== home) return
    S.late = late; S.note = late ? t('n.flush') : S.note === t('n.flush') ? '' : S.note
    if (!late) await saveSync()
  })
}
/** 等宿主落盘，返回盘上的表；对不上返回 null，下次再写。 */
async function onDisk(path, edits, home, map) {
  for (let i = 0; i < 20; i++) {
    await wait(i ? 500 : 700)
    if (S.gone || root() !== home) return null
    try { const raw = await ctx.app.readFile(path), db = raw && JSON.parse(raw); if (db && core.landed(db, edits, map)) return db } catch { /* 再看 */ }
  }
  return null
}

// ── 建词书、加词、改格子 ──────────────────────────────────────────────────
/** 文件名撞了就在后面加数字，不覆盖。 */
async function createBook({ name, lang, words, extra }) {
  const home = S.home, base = core.fileName(name) || t('blankName'), dir = ctx.app.workFolder()
  for (let i = 1; i < 100; i++) {
    const nm = i > 1 ? `${base} ${i}` : base, path = `${dir}/${nm}.db`
    if ((await ctx.app.readFile(path)) !== null) continue
    const table = core.newTable({ name: nm, lang, ui: uiLang(), words, extra })
    if (!(await ctx.app.writeFileScoped(path, JSON.stringify(table, null, 2), home, { create: true }))) continue
    if (!S.books.length || !S.cur) S.cur = path
    await untilListed(path, home)
    return path
  }
  throw core.fail('exists')
}
/** 新文件要等宿主认出来。 */
async function untilListed(path, home) {
  for (let i = 0; i < 40; i++) {
    if (root() !== home) throw core.fail('vault')
    const tables = await allTables(home)
    if (tables.some((d) => d.path === path)) { relink(tables); take(tables); watch(); await saveBooks(); redraw(); return }
    await wait(250)
  }
  throw core.fail('unlisted')
}
/** 指定一张已有的表当词书：只加三列，别的一格不动。 */
async function linkBook(path, link) {
  const home = S.home, ui = uiLang()
  if (!S.readable.books) throw core.fail('books')
  await navigator.locks.request(LOCK, async () => {
    let same = false
    const ok = ctx.databases.mutate(path, (d) => { if (root() !== home) return null; const x = core.addStatusCols(d, ui); same = !x; return x })
    if (!ok && !same) throw core.fail('write')
  })
  S.links[path] = link; if (!S.cur) S.cur = path
  if (!(await saveBooks())) throw core.fail('books')
  await load()
}
const useBook = (path) => { S.cur = path; void saveBooks(); redraw() }
async function addWord(b, w, mean) {
  const id = core.kid(b.lang, w); if (!id) return false
  if (b.byId.has(id)) { say(t('hasWord', { w: core.clean(w) }), { key: 'vocab' }); return false }
  const cells = { [b.map.word]: core.clean(w) }, d = b.lang === 'en' ? dict(id) : null
  if (b.map.mean && (mean || d?.m)) cells[b.map.mean] = core.clean(mean) || d.m
  if (b.map.ph && d?.ph) cells[b.map.ph] = d.ph
  const row = await ctx.databases.addRow(b.path, cells, core.clean(w))
  if (!row) say(t('e.write'), { level: 'warning', key: 'vocab' })
  return !!row
}
function setMean(b, x, v) {
  if (!b.map.mean || v === x.raw) return
  if (!ctx.databases.setCell(b.path, x.row, b.map.mean, v || undefined, { value: x.raw || null })) say(t('cellChanged'), { level: 'warning', key: 'vocab' })
}
/** 在词表里或答题时改状态：先记进度，再写回表。 */
async function setStatus(id, key) { const c = core.applyStatus(S.cards.get(id), key, today()); await saveCards([[id, c, key === 'easy' ? 'easy' : 'user']]); redraw(); return flush() }

// ── 今天的量 ──────────────────────────────────────────────────────────────
const done = () => S.days.get(today()) || { new: new Set(), review: new Set() }
const freshOf = (b) => (b ? b.words.filter((x) => core.usable(x) && core.statusOf(S.cards.get(x.id)) === 'new') : [])
const learnedOf = (b) => b.words.filter((x) => core.statusOf(S.cards.get(x.id)) !== 'new').length
/** 到期的词，从所有词书里找；正在背的那本优先给内容。 */
function dueWords() {
  const day = today(), seen = new Set(), out = [], cur = book()
  for (const b of [cur, ...S.books.filter((x) => x !== cur)].filter(Boolean)) for (const x of b.words) {
    const c = S.cards.get(x.id)
    if (seen.has(x.id) || !(c?.s > 0) || c.easy || c.due > day || !core.usable(x)) continue
    seen.add(x.id); out.push(x)
  }
  return out.sort((a, b) => (S.cards.get(a.id).due < S.cards.get(b.id).due ? -1 : 1))
}
let memo = {}
function counts() {
  const key = [S.last, S.cur, today(), S.set.daily, S.set.cap].join('|')
  return memo.key === key && memo.books === S.books && memo.cards === S.cards ? memo.v : (memo = { key, books: S.books, cards: S.cards, v: count() }).v
}
function count() {
  const d = done(), due = dueWords().length, room = Math.max(0, S.set.cap - d.review.size)
  return { new: Math.min(Math.max(0, S.set.daily - d.new.size), freshOf(book()).length), review: Math.min(due, room), later: Math.max(0, due - room), fresh: freshOf(book()).length, streak: core.streak(S.days, today()) }
}

// ── 声音 ──────────────────────────────────────────────────────────────────
const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
let voices = []
const readVoices = () => { voices = synth?.getVoices?.() || []; redraw() }
if (synth) { voices = synth.getVoices() || []; synth.addEventListener?.('voiceschanged', readVoices) }
const voiceFor = (tag) => (synth ? core.pickVoice(voices, tag) : null)
const env = { voice: (lang) => !!voiceFor(core.LANGS[lang]?.tag || lang) }
function speak(text, tag) {
  const v = voiceFor(tag); if (!v || !text) return
  try { synth.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 0.92; synth.speak(u) } catch { /* 没有声音就不出声 */ }
}

// ── 学一组 ────────────────────────────────────────────────────────────────
const study = {
  g: null, q: null, last: null, undo: null,
  busy: () => !!study.g && study.g.kind !== 'try',
  drop() { study.g = null; study.q = null },
  pool: (lang) => S.books.filter((b) => b.lang === lang).sort((a, b) => (a.path === S.cur ? -1 : b.path === S.cur ? 1 : 0)).flatMap((b) => b.words).filter(core.usable),
  /** kind：new / review / try。force 只给「试一题」用。 */
  async start(kind, force) {
    const b = book(); if (!b) return false
    if (kind !== 'try') { try { await refreshCards() } catch (e) { S.phase = 'error'; S.error = e; redraw(); return false } align() }
    const c = counts(), n = S.set.group
    const words = kind === 'new' ? freshOf(b).slice(0, c.new > 0 ? Math.min(n, c.new) : n) : kind === 'review' ? dueWords().slice(0, Math.min(n, c.review)) : b.words.filter((x) => core.KINDS[force].can(x, env)).slice(0, 1)
    if (!words.length) { say(t(kind === 'new' ? 'noNew' : kind === 'review' ? 'noReview' : 'cantTry'), { key: 'vocab' }); return false }
    study.g = core.newGroup({ kind, words, on: S.set.on, force, prev: S.cards }); study.last = null
    study.next(); return true
  },
  next() {
    const g = study.g, x = g.words.get(g.queue[0])
    study.q = { ...core.ask(g, { env, pool: study.pool(x.lang), more: spareWords(x.lang) }), at: Date.now() }
    if (core.KINDS[study.q.kind].sound) study.say()
  },
  word: () => study.g?.words.get(study.q?.id),
  say(tag) { const x = study.word(); if (x) speak(x.art + x.w, tag || core.LANGS[x.lang]?.tag || x.lang) },
  settle(r) {
    const { g, q } = study, ready = core.settle(g, q, r)
    if (g.kind !== 'try') logAnswer(q, r, g.kind)
    if (ready) study.record(q.id)
    redraw()
  },
  /** 从这个词开始前的进度算起，所以同一组里记几次都不会叠加；结果没变就不再记。 */
  record(id) {
    const { g } = study, now = S.cards.get(id)
    if (now?.t !== (g.mine[id] ?? g.prev.get(id)?.t)) { if (now?.easy) return; g.prev.set(id, now); g.saved[id] = '' } // 别的窗口刚记过这个词：接着它往下算，不盖掉
    const key = `${core.gradeOf(g, id)}|${g.wrong[id] || 0}`; if (g.saved[id] === key) return; g.saved[id] = key; void saveCards([[id, core.grade(g.prev.get(id), core.gradeOf(g, id), today(), g.wrong[id] || 0), g.kind]])
    g.mine[id] = S.cards.get(id).t
  },
  pick(i) { const q = study.q; if (q?.phase !== 'ask' || !q.opts || i >= q.opts.length || q.cut.includes(i)) return; q.pick = i; study.settle(i >= 0 && q.opts[i].id === q.id ? 'ok' : 'no') },
  submit(give) {
    const q = study.q, x = study.word(); if (!q) return
    if (q.phase === 'retype') {
      if (q.shown) { q.shown = false; q.v = '' } else if (core.judge(x, q.v) === 'ok') { q.phase = 'done'; q.redo = true } else if (core.letters(q.v)) q.shown = true
      return redraw()
    }
    if (q.phase !== 'ask' || (!give && !core.letters(q.v))) return
    const r = give ? 'no' : core.judge(x, q.v)
    if (r !== 'ok') q.shown = true
    study.settle(r)
  },
  hint() {
    const q = study.q, x = study.word(); if (q?.phase !== 'ask') return
    q.hint = true
    if (core.KINDS[q.kind].typed) { // 多露一个字母
      const ja = x.lang === 'ja', a = [...(ja ? x.ph || x.w : core.letters(x.w))], v = [...(ja ? q.v : core.letters(q.v))]; let k = 0
      while (k < v.length && k < a.length && core.fold(v[k]) === core.fold(a[k])) k++
      q.v = a.slice(0, k + 1).join('')
    } else if (q.kind === 'mean' && !x.ex && !q.cut.length && q.opts.length > 2) q.cut = q.opts.map((o, i) => (o.id === q.id ? -1 : i)).filter((i) => i >= 0).slice(0, q.opts.length - 2) // 没有例句，就去掉几个错的
    redraw()
  },
  go() { const { g, q } = study; if (!g || q.phase === 'ask' || q.phase === 'retype') return; if (core.showCard(g, q)) { q.phase = 'card'; return redraw() } study.advance() },
  advance() { if (core.advance(study.g)) study.next(); else return study.finish(); redraw() },
  /** 学完，或者中途离开：把已经记下的写回表。 */
  finish(quit) {
    const { g } = study; if (!g) return
    study.g = null; study.q = null
    if (g.kind === 'try') { S.page = 'modes'; onStudyEnd(); return redraw() }
    if (quit) { S.page = 'home' } else { study.last = { kind: g.kind, rows: g.ids.map((id) => { const x = g.words.get(id), c = S.cards.get(id); return { w: x.art + x.w, easy: !!g.easy[id], wrong: g.wrong[id] || 0, hint: !!g.hint[id], near: !!g.near[id], days: c?.due ? Math.max(1, core.diffDays(today(), c.due)) : 1 } }) }; S.page = 'summary' }
    align(); onStudyEnd(); redraw(); void flush()
  },
  easy() {
    const { g, q } = study; if (!g || g.kind === 'try') return
    const id = q.id, x = study.word(), was = S.cards.get(id), snap = structuredClone({ ...g, words: null, prev: null }), qs = structuredClone(q), keep = { words: g.words, prev: g.prev }
    g.easy[id] = 1; g.last = true
    void saveCards([[id, core.applyStatus(was, 'easy', today()), 'easy']]); const mine = S.cards.get(id).t
    say(t('easyToast', { w: x.art + x.w }), { key: 'vocab', undo: true, action: { label: t('undo'), run: () => {
      if (S.cards.get(id)?.t !== mine) return // 之后又有了新的进度（别的窗口、表里改过），旧的不盖回去
      const back = was ? { ...was } : core.applyStatus(null, 'new', today()); delete back.id; delete back.t; delete back.k
      void saveCards([[id, { easy: false, ...back }, 'undo']])
      if (study.g === g) { Object.assign(g, snap, keep); study.q = qs; redraw() } else { redraw(); void flush() }
    } } })
    study.advance()
  },
}

const DATA = {"bg":{"paper":"data:image/webp;base64,UklGRuwgAABXRUJQVlA4WAoAAAAgAAAAPwYAFAIASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDgg/h4AADBEAZ0BKkAGFQI+bTSVSaQxKaagsYkCIA2JaW7cz+uw4VOBTsD+YLDND3p3fwZj+q5mHZckRC3VhMsnEYeLv+qxjPBP/+wa/9qtj3Mlvf/sK9/9W3tvTG01NcD30AWjmsK1+WJAH7XF7kfYI94c1hWr3I+wR7w316k5rCtXuSibyxHydAj/H80efIHWFbxoCRq6+aT1PCdzCBn1t7k6oNBJH1sMxcDmXWaGu7U+msRnysg1bQRJJR+ahKs0EY7Eq0+nDx0dDHH2l3ZHkC65iYOJLQERWSut+EsQ38kuCIXwcJB350mSFnoVegbgS1+oQK2uZM1IiBWwu1dArcPtGOpRLZSbYYFyD0s1PpWJx8Vb1hCKGZcnCQ8ReOsruuPHGDf2X0sdUIFzkUyM0ASLxGOdzn2KJHgbBhnIyEHCUGqMjlERBGZn3/IECt4I1oY0ld2xplxPegEVcnBwlQ2sMcu/v7J8aP38x6iyy8vDjmyUPVQIIXYTylvYkgy+RO05W130VoekuFsUosZuE9KREz+eNJ+/npVSTpKNIUjxatmexRDn85kq9U6lEPudb88qKZmhfMc0f39O8X1AVN6k49G3rtrM/zVQmJJJz8zbeIOhlm/eYgooHK2XEWW4jHKoySxeV0lqs0wh1Vkfe+hTk6KaVChSexR2QHX746H0ZmkHkGUZbPpY5lsjweE1F8WNA5gQ+zoMGwWmLLA6WrupPlxUi0ZD4MIDu5sYq5uc91Y/hbv20R+FZhULNb4IpJxnGBmPcMnqd713WIE5s0guCqXQZ46ogUN5goEv1L45hRMPBEBh0DMm8MbsOPpsUyH+YuhwF4mI37hIGwA896zii1P2+oQw2cfrRUMJauCtRfUfsIu/lGRbla39w6wj7zD73OkWeLB9bQpSr39844o1LSC0U1Beus9v49/GI52TNOtknQgUnIC2VKjmDR+iGZLxbGcMcIFbzqWg/vD34HWdp9G0iV4HVH8R9DY1dRd6WC1WwdXbMmVDuNQ5fZAC56RJnP1WmXsW6q5vdgvL0td38VmTZWj5MBSCffzCoKUGCl9ondOfliQEfqzVRhLt2fLB+rNUGD2me062jGuRdQEO0JmnFX5uk2Ke5TwI3YBDwi5hYEbEVEBXUAREwnA8ln8bBgtiw5JzymfzDse9Bnx5+6Q/WzbSaAS1+WI0UPahEIYBYpBgK7koVhSmBdwps4M2v2EZq+o7NVnBMmCn3zyIKPJP25Qs/3QFiLcFM2HdedPVwpBSA0JSrDIl5tH0cHVAiwIEvOs11ONUvWya2HWYRamwGqwZme1rl3pMGJAp1F20QC6NSglagfHuNXEBRqLUa/6h5fScfC7hsRNEFAqVLTPf6fBSbZOBT0XIkfpg6XNbpEiG/m02/QxqCTQkNPm3OoLcoSe/ovMeWWPCKwepMe0/sp22Z94XkAQcSWTWwqHlRnXKTDTJDyBNa3l2UVOR43bWdegW9pWvXCIHwzYu09L2tJiSSqfYE1oFXAL1itVGZXu4qV0tiIJmN9GOvmgSHU7Hsr2MUVZLY6poddAKlypDVd+AjQ/tjOtFUNxUBAO0R14NgIsgbSW6kBoXUIBW5DJRxAKkf7JBVFcsmogh8qiHlILMHBq3ANqGubtrThZXADoRgSFwCyOYzK5SLKiSpC9D2lR4ELIy1D9zQy6p3VfcCtbCFEKH746bgJvlwEAroRgg3p8nQO3DeGMpLikYItDwTr8KudBGLxksf0EPImY/+u0pGdwdAAKV8FnddWzwpo6IizCkzZlJa1bf/LLI6JCWt6ezNnZCqK6DDEwzqysMLeWIZ3qCJ7DVZoLxKYXXKtV91zbtxAXy7OzfgDP4L/4uHXgEymMeiE8KkfDAZvfgunyBjBeMT1M6qM004DbYm7UDpAbMYb1IEYTbJsLiGd5+XSyBTqLpdplqDqtVD4MgDKgCkBs5iKCr+f325Mms3kqIjgqIedlB0468fbh17LUzMaz+XI9z09Z0SXCDfzd4Fi5Jueg82yChD0kNkEttBgT1ZrMMEt0OrqrudhakrdalNPDJ6dEV/kqHa3dLqFzltZySD1A6/wPdl9Zz+36wxBb0mjmgKucPNwD7UQcefudREAtjwAQ9r6jKXAgTe2ygA3zsi+2dQDFjlowDmMVD0ZCqQ8gQO7A5Y8q612bDs+NsIieEdkce3Fx1sE7nk2G7k/Fisvx05rK1c9gL1QPJlQAMKMaQz8An4LCuTbbunHekjAtpqFG6omUSIGixYpif9RB0wwj1K0GcwrcFdq2jzEoKUGk58LOCGmqyrxj4vc9oZ3QEd32u/4KErTwdHvLlE6XOtPd8j3X0Aiao1tIA6LOR5L1nyibfTALAqX/wwjy9mO2UBVODjEQg8y0cwXjelIASKSS6nANEKGBqZStpt+Cjo4DajtC0APIgszXgBUCIMEHN3VMtjwsqjtJJQKFtBJav0UH0BRV2k2H3dl61GX4tHTpK8xlqk4G0017aO1LXZjeVRnt02TSdnVL7xEJDXHic614lyIi1CGwc8v7wuqFQTRA1SWaqkEWrqjkNCY1FlxuKC8LA6bCaGix8Xa4FSEa3bCJ5kUbGjGbtTxootYG5UtBWPWlwQPy+ZELU0NrtwIvBhpbe4kyD+8OZmQJFvCAWBnqkVXub5wTIC08V6OI71lLrIkIZxTMORUrdVwLto90mPXSkygEWtmrAAoDROgoFUQiafl5AgJas0h5GBBoRQoCY4+DypNUBLr55pzUdYoR4bEFYDNsMYHyaf2vj0KRYFFYGUnOQTjRN/Mdf+1t2ImJAgZANBUE2FEExHOzXTkX2Aki0SedubW/rTA3psl5HUpPAa9zmoBluG5uYqgXker4nM7nUAAwH7gS3jNEwzync5VFc/978aN3KjeatjppK8BjsMMY6VPWCthwFXMbejM9Oj1aLLyzZYoMG3yBbXkkl9ct3UPMKwyUuDihSCTDTLSyk2sQd09SGswz5xzwSD0y40VTgSat4abrGANkhQv+8XfB2zJPUe+rki8RXcKRQMP6q/YR+kOXjjM7Yz5YQDOBqbDLUth1mHCTZfqknvYY8gfqn8VsiIFIalD9tGT0yX1mTnWsP2AutbtHCjM0IoVVLtMuH7mJQTcXJAa7tTD2ZiiEVhWt01wvcfQWBzyNYX/eHNVggDeErZE6jUQjAFDguZrw5snOQ1ra2thSmGF3JonqTACWlH9rPVuLVsz2a8nvQlPYo0CZIiTjSRVRJEIB+YDa2EA0twqi7ZnszNajSmH3h8aBaCsMkMNzB+rKwtQrwL7ZLaP5c6p3YWQYRbK2aGx5FdAQAObW1d6wLjybUBrMj5NaCeYjRMM+3w4CIM2HJe1dLlEbHOc2x4WuOm1c7C8Mf9+qGrTZRDy1ebHaX78NGKwj7rAspWdRtGkFKZULlI8Frq3MIUSPabmaEyQLEg7h+vs2F9gKRvu6oiO2AjJ+xPwAA/vWRKoy+1CgfS2O2xzuI7MVky2jQrTvqK4Cb4g7KyNG7ZI+pRlfedzn2ZOe/y1rrkJgNRsH5wam3607R1eMU1XA3a6una1D5syr7fUjKC/ZF+fAtF2zeDkwXOu9murudLhzkDNF0T3jg1/uvkFU3NwGRBjb5gDfU/NmjXVCltZ7NVl3/6xi+rBDcJtq7s+M9XmCetJwWIgV8E/Jh5kV7C8Mqq8w6GJP2zqJlf/j8fBiui2r1OCbxG2oRN8A5F09EBiGYg7uWfPzHbwl+T5vDQlSGnCffnXRZoXChT1V7n9smK+7om133pLetxZ4yWK6bELLKVOrk2QpLp4VNJSPJJXaJlMtrV9UHhwXQhTcl5l0nLzWlyiyf3pzH+2px1Jl0nIOV/YFoSAQWmk50HmRDPdpmtBCmBZXFJSSfdcmx+yiQocz5KQugz9S8jXKqsyuVpX7R/09xrngFxRijDmRExSJJpFjnbUk/Ka8jhAfkBMMiTTOwffbe+umDU2E6xs4IRp1yJwgJDQnRZjCDJelgOTcdB9iNorKmAt9wXQg7ogxgt4GItezfNsd56hzOCpPs9klfNK3544yjbXEqAn4zkWtepz8+z+9e9rH6US2iAUIOUE5yWqEhuPPOSx7BE9SxgJNUqx+yWdMqRNXB04adWynI/reOq4/jInLTh4IMsPCCy6jCfAKcI4hq2bMU2bxpmM8uks9DxmMAcrq+NC8tJ1nPVvBxCoqXp2hsZBlG0wqX8vgQlaMPan6tq+p43w4Hjz++m+f1Kj2pOMdxoGKYw6Jc89fO/qYPTn4Zc9fCrK6hC8hn6uGyZ+hNyKe8pHnvSlUKciyRIEMo1K05lhAiQnAxLn1kY5FyMokqgl4gnJf8vEO54GLjE/O9LC1uooD9T4dx51y+yJMkrhWBFs5KjVf4Hdji93Evv6nOZj/7FqXXKgsCzfMY5tB+ogHDMWq+lRI/0xTehpyDwvoVsUOoAsZX/Yuq6+Bj4KL8K3g+gmN5pEcJsZFC0C127opNgAWSV6lDzfkB/LErG+l1QlccdtRBnMo/k0uAVoS3Tip16pbuOH7bboyv6DzwD48+sJhf8u/oRYClSLlzB1D+45cF60cnEw4jZwucTJT6LIwgcbgoD3skSxXwWL5mbMRODD3oQMceg7IaaBCGdqhuxwrIbnNcOVZDvIwBpodyheblpI1ossdMuTBhUFEkF3XzQOPlwOCUY0AA65KhMdFDoso5bgy2lZAgBq6DH6zSKwtF47lw1xOzWCsBRwdRtGn+tG03d5UfJlfCqo69JBYaUMNxPrBpdZGV92ntSPH2fqIWGdPUivXLT7Zv2HbfeeN8UFPRd0Bi1RJKjvQ1u18pn2rz8+f/corF0D8YMgDUqML5ZJ9X2LTMgOJaLqSk6g+W8taLaOeAX+ys8lcmviNn4k3y0l+IAijowXBcjhNCQkMY4gfbsbCHwfEzJsVVQz0ieA7Nf/OIwwxH/0APIg8MTkxTsk5Xj9rORvM3MYE4mtL7ezSCMF6wb7r89iyyNIo8/F1RllWFofo39YYs5xUllVVVP7jHRTjx6fBq0/PhOJ2ODmSB6iDduKPrFG52ANAntPMw114lTTncwS/nnirYyWTlEZD1UCoXcW8/7Jnqpumil7A51i2DWCJKljFuE9qh6ZbLTmhj2MeZE3AUHt0kxlNjtq3f8ezeA8OLNET+h4oEH6BZJd4JNfmGZoUof0ZnBC2OyRkPuKBmTXrMjQJ4DWtcIqGlm65oHVwV5s92u+GFFETK+A4b6AHyqm+EQLwFZcg1cTxu6Jk1Ab2j2qrCsevxt6rkjPSxHmMN3hvzllAXc/Wl4dno3cGiZmoIqtZIs9546AbyTJKp4+vtBbY4r/XGSbVt1LevGeMTGuErc7xgY41TAc73OBG/8PLCm7uxeGHFZZkuWI47sD4LjxcDBMNPXiQLaXyPre6YoWSsuJGlifDGaWfslKNvKU5FtKY3DLydVqOF0k2LaMvEdGlYotqNPmWPJPjxr7Kzw4oqael8YvYGNf9HQQq6+h+Jn5JcNVNnAR3+uShdEszPoWxRX9Mk+givXCxrcwTp7T3319/JcvO4FvPGC/Xujqaa4/5qnMKyWJctGUKxNWlPR7d9obPnYvdSVqdOQHcnU4na9ssuFDIUClb7vLAqhXkwqGB6onu5KtDJlLDc4YCcJrLmkIn7cpBaACZ3aCZvhXEE1JMfPrKf4M5hcVpFAA6WL90PbrtKmlZgfCrp6d/M5phaTADvj/rPZfgBST5Ycp8wZ1+COnQMcVG34QF0q77OQO2lPSc8oa8mv7nGDTRpVsx7CO2W8wZzsb8fuhf85ZHbZZwkk93D9vLtyCA2LabGES53Haeklkx3hbVOsxyndUWJx/cxh4viqNb8kbwzFvLyGUH9sNvybx33qnNiw3ZBtOAT0DMY18NDynksz7UWcah8PSN5I2WYThy67zX0mwv/wj8Y5+roMp23lfv3kUvPfs4Br7zwjpnA2klOXZ1hBeOydKMpEJmx6xIpCLZLAIcVGx49smniYc33uU12Aa+P+dj1Jak4I8ilH8c6N0HAkei1h+McBIFYeuR6s+NtNGeH7KpFlmrqyNVo6+kWZP2hXWCv2IcAdfXGu5CERxHhbBRiLy3Fm0IPxzjGy35J/xQu9NKxUz2zO5dtBKO0//oSukpFD3+Fz8yC2Aj4ah7IGCZi0lVGBIvETU2THoGqviQw00iEpgTKH6d47dgal1/Iab8g3D567YHHkfs1pENK3tocWsJIl7VGdI76cXHRqOrpiSpghpxonT6FmcbV+jLq3k80yk6mJyEZicq1jausixPUetn9IYdOvDBiWtDtM6DtyG7poCug9GDK3wr3UjcGT287WxKWvvy075ma9NdESbS6c8CgFUhM8fJTo8rUk1+KWT3qDRfuU87H5nIPXPVKhL+SooRZcPso+zKnl8dEPT8usnYV+UwQF4ektlG5GaCw3JVWhAXES7g49cNH0MPnFEa9uROqdlmDJ3Q8ppAN2PFTOaHOkaOoIQEwjLkzerMKSRHzcrVVInwHZjlhhdDTzmXChQjxBjkY+xz07YKClBhJXMGmNOR8TVnypklaN3Pb4Ri9fZd8ofUxYvMQGX7ydw3JMpdNIP9IU9VAhl0qY1it6FavxKfYV7JrIo6KeorAGfMho1lC2zYsWylZ38D5YkfQuUPvFRjMweAOl7KnKMcpVZtDa0mpniiq2HImSXfGWN8s6uqR7CkNB+CP9/JbtwlIN1BgWCaYSHyuFUlPQrMsXZEGW/SUsPQcQVT4KQm0kUFlWS/+FFSZ15q5Yuj8j5ZRyYHb69wU0SBlCMv9VBEu0UaI+t+c0CMAp/Hb8V48QfvsYc6KVKi5WVWbqfjARwkigQ/6QUn4v4d696tmO7H+O7UdGjap2d2C1yDbpsd78O33Jd0L8NjtBk5h2bE/lu7sjpNM+9+y8ZThGjf25/JvlNcmw+iSHKpShIQOY45EZBzF4h9Rupl4pzipQ12OOAk5UiadI54h96jqhs0HOvcJ16hg9vkKBdp+0sbhigvmEx55WBJ0PEjJAPNtISeId/YpnsXGIiNaXqCRNnbbcycUyChYO5DNO4GdVc5PGPP2Ac5RohG7Zrm50M5pP47vmJlYJGpoYmn9bCMel4lxpkF5pK3ShECC6UkxuszC3Lz3LUH+eSJHI5i5rnCVadEoiX4OYxP3omIBoxn23gSfbGVIa5qfqOiNV+3q6KES2RwFiaqoNPxtKuKCrrcAPY8+QUs4RubIsce3bVBY0GkpKyQtwitRXY3bRXWCX4pcYgjoORgpQIw0mKxx/lBxklSq9HSczd1pX5CcgXVxZqRwSUTfOIYhpDCRP7by65E0DYQw8tb+/xeDDVgSPtnTr7EBoDmzYGmTjSsGoXJyEdMs7J7C6fWL27ildBukgNZ6agKi/NVTURrKKb39ZrMIRilPTfWEGJKEPJ4cdHPEYcRWJ8WUlpp4Y1pq9lglUcaDhRg2ApawTD4jWFz4QPvhiEwhcvRroCdlo6U5Srgmh6Hm/6X5Q6wRjlsMrPNx44WPY+Ec/B0jNt2F0Ttjbkiz6c8ZVZIppK7mp1f7sPf6jYZhyV6t1tpndMrLRB8FK/VGOK45WwNztiXc49l1Sb+ZeiVu9V8EEmmQyZA48Wvws2vPtnIMajx+MiNdoPXYBlrvXmznWHDgOO+LoEEkwxXcOu1EignOiErvUlqB50vWoYYaIdeF9TqbGllhVjwOL1C3bFORc8OBuqLBi4sP1rICCzN9kKVMfaNWMnZPIcjaVXxnFXNulC6tAy8Y5FT8FLaMtjSfyD/5uv1KFJWd2PT66ICH0GFKFQNAhAkmqmUw65LcR8rkdp63KU2sEBBH489kivuJmaPzjTIvghC4eAXCjj0nIgiGd/iy2k/bJCvp3qn5mMAReDElilEiAgXEYytNTsv47Kwl+lF1idI+ME2qpM6HBxrbrFhUXnydeDXMmzktCwQIlxDNLXRBvReSF8XVvwhCr/RHNiL1WUK9jAibOX8CAPN09U5vHb3TmrHU2+C8Ubzt4BYDMtLgxsRhBmBQiQo7VCHXn6J9BHbDipBdj/KA4wB9mtiSjD/KyzrzCovj08cJ8710TpREMsoL4j1rb7gGdUbmJDcpMT99fR7NtBwhKaapNcL0d8VX25xSI271yzCqPN2ri5Z9VHFPgOBnTH8d4O2rzCLHqn7E638+qZ1UXZprzHHafEa+fUv0BjUzfOEJipS640PVcumPyYExNODBNkmzmBHhqZqWeat7sA6qEEkRZy8sbfhaayyYN80JT4VPN9r/0NUvy48HuzRGoOAJWdsAZnz3C7920YnAGiFZNESHnj88tIQQX68HKYtKJ7Oh7n0dze7+F25hw3F/PshYoEw4otE00K0JvXx3ub0LXDGdGwcsmI2shEYoUUYQ0Y2JXxHEkpgW6PHLZgB2pcRAhJbgoCk8aenl2yd9t2XgCVWCZ208nz1ncvhKbBwbXC6yp07SNpTr6MmVoioQ+NN071yy3bxM+/t1qpk1FnW6AEfGrBNHrdHj02YLqSgEf6G5iNtgcDlSgUVRj7nNKPk6FriUya/WpwGgkkzDWlpyKXyXLhWkyj0KE3IY/Y7jzu5ooTRQe2gjyjpxm7d/tZ4OVkAaO3kMu1G+724UEFnAyEnPKNL6UycA7JJC6hcRIikpTBruzCB7gCffgV0J5BH6+0GA93qe4VCy1Teu8Kqey1pJkuV1BN4KiFXkkrvXwr8LQdgmi90iJCUl8b5Z0G61nucX7ENWnnskiX88NjHb14rDlALkPOYib6jjjmvUgcaNEgIgV9SNpR4xG4mXnUKMX2hc9dHjN3r2UxBXda6ZmClHGSWcQ6BCaUGsbzxrwjXcNtAkqJMcpp5xO7GnAOuZHE60AybRJ2BI2/+jER0oTouhvLY1RdpBRyHDeVDjqCiSzIbk3lGeJt4eFEigCkTtMYKYyjaqpzU/z5bDh4KzTLvIOBUkcK+C6En/27EoIYf987awILlQkOa50p4JDiKsdgLX1tCQoVk3Oaik8XqsArDwtyPBqR1wNcOCnrxRW8BImgl6aIg23Krp8VY8tdvd7mXTjvnN9Ky8itklJllk4cVben2reJWWzfwlCDnC49b4lF+rbgx9ssmTeXMUJd7lTf1B8Tp9qPT5Ekj+OvBoZ84dpKxBYl7sLIw/E7+sYNM3UOOr+oBxmkK2mYqQXA3YZ4eAIZb61V+BXvt95acLtxz5tX7Iru3S/JRVozpakHeL5Qf78hv2C6k5k04anQ2okIUXDBbaEo5Jci9Hk6dzSifkBFrP3r39khbzx/+5Zpm2iSh/5dNXQzFwZvBq61kYyOakkkX/SHatyb2xca1AX4mxAqpjgtHcErSEcwwMc+gApEBkJ4TKm9jExprEc2o9ZjhZiO6tNyZOQ3ttybZtkP2oTQPXJrCEAXuLXLO6G11RAuywpzgKJizkp2kjWZHM8LwIAmMELX4txzaht+73H4rxs8pVMwZRuhnkKM717Dt/vEzEkdX/3oN/Wvts70vIAzUT2fCovW3jwt/ofpyW/F+AWe3jpCbNWlSxDDZ0hiChA961zdtSuTPOjznacN2G7crBZb5rhBaNhGRQDoTGKYOo4LnUwpkFzsUDYMi28ttL1Zgy2y1AZ7FLQhT5yj+FOeWJt4Li0XP8C+AgB9GcY7VKzU9CHx/fSIEsDbSmFxxAi5RC2wSMkxuP6jU1ALeT1dIUoKITYAZTxwWs+4GtZq4CVyp89I3aOtpgfVmdhmDqhQAXAlst0JVJKRmAPm1MnS+ua4S4aHDl2EWDgjGKPuTTvMqACD6kWea7lyHjkaoAKsjJGfVzyUs7+W6pdZgAJsrM/DGLqDpgA1EdGgvOSHaXesldZjMrtE5BtzLwNxgfwB41hUXtPkZSpyO3HsCgqM/0UoeDBoAy8J9IhRMPvlIAPb8FmGYwABx6hUgOxvchk3TbXkaNESESvZdjdzw5MlB+3dzmNFTEIjc7xePrRaEAld74y2C/qml0sI+wiB8aWtpSonei8TFu5oxKrErb5DWeohvJpJOLLIKIE/29DhM9EJajHFPPKOZewpGg5EtG1Y3zBkkTxzvhhVZ8XBYn8Aq482kB5WcTq93Y+Hx3GeQsuualewJwr+oCISfGsAWTJMcq0WOvZcnG2SpEEAMmkHvrMA7TrEs+TE8hDXb8KFxiBFBA7wKG1qMulVTnYf7s6prqlgR1IvNAS/SxzAQCK1MKtzfs881e+GVvqETqY7SsCAn9c0oNIZj6vgyC7uIBFglqYuyiwhLy3bxMnQC7aTRZ4B28RdA9qzwTbwiOU2yClRbeGfMpcuy+4HxRoD1aTWUagr6rG03uAhVEFye0IC7H/6fVA1gmesnAS0rnmZgTVlD6uJcTYerpLoxOMDPshP0MAM9T9qRsZR0gE2jWPn5DiVCZWBUW9JCxfhGhBp2ahThITfsSweTWvdHARcvpxfb8Q+YbCm30hecH1kvu8WH0+/D+my0muynCYTwp0Gt2fRbu3uBYzrY918cY6Z01XkVjaj1eP6GE/2YSjN43u248ebgznNaqEAhZait/m19cbiA3AAAA","ink":"data:image/webp;base64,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"},"dict":""}

const CSS = `.vw,.vwd{--vw-line:color-mix(in oklab,var(--accent-ink) 50%,var(--bg));--vw-tint:color-mix(in oklab,var(--accent-ink) 11%,var(--bg-card))}
.vw{position:relative;height:100%;width:100%;overflow:hidden;container:vocab/size;outline:none;isolation:isolate;box-sizing:border-box;font-family:var(--font-ui);font-size:var(--ui-font-body);line-height:1.5;color:var(--text);background:var(--bg);-webkit-font-smoothing:antialiased}
.vw *,.vwd *{box-sizing:border-box}
.vw button,.vw input,.vw textarea,.vw select{font:inherit;color:inherit}
.vw button{border:0;background:transparent;padding:0;cursor:pointer;text-align:left}
.vw button:focus-visible,.vw input:focus-visible,.vw select:focus-visible{outline:1.5px solid var(--vw-line);outline-offset:1px}
.vw svg{flex:none;display:block}
/* 底图：和主页同一画法。外壳里只有这一张，换页不动 */
.vw-bg{position:absolute;left:0;top:0;width:100%;height:max(33.4cqw,230px);object-fit:cover;--o:1;--s:1;opacity:calc(var(--o)*var(--s));-webkit-mask-image:linear-gradient(to bottom,black 20%,transparent 80%);mask-image:linear-gradient(to bottom,black 20%,transparent 80%);pointer-events:none}
.vw[data-dim] .vw-bg{--s:.6}.vw-bg[hidden]{display:none}
:root[data-mode=dark] .vw-bg[data-bg=ink]{filter:invert(1) hue-rotate(180deg) saturate(.64);mix-blend-mode:screen;--o:.62}
:root[data-mode=dark] .vw-bg[data-bg=paper]{filter:invert(1) hue-rotate(180deg) saturate(.88) brightness(1.45);mix-blend-mode:screen;--o:.8}
.vw .vw-lg{display:flex;align-items:center;justify-content:space-between;height:26px;padding:0 10px;margin-top:14px;color:var(--text-faint);font-size:var(--ui-font-meta);width:100%}.vw .vw-lg:first-child{margin-top:0}
.vw button.vw-lg:hover{color:var(--text)}
.vw-li{display:flex;align-items:center;gap:9px;width:100%;height:30px;padding:0 10px!important;border-radius:var(--radius-sm);white-space:nowrap}
.vw-li:hover{background:var(--overlay-light)}.vw-li[data-on]{background:var(--vw-tint)}
.vw-li svg{color:var(--text-muted)}.vw-li span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.vw-li small{font-size:var(--ui-font-caption);color:var(--text-faint);font-variant-numeric:tabular-nums}
.vw-li .cv{width:13px;height:17px;margin:0 1px 0 2px;border-radius:2.5px;flex:none}
.vw-li .cv.c3,.vw-li .cv.c5{box-shadow:inset 0 0 0 1px var(--border)}
.vw-in{position:absolute;inset:0;display:flex;flex-direction:column}
.vw .vw-card{background:var(--bg-card);border-radius:var(--radius-md);box-shadow:var(--card-shadow-low)}
.vw-mut{color:var(--text-muted)}.vw-faint{color:var(--text-faint)}
.vw-meta{font-size:var(--ui-font-meta)}.vw-num{font-variant-numeric:tabular-nums}
.vw-pri{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;min-width:128px;padding:0 20px!important;border-radius:var(--radius-sm);background:var(--action-fill)!important;color:var(--on-action)!important;font-weight:500;white-space:nowrap}
.vw-pri:hover{background:var(--action-fill-hover)!important}.vw-pri:disabled{opacity:.45;cursor:default}
.vw-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px!important;border-radius:var(--radius-sm);color:var(--text-muted)!important;white-space:nowrap}
.vw-btn:hover{background:var(--overlay-light)!important;color:var(--text)!important}
.vw-btn.fill{background:var(--overlay-light)!important;color:var(--text)!important}.vw-btn.fill:hover{background:var(--overlay-medium)!important}
.vw-btn.lg{height:36px;padding:0 18px!important}.vw-btn.sq{padding:0 7px!important}.vw-btn[data-on]{color:var(--text)!important;background:var(--vw-tint)!important}
/* 首页 */
.vw-home{align-items:center;padding:0 24px}
.vw-date{margin-top:13cqh;padding:14px 26px 13px;text-align:center}
.vw-date b{display:block;font-size:var(--ui-font-display);font-weight:600;letter-spacing:.02em}
.vw-date span{color:var(--text-muted);font-size:var(--ui-font-meta)}
.vw-two{margin-top:auto;margin-bottom:27cqh;width:min(580px,100%);display:grid;grid-template-columns:1fr 1fr;gap:14px}
.vw-home[data-dock] .vw-two{margin-bottom:22px}
.vw-two button{padding:18px 22px 17px!important;transition:background .15s}
.vw .vw-two button:hover{background:linear-gradient(var(--overlay-light),var(--overlay-light)),var(--bg-card)}
.vw-two i{display:flex;justify-content:space-between;gap:10px;font-style:normal;color:var(--text-muted)}.vw-two i small{font-size:var(--ui-font-meta);color:var(--text-faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-two b{font-size:38px;line-height:1.25;font-weight:600;color:var(--accent-ink);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.vw-two em{font-style:normal;margin-left:7px;color:var(--text-muted);font-size:var(--ui-font-meta)}
.vw-dock{display:flex;gap:4px;padding:5px;margin:0 0 17cqh}
.vw-dock .vw-btn{height:34px;padding:0 15px!important;color:var(--text)!important}
/* 顶栏 */
.vw-top{flex:none;display:flex;align-items:center;gap:4px;height:48px;padding:0 14px;width:100%}
.vw-top .sp{flex:1}.vw-top b{font-weight:600;font-size:var(--ui-font-heading);margin-left:4px}
.vw-bar{height:3px;border-radius:var(--radius-pill);background:var(--overlay-medium);overflow:hidden}
.vw-bar i{display:block;height:100%;border-radius:inherit;background:var(--accent-ink);transition:width .3s}
.vw-top .vw-bar{width:120px;margin-left:10px}
/* 答题与词卡 */
.vw-col{flex:1;min-height:0;width:100%;max-width:688px;margin:0 auto;padding:0 24px;display:flex;flex-direction:column}
.vw-head{padding-top:max(18px,9cqh)}
.vw-head.low{padding-top:max(18px,16cqh)}
.vw-kana{font-size:15px;color:var(--text-muted);letter-spacing:.12em;margin-bottom:2px}
.vw-w{font-size:46px;line-height:1.15;font-weight:650;letter-spacing:-.022em;margin:0;color:var(--text);overflow-wrap:anywhere}
.vw-w[lang=ja]{letter-spacing:.02em}
.vw-ph{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;margin:10px 0 0 -8px;color:var(--text-muted)}
.vw-ph button{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 8px;border-radius:var(--radius-sm);color:var(--text-muted)}
.vw-ph button:hover{background:var(--overlay-light)}.vw-ph small{font-size:var(--ui-font-caption);color:var(--text-faint)}
.vw-hintline{margin-top:14px;min-height:22px;font-size:15px;color:var(--text-muted)}
.vw-qt{font-size:15px;color:var(--text-muted);margin:0}
.vw-big{display:grid;place-items:center;width:104px;height:104px;border-radius:50%;background:var(--bg-card)!important;box-shadow:var(--card-shadow-low);color:var(--accent-ink)}
.vw-big:hover{background:linear-gradient(var(--overlay-light),var(--overlay-light)),var(--bg-card)!important}
.vw-ctr{display:flex;flex-direction:column;align-items:center;text-align:center;gap:20px}
.vw-opts{margin-top:auto;padding-top:16px;display:grid;gap:10px}.vw-opts.two{grid-template-columns:1fr 1fr}
.vw-opt{display:flex;align-items:center;gap:14px;width:100%;min-height:54px;padding:8px 18px!important;background:var(--bg-card)!important;border-radius:var(--radius-md);box-shadow:var(--card-shadow-low);font-size:15px!important}
button.vw-opt:hover{background:linear-gradient(var(--overlay-light),var(--overlay-light)),var(--bg-card)!important}
.vw-opt kbd{font:inherit;width:12px;color:var(--text-faint);font-size:var(--ui-font-meta);font-variant-numeric:tabular-nums}
.vw-opt small{min-width:26px;color:var(--text-muted);font-size:var(--ui-font-meta)}
.vw-opt span{flex:1}.vw-opt em{font-style:normal;color:var(--text-muted);font-weight:500}
.vw-opt[data-r=ok]{background:color-mix(in srgb,var(--green) 17%,var(--bg-card))!important}.vw-opt[data-r=ok] svg{color:var(--green)}
.vw-opt[data-r=no]{background:color-mix(in srgb,var(--danger) 13%,var(--bg-card))!important}.vw-opt[data-r=no] em{color:var(--danger)}
.vw-opt[data-r=dim]{opacity:.5}
.vw-foot{flex:none;display:flex;flex-direction:column;align-items:center;gap:12px;padding:22px 0 18px}
.vw-foot>div{display:flex;gap:10px;min-height:36px;align-items:center}
.vw-txt{height:36px;padding:0 14px!important;border-radius:var(--radius-sm);color:var(--text-muted)!important;position:relative}
.vw-txt:hover{color:var(--text)!important;background:var(--overlay-light)!important}
.vw-foot .vw-keys{color:var(--text-faint);font-size:var(--ui-font-caption);white-space:pre;min-height:0}
.vw-scroll{flex:1;min-height:0;overflow:auto;scrollbar-width:none;margin:0 -12px;padding:0 12px}
.vw-means{margin:16px 0 20px;font-size:15px;line-height:1.75}.vw-means>div{display:flex;gap:10px}.vw-means small{min-width:26px;color:var(--text-muted);font-size:var(--ui-font-meta);line-height:26px}
.vw-means .n{color:var(--text-muted)}.vw-means b{font-weight:600}
.vw-c{padding:15px 18px;margin-bottom:10px}
.vw-ex+.vw-ex{margin-top:15px}.vw-ex p{margin:0;font-size:15px;line-height:1.6}.vw-ex p.z{font-size:var(--ui-font-body);color:var(--text-muted);margin-top:2px}
.vw-ex u{display:block;text-decoration:none;font-size:var(--ui-font-caption);color:var(--text-faint);margin-top:4px}.vw-ex p b{font-weight:650}
.vw-pair{display:flex;gap:14px;line-height:1.9}.vw-pair b{font-weight:500;min-width:210px}.vw-pair span{color:var(--text-muted)}
.vw-chead{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 24px;padding-top:max(12px,4cqh)}
/* 打字：一格一个字母，真的输入框透明地盖在上面，点哪里都能打 */
.vw-sp-m{font-size:24px;font-weight:600;letter-spacing:-.005em;margin:0 0 10px}.vw-sp-m small{font-size:14px;font-weight:400;margin-right:10px;color:var(--text-muted)}
.vw-slots{position:relative;display:flex;gap:6px;margin-top:34px;max-width:100%}
.vw-slots s{text-decoration:none;flex:0 1 46px;min-width:0;height:58px;display:grid;place-items:center;border-radius:var(--radius-sm);background:var(--bg-card);box-shadow:var(--card-shadow-low);font-size:26px;font-weight:600}
.vw-slots s.fix{flex:0 0 auto;background:none;box-shadow:none;color:var(--text-muted);padding:0 2px}
.vw-slots s[data-cur]{box-shadow:var(--card-shadow-low),inset 0 -2px 0 var(--vw-line)}
.vw-slots s[data-r=ok]{background:color-mix(in srgb,var(--green) 17%,var(--bg-card))}.vw-slots s[data-r=no]{background:color-mix(in srgb,var(--danger) 13%,var(--bg-card));color:var(--danger)}
.vw-slots input{position:absolute;inset:0;width:100%;height:100%;opacity:0;border:0;cursor:text;font-size:16px}
.vw-inp{width:100%;height:58px;margin-top:34px;padding:0 20px;border:0;background:var(--bg-card);border-radius:var(--radius-md);box-shadow:var(--card-shadow-low);font-size:24px!important;font-weight:600!important;outline:none}
.vw-inp::placeholder{color:var(--text-faint);font-weight:400;font-size:15px}.vw-inp:focus-visible{outline:none!important}
.vw-inp[data-r=no]{background:color-mix(in srgb,var(--danger) 13%,var(--bg-card))}.vw-inp[data-r=ok]{background:color-mix(in srgb,var(--green) 17%,var(--bg-card))}
.vw-sp-r{min-height:30px;margin-top:16px;display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;font-size:15px}.vw-sp-r b{font-weight:600}.vw-sp-r .g{color:var(--green);display:flex;gap:7px;align-items:center}
.vw-ctr .vw-sp-r{justify-content:center;margin-top:0}
/* 小结 */
.vw-sum{display:grid;grid-template-columns:1fr 1fr;column-gap:28px;padding:8px 20px}
.vw-sum>div{display:flex;align-items:baseline;gap:10px;height:46px;line-height:46px;min-width:0}
.vw-sum>div+div+div{box-shadow:0 -1px 0 var(--border)}
.vw-sum b{font-weight:600;font-size:15px;white-space:nowrap}.vw-sum span{flex:1;font-size:var(--ui-font-caption);color:var(--text-faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vw-sum em{font-style:normal;color:var(--text-muted);font-size:var(--ui-font-meta);white-space:nowrap}
.vw-h{font-size:26px;font-weight:650;letter-spacing:-.015em;margin:0}
/* 普通页 */
.vw-page{flex:1;min-height:0;overflow:auto;scrollbar-width:none}.vw-wrap{max-width:900px;margin:0 auto;padding:2cqh 32px 40px;position:relative}
.vw-ph1{display:flex;align-items:center;gap:10px;margin-bottom:26px}.vw-ph1 .vw-h{flex:1;min-width:0}
.vw-books{display:grid;grid-template-columns:repeat(auto-fill,minmax(138px,1fr));gap:34px 26px}
.vw-cover{position:relative;display:block;width:100%;max-width:184px;aspect-ratio:3/3.9;border-radius:var(--radius-sm);overflow:hidden;padding:20px!important;box-shadow:var(--card-shadow)}
.vw-cover b{position:absolute;left:22px;right:14px;top:20px;font-size:19px;line-height:1.35;font-weight:600;letter-spacing:.03em}.vw-cover i{position:absolute;left:22px;bottom:18px;font-style:normal;font-size:var(--ui-font-meta);opacity:.72}
.vw-cover u{position:absolute;right:14px;bottom:18px;text-decoration:none;font-size:var(--ui-font-meta);opacity:.72}
.vw-cover::before{content:'';position:absolute;left:0;top:0;bottom:0;width:7px;background:color-mix(in srgb,black 9%,transparent)}
.vw .c1{background:color-mix(in oklab,var(--accent-ink) 82%,var(--bg-card))!important;color:var(--bg)!important}
.vw .c2{background:color-mix(in oklab,var(--accent-ink) 19%,var(--bg-card))!important;color:var(--text)!important}
.vw .c3{background:color-mix(in oklab,var(--accent-ink) 6%,var(--bg-card))!important;color:var(--text)!important}
.vw .c4{background:color-mix(in oklab,var(--accent-ink) 58%,var(--bg-card))!important;color:var(--bg)!important}
.vw .c5{background:var(--vw-tint)!important;color:var(--text)!important}
.vw-bk{position:relative;min-width:0}.vw-bk h4{margin:14px 0 0;font-size:15px;font-weight:600;display:flex;align-items:center;gap:8px;white-space:nowrap}
.vw-tag{font-size:var(--ui-font-caption);font-weight:500;padding:1px 7px;border-radius:var(--radius-xs);background:var(--vw-tint);color:var(--text);white-space:nowrap}
.vw-bk .vw-bar{margin:9px 0 6px;max-width:184px}.vw-bk .r{display:flex;align-items:center;justify-content:space-between;max-width:184px;height:28px;color:var(--text-muted);font-size:var(--ui-font-meta)}
.vw-bk .r .vw-btn{height:26px;padding:0 8px!important;font-size:var(--ui-font-meta)}
/* 练习方式、检验 */
.vw-rows{padding:4px 0}.vw-row{display:flex;align-items:center;gap:14px;min-height:62px;padding:8px 18px}.vw-row+.vw-row{box-shadow:inset 0 1px 0 var(--border)}
.vw-row>svg,.vw-row>s svg{color:var(--text-muted)}.vw-row>span{flex:1;min-width:0}.vw-row>span b{display:block;font-weight:500;font-size:14px}.vw-row>span small{display:block;color:var(--text-muted);font-size:var(--ui-font-meta)}
.vw-sw{position:relative;width:34px;height:20px;border-radius:var(--radius-pill);background:var(--overlay-medium)!important;box-shadow:inset 0 0 0 1px var(--border);flex:none}
.vw-sw::after{content:'';position:absolute;left:3px;top:3px;width:14px;height:14px;border-radius:50%;background:var(--text-faint);transition:left .15s}
.vw-sw[data-on]{background:var(--accent-ink)!important;box-shadow:none}.vw-sw[data-on]::after{left:17px;background:var(--bg-card)}.vw-sw:disabled{opacity:.4;cursor:default}
/* 导入 */
.vw-imp{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:28px;align-items:stretch}
.vw-drop{position:relative;border-radius:var(--radius-lg);background:var(--overlay-light);min-height:236px;display:flex;flex-direction:column;transition:background .15s}.vw-drop[data-over]{background:var(--vw-tint)}
.vw-drop textarea{flex:1;width:100%;padding:22px 24px 8px;border:0;background:transparent;resize:none;outline:none;line-height:1.7;font-size:14px;tab-size:12}.vw-drop textarea::placeholder{color:var(--text-muted);font-size:17px}
.vw-drop>div{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:10px 16px 14px}
.vw-sup{display:grid;gap:13px;align-content:start}.vw-sup div{line-height:1.45}.vw-sup small{display:block;color:var(--text-muted);font-size:var(--ui-font-meta)}.vw-sup button:hover{color:var(--accent-ink)}
.vw-step{margin-top:34px}.vw-step h3{margin:0;font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}.vw-step>p{margin:3px 0 14px;color:var(--text-muted)}
.vw-tw{overflow-x:auto;scrollbar-width:thin;border-radius:var(--radius-md);background:var(--bg-card);box-shadow:var(--card-shadow-low)}
.vw-t{border-collapse:collapse;width:100%}.vw-t th,.vw-t td{padding:0 14px;height:40px;text-align:left;font-weight:400;border-bottom:1px solid var(--border);white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis}.vw-t tr:last-child td{border-bottom:0}
.vw-t th{color:var(--text-muted);font-size:var(--ui-font-meta)}.vw-t td.w{font-weight:600;font-size:15px}.vw-t .skip{color:var(--text-faint);opacity:.55}.vw-t .mut{color:var(--text-muted)}
.vw-tot{display:grid;gap:9px;padding:18px 20px}.vw-tot b{font-weight:600;font-variant-numeric:tabular-nums}
.vw-name{height:36px;flex:1;min-width:120px;max-width:280px;padding:0 12px;border:0;border-radius:var(--radius-sm);background:var(--bg-card);box-shadow:inset 0 0 0 1px var(--border)}
/* 资料栏 */
.vw-info{padding:16px 18px 28px}.vw-info h4,.vw-sec{margin:20px 0 8px;font-size:var(--ui-font-meta);font-weight:400;color:var(--text-muted)}.vw-info .vw-ex p{font-size:var(--ui-font-body)}
.vw-info .vw-pair,.vw-stack .vw-pair{display:block;line-height:1.55;margin-bottom:8px}.vw-info .vw-pair b,.vw-info .vw-pair span,.vw-stack .vw-pair b,.vw-stack .vw-pair span{display:block}
.vw-info .vw-w{font-size:24px}
.vw-empty{height:100%;display:grid;place-items:center;text-align:center;color:var(--text-muted);padding:30px}
.vw-info .vw-body{min-height:80px}.vw-info .vw-body [contenteditable]{outline:none}
/* 只要记录的正文：标题就是单词那一列，在这里改会把词改掉 */
.vw-info .plugin-record>:not(.plugin-record-body){display:none}.vw-info .plugin-record,.vw-info .plugin-record-body{margin:0;padding:0;border:0}
/* 词表：只画看得见的行 */
.vw-tools{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px;width:100%;max-width:980px;margin:0 auto;padding:4px 32px 12px}
.vw-tools .vw-name{max-width:260px;height:30px}.vw-tools .sp{flex:1}
.vw-addrow{flex:none;display:flex;gap:8px;width:100%;max-width:980px;margin:0 auto;padding:0 32px 12px}.vw-addrow .vw-name{height:32px;max-width:none}.vw-addrow .vw-name:first-child{flex:0 1 220px}
.vw-list{flex:1;min-height:0;overflow:auto;scrollbar-width:thin;width:100%;max-width:980px;margin:0 auto;padding:0 32px 24px}
.vw-list>div{position:relative}
.vw-wr{position:absolute;left:0;right:0;height:46px;display:grid;grid-template-columns:minmax(120px,1.1fr) minmax(0,2.4fr) 76px 92px 30px;gap:14px;align-items:center;padding:0 12px;border-radius:var(--radius-sm)}
.vw-wr:hover{background:var(--overlay-light)}
.vw-wr b{font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vw-wr b small{margin-left:8px;font-weight:400;font-size:var(--ui-font-caption);color:var(--text-faint)}
.vw-wr input{width:100%;height:30px;padding:0 8px;margin-left:-8px;border:0;border-radius:var(--radius-xs);background:transparent;color:var(--text-muted);text-overflow:ellipsis;outline:none}
.vw-wr input:hover{background:var(--overlay-light)}.vw-wr input:focus{background:var(--bg);color:var(--text);box-shadow:inset 0 0 0 1px var(--border)}
.vw-wr input::placeholder{color:var(--text-faint)}.vw-wr span{font-size:var(--ui-font-meta);color:var(--text-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
/* 提示条、对话框里的内容 */
.vw-warn{position:absolute;left:0;right:0;bottom:14px;padding:0 24px;text-align:center;color:var(--text-muted);font-size:var(--ui-font-meta);pointer-events:none}
.vw-mid2{position:absolute;inset:0;display:grid;place-items:center}
.vwd{display:grid;gap:14px;color:var(--text);font-size:var(--ui-font-body)}.vwd label{display:block;color:var(--text-muted);font-size:var(--ui-font-meta);margin-bottom:6px}
.vwd input{font:inherit;color:inherit;width:100%;max-width:none}
.vwd .ln{display:flex;align-items:center;gap:12px;min-height:40px}.vwd .ln b{flex:1;font-weight:500}.vwd .ln span{color:var(--text-muted);font-size:var(--ui-font-meta);font-variant-numeric:tabular-nums}.vwd .ln+.ln{box-shadow:0 -1px 0 var(--border)}
.vw-opt[data-cut]{opacity:.32;pointer-events:none}
.vw-two u{display:block;text-decoration:none;margin-top:2px;font-size:var(--ui-font-meta);color:var(--text-faint)}
@container vocab (max-width:620px){
 .vw-top{padding:0 10px}.vw-top .vw-bar{width:70px}.vw-top .lb{display:none}.vw-hide{display:none!important}
 .vw-col{padding:0 18px}.vw-w{font-size:38px}.vw-head,.vw-head.low{padding-top:4cqh}.vw-keys,.vw-foot .vw-keys{display:none}.vw-opt{min-height:52px;padding:8px 14px!important;gap:10px}
 .vw-home{padding:0 18px}.vw-date{margin-top:9cqh}.vw-dock{margin-bottom:12cqh}.vw-two{gap:10px}.vw-two button{padding:15px 17px!important}.vw-two i small{display:none}.vw-dock .vw-btn{padding:0 11px!important}
 .vw-chead{grid-template-columns:minmax(0,1fr)}
 .vw-slots{gap:4px;margin-top:22px}.vw-slots s{height:46px;font-size:20px;border-radius:var(--radius-xs)}.vw-inp{margin-top:22px}
 .vw-sum{grid-template-columns:1fr;padding:6px 16px}.vw-sum>div{height:42px;line-height:42px}.vw-sum>div+div{box-shadow:0 -1px 0 var(--border)}
 .vw-wrap{padding:10px 18px 30px}.vw-books{grid-template-columns:1fr;gap:18px}.vw-bk{display:grid;grid-template-columns:84px 1fr;column-gap:16px}.vw-bk .vw-cover{grid-row:1/4;padding:10px!important}.vw-bk .vw-cover b{font-size:13px;left:14px;top:10px;right:6px}.vw-bk .vw-cover i{display:none}.vw-bk .vw-cover u{right:8px;bottom:8px}.vw-bk h4{margin-top:6px}.vw-bk .r{max-width:none}
 .vw-row{padding:8px 14px;gap:11px}.vw-imp{grid-template-columns:minmax(0,1fr);gap:22px}
 .vw-tools,.vw-addrow,.vw-list{padding-left:18px;padding-right:18px}.vw-wr{grid-template-columns:minmax(90px,1fr) minmax(0,1.6fr) 30px;gap:10px;padding:0 4px}.vw-wr span{display:none}
}
@media (prefers-reduced-motion:reduce){.vw *{transition:none!important}}`

// ── 画面 ──────────────────────────────────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',')
const ic = (n, s) => `<s data-ic="${n}" data-s="${s || 16}" style="text-decoration:none;display:contents"></s>`
// 宿主词表里没有的几个，线条取自 lucide（ISC 许可）
const LUCIDE = {
  back: '<path d="m15 18-6-6 6-6"/>', ear: '<path d="M6 8.500a6.500 6.500 0 1 1 13 0c0 6-6 6-6 10a3.500 3.500 0 1 1-7 0"/><path d="M15 8.500a2.500 2.500 0 0 0-5 0v1a2 2 0 1 1 0 4"/>',
  keyboard: '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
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
function phon(x) {
  const v = ic('volume', 15), ph = x.lang !== 'ja' && x.ph ? `/${esc(x.ph)}/` : '', one = (tag, s, sm) => `<button data-a="say" data-l="${tag}" aria-label="${t('play')} ${esc(sm || '')}">${sm ? `<small>${sm}</small>` : ''}${s}${v}</button>`
  const uk = x.lang === 'en' && voiceFor('en-GB'), us = x.lang === 'en' && voiceFor('en-US')
  if (uk && us) return `<div class="vw-ph">${one('en-US', ph, t('us'))}${one('en-GB', '', t('uk'))}</div>`
  if (!env.voice(x.lang)) return ph ? `<div class="vw-ph"><span style="padding:0 8px;line-height:28px">${ph}</span></div>` : ''
  return `<div class="vw-ph">${one(L(x.lang).tag, ph)}</div>`
}
const canSay = () => { const x = study.word(); return !!x && env.voice(x.lang) }

// ── 两侧的开合。开始学习时左栏收起、资料关掉，学完还原。收起过这件事记在设置里，学到一半关掉窗口，下次打开也会还原 ──
const desktop = () => !!ctx.viewLocations?.includes('bottom')
let info = null, mainView = null
function onStudyStart() { closeInfo(); if (desktop() && S.nav) { void saveSet({ left: true }); ctx.closeView?.('nav', { collapse: true }) } }
function onStudyEnd() { closeInfo(); leftBack() }
function leftBack() { if (S.set.left && !study.g) { void saveSet({ left: false }); ctx.openView('nav', { location: 'left' }) } }
const closeInfo = () => { info?.close(); info = null }
function toggleInfo() {
  if (info?.isOpen) return closeInfo()
  try { info = mainView?.extendView?.open({ id: 'info', title: () => t('info'), side: 'right', mount: mountInfo, onClose: () => { info = null; redraw() } }) || null } catch { info = null }
  redraw()
}
async function begin(kind, force) { if (!(await study.start(kind, force))) return false; S.page = 'learn'; if (kind !== 'try') onStudyStart(); redraw(); return true }
function goto(page) { if (study.g) study.finish(true); S.page = page; redraw() }

// ── 各页 ──
const top = (mid = '', right = '', back = 'home') => `<div class="vw-top">${back ? `<button class="vw-btn sq" data-a="${back}" aria-label="${t('back')}">${ic('back', 18)}</button>` : ''}${mid}<div class="sp"></div>${right}</div>`
const foot = (btns, keys = '') => `<div class="vw-foot"><div>${btns}</div><div class="vw-keys">${keys}</div></div>`
const optsHtml = (q) => { const dn = q.phase !== 'ask', tg = dn ? 'div' : 'button'; return `<div class="vw-opts">${q.opts.map((o, i) => { const r = !dn ? '' : o.id === q.id ? 'ok' : i === q.pick ? 'no' : 'dim'; return `<${tg} class="vw-opt" ${dn ? '' : `data-pick="${i}"`} ${r ? `data-r="${r}"` : ''} ${!dn && q.cut.includes(i) ? 'data-cut tabindex="-1"' : ''}><kbd>${i + 1}</kbd><small>${esc(o.pos)}</small><span>${esc(o.m)}</span>${r === 'no' ? `<em>${esc(o.w)}</em>` : r === 'ok' ? ic('check', 18) : ''}</${tg}>` }).join('')}</div>` }
function slots(q, x) { // 一格一个字母，连字符和撇号不用打
  const isL = (c) => /[\p{L}\p{N}]/u.test(c), val = [...core.letters(q.v)], ans = [...x.w].filter(isL), show = q.phase === 'done' ? ans : val, bad = q.phase === 'retype' && q.shown
  let i = -1
  const cells = [...x.w].map((c) => { if (!isL(c)) return `<s class="fix">${esc(c)}</s>`; i++; const got = show[i] || '', r = q.phase === 'done' ? 'ok' : bad ? (got && core.fold(got) === core.fold(ans[i]) ? 'ok' : 'no') : ''; return `<s ${r ? `data-r="${r}"` : i === val.length ? 'data-cur' : ''}>${esc(got)}</s>` }).join('')
  return `<label class="vw-slots">${cells}${q.phase === 'done' ? '' : `<input class="vw-key" data-k="key" value="${esc(q.v)}" maxlength="${ans.length + 8}" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label="${t('t_type')}" ${bad ? 'readonly' : ''}>`}</label>`
}
const wide = (x) => x.lang === 'ja' || x.lang === 'ko' || core.letters(x.w).length > 18
const typer = (q, x) => (wide(x) ? `<input class="vw-key vw-inp" data-k="key" lang="${x.lang}" value="${esc(q.phase === 'done' ? (q.r === 'ok' && !q.redo ? q.v || x.w : x.w) : q.v)}" ${q.phase === 'done' ? 'data-r="ok" readonly' : q.shown ? 'data-r="no" readonly' : ''} spellcheck="false" autocomplete="off" aria-label="${t('t_type')}" placeholder="${x.lang === 'ja' ? t('jaP') : ''}">` : slots(q, x))
function typeRes(q, x) {
  const full = `<b lang="${x.lang}">${esc(disp(x))}</b>${x.lang === 'ja' && x.ph ? `<span class="vw-mut">${esc(x.ph)}</span>` : ''}`
  if (q.phase === 'done') return `<span class="g">${ic('check', 18)}${t('right1')}</span>${full}`
  return q.phase === 'retype' ? `<span class="vw-mut">${q.r === 'near' && q.shown ? `${t('near1')}　` : ''}${t('correct')}</span>${full}` : ''
}
// 每种题的画法，键和 core.KINDS 对应。没答完时页面里不出现答案
const BODY = {
  mean: (q, x) => `<div class="vw-head">${title(x)}${phon(x)}<div class="vw-hintline">${q.hint && q.phase === 'ask' ? exHtml(x) : ''}</div></div>${optsHtml(q)}`,
  audio: (q, x) => `<div class="vw-head vw-ctr">${q.phase === 'ask' ? `<p class="vw-qt">${t('q_audio')}</p>` : `<div>${title(x)}</div>`}<button class="vw-big" data-a="say" aria-label="${t('play')}">${ic('volume', 38)}</button><div class="vw-hintline" style="margin:0">${q.hint && q.phase === 'ask' ? `${esc([...(x.lang === 'ja' && x.ph ? x.ph : x.w)][0])}…` : ''}</div></div>${optsHtml(q)}`,
  type: (q, x) => `<div class="vw-head low"><h1 class="vw-sp-m"><small>${esc(x.m[0].pos)}</small>${esc(x.m[0].m)}</h1>${typer(q, x)}<div class="vw-sp-r">${typeRes(q, x)}</div></div><div style="flex:1"></div>`,
}
function footOf(q) {
  if (q.phase === 'done') return foot(`<button class="vw-btn lg vw-hide" data-a="info" ${info?.isOpen ? 'data-on' : ''}>${ic('book-open')}${t('info')}</button><button class="vw-pri" data-a="go">${t('go')}</button>`, t(canSay() ? 'kDone' : 'kDoneM'))
  if (q.phase === 'retype') return foot(`<button class="vw-txt" data-a="skip">${t('skip')}</button><button class="vw-pri" data-a="submit">${t(q.shown ? 'retype' : 'check')}</button>`, t('kRe'))
  const typed = core.KINDS[q.kind].typed
  return foot(`<button class="vw-txt" data-a="hint">${t('hint')}</button><button class="vw-txt" data-a="reveal">${t('reveal')}</button>${typed ? `<button class="vw-pri" data-a="submit">${t('check')}</button>` : ''}`, t(typed ? 'kType' : canSay() ? 'kAsk' : 'kAskM'))
}
const extraHtml = (x) => (x.extra.length ? pairs(x.extra) : '')
const PAGE = {
  home() {
    const b = book(), c = counts(), d = new Date(), loc = uiLang() === 'zh' ? 'zh-CN' : 'en-US', gone = !S.nav || !desktop(), lack = b ? b.words.filter((x) => !core.usable(x)).length : 0
    return `<div class="vw-in vw-home" ${gone ? 'data-dock' : ''}><div style="position:absolute;left:0;right:0;top:0">${top('', `<button class="vw-btn sq" data-a="look" aria-label="${t('more')}">${ic('more')}</button>`, '')}</div><div class="vw-date vw-card"><b>${d.toLocaleDateString(loc, { month: 'long', day: 'numeric' })}</b><span>${d.toLocaleDateString(loc, { weekday: 'long' })} · ${c.streak ? t('streak', { n: c.streak }) : t('firstDay')}</span></div>
      <div class="vw-two"><button class="vw-card" data-a="learn"><i>${t('learn')}<small>${esc(b?.name || '')}</small></i><b>${c.new}</b><em>${t('todo')}</em>${!c.new && c.fresh ? `<u>${t('allDone')} · ${t('moreGroup')}</u>` : lack ? `<u>${t('needMean', { n: lack })}</u>` : ''}</button><button class="vw-card" data-a="review"><i>${t('review')}</i><b>${c.review}</b><em>${t('todo')}</em>${c.later ? `<u>${t('later', { n: c.later })}</u>` : ''}</button></div>
      ${gone ? `<div class="vw-dock vw-card">${[['books', 'book-open'], ['modes', 'list-checks']].map((a) => `<button class="vw-btn" data-a="${a[0]}">${ic(a[1])}${t(a[0])}</button>`).join('')}</div>` : ''}${warn()}</div>`
  },
  learn() {
    const { g, q } = study; if (!q) return ''
    const x = study.word(), [at, n] = core.steps(g), tr = g.kind === 'try'
    const mid = tr ? `<b>${t(`t_${q.kind}`)}</b>` : `<span class="vw-num vw-mut">${g.tail ? `${t('t_type')}　` : ''}${at} / ${n}</span>${bar(at / n)}`
    const head = top(mid, tr ? '' : `<button class="vw-btn" data-a="easy">${ic('check')}<span class="lb">${t('easy')}</span></button><button class="vw-btn sq" data-a="cardmode" aria-label="${t('more')}">${ic('more')}</button>`, 'quit')
    if (q.phase !== 'card') return `<div class="vw-in">${head}<div class="vw-col">${BODY[q.kind](q, x)}${footOf(q)}</div></div>`
    const more = extraHtml(x), side = !!info?.isOpen, open = !side && more && (S.set.rich || narrow())
    return `<div class="vw-in">${head}<div class="vw-col"><div class="vw-scroll" data-keep="card"><div class="vw-chead"><div>${title(x)}${phon(x)}${means(x)}</div></div>${x.ex ? `<div class="vw-c vw-card">${exHtml(x)}</div>` : ''}${open ? `<div class="vw-sec">${t('extra')}</div><div class="vw-c vw-card vw-stack">${more}</div>` : ''}</div>
      ${foot(`<button class="vw-btn lg" data-a="info" ${side ? 'data-on' : ''}>${ic('book-open')}${t('info')}</button><button class="vw-pri" data-a="next">${t('next')}</button>`, t(canSay() ? 'kCard' : 'kCardM'))}</div></div>`
  },
  summary() {
    const l = study.last; if (!l) return PAGE.home()
    const c = counts(), again = l.kind === 'review' ? c.review : c.fresh
    return `<div class="vw-in">${top()}<div class="vw-col" style="max-width:728px"><div class="vw-head" style="padding-top:max(10px,5cqh);padding-bottom:26px"><h1 class="vw-h">${t(l.kind === 'new' ? 'sumT' : 'sumRev')}</h1><div class="vw-mut" style="margin-top:7px">${t('sumS', { n: l.rows.length, m: l.rows.filter((r) => r.wrong).length })}</div></div>
      <div class="vw-scroll" style="flex:0 1 auto" data-keep="sum"><div class="vw-sum vw-card">${l.rows.map((r) => `<div><b>${esc(r.w)}</b><span>${r.easy ? t('easy') : r.wrong ? t('miss', { n: r.wrong }) : r.hint ? t('hinted') : r.near ? t('neared') : ''}</span><em>${r.easy ? t('dueE') : r.days === 1 ? t('due1') : t('dueN', { n: r.days })}</em></div>`).join('')}</div></div>
      <div class="vw-foot" style="margin-top:auto"><div class="vw-meta vw-mut vw-num" style="min-height:0">${warnText() || t('leftN', { a: c.new, b: c.review })}</div><div><button class="${again ? 'vw-btn fill lg' : 'vw-pri'}" data-a="home">${t('rest')}</button>${again ? `<button class="vw-pri" data-a="again">${t('again')}</button>` : ''}</div></div></div></div>`
  },
  modes: () => `<div class="vw-in">${top()}<div class="vw-page"><div class="vw-wrap" style="max-width:720px"><h1 class="vw-h">${t('modes')}</h1><p class="vw-mut" style="margin:6px 0 20px">${t('modesNote')}</p><div class="vw-card vw-rows">${Object.entries(core.KINDS).map(([k, d]) => { const mute = d.sound && !env.voice(book()?.lang || 'en'), on = d.always || S.set.on[k]; return `<div class="vw-row">${ic(d.icon, 18)}<span><b>${t(`t_${k}`)}</b><small>${t(mute ? 'd_audioNo' : `d_${k}`)}</small></span>${mute ? '' : `<button class="vw-btn" data-try="${k}">${t('try1')}</button>`}<button class="vw-sw" role="switch" aria-checked="${!!on}" aria-label="${t(`t_${k}`)}" data-kd="${k}" ${on ? 'data-on' : ''} ${d.always ? `disabled title="${t('always')}"` : ''}></button></div>` }).join('')}</div></div></div></div>`,
  books: () => `<div class="vw-in">${top()}<div class="vw-page" data-keep="books"><div class="vw-wrap"><div class="vw-ph1"><h1 class="vw-h">${t('books')}</h1><button class="vw-pri" data-a="add" style="min-width:0;padding:0 14px!important">${ic('plus')}${t('addBook')}</button></div>
    <div class="vw-books">${S.books.map((b) => { const n = b.words.length, a = learnedOf(b), cur = b === book(); return `<div class="vw-bk"><button class="vw-cover ${shade(b)}" data-open="${esc(b.path)}"><b>${esc(b.name)}</b><i>${t('words', { n: fmt(n) })}</i><u>${langMark(b.lang)}</u></button><h4><span style="overflow:hidden;text-overflow:ellipsis">${esc(b.name)}</span>${cur ? `<span class="vw-tag">${t('current')}</span>` : ''}</h4>${bar(n ? a / n : 0)}<div class="r vw-num"><span>${fmt(a)} / ${fmt(n)}</span><span style="display:flex;margin-right:-6px">${cur ? '' : `<button class="vw-btn" data-use="${esc(b.path)}">${t('use')}</button>`}<button class="vw-btn sq" data-bm="${esc(b.path)}" aria-label="${t('more')}">${ic('more')}</button></span></div></div>` }).join('')}</div>
    <p class="vw-mut" style="margin:40px 0 0">${t('booksNote')}</p></div></div></div>`,
  words() {
    const b = book(W.path); if (!b) { S.page = 'books'; return PAGE.books() }
    return `<div class="vw-in">${top(`<b>${esc(b.name)}</b><span class="vw-num vw-mut vw-meta vw-hide" style="margin-left:10px">${t('words', { n: fmt(b.words.length) })}</span>`, `<button class="vw-btn sq" data-bm="${esc(b.path)}" aria-label="${t('more')}">${ic('more')}</button>${b === book() ? `<span class="vw-tag" style="margin:0 8px">${t('current')}</span>` : `<button class="vw-pri" data-use="${esc(b.path)}" style="height:30px;min-width:0;padding:0 14px!important">${t('use')}</button>`}`, 'books')}
      <div class="vw-tools"><input class="vw-name" data-k="q" data-in="q" value="${esc(W.q)}" placeholder="${t('search')}" aria-label="${t('search')}"><div data-ctl="filter"></div><div class="sp"></div><button class="vw-btn" data-a="adding" ${W.adding ? 'data-on' : ''}>${ic('plus', 15)}${t('addW')}</button></div>
      ${W.adding ? `<form class="vw-addrow" data-f="add"><input class="vw-name" data-k="aw" data-in="aw" value="${esc(W.aw)}" placeholder="${t('wW')}" aria-label="${t('wW')}" lang="${b.lang}"><input class="vw-name" data-k="am" data-in="am" value="${esc(W.am)}" placeholder="${t(DATA.dict ? 'wM' : 'r_mean')}" aria-label="${t('r_mean')}"><button class="vw-btn fill" style="height:32px">${t('add')}</button></form>` : ''}
      <div class="vw-list" data-keep="list" data-list><div></div></div></div>`
  },
  imp: () => `<div class="vw-in">${top(`<b>${t('imT')}</b>`, '', 'books')}<div class="vw-page" data-keep="imp"><div class="vw-wrap"><div class="vw-imp"><div class="vw-drop"><textarea spellcheck="false" data-k="raw" data-in="raw" aria-label="${t('drop')}" placeholder="${t('drop')}">${esc(I.raw)}</textarea><div><button class="vw-btn fill" data-a="pickfile">${ic('upload', 15)}${t('pick')}</button><span class="vw-mut vw-meta" style="margin-left:6px">${esc(I.file)}</span></div></div>
    <div class="vw-sup"><div class="vw-mut vw-meta">${t('kindsT')}</div>${['txt', 'csv', 'xls', 'anki'].map((k) => `<div>${t(`f_${k}`)}<small>${t(`f_${k}D`)}</small></div>`).join('')}</div></div><div class="vw-out">${impHtml()}</div></div></div></div>`,
}
const warnText = () => (S.saveFail ? t('n.save') : S.note || (S.bad ? t('n.bad', { n: S.bad }) : !S.setOk ? t('n.set') : ''))
const warn = () => { const w = warnText(); return w ? `<div class="vw-warn">${esc(w)}</div>` : '' }
let narrow = () => false

// ── 导入页的三步：认格式 → 对列 → 汇总 ──
const I = { raw: '', file: '', r: null, name: '', err: '', busy: false, sum: null }
const W = { path: '', q: '', f: 'all', adding: false, aw: '', am: '', rows: [] }
function impSum() { I.sum = I.r ? core.buildImport(I.r, { have: new Set(S.books.flatMap((b) => [...b.byId.keys()])), dict, colName: (n) => t('colN', { n }) }) : null }
function impRead(r, name) { I.r = r; I.err = r ? '' : t('noParse'); if (r) I.name = core.fileName(name || r.name || '') || t('pasted'); impSum() }
async function impFile(f) {
  Object.assign(I, { raw: '', file: f.name, r: null, sum: null, err: '', busy: true }); redraw()
  try {
    if (f.size > core.MAX) throw core.fail('too_big')
    const bytes = new Uint8Array(await f.arrayBuffer()), r = await core.parseFile(bytes, f.name)
    impRead(r, f.name.replace(/\.\w+$/, ''))
  } catch (e) { I.err = errText(e) }
  I.busy = false; redraw()
}
function impHtml() {
  const r = I.r, B = I.sum
  if (I.busy) return `<div class="vw-step"><p>${t('reading')}</p></div>`
  if (!r) return I.err ? `<div class="vw-step"><p>${esc(I.err)}</p></div>` : ''
  const li = (k, list) => (list.length ? `<div data-sum="${k}"><b>${t(`m_${k}`, { n: fmt(list.length) })}</b><span class="vw-mut" style="margin-left:10px">${esc([...new Set(list)].slice(0, 6).join(uiLang() === 'zh' ? '、' : ', '))}${new Set(list).size > 6 ? '…' : ''}</span></div>` : ''), cls = (i) => ({ word: 'w', skip: 'skip' })[r.roles[i]] || 'mut'
  return `<div class="vw-step"><h3 style="display:flex;align-items:center;gap:10px">${t('got', { f: r.fmt, c: r.n, r: fmt(r.rows.length) })}<span data-ctl="lang"></span></h3><p>${t('gotS')}</p><div class="vw-tw"><table class="vw-t"><tr>${r.roles.map((q, i) => `<th>${r.head ? `<div style="padding:8px 0 5px">${esc(r.head[i])}</div>` : ''}<div data-ctl="role" data-i="${i}" style="margin:${r.head ? 0 : 8}px 0 8px"></div></th>`).join('')}</tr>${r.rows.slice(0, 6).map((w) => `<tr>${w.map((c, i) => `<td class="${cls(i)}">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>${r.rows.length > 6 ? `<div class="vw-faint vw-meta" style="margin-top:8px">${t('moreRows', { n: fmt(r.rows.length - 6) })}</div>` : ''}</div>
    <div class="vw-step"><div class="vw-card vw-tot">${B.bad ? `<div>${t('needWord')}</div>` : `<div data-sum="total"><b>${t('m_total', { n: fmt(B.words.length) })}</b></div>${li('dup', B.dup)}${li('in', B.inb)}${li('fill', B.filled)}${li('no', B.noM)}`}</div>
    <div style="display:flex;align-items:center;gap:12px;margin-top:16px;flex-wrap:wrap"><input class="vw-name" data-k="name" data-in="name" value="${esc(I.name)}" aria-label="${t('name')}" placeholder="${t('name')}"><button class="vw-pri" data-a="impsave" ${B.bad || !B.words.length || I.saving ? 'disabled' : ''}>${t('saveBook')}</button></div></div>`
}
async function impSave() {
  const B = I.sum; if (!B || B.bad || !B.words.length || I.saving) return
  I.saving = true; redraw()
  try { await createBook({ name: I.name, lang: I.r.lang, words: B.words, extra: B.extra }); Object.assign(I, { raw: '', file: '', r: null, sum: null, name: '' }); S.page = 'books' } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }) }
  I.saving = false; redraw()
}
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); say(t('exported', { f: name }), { key: 'vocab' }) }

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
  const p = { path: tables[0].path }, texts = (d) => d.columns.filter((c) => ['text', 'url'].includes(c.base)), T = () => tables.find((d) => d.path === p.path)
  const guess = () => { const d = T(), cs = texts(d), r = core.shape(d.rows.slice(0, 200).map((x) => cs.map((c) => core.clean(core.text(x.cells[c.id])))).filter((x) => x.some(Boolean)), { head: cs.map((c) => c.name) }), at = (k) => (r ? cs[r.roles.indexOf(k)]?.id || '' : ''); Object.assign(p, { word: at('word') || cs[0]?.id || '', mean: at('mean'), ph: at('ph'), ex: at('ex'), lang: r?.lang || 'en' }) }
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
    try { const { path, ...link } = p; for (const k of ['mean', 'ph', 'ex']) if (link[k] === link.word) link[k] = ''; await linkBook(path, link); S.page = 'books'; redraw() } catch (e) { say(errText(e), { level: 'warning', key: 'vocab' }); return false }
  } }] })
}
const addMenu = (anchor) => ctx.ui.contextMenu({ anchor, align: 'end' }, [
  { icon: 'upload', label: t('sFile'), run: () => goto('imp') }, ...(DATA.dict ? [{ icon: 'graduation-cap', label: t('sExam'), run: () => void examDialog() }] : []),
  { icon: 'database', label: t('sLink'), run: () => void linkDialog() }, { icon: 'new-page', label: t('sBlank'), run: blankDialog },
])
function bookMenu(anchor, path) {
  const b = book(path); if (!b) return
  ctx.ui.contextMenu({ anchor, align: 'end' }, [
    { icon: 'database', label: t('openDb'), run: () => ctx.app.openFile(b.path) },
    { icon: 'download', label: t('expT'), run: () => download(`${core.fileName(b.name)}.txt`, core.toTxt(b)) }, { icon: 'download', label: t('expC'), run: () => download(`${core.fileName(b.name)}.csv`, core.toCsv(b, uiLang())) },
  ])
}

// ── 设置 ──
let setRead = false
async function loadSet() {
  try { const d = await ctx.loadData?.(), left = S.set.left; if (d && typeof d === 'object') S.set = { ...DEFAULTS, ...d, on: { ...DEFAULTS.on, ...d.on }, ...(setRead ? { left } : {}) }; setRead = S.setOk = true } catch (e) { S.setOk = false; console.error('[vocab] 设置读不出来', e) }
  redraw()
}
async function saveSet(patch) {
  if (!setRead && S.setOk) await setReady // 刚启动还没读完就改：等读完再改，不然会被读到的旧值盖掉
  Object.assign(S.set, patch); redraw()
  if (!S.setOk) return
  try { await ctx.saveData?.(S.set); bus?.postMessage('set') } catch (e) { console.error('[vocab] 设置没存上', e); say(t('n.set'), { level: 'warning', key: 'vocab' }) }
}
const BGS = ['paper', 'ink', 'none'], pickOf = (list, value, onChange) => ({ value: String(value), options: [...new Set([...list, value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: String(n) })), onChange: (v) => saveSet(onChange(+v)) })
const lookMenu = (anchor) => ctx.ui.contextMenu({ anchor, align: 'end' }, [{ section: t('bg') }, ...BGS.map((k) => ({ label: t(`bg_${k}`), checked: S.set.bg === k, run: () => saveSet({ bg: k }) })), { section: t('daily') }, ...[10, 20, 30, 50].map((n) => ({ label: t('words', { n }), checked: S.set.daily === n, run: () => saveSet({ daily: n }) }))])
const cardMenu = (anchor) => ctx.ui.contextMenu({ anchor, align: 'end' }, [{ section: t('mode') }, ...[false, true].map((r) => ({ label: t(r ? 'rich' : 'simple'), checked: S.set.rich === r, run: () => saveSet({ rich: r }) }))])
function mountSettings(page) {
  const draw = () => page.update({ groups: [
    { id: 'set', title: t('set'), items: [
      { type: 'segmented', id: 'daily', title: t('daily'), desc: t('dailyD'), ...pickOf([10, 20, 30, 50], S.set.daily, (n) => ({ daily: n })) }, { type: 'segmented', id: 'group', title: t('group'), ...pickOf([5, 10, 15, 20], S.set.group, (n) => ({ group: n })) },
      { type: 'segmented', id: 'cap', title: t('cap'), desc: t('capD'), ...pickOf([50, 100, 200], S.set.cap, (n) => ({ cap: n })) },
    ] },
    { id: 'kinds', title: t('kinds'), items: Object.entries(core.KINDS).filter(([, d]) => !d.always).map(([k]) => ({ type: 'switch', id: k, title: t(`t_${k}`), desc: t(`d_${k}`), value: !!S.set.on[k], onChange: (v) => saveSet({ on: { ...S.set.on, [k]: v } }) })) },
    { id: 'look', title: t('look'), items: [{ type: 'segmented', id: 'bg', title: t('bg'), value: S.set.bg, options: BGS.map((k) => ({ value: k, label: t(`bg_${k}`) })), onChange: (v) => saveSet({ bg: v }) }] },
  ] })
  draw(); listeners.add(draw); return () => listeners.delete(draw)
}

// ── 主视图 ──
function mountMain(el, view) {
  mainView = view || null
  const box = document.createElement('div'); box.className = 'vw'; box.tabIndex = 0
  box.innerHTML = '<img class="vw-bg" alt="" draggable="false" hidden><div class="vw-main" style="position:absolute;inset:0"></div><input type="file" accept=".txt,.csv,.tsv,.xlsx,.xls,.apkg" hidden>'
  el.append(box)
  const [bg, main, file] = box.children
  let ctl = [], empty = null, composing = false, late = false, lastKey = '', rawTimer = 0
  const small = () => main.clientWidth > 0 && main.clientWidth <= 620; narrow = small
  const mid = (o) => { main.innerHTML = '<div class="vw-mid2"><div></div></div>'; empty = ctx.ui.mountEmptyState(main.firstChild.firstChild, o) }
  function draw() {
    // 正在用输入法组字，或正在词表里改释义：等这一下结束再画，不然没提交的字会丢
    if (composing || (S.page === 'words' && S.phase === 'ready' && editing())) { late = true; return }
    if (S.phase === 'ready' && S.set.left && !study.g) queueMicrotask(leftBack)
    ctl.forEach((c) => c.dispose()); ctl = []; empty?.dispose(); empty = null
    if (S.page === 'learn' && !study.q) S.page = 'home'
    const none = S.phase === 'ready' && !S.books.length && !['imp'].includes(S.page), pg = S.phase === 'ready' && !none ? S.page : 'state', src = ['home', 'learn', 'summary'].includes(pg) ? DATA.bg[S.set.bg] : ''
    bg.hidden = !src; if (src && bg.getAttribute('src') !== src) bg.src = src; bg.dataset.bg = S.set.bg; box.toggleAttribute('data-dim', pg !== 'home'); box.dataset.page = pg
    if (pg === 'state') {
      if (S.phase === 'loading') return mid({ icon: 'languages', title: t('loading') })
      if (S.phase === 'novault') return mid({ icon: 'languages', title: t('noVaultT'), line: t('noVaultD') })
      if (S.phase === 'unsupported') return mid({ icon: 'languages', title: t('oldT'), line: t('oldD') })
      if (S.phase === 'error') return mid({ icon: 'warning', title: t('errT'), line: errText(S.error), action: { label: t('retry'), run: () => { S.phase = 'loading'; void load() } } })
      mid({ icon: 'languages', title: t('emptyT'), line: t(DATA.dict ? 'emptyD' : 'emptyD0'), action: { label: t('sFile'), icon: 'upload', run: () => goto('imp') }, secondary: DATA.dict ? { label: t('sExam'), run: () => void examDialog() } : { label: t('sBlank'), run: blankDialog } })
      return
    }
    // 重画前后守住光标、选区和滚动位置
    const a = document.activeElement, k = box.contains(a) && a.dataset?.k, sel = k && [a.selectionStart, a.selectionEnd], key = pg + (study.q ? study.q.id + study.q.phase + study.q.kind : '') + (pg === 'words' ? W.path : ''), keep = key === lastKey ? main.querySelector('[data-keep]')?.scrollTop || 0 : 0
    main.innerHTML = PAGE[pg](); icons(main); controls(); lastKey = key
    const kp = main.querySelector('[data-keep]'); if (kp && keep) kp.scrollTop = keep
    if (pg === 'words') { W.rows = rowsOf(); drawList() }
    const again = k && main.querySelector(`[data-k="${k}"]:not([readonly])`), typing = pg === 'learn' && main.querySelector('.vw-key:not([readonly])')
    if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(...sel) } catch { /* 没有选区的输入框 */ } } else if (typing) { if (!a || a === document.body || box.contains(a) || !a.isConnected) { typing.focus({ preventScroll: true }); typing.setSelectionRange(99, 99) } }
    else if (pg === 'learn' && (!a || a === document.body || !a.isConnected)) box.focus({ preventScroll: true })
  }
  const put = (n, o) => ctl.push(ctx.ui.mountControl(n, { type: 'select', ...o }))
  function controls() {
    for (const n of main.querySelectorAll('[data-ctl]')) {
      if (n.dataset.ctl === 'filter') put(n, { value: W.f, label: t('status'), options: ['all', 'new', 'learning', 'known', 'easy'].map((k) => ({ value: k, label: t(k === 'all' ? 'f_all' : `s_${k}`) })), onChange: (v) => { W.f = v; draw() } })
      if (n.dataset.ctl === 'lang') put(n, { value: I.r.lang, label: t('lang'), options: langOpts(), onChange: (v) => { I.r.lang = v; impSum(); draw() } })
      if (n.dataset.ctl === 'role') {
        const i = +n.dataset.i
        put(n, { value: I.r.roles[i], label: t('colN', { n: i + 1 }), options: ['word', 'mean', 'ph', 'ex', 'own', 'skip'].map((k) => ({ value: k, label: t(k === 'ph' && I.r.lang === 'ja' ? 'r_kana' : `r_${k}`) })), onChange: (v) => { if (!['own', 'skip'].includes(v)) I.r.roles = I.r.roles.map((q) => (q === v ? 'own' : q)); I.r.roles[i] = v; impSum(); draw() } })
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
      ...(env.voice(x.lang) ? [{ icon: 'volume', label: t('play'), run: () => speak(disp(x), L(x.lang).tag) }] : []), { icon: 'page', label: t('openRow'), run: () => recordDialog(book(W.path), x) }, { separator: true },
      ...(st === 'easy' ? [] : [{ icon: 'check', label: t('easy'), run: () => setStatus(id, 'easy') }]), ...(st === 'new' ? [] : [{ icon: 'refresh', label: t('setNew'), run: () => setStatus(id, 'new') }]),
    ])
  }

  const ACT = {
    home: () => goto('home'), books: () => goto('books'), modes: () => goto('modes'), quit: () => (study.g?.kind === 'try' ? study.finish() : study.finish(true)), learn: () => begin('new'), review: () => begin('review'), again: () => begin(study.last?.kind || 'new'),
    say: (d) => study.say(d.l), hint: study.hint, reveal: () => (core.KINDS[study.q.kind].typed ? study.submit(true) : study.pick(-1)), submit: () => study.submit(), go: study.go, next: study.advance, easy: study.easy, info: toggleInfo,
    skip: () => { study.q.phase = 'done'; study.q.redo = true; redraw() }, add: (d, n) => addMenu(n), look: (d, n) => lookMenu(n), cardmode: (d, n) => cardMenu(n), pickfile: () => { file.value = ''; file.click() }, impsave: impSave, adding: () => { W.adding = !W.adding; draw(); main.querySelector('[data-k="aw"]')?.focus() },
  }
  box.addEventListener('click', (e) => {
    const n = e.target.closest('button'); if (!n || !box.contains(n) || n.disabled) return
    const d = n.dataset
    if (d.pick !== undefined) return study.pick(+d.pick)
    if (d.open) { Object.assign(W, { path: d.open, q: '', f: 'all', adding: false }); return goto('words') }
    if (d.use) { useBook(d.use); return say(t('using', { b: book().name }), { key: 'vocab' }) }
    if (d.bm) return bookMenu(n, d.bm)
    if (d.wm) return wordMenu(n, d.wm)
    if (d.kd) return saveSet({ on: { ...S.set.on, [d.kd]: !S.set.on[d.kd] } })
    if (d.try) return begin('try', d.try)
    if (d.a) ACT[d.a]?.(d, n)
  })
  const onIn = (n) => {
    const k = n.dataset?.in
    if (n.classList.contains('vw-key')) {
      const q = study.q, x = study.word(); if (!q || !x) return
      if (wide(x)) { q.v = n.value; return }
      q.v = [...core.letters(n.value)].slice(0, [...core.letters(x.w)].length).join(''); if (n.value !== q.v) n.value = q.v
      const v = [...q.v]; main.querySelectorAll('.vw-slots s:not(.fix)').forEach((s, i) => { s.textContent = v[i] || ''; s.toggleAttribute('data-cur', i === v.length) })
    } else if (k === 'q') { W.q = n.value; W.rows = rowsOf(); const l = main.querySelector('[data-list]'); l.scrollTop = 0; drawList() } else if (k === 'aw' || k === 'am') W[k] = n.value
    else if (k === 'name') I.name = n.value
    else if (k === 'raw') { I.raw = n.value; I.file = ''; clearTimeout(rawTimer); rawTimer = setTimeout(() => { if (I.raw.trim()) impRead(core.parseText(I.raw, ''), ''); else Object.assign(I, { r: null, sum: null, err: '' }); draw() }, 260) }
  }
  box.addEventListener('input', (e) => { if (!e.isComposing) onIn(e.target) })
  box.addEventListener('compositionstart', () => { composing = true })
  box.addEventListener('compositionend', (e) => { composing = false; onIn(e.target); if (late) { late = false; draw() } })
  box.addEventListener('submit', async (e) => { e.preventDefault(); const b = book(W.path); if (b && (await addWord(b, W.aw, W.am))) { W.aw = ''; W.am = ''; draw(); main.querySelector('[data-k="aw"]')?.focus() } })
  box.addEventListener('focusout', (e) => { const id = e.target.dataset?.mean; if (!id) return; const b = book(W.path), x = b?.byId.get(id); if (x) setMean(b, x, core.clean(e.target.value)); setTimeout(() => { if (late) { late = false; draw() } else drawList() }, 0) })
  box.addEventListener('scroll', (e) => { if (e.target.matches?.('[data-list]')) requestAnimationFrame(drawList) }, true)
  file.addEventListener('change', () => { if (file.files[0]) void impFile(file.files[0]) })
  for (const k of ['dragover', 'dragleave', 'drop']) box.addEventListener(k, (e) => { const z = e.target.closest?.('.vw-drop'); if (!z || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); z.toggleAttribute('data-over', k === 'dragover'); if (k === 'drop' && e.dataTransfer.files[0]) void impFile(e.dataTransfer.files[0]) })
  box.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return
    const n = e.target, key = n.classList?.contains('vw-key'), k = e.key.toLowerCase(), q = study.q
    if (n.dataset?.mean) { if (k === 'enter') n.blur(); if (k === 'escape') { n.value = book(W.path)?.byId.get(n.dataset.mean)?.raw ?? ''; n.blur() } return }
    if (S.page !== 'learn' || !q || (!key && /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName))) return
    const onBtn = n.closest('button'), typed = core.KINDS[q.kind].typed
    if (q.phase === 'retype' && q.shown && k.length === 1 && k !== ' ') return study.submit() // 直接开始重打：先清空，这个字母落进新的输入框
    if (typed && (q.phase === 'ask' || q.phase === 'retype')) { if (k === 'enter' && !onBtn) { e.preventDefault(); study.submit() } return }
    if (e.repeat) return
    if (k === 'p') study.say()
    else if (k === 'i' && (q.phase === 'done' || q.phase === 'card')) toggleInfo()
    else if (k === 'h' && q.phase === 'ask') study.hint()
    else if (/^[1-4]$/.test(k) && q.phase === 'ask') { e.preventDefault(); study.pick(+k - 1) } // 不拦的话，下一题是打字时这个数字会落进输入框
    else if (k === ' ' || (k === 'enter' && !onBtn)) { e.preventDefault(); if (q.phase === 'ask') { if (k === ' ') study.pick(-1) } else if (q.phase === 'card') study.advance(); else study.go() }
  })
  let was = null; const ro = new ResizeObserver(() => { const s = small(); if (s !== was) { was = s; draw() } else drawList() }); ro.observe(main)
  listeners.add(draw); draw()
  wake()
  return () => { listeners.delete(draw); ro.disconnect(); clearTimeout(rawTimer); ctl.forEach((c) => c.dispose()); empty?.dispose(); if (mainView === view) { mainView = null; info = null } box.remove() }
}

// ── 左栏 ──
function mountNav(el, view) {
  const box = document.createElement('div'); box.className = 'vw'; box.style.cssText = 'overflow:auto;padding:14px 8px;background:transparent;scrollbar-width:none'; el.append(box)
  const draw = () => {
    if (S.phase !== 'ready') { box.replaceChildren(); return }
    const c = counts(), g = study.g, li = (a, i, s, n, on) => `<button class="vw-li" data-a="${a}" ${on ? 'data-on' : ''}>${ic(i)}<span>${s}</span>${n != null ? `<small>${n}</small>` : ''}</button>`, some = S.books.length > 0
    box.innerHTML = `${some ? `<div class="vw-lg">${t('today')}</div>${li('learn', 'sparkles', t('learn'), c.new, g?.kind === 'new')}${li('review', 'refresh', t('review'), c.review, g?.kind === 'review')}<div class="vw-lg">${t('prac')}</div>${li('modes', 'list-checks', t('modes'), null, S.page === 'modes')}` : ''}
      <button class="vw-lg" data-a="books">${t('books')}<span>${some ? t('all') : ''}</span></button>${S.books.map((b) => `<button class="vw-li" data-open="${esc(b.path)}" ${b === book() && ['home', 'books', 'words'].includes(S.page) ? 'data-on' : ''}><i class="cv ${shade(b)}"></i><span ${b === book() ? 'style="font-weight:600"' : ''}>${esc(b.name)}</span><small>${langMark(b.lang)}　${fmt(learnedOf(b))}/${fmt(b.words.length)}</small></button>`).join('')}${li('add', 'plus', t('addBook'))}`
    icons(box)
  }
  box.addEventListener('click', (e) => {
    const n = e.target.closest('button'); if (!n) return
    const d = n.dataset; if (d.a !== 'add') ctx.openView('main')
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
  const draw = () => {
    const q = study.q, x = study.word(), b = x && S.books.find((k) => k.byId.get(x.id)?.row === x.row), lock = !x ? 'noWord' : q.phase === 'ask' || q.phase === 'retype' ? 'after' : '', key = lock || `${x.id}|${q.phase === 'card'}|${uiLang()}`
    if (key === at) return
    at = key; rec?.dispose(); rec = null
    if (lock) { box.innerHTML = `<div class="vw-empty">${t(lock)}</div>`; return }
    const lean = q.phase === 'card'
    box.innerHTML = `<div class="vw-info">${title(x)}${lean ? '' : means(x)}${x.ex && !lean ? `<h4>${t('examples')}</h4>${exHtml(x)}` : ''}${x.extra.length ? `<h4>${t('extra')}</h4>${pairs(x.extra)}` : ''}<h4>${t('notes')}</h4><div class="vw-body"></div></div>`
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

const offs = []
offs.push(ctx.subscribeLocale?.(redraw))
let rescan = 0
offs.push(ctx.app.onVaultEvent?.((events) => {
  if (!awake) return
  if (events.some((e) => e.kind === 'vault')) return void load()
  for (const e of events) if (e.kind === 'rename' && (e.folder || /\.db$/i.test(e.path))) void moved(e.from, e.path, e.folder)
  // 改动已有的表由订阅通知；只有一种例外：之前读坏、现在修好的词书
  if (events.some((e) => (/\.db$/i.test(e.path || '') && (e.kind !== 'modify' || (!book(e.path) && (S.links[e.path] || S.sync[e.path])))) || (e.kind === 'rename' && e.folder))) { clearTimeout(rescan); rescan = setTimeout(() => { if (!S.gone && S.phase === 'ready') void load() }, 700) }
}))
// 智库是启动后才恢复的；日期过了零点，今天的量也要跟着换
let day = today()
const timer = setInterval(() => { if (!awake) return; if (S.saveFail) void pushCards().then(redraw); if (root() !== S.home) void load(); else if (day !== today()) { day = today(); redraw() } }, 2500)
const setReady = loadSet()
return () => { S.gone = true; clearInterval(timer); clearTimeout(rescan); clearTimeout(syncTimer); unwatch(); bus?.close(); synth?.removeEventListener?.('voiceschanged', readVoices); try { synth?.cancel() } catch { /* 没在念 */ } offs.forEach((f) => f?.()); listeners.clear() }
