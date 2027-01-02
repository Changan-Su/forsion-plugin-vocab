#!/usr/bin/env node
/**
 * 从线上商店真的装一次：隔离的家目录和智库里打开商店，点安装，再打开「单词」。发版以后跑，会联网，商店的下载数会加一。
 *   GENESIS_DESKTOP=<已构建的 Genesis 检出>/desktop node test/store.cjs
 * 装到的文件要和本仓一致，所以先切到已发布的那个 tag。截图写进 .raw/store/。要占 GUI 锁，跑法同 test/words.cjs。
 */
const fs = require('fs'), os = require('os'), path = require('path')
const REPO = path.join(__dirname, '..'), DESK = path.resolve(process.env.GENESIS_DESKTOP || path.join(REPO, '../../Forsion-Genesis/desktop')), ITEM = 'c589f5a4-6a03-4477-9e86-8195b32670a5', SHOTS = path.join(REPO, '.raw/store')
const electron = require(path.join(DESK, 'scripts/lib/launch-electron.cjs')), { skipOnboarding } = require(path.join(DESK, 'scripts/lib/skip-onboarding.cjs'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(200) } }
let failed = 0; const check = (n, ok, d = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d === '' ? '' : `  | ${String(d).replace(/\s+/g, ' ').slice(0, 400)}`}`) }
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'forsion-store-')), userData = path.join(home, 'userdata'), vault = path.join(home, 'vault'), at = path.join(home, 'plugins', `market-${ITEM}`)
;(async () => {
  for (const d of [`${userData}-dev`, vault, path.join(home, 'workspace'), SHOTS]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(vault, 'welcome.md'), '# store\n'); fs.writeFileSync(path.join(`${userData}-dev`, 'amadeus-config.dev.json'), JSON.stringify({ lastVault: vault, localVault: vault }))
  fs.writeFileSync(path.join(`${userData}-dev`, 'tangu-desktop-config.json'), JSON.stringify({ mode: 'managed', sandbox: 'none', browserEnabled: false, unitHostEnabled: false, defaultWorkspaceDir: path.join(home, 'workspace') }))
  const env = { ...process.env, TANGU_HOME: home, TANGU_BROWSER_CDP: 'off', TANGU_HARNESS_QUIET: '1' }; delete env.TANGU_BACKEND_URL; delete env.TANGU_CLOUD_URL
  const app = await electron.launch({ args: [`--user-data-dir=${userData}`, '--use-mock-keychain', '--lang=zh-CN', DESK], cwd: DESK, env, timeout: 60000 }), errors = []
  try {
    const win = await app.firstWindow({ timeout: 60000 }); win.on('pageerror', (e) => errors.push(e.message)); win.setDefaultTimeout(12000)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1512, 950)).catch(() => {}); await win.waitForSelector('#root', { timeout: 40000 }); await skipOnboarding(win, 15000).catch(() => {}); await win.waitForSelector('.rb', { timeout: 45000 })
    await win.evaluate((id) => window.tangu.openFloatingPanel({ id: 'market', title: 'Store', builtin: 'market', params: { itemId: id, nonce: Date.now() } }), ITEM)
    const sp = await until(async () => { for (const w of app.windows()) if (w.url().includes('window=floating') && (await w.locator(`[data-market-install="${ITEM}"]`).count())) return w }, 40000); if (!sp) throw new Error('商店里没有出现安装按钮')
    await sleep(1200); await sp.screenshot({ path: path.join(SHOTS, '1-detail.png') })
    const manifest = require('../manifest.json')
    const title = await sp.locator('.mk-detail-intro h2').innerText()
    const versions = await sp.locator('.mk-detail .mk-facts dd').allInnerTexts()
    check('商店里看得到名字和版本', title.trim() === manifest.name && versions.some(v => v.trim() === 'v' + manifest.version))
    await sp.locator(`[data-market-install="${ITEM}"]`).first().click(); const yes = sp.locator('[data-store-source-install]').first(); if (await yes.waitFor({ timeout: 6000 }).then(() => true, () => false)) { await sp.screenshot({ path: path.join(SHOTS, '2-confirm.png') }); await yes.click() }
    check('装进了插件文件夹', await until(() => fs.existsSync(path.join(at, 'main.js')), 90000), at.split('/').pop())
    const files = ['manifest.json', 'main.js', 'icon.png', 'spaces/vocab/space.json', 'tangu-plugins/vocab/index.mjs', 'tangu-plugins/vocab/modes/words.md'], bad = files.filter((f) => !fs.existsSync(path.join(at, f)) || !fs.readFileSync(path.join(at, f)).equals(fs.readFileSync(path.join(REPO, f)))); check('装到的和本仓一致', !bad.length, bad.join())
    const icon = win.locator('button[aria-label="单词"]').first(); check('左边出现「单词」', await until(() => icon.count(), 30000)); await sleep(800); await sp.screenshot({ path: path.join(SHOTS, '3-installed.png') }); await icon.click()
    check('打开是空的，能加词书', await until(async () => /加词书/.test(await win.locator('.vw[data-page]').innerText()), 20000)); await sleep(500); await win.screenshot({ path: path.join(SHOTS, '4-open.png') }); check('没有页面报错', !errors.length, errors.slice(0, 2).join(' '))
  } catch (e) { check('中途停下', false, e.message); await app.windows()[0]?.screenshot({ path: path.join(SHOTS, 'x-fail.png') }).catch(() => {}) } finally { await app.close().catch(() => {}); fs.rmSync(home, { recursive: true, force: true }) }
  console.log(failed ? `${failed} 项没过` : '全部通过'); process.exit(failed ? 1 : 0)
})()
