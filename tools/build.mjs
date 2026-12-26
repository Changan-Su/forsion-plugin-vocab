// 把 src/ 拼成 main.js。Forsion 直接加载 main.js，装插件时不会再构建，所以拼好的文件要一起提交。
//   node tools/build.mjs          写 main.js
//   node tools/build.mjs --check  只核对 main.js 和 src/ 是不是同一份
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const at = (p) => new URL(`../${p}`, import.meta.url), read = (p) => readFileSync(at(p), 'utf8').trimEnd(), b64 = (p) => readFileSync(at(p)).toString('base64')
export function build() {
  const img = (n) => `data:image/webp;base64,${b64(`src/assets/${n}.webp`)}`
  const data = { bg: { paper: img('paper-light'), ink: img('ink-tide') }, dict: existsSync(at('src/assets/dict.tsv.gz')) ? b64('src/assets/dict.tsv.gz') : '' }
  const css = read('src/style.css').replace(/[\\`]|\$\{/g, '\\$&')
  return `${[read('src/core.js'), '/* @@HOST */', read('src/text.js'), read('src/host.js'), read('src/pics.js'), read('src/packs.js'), read('src/voice.js'), `const DATA = ${JSON.stringify(data)}`, `const CSS = \`${css}\``, read('src/pic-ui.js'), read('src/pack-ui.js'), read('src/motion.js'), read('src/ui.js')].join('\n\n')}\n`
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const out = build()
  if (process.argv.includes('--check')) { if (!existsSync(at('main.js')) || readFileSync(at('main.js'), 'utf8') !== out) { console.error('main.js 和 src/ 对不上，先跑 node tools/build.mjs'); process.exit(1) } } else writeFileSync(at('main.js'), out)
  console.log(`main.js ${(out.length / 1024).toFixed(0)} KB${process.argv.includes('--check') ? '，和 src/ 一致' : ''}`)
}
