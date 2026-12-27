const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright'),vm=require('node:vm')
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'../合账.scriptable'),'utf8'))
assert.equal(pkg.script,fs.readFileSync(path.join(__dirname,'../合账.js'),'utf8'))
const mockFiles=new Map(),exported=[],events=[]
const screenshot=name=>p.screenshot({path:process.env.HEZHANG_NO_SNAPSHOTS?undefined:path.join(__dirname,name+'.png'),animations:'disabled'})
const ocrZip=path.join(__dirname,'../ocr/hezhang-ocr-v1.zip')
const ocrUrl='https://raw.githubusercontent.com/haunted-pickle-orbit/hezhang-ios/main/ocr/hezhang-ocr-v1.zip'
const requested=[]
let ocrAllowed=false,libraryAllowed=false
// Scriptable 的 Request 替身只能打开验收目录旁的静态包，不会发出 HTTP 请求。
class LocalRequest{
 constructor(url){
   this.url=url
   requested.push(url)
   if(!ocrAllowed||url!==ocrUrl)issues.push('非预期的识别包请求')
 }
 async load(){
   assert.equal(this.url,ocrUrl)
   assert.equal(this.method,'GET')
   assert.equal(this.body,undefined)
   assert.equal(this.headers,undefined)
   assert.equal(this.onRedirect(),null)
   assert.ok(ocrAllowed)
   this.response={statusCode:200}
   return {toBase64String:()=>fs.readFileSync(ocrZip).toString('base64')}
 }
}
const fm={
  libraryDirectory(){if(!libraryAllowed)throw Error('缓存目录暂不可读');return 'library'},
  joinPath:(a,b)=>a+'/'+b,documentsDirectory:()=>'documents',fileExists:p=>mockFiles.has(p),createDirectory:()=>{},listContents:p=>[...mockFiles.keys()].filter(s=>s.startsWith(p+'/')).map(k=>k.slice(p.length+1)),
  readString:p=>mockFiles.get(p),writeString:(p,v)=>mockFiles.set(p,v),move:(p,q)=>{mockFiles.set(q,mockFiles.get(p));mockFiles.delete(p)},
  remove:p=>mockFiles.delete(p),copy:(p,q)=>mockFiles.set(q,mockFiles.get(p)),fileSize:p=>fs.statSync(p).size/1024,read:p=>({toBase64String:()=>fs.readFileSync(p).toString('base64')}),fileName:p=>path.basename(p)
}
let browser,p,close,up,issues=[],headlessRun=false
const sample=path.join(__dirname,'样例')
fm.bookmarkExists=name=>{issues.push('意外查询书签 '+name);return false}
fm.bookmarkedPath=name=>{issues.push('意外访问书签 '+name);throw Error('不应访问书签')}
class WebView{
 async loadHTML(html){
   assert.ok(!headlessRun,'旧的定时导入参数不能启动后台解析')
   this.front=html.includes('window.__initial=JSON.parse(')
   this.shown=false
   // A new Scriptable WebView has its own JS realm. The worker and the main UI
   // use one Playwright page here, so remove previous globals and timers first.
   await p.goto('about:blank')
   await p.setContent(html)
   if(this.front){
     assert.equal(await p.locator('#starting').count(),0,'前台页面应在 loadHTML 内自行启动')
     assert.ok((await p.locator('#page').innerText()).trim(),'打开完整界面前应已生成账本内容')
   }
 }
 async evaluateJavaScript(src,callback){
   if(this.front!==false&&!this.shown){
     issues.push('在前台 WebView 呈现前调用了 evaluateJavaScript')
     assert.fail(issues.at(-1))
   }
   // Inspect the immediate value before Playwright can await it. WKWebView rejects Promise objects.
   return p.evaluate(({src,callback})=>new Promise((resolve,reject)=>{
     let running=true, early=false, value
     const receive=v=>{
       if(running){early=true;value=v;return}
       if(typeof v!=='string')return reject(Error('Scriptable callback must be a string'))
       resolve(v)
     }
     if(callback)window.completion=receive
     try{
       const result=(0,eval)(src)
       running=false
       if(result&&typeof result.then==='function')throw Error('Failed evaluating JavaScript: unsupported immediate Promise')
       if(typeof result!=='string'&&typeof result!=='boolean'&&typeof result!=='number'&&result!=null)throw Error('Unsupported immediate result')
       if(!callback)resolve(result)
       else if(early)receive(value)
     }catch(e){reject(e)}
   }),{src,callback})
 }
 present(){
   assert(!headlessRun)
   assert.equal(this.front,true,'只有预载账本的前台 WebView 可以呈现')
   this.shown=true
   return new Promise(r=>{close=r;up()})
 }
}
const run=async(arg='',fileURLs=[],native=null,dialogs=[])=>{
 let visits=0
 // 只模拟前台加载失败，备用菜单导入文件时的后台解析仍用真实页面。
 const View=native?class extends WebView{
   async loadHTML(html){
     if(html.includes('window.__initial=JSON.parse(')){
       native.failed++
       throw Error('模拟前台账本加载失败')
     }
     return super.loadHTML(html)
   }
 }:WebView
 class Alert{
   constructor(){this.title='';this.message='';this.actions=[];this.fields=[]}
   addAction(title){this.actions.push(title)}
   addDestructiveAction(title){this.addAction(title)}
   addCancelAction(){}
   addTextField(placeholder,value=''){
     this.fields.push(value)
     return {setDecimalPadKeyboard(){},setNumberPadKeyboard(){}}
   }
   textFieldValue(index){return this.fields[index]}
   async presentAlert(){return this.choose('alert')}
   async presentSheet(){return this.choose('sheet')}
   choose(method){
     assert(!headlessRun,'后台操作不可弹窗')
     const {title,message,actions}=this
     dialogs.push(title)
     assert.ok(dialogs.length<=10,'原生页面未能正常退出')
     if(native&&title==='操作未完成'){
       assert.match(message,/模拟前台账本加载失败/)
       native.warned=true
       return 0
     }
     if(native&&title==='核对账单'){
       native.info=message
       return native.choice
     }
     // 先取消自动核对，保留所有草稿，稍后在完整界面核对。
     if(!title.startsWith('合账')||title.includes('待核对'))return -1
     assert.equal(method,'sheet')
     assert.match(message,/净支出/)
     assert.ok(++visits<=(native?2:1),'关闭备用菜单应退出')
     if(!native)return -1
     native.screens.push(message)
     if(visits>1)return -1
     const label='导入账单'
     const index=actions.findIndex(action=>action.includes(label))
     assert.notEqual(index,-1,'原生首页应能进入'+label)
     return index
   }
 }
 return vm.runInNewContext('(async()=>{'+pkg.script+'\n})()',{
   WebView:View,Alert,Request:LocalRequest,FileManager:{local:()=>fm},DocumentPicker:{open:async()=>native.files,exportString:(body,name)=>exported.push({body,name})},
   config:{runsInApp:!headlessRun,runsWithSiri:headlessRun},args:{shortcutParameter:arg,fileURLs},Script:{complete:()=>{},setShortcutOutput:m=>events.push(m)}
 })
}
;(async()=>{
// 为旧版逐笔核对流程保留一份明确关闭智能入账的账本。
const bookPath='documents/Hezhang-Local-v1/book.json'
fm.writeString(bookPath,JSON.stringify({v:1,rows:[],history:[],smartCapture:false}))
// 与文件内的 09:12:03 相差一秒，避免命中同秒同店同额、同账户的确定重复规则。
await run('微信支付\n账单详情\n云杉咖啡\n-13.50\n支付时间 2026-12-25 09:12:04\n当前状态\n支付成功')
assert.equal(JSON.parse(fm.readString(bookPath)).rows.length,0)
await run('交易失败\n¥3.00');assert.ok(events[1].includes('未记账'))
browser=await chromium.launch({channel:'chrome',headless:true})
async function start(files=[],dialogs=[],localBlobs=false){
 p=await browser.newPage({viewport:{width:430,height:932},deviceScaleFactor:1,isMobile:true,hasTouch:true})
 await p.route(/^https?:/i,route=>route.abort())
 p.on('console',m=>{if(m.type()==='error')issues.push(m.text())})
 p.on('pageerror',err=>issues.push(err.message))
 p.on('request',r=>{if(!localBlobs||!r.url().startsWith('blob:'))issues.push(r.url())})
 p.setDefaultTimeout(3500)
 close=null
 const loaded=new Promise(r=>{up=r})
 const promise=run('',files,null,dialogs)
 await Promise.race([promise,loaded])
 assert.equal(typeof close,'function','启动时应自动打开完整界面')
 assert.ok(dialogs.every(title=>title.includes('待核对')),'完整界面出现前只允许弹出草稿核对')
 return async()=>{
   close();await promise
   if(!files.length)assert.match(dialogs.at(-1),/^合账 · /,'关闭完整界面后应出现备用菜单')
   await p.close()
 }
}
const a=act=>p.locator('[data-act="'+act+'"]').first().click()
const wait=word=>p.getByText(word).first().waitFor()
const settings=async action=>{
 await p.locator('#nav [data-act=more]').click()
 await p.locator('#sheet [data-act="'+action+'"]').click()
}
const singleDialogs=[]
let end=await start([],singleDialogs)
assert.equal(singleDialogs.length,1)
assert.match(singleDialogs[0],/待核对/)
await a('inbox');await a('openpending');await a('submit');await wait('缺少明确的扣款账户')
assert.equal(JSON.parse(fm.readString(bookPath)).rows.length,0)
await p.selectOption('#dfund','零钱');await a('submit');await wait('已记一笔');await end()
assert.equal(JSON.parse(fm.readString(bookPath)).rows[0].funding,'零钱')
assert.equal(JSON.parse(fm.readString('documents/Hezhang-Local-v1/book.json')).rows.length,1)
end=await start(['微信示例.xlsx','支付宝示例.csv'].map(x=>path.join(__dirname,'样例',x)))
await wait('默认不导入')
assert.equal(await p.locator('.fuzzy').count(),1)
assert.equal(await p.locator('.fuzzy').first().isChecked(),false)
await a('commit');await wait('65.85')
await p.waitForTimeout(80)
await settings('backup')
await p.waitForTimeout(220)
assert.equal(JSON.parse(exported[0].body).rows.length,10)
const backup=JSON.parse(exported[0].body)
assert.equal(backup.modelVersion,2)
assert.ok(backup.rows.some(r=>r.orderHash),'文件内有订单号时，备份保留去重所需的摘要')
for(const r of backup.rows){
 assert.ok(!Object.hasOwn(r,'order'))
 assert.doesNotMatch(r.id,/^(?:wx|ali|bank):t:/)
 if(r.orderHash)assert.match(r.orderHash,/^[a-f0-9]{64}$/)
 if(/^(?:wx|ali|bank):/.test(r.id))assert.match(r.id,/^(?:wx|ali|bank):(?:h:[a-f0-9]{64}|[rf]:[a-f0-9]{64}:\d+)$/)
}
await end()
end=await start()
await a('stats');await wait('22.96');await a('list');await wait('65.85')
await screenshot('手机模拟');await end()
// 显式传入表格后必须手动确认，撤销后重启不会自动重新导入。
mockFiles.clear()
const manualBook=JSON.stringify({v:1,rows:[],history:[],smartCapture:false})
fm.writeString(bookPath,manualBook)
end=await start(['微信示例.xlsx','支付宝示例.csv'].map(name=>path.join(sample,name)))
await p.locator('[data-act=commit]').waitFor()
assert.deepEqual([...mockFiles],[[bookPath,manualBook]],'确认前不能写入账本')
await a('commit');await wait('已新增 10 笔')
assert.equal(JSON.parse(fm.readString('documents/Hezhang-Local-v1/book.json')).rows.length,10)
await end()
end=await start();await wait('65.85');await a('import')
assert.deepEqual(await p.locator('#page .tools [data-act]').evaluateAll(items=>items.map(i=>i.dataset.act)),['photos','pick'])
assert.equal(await p.locator('#page [data-act=quick],[data-act=text],[data-act=schedule],#allowSync').count(),0)
assert.doesNotMatch(await p.locator('#page').innerText(),/定时导入|打开时自动导入|合账自动导入/)
await a('undo');await a('undoOK');await wait('已撤销');await end()
end=await start();assert.equal(await p.locator('.entry').count(),0);await end()
console.log('Manual import requires confirmation. Undo survives restart without bookmark access.')
// 新版快捷指令与列表核对。用内存文件系统，实际运行打包后的脚本。
mockFiles.clear()
const snap=async n=>{
 await p.evaluate(()=>Promise.all(document.getAnimations().filter(x=>x.effect?.getTiming().iterations!==Infinity).map(x=>x.finished.catch(()=>{}))))
 return screenshot(n)
}
const stored=()=>JSON.parse(fm.readString(bookPath))
const pendingRows=()=>[...mockFiles].filter(([name])=>/\/draft-[a-z0-9-]+\.json$/.test(name))
 .flatMap(([,json])=>{const draft=JSON.parse(json);return draft.rows||[draft]})
async function smart(enabled){
 await p.locator('#nav [data-act=more]').click()
 const input=p.locator('#sheet #smartCapture')
 assert.equal(await input.isChecked(),!enabled)
 await input.setChecked(enabled)
 await p.locator('#sheet').waitFor({state:'hidden'})
 assert.equal(stored().smartCapture!==false,enabled)
}
const fits=async()=>assert.equal(await p.evaluate(()=>[document.body,document.querySelector('#sheet')].every(el=>el.scrollWidth<=el.clientWidth+1)),true)
const qr='合账来源：微信\n支付成功\n收款方：云杉咖啡\n￥13.50\n付款方式：零钱\n完成'
const uncertain=money=>qr.split('\n').slice(1).join('\n').replace('13.50',money)
const alipay='支付宝\n付款成功\n实付金额：13.50元\n商户名称：云杉咖啡\n支付方式：花呗'
end=await start()
await snap('手机首次使用')
await p.emulateMedia({colorScheme:'dark'})
try{
 assert.equal(await p.evaluate(()=>matchMedia('(prefers-color-scheme: dark)').matches),true)
 await fits();await snap('新版空账本')
 await settings('demo');await p.locator('.entry').first().waitFor()
 assert.equal(await p.locator('#page .pulse').count(),0,'首页不重复统计图')
 assert.equal(await p.locator('button.assetLine:visible').count(),4)
 assert.equal(await p.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(244, 247, 252)')
 await p.locator('.extraAccounts summary').click()
 assert.equal(await p.locator('button.assetLine:visible').count(),6)
 await p.locator('.extraAccounts summary').click()
 assert.equal(await p.locator('#page .model').count(),0)
 await fits();await snap('新版首页')
 await p.locator('#nav [data-act=stats]').click()
 await wait('每日支出');await fits();await snap('新版统计')
 await a('list')
 await settings('exit');assert.equal(await p.locator('.entry').count(),0)
}finally{await p.emulateMedia({colorScheme:null})}
assert.equal(mockFiles.size,0,'浏览演示账本不应写入本机文件')
await settings('quick')
assert.equal(await p.locator('#sheet-title').innerText(),'操作按钮记账')
assert.equal(await p.locator('#qenable,#qlimit,[data-act=savequick]').count(),0)
assert.doesNotMatch(await p.locator('#sheet').innerText(),/单笔上限|超额/)
await fits();await snap('操作按钮设置')
await p.getByRole('button',{name:'知道了'}).click()
assert.equal(mockFiles.size,0,'查看操作按钮说明不写入账本')
// 已经开着账本，切去付款再回来。分别覆盖草稿、直接入账以及更新后继续保存。
await a('list')
await run(uncertain('77.00'))
await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
await wait('有 1 笔待核对')
await p.emulateMedia({colorScheme:'dark'})
await p.waitForFunction(()=>document.getElementById('toast').hidden)
await snap('待核对入口')
await p.emulateMedia({colorScheme:null})
await a('inbox');await a('openpending');await a('ignore')
await run(qr.replace('13.50','1.23'))
await a('list');await wait('1.23')
await a('detail');await a('delete');await a('deleteOK');await wait('已删除')
assert.equal(stored().rows.length,0)
await end()
await run(qr.split('\n'))
assert.equal(stored().rows.length,1)
await run(qr)
assert.equal(stored().rows.length,1)
assert.deepEqual(pendingRows().map(r=>r.cents),[1350])
await run(uncertain('88.00'))
assert.deepEqual(pendingRows().map(r=>r.cents).sort((x,y)=>x-y),[1350,8800])
await run('验证码 123456\n'+qr);assert.match(events.at(-1),/未记账/)
assert.equal(fm.listContents('documents/Hezhang-Local-v1').filter(n=>n.startsWith('draft-')).length,2)
end=await start()
await wait('有 2 笔待核对');await a('detail')
await p.selectOption('#editcat','学习');await p.check('#remember');await a('update');await wait('已更新')
await a('inbox');await a('openpending');await a('ignore');await wait('有 1 笔待核对')
await a('inbox');await a('openpending');await a('ignore');await end()
await run(alipay);assert.equal(stored().rows[1].category,'学习')
end=await start()
await smart(false)
await end()
const time=stored().rows[0].date.slice(11,16)
const text='微信支付\n全部账单\n云杉咖啡 -13.50\n今天 '+time+'\n校园食堂 -12.50\n今天 12:10\n城市地铁 -3.00\n今天 08:17'
await run(text)
assert.equal(stored().rows.length,2)
assert.equal(pendingRows().length,3)
end=await start()
await wait('有 3 笔待核对');await a('inbox');await a('openpending')
await wait('集中核对')
const repeated=p.locator('.photoRow').filter({hasText:'疑似重复'})
assert.equal(await repeated.count(),1)
assert.equal(await p.locator('.photoPick:checked').count(),2)
await a('photoAll')
assert.equal(await p.locator('.photoPick:checked').count(),0)
await a('photoAll')
assert.equal(await p.locator('.photoPick:checked').count(),2)
assert.equal(await repeated.locator('.photoPick').isChecked(),false,'全选不可选回疑似重复项')
await fits();await snap('列表核对')
assert.equal(await p.locator('[data-act=photoCommit]').isDisabled(),true)
await p.selectOption('#batchFund','农业银行')
assert.equal(await repeated.locator('.photoPick').isChecked(),false)
await p.locator('[data-act=editphoto]').filter({hasText:'校园食堂'}).click();await p.fill('#phCash','12.80')
await a('finishphoto');await wait('15.80')
await a('photoCommit');await wait('已导入 2 笔')
assert.equal(stored().rows.length,4)
assert.equal(stored().rows[2].cents,1280)
assert.deepEqual(stored().rows.slice(-2).map(r=>r.funding),['农业银行','农业银行'])
await end()
end=await start()
await wait('有 1 笔待核对')
await a('inbox');await a('openpending')
assert.equal(await p.locator('.photoPick').count(),1,'已修改金额并保存的行不能以旧金额重新出现')
assert.equal(await p.locator('.photoRow').filter({hasText:'疑似重复'}).count(),1)
await a('ignore')
assert.equal(await p.locator('[data-act=inbox]').count(),0)
await a('import');await a('undo');await a('undoOK');await wait('已撤销')
assert.equal(stored().rows.length,2)
await end()
await run(qr.replace('13.50','15.50'))
assert.deepEqual(pendingRows().map(r=>r.cents),[1550])
assert.equal(stored().rows.length,2)
end=await start()
await smart(true)
await end()
console.log('Quick recording, smart capture switch, pending queue, merchant memory, cross-source review, list edits, undo and restart passed.')
// 合成支付宝通知。时间按手机本地日历生成，月初的昨天允许落在上个月。
mockFiles.clear()
const localDay=offset=>{
 const d=new Date()
 d.setDate(d.getDate()+offset)
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
const today=localDay(0),yesterday=localDay(-1)
const card=(name,when,money)=>[name,when,'付款成功','￥'+money,'查看详情>','付款方式 农业银行储蓄卡(0000)'].join('\n')
const notifications=(...cards)=>['支付宝',...cards].join('\n')
const coffee=card('青杉咖啡','10:06','11.25'),tea=card('清河茶室','09:18','7.40')
const dinner=card('北门餐厅','昨天 22:49','22.50'),firstScreen=notifications(coffee,tea,dinner)
const entries=()=>stored().rows.map(r=>[r.merchant,r.cents,r.date]).sort((x,y)=>x[2].localeCompare(y[2]))
await run(firstScreen)
assert.deepEqual(entries(),[
 ['北门餐厅',2250,yesterday+' 22:49:00'],['清河茶室',740,today+' 09:18:00'],['青杉咖啡',1125,today+' 10:06:00']
])
assert.ok(stored().rows.every(r=>r.kind==='expense'&&r.source==='支付宝'&&r.funding==='农业银行储蓄卡'))
assert.equal(stored().smartCapture!==false,true)
const originalRows=stored().rows
await run(firstScreen)
await run(notifications(coffee))
const tailHash=require('node:crypto').createHash('sha256').update('card:0000').digest('hex')
assert.deepEqual(stored().rows,originalRows.map(r=>r.merchant==='青杉咖啡'?{...r,tailHash}:r),'重复凭证只补充尾号摘要，不重复入账')
assert.deepEqual(pendingRows(),[])
// 先记一张单卡，再传含旧单卡、新单卡与同店同额另一时刻的部分重叠屏。
const bookshop=card('南桥书店','10:20','16.28')
await run(notifications(bookshop))
assert.equal(stored().rows.length,4)
const later=card('青杉咖啡','10:42','11.25')
await run(notifications(later,bookshop,coffee))
assert.equal(stored().rows.length,5)
assert.deepEqual(entries().slice(-2),[['南桥书店',1628,today+' 10:20:00'],['青杉咖啡',1125,today+' 10:42:00']])
await run(['支付宝','付款成功','实付金额：16.28元','商户名称：南桥书店','付款时间 '+today+' 10:20:12','付款方式 农业银行储蓄卡(0000)'].join('\n'))
assert.equal(stored().rows.length,5,'同一笔详情与通知卡不重复入账')
assert.deepEqual(pendingRows(),[])
end=await start()
await p.locator('.entry').filter({hasText:'南桥书店'}).click()
assert.match(await p.locator('#sheet').innerText(),/16\.28/)
assert.ok((await p.locator('#sheet').innerText()).includes(today+' 10:20:12'))
assert.equal(stored().rows.find(r=>r.merchant==='南桥书店').timePrecision,'second')
assert.equal(await p.locator('#editfund').inputValue(),'农业银行储蓄卡')
await a('close')
await end()
await run(notifications(coffee,card('河畔面馆','11:01','12.00'),card('小城超市','11:02','68.80')))
assert.equal(stored().rows.length,7)
assert.deepEqual(entries().slice(-2),[['河畔面馆',1200,today+' 11:01:00'],['小城超市',6880,today+' 11:02:00']])
assert.deepEqual(pendingRows(),[])
end=await start()
assert.equal(await p.locator('[data-act=inbox]').count(),0)
assert.equal(await p.locator('.entry').filter({hasText:'小城超市'}).count(),1)
assert.equal(await p.locator('.entry').filter({hasText:'青杉咖啡'}).count(),2)
await end()
console.log('Alipay cards, default smart capture, detail/list overlap, separate visits and persisted amounts passed.')
// 微信消息卡片直接进入完整界面，日期缺失时要求确认。
mockFiles.clear()
const wxScreen=['微信支付','账单详情 >','橙云咖啡','使用测试银行储蓄卡 (0000) 支付','￥ 11.10',
  '账单详情 >','小舟餐厅','使用测试银行储蓄卡(0000)支付','¥ 6.05','账单详情 >','我的账单','支付服务','优惠'].join('\n')
await run(wxScreen)
assert.match(events.at(-1),/已识别 2 笔.*11\.10.*6\.05.*尚未入账/)
const legacyCards=new Map(mockFiles)
const dialogs=[]
end=await start([],dialogs)
assert.deepEqual(dialogs,[],'列表不应先弹出原生核对')
const savedCount=()=>fm.fileExists('documents/Hezhang-Local-v1/book.json')?stored().rows.length:0
assert.equal(savedCount(),0,'打开待核对列表不能新增支出')
await wait('有 2 笔待核对');await a('inbox');await a('openpending')
await wait('集中核对')
const includes=p.locator('.photoPick'),dateConfirm=p.locator('[data-act=albumDay]'),addCards=p.locator('[data-act=photoCommit]')
assert.equal(await includes.count(),2)
await includes.first().check();await includes.last().check()
assert.equal(await p.locator('.photoPick:checked').count(),2)
assert.match(await p.locator('#photoSum').textContent(),/净支出.*17\.15/)
assert.equal(await dateConfirm.isVisible(),true)
assert.equal(await addCards.isDisabled(),true,'缺少日期确认时禁止入账')
await includes.last().uncheck()
assert.match(await p.locator('#photoSum').textContent(),/净支出.*11\.10/)
await includes.last().check()
assert.equal(await p.locator('.photoRow').filter({hasText:'待核日期'}).count(),2)
assert.equal(await addCards.isDisabled(),true)
assert.equal(savedCount(),0)
await dateConfirm.click()
assert.equal(await dateConfirm.count(),0)
assert.equal(await addCards.isDisabled(),true,'日期确认后还需明确储蓄卡所属银行')
assert.equal(savedCount(),0)
await p.selectOption('#batchFund','工商银行')
assert.equal(await p.locator('.photoRow').filter({hasText:'工商银行'}).count(),2)
assert.equal(await addCards.isEnabled(),true)
await addCards.click();await wait('已导入 2 笔')
assert.deepEqual(stored().rows.map(r=>[r.source,r.kind,r.merchant,r.cents,r.funding]),[
  ['微信','expense','橙云咖啡',1110,'工商银行'],['微信','expense','小舟餐厅',605,'工商银行']
])
await end()
end=await start()
await wait('17.15')
assert.equal(await p.locator('[data-act=inbox]').count(),0)
await end()
console.log('WeChat message cards, direct list review, explicit date confirmation, totals and restart passed.')
// 升级前的卡片草稿没有 smartList。支持旧版核对入口且不能绕过日期确认。
const currentCards=new Map(mockFiles)
mockFiles.clear()
for(const [name,json] of legacyCards){
 if(!/\/draft-.*\.json$/.test(name)){fm.writeString(name,json);continue}
 const draft=JSON.parse(json)
 assert.equal(draft.cards,true)
 delete draft.smartList
 fm.writeString(name,JSON.stringify(draft))
}
end=await start()
await a('inbox');await a('openpending');await wait('核对微信支付卡片')
const legacyBoxes=p.locator('.include'),dates=p.locator('#lconfirmdate'),saveCards=p.locator('[data-act=addlist]')
assert.equal(await legacyBoxes.count(),2)
await legacyBoxes.first().check();await legacyBoxes.last().check()
assert.match(await p.locator('#ltotal').textContent(),/已选 2 笔.*17\.15/)
assert.equal(await dates.isChecked(),false)
assert.equal(await saveCards.isDisabled(),true)
await dates.check()
assert.equal(await saveCards.isEnabled(),true)
await legacyBoxes.last().uncheck()
assert.match(await p.locator('#ltotal').textContent(),/已选 1 笔.*11\.10/)
await legacyBoxes.last().check()
assert.equal(await dates.isChecked(),false,'改选记录后须重新核对日期')
assert.equal(await saveCards.isDisabled(),true)
assert.equal(savedCount(),0)
await a('close');await end()
mockFiles.clear()
for(const [name,data] of currentCards)fm.writeString(name,data)
// 旧快捷指令只能收到停用提示。即使旧账本的授权仍在，也不读取文件夹或写入草稿。
const legacyBook={...stored(),scheduleEnabled:true,consumed:['old-stamp']}
fm.writeString('documents/Hezhang-Local-v1/book.json',JSON.stringify(legacyBook))
const beforeLegacy=[...mockFiles]
headlessRun=true
try{
 for(const command of ['定时导入',' 预检账单 ',['定时导入']]){
   const count=events.length
   await run(command)
   assert.equal(events.length,count+1)
   assert.match(events.at(-1),/已停用.*手动/)
   assert.deepEqual([...mockFiles],beforeLegacy)
 }
}finally{headlessRun=false}
end=await start()
await wait('17.15')
assert.equal(await p.evaluate(()=>typeof window.runSchedule),'undefined')
await end()
assert.deepEqual([...mockFiles],beforeLegacy)
console.log('Obsolete shortcut commands were rejected without importing or changing the old book.')
mockFiles.clear()
fm.writeString(bookPath,JSON.stringify({v:1,rows:[],history:[],smartCapture:false}))
await run(qr)
await run(alipay)
await run('微信支付\n账单详情\n校园书店\n-12.00\n支付成功')
const multipleDialogs=[]
end=await start([],multipleDialogs)
assert.deepEqual(multipleDialogs,[],'多份草稿应直接进入完整界面')
await wait('有 3 笔待核对');await a('inbox');await wait('已选 2 笔');await fits()
await snap('集中核对')
await a('allpending')
assert.equal(await p.locator('.photoPick').count(),3)
await fits()
await a('close')
await a('inbox')
assert.equal(await p.locator('.pickdraft:checked').count(),2)
await a('draftAll')
assert.equal(await p.locator('.pickdraft:checked').count(),0)
assert.equal(await p.locator('[data-act=commitInbox]').isDisabled(),true)
await a('draftAll')
assert.equal(await p.locator('.pickdraft:checked').count(),2)
await p.locator('.pickdraft').first().uncheck();await wait('已选 1 笔')
await p.locator('.pickdraft').first().check();await a('commitInbox')
await wait('已记 2 笔');await wait('有 1 笔待核对')
assert.equal(stored().rows.length,2);assert.deepEqual(stored().rows.map(r=>r.funding).sort(),['零钱','花呗'].sort())
await end()
end=await start();await wait('有 1 笔待核对')
await a('inbox');await a('openpending');await a('ignore');await a('stats')
await wait('钱从哪里扣');await p.locator('[data-act=fund][data-val="花呗"]').click()
assert.equal(await p.locator('.entry').count(),1)
await a('detail');await wait('集中核对')
await p.fill('#revisedname','悦来咖啡');await p.fill('#revisedcents','14.50');await p.selectOption('#editfund','信用卡')
await a('update');await wait('已更新');await a('clear');await wait('28.00')
await end()
assert.equal(stored().rows.find(r=>r.merchant==='悦来咖啡').funding,'信用卡')
const old={v:1,rows:[{id:'single:old',source:'支付宝',date:'2026-10-10 12:00:00',kind:'income',note:'单笔详情',cents:190,category:'其他',merchant:'式'}],history:[]}
mockFiles.clear();fm.writeString('documents/Hezhang-Local-v1/book.json',JSON.stringify(old))
end=await start()
await wait('有一笔旧记录');await a('detail');await wait('旧版可能')
await p.fill('#revisedname','小区便利店');await p.selectOption('#editkind','expense');await a('update');await wait('已更新')
assert.equal(stored().rows[0].kind,'expense')
assert.equal(await p.getByText('有一笔旧记录',{exact:false}).count(),0)
await end()
console.log('Batch confirmation, retained checks, method filter, edits and legacy correction passed')
// Treat markup, JSON separators and JS replacement patterns in merchant names as plain text.
const merchant='样例 </script><script type="application/json" id="merchant-probe">{}</script> $& $$ $` $\' $1 " \\ \u2028\u2029'
const special={...old,rows:[{...old.rows[0],merchant}]}
mockFiles.clear();fm.writeString('documents/Hezhang-Local-v1/book.json',JSON.stringify(special))
end=await start()
assert.equal(await p.locator('#merchant-probe').count(),0)
assert.equal(await p.locator('.entry .grow b').first().textContent(),merchant)
assert.equal(stored().rows[0].merchant,merchant)
await end()
console.log('Preloaded merchant names survived HTML, JSON and replacement text escaping')
mockFiles.clear()
fm.writeString(bookPath,manualBook)
p=await browser.newPage()
p.on('request',r=>issues.push(r.url()))
for(const choice of [-1,0]){
 const native={choice,files:['微信示例.xlsx','支付宝示例.csv'].map(n=>path.join(sample,n)),screens:[],failed:0,warned:false}
 await run('',[],native)
 assert.equal(native.failed,1,'启动时应尝试加载一次完整界面')
 assert.equal(native.warned,true,'加载失败后应告知用户再返回备用菜单')
 assert.match(native.info,/新增 10 笔/)
 assert.match(native.info,/65\.85/)
 assert.equal(native.screens.length,2)
 if(choice===-1)assert.deepEqual([...mockFiles],[[bookPath,manualBook]])
 else{
   assert.match(native.screens[1],/65\.85/)
   assert.equal(stored().rows.length,10)
 }
}
await p.close()
console.log('Fallback menu after WebView load failure, manual XLSX + CSV preview, cancel and commit passed.')
// 保留刚导入的账本。识别包桥接在同一进程使用独立的模拟 Library 目录。
const beforeOcr=[...mockFiles]
const bookFiles=()=>[...mockFiles].filter(([name])=>!name.startsWith('library/Hezhang-OCR-v1/'))
const bridge=(op,data)=>p.evaluate(([op,data])=>window.BookStore.post(op,data),[op,data])
const expectedParts=Math.ceil(Math.ceil(fs.statSync(ocrZip).size/3)*4/524288)
async function verifyPack(mode,copyLocal=false){
 return p.evaluate(async({mode,copyLocal})=>{
   const post=window.BookStore.post,engine=window.LocalOCR
   const count=await post('ocrOpen',mode)
   const width=524288,bytes=new Uint8Array(engine.size),parts=[]
   let offset=0,verified=false
   try{
     for(let i=0;i<Number(count);i++){
       const part=await post('ocrPart',i)
       if(!part.length||part.length>width||i<Number(count)-1&&part.length!==width)throw Error('分片长度不符')
       if(copyLocal)parts.push(part)
       const chunk=atob(part)
       for(let n=0;n<chunk.length;n++)bytes[offset++]=chunk.charCodeAt(n)
     }
     if(offset!==bytes.length)throw Error('识别包字节数不符')
     engine.verify(bytes)
     verified=true
   }finally{await post('ocrFinish',verified)}
   // 复用已核验的片段模拟本机选包，不把 ZIP 本体作为 Playwright 测试结果传回。
   if(copyLocal){
     await post('ocrStart',parts.length)
     for(const part of parts)await post('ocrAppend',part)
     await post('ocrFinish',true)
   }
   return count
 },{mode,copyLocal})
}
assert.deepEqual(requested,[],'普通记账操作不应请求识别包')
end=await start()
await assert.rejects(bridge('ocrOpen','cache'),/识别包/)
assert.equal(await bridge('refresh'),'', '缓存不可用时账本仍能刷新')
libraryAllowed=true
assert.equal(await bridge('ocrOpen','cache'),'')
await assert.rejects(bridge('ocrOpen','https://invalid.example/'),/识别包/)
await assert.rejects(bridge('ocrStart',65),/识别包/)
assert.deepEqual(requested,[])
ocrAllowed=true
try{assert.equal(await verifyPack('download',true),String(expectedParts))}
finally{ocrAllowed=false}
assert.deepEqual(requested,[ocrUrl])
assert.deepEqual(bookFiles(),beforeOcr)
const cached=[...mockFiles.keys()].sort()
// 按取消、部分写入、关闭窗口三条路径验证旧包不丢失。
await bridge('ocrStart',1)
await bridge('ocrAppend','UEsDBA==')
await bridge('ocrFinish',false)
await bridge('ocrStart',2)
await assert.rejects(bridge('ocrFinish',true),/识别包/)
assert.deepEqual([...mockFiles.keys()].sort(),cached)
await bridge('ocrStart',1)
await bridge('ocrAppend','UEsDBA==')
await end()
assert.deepEqual([...mockFiles.keys()].sort(),cached)
// 已有旧缓存时模拟一次未命中。选取真实 ZIP 后，任一目录的缓存分片均无法写入。
// 关闭自动入账，核对页展示真模型的识别结果，只允许保存待核对字段和轮换备份。
async function verifyLocalPackFallback(){
 const originalBook=fm.readString(bookPath),{fileExists,writeString}=fm
 const requests=requested.slice()
 writeString(bookPath,JSON.stringify({...stored(),smartCapture:false}))
 const previous=new Map(mockFiles)
 const previousPath='documents/Hezhang-Local-v1/previous.json'
 let failures=0
 try{
   const finish=await start([],[],true)
   assert.equal(await p.evaluate(()=>LocalOCR.ready()),false)
   const image=await p.evaluate(()=>{
     const canvas=document.createElement('canvas')
     canvas.width=1080;canvas.height=1210
     const ctx=canvas.getContext('2d')
     ctx.fillStyle='#141517';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#fff'
     const lines=['支付宝','付款成功','收款方  河畔书店','订单金额 ¥28.00','实付金额 ￥25.05',
       '付款时间 2026-12-20 10:11:12','付款方式  工商银行储蓄卡','支付宝交易号 ALI000123']
     lines.forEach((text,i)=>{
       ctx.font=(i===4?58:48)+'px "Microsoft YaHei","PingFang SC",sans-serif'
       ctx.fillText(text,80,110+140*i,920)
     })
     return canvas.toDataURL('image/png').split(',')[1]
   })
   fm.fileExists=name=>!name.endsWith('/current')&&fileExists(name)
   await a('import')
   const [album]=await Promise.all([p.waitForEvent('filechooser'),a('photos')])
   await album.setFiles({name:'synthetic-payment.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')})
   await p.locator('#sheet [data-act=pickModel]').waitFor({timeout:15000})
   fm.fileExists=fileExists
   fm.writeString=(name,value)=>{
     if(name.endsWith('.b64')){failures++;throw Error('模拟缓存分片无法写入')}
     writeString(name,value)
   }
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),a('pickModel')])
   assert.equal(await picker.element().getAttribute('id'),'modelFile')
   await picker.setFiles(ocrZip)
   await p.locator('#photoRows .photoRow').first().waitFor({timeout:120000})
   assert.ok(failures>0,'必须真实触发缓存写入失败')
   assert.equal(await p.evaluate(()=>LocalOCR.ready()),true)
   const rows=p.locator('#photoRows .photoRow')
   assert.equal(await rows.count(),1)
   const line=await rows.first().innerText()
   for(const field of ['河畔书店','25.05','工商银行储蓄卡','2026-12-20 10:11'])assert.ok(line.includes(field),line)
   const notice=await p.locator('#sheet').innerText()
   assert.match(notice,/本次/)
   assert.match(notice,/ZIP/i)
   await a('close')
   await finish()
   assert.deepEqual(requested,requests,'选择本机包不应触发下载')
   assert.deepEqual(issues,[])
   assert.deepEqual([...mockFiles.keys()].sort(),[...previous.keys()].sort())
   for(const [name,value] of previous)if(name!==bookPath&&name!==previousPath)
     assert.ok(mockFiles.get(name)===value,'旧缓存和升级备份应保持不变：'+name)
   assert.equal(mockFiles.get(previousPath),previous.get(bookPath))
   const {reviewQueue,...remainder}=stored()
   assert.deepEqual(remainder,JSON.parse(previous.get(bookPath)))
   assert.equal(reviewQueue.length,1)
   assert.equal(reviewQueue[0].rows.length,1)
   const [draft]=reviewQueue[0].rows
   assert.equal(draft.cents,2505)
   assert.match(draft.photoKey,/^[a-f0-9]{64}-\d+$/)
   assert.doesNotMatch(JSON.stringify(reviewQueue),/ALI000123|data:image|base64/)
 }finally{
   fm.fileExists=fileExists
   fm.writeString=writeString
   writeString(previousPath,previous.get(previousPath))
   writeString(bookPath,originalBook)
 }
}
await verifyLocalPackFallback()
console.log('Verified local ZIP runs offline OCR after cache write failure and preserves previous data.')
end=await start()
assert.equal(await verifyPack('cache'),String(expectedParts))
assert.deepEqual(requested,[ocrUrl],'重开读缓存时不能再次下载')
assert.deepEqual(bookFiles(),beforeOcr)
await end()
console.log('OCR package verified via local Request mock, chunk transfer, cache restart, failed replacements and ledger isolation passed.')
assert.deepEqual(issues,[])
// 在查看往月时模拟另一个快捷指令刚写入账本，刷新不得重置到最新月份。
mockFiles.clear()
const sampleRow={id:'recent',date:'2025-10-02 11:15:00',kind:'expense',cents:2380,merchant:'清泉书屋',source:'微信',category:'学习',note:''}
const oldRow={...sampleRow,id:'old',date:'2025-09-30 18:20:00',cents:1725}
fm.writeString(bookPath,JSON.stringify({v:1,rows:[oldRow,sampleRow],history:[]}))
end=await start()
await a('prevmonth')
await wait('2025年9月')
fm.writeString(bookPath,JSON.stringify({v:1,rows:[oldRow,sampleRow,{...sampleRow,id:'another',date:'2025-11-03 10:04:02'}],history:[]}))
await p.locator('#nav [data-act=list]').click()
await wait('账本已刷新')
assert.equal(await p.locator('header .period').innerText(),'2025年9月')
assert.equal(await p.locator('.total').innerText(),'—')
assert.deepEqual(await p.locator('.periods b').allInnerTexts(),['¥0.00','¥17.25','-¥17.25'])
await a('nextmonth');await a('nextmonth')
assert.equal(await p.locator('header .period').innerText(),'2025年11月')
assert.equal(await p.locator('.total').innerText(),'—')
assert.deepEqual(await p.locator('.periods b').allInnerTexts(),['¥0.00','¥23.80','-¥23.80'])
await end()
assert.deepEqual(issues,[])
mockFiles.clear()
await run('微信零钱 125.00\n支付宝余额 75.00\n农业银行\n账户余额 350.00\n工商银行\n账户余额 250.00\n更新时间 2025-03-01 10:30:00')
assert.match(events.at(-1),/不计收入.*微信零钱 ¥125.00.*支付宝余额 ¥75.00.*农业银行 ¥350.00.*工商银行 ¥250.00.*合计约 ¥800.00/s)
assert.equal(stored().rows.length,0)
assert.equal(stored().balances.length,4)
const payin='工商银行\n动账通知\n入账时间 2025-03-10 11:22:33\n交易摘要 活期结息\n入账金额 +1.16\n入账账户 工商银行储蓄卡(0000)\n可用余额 ¥983.00'
await run(payin)
assert.match(events.at(-1),/工商银行 收入 ¥1\.16.*工商银行余额已更新至 ¥983\.00.*收入合计 ¥1\.16/)
assert.equal(stored().balances.find(b=>b.funding==='工商银行').anchorId,stored().rows[0].id)
await run(payin)
assert.match(events.at(-1),/重复/)
assert.equal(stored().rows.length,1)
await run('合账来源：农业银行\n我的账户\n账户余额 450.00\n更新时间 2025-03-12 10:30:00')
assert.match(events.at(-1),/农业银行 ¥450\.00.*工商银行 ¥983\.00.*合计约 ¥1633\.00/s)
end=await start()
await a('accounts')
await wait('我的账户')
assert.match(await p.locator('#sheet').innerText(),/¥1,633\.00/)
await a('close')
await end()
await run('余额（元）\n275.00')
assert.match(events.at(-1),/¥275\.00.*选择余额账户/)
assert.equal(stored().balanceHints.length,1)
assert.equal(stored().balances.find(b=>b.funding==='余额').cents,7500)
end=await start()
await a('balanceHint')
await p.locator('#sheet [data-act=assignBalance][data-val="余额"]').click()
await wait('我的账户')
assert.match(await p.locator('#sheet').innerText(),/¥1,833\.00/)
assert.equal(await p.locator('#page .total').innerText(),'¥1,833.00')
assert.equal(stored().balanceHints.length,0)
assert.equal(stored().balances.find(b=>b.funding==='余额').cents,27500)
assert.equal(stored().rows.length,1,'确认余额不再生成一笔收入')
await a('close')
await end()
assert.deepEqual(issues,[])
console.log('Phone host simulation passed: single text draft + failure handling, native import / ambiguous match, persisted 10, export 10, restart, no network calls.')
await browser.close()
})().catch(async err=>{console.error(err);if(p&&!p.isClosed())console.error((await p.locator('body').innerText()).slice(-620));if(browser)await browser.close();process.exitCode=1})
