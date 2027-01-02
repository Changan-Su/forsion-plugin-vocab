// 把 src/ 拼成 main.js，再把 src/core.js 照抄一份给引擎半（tangu-plugins/vocab/core.mjs，两边按同一套规则认词）。
// Forsion 直接加载这两个文件，装插件时不会再构建，所以拼好的要一起提交。
//   node tools/build.mjs          写文件
//   node tools/build.mjs --check  只核对和 src/ 是不是同一份
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const at = (p) => new URL(`../${p}`, import.meta.url), read = (p) => readFileSync(at(p), 'utf8').trimEnd(), b64 = (p) => readFileSync(at(p)).toString('base64')
export function build() {
  const img = (n) => `data:image/webp;base64,${b64(`src/assets/${n}.webp`)}`
  const data = { bg: { paper: img('paper-light'), ink: img('ink-tide') }, dict: existsSync(at('src/assets/dict.tsv.gz')) ? b64('src/assets/dict.tsv.gz') : '' }
  const css = read('src/style.css').replace(/[\\`]|\$\{/g, '\\$&')
  return `${[read('src/core.js'), '/* @@HOST */', read('src/text.js'), read('src/host.js'), read('src/pics.js'), read('src/packs.js'), read('src/voice.js'), `const DATA = ${JSON.stringify(data)}`, `const CSS = \`${css}\``, read('src/pic-ui.js'), read('src/pack-ui.js'), read('src/motion.js'), read('src/words.js'), read('src/collections.js'), read('src/collection-ui.js'), read('src/ui.js')].join('\n\n')}\n`
}
export const buildCore = () => `${read('src/core.js')}\n\nexport default core\n`
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const check = process.argv.includes('--check')
  for (const [f, out] of [['main.js', build()], ['tangu-plugins/vocab/core.mjs', buildCore()]]) {
    if (!check) writeFileSync(at(f), out)
    else if (!existsSync(at(f)) || readFileSync(at(f), 'utf8') !== out) { console.error(`${f} 和 src/ 对不上，先跑 node tools/build.mjs`); process.exit(1) }
    console.log(`${f} ${(out.length / 1024).toFixed(0)} KB${check ? '，和 src/ 一致' : ''}`)
  }
}
