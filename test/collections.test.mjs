import test from 'node:test'
import assert from 'node:assert/strict'
import { makeHost, core } from './fake-host.mjs'

const cfg = 'collections.json', data = (h) => JSON.parse(h.vdata.get(cfg))
const seed = (h, path, name, words = [], lang = 'en') => h.put(path, core.newTable({name, lang, words: words.map(w => ({ w }))}))
const start = async (t, h) => { const v = await h.boot(); t.after(v.dispose); return v }
const ids = (h, path) => { const db = h.db(path); return core.readBook(db, core.bookMap(db)).rows.map(x => x.id) }

test('只在点击后才建本。跨窗口首次收藏只建一张表，词典和写入都在本地', async t => {
  const h = makeHost(), a = await start(t,h), b = await start(t,h)
  assert.equal(h.action.scope, 'all')
  assert.equal(h.action.output, 'none')
  assert.equal(h.action.auto, undefined)
  assert.equal(h.action.placement, 'bar')
  assert.equal(h.action.secondaryTitle(), '选择生词本')
  assert.equal(a.collectionGroup().items[0].value, '')
  assert.equal(h.vault.size, 0)
  assert.ok(!h.vdata.has(cfg))
  const done = []
  await Promise.all([a.collect('/v','thrive'), h.action.run({text:'  “Thrive,” ',trigger:{signal:{aborted:false},confirm:(label)=>done.push(label)}})])
  assert.deepEqual(done,['已收录'])
  assert.equal(h.vault.size, 1)
  const path = data(h).preferred
  assert.deepEqual(ids(h,path), ['en:thrive'])
  const row = h.db(path).rows[0]
  assert.ok(row.cells[core.COL.mean] && row.cells[core.COL.ph])
  assert.deepEqual([h.asks,h.calls], [[],[]])
  assert.equal(b.selectedWord('“take   in”'), 'take in')
  for (const text of ['1 2 3', 'a'.repeat(81), 'a b c d e f g h i', 'one\ntwo']) assert.throws(()=>b.selectedWord(text),{code:'shorter'})
})

test('学习本、默认本、临时多选互相独立，每本去重不改其他释义',async t=>{
  const h = makeHost()
  seed(h,'C.db','六级',['thrive']); seed(h,'A.db','生词本'); seed(h,'B.db','外刊')
  h.vdata.set('books.json',JSON.stringify({v:1,cur:'C.db',links:{}}))
  const v=await start(t,h)
  await v.includeCollection('/v',v.book('B.db'))
  assert.equal(data(h).preferred,'A.db')
  await v.preferCollection(v.book('B.db'),'/v')
  const c=await v.newCollection('/v','考研','en')
  assert.equal(data(h).preferred,'B.db')
  assert.equal(v.book().path,'C.db')
  assert.equal(v.collectionGroup().items[0].value,'B.db')
  await v.collect('/v','thrive',[v.book('A.db'), c])
  assert.equal(ids(h,'B.db').length,0)
  h.edit('A.db',d=>{d.rows[0].cells[core.COL.mean]='自定'})
  await v.collect('/v','THRIVE',[v.book('A.db'),v.book('B.db')])
  assert.equal(h.db('A.db').rows[0].cells[core.COL.mean],'自定')
  for (const path of ['A.db','B.db','C.db',c.path]) assert.deepEqual(ids(h,path),['en:thrive'])
  v.useBook(c.path)
  assert.equal(data(h).preferred,'B.db')
  await v.collect('/v','coastal')
  assert.deepEqual(ids(h,'B.db'),['en:thrive','en:coastal'])
  assert.deepEqual(ids(h,c.path),['en:thrive'])
})

test('多本旧词书、语种不符、只读和已删都先让用户选',async t=>{
  const h=makeHost()
  seed(h,'a.db','生词本'); seed(h,'b.db','生词本'); seed(h,'j.db','生词本 · 日语',[],'ja')
  h.readonly=new Set(['b.db'])
  const v=await start(t,h)
  assert.equal((await v.collect('/v','sea')).reason,'collectionGone')
  await assert.rejects(v.preferCollection(v.book('b.db'),'/v'),{code:'collectionGone'})
  await v.preferCollection(v.book('a.db'),'/v')
  assert.equal((await v.collect('/v','みず')).reason,'collectionLang')
  await v.collect('/v','みず',[v.book('j.db')])
  assert.deepEqual(ids(h,'j.db'),['ja:みず'])
  h.readonly.add('a.db'); await v.load()
  assert.equal((await v.collect('/v','sea')).reason,'collectionRead')
  h.put('a.db',null); await v.load()
  assert.equal((await v.collect('/v','sea')).reason,'collectionGone')
  assert.deepEqual(ids(h,'b.db'),[])
  assert.equal(data(h).preferred,'a.db')
})
test('只重试失败目标，磁盘回滚不算成功',async t=>{
  const h=makeHost()
  seed(h,'a.db','生词本');seed(h,'b.db','外刊')
  const v=await start(t,h)
  await v.includeCollection('/v',v.book('b.db'))
  const orig=v.ctx.databases.mutate, calls=[]
  v.ctx.databases.mutate=(path,fn)=>{calls.push(path);return path!=='b.db' && orig(path,fn)}
  const r=await v.collect('/v','ocean',v.collectionChoices('ocean').list)
  assert.deepEqual(r.saved.map(x=>x.path),['a.db'])
  assert.deepEqual(r.failed.map(x=>x.path),['b.db'])
  h.dropFlush=true
  v.ctx.databases.mutate=(path,fn)=>{calls.push(path);return orig(path,fn)}
  assert.equal((await v.collect('/v','ocean',r.failed)).failed.length,1)
  h.dropFlush=false
  assert.equal((await v.collect('/v','ocean',r.failed)).failed.length,0)
  assert.deepEqual(calls,['a.db','b.db','b.db','b.db'])
  for(const p of ['a.db','b.db'])assert.deepEqual(ids(h,p),['en:ocean'])
})
test('读失败与格式错误都不覆盖配置。打开期间的改名跟随，切库不继续写',async t=>{
  const h=makeHost()
  seed(h,'d/a.db','生词本')
  const v=await start(t,h)
  await v.preferCollection(v.book('d/a.db'),'/v')
  const original=h.vdata.get(cfg)
  h.readFails=p=>p===cfg
  await assert.rejects(v.collect('/v','tree'),{code:'collections'})
  assert.equal(h.vdata.get(cfg),original)
  h.readFails=null
  for(const bad of ['{','{"v":1,"preferred":"","books":[{"path":"a.db","lang":["en"]}]}','{"v":1,"books":false}','{"v":1,"preferred":"z.db","books":[]}']){
    h.vdata.set(cfg,bad)
    await assert.rejects(v.newCollection('/v','外刊','en'),{code:'collections'})
    assert.equal(h.vdata.get(cfg),bad)
  }
  h.vdata.set(cfg,original)
  await v.moved('d','archive',true)
  assert.equal(data(h).preferred,'archive/a.db')
  h.root='/another'
  await assert.rejects(v.collect('/v','tree'),{code:'vault'})
  assert.deepEqual(ids(h,'d/a.db'),[])
})
test('词已从界面删除但旧文件仍有，等新的行落盘，不能直接报已收录', async t=>{
  const h=makeHost()
  seed(h,'a.db','生词本',['ocean'])
  const v=await start(t,h), old=h.db('a.db').rows[0].id
  const snapshot=h.db('a.db');snapshot.rows=[]
  h.snap.set('a.db',snapshot)
  for(const notify of h.subs)notify()
  assert.equal(v.book('a.db').words.length,0)
  const result=await v.collect('/v','ocean')
  assert.equal(result.saved.length,1)
  assert.notEqual(h.db('a.db').rows[0].id,old)
})
test('改名设置写失败后内存不先改，坏语言键不会被覆盖',async t=>{
  const h=makeHost()
  seed(h,'a.db','生词本')
  const v=await start(t,h)
  await v.preferCollection(v.book('a.db'),'/v')
  h.writeFails=p=>p===cfg
  await v.moved('a.db','b.db',false)
  assert.equal(v.S.collections.preferred,'a.db')
  h.writeFails=null
  const bad='{"v":1,"preferred":"a.db","books":[{"path":"a.db","lang":["en"]}]}'
  h.vdata.set(cfg,bad)
  await assert.rejects(v.collect('/v','coast'), {code:'collections'})
  assert.equal(h.vdata.get(cfg),bad)
})

test('设置窗口仍显示旧学习本时，改名只跟随盘上的当前选择', async t => {
  const h = makeHost()
  seed(h,'A.db','阅读'); seed(h,'dir/B.db','考试')
  const current = () => JSON.parse(h.vdata.get('books.json')).cur
  h.vdata.set('books.json',JSON.stringify({v:1,cur:'A.db',links:{}}))
  const main = await start(t,h), settings = await start(t,h)
  main.useBook('dir/B.db')
  await main.until(() => current() === 'dir/B.db','设为学习本')
  assert.equal(settings.book().path,'A.db')
  await settings.moved('other.db','other2.db',false)
  assert.equal(current(),'dir/B.db')
  await settings.moved('dir','new',true)
  await main.moved('dir','new',true)
  assert.equal(current(),'new/B.db')
})

test('损坏的词书路径会阻止修改默认本，保留设置原文', async t => {
  const h = makeHost()
  seed(h,'A.db','阅读')
  const v = await start(t,h)
  for (const path of ['../outside.db','a/../b.db','./a.db','/b.db','dir//a.db','C:/outside.db','..\\outside.db','a\0.db']) {
    const raw = JSON.stringify({v:1,preferred:'',books:[{path,lang:'en'},{path:'A.db',lang:'en'}]})
    h.vdata.set(cfg,raw)
    await assert.rejects(v.preferCollection(v.book('A.db'),'/v'),{code:'collections'})
    assert.equal(h.vdata.get(cfg),raw)
  }
})

test('同一路径换语种需要明确重新加入，再次设置默认本', async t => {
  const h = makeHost()
  seed(h,'A.db','生词本')
  const v = await start(t,h), first = v.book('A.db')
  await v.preferCollection(first,'/v')
  seed(h,'A.db','阅读',[],'fr')
  const replacement = v.book('A.db')
  assert.equal((await v.collect('/v','mer')).reason,'collectionGone')
  assert.deepEqual(v.availableCollections(data(h)),[replacement])
  await assert.rejects(v.includeCollection('/v',first),{code:'collectionGone'})
  await v.includeCollection('/v',replacement)
  assert.deepEqual(data(h).books,[{path:'A.db',lang:'fr'}])
  assert.equal(data(h).preferred,null)
  await v.preferCollection(replacement,'/v')
  await v.collect('/v','mer')
  assert.deepEqual(ids(h,'A.db'),['fr:mer'])
})

test('选择 C++ 和 C# 时保留有意义的符号并分别去重', async t => {
  const h = makeHost()
  seed(h,'A.db','生词本')
  const v = await start(t,h)
  for (const text of ['“C++,”','(C#)','C','c++','c#']) await v.collect('/v',v.selectedWord(text))
  assert.deepEqual(ids(h,'A.db'),['en:c++','en:c#','en:c'])
})

test('箭头面板不把未写入的缓存标成已收录，重试会保留原释义。缺少 trigger 时多本先选', async t => {
  const h = makeHost()
  seed(h,'A.db','生词本'); seed(h,'B.db','考试')
  const v = await start(t,h)
  await v.includeCollection('/v',v.book('B.db'))
  const snap = core.newTable({name:'生词本',lang:'en',words:[{w:'tree', mean:'我的释义'}]})
  h.snap.set('A.db',snap)
  for (const notify of h.subs) notify()
  assert.ok(v.book('A.db').byId.has('en:tree'))
  const doc = globalThis.document
  t.after(() => { if (doc) globalThis.document=doc; else delete globalThis.document })
  globalThis.document = {createElement: () => ({querySelectorAll: () => []})}
  let box
  v.ctx.ui.openDialog = ({mount}) => ({dispose:mount({append(el) { box=el }})})
  const controller = new AbortController()
  const trigger = {secondary:true,anchor:{isConnected:false},signal:controller.signal,confirm(){}}
  await h.action.run({text:'tree',trigger})
  assert.doesNotMatch(box.innerHTML,/已收录/)
  assert.match(box.innerHTML,/data-k="save" >加入 1 本/)
  await box.onclick({target:{closest:()=>({dataset:{k:'save'}})}})
  assert.deepEqual(ids(h,'A.db'),['en:tree'])
  assert.equal(h.db('A.db').rows[0].cells[core.COL.mean],'我的释义')
  box = null
  await h.action.run({text:'tree'})
  assert.match(box.innerHTML,/已收录/)
  assert.deepEqual(ids(h,'B.db'),[])
  // 商店安装的文件夹名不等于 manifest.id。旧接口要进插件设置目录。
  const opened = []
  v.ctx.app.openSettings = target => opened.push(target)
  const settings = {target:{closest:()=>({dataset:{k:'settings'}})}}
  await box.onclick(settings)
  assert.deepEqual(opened,['plugin-settings'])
  v.ctx.app.openPluginSettings = () => opened.push('own')
  await h.action.run({text:'tree',trigger})
  await box.onclick(settings)
  assert.deepEqual(opened,['plugin-settings','own'])
  box = null
  const read = v.ctx.app.readFile
  v.ctx.app.readFile = async path => { controller.abort(); return read(path) }
  await h.action.run({text:'tree',trigger})
  assert.equal(box,null)
})
