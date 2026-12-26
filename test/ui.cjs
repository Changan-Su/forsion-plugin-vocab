/**
 * 真窗口台架：隔离的 Forsion（临时 home + 临时智库）里装上真的 main.js，从导入一份 TXT 走到背完一组，再重启一次。
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs         主线：导入、背一组、重启、各页、暗色、手机宽度、英文
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs exam    考试词表，和只有一列单词的 TXT
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs more    另外几条路：粘贴、改列、指定已有的数据库、设置页、撤销
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs pics    配图：首页小卡、三步引导、词卡上的图、换一张、设置、关掉。图库和模型是假的，钥匙串和文件是真的
 *                                                                    VOCAB_PHOTOS=<一个放 .jpg 的文件夹> 时用那里的照片当搜到的图，不给就画色块
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs packs   词书包：打包、宿主检查、放进 Plugins/market-xxx/、加进来、背、并新词、从导入页选 zip
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs reload  开着「单词」时在设置里点「重新加载」：切走再回来，主视图和左栏都在；自己收起的左栏不弹出来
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
const PACKS = process.argv[2] === 'packs', RELOAD = process.argv[2] === 'reload', PICS = process.argv[2] === 'pics' || PACKS, KEY = '12345678-uitestuitestuitest'
const photos = PICS && process.env.VOCAB_PHOTOS ? fs.readdirSync(process.env.VOCAB_PHOTOS).filter((f) => /\.jpg$/.test(f)).sort().slice(0, 12).map((f) => fs.readFileSync(path.join(process.env.VOCAB_PHOTOS, f)).toString('base64')) : []
/** 假图库和假模型，塞在插件外面。window.__pics.real = true 时联网走真的。 */
const FAKE = `;{ const real = ctx, F = (window.__pics = { calls: [], asks: [], real: false, photos: ${JSON.stringify(photos)} }), enc = new TextEncoder(), pause = (n) => new Promise((r) => setTimeout(r, n))
  const res = (status, bytes, headers = {}) => ({ status, headers, url: '', bytes, text: () => new TextDecoder().decode(bytes), json: () => JSON.parse(new TextDecoder().decode(bytes)) })
  const draw = async (i) => { if (F.photos.length) return Uint8Array.from(atob(F.photos[i % F.photos.length]), (c) => c.charCodeAt(0)); const c = new OffscreenCanvas(320, 220), x = c.getContext('2d'); x.fillStyle = 'hsl(' + i * 47 + ' 45% 62%)'; x.fillRect(0, 0, 320, 220); x.fillStyle = '#fff'; x.font = '60px sans-serif'; x.fillText(String(i), 30, 120); return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer()) }
  const net = { request: async (url, init) => { F.calls.push(url); if (F.real) return real.net.request(url, init); await pause(60); const u = new URL(url)
    if (u.host === 'pixabay.com' && u.searchParams.get('key') !== '${KEY}') return res(400, enc.encode('[ERROR 400] Invalid or missing API key'))
    if (u.host === 'pixabay.com' && u.pathname === '/api/') return res(200, enc.encode(JSON.stringify({ hits: Array.from({ length: 9 }, (_, i) => ({ id: i, pageURL: 'https://pixabay.com/photos/' + i, tags: 'river, water', user: 'photographer' + i, webformatURL: 'https://pixabay.com/get/' + i, previewURL: 'https://cdn.pixabay.com/' + i })) })))
    if (u.pathname === '/v1/images/') return res(200, enc.encode(JSON.stringify({ results: Array.from({ length: 9 }, (_, i) => ({ id: i, title: u.searchParams.get('q') + ' ' + i, tags: [], creator: ['Ann Lee', 'Christine Johnstone', 'B. Keating'][i % 3], license: 'by-sa', license_version: '2.0', foreign_landing_url: 'https://example.org/' + i, thumbnail: 'https://api.openverse.org/v1/images/' + i + '/thumb/' })) })), { 'x-ratelimit-available-anon_search': '7' })
    const i = +(/\\d+/.exec(u.pathname.replace('/v1/', '/')) || [0])[0]; return i === 4 ? res(424, enc.encode('no')) : res(200, await draw(i)) } }
  const tangu = Object.create(real.tangu || {}, { complete: { value: async (r) => { F.asks.push(r); await pause(80); const d = JSON.parse(r.selection); return { text: r.prompt.includes('photo numbers') ? '[1]' : JSON.stringify(d.map((x) => ({ i: x.i, scene: 'boats near the ' + x.word }))) } } } })
  ctx = Object.create(ctx, { net: { value: net }, tangu: { value: tangu } }); window.__ctx = ctx; window.__real = real }
`
const BOOK = () => { const core = new Function(`${fs.readFileSync(path.join(REPO, 'main.js'), 'utf8').split('/* @@HOST */')[0]};return core`)(); return core.newTable({ name: '河边的词', lang: 'en', words: Object.entries(WORDS).map(([w, mean]) => ({ w, mean, pic: w === 'harbour' ? '图/harbour.png' : '', own: PACKS ? { 0: w < 'd' ? '第一课' : '第二课', 1: `记一笔 ${w}` } : undefined })), extra: PACKS ? [{ i: 0, name: '分组' }, { i: 1, name: '笔记' }] : [] }) }
const seed = (x) => {
  vault = x.vault; home = x.home
  if (PICS) { fs.mkdirSync(path.join(vault, 'Plugins/vocab/图'), { recursive: true }); fs.writeFileSync(path.join(vault, 'Plugins/vocab/河边的词.db'), JSON.stringify(BOOK(), null, 2)); fs.copyFileSync(path.join(REPO, 'src/assets/ink-tide.webp'), path.join(vault, 'Plugins/vocab/图/harbour.png')) }
  if (MORE) fs.writeFileSync(path.join(vault, '法语生词.db'), JSON.stringify(OWN, null, 2))
  const d = path.join(home, 'plugins/vocab'); fs.mkdirSync(d, { recursive: true })
  for (const f of ['manifest.json', 'icon.svg']) fs.copyFileSync(path.join(REPO, f), path.join(d, f))
  fs.cpSync(path.join(REPO, 'spaces'), path.join(d, 'spaces'), { recursive: true })
  fs.writeFileSync(path.join(d, 'main.js'), `window.__ctx = ctx;\nif (localStorage.getItem('vocab.test.en')) ctx = Object.create(ctx, { getLocale: { value: () => 'en' } });\n${PICS ? FAKE : ''}${fs.readFileSync(path.join(REPO, 'main.js'), 'utf8')}`)
}
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : [])
const dbFile = () => walk(vault).find((f) => /河边的词\.db$/.test(f)), db = () => JSON.parse(fs.readFileSync(dbFile(), 'utf8'))

async function packs(s, M, act, page, tmp) {
  const { win } = s, dlg = () => win.locator('.vwd').last(), btn = (n) => win.getByRole('button', { name: n, exact: true }).last(), body = async () => (await M.innerText()).replace(/\s+/g, ' '), bookFile = (n) => path.join(vault, 'Plugins/vocab', `${n}.db`), rows = (n) => JSON.parse(fs.readFileSync(bookFile(n), 'utf8')).rows
  const { hostCheck } = await import(path.join(REPO, 'test/content-addon.mjs')), C = await hostCheck()
  const make = async (name, col) => { await M.locator('.vw-bk', { hasText: '河边的词' }).first().locator('[data-bm]').click(); await s.sleep(200); await win.getByText('打成词书包').last().click(); await until(() => dlg().count()); if (name) await dlg().locator('input').fill(name); if (col) await dlg().locator('.vw-sw').first().click(); await s.sleep(200); if (col) await s.shot('81-pack-dialog'); const f = path.join(tmp, `${Date.now()}.zip`); await s.app.evaluate(({ BrowserWindow }, f) => { globalThis.__dl = ''; for (const w of BrowserWindow.getAllWindows()) w.webContents.session.once('will-download', (e, item) => { item.setSavePath(f); item.once('done', (_, how) => { globalThis.__dl = `${how}|${item.getFilename()}` }) }) }, f); await btn('打包').click(); let how = ''; await until(async () => (how = await s.app.evaluate(() => globalThis.__dl)), 15000); return { f, name: how.replace('completed|', '') } }
  const drop = async (zip, dir) => { const r = await C.readContentPackage(fs.readFileSync(zip)); check('宿主认成内容拓展', r.ok, r.ok ? r.files.map((x) => x.rel).join(' ') : JSON.stringify(r)); for (const x of r.files) { const at = path.join(vault, 'Plugins', dir, x.rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, x.bytes) } return r }
  await page('home'); await s.ev(() => window.__ctx.databases.mutate('Plugins/vocab/河边的词.db', (d) => ({ ...d, rows: d.rows.map((r) => (r.cells['vocab-word-en'] === 'canal' ? { ...r, cells: { ...r.cells, 'vocab-status': '已掌握', 'vocab-due': '2027-01-20', 'vocab-miss': 3 } } : r)) }))); await until(async () => rows('河边的词')[0].cells['vocab-status'])
  await act('books').click().catch(() => win.locator('.vw:not([data-page]) [data-a="books"]').first().click()); await page('books'); const one = await make('河边入门', true); check('打出 zip', one.name === '河边入门.zip', one.name)
  const got = await drop(one.f, 'market-7788'), raw = got.files.find((x) => /json$/.test(x.rel)).bytes.toString(); check('不带学习状态和没勾的列，带了勾上的列和自带的图', !/已掌握|2027-01-20|记一笔/.test(raw) && /第一课/.test(raw) && got.files.some((x) => /^img\//.test(x.rel)))
  check('词书页列出创意工坊来的词书', await until(async () => /创意工坊来的词书 ?河边入门/.test(await body()), 12000), (await body()).slice(-120)); await s.sleep(300); await s.shot('82-from-market'); await M.locator('[data-pack]').click(); check('加进来成了自己的一本', await until(() => fs.existsSync(bookFile('河边入门')) && rows('河边入门').length === 12)); check('已经加过的写明', await until(async () => /已经加过了/.test(await body()))); await s.sleep(300); await s.shot('83-added')
  // 退订：那个文件夹没了，自己的一本照样有图
  fs.rmSync(path.join(vault, 'Plugins/market-7788'), { recursive: true }); await M.locator('.vw-bk', { hasText: '河边入门' }).getByText('背这本').click(); await win.locator('.vw:not([data-page]) [data-open]', { hasText: '河边入门' }).click(); await page('home'); await act('learn').click(); await page('learn')
  let pic = ''; for (let i = 0; i < 6 && !pic; i++) { const w = await M.locator('.vw-w').innerText(), k = await s.ev((m) => [...document.querySelectorAll('.vw-opts button')].findIndex((o) => m.includes(o.querySelector('span').textContent.split('，')[0])), WORDS[w]); await win.keyboard.press(String(k + 1)); await s.sleep(80); await win.keyboard.press(' '); await until(() => M.locator('.vw-chead').count()); if (w === 'harbour') pic = await until(() => s.ev(() => { const im = document.querySelector('.vw[data-page] .vw-fig img'); return im && im.naturalWidth > 0 && im.src })); else await win.keyboard.press(' '); await s.sleep(80) }
  check('加进来的能背，图也在', /pics-/.test(decodeURIComponent(pic || '')), decodeURIComponent(pic || '').slice(-60)); await s.shot('84-learn'); await act('quit').click(); await page('home')
  // 作者加了两个词再打一次
  await s.ev(() => window.__ctx.databases.mutate('Plugins/vocab/河边的词.db', (d) => ({ ...d, rows: [...d.rows, { id: 'n1', cells: { 'vocab-word-en': 'weir', 'vocab-mean': 'n. 堰' } }, { id: 'n2', cells: { 'vocab-word-en': 'jetty', 'vocab-mean': 'n. 突堤' } }] }))); await until(() => rows('河边的词').length === 14); await win.locator('.vw:not([data-page]) [data-a="books"]').first().click(); await page('books'); await s.sleep(400)
  const two = await make('河边入门'), r2 = await drop(two.f, 'market-7788 (1.0.1)'); check('版本号往上走', r2.manifest.version === '1.0.1'); check('新版只说有几个新词', await until(async () => /有 2 个新词/.test(await body()), 12000), (await body()).slice(-90)); await M.locator('[data-pack]').click(); await until(() => dlg().count()); await s.sleep(200); await s.shot('85-news'); check('列的是新增的两个', /weir[\s\S]*jetty/.test(await dlg().innerText()) && !/canal/.test(await dlg().innerText())); check('没点之前不动', rows('河边入门').length === 12); await btn('并进来').click(); check('并进来排在最后', await until(() => rows('河边入门').length === 14 && rows('河边入门')[13].cells['vocab-word-en'] === 'jetty'))
  // 导入页直接选 zip
  await act('add').click(); await win.getByText('导入', { exact: true }).last().click(); await page('imp'); const [fc] = await Promise.all([win.waitForEvent('filechooser'), act('pickfile').click()]); await fc.setFiles([one.f]); check('导入页认得 zip，说明这本加过', await until(async () => /词书包 · 英语 · 12 个词/.test(await body()) && /这本已经加过/.test(await body())), (await body()).slice(0, 160)); await s.sleep(200); await s.shot('86-import-zip'); await M.locator('[data-k="name"]').fill('朋友给的'); await act('impsave').click(); check('存成另外一本', await until(() => fs.existsSync(bookFile('朋友给的')) && rows('朋友给的').length === 12));
  // 笔记库里有读不出来的词书包
  fs.writeFileSync(path.join(vault, '坏的.vocab.json'), '{"kind"'); fs.writeFileSync(path.join(vault, '新的.vocab.json'), '{"kind":"forsion-vocab-book","v":9}'); check('读不出来的词书包写明原因', await until(async () => { const b = await body(); return /坏的\.vocab\.json · 这不是 Forsion 的词书包/.test(b) && /新的\.vocab\.json · 这个词书包是更新版本/.test(b) }, 12000), (await body()).slice(-160)); await s.sleep(600); await s.ev(() => [...document.querySelectorAll('.vw[data-page] p')].find((p) => p.textContent.startsWith('坏的'))?.scrollIntoView({ block: 'center' })); await s.sleep(200); await s.shot('87-unread'); check('没有页面报错', !s.errors.length, s.errors.slice(0, 2).join(' '))
}
async function reload(s, page) {
  // 左栏那个位置露出来的是什么：nav 我们的左栏、empty 开着但不是它、closed 收起了、nomain 主视图也没了。收起的左栏还留在页面里，不能只数元素
  const { win } = s, left = () => s.ev(() => { const m = [...document.querySelectorAll('.vw[data-page]')].find((x) => x.getBoundingClientRect().width > 0); if (!m) return 'nomain'; if (m.getBoundingClientRect().left < 160) return 'closed'; return document.elementFromPoint(180, 120)?.closest('.vw:not([data-page])') ? 'nav' : 'empty' }), is = (v) => until(async () => (await left()) === v)
  const back = async () => { await s.ev(() => window.__ctx.app.openSpace('amadeus')); await until(async () => (await left()) === 'nomain'); await s.sleep(400); await win.locator('button[aria-label="单词"]').first().click(); await until(async () => (await left()) !== 'nomain'); await s.sleep(800) }
  let n = 0; const press = async () => { // 换上内容不同的 main.js（没变的话主窗口会跳过），再点 设置 → 插件 → 开发工具 → 重新加载
    fs.appendFileSync(path.join(home, 'plugins/vocab/main.js'), `\n// 第 ${++n} 次更新`); await s.ev(() => { window.__old = window.__ctx; window.__ctx.app.openSettings('amadeus-plugins/pl-forsion') }); let fl, dev
    if (!(await until(async () => { fl = s.app.windows().filter((w) => w.url().includes('window=floating')).pop(); dev = fl?.locator('[data-plugin-section="installed"] details', { hasText: '开发工具' }); return dev && (await dev.count()) }, 15000))) return false
    if (!(await dev.evaluate((d) => d.open))) await dev.locator('summary').click(); await dev.getByRole('button', { name: '重新加载', exact: true }).click(); const ok = await until(() => s.ev(() => window.__ctx !== window.__old), 15000); await s.sleep(1500); return ok
  }
  await page('home'); check('一开始左栏在', await is('nav'), await left()); check('设置里重新加载，插件换了一份', await press()); console.log(`      还没切走时：${await left()}`); await s.shot('90-reloaded')
  await back(); check('切走再回来，主视图和左栏都在', await is('nav'), await left()); await s.shot('91-back')
  await win.keyboard.press('Meta+/'); check('自己收起左栏', await is('closed'), await left()); await s.sleep(400); await back(); check('收起的，切走再回来不弹出来', (await left()) === 'closed', await left())
  check('收起时也能重新加载', await press()); await back(); check('重新加载后切回来，收起的还是收起', (await left()) === 'closed', await left()); await s.shot('92-collapsed')
  await win.keyboard.press('Meta+/'); check('自己展开，左栏回来', await is('nav'), await left()); await s.shot('93-expanded'); check('没有页面报错', !s.errors.length, s.errors.slice(0, 2).join(' '))
}
async function pics(s, M, act, page, tmp) {
  const { win } = s, dlg = () => win.locator('.vwd').last(), calls = () => s.ev(() => window.__pics.calls), set = () => s.ev(() => window.__ctx.loadData()), index = async () => ((await s.ev(() => window.__ctx.storage.readText('pics.jsonl'))) || '').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const btn = (n) => win.getByRole('button', { name: n, exact: true }).last(), src = () => s.ev(() => document.querySelector('.vw[data-page] .vw-fig img')?.src || ''), shown = () => s.ev(() => { const i = document.querySelector('.vw[data-page] .vw-fig img'); return !!i && i.complete && i.naturalWidth > 0 })
  const right = async () => { const w = await M.locator('.vw-w').innerText(), i = await s.ev((m) => [...document.querySelectorAll('.vw-opts button')].findIndex((o) => m.includes(o.querySelector('span').textContent.split('，')[0])), WORDS[w]); await win.keyboard.press(String(i + 1)); await s.sleep(80); await win.keyboard.press(' '); await until(() => M.locator('.vw-chead').count()); return w }
  await page('home'); check('首页小卡出来了，还没联网', (await M.locator('.vw-ask').count()) === 1 && !(await calls()).length); await s.sleep(400); await s.shot('60-ask')
  await act('yespics').click(); await until(() => dlg().count()); await s.sleep(300); await s.shot('61-guide1'); check('点开启就已经开着', (await set()).pics === true); await btn('去拿 key').click(); await s.sleep(250)
  await dlg().locator('input').fill('12345678-wrongwrongwrong'); await btn('检查并保存').click(); check('key 不对当场说', await until(async () => /不认这个 key/.test(await dlg().innerText())), (await dlg().innerText()).slice(-40)); await s.shot('62-guide2'); await btn('跳过').click()
  check('当场搜到一张', await until(() => dlg().locator('.vw-fig img').count())); await s.sleep(400); await s.shot('63-guide3'); check('发出去的只有画面', (await calls()).filter((u) => /q=/.test(u) && /openverse/.test(u)).every((u) => /q=boats%20near%20the%20[a-z]+&/.test(u)), (await calls()).find((u) => /openverse/.test(u))); await btn('完成').click(); check('小卡不再出现', await until(async () => !(await M.locator('.vw-ask').count())))
  await act('learn').click(); await page('learn'); check('答题时没有图', !(await src())); const w1 = await right(); check('词卡上看到图', await until(shown), w1); await s.sleep(300); await s.shot('64-card-pic'); check('来源、许可、作者都在', /Openverse · CC BY-SA 2.0 · /.test(await M.locator('figcaption').innerText()), await M.locator('figcaption').innerText())
  const a = await src(); await M.locator('.vw-fig').hover(); await act('swap').click(); await until(async () => (await dlg().locator('.vw-cand button:not(:disabled)').count()) === 8); await s.sleep(200); await s.shot('65-swap'); check('下载不下来的候选不显示', (await dlg().locator('.vw-cand .one').count()) === 8); await dlg().locator('.vw-cand button').nth(5).click(); check('换了一张', await until(async () => !(await dlg().count()) && (await src()) !== a && (await shown())))
  await M.locator('.vw-fig').hover(); await act('swap').click(); await until(() => dlg().count()); const own = path.join(tmp, '我的.png'); fs.copyFileSync(path.join(REPO, 'src/assets/paper-light.webp'), own); const [fc] = await Promise.all([win.waitForEvent('filechooser'), btn('用我的图').click()]); await fc.setFiles([own]); check('用了自己的图', await until(async () => /你自己的图/.test(await M.locator('figcaption').innerText()) && (await shown())))
  await win.keyboard.press('i'); await s.sleep(500); await s.shot('66-own-info'); await win.keyboard.press('i'); check('再按一次 I 关上资料', await until(async () => !(await win.locator('.vw-info').count()), 2500), await s.ev(() => { const a = document.activeElement; return `焦点在 ${a?.tagName} ${a?.className} ${a?.closest('.vw')?.className || '不在单词里'}` })); if (await win.locator('.vw-info').count()) await act('info').click()
  for (let i = 0; i < 6 && (await M.locator('.vw-w').innerText()) !== 'harbour'; i++) { await win.keyboard.press(' '); await until(() => M.locator('.vw-opts button').count()); await right() } check('词书自带的图优先', await until(async () => /词书里的图/.test(await M.locator('figcaption').innerText()) && (await shown()))); await act('swap').click(); await until(() => dlg().count()); await btn('不要图').click(); check('不要图就不留空位', await until(async () => !(await M.locator('.vw-fig').count()))); await s.setTheme('dark'); await win.keyboard.press(' '); await until(() => M.locator('.vw-opts button').count()); await right(); await until(shown); await s.shot('67-card-dark'); await s.setTheme('light')
  await s.ev(() => { const v = document.querySelector('.vw[data-page]'); v.style.width = '390px'; v.style.height = '780px' }); await s.sleep(400); await s.shot('68-m-card', { clip: await M.boundingBox() }); await s.ev(() => { const v = document.querySelector('.vw[data-page]'); v.style.width = v.style.height = '' }); await act('quit').click(); await page('home')
  // 设置（另一个窗口）
  await s.ev(() => window.__ctx.app.openSettings('fplugin:vocab')); let fl; check('设置里有配图', await until(async () => { fl = s.app.windows().filter((w) => w.url().includes('window=floating')).pop(); return fl && (await fl.getByText('没有图的词，联网搜一张').count()) }, 15000)); await fl.evaluate(() => { window.confirm = (m) => { window.__asked = m; return true } }); const F = async () => (await fl.locator('body').innerText()).replace(/\s+/g, ' '); await fl.getByText('没有图的词，联网搜一张').scrollIntoViewIfNeeded()
  check('没填 key 照实写', await until(async () => /没填。可以先用/.test(await F()))); check('写着占多大', /[1-9]\d* 张，\d/.test(await F()), (await F()).match(/搜来的图.{0,40}/)?.[0]); await s.sleep(300); await fl.screenshot({ path: path.join(REPO, '.raw/69-settings.png') })
  await fl.locator('input[type=password]').fill(KEY); await fl.getByRole('button', { name: '检查并保存' }).click(); check('key 试过才存，存进钥匙串', await until(async () => /已保存，能用/.test(await F())) && (await s.ev(() => window.__ctx.secrets.get('pixabay-key'))) === KEY); await fl.screenshot({ path: path.join(REPO, '.raw/70-settings-key.png') })
  await fl.getByRole('button', { name: '清掉' }).click(); check('清掉之前先问', /你自己放的图不动/.test(await fl.evaluate(() => window.__asked)), await fl.evaluate(() => window.__asked)); const left = async () => s.ev(async () => ({ net: (await window.__ctx.storage.list('pics/net')).length, own: (await window.__ctx.storage.list('pics/own')).length })); check('清掉只清搜来的', await until(async () => { const x = await left(); return x.net === 0 && x.own === 1 }), JSON.stringify(await left()))
  await s.ev(() => { window.__pics.calls.length = 0 }); await act('learn').click(); await page('learn'); check('有 key 走 Pixabay', await until(async () => (await calls()).some((u) => /pixabay\.com\/api/.test(u))) && !(await calls()).some((u) => /openverse/.test(u))); await act('quit').click(); await page('home')
  await fl.getByRole('button', { name: '删掉 key' }).click(); check('key 能删', await until(async () => (await s.ev(() => window.__ctx.secrets.get('pixabay-key'))) === null))
  const sw = fl.locator('[role=switch]').last(); await sw.click(); check('在设置里关掉，主窗口跟着关', await until(async () => (await set()).pics === false)); await s.sleep(300); await s.ev(() => { window.__pics.calls.length = window.__pics.asks.length = 0 }); await act('learn').click(); await page('learn'); await right(); await s.sleep(500); check('关着：一次请求都不发', !(await calls()).length && !(await s.ev(() => window.__pics.asks.length))); await act('quit').click(); await page('home')
  // 真的联网一次：宿主放行这几个域名，回应头读得到
  const real = await s.ev(async () => { const f = async (u) => { try { const r = await window.__real.net.request(u); return [r.status, r.bytes.length, r.headers['x-ratelimit-limit-anon_search'] || '', r.headers['content-type'] || ''] } catch (e) { return [e.code] } }; return { search: await f('https://api.openverse.org/v1/images/?q=boat&page_size=1'), img: await f('https://cdn.pixabay.com/photo/2015/04/23/22/00/tree-736885_640.jpg'), key: await f('https://pixabay.com/api/?key=12345678-notarealkey&q=flower'), other: await f('https://example.com/') } })
  check('宿主放行清单里的域名，别的不放', [200, 429].includes(real.search[0]) && real.search[2] === '10/day' && real.img[0] === 200 && real.key[0] === 400 && real.other[0] === 'net_domain_not_declared', JSON.stringify(real))
  await s.ev(() => { localStorage.setItem('vocab.test.en', '1') }); await win.reload({ waitUntil: 'domcontentloaded' }); await until(() => s.ev(() => !!window.__ctx?.app.vaultRoot()), 30000); await win.locator('button[aria-label="单词"]').first().click(); await page('home'); await s.ev(async () => { const d = await window.__ctx.loadData(); await window.__ctx.saveData({ ...d, pics: null }); new BroadcastChannel('forsion-vocab').postMessage('set') }); await until(() => M.locator('.vw-ask').count()); await s.sleep(300); await s.shot('72-en-ask'); await act('yespics').click(); await s.sleep(300); await btn('Get a key').click(); await s.sleep(300); await s.shot('73-en-guide2'); await btn('Skip').click(); await until(() => dlg().locator('.vw-fig img').count()); await s.sleep(300); await s.shot('74-en-guide3')
  check('没有页面报错', !s.errors.length, s.errors.slice(0, 2).join(' '))
}

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vocab-files-')), txt = path.join(tmp, '河边的词.txt')
  fs.writeFileSync(txt, `${Object.entries(WORDS).map(([w, m]) => `${w} ${m}`).join('\n')}\nFerry 渡船\n`)
  const s = await open({ dir: REPO, tag: 'vocab', space: 'amadeus', beforeLaunch: seed, settle: 900 })
  const { win } = s, M = win.locator('.vw[data-page]'), act = (a) => M.locator(`[data-a="${a}"]`).first(), wide = () => s.ev(() => document.querySelector('.vw[data-page]').clientWidth)
  const page = (p) => until(() => s.ev((x) => document.querySelector('.vw[data-page]')?.dataset.page === x, p)), enter = async () => { await win.locator('button[aria-label="单词"]').first().click(); await until(() => M.count()) }
  win.setDefaultTimeout(6000)
  try {
    check('智库恢复', await until(() => s.ev(() => !!window.__ctx?.app.vaultRoot()), 30000)); await enter()
    if (PACKS) return await packs(s, M, act, page, tmp)
    if (RELOAD) return await reload(s, page)
    if (PICS) return await pics(s, M, act, page, tmp)
    await s.ev(() => { const y = speechSynthesis, o = y.speak.bind(y); window.__said = []; window.__how = []; Object.defineProperty(y, 'speak', { configurable: true, value: (u) => { u.volume = 0; const i = window.__said.push(u.text) - 1; u.addEventListener('end', () => { window.__how[i] = 'end' }); u.addEventListener('error', (e) => { window.__how[i] = e.error }); return o(u) } }) })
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
    // 自动朗读：把真的出声调成音量 0，记下读了什么
    const said = () => s.ev(() => window.__said.length), pressed = () => s.ev(() => document.querySelector('.vw [data-a=auto]').getAttribute('aria-pressed'))
    const flip = async () => { await s.ev(() => document.querySelector('.vw [data-a=auto]').click()); await s.sleep(90) }
    for (; steps < 160; steps++) {
      const q = await now(); if (q.page !== 'learn') break
      if (q.asked) {
        const audio = q.big; await once(audio ? '07-audio' : '05-mean')
        if (!audio && !got.auto) {
          got.auto = 1; check('出题就读一遍', (await s.ev(() => window.__said.join())) === q.w, q.w); await until(() => s.ev(() => window.__how[0]), 6000); check('左栏收起时没把它掐断，念完了', (await s.ev(() => window.__how[0])) === 'end', String(await s.ev(() => window.__how[0]))); await flip(); check('顶上的开关能关', (await pressed()) === 'false'); await s.shot('05-auto-off')
          const n = await said(); await flip(); check('再打开，当场读一遍', (await pressed()) === 'true' && (await said()) === n + 1); check('还停在这一题', (await now()).w === q.w)
        }
        const word = q.w || null, right = word ? q.opts.findIndex((o) => { const f = /^(\S+) (.*)$/.exec(WORDS[word]); return o.startsWith(f[1]) && f[2].startsWith(o.slice(f[1].length + 1).split('；')[0]) }) : await s.ev(() => 0)
        if (audio) { await win.keyboard.press('h'); await s.sleep(60); const c = await s.ev(() => document.querySelector('.vw-hintline').textContent[0]); const i = q.opts.findIndex((o) => Object.keys(WORDS).some((k) => k[0] === c && o === first(k).split('；')[0])); await win.keyboard.press(String(i + 1)) }
        else if (word === 'harbour' && !wrong) { wrong = 1; await win.keyboard.press(String(((right + 1) % 4) + 1)); await s.sleep(80); await once('06-wrong') } else await win.keyboard.press(String(right + 1))
        await s.sleep(70); if (!audio) await once('06-right')
      } else if (q.key) {
        if (!got.quiet) { got.quiet = 1; const n = await said(); await s.sleep(250); check('打单词时不先读出来', (await said()) === n && (await s.ev(() => window.__said.at(-1))) !== undefined) }
        const w = Object.keys(WORDS).find((k) => first(k).replace(/\s/g, '') === q.mean.replace(/\s/g, '')); if (!w) { check('打字题认得出', false, JSON.stringify(q)); break }
        if (w === 'ferry' && !got.near) { got.near = 1; await win.keyboard.type('fery'); await once('08-type'); await win.keyboard.press('Enter'); await s.sleep(80); await once('09-near') }
        await win.keyboard.type(w); if (got.near === 1) { got.near = 2; check('重打时第一个字母没丢', (await s.ev(() => document.querySelector('.vw-key').value)) === w) } await win.keyboard.press('Enter'); await s.sleep(80); await once('10-typed'); await win.keyboard.press('Enter')
      } else if (!got.slide && q.opts && !q.big && q.w) { // 答完了、还没进词卡：按下去，逐帧看单词是不是由宿主的 slideFrom 滑过去的
        got.slide = 1; await s.sleep(300)
        await s.ev(() => { const f = (window.__slide = []), end = performance.now() + 600, tick = () => { const n = document.querySelector('.vw-w'); if (n) f.push([n.getBoundingClientRect().top, n.getAnimations().some((x) => !x.animationName && !(x instanceof CSSTransition))]); if (performance.now() < end) requestAnimationFrame(tick) }; tick() })
        await win.keyboard.press(' '); await s.sleep(750); const f = await s.ev(() => window.__slide), y0 = f[0][0], y1 = f.at(-1)[0], mid = f.filter(([y, on]) => on && Math.min(Math.abs(y - y0), Math.abs(y - y1)) > 0.5).length
        check('进词卡：单词由 Forsion 滑过去，中间看得到', Math.abs(y0 - y1) > 5 && mid >= 3 && !f.at(-1)[1], `${y0.toFixed(0)} → ${y1.toFixed(0)}，路上 ${mid} 帧`)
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
