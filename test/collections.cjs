#!/usr/bin/env node
// GENESIS_DESKTOP=<Genesis>/desktop node test/collections.cjs。使用隔离的真实窗口和词书、固定聊天消息，在 GUI 锁内运行。
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const plugin = path.resolve(__dirname, '..'), desk = process.env.GENESIS_DESKTOP
const { launch, boot, sleep, enterSpace } = require(path.join(desk, 'scripts/lib/uiux-electron.cjs'))
const raw = path.join(plugin, '.raw', 'collections'), width = 1280, height = 810
let dir, note
const source = '# Reading\n\nWe can restore the forest.\n'
const now = '2027-01-02 08:30:00'
const passages = [
  'At low tide, the sea slips away from the mangroves. A maze of roots appears above the mud, and tiny fish dart between them.',
  'These coastal forests thrive where few trees can grow. Their roots take in oxygen from the air, even when the soil beneath them is full of water.',
  'When a storm reaches the coast, the roots slow the waves. The quiet water behind them gives young fish a place to shelter.',
  'Restoring a forest starts with the tide. Once seawater can flow in and out again, the trees often return on their own.'
]
const course = ['六级核心词',['sustain','compare','value','refuse','admit','concern','accurate','notice','region']]
const books = [
  ['生词本', ['tide','shelter','shore','fragile','restore','habitat']],
  ['外刊精读', ['buffer','absorb','current','endure']],
  ['雅思写作', ['adapt','gradual','recover']]
]
const fixtures = {agents:[],sessions:['红树林与潮汐','海洋生态词汇','自然写作摘录'].map((title,i)=>({
  id:'forest'+i, title, summary:'', archived:false, projectless:true, model_id:'m1', agent_config:null, created_at:now, updated_at:now
}))}
const stubOverride=async({path:p})=>/\/sessions\/[^/]+\/messages$/.test(p)?{messages:[
  {id:'a',role:'user',content:'写一段关于红树林的英文短文，供我做今天的精读练习。',timestamp:now},
  {id:'b',role:'model',content:['## Life between the tides', ...passages].join('\n\n'),timestamp:now}
]}:undefined
function beforeLaunch({home,vault}) {
  const dest = path.join(home,'plugins/vocab')
  fs.mkdirSync(dest,{recursive:true})
  for (const file of ['manifest.json','icon.svg','spaces','main.js']) fs.cpSync(path.join(plugin,file),path.join(dest,file),{recursive:true})

  const core = new Function(fs.readFileSync(path.join(plugin, 'src/core.js'), 'utf8') + '\nreturn core')()
  note = path.join(vault, 'Reading.md')
  fs.writeFileSync(note, source)
  const reader = path.join(home, 'plugins', 'reader-test')
  fs.mkdirSync(reader)
  fs.writeFileSync(path.join(reader, 'manifest.json'), JSON.stringify({id:'reader-test',name:'Reader',version:'1.0.0',apiVersion:1,main:'main.js'}))
  fs.writeFileSync(path.join(reader, 'main.js'), `
    ctx.registerView({id:'read',title:'Reader',mount(el){
      const p = document.createElement('p')
      p.id = 'test-reading'
      p.textContent = 'We need to protect the forest.'
      p.style.cssText = 'padding:180px 60px;user-select:text'
      el.append(p)
      const handle = ctx.ui.mountSelectionBar(el, { view:'read' })
      return () => handle.dispose()
    }})
    window.collectionTest = { read: () => ctx.openView('read'), note: () => ctx.app.openNote('Reading.md') }
  `)
  dir = path.join(vault, 'Plugins', '单词')
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, ws] of [...books, course]) fs.writeFileSync(path.join(dir,name+'.db'),JSON.stringify(core.newTable({name,lang:'en',words:ws.map(w=>({w}))})))
}
async function selectWord(s, word = 'thrive', selector = '.t2-content:has(h2)') {
  if (selector.startsWith('.t2')) await s.win.locator('.t2-content h2').first().click()
  await s.sleep(230)
  const box=await s.ev(([word,selector])=>{
    const walk=document.createTreeWalker(document.querySelector(selector),4)
    while(walk.nextNode()) {
      const n=walk.currentNode,i=n.data.indexOf(word)
      if(i<0)continue
      const range=new Range()
      range.setStart(n,i);range.setEnd(n,i+word.length)
      const r=range.getBoundingClientRect()
      return [r.x+1,r.x+r.width-1,r.y+r.height/2]
    }
  }, [word,selector])
  const m=s.win.mouse
  await m.move(box[0],box[2]);await m.down();await m.move(box[1],box[2],{steps:11});await m.up()
  await s.win.locator('[data-act="plugin:vocab:collect"]').waitFor({timeout:4500}); await s.sleep(480)
  if(await s.ev(()=>String(getSelection()))!==word)throw Error('选区偏移 '+await s.ev(()=>String(getSelection())))
}

const count = (name, word) => JSON.parse(fs.readFileSync(path.join(dir,name+'.db'),'utf8')).rows.filter(r=>r.cells['vocab-word-en']===word).length
async function test(capture) {
  fs.mkdirSync(raw,{recursive:true})
  const { app, win, close } = await launch({ tag:'word-collections', fixtures, stubOverride, beforeLaunch })
  const errors = [], s = {win, sleep, ev:(f,x)=>win.evaluate(f,x)}
  let page = win
  const shot = async name => {
    await page.mouse.move(830,12); await sleep(420)
    if (capture) await capture(page, name)
    else await page.screenshot({ path:path.join(raw,name+'.png') })
    console.log('shot',name)
  }
  const theme = mode => win.evaluate(mode => {
    document.documentElement.dataset.skin = mode === 'dark' ? 'cream' : mode
    document.documentElement.dataset.mode = mode === 'dark' ? 'dark' : 'light'
    document.documentElement.classList.toggle('dark',mode==='dark')
  }, mode)
  try {
    win.setDefaultTimeout(7000)
    win.on('pageerror',e=>errors.push(e.message))
    await boot(app,win,{space:'tangu',width,height})
    await win.evaluate(()=>{localStorage.setItem('forsion_ui_zoom','1.1');localStorage.setItem('tangu_locale','zh')})
    await win.reload({ waitUntil:'domcontentloaded' })
    await win.locator('.rb-space').first().waitFor(); await sleep(1550)
    await theme('cream')
    await win.locator('.t2s-srow',{hasText:'红树林与潮汐'}).first().click()
    await win.locator('.t2-content h2').first().waitFor(); await sleep(1250)
    const text = await win.locator('.t2-content:has(h2)').first().innerText()
    await selectWord(s)
    const bar = win.locator('[data-act="plugin:vocab:collect"]'), arrow = win.locator('[data-menu-for="plugin:vocab:collect"]')
    const pick = win.locator('.vw-pick').last(), row = name => pick.getByRole('checkbox',{name:new RegExp(name)})
    await arrow.click()
    await row('生词本').waitFor()
    assert.equal(await row('生词本').isChecked(),true)
    await arrow.click()
    await pick.waitFor({state:'hidden'})
    await arrow.click()
    await pick.locator('[data-k=settings]').click()
    for(let i=0;i<45;i++){
      const p=app.windows().find(w=>w.url().includes('window=floating')&&w.url().includes('settings'))
      if(p){page=p;break}
      await sleep(150)
    }
    assert.notEqual(page,win,'未打开设置')
    page.setDefaultTimeout(6000)
    page.on('pageerror',e=>errors.push(e.message))
    const floating = await app.browserWindow(page)
    await floating.evaluate((b,[w,h])=>b.setContentSize(w,h),[width,height]); await sleep(1500)
    const control=page.locator('.settings-control-row').filter({hasText:'默认生词本'}).first()
    const defaults=control.locator('select')
    await defaults.waitFor()
    for(const name of ['外刊精读','雅思写作']){
      await page.getByText('管理生词本',{exact:true}).click()
      await page.locator('.vwd').getByText('请选择词书',{exact:true}).click()
      await page.getByText(name+' · 英',{exact:true}).last().click()
      await page.getByText('用作生词本',{exact:true}).click()
      await sleep(420)
    }
    await defaults.selectOption({label:'外刊精读 · 英'})
    await sleep(550)
    assert.match(await defaults.inputValue(),/外刊精读/)
    await control.evaluate(el=>el.closest('.settings-panel').scrollIntoView({block:'start'}))
    await shot('settings')
    await floating.evaluate(b=>b.close()); page=win; await sleep(500)
    await selectWord(s)
    await arrow.click()
    assert.equal(await row('外刊精读').isChecked(),true)
    await row('雅思写作').click()
    await shot('A')
    await theme('dark'); await shot('A-dark')
    await theme('sage'); await shot('A-sage')
    await theme('cream')
    await pick.getByText('加入 2 本').click()
    await bar.getByText('已收录').waitFor()
    await shot('saved')
    assert.equal(count('生词本','thrive'),0)
    for(const name of ['外刊精读','雅思写作']) assert.equal(count(name,'thrive'),1)
    await arrow.click()
    assert.equal(await row('外刊精读').isDisabled(),true)
    await pick.locator('[data-k=close]').click()
    await win.keyboard.press('Escape')
    await selectWord(s,'oxygen')
    assert.equal(await bar.innerText(),'生词本')
    await bar.click()
    await bar.getByText('已收录').waitFor()
    await bar.click(); await sleep(500)
    await win.evaluate(()=>getSelection().modify('extend','forward','character'))
    await bar.waitFor({state:'hidden'})
    assert.equal(count('外刊精读','oxygen'),1)
    assert.equal(count('雅思写作','oxygen'),0)
    assert.equal(await win.locator('.t2-content:has(h2)').first().innerText(),text)
    await win.keyboard.press('Escape')
    await enterSpace(win,'vocab')
    await win.locator('.vw-li[data-cl]',{hasText:'外刊精读'}).click()
    await win.locator('.vw-wr',{hasText:'thrive'}).first().waitFor()
    await shot('book')
    const studyBook = async name => {
      const use = win.locator('.vw-main [data-use]').first()
      assert.match(await use.getAttribute('data-use'), new RegExp(name))
      await use.click()
      await win.locator('.vw-main .vw-tag', {hasText:'正在背'}).waitFor()
      assert.equal(await win.locator('.vw-main [data-use]').count(),0)
      assert.equal(await win.locator('.vw-main b').first().innerText(),name)
    }
    await studyBook('外刊精读')
    await win.locator('.vw-li[data-cl]',{hasText:'雅思写作'}).click()
    await studyBook('雅思写作')
    assert.match(await win.locator('.vw-li[data-cl]',{hasText:'外刊精读'}).innerText(),/默认/)
    await win.evaluate(()=>window.collectionTest.note())
    const pm = '.unified-body .ProseMirror'
    await win.locator(pm,{hasText:'restore'}).first().waitFor()
    await sleep(450)
    await selectWord(s,'restore',pm)
    await arrow.click()
    await row('外刊精读').waitFor()
    await shot('note')
    await win.keyboard.press('Escape')
    await pick.waitFor({state:'hidden'})
    await bar.click()
    await bar.getByText('已收录').waitFor()
    assert.equal(count('外刊精读','restore'),1)
    await win.keyboard.press('Escape')
    await win.evaluate(()=>window.collectionTest.read())
    await win.locator('#test-reading').waitFor()
    await sleep(380)
    await selectWord(s,'protect','#test-reading')
    await arrow.click()
    await row('外刊精读').click()
    await pick.locator('[data-k=new]').click()
    await win.locator('.vwd input').fill('阅读摘词')
    await win.getByRole('button',{name:'新建',exact:true}).last().click()
    await row('阅读摘词').waitFor()
    assert.equal(await row('阅读摘词').isChecked(),true)
    assert.equal(await row('外刊精读').isChecked(),false)
    await pick.locator('[data-k=save]').click()
    for(let i=0;i<40 && !count('阅读摘词','protect');i++)await sleep(100)
    assert.equal(count('阅读摘词','protect'),1)
    assert.equal(count('外刊精读','protect'),0)
    assert.equal(fs.readFileSync(note,'utf8'),source)
    assert.deepEqual(errors,[])
    console.log('PASS 真实聊天、笔记和插件视图划线、设置、落盘、去重、切换学习本、新建、原文不变')
    return { version: await app.evaluate(({app}) => app.getVersion()), errors }
  } catch (e) {
    console.log(await page.evaluate(()=>document.body.innerText.slice(-710)).catch(()=>'?'),errors)
    await shot('error').catch(()=>{})
    throw e
  } finally {await close()}
}
module.exports = { test }
if (require.main === module) test().catch(e=>{ console.error(e); process.exitCode=1 })
