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

  const ABBR = '(?:n|vt|vi|v|vbl|aux|link|adj|adv|ad|a|art|det|prep|conj|pron|interj|int|num|pl|phr|abbr|pref|suf|comb|na)'
  const POS = new RegExp(`^(${ABBR}\\.(?:\\s?[mf]\\.)?(?:\\s?[&/]?\\s?${ABBR}\\.)*)\\s*(.+)$`, 'i')
  /** 「n. 运河；水道；vt. 开凿」→ [{ pos, m }]。没写词性的跟着前一项，括号里的分号不切。 */
  function parseMean(text) {
    const out = []
    for (const p of String(text ?? '').split(/[；;](?![^（(\n]*[)）])|\n|\\n/)) {
      const s = clean(p); if (!s) continue
      const m = POS.exec(s)
      out.push(m ? { pos: m[1], m: m[2] } : { pos: '', m: s })
    }
    return out
  }
  const parts = (m) => m.split(/[，,、](?![^（(]*[)）])/).map((x) => x.trim()).filter(Boolean)
  /** 选项里只放前三个意思，太长的一行看不完。标点统一，不然看写法就能猜出哪个是答案。 */
  const brief = (m) => parts(m).slice(0, 3).join('，') || m

  // ── 读文件 ──────────────────────────────────────────────────────────────
  const u16 = (b, i) => b[i] | (b[i + 1] << 8)
  const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
  async function inflate(data, how = 'deflate-raw', max = MAX) {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(how)).getReader()
    const list = []
    let n = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      n += value.byteLength
      if (n > max) { reader.cancel().catch(() => {}); throw fail('too_big') }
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
      out.push({ name: decode(b.subarray(p + 46, p + 46 + len)), locked: !!(u16(b, p + 8) & 1), method: u16(b, p + 10), crc: u32(b, p + 16), size: u32(b, p + 20), local: u32(b, p + 42) })
      p += 46 + len + u16(b, p + 30) + u16(b, p + 32)
    }
    return out
  }
  async function unzip(b, e, max = MAX) {
    if (e.locked || e.method === 99) throw fail('locked')
    const from = e.local + 30 + u16(b, e.local + 26) + u16(b, e.local + 28), data = b.subarray(from, from + e.size)
    if (e.method === 0) { if (data.length > max) throw fail('too_big'); return data }
    if (e.method !== 8) throw fail('broken')
    try { return await inflate(data, 'deflate-raw', max) } catch (x) { throw x.code ? x : fail('broken') }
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
    ['ph', /^(音标|假名|读音|发音|phonetic|phonetics|pronunciation|ipa|kana|reading|読み|よみ)$/i], ['ex', /^(例句|句子|example|examples|sentence|例文)$/i], ['pic', /^(图片|配图|图|image|images|picture|photo|pic|img|画像|写真)$/i], ['own', /^(笔记|备注|标签|分组|添加时间|note|notes|tags?|date|time)$/i],
  ]
  // 图片格子：智库里的路径（相对词书，或者从笔记库根目录算起）、![[图.png]]、![](图.png)、<img src>，或者 https 网址
  const PIC_EXT = /\.(png|jpe?g|webp|gif|avif|svg)$/i
  function picRef(cell) {
    let s = String(Array.isArray(cell) ? cell.find((x) => typeof x === 'string' && x) || '' : cell ?? '').trim()
    s = (/<img\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/i.exec(s) || /^!?\[\[([^\]|#]+)/.exec(s) || /^!\[[^\]]*\]\(\s*<?([^)>]+?)>?\s*\)/.exec(s) || [])[1] || s
    if (/^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(s)) return { url: s }
    if (/%[\da-f]{2}/i.test(s)) try { s = decodeURIComponent(s) } catch { /* 名字里本来就有百分号 */ }
    if (/^[a-z][a-z\d+.-]*:|^[/\\]|^[a-z]:/i.test(s) || !PIC_EXT.test(s) || s.length > 400) return null
    return { file: s.replace(/\\/g, '/').replace(/^\.\//, '') }
  }
  const looksPic = (c) => { const r = picRef(c); return !!r && (!!r.file || PIC_EXT.test(r.url.replace(/[?#].*$/, ''))) }
  /** 图片可能在的几个位置：先按词书所在的文件夹算，再按笔记库根目录算。跑出笔记库的不要。 */
  function picPaths(file, book) {
    const join = (dir) => { const out = []; for (const k of [...dir.split('/'), ...file.split('/')]) { if (!k || k === '.') continue; if (k === '..') { if (!out.length) return ''; out.pop() } else out.push(k) } return out.join('/') }
    return [...new Set([join(book.split('/').slice(0, -1).join('/')), join('')])].filter(Boolean)
  }
  const headRole = (c) => (HEAD.find((h) => h[1].test(clean(c))) || [])[0]
  const SEP = { tab: '\t', comma: ',', semicolon: ';', space: ' ', pipe: '|', colon: ':' }
  const strip = (c) => clean(unxml(c.replace(/^\s*<img\b[^>]*>\s*$/i, (m) => picRef(m)?.url || picRef(m)?.file || '').replace(/<br\s*\/?>|<\/(div|p|li)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\[sound:[^\]]*\]/g, '')))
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
      if (!used.pic && c.filter(looksPic).length / c.length > 0.6) return put(i, 'pic')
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
      const now = { mean: g('mean'), ph: g('ph').replace(/^[/[]|[/\]]$/g, ''), ex: g('ex'), pic: picRef(g('pic')) ? g('pic') : '' }, old = seen.get(id)
      if (old) { // 重复的合成一行：前面空着的才拿后面的补
        dup.push(old.w)
        for (const k of ['mean', 'ph', 'ex', 'pic']) if (!old[k]) old[k] = now[k]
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
  const COL = { mean: 'vocab-mean', ph: 'vocab-ph', ex: 'vocab-ex', status: 'vocab-status', due: 'vocab-due', miss: 'vocab-miss', pic: 'vocab-pic' }
  const NAMES = {
    zh: { word: '单词', mean: '释义', ph: '音标', kana: '假名', ex: '例句', pic: '图片', status: '状态', due: '下次复习', miss: '记错' },
    en: { word: 'Word', mean: 'Meaning', ph: 'Phonetic', kana: 'Kana', ex: 'Example', pic: 'Picture', status: 'Status', due: 'Next review', miss: 'Missed' },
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
        { id: word, name: n.word, type: 'text' }, { id: COL.mean, name: n.mean, type: 'text' }, { id: COL.ph, name: lang === 'ja' ? n.kana : n.ph, type: 'text' }, { id: COL.ex, name: n.ex, type: 'text' }, ...(words.some((x) => x.pic) ? [{ id: COL.pic, name: n.pic, type: 'file' }] : []),
        ...xs.map((c) => ({ id: c.id, name: c.name, type: 'text' })), ...stCols(ui),
      ],
      rows: words.map((x) => {
        const cells = { [word]: x.w }
        if (x.mean) cells[COL.mean] = x.mean
        if (x.ph) cells[COL.ph] = x.ph
        if (x.ex) cells[COL.ex] = x.ex
        if (x.pic) { const r = picRef(x.pic); if (r) cells[COL.pic] = r.url || r.file }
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
  /** 这张表是不是词书；是就给出各列在哪。link = 用户指定过的 { lang, word, mean, ph, ex, pic }。 */
  function bookMap(db, link) {
    if (!db || db.kind === 'notes') return null
    const has = (id) => (id && db.columns.some((c) => c.id === id) ? id : ''), own = db.columns.find((c) => WORD_COL.test(c.id)), st = { status: has(COL.status), due: has(COL.due), miss: has(COL.miss) }
    if (own) return { lang: WORD_COL.exec(own.id)[1], word: own.id, mean: has(COL.mean), ph: has(COL.ph), ex: has(COL.ex), pic: has(COL.pic), ...st }
    if (!link || !has(link.word)) return null
    return { lang: link.lang, word: link.word, mean: has(link.mean), ph: has(link.ph), ex: has(link.ex), pic: has(link.pic) || has(COL.pic), ...st, linked: true }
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
      const x = { id, row: r.id, lang: map.lang, w, art, raw, m: parseMean(raw || d?.m || ''), ph: g('ph') || d?.ph || '', ex: g('ex'), pic: map.pic ? picRef(r.cells[map.pic]) : null, book: db.path, extra: extra.map((c) => [c.name, text(r.cells[c.id])]).filter((e) => e[1]) }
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

  // ── 答题记录：进度页现读现算，不另存结果 ──────────────────────────────────
  const SPAN = 30
  /** 近 30 天的记录在哪几份文件里（按月分，早的在前；二月前后会跨三份）。 */
  const answerFiles = (day) => [...new Set(Array.from({ length: SPAN }, (_, i) => addDays(day, i + 1 - SPAN).slice(0, 7)))].map((m) => `answers/${m}.jsonl`)
  /** raws：几份文件的内容，早的在前，没有的是 null。kinds 是近 30 天每种题答了几次、对了几次、错的是哪些词（刚错的在前），跟读不打分，不算；ms 是今天花的时间，一题最多算 1 分钟，免得把走开的时间算进去。
   *  写到一半、缺字段的行跳过；文件在、却一行都认不出（包括断电后变成空的）就抛错：不知道 ≠ 没答过。 */
  function tally(raws, day) {
    const from = addDays(day, 1 - SPAN), kinds = {}; let ms = 0
    for (const raw of raws) {
      if (raw == null) continue
      let good = 0
      for (const l of String(raw).split('\n')) {
        let o; try { o = JSON.parse(l) } catch { continue }
        if (!o || typeof o.id !== 'string' || !o.id || typeof o.k !== 'string' || typeof o.r !== 'string' || !Number.isFinite(o.t)) continue
        const d = dayOf(o.t); if (!isDay(d)) continue
        good++
        if (d === day) ms += Number.isFinite(o.ms) ? Math.min(6e4, Math.max(0, o.ms)) : 0
        if (d < from || d > day || !Object.hasOwn(KINDS, o.k) || KINDS[o.k].aloud || !['ok', 'near', 'no'].includes(o.r)) continue
        const k = (kinds[o.k] ||= { n: 0, ok: 0, bad: [] }); k.n++; if (o.r === 'ok') k.ok++; else k.bad.unshift(o.id)
      }
      if (!good) throw fail('answers')
    }
    return { kinds, ms }
  }
  /** 一个月的日历：前面空几格（周一开头），每天的日期。 */
  function monthOf(day) {
    const [y, m] = day.split('-').map(Number)
    return { lead: (new Date(y, m - 1, 1).getDay() + 6) % 7, days: Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${day.slice(0, 8)}${String(i + 1).padStart(2, '0')}`) }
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

  // ── 配图 ────────────────────────────────────────────────────────────────
  // 索引只往后加，同一个词以最后一条为准：
  // own 用户放的图；none 用户不要图；net 搜来的（u = 用户自己挑的）；miss 搜过，没有合适的；todo 只写好了画面；lost 这一行坏了，不知道用户定过什么。
  // 「*图库名」的几条记「这家先别搜了」：why = quota 当天次数用完、bad key 不对、'' 又能用了。
  const PIC_HEADER = JSON.stringify({ v: 1, kind: 'vocab-pics' }), PIC_FILE = /^pics\/(net|own)\/[\w-]+\.(jpg|png|webp|gif|avif)$/, MISS_DAYS = 30
  const webUrl = (u) => (/^https:\/\//i.test(u || '') ? String(u) : ''), hostOf = (u) => (/^https:\/\/([^/:?#]+)/i.exec(u || '') || [])[1]?.toLowerCase() || ''
  function parsePics(raw) {
    const map = new Map(), stops = new Map()
    if (raw === null || raw === undefined) return { map, stops, last: 0, fresh: true }
    const lines = String(raw).split('\n').filter((l) => l.trim()); let head, bad = 0, last = 0
    // 读不出来的一行里可能是「不要图」：认得出是哪个词，就记成不知道，这个词不自动搜
    const lost = (l) => { bad++; const m = /"id":("(?:[^"\\]|\\.)*")/.exec(l); if (m) try { const id = JSON.parse(m[1]); if (id[0] !== '*') map.set(id, { id, t: 0, k: 'lost' }) } catch { /* 连哪个词都认不出 */ } }
    try { head = JSON.parse(lines[0]) } catch { throw fail('pics') }
    if (head?.kind !== 'vocab-pics' || head.v !== 1) throw fail('pics')
    for (const l of lines) {
      let o
      try { o = JSON.parse(l) } catch { lost(l); continue }
      if (o?.kind === 'vocab-pics') continue
      if (typeof o?.id !== 'string' || !Number.isFinite(o.t)) { lost(l); continue }
      if (o.id[0] === '*') stops.set(o.id.slice(1), o)
      else if (!['own', 'none', 'net', 'miss', 'todo'].includes(o.k) || (['own', 'net'].includes(o.k) && !PIC_FILE.test(o.f))) { lost(l); continue } else map.set(o.id, { ...o, url: webUrl(o.url) })
      last = Math.max(last, o.t)
    }
    if (bad > 3 && bad > lines.length * 0.02) throw fail('pics')
    return { map, stops, last, fresh: false }
  }
  /**
   * 一个词用哪张图，找到就停：用户定过的 → 词书自带的 → 以前搜到的。都没有返回 null。
   * dead(地址) = 这张图打不开；词书里的地址带上 paths，由调用方逐个试。
   */
  function picOf(x, e, dead = () => false) {
    const saved = (e?.k === 'own' || e?.k === 'net') && !dead(e.f) ? { from: e.k, file: e.f, by: e.by || '', lic: e.lic || '', src: e.src || '', url: e.url || '' } : null
    if (saved && (e.k === 'own' || e.u)) return saved
    if (e?.k === 'none') return { from: 'none' }
    if (x.pic?.url && !dead(x.pic.url)) return { from: 'book', url: x.pic.url }
    const path = x.pic?.file && picPaths(x.pic.file, x.book).find((p) => !dead(p)); if (path) return { from: 'book', path }
    return saved
  }
  /** 要不要替这个词去搜：上面三样都没有，也没有刚搜过却没有合适的。 */
  const picNeed = (x, e, now, dead) => usable(x) && !picOf(x, e, dead) && e?.k !== 'lost' && !(e?.k === 'miss' && now - e.t < MISS_DAYS * 864e5)
  /** 一句画面里不会有长串数字；误粘进来的 key 在这里去掉，不会发给图库。 */
  const cleanScene = (s) => clean(String(s ?? '').replace(/\S*\d{6,}\S*/g, ' ').replace(/[^\p{L}\p{N}\s'’,-]/gu, ' ')).split(' ').slice(0, 10).join(' ').slice(0, 90).trim()

  // 给模型的两段话。词和候选图的标题都当数据放在 selection 里，不拼进指令
  const askScenes = (list) => ({
    prompt: `Each item in the selection is a word from a vocabulary book, with the exact meaning the learner is studying. For each item, write one short English phrase to type into a stock photo search, describing a single real scene in which a learner can SEE that meaning.
Rules:
- 2 to 6 plain English words. Name concrete, visible things: objects, people, animals, places, actions.
- Follow the given meaning and part of speech, not other meanings of the word. For an abstract word, pick one everyday situation that shows it (to hinder: "fallen tree blocking road"; to reconcile: "two people shaking hands").
- Do not use the word itself unless it names a visible thing.
- No text, logos, brands, maps, charts, flags, religious or political symbols, celebrities, violence, nudity, illness or injury.
- If no photo could show the meaning (articles, conjunctions, most grammar words), use an empty string.
Return only a JSON array with one entry per item, like [{"i":1,"scene":"fallen tree blocking road"}]. No code fence, no comments.`,
    selection: JSON.stringify(list.map((x, k) => ({ i: k + 1, word: x.art + x.w, language: LANGS[x.lang]?.en || x.lang, meaning: x.m.slice(0, 2).map((m) => `${m.pos} ${m.m}`.trim()).join('; ').slice(0, 160), ...(x.ex ? { example: x.ex.slice(0, 160) } : {}) }))),
  })
  const grabJson = (text) => { const s = String(text ?? ''), a = s.indexOf('['), b = s.lastIndexOf(']'); if (a < 0 || b < a) return null; try { return JSON.parse(s.slice(a, b + 1)) } catch { return null } }
  /** → 第几个词 → 画面。整段读不出来返回 null；空字符串 = 模型说这个意思拍不出来。 */
  function readScenes(text, n) {
    const list = grabJson(text); if (!Array.isArray(list)) return null
    const out = new Map(); for (const o of list) if (Number.isInteger(o?.i) && o.i > 0 && o.i <= n && typeof o.scene === 'string') out.set(o.i - 1, cleanScene(o.scene))
    return out
  }
  const askPick = (x, scene, list) => ({
    prompt: `The selection describes a vocabulary card and some photos found by searching for "scene". You cannot see the photos; judge by their titles and tags only. Choose the photos that would help a learner see the given meaning.
- A photo fits when its title or tags clearly say it shows the scene, or something that shows the same meaning just as well.
- Leave out photos about something else, and drawings, maps, logos, book covers, documents, news photos of politicians or celebrities, or a person, band or product that merely shares a name.
- When unsure, leave it out. No photo is better than a misleading one.
Return only a JSON array of photo numbers, best first, at most three, like [4,1]. Return [] if none fits.`,
    selection: JSON.stringify({ word: x.art + x.w, meaning: x.m.slice(0, 2).map((m) => `${m.pos} ${m.m}`.trim()).join('; ').slice(0, 160), scene, photos: list.map((c, k) => ({ n: k + 1, title: c.title.slice(0, 120), tags: c.tags.slice(0, 12).join(', ').slice(0, 200) })) }),
  })
  /** → 候选的下标，最合适的在前。读不出来返回 null，和「都不合适」分开。 */
  function readPick(text, n) { const list = grabJson(text); return Array.isArray(list) ? [...new Set(list.filter((k) => Number.isInteger(k) && k > 0 && k <= n).map((k) => k - 1))].slice(0, 3) : null }

  // 图库。每家：网址、把结果认成同一种样子、把回应归类。发出去的只有画面那句话
  const licName = (l, v) => (!l ? '' : l === 'cc0' ? 'CC0' : l === 'pdm' ? 'Public domain' : `CC ${String(l).toUpperCase()}${v ? ` ${v}` : ''}`)
  const STOCK = {
    pixabay: {
      name: 'Pixabay', hosts: ['pixabay.com', 'cdn.pixabay.com'],
      url: (q, key) => `https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&image_type=photo&safesearch=true&per_page=9`,
      list: (d) => (d?.hits || []).map((h) => ({ id: `px${h.id}`, title: '', tags: clean(h.tags).split(/\s*,\s*/).filter(Boolean), by: clean(h.user), lic: 'Pixabay License', url: webUrl(h.pageURL), img: webUrl(h.webformatURL), small: webUrl(h.previewURL) })),
      say: (status, body) => (status === 200 ? 'ok' : status === 400 && /invalid or missing api key/i.test(body) ? 'bad' : status === 429 ? 'busy' : 'down'),
      left: () => null,
    },
    openverse: {
      name: 'Openverse', hosts: ['api.openverse.org'],
      url: (q) => `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=9&license_type=commercial&mature=false`,
      list: (d) => (d?.results || []).map((h) => ({ id: `ov${h.id}`, title: clean(h.title), tags: (h.tags || []).map((g) => clean(g?.name)).filter(Boolean), by: clean(h.creator), lic: licName(h.license, h.license_version), url: webUrl(h.foreign_landing_url), img: webUrl(h.thumbnail), small: '' })),
      // 429 有两种：当天的次数用完，或者一分钟里发得太快
      say: (status, body, head) => (status === 200 ? 'ok' : status === 429 ? (+head['x-ratelimit-available-anon_search'] > 0 ? 'busy' : 'quota') : 'down'),
      left: (head) => { const v = head['x-ratelimit-available-anon_search']; return v === undefined || v === '' || !Number.isFinite(+v) ? null : +v },
    },
  }
  /** 图片地址只收这家自己的主机，别的宿主本来也不让去。 */
  const stockUrl = (u) => Object.values(STOCK).some((s) => s.hosts.includes(hostOf(u)))
  const readStock = (src, d) => STOCK[src].list(d).filter((c) => c.img && STOCK[src].hosts.includes(hostOf(c.img))).map((c) => ({ ...c, src: STOCK[src].name, small: STOCK[src].hosts.includes(hostOf(c.small)) ? c.small : c.img }))
  /** 看开头几个字节认图片种类，不信名字和响应头。 */
  function picKind(b) {
    if (!b || b.length < 12) return ''
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
    const s = String.fromCharCode(...b.subarray(0, 12))
    return s.startsWith('GIF8') ? 'gif' : s.startsWith('RIFF') && s.endsWith('WEBP') ? 'webp' : s.slice(4, 8) === 'ftyp' && /avi[fs]/.test(s.slice(8)) ? 'avif' : ''
  }
  const hash = (s) => { let a = 0x811c9dc5, b = 0x1505; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0 } return (a >>> 0).toString(36) + (b >>> 0).toString(36) }

  // ── 词书包 ──────────────────────────────────────────────────────────────
  // 别人能直接用的一份词书：一个 zip，content/ 里是「编号.vocab.json」和 img/ 里的图。照 Forsion 的「内容拓展」来：没有代码，名字只用英文字母和数字。
  // uid 跟着这本书不变，rev 每打一次包就变大：收到的人靠它俩认出「同一本的新版」。
  const PACK_KIND = 'forsion-vocab-book', PACK_FILE = /\.vocab\.json$/i, PACK_IMG = /^img\/[\w-]{1,60}\.(png|jpe?g|gif|webp)$/i
  // files / file / total 照宿主对内容拓展的上限（500 个文件、单个 10 MB、合计 50 MB）；其余是一格最多几个字
  const PACK_MAX = { words: 50000, cols: 20, files: 480, file: 10 * 1024 * 1024, total: 50 * 1024 * 1024, w: 200, ph: 2000, text: 20000 }
  const mineCols = new Set(Object.values(NAMES).flatMap((n) => [n.status, n.due, n.miss]))
  /** 只写词书本身的内容。状态、下次复习、记错不写；自建的列只写点名的；pics：词 id → 包里的图。返回 { text, cut }，cut = 有几格太长、只写了前面一段。 */
  function toPack(b, { uid, rev, name, cols = [], pics = new Map() }) {
    let cut = 0; const lim = (v, n) => (v.length > n ? (cut++, v.slice(0, n)) : v), keep = cols.filter((c) => b.words.some((x) => x.extra.some((e) => e[0] === c)))
    const words = b.words.map((x) => {
      const own = Object.fromEntries(x.extra.filter((e) => keep.includes(e[0])).map(([k, v]) => [k, lim(v, PACK_MAX.text)])), mean = x.raw || x.m.map((k) => (k.pos ? `${k.pos} ` : '') + k.m).join('；')
      return { w: lim(x.art + x.w, PACK_MAX.w), ...(mean ? { mean: lim(mean, PACK_MAX.text) } : {}), ...(x.ph ? { ph: lim(x.ph, PACK_MAX.ph) } : {}), ...(x.ex ? { ex: lim(x.ex, PACK_MAX.text) } : {}), ...(pics.has(x.id) ? { pic: pics.get(x.id) } : {}), ...(Object.keys(own).length ? { own } : {}) }
    })
    return { text: JSON.stringify({ kind: PACK_KIND, v: 1, uid, rev, name, lang: b.lang, ...(keep.length ? { cols: keep } : {}), words }, null, 1), cut }
  }
  /** 读别人给的词书包。里面写什么都不当真：只取认得的几项，限长，去重；own 换成按列的序号存，和导入的词一个样。列名和「状态」这几列撞了就加个 2，只当普通文字。 */
  function readPack(raw) {
    if (raw.length > PACK_MAX.file) throw fail('pack_big')
    let d; try { d = JSON.parse(raw) } catch { throw fail('pack') }
    if (d?.kind !== PACK_KIND) throw fail('pack')
    if (d.v !== 1) throw fail('pack_newer')
    if (typeof d.lang !== 'string' || !Object.hasOwn(LANGS, d.lang) || !Array.isArray(d.words) || !/^[a-z0-9]{6,32}$/.test(d.uid || '')) throw fail('pack')
    if (d.words.length > PACK_MAX.words) throw fail('pack_big')
    const s = (v, n) => (typeof v === 'string' ? clean(v.slice(0, n)) : ''), keys = [...new Set((Array.isArray(d.cols) ? d.cols.slice(0, PACK_MAX.cols) : []).filter((c) => s(c, 60)))], seen = new Set(), words = []
    for (const x of d.words) {
      const w = s(x?.w, PACK_MAX.w), id = kid(d.lang, w); if (!id || seen.has(id)) continue
      seen.add(id); const own = {}; keys.forEach((c, i) => { const v = x.own && Object.hasOwn(x.own, c) ? s(x.own[c], PACK_MAX.text) : ''; if (v) own[i] = v })
      words.push({ id, w, mean: s(x.mean, PACK_MAX.text), ph: s(x.ph, PACK_MAX.ph), ex: s(x.ex, PACK_MAX.text), pic: PACK_IMG.test(x.pic || '') ? x.pic : '', own })
    }
    return { uid: d.uid, rev: Number.isFinite(d.rev) ? d.rev : 0, name: fileName(s(d.name, 200)), lang: d.lang, cols: keys.map((c) => s(c, 60)).map((c) => (mineCols.has(c) ? `${c} 2` : c)), words }
  }
  /** 词书包的记录：把这次改的几项并进原来的。见过的词取并集，版本和版次取大的，别的窗口刚记下的不丢。 */
  function joinPacks(was, patch) {
    const out = { ...was }
    for (const [uid, e] of Object.entries(patch)) {
      const o = was?.[uid] || {}, ver = [o.ver, e.ver].filter(Boolean).sort((a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] }).at(-1)
      out[uid] = { ...o, ...e, ...(ver ? { ver } : {}), ...(o.rev || e.rev ? { rev: Math.max(o.rev || 0, e.rev || 0) } : {}), ...(o.seen || e.seen ? { seen: [...new Set([...(o.seen || []), ...(e.seen || [])])] } : {}) }
    }
    return out
  }
  const packManifest = ({ uid, name, version, n }) => JSON.stringify({ id: `vocab-${uid}`, name, version, apiVersion: 2, description: `${name}（${n} 个词）`, extends: { id: 'vocab' }, content: { root: 'content' } }, null, 2)
  const nextVer = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v || ''); return m ? `${m[1]}.${m[2]}.${+m[3] + 1}` : '1.0.0' }
  /** 作者后来加的词：加进来时没见过、书里现在也没有的。用户自己删掉的词不会又冒出来。 */
  const packNews = (pack, seen, have) => { const s = new Set(seen); return pack.words.filter((x) => !s.has(x.id) && !have.has(x.id)) }
  /** 这几个词是不是都在表里了。 */
  const hasWords = (db, map, ids) => { const have = new Set(db.rows.map((r) => kid(map.lang, rowWord(db, map, r)))); return ids.every((id) => have.has(id)) }
  /** 往已有的词书后面加几行。纯函数：行号和列号都由调用方先定好。已经在书里的词跳过；没有要加的返回 null。 */
  function addRows(db, map, list, cols, ui) {
    const have = new Set(db.rows.map((r) => kid(map.lang, rowWord(db, map, r)))), add = list.filter((x) => !have.has(kid(map.lang, x.w))); if (!add.length) return null
    const more = [], pic = map.pic || COL.pic; if (add.some((x) => x.pic) && !db.columns.some((c) => c.id === pic)) more.push({ id: COL.pic, name: NAMES[ui].pic, type: 'file' })
    const at = cols.map((c, i) => { if (!add.some((x) => x.own?.[i])) return ''; const old = db.columns.find((k) => k.name === c.name && k.type === 'text' && !Object.values(map).includes(k.id)); if (!old) more.push({ id: c.id, name: c.name, type: 'text' }); return old?.id || c.id })
    const rows = add.map((x) => { const cells = { [map.word]: x.w }; for (const k of ['mean', 'ph', 'ex']) if (map[k] && x[k]) cells[map[k]] = x[k]; if (x.pic) cells[pic] = x.pic; at.forEach((id, i) => { if (id && x.own?.[i]) cells[id] = x.own[i] }); return { id: x.row, cells } })
    return { ...db, columns: more.length ? [...db.columns, ...more] : db.columns, rows: [...db.rows, ...rows] }
  }
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  /** 图片按内容起名：内容不同，名字就不同。 */
  const picName = (b) => `${hash(Array.from(b.subarray(0, 4096)).join())}${crc32(b).toString(36)}-${b.length.toString(36)}`
  async function deflate(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) }
  /** [{ name, data }] → zip。文字压一压，图片原样放。 */
  async function makeZip(files) {
    const enc = new TextEncoder(), parts = [], dir = []; let at = 0, size = 0
    const le = (...xs) => { const out = []; for (const [v, n] of xs) for (let i = 0; i < n; i++) out.push((v >>> (8 * i)) & 255); return new Uint8Array(out) }
    for (const f of files) {
      const name = enc.encode(f.name), raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data, zip = typeof f.data === 'string', data = zip ? await deflate(raw) : raw, crc = crc32(raw)
      const head = [[20, 2], [0x800, 2], [zip ? 8 : 0, 2], [0, 2], [0x5a21, 2], [crc, 4], [data.length, 4], [raw.length, 4], [name.length, 2], [0, 2]] // 日期固定成 2025-01-01：内容一样，打出来的 zip 就一样
      const local = le([0x04034b50, 4], ...head); parts.push(local, name, data)
      const entry = [le([0x02014b50, 4], [20, 2], ...head, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), name]; dir.push(...entry); size += entry[0].length + name.length
      at += local.length + name.length + data.length
    }
    return new Uint8Array(await new Blob([...parts, ...dir, le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2])]).arrayBuffer())
  }
  /** 选进来的文件是不是词书包：单独的 JSON，或者整个 zip。不是返回 null。img：包里的图 → 字节，坏的、太大的、不是图片的不在里面。 */
  async function openPack(bytes, name) {
    if (bytes.length > MAX) throw fail('too_big')
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      if (!/\.zip$/i.test(name)) return null
      const list = zipEntries(bytes), one = list.find((e) => PACK_FILE.test(e.name) && !/(^|\/)(__MACOSX\/|\._)/.test(e.name)); if (!one) throw fail('pack')
      const big = (e) => { throw e.code === 'too_big' ? fail('pack_big') : e }, raw = await unzip(bytes, one, PACK_MAX.file).catch(big); if (crc32(raw) !== one.crc) throw fail('broken')
      const pack = readPack(decode(raw)), dir = one.name.replace(/[^/]*$/, ''), want = new Set(pack.words.map((x) => x.pic).filter(Boolean)), img = new Map(); let all = raw.length, left = PACK_MAX.files
      for (const e of list) {
        const k = e.name.startsWith(dir) ? e.name.slice(dir.length) : ''; if (!want.delete(k)) continue
        if (--left < 0) break
        const b = await unzip(bytes, e, PACK_MAX.file).catch(() => null); if (!b) continue
        if ((all += b.length) > PACK_MAX.total) throw fail('pack_big')
        if (crc32(b) === e.crc && picKind(b)) img.set(k, b)
      }
      return { pack, img }
    }
    if (!/\.json$/i.test(name)) return null
    if (bytes.length > PACK_MAX.file) throw fail('pack_big')
    return { pack: readPack(decode(bytes)), img: new Map() }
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

  // ── 例句填空 ────────────────────────────────────────────────────────────
  const INFLECT = /^(?:s|es|d|ed|ing|['’]s)$/i, GAP_MAX = 240
  /**
   * 例句里把这个词挖掉：{ a: 前面, b: 后面 }；没有能用的句子返回 null。
   * 要对上一整个词，不能是别的词的一段（can 不挖 canal）；英语允许后面跟着 s、ed 这类词尾，词尾留在空格后面。
   * 同一个词在句子里出现两次就不用这句，剩下的那个会漏答案。日语不分词，韩语后面常跟助词，这两种放宽。
   */
  function gapOf(x) {
    const s = x.ex || '', w = x.w.toLowerCase(), low = s.toLowerCase(), hits = []
    if (!letters(w) || s.length > GAP_MAX || low.length !== s.length) return null
    for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) if (x.lang === 'ja' || !/[\p{L}\p{N}\p{M}]$/u.test(low.slice(0, i))) hits.push(i)
    if (hits.length !== 1) return null
    const a = s.slice(0, hits[0]), b = s.slice(hits[0] + w.length), tail = /^['’]?[\p{L}\p{N}\p{M}]*/u.exec(b)[0]
    if (x.lang !== 'ja' && x.lang !== 'ko' && /[\p{L}\p{N}\p{M}]/u.test(tail) && !(x.lang === 'en' && w.length > 3 && INFLECT.test(tail))) return null
    // 换个写法又出现一次（don't 和 don’t、café 和 cafe、日语写成假名），一样会漏答案
    if (x.lang === 'ja' ? x.ph && hira(x.ph).length > 1 && hira(a + b).includes(hira(x.ph)) : `${a} ${b}`.split(/[^\p{L}\p{M}\p{N}'’]+/u).some((k) => k && fold(k) === fold(x.w))) return null
    return letters(a + b) ? { a, b } : null
  }

  // ── 跟读 ────────────────────────────────────────────────────────────────
  /** 跟读要念的那句：带这个词的例句，去掉混在同一格里的中文翻译。{ a, w, b }；太长、没有例句的返回 null。 */
  function phraseOf(x) {
    const g = gapOf(x); if (!g) return null
    const cut = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/, ja = x.lang === 'ja', a = ja ? g.a : g.a.split(cut).pop(), b = ja ? g.b : g.b.split(cut)[0], s = a + x.w + b
    return letters(a + b) && s.length <= 120 ? { a: a.trimStart(), w: x.ex.slice(g.a.length, g.a.length + x.w.length), b: b.trimEnd() } : null
  }
  /** 转写出来的话里有没有这个词。识别会写成别的词形、差一个字母，都算听出来了。 */
  function heard(x, said) {
    if (x.lang === 'ja' || x.lang === 'ko') { const s = hira(said).replace(/[^\p{L}\p{N}]/gu, ''); return [x.w, x.ph].map((k) => hira(k).replace(/[^\p{L}\p{N}]/gu, '')).some((k) => k && s.includes(k)) }
    const w = fold(x.w), all = String(said ?? '').split(/[^\p{L}\p{M}\p{N}'’]+/u).map(fold).filter(Boolean); if (!w) return false
    // 词组：从某个词开始连着几个拼起来正好是它，nice cream 不算 ice cream
    if (/[\s-]/.test(x.w)) return all.some((_, i) => { let s = ''; for (let j = i; j < all.length && s.length < w.length; j++) s += all[j]; return s === w || (s.startsWith(w) && INFLECT.test(s.slice(w.length))) })
    return all.some((k) => k === w || (k.startsWith(w) && INFLECT.test(k.slice(w.length))) || (w.length > 5 && dist(k, w) === 1))
  }
  /** 16 位单声道 WAV，base64，交给本机识别。 */
  function wav64(pcm, rate) {
    const n = pcm.length, d = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)))
    str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * 2, true)
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, pcm[i])); d.setInt16(44 + i * 2, s * (s < 0 ? 0x8000 : 0x7fff), true) }
    const b = new Uint8Array(d.buffer); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
    return btoa(s)
  }

  // ── 题型表。加一种题 = 加一行，流程不用动 ──────────────────────────────
  /** typed 要打字；pick 从选项里挑（选释义还是选单词）；shows 题目里写着这个词；sound 题目就是声音；rare 只有一部分词能出；aloud 要用户开口念，不判对错；can 这个词能不能出；env = { voice(lang), pic(x), mic(lang) }。 */
  const KINDS = {
    mean: { pick: 'mean', always: true, shows: true, icon: 'languages', can: (x) => x.m.length > 0 },
    audio: { pick: 'mean', sound: true, icon: 'ear', can: (x, env) => x.m.length > 0 && env.voice(x.lang) },
    pic: { pick: 'word', rare: true, icon: 'image', can: (x, env) => x.m.length > 0 && !!env.pic?.(x) },
    word: { pick: 'word', icon: 'list-checks', can: (x) => x.m.length > 0 },
    type: { typed: true, tail: true, icon: 'keyboard', can: (x) => x.m.length > 0 && letters(x.w).length > 0 },
    cloze: { typed: true, rare: true, icon: 'text-cursor-input', can: (x) => x.m.length > 0 && !!gapOf(x) },
    dict: { typed: true, sound: true, icon: 'headphones', can: (x, env) => x.m.length > 0 && letters(x.w).length > 0 && env.voice(x.lang) },
    speak: { aloud: true, shows: true, rare: true, icon: 'mic', can: (x, env) => !!env.mic?.(x.lang) && !!phraseOf(x) },
  }
  /** 现在念出来会不会漏答案：题目里写着这个词、或者题目就是声音，随时能念；其余要等答完。 */
  const canSay = (kind, phase) => !!(KINDS[kind].shows || KINDS[kind].sound || phase !== 'ask')
  /** 自动朗读在哪一刻读：'ask' 出题时，'done' 答完时。题目不显示单词的（没有 shows）要等答完，不然漏答案；听音选义和听写的题目就是声音，关了也读。 */
  const sayAt = (kind, auto) => (KINDS[kind].sound ? 'ask' : !auto ? '' : KINDS[kind].shows ? 'ask' : 'done')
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
  /** kind：new 新学、review 复习、drill 单独练几个词、exam 检验、try 试一题。drill 和 try 只练，不记进度（dry）。exam 照出题单 items 一题接一题，不走排队和重来。words = 这一组的词；prev = 各词开始前的进度。 */
  const newGroup = ({ kind, words, on = {}, force = '', prev = new Map(), items = null }) => ({
    kind, items, at: 0, ans: [], dry: kind === 'try' || kind === 'drill', ids: words.map((x) => x.id), words: new Map(words.map((x) => [x.id, x])), prev: new Map(words.map((x) => [x.id, prev.get(x.id)])),
    queue: words.map((x) => x.id), need: kind === 'new' ? 2 : 1, hits: {}, wrong: {}, hint: {}, near: {}, easy: {}, seen: {}, saved: {}, mine: {}, used: {}, said: {}, tail: false, force, on: { ...on, mean: true }, last: true,
  })
  function nextKind(g, x, env) {
    // 这一组里出得最少的先出；一样多时，只有一部分词能出的那几种先出，不然老轮不到
    const can = (k) => g.on[k] && !(KINDS[k].aloud && g.said[x.id]) && KINDS[k].can(x, env), rank = (k) => (g.used[k] || 0) - (KINDS[k].rare ? 0.5 : 0), least = (list) => list.reduce((a, k) => (a && rank(a) <= rank(k) ? a : k), '') || 'mean'
    if (g.tail) return 'type'
    if (g.force) return KINDS[g.force].can(x, env) ? g.force : 'mean'
    if (g.kind === 'new') { // 第一遍都是看词选义，隔开的第二遍换一种；有图的先看图
      if (!g.hits[x.id]) return 'mean'
      if (can('pic')) return 'pic'
      return least(Object.keys(KINDS).filter((k) => !KINDS[k].tail && k !== 'mean' && can(k)))
    }
    return least(Object.keys(KINDS).filter(can))
  }
  function ask(g, { env, pool, more, rnd }) {
    const x = g.words.get(g.queue[0]), kind = nextKind(g, x, env), q = { id: x.id, kind, phase: 'ask', v: '', r: null, hint: false, cut: [] }
    if (KINDS[kind].pick) {
      q.opts = options(x, pool, rnd, more)
      if (q.opts.length < 2 && KINDS.type.can(x, env)) { q.kind = 'type'; delete q.opts }
    }
    g.used[q.kind] = (g.used[q.kind] || 0) + 1
    return q
  }
  /** 答完一题。r：ok / near / no。返回这个词是不是可以记进度了。跟读不算答过：这个词照样要再答一题，进度只看那一题。 */
  function settle(g, q, r) {
    const id = q.id
    if (KINDS[q.kind].aloud) { q.r = r; q.phase = 'done'; g.said[id] = 1; g.last = true; return false }
    q.r = r; g.last = r !== 'no'
    if (q.hint) g.hint[id] = 1
    if (r === 'no') g.wrong[id] = (g.wrong[id] || 0) + 1
    else { g.hits[id] = (g.hits[id] || 0) + 1; if (r === 'near') g.near[id] = 1 }
    q.phase = KINDS[q.kind].typed && r !== 'ok' ? 'retype' : 'done'
    return !g.dry && !g.easy[id] && (g.tail || g.hits[id] >= g.need)
  }
  /** 答错过 = 重来；用过提示或差一个字母 = 困难；其余 = 记得。 */
  const gradeOf = (g, id) => (g.wrong[id] ? 1 : g.hint[id] || g.near[id] ? 2 : 3)
  /** 先看一遍词卡：答错了，或者新词第一次答对。 */
  const showCard = (g, q) => g.kind !== 'try' && !KINDS[q.kind].aloud && !g.tail && q.phase === 'done' && (!g.last || (g.kind === 'new' && g.hits[q.id] === 1))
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

  // ── 单词检验 ────────────────────────────────────────────────────────────
  /** 出题单 [[词 id, 题型]]：先每个词各考一次，题型轮着来；选了几种题、题数还没够，再换一种考第二次。n = 0 是全部。 */
  function examItems(words, kinds, n, env) {
    const own = words.map((x, i) => { const l = kinds.filter((k) => KINDS[k].can(x, env)), at = l.length ? i % l.length : 0; return [...l.slice(at), ...l.slice(0, at)] }), out = []
    for (let r = 0; r < kinds.length; r++) own.forEach((l, i) => { if (l[r]) out.push([words[i].id, l[r]]) })
    return n ? out.slice(0, n) : out
  }
  /** 检验里答错：只把下次复习提前到明天（本来更早的不动），记错加一。记得多牢、上次复习是哪天都不改，明天那次复习才算数。没学过的、标成太简单的不动。 */
  function missed(c, today) {
    if (!(c?.s > 0) || c.easy) return null
    const next = addDays(today, 1); return { s: c.s, d: c.d, due: c.due < next ? c.due : next, last: c.last, reps: c.reps, miss: Math.max(0, num(c.miss, 0)) + 1, easy: false }
  }
  const shuffle = (list, rnd = Math.random) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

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
    grade, statusOf, parseCards, streak, answerFiles, tally, monthOf, isDay, addDays, diffDays, dayOf, cellsOf, applyStatus, mergeRow, editsFor, applyEdits, landed, letters, fold, judge, options, usable, gapOf, phraseOf, heard, wav64, newGroup, nextKind, ask, settle, gradeOf, showCard, examItems, missed, shuffle, canSay, sayAt, advance, steps, pickVoice, toTxt, toCsv, splitEx, fileName,
    picRef, picPaths, PIC_HEADER, parsePics, picOf, picNeed, cleanScene, askScenes, readScenes, askPick, readPick, STOCK, readStock, stockUrl, webUrl, picKind, hash, PACK_FILE, PACK_MAX, toPack, readPack, packManifest, nextVer, packNews, addRows, hasWords, joinPacks, picName, makeZip, openPack, rid,
  }
})()

export default core
