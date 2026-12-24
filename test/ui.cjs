/**
 * 真窗口台架：隔离的 Forsion（临时 home + 临时智库）里装上真的 main.js，从导入一份 TXT 走到背完一组，再重启一次。
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs         主线：导入、背一组、重启、各页、暗色、手机宽度、英文
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs exam    考试词表，和只有一列单词的 TXT
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs more    另外几条路：粘贴、改列、指定已有的数据库、设置页、撤销
 * 截图写进 .raw/。要占 GUI 锁，在 Forsion 仓里用 .claude/skills/forsion-demo/scripts/locked-run.cjs 跑。
 */
const fs = require('fs'), path = require('path'), os = require('os')
const REPO = path.join(__dirname, '..')
const { open } = require(path.join(REPO, '../../.claude/skills/forsion-demo/scripts/shoot-lib.cjs'))
let vault, home, failed = 0
const check = (n, ok, d = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d === '' ? '' : `  | ${d}`}`) }
const until = async (f, ms = 9000) => { const end = Date.now() + ms; for (;;) { try { const v = await f(); if (v) return v } catch { /* 还没好 */ } if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 60)) } }
const WORDS = { canal: 'n. 运河；水道', harbour: 'n. 港口', ferry: 'n. 渡船', narrow: 'adj. 狭窄的；勉强的', drift: 'v. 漂流', anchor: 'n. 锚', linger: 'v. 逗留；徘徊', quay: 'n. 码头', shallow: 'adj. 浅的', current: 'n. 水流；电流', timber: 'n. 木材', bridge: 'n. 桥' }
const MORE = process.argv[2] === 'more', OWN = { version: 2, name: '法语生词', columns: [{ id: 'q', name: '词', type: 'text' }, { id: 'a', name: '意思', type: 'text' }, { id: 'n', name: '哪天记的', type: 'text' }], rows: [['le canal', '运河'], ['la rue', '街'], ['le pont', '桥'], ["l'eau", '水']].map((r, i) => ({ id: `r${i}`, cells: { q: r[0], a: r[1], n: '周一' } })) }
const seed = (x) => {
  vault = x.vault; home = x.home
  if (MORE) fs.writeFileSync(path.join(vault, '法语生词.db'), JSON.stringify(OWN, null, 2))
  const d = path.join(home, 'plugins/vocab'); fs.mkdirSync(d, { recursive: true })
  for (const f of ['manifest.json', 'icon.svg']) fs.copyFileSync(path.join(REPO, f), path.join(d, f))
  fs.cpSync(path.join(REPO, 'spaces'), path.join(d, 'spaces'), { recursive: true })
  fs.writeFileSync(path.join(d, 'main.js'), `window.__ctx = ctx;\nif (localStorage.getItem('vocab.test.en')) ctx = Object.create(ctx, { getLocale: { value: () => 'en' } });\n${fs.readFileSync(path.join(REPO, 'main.js'), 'utf8')}`)
}
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : [])
const dbFile = () => walk(vault).find((f) => /河边的词\.db$/.test(f)), db = () => JSON.parse(fs.readFileSync(dbFile(), 'utf8'))

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vocab-files-')), txt = path.join(tmp, '河边的词.txt')
  fs.writeFileSync(txt, `${Object.entries(WORDS).map(([w, m]) => `${w} ${m}`).join('\n')}\nFerry 渡船\n`)
  const s = await open({ dir: REPO, tag: 'vocab', space: 'amadeus', beforeLaunch: seed, settle: 900 })
  const { win } = s, M = win.locator('.vw[data-page]'), act = (a) => M.locator(`[data-a="${a}"]`).first(), wide = () => s.ev(() => document.querySelector('.vw[data-page]').clientWidth)
  const page = (p) => until(() => s.ev((x) => document.querySelector('.vw[data-page]')?.dataset.page === x, p)), enter = async () => { await win.locator('button[aria-label="单词"]').first().click(); await until(() => M.count()) }
  win.setDefaultTimeout(6000)
  try {
    check('智库恢复', await until(() => s.ev(() => !!window.__ctx?.app.vaultRoot()), 30000)); await enter()
    check('刚装好是空的', await until(async () => /词书/.test(await M.innerText()))); if (!MORE) await s.shot('01-empty')
    if (process.argv[2] === 'exam') {
      await win.getByText('考试词表', { exact: true }).last().click(); await until(() => win.locator('[data-ex]').count()); await s.sleep(300); await s.shot('50-exam'); const rows = await win.locator('.vwd .ln').allInnerTexts(); check('六份词表和词数', rows.length === 6 && /四级[\s\S]*3,849/.test(rows[0]) && /GRE[\s\S]*7,504/.test(rows[5]), rows.join(' ').replace(/\s+/g, ' '))
      const file = (n) => path.join(vault, 'Plugins/vocab', `${n}.db`), size = (n) => JSON.parse(fs.readFileSync(file(n), 'utf8')).rows.length; let at = Date.now(); await win.locator('[data-ex="gre"]').click(); check('加 GRE', await until(async () => (await page('books')) && size('GRE') === 7504, 30000), `${Date.now() - at}ms`)
      await act('add').click(); await win.getByText('考试词表').last().click(); await until(() => win.locator('[data-ex]').count()); check('加过的标出来', await until(async () => /已经有了/.test((await win.locator('.vwd .ln').allInnerTexts())[5]))); at = Date.now(); await win.locator('[data-ex="cet4"]').click(); check('加四级', await until(() => size('四级') === 3849, 30000), `${Date.now() - at}ms`); await s.sleep(500); await s.shot('51-exam-books')
      await M.locator('[data-open]').first().click(); await page('words'); at = Date.now(); await M.locator('[data-k="q"]').fill('canal'); check('几千词里搜得到', await until(async () => (await M.locator('.vw-wr').count()) === 1), `${Date.now() - at}ms`); await act('books').click()
      // 只有一列单词的 TXT：释义和音标由词典补，补完就能背
      await act('add').click(); await win.getByText('导入', { exact: true }).last().click(); await page('imp'); const f = path.join(tmp, '只有单词.txt'); fs.writeFileSync(f, 'canal\nharbour\nferry\nlinger\nqwzzx\n'); const [fc] = await Promise.all([win.waitForEvent('filechooser'), act('pickfile').click()]); await fc.setFiles([f])
      check('缺的由词典补，查不到的列出来', await until(async () => /4 个缺释义，由词典补上[\s\S]*1 个缺释义/.test(await M.innerText())), (await M.innerText()).replace(/\s+/g, ' ').slice(-120)); await s.shot('52-plain'); await act('impsave').click(); await until(() => size('只有单词') === 5); await page('books')
      await M.locator('.vw-bk', { hasText: '只有单词' }).getByText('背这本').click(); await act('home').click(); await page('home'); check('只有四个能背', /新学 ?只有单词 ?4/.test((await M.innerText()).replace(/\s+/g, ' ')), (await M.innerText()).replace(/\s+/g, ' ').slice(0, 80))
      await act('learn').click(); await page('learn'); await s.sleep(400); await s.shot('53-learn')
      for (let i = 0; i < 90 && (await s.ev(() => document.querySelector('.vw[data-page]').dataset.page)) === 'learn'; i++) { // 每题都看答案，走到小结
        const type = await s.ev(() => { const k = document.querySelector('.vw-key'); return k ? (k.readOnly ? 'shown' : 'typing') : '' }); if (type) { const w = await s.ev(() => document.querySelector('.vw-sp-r b')?.textContent || ''); if (w) await win.keyboard.type(w); else await act('reveal').click(); if (w) await win.keyboard.press('Enter') } else { const i4 = await s.ev(() => { const o = [...document.querySelectorAll('.vw-opts button')]; return o.length ? o.findIndex((x) => /运河|港|渡|逗留|徘徊|磨蹭|闲荡|踌躇/.test(x.textContent)) + 1 : 0 }); await win.keyboard.press(i4 ? String(i4) : ' ') }
        await s.sleep(70)
      }
      check('纯单词的 TXT 能背完一组', await page('summary')); await s.shot('54-summary'); check('状态写回', await until(() => JSON.parse(fs.readFileSync(file('只有单词'), 'utf8')).rows.filter((r) => r.cells['vocab-status']).length === 4)); check('没有页面报错', !s.errors.length, s.errors.slice(0, 2).join(' ')); return
    }
    if (MORE) {
      await win.getByText('导入', { exact: true }).last().click(); await page('imp'); await M.locator('textarea').fill('1,canal,"运河, 水道",kəˈnæl\n2,ferry,渡船,ˈferi\n3,ferry,,\n4,quay,,kiː\n'); check('粘贴的 CSV 认得出', await until(async () => /CSV · 4 列 · 4 行/.test(await M.innerText())))
      const heads = async () => (await M.locator('[data-ctl="role"]').allInnerTexts()).map((x) => x.trim()).join('|'); check('每列猜对', /^作为自己的列\|单词\|释义\|音标$/.test(await heads()), await heads()); check('光标还在输入框里', await s.ev(() => document.activeElement?.tagName === 'TEXTAREA'))
      await M.locator('[data-ctl="role"] button').first().click(); await win.getByText('不导入', { exact: true }).last().click(); check('改一列后重新汇总', await until(async () => /不导入/.test((await heads()).split('|')[0])), await heads()); await s.shot('40-paste')
      await M.locator('[data-k="name"]').fill('粘的词'); await act('impsave').click(); check('存成词书', await until(() => fs.existsSync(path.join(vault, 'Plugins/vocab/粘的词.db')))); await page('books')
      await act('add').click(); await win.getByText('用已有的数据库').last().click(); await s.sleep(400); await s.shot('41-link'); await win.getByText('加三列，当词书用').last().click()
      const own = () => JSON.parse(fs.readFileSync(path.join(vault, '法语生词.db'), 'utf8')); check('已有的表只多三列，行没动', await until(() => own().columns.length === 6) && JSON.stringify(own().rows) === JSON.stringify(OWN.rows)); check('认成法语', await until(async () => /法语生词/.test(await M.innerText()) && /法/.test(await M.locator('.vw-cover u').allInnerTexts().then((x) => x.join())))); await s.sleep(400)
      await M.locator('.vw-bk', { hasText: '法语生词' }).getByText('背这本').click(); await act('home').click(); await page('home'); await act('learn').click(); await page('learn'); const w = await M.locator('.vw-w').innerText(); await act('easy').click(); await until(async () => (await M.locator('.vw-w').innerText()) !== w); await win.getByText('撤销', { exact: true }).first().click(); check('太简单能撤销', await until(async () => (await M.locator('.vw-w').innerText()) === w), w); await act('quit').click()
      await s.ev(() => window.__ctx.app.openSettings('fplugin:vocab')); let fl; check('设置页打得开', await until(async () => { fl = s.app.windows().filter((w) => w.url().includes('window=floating')).pop(); return fl && (await fl.getByText('每天新学').count()) }, 15000)); await s.sleep(500); await fl.screenshot({ path: path.join(REPO, '.raw/42-settings.png') })
      await fl.getByText('30', { exact: true }).first().click(); check('设置改了马上生效', await until(async () => (await s.ev(() => window.__ctx.loadData()))?.daily === 30)); await act('look').click(); await s.sleep(300); check('主窗口也跟着换', await s.ev(() => [...document.querySelectorAll('[aria-checked="true"]')].some((x) => /30/.test(x.textContent))), await s.ev(() => [...document.querySelectorAll('[aria-checked="true"]')].map((x) => x.textContent).join()))
      check('没有页面报错', !s.errors.length, s.errors.slice(0, 2).join(' ')); return
    }
    await win.getByText('导入', { exact: true }).last().click(); await page('imp')
    const [fc] = await Promise.all([win.waitForEvent('filechooser'), act('pickfile').click()]); await fc.setFiles([txt])
    check('读出 TXT', await until(async () => /13 行/.test(await M.innerText())), (await M.innerText()).replace(/\s+/g, ' ').slice(0, 200)); await s.shot('02-import')
    check('确认前不写', !dbFile()); await act('impsave').click(); check('建出词书', await until(() => dbFile() && db().rows.length === 12), dbFile() && path.relative(vault, dbFile())); await page('books'); await s.shot('03-books')
    await act('home').click(); await page('home'); await s.shot('04-home'); const w0 = await wide()
    await act('learn').click(); await page('learn'); await s.sleep(500); const w1 = await wide(); check('开始学习时左栏收起', w1 > w0 + 100, `${w0} → ${w1}`)

    // 背一组，全用键盘。harbour 第一次故意答错
    const got = {}, now = () => s.ev(() => { const v = document.querySelector('.vw[data-page]'), q = v.querySelector('.vw-opts'), k = v.querySelector('.vw-key'); return { page: v.dataset.page, opts: q && [...q.children].map((o) => `${o.querySelector('small').textContent} ${o.querySelector('span').textContent}`), asked: !!q?.querySelector('button'), w: v.querySelector('.vw-w')?.textContent || '', mean: v.querySelector('.vw-sp-m')?.textContent || '', key: !!k && !k.readOnly, focus: document.activeElement?.className || document.activeElement?.tagName, big: !!v.querySelector('.vw-big') } })
    const first = (w) => { const m = /^(\S+) ([^；]+)/.exec(WORDS[w]); return `${m[1]} ${m[2]}` }
    const once = async (k) => { if (!got[k]) { got[k] = 1; await s.shot(k) } }
    let wrong = 0, steps = 0
    for (; steps < 160; steps++) {
      const q = await now(); if (q.page !== 'learn') break
      if (q.asked) {
        const audio = q.big; await once(audio ? '07-audio' : '05-mean')
        const word = q.w || null, right = word ? q.opts.findIndex((o) => { const f = /^(\S+) (.*)$/.exec(WORDS[word]); return o.startsWith(f[1]) && f[2].startsWith(o.slice(f[1].length + 1).split('；')[0]) }) : await s.ev(() => 0)
        if (audio) { await win.keyboard.press('h'); await s.sleep(60); const c = await s.ev(() => document.querySelector('.vw-hintline').textContent[0]); const i = q.opts.findIndex((o) => Object.keys(WORDS).some((k) => k[0] === c && o === first(k).split('；')[0])); await win.keyboard.press(String(i + 1)) }
        else if (word === 'harbour' && !wrong) { wrong = 1; await win.keyboard.press(String(((right + 1) % 4) + 1)); await s.sleep(80); await once('06-wrong') } else await win.keyboard.press(String(right + 1))
        await s.sleep(70); if (!audio) await once('06-right')
      } else if (q.key) {
        const w = Object.keys(WORDS).find((k) => first(k).replace(/\s/g, '') === q.mean.replace(/\s/g, '')); if (!w) { check('打字题认得出', false, JSON.stringify(q)); break }
        if (w === 'ferry' && !got.near) { got.near = 1; await win.keyboard.type('fery'); await once('08-type'); await win.keyboard.press('Enter'); await s.sleep(80); await once('09-near') }
        await win.keyboard.type(w); if (got.near === 1) { got.near = 2; check('重打时第一个字母没丢', (await s.ev(() => document.querySelector('.vw-key').value)) === w) } await win.keyboard.press('Enter'); await s.sleep(80); await once('10-typed'); await win.keyboard.press('Enter')
      } else { if (await s.ev(() => !document.querySelector('.vw-opts') && !document.querySelector('.vw-key'))) await once('11-card'); await win.keyboard.press(' ') }
      await s.sleep(50)
    }
    check('背完一组到小结', await page('summary'), `${steps} 步`); await s.shot('12-summary')
    const cards = await s.ev(() => window.__ctx.storage.readText('cards.jsonl')); check('进度记下来了', new Set(cards.split('\n').filter((l) => /"id"/.test(l)).map((l) => JSON.parse(l).id)).size === 10)
    const disk = walk(home).find((f) => f.endsWith('cards.jsonl')); check('进度真的在盘上', disk && fs.readFileSync(disk, 'utf8') === cards, disk && path.relative(home, disk))
    check('状态写回表', await until(() => db().rows.filter((r) => r.cells['vocab-status'] === '在学' && r.cells['vocab-due']).length === 10)); check('别的列没动', db().rows.every((r) => WORDS[r.cells['vocab-word-en']] === r.cells['vocab-mean']))
    await act('home').click(); await page('home'); await s.sleep(500); check('学完左栏回来', Math.abs((await wide()) - w0) < 4, String(await wide())); await s.shot('13-home-after')

    // 重启
    await act('learn').click(); await page('learn'); await s.sleep(400); await win.reload({ waitUntil: 'domcontentloaded' }); await until(() => s.ev(() => !!window.__ctx?.app.vaultRoot()), 30000); await enter(); await page('home'); check('学到一半重启，左栏也还原', await until(async () => Math.abs((await wide()) - w0) < 4), String(await wide())); await s.sleep(300)
    const t = (await M.innerText()).replace(/\s+/g, ' '); check('重启后进度还在', /新学 ?河边的词 ?2/.test(t), t.slice(0, 120))

    // 用户在表里改状态
    await s.ev(([p]) => window.__ctx.databases.mutate(p, (d) => ({ ...d, rows: d.rows.map((r) => (r.cells['vocab-word-en'] === 'canal' ? { ...r, cells: { ...r.cells, 'vocab-status': '太简单' } } : r)) })), [path.relative(vault, dbFile())])
    check('表里改成太简单，进度跟着换', await until(async () => (await s.ev(() => window.__ctx.storage.readText('cards.jsonl'))).split('\n').some((l) => /"en:canal"/.test(l) && /"easy":true/.test(l))))

    // 其余各页
    await act('learn').click(); await page('learn'); await s.sleep(300); const o = await now(); await win.keyboard.press(' '); await s.sleep(80); await win.keyboard.press(' '); await s.sleep(200); await win.keyboard.press('i'); check('资料开在右边', await until(() => win.locator('.vw-info').count())); await s.sleep(500)
    const ed = win.locator('.vw-body .plugin-record-body [contenteditable="true"]').first(); check('笔记框挂上了，词不能在这里改', await until(() => ed.count()) && (await win.locator('.vw-body input:visible').count()) === 0); await ed.click(); await win.keyboard.type('note from the river'); await s.shot('14-info'); const note = () => s.ev(async (p) => { const b = JSON.parse(await window.__ctx.app.readFile(p)); const r = b.rows.find((x) => x.cells['vocab-word-en'] === document.querySelector('.vw-w').textContent); return window.__ctx.databases.readBody(p, r.id) }, path.relative(vault, dbFile())); check('笔记存进这条记录', await until(async () => /note from the river/.test(JSON.stringify(await note()))), JSON.stringify(await note()))
    await act('quit').click(); await page('home'); check('离开后资料关掉', await until(async () => !(await win.locator('.vw-info').count()))); await s.sleep(500); await s.shot('15-after-info')
    const nav = win.locator('.vw:not([data-page])').first(); await nav.locator('[data-a="modes"]').click(); await page('modes'); await s.shot('16-modes'); await nav.locator('[data-a="books"]').click(); await page('books')
    await M.locator('[data-open]').first().click(); await page('words'); await s.sleep(200); await s.shot('17-words'); check('词表画出来了', (await M.locator('.vw-wr').count()) === 12)
    const mean = M.locator('input[data-mean]').nth(1); await mean.click(); await mean.fill('n. 港湾'); await s.ev((p) => window.__ctx.databases.mutate(p, (d) => ({ ...d, rows: [...d.rows, { id: 'later', cells: { 'vocab-word-en': 'pier', 'vocab-mean': 'n. 栈桥' } }] })), path.relative(vault, dbFile())); await s.sleep(500)
    check('改释义时别处变了表，打的字还在', (await mean.inputValue()) === 'n. 港湾' && await s.ev(() => !!document.activeElement?.dataset?.mean)); await win.keyboard.press('Enter'); check('释义写进表，新行也画出来', await until(async () => db().rows.some((r) => r.cells['vocab-mean'] === 'n. 港湾') && (await M.locator('.vw-wr').count()) === 13))
    await M.locator('[data-wm]').first().click(); await s.sleep(250); await s.shot('18-wordmenu', { park: false }); await win.keyboard.press('Escape')
    await act('books').click(); await act('add').click(); await s.sleep(250); await s.shot('19-addmenu', { park: false }); await win.getByText('空白词书').last().click(); await s.sleep(300); await s.shot('20-blank'); await win.keyboard.press('Escape'); await s.sleep(200)
    await act('home').click(); await page('home'); for (const [k, n] of [['ink', '水墨'], ['none', '纯色']]) { await act('look').click(); await s.sleep(200); if (k === 'ink') await s.shot('21-lookmenu', { park: false }); await win.getByText(n, { exact: false }).last().click(); await s.sleep(300); await s.shot(`22-home-${k}`) }
    await act('look').click(); await s.sleep(200); await win.getByText('宣纸', { exact: false }).last().click(); await s.setTheme('dark'); await s.shot('23-home-dark'); await act('review').click().catch(() => {}); await act('learn').click(); await page('learn'); await s.sleep(600); await s.shot('24-learn-dark'); await win.keyboard.press(' '); await s.sleep(80); await win.keyboard.press(' '); await s.shot('25-card-dark'); await s.setTheme('light')
    // 手机宽度：把主视图收窄到 390
    await s.ev(() => { const v = document.querySelector('.vw[data-page]'); v.style.width = '390px'; v.style.height = '780px' }); await s.sleep(300); const clip = await M.boundingBox(); await s.shot('26-m-card', { clip }); await act('quit').click(); await page('home'); await s.sleep(500)
    const box = async () => ({ ...(await M.boundingBox()) }), over = () => s.ev(() => { const v = document.querySelector('.vw[data-page]'); return [...v.querySelectorAll('.vw-main *')].filter((e) => e.getBoundingClientRect().right > v.getBoundingClientRect().right + 1 && !e.closest('.vw-tw')).map((e) => e.className || e.tagName).slice(0, 4).join() })
    await s.shot('27-m-home', { clip: await box() }); check('手机宽度首页不溢出', !(await over()), await over()); await act('learn').click(); await page('learn'); await s.sleep(500); await s.shot('28-m-mean', { clip: await box() }); check('手机宽度答题不溢出', !(await over()), await over()); await act('quit').click(); await page('home')
    await s.ev(() => window.__ctx.openView('main')); await act('books').click().catch(() => nav.locator('[data-a="books"]').click()); await page('books'); await s.shot('29-m-books', { clip: await box() }); await M.locator('[data-open]').first().click(); await page('words'); await s.shot('30-m-words', { clip: await box() }); check('手机宽度词表不溢出', !(await over()), await over())
    // 英文
    await s.ev(() => localStorage.setItem('vocab.test.en', '1')); await win.reload({ waitUntil: 'domcontentloaded' }); await until(() => s.ev(() => !!window.__ctx?.app.vaultRoot()), 30000); await enter(); await page('home'); await s.sleep(400); await s.shot('31-en-home'); await nav.locator('[data-a="modes"]').click(); await page('modes'); await s.shot('32-en-modes')
    check('没有页面报错', !s.errors.length, s.errors.slice(0, 2).join(' '))
  } catch (e) { failed++; console.log('FAIL  中途停下 ', String(e.stack || e).slice(0, 900)); await s.shot('x-fail').catch(() => {}) } finally { await s.done(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(failed ? `\n${failed} 项没过` : '\n全过'); process.exitCode = failed ? 1 : 0 }
})()
