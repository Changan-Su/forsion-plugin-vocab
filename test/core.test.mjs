// 不碰宿主的部分：解析、判分、排期、写回。跑法：node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from '../tools/build.mjs'
import { core } from './fake-host.mjs'
const eq = assert.deepEqual, bytes = (s) => new TextEncoder().encode(s)
const D = '2026-12-24', env = { voice: () => true }, mute = { voice: () => false }
const w = (id, m, o = {}) => ({ id: `en:${id}`, lang: 'en', w: id, art: '', m: core.parseMean(m), ph: '', ex: '', extra: [], ...o })

test('main.js 和 src/ 是同一份', () => assert.equal(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), build()))

// ── 解析 ──
test('TXT：一行一个；一行里带中文释义也认', () => {
  const a = core.parseText('canal\n\nharbour\r\nferry\n', '我的词.txt')
  eq([a.fmt, a.name, a.lang, a.roles, a.rows.map((r) => r[0])], ['TXT', '我的词', 'en', ['word'], ['canal', 'harbour', 'ferry']])
  const b = core.parseText('canal 运河\ngive up v. 放弃\nharbour n. 港口')
  eq([b.fmt, b.roles, b.rows], ['TXT', ['word', 'mean'], [['canal', '运河'], ['give up', 'v. 放弃'], ['harbour', 'n. 港口']]])
})
test('CSV：引号、换行、表头，没表头靠内容猜', () => {
  const a = core.parseText('单词,音标,释义,例句,笔记\ncanal,kəˈnæl,"n. 运河, 水道","A ""big"" canal\nruns here.",x\n', 'a.csv')
  eq([a.head.length, a.roles, a.rows[0]], [5, ['word', 'ph', 'mean', 'ex', 'own'], ['canal', 'kəˈnæl', 'n. 运河, 水道', 'A "big" canal runs here.', 'x']])
  const b = core.parseText('1\tcanal\t/kəˈnæl/\t运河\tThe canal runs through the old town.\n2\tferry\t/ˈferi/\t渡船\tWe took the ferry across the bay.')
  eq(b.roles, ['own', 'word', 'ph', 'mean', 'ex'])
})
test('Anki 文本：认 #separator，去掉 HTML 和 [sound:]', () => {
  const a = core.parseText('#separator:Pipe\n#html:true\n#columns:Front|Back\n<b>le canal</b>[sound:a.mp3]|运河&nbsp;水道\nla rue|街\nl’école|学校\n', 'x.txt')
  eq([a.fmt, a.lang, a.head, a.roles, a.rows[0]], ['Anki', 'fr', ['Front', 'Back'], ['word', 'mean'], ['le canal', '运河 水道']])
})
test('日语：假名列认成读音', () => {
  const a = core.parseText('運河,うんが,运河\n港,みなと,港口\n渡し船,わたしぶね,渡船')
  eq([a.lang, a.roles], ['ja', ['word', 'ph', 'mean']])
})
test('GB18030、UTF-16 的文件能读；二进制和没密码以外的壳给出原因', async () => {
  const gbk = Uint8Array.from([...bytes('canal,'), 0xd4, 0xcb, 0xba, 0xd3, 10, ...bytes('ferry,'), 0xb6, 0xc9, 0xb4, 0xac])
  eq((await core.parseFile(gbk, 'a.csv')).rows, [['canal', '运河'], ['ferry', '渡船']])
  const u = Uint8Array.from([0xff, 0xfe, ...[...'canal\n'].flatMap((c) => [c.charCodeAt(0), 0])]); eq((await core.parseFile(u, 'a.txt')).rows, [['canal']])
  await assert.rejects(core.parseFile(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0]), 'a.xls'), { code: 'old_xls' })
  await assert.rejects(core.parseFile(Uint8Array.from([0x50, 0x4b, 3, 4]), 'a.apkg'), { code: 'apkg' })
  await assert.rejects(core.parseFile(Uint8Array.from([0x50, 0x4b, 3, 4, ...Array(40).fill(0)]), 'a.xlsx'), { code: 'broken' })
  assert.equal(await core.parseFile(bytes(''), 'a.txt'), null)
})
/** 不压缩的 zip 就够当一份 xlsx。 */
function zip(files) {
  const out = [], dir = [], le = (n, k) => Array.from({ length: k }, (_, i) => (n >>> (8 * i)) & 255); let at = 0
  for (const [name, body] of Object.entries(files)) {
    const n = bytes(name), b = bytes(body), l = [...le(0x04034b50, 4), ...le(20, 2), ...le(0, 8), ...le(0, 4), ...le(b.length, 4), ...le(b.length, 4), ...le(n.length, 2), 0, 0, ...n, ...b]
    dir.push(...le(0x02014b50, 4), ...le(20, 4), ...le(0, 8), ...le(0, 4), ...le(b.length, 4), ...le(b.length, 4), ...le(n.length, 2), ...le(0, 12), ...le(at, 4), ...n); out.push(...l); at += l.length
  }
  const k = Object.keys(files).length; return Uint8Array.from([...out, ...dir, ...le(0x06054b50, 4), 0, 0, 0, 0, ...le(k, 2), ...le(k, 2), ...le(dir.length, 4), ...le(at, 4), 0, 0])
}
test('Excel：共享字符串、空格子、日文注音不混进来', async () => {
  const b = zip({ 'xl/sharedStrings.xml': '<sst><si><t>Word</t></si><si><t>Meaning</t></si><si><t>運河</t><rPh sb="0"><t>うんが</t></rPh></si><si><r><t>运</t></r><r><t>河</t></r></si></sst>', 'xl/worksheets/sheet1.xml': '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2" t="s"><v>3</v></c></row></sheetData>' })
  const r = await core.parseFile(b, '词.xlsx'); eq([r.fmt, r.head, r.roles, r.rows], ['Excel', ['Word', '', 'Meaning'], ['word', 'skip', 'mean'], [['運河', '', '运河']]])
})

// ── 汇总 ──
test('导入汇总：重复合一行、别的词书里已有、词典补、缺释义', () => {
  const im = core.parseText('word,meaning,note\ncanal,,a\nCanal,运河,b\nferry,,\nzzz,,\nharbour,港口,', 'a.csv')
  const B = core.buildImport(im, { have: new Set(['en:harbour']), dict: (id) => (id === 'en:ferry' ? { m: 'n. 渡船', ph: 'ˈferi' } : undefined) })
  eq([B.words.map((x) => [x.w, x.mean, x.ph]), B.dup, B.inb, B.filled, B.noM], [[['canal', '运河', ''], ['ferry', 'n. 渡船', 'ˈferi'], ['zzz', '', ''], ['harbour', '港口', '']], ['canal'], ['harbour'], ['ferry'], ['zzz']])
  eq(B.words[0].own, { 2: 'a' }); eq(core.buildImport({ ...im, roles: ['own', 'mean', 'own'] }).bad, true)
})
test('法语冠词：le canal 和 canal 是同一个词，写回表时保留原样', () => {
  assert.equal(core.kid('fr', 'le canal'), core.kid('fr', 'Canal')); assert.equal(core.kid('fr', "l’eau"), core.kid('fr', "l'eau")); assert.notEqual(core.kid('en', 'le mans'), core.kid('en', 'mans'))
  const im = core.parseText('le canal,运河\nCanal,水道\nla rue,街'); const B = core.buildImport({ ...im, lang: 'fr' }); eq(B.words.map((x) => x.w), ['le canal', 'la rue'])
})

test('释义：按分号和换行拆，括号里的标点不拆', () => {
  eq(core.parseMean('n. 罩（布质；学位）；v. 使(马,鹰等)戴头罩\\n[计] 盖'), [{ pos: 'n.', m: '罩（布质；学位）' }, { pos: 'v.', m: '使(马,鹰等)戴头罩' }, { pos: '', m: '[计] 盖' }])
  eq(core.parseMean('vt. 开凿；vi. 走；adv. 慢慢地；interj. 啊；n. & v. 桥；n. f. 街；vt.vi. 专门；ad hoc 临时').map((x) => x.pos), ['vt.', 'vi.', 'adv.', 'interj.', 'n. & v.', 'n. f.', 'vt.vi.', ''])
  eq([core.brief('使(马,鹰等)戴头罩, 覆盖, 包, 加罩'), core.brief('甲, 乙')], ['使(马,鹰等)戴头罩，覆盖，包', '甲，乙'])
})

// ── 判分 ──
test('判分：英语差一个字母 = 差一点；法语不计重音和大小写；冠词可写可不写', () => {
  const j = (o, v) => core.judge({ lang: 'en', art: '', ph: '', ...o }, v)
  eq(['canal', 'Canal ', 'canel', 'canl', 'cnaal', 'boat', ''].map((v) => j({ w: 'canal' }, v)), ['ok', 'ok', 'near', 'near', 'no', 'no', 'no'])
  eq([j({ w: "o'clock" }, 'oclock'), j({ w: 'give up' }, 'giveup'), j({ w: 'be' }, 'me')], ['ok', 'ok', 'no'])
  eq(['ECOLE', 'école', 'l’école', 'ecol'].map((v) => j({ lang: 'fr', art: "l'", w: 'école' }, v)), ['ok', 'ok', 'ok', 'near'])
  eq([j({ lang: 'de', w: 'schön' }, 'schon'), j({ lang: 'fr', w: 'œuf' }, 'oeuf')], ['near', 'ok'])
})
test('判分：日语写汉字、平假名、片假名都对', () => {
  const x = { lang: 'ja', art: '', w: '運河', ph: 'うんが' }; eq(['運河', 'うんが', 'ウンガ', 'うん', ''].map((v) => core.judge(x, v)), ['ok', 'ok', 'ok', 'no', 'no'])
})

// ── 排期 ──
test('排期：第一次记得 4 天、困难 1 天、重来明天；一直记得越隔越久', () => {
  eq([3, 2, 1].map((g) => core.diffDays(D, core.grade(null, g, D).due)), [4, 1, 1])
  let c = null, day = D; const gaps = []
  for (let i = 0; i < 6; i++) { c = core.grade(c, 3, day); gaps.push(core.diffDays(day, c.due)); day = c.due }
  assert.ok(gaps.every((n, i) => !i || n > gaps[i - 1]), gaps.join()); assert.equal(core.statusOf(c), 'known')
  const f = core.grade(c, 1, day, 2); assert.equal(f.due, core.addDays(day, 1)); assert.equal(f.miss, 2); assert.equal(core.statusOf(f), 'learning')
})
test('排期：跨月、闰日、提前复习、坏数据都算得出日期', () => {
  assert.equal(core.addDays('2028-02-28', 1), '2028-02-29'); assert.equal(core.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(core.isDay('2026-02-30'), false)
  assert.ok(core.isDay(core.grade({ s: 9, d: 5, last: '2027-06-01', due: '2027-06-10' }, 3, D).due)); assert.ok(core.isDay(core.grade({ s: 1e9, d: NaN, last: 'x' }, 3, D).due))
})

// ── 进度文件 ──
test('进度文件：以最后一条为准；断电残行跳过；坏太多或开头不对就停下', () => {
  const l = (id, t, o = {}) => JSON.stringify({ id, t, k: 'new', s: 4, d: 5, due: D, last: D, ...o }), H = core.HEADER
  const p = core.parseCards([H, l('en:a', 1), '{"id":"en:b","t":2,"s"', '', l('en:a', 3, { s: 9 }), l('en:b', 4)].join('\n'))
  eq([p.cards.get('en:a').s, p.cards.size, p.bad, p.last, p.fresh], [9, 2, 1, 4, false]); eq(core.parseCards(null).fresh, true)
  assert.throws(() => core.parseCards(''), { code: 'cards' }); assert.throws(() => core.parseCards('\u0000\u0000'), { code: 'cards' }); assert.throws(() => core.parseCards('{"v":2,"kind":"vocab-cards"}'), { code: 'cards_newer' })
  assert.throws(() => core.parseCards([H, 'x', 'x', 'x', 'x'].join('\n')), { code: 'cards' })
})
test('连续天数：今天还没背从昨天数起', () => { const s = (...d) => new Map(d.map((x) => [x, 1])); eq([core.streak(s('2026-12-22', '2026-12-23'), D), core.streak(s('2026-12-23', D), D), core.streak(s('2026-12-22'), D)], [2, 2, 0]) })

// ── 表 ──
const table = (rows = [['canal', '运河'], ['ferry', '渡船']]) => core.newTable({ name: 'B', lang: 'en', words: rows.map(([x, mean]) => ({ w: x, mean })) })
const bookOf = (d, link) => core.readBook({ path: 'p', ...d }, core.bookMap(d, link))
test('词书：语言写在列里，改名挪走都认得；没有词的行跳过，同一个词只考一次', () => {
  const d = table([['canal', '运河'], ['ferry', '渡船'], ['Canal', '又一条']]); d.rows.push({ id: 'e', cells: {} })
  const b = bookOf(d); eq([b.lang, b.words.map((x) => x.w), b.rows.length], ['en', ['canal', 'ferry'], 3]); assert.equal(core.bookMap({ columns: [{ id: 'a' }], rows: [] }), null)
  eq(bookOf({ columns: [{ id: 'q', name: 'Q' }], rows: [{ id: 'r', cells: { q: 'rue' } }] }, { lang: 'fr', word: 'q' }).words[0].id, 'fr:rue')
})
test('给已有的表加列：只加没有的，别的原样', () => {
  const d = { version: 2, columns: [{ id: 'q', name: 'Q', type: 'text' }], rows: [{ id: 'r', cells: { q: 'x' } }], views: [1] }, x = core.addStatusCols(d, 'zh')
  eq([x.columns.slice(0, 1), x.rows, x.views, x.columns.length], [d.columns, d.rows, d.views, 4]); assert.equal(core.addStatusCols(x, 'zh'), null)
})
const M = { lang: 'en', word: 'vocab-word-en' }, S = core.COL.status, DUE = core.COL.due, MISS = core.COL.miss
test('写回：只改三列；别的格子、列、视图一个字不动', () => {
  const d = { ...table(), views: [{ id: 'v' }], custom: 7 }; d.rows[0].cells.mine = '我的笔记'
  const c = { ...core.grade(null, 3, D), t: 9 }, e = core.editsFor(bookOf(d), new Map([['en:canal', c]]), 0), x = core.applyEdits(d, e, M)
  const strip = (q) => ({ ...q, rows: q.rows.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([k]) => ![S, DUE, MISS].includes(k))) })) })
  eq(strip(x), strip(d)); eq([x.rows[0].cells[S], x.rows[0].cells[DUE], x.rows[1].cells[S]], ['在学', c.due, undefined]); assert.ok(core.landed(x, e, M)); assert.ok(!core.landed(d, e, M)); assert.equal(core.applyEdits(x, e, M), null)
})
test('写回：那一行的词已经换成别的，就整行跳过，也算有了着落', () => {
  const d = table(), e = core.editsFor(bookOf(d), new Map([['en:canal', { ...core.grade(null, 3, D), t: 9 }]]), 0), now = structuredClone(d); now.rows[0].cells['vocab-word-en'] = 'quay'
  assert.equal(core.applyEdits(now, e, M), null); assert.ok(core.landed(now, e, M)); now.rows[0].cells['vocab-word-en'] = ' Canal'; assert.equal(core.applyEdits(now, e, M).rows[0].cells[S], '在学')
})
test('写回：落盘那一刻格子已经被改成别的，就跳过那一格；自己加的选项不覆盖；英文表写英文', () => {
  const d = table(), b = bookOf(d), cards = new Map([['en:canal', { ...core.grade(null, 3, D), t: 9 }], ['en:ferry', { ...core.grade(null, 3, D), t: 9 }]]), e = core.editsFor(b, cards, 0)
  const now = structuredClone(d); now.rows[0].cells[S] = '太简单'; const x = core.applyEdits(now, e, M); eq([x.rows[0].cells[S], x.rows[1].cells[S]], ['太简单', '在学'])
  const own = structuredClone(d); own.rows[0].cells[S] = '以后再说'; own.rows[0].cells[DUE] = '月底'; assert.equal(core.editsFor(bookOf(own), cards, 0).find((k) => k.row === own.rows[0].id), undefined)
  const en = core.newTable({ name: 'B', lang: 'en', ui: 'en', words: [{ w: 'canal' }] }); assert.equal(core.applyEdits(en, core.editsFor(bookOf(en), cards, 0), M, 'zh').rows[0].cells[S], 'Learning')
  assert.equal(core.editsFor(b, cards, 9).length, 0)
})
test('对齐：用户改了状态就当真；清空、自己的选项、原样都不动', () => {
  const c = core.grade(null, 3, D), base = core.cellsOf(c); base[0] = '在学'; const go = (now, b = base, card = c) => core.mergeRow(card, b, now, D)
  assert.equal(go(base), undefined); assert.equal(go(['', base[1], '']), undefined); assert.equal(go(['以后再说', base[1], '']), undefined); assert.equal(go(['Learning', base[1], '']), undefined)
  assert.equal(go(['太简单', base[1], '']).easy, true); assert.equal(core.statusOf(go(['未学', base[1], ''])), 'new'); assert.equal(core.statusOf(go(['已掌握', base[1], ''])), 'known')
  assert.equal(go(['在学', '2027-02-01', '']).due, '2027-02-01'); assert.equal(go(['在学', '乱写', '']), undefined)
  eq([go(['在学', '2027-01-05', '3'], null, null)].map((x) => [core.statusOf(x), x.due, x.miss])[0], ['learning', '2027-01-05', 3]); assert.equal(go(['在学', '2027-01-05', ''], null), undefined)
})

test('对齐：表被退回旧版时进度不倒退；从别的电脑同步来的更晚的日期照收', () => {
  const c = { ...core.grade({ s: 20, d: 5, due: D, last: '2026-12-04', reps: 4, miss: 0 }, 3, D), t: 5 }, base = ['已掌握', c.due, '']
  assert.equal(core.statusOf(c), 'known'); assert.equal(core.mergeRow(c, base, ['在学', D, ''], D), undefined); assert.equal(core.mergeRow(c, base, ['在学', '2026-12-04', ''], '2027-01-03'), undefined); assert.equal(core.mergeRow(c, base, ['', '', ''], D), undefined)
  assert.equal(core.mergeRow({ ...c, easy: true }, ['太简单', '', ''], ['在学', '2027-01-20', ''], D), undefined)
  assert.equal(core.statusOf(core.mergeRow(c, base, ['在学', c.due, ''], D)), 'learning'); assert.equal(core.mergeRow(c, base, ['已掌握', '2027-06-01', ''], D).due, '2027-06-01'); assert.equal(core.mergeRow(c, base, ['已掌握', D, ''], D).due, D)
})

// ── 出题和一组的走法 ──
const POOL = [w('canal', 'n. 运河；水道'), w('ferry', 'n. 渡船'), w('harbour', 'n. 港口'), w('narrow', 'adj. 狭窄的'), w('drift', 'v. 漂流'), w('channel', 'n. 水道，海峡'), w('anchor', 'n. 锚')]
test('选项：四个、只有一个对、意思和答案重叠的不当干扰项、先挑同词性', () => {
  for (let i = 0; i < 200; i++) { const o = core.options(POOL[0], POOL); eq([o.length, o.filter((x) => x.id === 'en:canal').length, new Set(o.map((x) => x.m)).size, o.some((x) => x.id === 'en:channel'), o.every((x) => x.pos === 'n.')], [4, 1, 4, false, true]) }
  assert.equal(core.options(POOL[0], [POOL[0]]).length, 1); assert.equal(core.options(POOL[0], [POOL[0]], Math.random, POOL).length, 4)
})
function run(g, env, answer) { const log = []; for (let n = 0; n < 500; n++) { const q = core.ask(g, { env, pool: POOL }); const r = answer(q, n); const ready = core.settle(g, q, r); log.push([q.id, q.kind, r, ready, core.showCard(g, q)]); if (!core.advance(g)) return log } throw new Error('停不下来') }
test('新词：隔开答对两次才算会，最后每个词打一遍', () => {
  const words = POOL.slice(0, 5), g = core.newGroup({ kind: 'new', words, on: { audio: true, type: true } }), log = run(g, env, () => 'ok'), of = log.filter((x) => x[0] === 'en:canal')
  assert.equal(log.length, 15); eq(of.map((x) => x[1]), ['mean', 'audio', 'type']); eq(of.map((x) => x[3]), [false, true, true]); eq(of.map((x) => x[4]), [true, false, false])
  const at = log.map((x, i) => (x[0] === 'en:canal' ? i : -1)).filter((i) => i >= 0); assert.ok(at[1] - at[0] >= 3); eq(core.steps(g), [5, 5]); assert.equal(core.gradeOf(g, 'en:canal'), 3)
})
test('答错的很快再来一次，记成重来；提示记成困难；听不了就不出听音', () => {
  const words = POOL.slice(0, 5), g = core.newGroup({ kind: 'new', words, on: { audio: true, type: false } }); let missed = 0
  const log = run(g, mute, (q) => (q.id === 'en:ferry' && !missed++ ? 'no' : ((q.hint = q.id === 'en:anchor' || q.id === 'en:drift'), 'ok')))
  const at = log.map((x, i) => (x[0] === 'en:ferry' ? i : -1)).filter((i) => i >= 0); assert.equal(at[1] - at[0], 3); eq([core.gradeOf(g, 'en:ferry'), core.gradeOf(g, 'en:drift'), core.gradeOf(g, 'en:canal')], [1, 2, 3]); assert.ok(!log.some((x) => x[1] === 'audio'))
})
test('复习：答对一次就过；只剩一个词的词书改成打字题', () => {
  assert.equal(run(core.newGroup({ kind: 'review', words: POOL.slice(0, 4), on: { audio: true, type: true } }), env, () => 'ok').length, 4)
  assert.equal(core.ask(core.newGroup({ kind: 'new', words: [POOL[0]] }), { env: mute, pool: [POOL[0]] }).kind, 'type')
})
test('音色：点名挑，趣味音色不用，一个都没有就返回 null', () => {
  const v = (name, lang) => ({ name, lang }), L = [v('Albert', 'en-US'), v('Samantha', 'en-US'), v('Daniel', 'en-GB'), v('Kyoko', 'ja-JP'), v('Bells', 'en-US')]
  eq([core.pickVoice(L, 'en-US').name, core.pickVoice(L, 'en-GB').name, core.pickVoice(L, 'ja-JP').name, core.pickVoice(L, 'fr-FR'), core.pickVoice([v('Albert', 'en-US')], 'en-US')], ['Samantha', 'Daniel', 'Kyoko', null, null])
})
test('导出：带引号的格子不散架', () => { const d = table([['canal', 'n. 运河, "水道"']]); assert.equal(core.toCsv(bookOf(d), 'zh').split('\n')[1], 'canal,"n. 运河, ""水道""",,'); assert.equal(core.toTxt(bookOf(d)), 'canal\n') })
