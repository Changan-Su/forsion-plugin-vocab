// 词单：一条对话一份，<数据目录>/lists/<会话 id>.json。只有引擎这半写它（两个工具 + 界面经路由来的勾选、改名）。
// 同一份的读改写排队；先写临时文件再改名。读不出、解析不了或结构不对就报错停下，不当成空词单写回去。
// 两个引擎进程共用一个数据目录时不保证，后写的会盖掉先写的。
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import core from './core.mjs'

export const MAX_ROWS = 500, MAX_ADD = 50, MAX_CARDS = 3000
const LIM = { w: 80, ph: 80, pos: 16, m: 120, ex: 400 }, KEYS = ['w', 'ph', 'pos', 'm', 'ex']
const SID = /^[A-Za-z0-9_-]{1,128}$/
export class ListError extends Error {}
const bad = (code) => { throw new ListError(code) }
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const strs = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')
const cut = (v, n) => core.clean(typeof v === 'string' ? v : '').slice(0, n).trim()

/** 模型给的一个词：[词, 读音, 词性, 意思, 例句]，也收同名的对象。没有词或没有意思就不要。 */
export function readWord(lang, raw) {
  const a = Array.isArray(raw) ? raw : obj(raw) ? [raw.word, raw.reading, raw.part_of_speech, raw.meaning, raw.example] : []
  const x = Object.fromEntries(KEYS.map((k, i) => [k, cut(a[i], LIM[k])])); x.ph = x.ph.replace(/^[/[]+|[/\]]+$/g, '').trim()
  if (lang === 'en') x.w = x.w.replace(/^the (?=\S+$)/i, '') // 英语词不带冠词，模型偶尔会带上
  const id = core.kid(lang, x.w)
  return id && x.m ? { id, ...x } : null
}
/** 日语的读音要用假名：打字题照它判对错。词本身就是假名的不用另写。 */
const KANA = /^[\u3040-\u30ff\s・]+$/, needsKana = (lang, x) => lang === 'ja' && !KANA.test(x.ph) && !KANA.test(x.w)
const okRow = (r) => obj(r) && typeof r.id === 'string' && KEYS.every((k) => typeof r[k] === 'string') && (r.off === undefined || r.off === true)
const okList = (l) => obj(l) && l.v === 1 && typeof l.name === 'string' && Object.hasOwn(core.LANGS, l.lang) && Number.isInteger(l.rev) && Array.isArray(l.rows) && l.rows.every(okRow)
  && strs(l.gone) && strs(l.known) && (l.saved === undefined || (obj(l.saved) && typeof l.saved.path === 'string' && typeof l.saved.root === 'string'))
const okCards = (c) => obj(c) && c.v === 1 && Array.isArray(c.words) && c.words.every((r) => okRow(r) && Object.hasOwn(core.LANGS, r.lang))

/** 词单现在的顺序，给模型看：跳过的、替换的都会让它自己记的顺序对不上，用户说「前五个」时就会去错。长词单只给头尾。 */
const HEAD = 40, TAIL = 20
function orderOf(rows) {
  const s = rows.map((r, i) => `${i + 1} ${r.w}${r.off ? ' (unticked)' : ''}`)
  return s.length > HEAD + TAIL ? [...s.slice(0, HEAD), '…', ...s.slice(-TAIL)].join(', ') : s.join(', ')
}

/** 一批新词是不是按字母（日语按假名）排的。模型常这样列，写进规矩、在结果里提醒都改不过来。 */
const alphabetical = (lang, rows) => {
  if (rows.length < 8) return false
  const k = rows.map((r) => (lang === 'ja' ? r.ph || r.w : core.splitArt(lang, r.w).w).toLowerCase())
  return k.slice(1).filter((x, i) => x.localeCompare(k[i], lang) >= 0).length >= (k.length - 1) * 0.85
}
/** 词书按词单的顺序学，按字母排会让长得像的词挨在一起：隔着取，把它们分开。取法固定，同一批每次结果一样。 */
function spread(rows) {
  const n = rows.length, gcd = (a, b) => (b ? gcd(b, a % b) : a); let step = Math.floor(n * 0.7); while (gcd(step, n) > 1) step--
  return rows.map((_, i) => rows[(i * step) % n])
}

export function createLists(dir) {
  const queue = new Map()
  /** 同一个文件的读改写排成一队。 */
  const line = (file, job) => { const p = (queue.get(file) || Promise.resolve()).then(job, job); const end = p.catch(() => {}); queue.set(file, end); void end.then(() => { if (queue.get(file) === end) queue.delete(file) }); return p }
  /** 没有这个文件 → null；别的读不出都是坏了。 */
  function load(file, ok) {
    let raw
    try { raw = readFileSync(file, 'utf8') } catch (e) { if (e?.code === 'ENOENT') return null; throw new ListError('damaged') }
    let v; try { v = JSON.parse(raw) } catch { bad('damaged') }
    if (v?.v > 1) bad('newer')
    return ok(v) ? v : bad('damaged')
  }
  function save(file, v) {
    const tmp = `${file}.${process.pid}.tmp`
    try {
      mkdirSync(join(file, '..'), { recursive: true })
      const fd = openSync(tmp, 'w'); try { writeSync(fd, JSON.stringify(v)); fsyncSync(fd) } finally { closeSync(fd) }
      renameSync(tmp, file)
    } catch { try { unlinkSync(tmp) } catch { /* 没写出来 */ } bad('write') }
  }
  const at = (sid) => (typeof sid === 'string' && SID.test(sid) ? join(dir, 'lists', `${sid}.json`) : bad('session')), cardsAt = join(dir, 'looked-up.json')

  // 学过的词：界面那半写的进度文件。读不出就说不知道，不当成一个都没学过。
  let seen = { key: '', ids: null }
  function learned() {
    const f = join(dir, 'cards.jsonl')
    try {
      const s = statSync(f), key = `${s.mtimeMs}:${s.size}`
      if (seen.key !== key) seen = { key, ids: new Set([...core.parseCards(readFileSync(f, 'utf8')).cards].filter(([, c]) => core.statusOf(c) !== 'new').map(([id]) => id)) }
      return seen.ids
    } catch (e) { return e?.code === 'ENOENT' ? new Set() : null }
  }
  /** 改一份；fn 改传进去的那份，返回要回给调用方的东西。 */
  const change = (sid, fn) => { const f = at(sid); return line(f, () => { const l = load(f, okList), next = l ? structuredClone(l) : null, r = fn(next); if (r.list) { r.list.rev = (l?.rev || 0) + 1; r.list.at = Date.now(); save(f, r.list) } return r.out }) }

  return {
    read: (sid) => load(at(sid), okList),
    /** 工具 word_list。 */
    edit(sid, a) {
      if (!obj(a)) bad('args')
      return change(sid, (old) => {
        const again = a.start_over === true, want = typeof a.language === 'string' ? a.language.trim().toLowerCase().split(/[-_]/)[0] : ''
        if (want && !Object.hasOwn(core.LANGS, want)) bad('language')
        const adds = Array.isArray(a.add) ? a.add : [], removes = strs(a.remove) ? a.remove : [], back = strs(a.bring_back) ? a.bring_back : []
        if (adds.length > MAX_ADD) bad('many')
        const fresh = again || !old
        if (fresh && !want) bad('no_language')
        if (!fresh && want && want !== old.lang) { if (old.rows.length) bad('other_language'); old.lang = want }
        const l = fresh ? { v: 1, name: '', lang: want, rev: 0, rows: [], gone: [], known: [] } : old, name = cut(a.name, 60); if (name) l.name = name
        const byId = new Map(l.rows.map((r) => [r.id, r])), gone = new Set(l.gone), skip = new Set(l.known), known = a.include_learned === true ? new Set() : learned(), id = (w) => core.kid(l.lang, w)
        const out = { added: 0, replaced: 0, removed: 0, skipped_already_learned: [], skipped_user_took_out: [], not_in_list: [], left_out_reading_must_be_kana: [], left_out_no_word_or_meaning: 0 }
        const backs = new Set(back.map(id)), came = []
        for (const w of removes) { const k = id(w); if (byId.delete(k)) { gone.add(k); out.removed++ } else if (!gone.has(k)) out.not_in_list.push(cut(w, 40)) }
        for (const k of backs) { gone.delete(k); const r = byId.get(k); if (r) delete r.off }
        for (const raw of adds) {
          const x = readWord(l.lang, raw)
          if (!x) { out.left_out_no_word_or_meaning++; continue }
          if (needsKana(l.lang, x)) { out.left_out_reading_must_be_kana.push(x.w); continue }
          const was = byId.get(x.id)
          if (was) { byId.set(x.id, { ...x, ...(was.off ? { off: true } : {}) }); if (was.off) out.skipped_user_took_out.push(x.w); else out.replaced++; continue }
          if (gone.has(x.id)) { out.skipped_user_took_out.push(x.w); continue }
          if (known?.has(x.id) && !backs.has(x.id)) { out.skipped_already_learned.push(x.w); skip.add(x.id); continue }
          if (byId.size >= MAX_ROWS) { out.full = true; break }
          byId.set(x.id, x); skip.delete(x.id); out.added++; came.push(x)
        }
        if (alphabetical(l.lang, came)) for (const x of spread(came)) { byId.delete(x.id); byId.set(x.id, x) }
        l.rows = [...byId.values()]; l.gone = [...gone]; l.known = [...skip]
        const res = { list: sid, words_in_list: l.rows.filter((r) => !r.off).length }
        for (const [k, v] of Object.entries(out)) if (Array.isArray(v) ? v.length : v) res[k] = v
        res.order = orderOf(l.rows)
        if (known === null) res.note = 'Could not read which words the user already learned, so none were skipped.'
        return { list: l, out: res }
      })
    },
    /** 界面：勾上 / 去掉一个词、改名、记下存成了哪本。 */
    tick: (sid, { id, on } = {}) => change(sid, (l) => {
      if (!l || typeof on !== 'boolean') bad('args')
      const r = l.rows.find((x) => x.id === id); if (!r) bad('missing')
      if (on) delete r.off; else r.off = true
      return { list: l, out: l }
    }),
    rename: (sid, { name } = {}) => change(sid, (l) => { const n = cut(name, 60); if (!l || !n) bad('args'); l.name = n; return { list: l, out: l } }),
    saved: (sid, { path, root } = {}) => change(sid, (l) => { if (!l || typeof path !== 'string' || !path || typeof root !== 'string') bad('args'); l.saved = { path, root }; return { list: l, out: l } }),
    /** 工具 word_card：查过的词留一份，钉到主页的词卡照着读。 */
    look(a) {
      const lang = typeof a?.language === 'string' ? a.language.trim().toLowerCase().split(/[-_]/)[0] : ''
      if (!Object.hasOwn(core.LANGS, lang)) bad('language')
      const x = readWord(lang, a); if (!x) bad('args')
      if (needsKana(lang, x)) bad('kana')
      return line(cardsAt, () => {
        const c = load(cardsAt, okCards) || { v: 1, words: [] }, row = { ...x, lang }
        save(cardsAt, { v: 1, words: [...c.words.filter((r) => r.id !== x.id), row].slice(-MAX_CARDS) })
        return row
      })
    },
    card: (id) => load(cardsAt, okCards)?.words.find((r) => r.id === id) || null,
  }
}
