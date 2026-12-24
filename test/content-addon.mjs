#!/usr/bin/env node
/**
 * 用宿主自己的整包检查（Forsion-Genesis/desktop/electron/addonContent.ts 的 readContentPackage）核打出来的词书包是不是「内容拓展」。
 *   node test/content-addon.mjs <词书包.zip> [更多.zip]     GENESIS_DESKTOP=<desktop 检出> 可以换一份宿主代码
 * 要放在 Forsion 总仓里跑：借 desktop 的 esbuild 和 jszip，不改那边任何文件。
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = dirname(fileURLToPath(import.meta.url)), DESK = resolve(process.env.GENESIS_DESKTOP || join(HERE, '../../../Forsion-Genesis/desktop')), SRC = join(DESK, 'electron/addonContent.ts')
export const available = existsSync(SRC) && existsSync(join(DESK, 'node_modules/jszip'))
export async function hostCheck() {
  const req = createRequire(join(DESK, 'package.json')), out = await req('esbuild').build({ entryPoints: [SRC], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' })
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req); return mod.exports
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!available) { console.error(`找不到宿主代码：${SRC}`); process.exit(2) }
  const C = await hostCheck(); let bad = 0
  for (const f of process.argv.slice(2)) { const r = await C.readContentPackage(readFileSync(f)); if (!r.ok) bad++; console.log(`${r.ok ? 'PASS 内容拓展' : `FAIL ${r.refused}`}  ${f}\n  ${r.ok ? r.files.map((x) => `${x.rel} ${x.bytes.length}`).join('，') : JSON.stringify(r.problems)}`) }
  process.exitCode = bad ? 1 : 0
}
