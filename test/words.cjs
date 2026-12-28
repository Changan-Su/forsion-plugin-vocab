#!/usr/bin/env node
/**
 * 单词模式的真窗口测试：真 Electron、真引擎、装上真插件，隔离的家目录和智库。
 *   GENESIS_DESKTOP=<已构建的 Genesis 检出>/desktop node test/words.cjs          假模型，按固定的几步走
 *   … node test/words.cjs --en                                                    英文界面，只拍图
 *   … node test/words.cjs --stale                                                 只查插件更新以后那一段
 *   … node test/words.cjs --live                                                  真模型 codex/gpt-6-luna，只走出词、改词、问一个词（会用订阅额度）
 *   PLUGIN_DIR=market-<uuid> … node test/words.cjs                                按商店装的文件夹名装，查身份和数据文件夹跟着换以后还能用（test/ui.cjs 也认）
 * 检出里要先构建好 desktop 和 tangu-agent。宿主还不能锁定模式时（ctx.tangu.chatModeLock 没有），自动改测「去 Tangu 里开一条」那条路。
 * 截图写进 .raw/words/。要占 GUI 锁，在 Forsion 仓里用 .claude/skills/forsion-demo/scripts/locked-run.cjs 跑。
 */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http')
const REPO = path.join(__dirname, '..'), DESK = path.resolve(process.env.GENESIS_DESKTOP || path.join(REPO, '../../Forsion-Genesis/desktop')), LIVE = process.argv.includes('--live'), EN = process.argv.includes('--en'), STALE = process.argv.includes('--stale')
const electron = require(path.join(DESK, 'scripts/lib/launch-electron.cjs')), { skipOnboarding } = require(path.join(DESK, 'scripts/lib/skip-onboarding.cjs')), { enterSpace } = require(path.join(DESK, 'scripts/lib/uiux-electron.cjs'))
const SHOTS = path.join(REPO, `.raw/words${LIVE ? '-live' : EN ? '-en' : STALE ? '-stale' : ''}${process.env.TAG ? `-${process.env.TAG}` : ''}`), PROVIDER = 'stubwords', MODEL = 'chat-model', sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 10000, every = 100) { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(every) } }
let failed = 0; const check = (n, ok, d = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d === '' ? '' : `  | ${String(d).replace(/\s+/g, ' ').slice(0, 900)}`}`) }

// ── 假模型：看最后一句用户的话走 ──
const W = 'leverage,利用 conventional,传统的 robust,稳健的 objective,目标函数 inference,推理 propagate,传播 converge,收敛 diverge,发散 collapse,坍缩 scale,缩放 calibrate,校准 aggregate,聚合 pool,池化 mask,遮盖 attention,注意力 head,注意力头 backbone,主干网络 downstream,下游的 upstream,上游的 marginal,微小的'.split(' ').map((x) => x.split(','))
const wordRow = ([w, m]) => [w, 'aɪ', 'n.', m, `The method relies on ${w} during training.`], SAY = { make: '读机器学习论文常见的词，20 个', more: '前两个去掉，再补两个，都要动词', ask: 'derelict 和 abandoned 有什么区别？', fr: '去巴黎用得上的词，3 个' }, asked = []
const call = (name, args) => ({ name, args })
function step(said, n) {
  if (said.includes(SAY.make)) return n < 2 ? call('word_list', { ...(n ? {} : { name: '论文易漏词', language: 'en' }), add: W.slice(n * 10, n * 10 + 10).map(wordRow) }) : { text: '出了 20 个，都按论文里的意思写。' }
  if (said.includes(SAY.more)) return n < 1 ? call('word_list', { remove: ['leverage', 'conventional'], add: [['mitigate', 'm', 'v.', '减轻', 'We mitigate the issue.'], ['yield', 'j', 'v.', '产生', 'It yields good results.'], ['scale', 's', 'v.', '缩放', '']] }) : { text: '去掉了两个，补了 mitigate 和 yield。' }
  if (said.includes(SAY.ask)) return n < 1 ? call('word_card', { word: 'derelict', language: 'en', reading: 'ˈdɛrəlɪkt', part_of_speech: 'adj.', meaning: '荒废的；破败的', example: 'The warehouses along the quay stood derelict.' }) : { text: 'derelict 说的是没人管、已经破败，abandoned 只说被丢下了。' }
  if (said.includes(SAY.fr)) return n < 1 ? call('word_list', { name: '巴黎一周', language: 'fr', add: [['le billet', 'bijɛ', 'n.', '票', 'Je voudrais un billet.'], ["l'addition", 'adisjɔ̃', 'n.', '账单', "L'addition, s'il vous plaît."], ['réserver', 'ʁezɛʁve', 'v.', '预订', 'Je voudrais réserver une table.']] }) : { text: '三个都在词单里。' }
  return { text: '好。' }
}
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text || '').join('\n') : '')
const model = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d }); req.on('end', async () => {
    const json = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
    if (/\/models$/.test(req.url)) return json({ object: 'list', data: [{ id: MODEL, object: 'model' }] })
    if (!/\/chat\/completions$/.test(req.url)) return json({ error: { message: 'no route' } }, 404)
    const body = JSON.parse(raw || '{}'), ms = body.messages || [], at = ms.findLastIndex((m) => m.role === 'user' && Object.values(SAY).some((s) => textOf(m.content).includes(s))), said = at < 0 ? '' : textOf(ms[at].content), n = at < 0 ? 0 : ms.slice(at + 1).filter((m) => m.role === 'tool').length
    if (body.tools?.length) asked.push({ said, all: JSON.stringify(ms), tools: body.tools.map((t) => t.function?.name) })
    const s = body.tools?.length && at >= 0 ? step(said, n) : { text: '好。' }; if (s.name) await sleep(900) // 让「正在出」那一下看得见
    const base = { id: 'chatcmpl_stub', created: 1, model: MODEL }, usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, tool_calls = s.name && [{ index: 0, id: `call_${Math.random().toString(36).slice(2, 10)}`, type: 'function', function: { name: s.name, arguments: JSON.stringify(s.args) } }], finish = s.name ? 'tool_calls' : 'stop'
    if (!body.stream) return json({ ...base, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: s.text || null, ...(tool_calls ? { tool_calls } : {}) }, finish_reason: finish }], usage })
    res.writeHead(200, { 'content-type': 'text/event-stream' }); const chunk = (delta, f = null, x = {}) => res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: f }], ...x })}\n\n`)
    chunk({ role: 'assistant', content: s.text || '', ...(tool_calls ? { tool_calls } : {}) }); chunk({}, finish, { usage }); res.end('data: [DONE]\n\n')
  })
})

// ── 应用 ──
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'forsion-words-')), userData = path.join(home, 'userdata'), ws = path.join(home, 'workspace'), vault = path.join(home, 'vault'), DIR = process.env.PLUGIN_DIR || 'vocab', PLUG = path.join(home, 'plugins', DIR), DATA = path.join(home, 'tangu/plugin-data', DIR), auth = path.join(home, 'provider-auth.json')
function prepare() {
  for (const d of [`${userData}-dev`, ws, vault, PLUG]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(vault, 'welcome.md'), '# words\n'); fs.writeFileSync(path.join(`${userData}-dev`, 'amadeus-config.dev.json'), JSON.stringify({ lastVault: vault, localVault: vault }))
  fs.writeFileSync(path.join(`${userData}-dev`, 'tangu-desktop-config.json'), JSON.stringify({ mode: 'managed', sandbox: 'none', browserEnabled: false, unitHostEnabled: false, defaultWorkspaceDir: ws, modelId: LIVE ? 'codex/gpt-6-luna' : `${PROVIDER}/${MODEL}` }))
  for (const f of ['manifest.json', 'icon.svg', 'spaces', 'tangu-plugins']) fs.cpSync(path.join(REPO, f), path.join(PLUG, f), { recursive: true })
  fs.writeFileSync(path.join(PLUG, 'main.js'), `window.__ctx = ctx;\n${fs.readFileSync(path.join(REPO, 'main.js'), 'utf8')}`)
  if (LIVE) fs.symlinkSync(path.join(os.homedir(), '.forsion-dev/provider-auth.json'), auth)
}
/** 一张摆了三张小组件的仪表盘；文件由宿主自己的代码生成。 */
function board() {
  const gen = path.join(home, 'gen.ts'), sh = path.join(DESK, 'shared/amadeus'), at = (n) => JSON.stringify(path.join(sh, n)); fs.mkdirSync(path.join(vault, 'Dashboards'), { recursive: true })
  fs.writeFileSync(gen, `import { writeFileSync } from 'node:fs'
import { addWidgetToBoard } from ${at('widgetBoard')}
import { componentKey } from ${at('componentRef')}
import { compileDashboardRecipe } from ${at('dashboardRecipe')}
const f = compileDashboardRecipe({ cards: [{ kind: 'view', id: 'welcome', type: 'home-welcome', w: 12, h: 2 }] } as any, { pageId: undefined } as any) as any; if (!f.ok) throw new Error(f.error); let text = f.text
for (const id of ['today', 'daily', 'books']) { const r = addWidgetToBoard(text, 'x.dashboard.md', '单词', { id: componentKey('${DIR}', id, {})! }) as any; if (!r.ok) throw new Error(r.error); text = r.text }
writeFileSync(process.argv[2], text)`)
  require('child_process').execFileSync(process.execPath, [path.join(DESK, 'node_modules/vite-node/vite-node.mjs'), gen, path.join(vault, BOARD)], { cwd: DESK, stdio: 'inherit' })
}
const BOARD = 'Dashboards/单词.dashboard.md'
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []), books = () => walk(vault).filter((f) => f.endsWith('.db')), bookAt = (n) => { const f = books().find((x) => path.basename(x) === `${n}.db`); return f && JSON.parse(fs.readFileSync(f, 'utf8')) }
const isList = (f) => f.includes(`plugin-data/${DIR}/lists/`) && f.endsWith('.json'), dataAt = () => walk(home).find((f) => isList(f)), listFiles = () => walk(home).filter((f) => isList(f)).map((f) => ({ id: path.basename(f, '.json'), ...JSON.parse(fs.readFileSync(f, 'utf8')) }))

async function main() {
  fs.rmSync(SHOTS, { recursive: true, force: true }); fs.mkdirSync(SHOTS, { recursive: true }); await new Promise((r) => model.listen(0, '127.0.0.1', r)); prepare()
  const env = { ...process.env, TANGU_HOME: home, TANGU_BROWSER_CDP: 'off', TANGU_HARNESS_QUIET: '1', ...(LIVE ? {} : { TANGU_PROVIDER_ID: PROVIDER, TANGU_PROVIDER_BASE_URL: `http://127.0.0.1:${model.address().port}/v1`, TANGU_PROVIDER_API_KEY: 'stub-not-a-real-key', TANGU_PROVIDER_MODELS: MODEL }) }, errors = []; delete env.TANGU_BACKEND_URL; delete env.TANGU_PLUGIN_MODES
  let app, win
  const ev = (f, a) => win.evaluate(f, a), $ = (s) => win.locator(s).filter({ visible: true }), shot = async (n, park = true) => { if (park) await win.mouse.move(760, 5); await sleep(350); await win.screenshot({ path: path.join(SHOTS, `${n}.png`) }) }
  const start = async () => {
    app = await electron.launch({ args: [`--user-data-dir=${userData}`, '--use-mock-keychain', `--lang=${EN ? 'en-US' : 'zh-CN'}`, DESK], cwd: DESK, env, timeout: 60000 }); win = await app.firstWindow({ timeout: 60000 }); win.setDefaultTimeout(12000)
    win.on('pageerror', (e) => errors.push(`${e?.message || e} @ ${(e?.stack || '').split('\n').slice(1, 6).map((l) => l.trim().replace(/^at /, '').replace(/\(.*[/](.*)\)/, '($1)')).join(' < ')}`.slice(0, 600))); win.on('console', (m) => { if (m.type() === 'error' && /vocab|mountChat/i.test(m.text())) errors.push(m.text().slice(0, 200)) })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1512, 950)).catch(() => {}); await win.waitForSelector('#root', { timeout: 40000 }); await skipOnboarding(win, 15000).catch(() => {}); await ready()
    if (!await until(async () => (await ev(() => window.tangu.backendStatus())).state === 'ready', 120000, 250)) throw new Error('引擎没有就绪')
    if (!await until(() => ev(() => !!window.__ctx?.app.vaultRoot()), 30000)) throw new Error('插件没起来')
  }
  const ready = async () => { await win.waitForSelector('.rb', { timeout: 45000 }); await win.locator('#tangu-splash').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {}) }
  const M = () => $('.vw[data-page]'), act = (a) => M().locator(`[data-a="${a}"]`), page = (p) => until(() => ev((q) => document.querySelector('.vw[data-page]')?.dataset.page === q, p)), openVocab = async () => { await ev(() => window.__ctx.app.openSpace('vocab')); await until(() => M().count()) }
  const chat = (s) => $(`.vw-dockchat ${s}`), send = async (ta, text) => { await ta.fill(text); await ta.press('Enter') }, settled = (ms = 60000) => until(async () => !(await $('.vw-wlf').first().innerText()).includes('正在出'), ms)
  const rows = (s) => $(`${s} .vw-wl:not([data-out])`), words = async (s) => (await rows(s).locator('.w b').allInnerTexts())
  try {
    await start(); const lock = await ev(() => window.__ctx.tangu.chatModeLock === true); console.log(`宿主${lock ? '能' : '还不能'}锁定模式`)
    check('引擎登记了单词模式', await until(async () => (await ev(() => window.__ctx.tangu.request('vocab', '/list/none')))?.list === null, 30000))

    if (EN) { // 英文界面只看样子：空页、菜单、对话和词单、三张小组件
      await openVocab(); await until(async () => (await M().innerText()).includes('AI')); await shot('01-empty'); await $('.vw [data-a="add"]').first().click(); await sleep(300); await shot('02-addmenu', false); await win.getByText('Have AI make one', { exact: true }).last().click(); await page('make'); const ta = chat('textarea').last(); await ta.waitFor({ timeout: 40000 }); await shot('03-ask'); await send(ta, SAY.make)
      check('英文界面出词单', await until(async () => (await rows('.vw-mk').count()) === 20 && !(await $('.vw-wlf').innerText()).includes('…'), 90000), await $('.vw-wlf').innerText()); await sleep(1500); await shot('05-list'); await $('.vw-mk [data-wl="save"]').click(); await until(() => books().length); await send(ta, SAY.ask); await until(() => chat('.c-one').count(), 40000); await sleep(1500); await shot('07-card'); const all = await ev(() => [...document.querySelectorAll('.vw, .vwc')].map((n) => n.innerText).join('\n').replace(/[^\n]*[\u4e00-\u9fff][^\n]*/g, (x) => `〔${x}〕`)); console.log('界面里的中文：', [...new Set(all.match(/〔[^〕]*〕/g) || [])].join(' ').slice(0, 400)); return
    }
    if (STALE) { await openVocab(); await $('.vw [data-a="add"]').first().click(); await win.getByText('让 AI 出一本', { exact: true }).last().click(); await page('make'); const ta = chat('textarea').last(); await ta.waitFor({ timeout: 40000 }); await send(ta, SAY.fr); await until(async () => (await rows('.vw-mk').count()) === 3, 60000); await settled(); await $('.vw-mk [data-wl="save"]').click(); await until(() => books().length) }
    if (lock && !STALE) {
      await openVocab(); check('没有词书时提到可以让 AI 出', await until(async () => (await M().innerText()).includes('让 AI 出一本'))); await shot('01-empty')
      await $('.vw [data-a="add"]').first().click(); await sleep(300); await shot('02-addmenu', false); await win.getByText('让 AI 出一本', { exact: true }).last().click()
      check('打开「让 AI 出一本」，一本词书都没有也能用', await page('make')); const ta = chat('textarea').last(); await ta.waitFor({ timeout: 40000 })
      const pill = chat('[data-mode-fixed]'); check('模式固定成「单词」，点了没有菜单', await until(() => pill.count()) && (await pill.innerText()).trim() === '单词' && !(await chat('button.mode-pill-btn').count()), await chat('.t2c-row').innerText().catch(() => ''))
      await pill.click(); await sleep(200); check('点模式名什么都不弹', !(await $('.composer-menu').count())); check('输入框里有提示', /想背什么/.test(await ta.getAttribute('placeholder') || '')); check('还没有词时只有对话', !(await $('.vw-mk').count())); await shot('03-ask')
      await send(ta, SAY.make); check('第一批词到了就出词单，写着正在出', await until(async () => (await rows('.vw-mk').count()) >= 5 && (await $('.vw-wlf').innerText()).includes('正在出'), 90000)); await shot('04-busy'); await settled(180000)
      if (LIVE) { await shot('05-live-list'); const a = await words('.vw-mk'); check('真模型出够 20 个', a.length === 20, a.join(' ')); await send(ta, SAY.more); await sleep(1500); await settled(120000); const b = await words('.vw-mk'); check('去掉前两个，补两个', !b.includes(a[0]) && !b.includes(a[1]) && b.length === 20, b.join(' ')); await send(ta, SAY.ask); check('问一个词出词卡', await until(() => chat('.c-one').count(), 90000)); await sleep(2500); await shot('06-live-card'); return }
      check('正看着这条对话，不再弹「已完成」', !(await win.getByText(/已完成$/).count())); check('二十个都在，对话和词单并排', (await rows('.vw-mk').count()) === 20 && (await $('.vw-wlf').innerText()).includes('已选 20 个')); const g = await ev(() => { const a = document.querySelector('.vw-dockchat').getBoundingClientRect(), b = document.querySelector('.vw-mk').getBoundingClientRect(); return [a.right <= b.left, Math.round(a.width), Math.round(b.width)] }); check('两边不重叠', g[0], g.join()); check('词单卡没有写着「已删除」', !(await $('[data-widget-deleted]').count())); await shot('05-list')
      const face = asked.find((x) => x.said.includes(SAY.make)); check('给模型的是这个模式的规矩，只有声明过的工具', face?.all.includes('You help the user choose words to learn') && ['word_list', 'word_card', 'read_document'].every((n) => face.tools.includes(n)) && !face.tools.some((n) => /write|edit|bash|shell|fetch|start_session/.test(n)), face?.tools.join(' '))
      check('英语音标用词典的，不用模型写的', !(await rows('.vw-mk').first().innerText()).includes('aɪ/'), await rows('.vw-mk').first().innerText())
      const el = await rows('.vw-mk').nth(9).elementHandle(); await rows('.vw-mk').nth(9).click(); check('点一行就取消勾选，存进词单', await until(async () => (await $('.vw-wlf').innerText()).includes('已选 19 个') && listFiles()[0].rows.find((r) => r.w === 'scale').off === true)); check('勾选时别的行不重画', await el.evaluate((n) => n.isConnected))
      await send(ta, SAY.more); check('改一句：去掉两个，补两个', await until(async () => { const w = await words('.vw-mk'); return w.length === 20 && !w.includes('leverage') && w.includes('mitigate') && w.includes('yield') }, 40000), (await words('.vw-mk')).join(' ')); await settled(); const off = listFiles()[0].rows.find((r) => r.w === 'scale'); check('取消勾选的那个，AI 再加也还是没勾', off?.off === true && (await $('.vw-wlf').innerText()).includes('已选 19 个'), JSON.stringify(off))
      const name = $('.vw-mk .vw-wln'); await name.fill('论文里的词'); await name.press('Enter'); check('书名能改', await until(() => listFiles()[0].name === '论文里的词'))
      await $('.vw-mk [data-wl="save"]').click(); check('存成词书：19 个，释义、例句、音标都在', await until(() => bookAt('论文里的词')?.rows.length === 19, 20000) && (() => { const d = bookAt('论文里的词'), r = d.rows.find((x) => x.cells['vocab-word-en'] === 'mitigate'); return r.cells['vocab-mean'] === 'v. 减轻' && r.cells['vocab-ex'] === 'We mitigate the issue.' && !!r.cells['vocab-ph'] })(), JSON.stringify(bookAt('论文里的词')?.rows[0]))
      check('存好以后按钮换成「打开词书」', await until(() => $('.vw-mk [data-wl="book"]').count())); await shot('06-saved'); await rows('.vw-mk').filter({ hasText: 'scale' }).click(); check('又勾上一个，按钮变成把新的加进去', await until(async () => (await $('.vw-mk [data-wl="save"]').innerText()).includes('1 个'))); await $('.vw-mk [data-wl="save"]').click(); check('加进同一本，不另建', await until(() => bookAt('论文里的词').rows.length === 20, 20000) && books().length === 1)
      await send(ta, SAY.ask); check('问一个词，对话里出词卡', await until(async () => (await chat('.c-one').count()) && (await chat('.c-one').innerText()).includes('荒废的'), 40000)); await sleep(600); await shot('07-card'); await chat('.c-one [data-c="keep"]').click(); check('加进生词本：没有就建一本', await until(() => bookAt('生词本')?.rows.length === 1, 20000), books().map((f) => path.basename(f)).join()); check('卡上写着在哪本里', await until(async () => (await chat('.c-one').innerText()).includes('在《生词本》里')))
      check('对话里的词单卡也在', (await chat('.c-list').count()) >= 1, await chat('.c-list').count()); await chat('textarea').last().fill('打了一半的字'); await act('books').click(); await page('books'); check('离开这一页，对话收走', !(await win.locator('.vw-dockchat').count())); await shot('08-books'); await $('.vw [data-a="add"]').first().click(); await win.getByText('让 AI 出一本', { exact: true }).last().click(); await page('make'); check('回来接着同一条对话和词单', await until(async () => (await rows('.vw-mk').count()) === 20 && (await chat('.c-one').count()) === 1, 20000)); check('打了一半的字还在', (await chat('textarea').last().inputValue()) === '打了一半的字'); await chat('textarea').last().fill('')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 800)); await sleep(700); check('窗口窄了：一次只看一边', (await $('.vw-dockchat').count()) === 1 && !(await $('.vw-mk').count())); await shot('09-narrow-chat'); await $('[data-mt="list"]').click(); check('点「词单」换过去', await until(async () => (await $('.vw-mk').count()) === 1 && !(await $('.vw-dockchat').count()))); await shot('10-narrow-list'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1512, 950)); await sleep(600)
      await act('renew').click(); check('新词单：换一条新对话，词单收起', await until(async () => !(await $('.vw-mk').count()) && !(await chat('.c-one').count()), 20000)); await send(chat('textarea').last(), SAY.fr); check('新的一份是法语', await until(async () => (await words('.vw-mk')).includes('le billet'), 40000)); check('原来那份还在', listFiles().length === 2 && listFiles().some((l) => l.name === '论文里的词')); await settled(); await shot('11-french')
      await ev(() => { document.documentElement.dataset.mode = 'dark'; document.documentElement.classList.add('dark') }); await shot('12-dark'); await ev(() => { document.documentElement.dataset.mode = 'light'; document.documentElement.classList.remove('dark') })
    }

    // Tangu 里。先去一次主页：从没打开过主页时，宿主还没定下主页放哪，「放到主页」会说还在准备
    if (!STALE) {
    await enterSpace(win, 'home').catch(() => {}); await sleep(1200)
    if (!lock) { await openVocab(); await $('.vw [data-a="add"]').first().click(); await win.getByText('让 AI 出一本', { exact: true }).last().click() } else { await enterSpace(win, 'tangu'); await sleep(600); await win.getByText('新会话', { exact: true }).first().click(); await $('.mode-pill-btn').last().click(); const it = $('.composer-menu--mode').getByText('单词', { exact: true }); check('模式菜单里有「单词」', await until(() => it.count())); await shot('20-menu', false); await it.click() }
    check('在 Tangu 里开了一条单词模式的对话', await until(async () => (await $('.mode-pill-btn').last().getAttribute('title') || '').includes('单词') || (await $('.mode-pill-btn').last().innerText()).trim() === '单词', 30000), await $('.mode-pill-btn').last().getAttribute('title')); check('右边是词单，说明词会出在哪', await until(async () => (await $('.vw-side').innerText()).includes('还没有词单'), 20000)); await shot('21-tangu-empty')
    const ta = $('.t2c-ta').last(); await send(ta, SAY.make); check('词单在右边', await until(async () => (await rows('.vw-side').count()) === 20, 90000), await rows('.vw-side').count()); await settled(); const card = $('.c-list').last(); check('回答下面有词单卡', await until(async () => (await card.innerText()).includes('还有 17 个'), 20000), await card.innerText().catch(() => '')); check('Tangu 里的词单卡也没有写着「已删除」', !(await $('[data-widget-deleted]').count())); await shot('22-tangu-list')
    await card.locator('[data-c="save"]').click(); check('在卡上也能存', await until(async () => (await card.locator('[data-c="book"]').count()) === 1, 20000), books().map((f) => path.basename(f)).join())
    await send(ta, SAY.ask); check('Tangu 里也出词卡', await until(async () => (await $('.c-one').count()) >= 1, 40000)); await settled(); await sleep(500); await shot('23-tangu-card')
    const box = await $('.c-one').last().boundingBox(), put = win.getByText('放到主页', { exact: true }).filter({ visible: true }).last(); if (!(await put.count())) await win.mouse.click(box.x + box.width - 14, box.y - 18); await put.click().catch((e) => check('点「放到主页」', false, e.message)); await sleep(800); await enterSpace(win, 'home').catch(() => {}); await sleep(1500); await shot('24-home'); check('主页上有这张词卡，读得到内容', await until(async () => (await $('.c-one').innerText()).includes('荒废的'), 12000))

    // 三张小组件
    board(); await sleep(1200); await ev((p) => window.__ctx.app.openFile(p), BOARD); const w3 = ['.c-today', '.c-word', '.c-books']
    check('三张小组件都画出来了', await until(async () => { for (const c of w3) if (!(await $(c).count())) return false; return true }, 20000)); check('今天要学的、今日一词、每本的进度都对得上', /[1-9]/.test(await $('.c-today').innerText()) && (await $('.c-word b').first().innerText()).length > 1 && (await $('.c-books').innerText()).includes('论文'), await $('.c-books').innerText().catch(() => '')); await sleep(400); await shot('25-widgets')
    await $('.c-word [data-c="open"]').click().catch(() => {}); await sleep(300); await shot('26-word-open'); await $('.c-books [data-book]').first().click(); check('点一本，去单词 Space 翻这本', await page('words')); await ev((p) => window.__ctx.app.openFile(p), BOARD); await until(() => $('.c-today').count()); await $('.c-today [data-go="learn"]').click(); check('点「新学」直接开始', await page('learn')); await shot('27-learn'); await ev(() => window.__ctx.app.openSpace('tangu')).catch(() => {})
    // 词单真的没了：文件删掉，切回窗口时会再读一次
    await until(() => $('.c-list').count()); const made = walk(home).filter(isList).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; fs.rmSync(made); await ev(() => window.dispatchEvent(new Event('focus'))); check('词单真的没了，卡片才写「已删除」', await until(() => $('[data-widget-deleted]').count(), 10000), path.basename(made))

    }

    if (lock) { // 插件更新以后
      const update = async (change) => { await app.close(); change(); await start(); await openVocab(); await until(async () => !(await M().innerText()).includes('正在读')); await ev(() => window.__ctx.app.openSpace('vocab')); await $('.vw [data-a="add"]').first().click(); await win.getByText('让 AI 出一本', { exact: true }).last().click(); await page('make') }
      // 引擎那半没动，只升界面那半和 manifest.json 的版本号
      await update(() => { const m = path.join(PLUG, 'manifest.json'); fs.writeFileSync(m, JSON.stringify({ ...JSON.parse(fs.readFileSync(m, 'utf8')), version: '99.0.0' }, null, 2)); fs.appendFileSync(path.join(PLUG, 'main.js'), '\n// 新版本\n') })
      check('只更新界面那半，旧对话和词单还在', await until(async () => (await words('.vw-mk')).includes('le billet'), 40000)); const cards = await chat('.c-one').count(); await until(() => chat('[data-mode-fixed]').count(), 15000); await sleep(1500); await send(chat('textarea').last(), SAY.ask); check('旧对话能接着聊', (await until(async () => (await chat('.c-one').count()) > cards, 40000)) && !(await chat('.t2c-row').innerText()).includes('模式已更新'), await chat('.t2c-row').innerText().catch(() => '')); await settled(); await shot('29-view-updated')
      await update(() => fs.appendFileSync(path.join(PLUG, 'tangu-plugins/vocab/index.mjs'), '\n// 新版本\n'))
      check('插件更新后，旧对话和词单还看得到', await until(async () => (await words('.vw-mk')).includes('le billet'), 40000)); const p = chat('.mode-pill-btn'); check('模式名变成「模式已更新 · 另开」', await until(async () => (await p.innerText()).includes('模式已更新'), 15000), await p.innerText().catch(() => '')); const wide = () => ev(() => ['.t2c-row', '.mode-pill-btn'].map((q) => document.querySelector(`.vw-dockchat ${q}`).getBoundingClientRect().width).join()); await until(async () => { /* 栏宽和按钮都停稳了再量 */ const x = await wide(); await sleep(400); return x === await wide() }, 8000); const fit = await ev(() => { const c = document.querySelector('.vw-dockchat .t2c-row'); const l = c.querySelector('.t2c-pill-label'), r = document.createRange(); r.selectNodeContents(l); const w = (n) => Math.round(n.getBoundingClientRect().width * 10) / 10, need = w(r); return [c.scrollWidth <= c.clientWidth + 1 && l.scrollWidth <= l.clientWidth && need <= w(l) + 0.1, `一行 ${c.clientWidth}`, `字 ${need}`, ...[l, l.parentNode, l.closest('button'), l.closest('.mode-pill-wrap'), ...c.children].map((n) => `${n.className?.baseVal ?? n.className}=${w(n)}`), getComputedStyle(l).fontFamily.slice(0, 40), getComputedStyle(l).letterSpacing] }); check('这行字在窄栏里也放得下', fit[0], fit.join(' | ')); await shot('30-updated'); await p.click(); check('点了在原地另开一条，还能接着用', await until(async () => !(await $('.vw-mk').count()) && (await chat('[data-mode-fixed]').count()) === 1, 20000)); await send(chat('textarea').last(), SAY.fr); check('新开的能出词', await until(async () => (await words('.vw-mk')).length === 3, 40000)); await shot('31-renewed')
    }
  } catch (e) { check('脚本走完', false, e.stack || e); if (win) await shot('x-fail').catch(() => {}) } finally {
    check('没有页面报错', !errors.length, ''); for (const x of errors.slice(0, 4)) console.log('   ', x); await app?.close().catch(() => {}); model.close(); fs.rmSync(auth, { force: true })
    if (failed) console.log(`家目录留着：${home}`); else fs.rmSync(home, { recursive: true, force: true }); console.log(`截图：${SHOTS}\n${failed ? `${failed} 项没过` : '全部通过'}`)
  }
}
main().then(() => process.exit(failed ? 1 : 0), (e) => { console.error(e); process.exit(1) })
