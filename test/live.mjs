#!/usr/bin/env node
/**
 * 真模型检查：把「写画面」和「挑图」两段提示词原样发给真引擎的一次性补全（POST /agent/inline，和 ctx.tangu.complete 同一条路），用插件自己的解析去读。
 *   node test/live.mjs [--model codex/gpt-6-luna] [--out <产物目录>] [--engine <tangu-agent 目录>] [--stock <候选图的 JSON>]
 * 会用掉订阅额度（十次以内的小调用）。凭证软链 ~/.forsion-dev/provider-auth.json，引擎自己读；引擎用隔离的家目录。要先在 tangu-agent 里 npm run build。
 * --stock：[{ word, meaning, scene, photos: [{ title, tags, img }] }]，缺省 test/fixtures/stock.json。挑得对不对要看图判断，这里只核能不能读出来、序号有没有越界。
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..'), opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const MODEL = opt('model', 'codex/gpt-6-luna'), ENGINE = resolve(opt('engine', join(HERE, '../../Forsion-Genesis/tangu-agent'))), OUT = resolve(opt('out', mkdtempSync(join(tmpdir(), 'vocab-live-')))), STOCK = opt('stock', join(HERE, 'test/fixtures/stock.json'))
const AUTH = join(homedir(), '.forsion-dev', 'provider-auth.json'), entry = join(ENGINE, 'dist/standalone/main.js')
for (const [f, m] of [[entry, '没有引擎构建产物，先在 tangu-agent 里 npm run build'], [AUTH, '凭证不存在']]) if (!existsSync(f)) { console.error(`${m}：${f}`); process.exit(2) }
const core = new Function(`${readFileSync(join(HERE, 'main.js'), 'utf8').split('/* @@HOST */')[0]};return core`)()
const word = (lang, w, mean, ex = '') => ({ ...core.splitArt(lang, w), id: core.kid(lang, w), lang, m: core.parseMean(mean), ex })
const GROUPS = {
  抽象词: [['en', 'hinder', 'v. 阻碍；妨碍'], ['en', 'resilient', 'adj. 有韧性的；能很快恢复的'], ['en', 'dwindle', 'v. 逐渐减少'], ['en', 'reconcile', 'v. 使和解'], ['en', 'tentative', 'adj. 试探性的；犹豫的'], ['en', 'abundant', 'adj. 丰富的；大量的'], ['en', 'linger', 'v. 逗留；徘徊'], ['en', 'although', 'conj. 虽然；尽管'], ['en', 'whereas', 'conj. 然而'], ['en', 'novel', 'adj. 新奇的']],
  多义词: [['en', 'current', 'n. 水流'], ['en', 'bark', 'n. 树皮'], ['en', 'bank', 'n. 河岸'], ['en', 'crane', 'n. 鹤'], ['en', 'seal', 'v. 密封'], ['en', 'match', 'n. 火柴']],
  别的语言: [['fr', 'le canal', '运河'], ['fr', 'la grenouille', 'n.f. 青蛙'], ['ja', '橋', '桥'], ['ja', '急ぐ', 'v. 赶快；着急'], ['de', 'die Brücke', 'n. 桥'], ['es', 'el pan', 'n. 面包']],
}
const shared = join(OUT, 'forsion'), home = join(shared, 'tangu'); mkdirSync(home, { recursive: true }); mkdirSync(join(OUT, 'workspace'), { recursive: true }); const link = join(shared, 'provider-auth.json'); symlinkSync(AUTH, link)
const port = await new Promise((r) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) }), TOKEN = randomUUID(), base = `http://127.0.0.1:${port}`, log = (d) => appendFileSync(join(OUT, 'engine.log'), d)
const child = spawn(process.execPath, [entry, '--port', String(port), '--host', '127.0.0.1', '--data-dir', join(home, 'state.db'), '--sandbox', 'auto', '--cloud-url', 'http://127.0.0.1:9', '--token', TOKEN], { env: { ...process.env, TANGU_HOME: home, TANGU_DEFAULT_WORKSPACE: join(OUT, 'workspace'), TANGU_BROWSER_CDP: 'off', TANGU_BROWSER_EXTENSION: '0' }, stdio: ['ignore', 'pipe', 'pipe'] }); child.stdout.on('data', log); child.stderr.on('data', log)
const call = async ({ prompt, selection }) => { // 和宿主的 ctx.tangu.complete 发的一样
  const r = await fetch(`${base}/agent/inline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model_id: MODEL, action: 'custom', instruction: prompt, selection }), signal: AbortSignal.timeout(90000) }); if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
  const evs = (await r.text()).split('\n').filter((l) => l.startsWith('data:')).map((l) => { try { return JSON.parse(l.slice(5)) } catch { return null } }).filter(Boolean), done = evs.find((e) => e.type === 'done'); if (!done) throw new Error(evs.find((e) => e.type === 'error')?.error || '没有 done')
  return String(done.content || '')
}
const rows = [], startedAt = new Date().toISOString(); let health = null, reason = ''
const one = async (key, name, f) => { const t0 = Date.now(); let r; try { r = await f() } catch (e) { r = { ok: false, detail: String(e.message), output: '' } } rows.push({ key, name, ms: Date.now() - t0, ...r }); console.log(`${r.ok ? 'PASS' : 'FAIL'} ${name}  ${Date.now() - t0}ms\n${r.detail}\n`) }
try {
  for (let i = 0; i < 60 && !health; i++) { health = await fetch(`${base}/health`).then((r) => (r.ok ? r.json() : null)).catch(() => null); if (!health) await new Promise((r) => setTimeout(r, 500)) }
  if (!health) throw new Error('引擎 30 秒没起来'); unlinkSync(link)
  const jobs = Object.entries(GROUPS).map(([g, list]) => () => one('scene', `写画面：${g}`, async () => {
    const xs = list.map((a) => word(...a)), out = await call(core.askScenes(xs)), got = core.readScenes(out, xs.length), bad = []
    if (!got) return { ok: false, detail: '读不出来', output: out }
    xs.forEach((x, i) => { const q = got.get(i); if (q === undefined) bad.push(`${x.w} 没写`); else if (q && (/[^\x20-\x7e]/.test(q) || q.split(' ').length > 8)) bad.push(`${x.w} 太长或不是英文`) }); for (const w of ['although', 'whereas']) { const i = xs.findIndex((x) => x.w === w); if (i >= 0 && got.get(i)) bad.push(`${w} 该空着`) }
    return { ok: !bad.length, detail: [...xs.map((x, i) => `- ${x.art}${x.w}（${x.m[0].m}）→ ${got.get(i) || '（空）'}`), ...bad.map((b) => `不对：${b}`)].join('\n'), output: out }
  }))
  if (existsSync(STOCK)) for (const s of JSON.parse(readFileSync(STOCK, 'utf8'))) jobs.push(() => one('pick', `挑图：${s.word}`, async () => {
    const out = await call(core.askPick(word(s.lang || 'en', s.word, s.meaning), s.scene, s.photos)), got = core.readPick(out, s.photos.length)
    return { ok: !!got, detail: got ? `画面：${s.scene}\n${got.length ? got.map((i) => `- ${i + 1}. ${s.photos[i].title}`).join('\n') : '- 都不贴，不放图'}\n没选：${s.photos.map((p, i) => (got.includes(i) ? '' : `${i + 1}. ${p.title}`)).filter(Boolean).join('；')}` : '读不出来', output: out }
  }))
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()() })) // 引擎每个用户同时最多 3 个
} catch (e) { reason = String(e.message) } finally {
  child.kill('SIGTERM'); try { unlinkSync(link) } catch { /* 已经删了 */ }
  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ model: MODEL, engine: health, only: [...new Set(rows.map((r) => r.key))], startedAt, finishedAt: new Date().toISOString(), reason: reason || null, results: rows }, null, 2))
  writeFileSync(join(OUT, 'report.md'), `# 单词插件配图提示词 × 真模型\n\n- 模型 \`${MODEL}\`；${rows.filter((r) => r.ok).length}/${rows.length} 通过${reason ? `；中断：${reason}` : ''}\n\n${rows.map((r) => `## ${r.ok ? 'PASS' : 'FAIL'} ${r.name}\n\n${r.detail}\n`).join('\n')}`)
  console.log(`产物 ${OUT}${reason ? `；中断：${reason}` : ''}`); process.exitCode = reason || rows.some((r) => !r.ok) ? 1 : 0
}
