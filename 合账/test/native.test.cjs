const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Run the actual installable script, without rebuilding it or touching a real book.
const packagePath = path.resolve(__dirname, '../../合账.scriptable')
const source = JSON.parse(fs.readFileSync(packagePath, 'utf8')).script
const program = new vm.Script('(async () => {\n' + source + '\n})()', { filename: '合账.scriptable' })
const filename = '/Documents/Hezhang-Local-v1/book.json'

function phone() {
  const files = new Map(), dirs = new Set(['/Documents'])
  const writes = []
  const fm = {
    documentsDirectory: () => '/Documents',
    joinPath: path.posix.join,
    fileExists: p => files.has(p) || dirs.has(p),
    createDirectory: p => dirs.add(p),
    isDirectory: p => dirs.has(p),
    listContents: p => [...files.keys()].filter(f => path.posix.dirname(f) === p).map(f => path.posix.basename(f)),
    readString(p) {
      assert.ok(files.has(p), '读取不存在的文件 ' + p)
      return files.get(p)
    },
    writeString(p, s) { writes.push(p); files.set(p, s) },
    copy(p, q) { fm.writeString(q, fm.readString(p)) },
    move(p, q) { fm.copy(p, q); files.delete(p) },
    remove: p => files.delete(p)
  }

  async function run(arg,decide,{trace=[],failLoad=false}={}){
    const screens=[],notices=[]
    let completed=0,loads=0,shows=0
    const failure='模拟前台账本加载失败'
    class WebView {
      async loadHTML(html){
        trace.push('load')
        loads++
        assert.ok(html.includes('window.__initial=JSON.parse('),'完整界面须预载账本')
        if(failLoad)throw Error(failure)
        this.loaded=true
      }
      async present(){
        assert.ok(this.loaded)
        shows++
        this.shown=true
        trace.push('present')
        // 用户直接关闭完整界面，没有提交页面操作。
      }
      async evaluateJavaScript(){
        assert.ok(this.shown,'显示前不能调用页面脚本')
        return new Promise(()=>{})
      }
    }
    class Alert {
      constructor() { this.fields=[];this.actions=[] }
      addTextField(label,value) {this.fields.push(value||'');return {setDecimalPadKeyboard(){}}}
      addAction(s) {this.actions.push(s)}
      addCancelAction(s) {this.cancel=s}
      textFieldValue(i) {return this.fields[i]}
      async presentSheet(){return this.choose('sheet')}
      async presentAlert(){return this.choose('alert')}
      choose(kind){
        if(screens.length>15)throw Error('unexpected loop')
        screens.push(this)
        this.type=kind
        trace.push(this.title)
        if(failLoad&&this.title==='操作未完成'&&this.message===failure)return 0
        if(this.title==='操作未完成'||this.title.includes('版 · '))throw Error(this.message)
        return decide?decide(this,screens):-1
      }
    }
    await program.runInNewContext({
      config:{runsInApp:!arg,runsWithSiri:!!arg},args:{fileURLs:[],shortcutParameter:arg},
      FileManager:{local:()=>fm},Script:{complete(){completed++},setShortcutOutput(text){notices.push(text)}},
      WebView,
      UITable:class{constructor(){throw Error('不应创建 UITable')}},Alert
    },{timeout:3000})
    assert.equal(completed,1)
    assert.equal(loads,arg?0:1,'前台启动自动载入一次，快捷指令后台记账不打开页面')
    assert.equal(shows,arg||failLoad?0:1)
    return arg?notices:screens
  }
  async function open(choice=null,target='记一笔',params=['12.34','商户样例'],arg=null){
    let visits=0
    const screens=await run(arg,a=>{
      if(a.title.startsWith('合账 · ')){
        if(visits++||choice===null||target==='待核对')return -1
        const index=a.actions.findIndex(x=>x.includes(target))
        assert.notEqual(index,-1)
        return index
      }
      if(a.title.includes('待核对'))return target==='待核对'?choice:-1
      if(a.title==='记一笔'||a.title==='操作按钮记账'){a.fields=params;return choice}
      return -1
    })
    if(arg)return screens
    return screens.map(a=>[a.title,a.message,...a.actions])
  }
  return { open,run,files,writes }
}

test('空账本默认打开完整界面，关闭后才显示备用菜单', async () => {
  const app = phone()
  const trace=[]
  const menus=await app.run(null,null,{trace})
  assert.equal(menus.length,1)
  assert.equal(menus[0].type,'sheet')
  assert.match(menus[0].title,/^合账 · /)
  assert.deepEqual(trace,['load','present',menus[0].title])
  for (const keyword of ['记一笔', '导入账单', '完整界面']) {
    assert.ok(menus[0].actions.some(row => row.includes(keyword)), '缺少入口 ' + keyword)
  }
  assert.equal(app.files.has(filename), false)
})

test('完整界面载入失败会提示并回到备用菜单，仍能记一笔',async()=>{
  const app=phone(),trace=[]
  let added=false
  const screens=await app.run(null,a=>{
    if(a.title.startsWith('合账 · ')&&!added){
      const i=a.actions.findIndex(label=>label.includes('记一笔'))
      assert.notEqual(i,-1)
      return i
    }
    if(a.title==='记一笔'){
      a.fields=['5.20','校内书店']
      added=true
      return 0
    }
    return -1
  },{trace,failLoad:true})
  assert.deepEqual(trace.slice(0,2),['load','操作未完成'])
  assert.match(trace[2],/^合账 · /)
  assert.match(screens.at(-1).message,/5\.20/)
  const {rows}=JSON.parse(app.files.get(filename))
  assert.equal(rows.length,1)
  assert.equal(rows[0].merchant,'校内书店')
  assert.equal(rows[0].cents,520)
})

test('微信支出保存到本机账本，原生菜单刷新，重开时可看到同一笔金额', async () => {
  const app = phone()
  const tables = await app.open(0)
  assert.ok(tables.length >= 2, '保存后应重新展示菜单')
  assert.ok(tables.at(-1).some(s => s.includes('12.34')))
  const saved = app.files.get(filename)
  assert.ok(saved, '缺少本机 book.json')
  const { rows } = JSON.parse(saved)
  assert.equal(rows.length, 1)
  const { source, kind, cents, merchant } = rows[0]
  assert.deepEqual({ source, kind, cents, merchant },
    { source: '微信', kind: 'expense', cents: 1234, merchant: '商户样例' })
  const [reopened] = await app.open()
  assert.ok(reopened.some(s => s.includes('12.34')))
  assert.equal(app.files.get(filename), saved)
})

test('点击记一笔后取消输入，不写入本机账本或临时文件', async () => {
  const app = phone()
  await app.open(-1)
  assert.deepEqual(app.writes, [])
  assert.equal(app.files.has(filename), false)
})

test('用原生页面确认快捷指令支出，再开启智能入账，信息明确时直接保存', async () => {
  const app=phone()
  app.files.set(filename,JSON.stringify({v:1,rows:[],history:[],smartCapture:false}))
  const pay=amount=>app.open(null,'',[], '微信支付\n支付成功\n收款方：云杉咖啡\n￥'+amount+'\n完成\n付款方式：零钱')
  assert.match((await pay('13.50'))[0],/未开启/)
  const tables=await app.open(0,'待核对')
  assert.ok(tables[1].some(r=>r.includes('13.50')))
  assert.equal(JSON.parse(app.files.get(filename)).rows[0].funding,'零钱')
  assert.ok(!Array.from(app.files.keys()).some(f=>f.includes('draft-')))
  await app.open(0,'操作按钮记账')
  assert.match((await pay('26.60'))[0],/已记入/)
  assert.match((await pay('60.50'))[0],/已记入/)
  assert.deepEqual(JSON.parse(app.files.get(filename)).rows.map(r=>r.cents),[1350,2660,6050])
  assert.ok(!Array.from(app.files.keys()).some(f=>f.includes('draft-')))
})

test('原生补记支付宝收入和金额错误处理，保留已有记录',async()=>{
  const app=phone()
  await app.open(3)
  const saved=app.files.get(filename),r=JSON.parse(saved).rows[0]
  assert.equal(r.source,'支付宝')
  assert.equal(r.kind,'income')
  await assert.rejects(app.open(0,'记一笔',['0.001','食堂']),/正数金额/)
  assert.equal(app.files.get(filename),saved)
})

const draftFile='/Documents/Hezhang-Local-v1/draft-old.json'
const legacy={uid:'draft-old',merchant:'老街食堂',source:'微信',kind:'expense',date:'2026-03-08 10:30:31',cents:400,order:'',funding:'储蓄卡',reason:'仅普通消费支出可以直接保存。'}
test('旧版待核对单笔打开就弹出，取消不丢，重新选择、改金额、入账并重启',async()=>{
  const app=phone()
  app.files.set(draftFile,JSON.stringify(legacy))
  const trace=[]
  const first=await app.run(null,null,{trace})
  assert.match(first[0].title,/待核对/)
  assert.deepEqual(trace,[first[0].title,'load','present',first[1].title])
  assert.equal(first[0].fields[0],legacy.merchant)
  assert.equal(first[0].fields[1],'4.00')
  assert.equal(first[1].type,'sheet')
  assert.ok(app.files.has(draftFile))
  assert.ok(!app.files.has(filename))
  const screens=await app.run(null,(a,visited)=>{
    if(visited.length===1)return -1
    if(visited.length===2)return a.actions.findIndex(x=>x.includes('待核对'))
    if(visited.length===3){a.fields[1]='4.10';return 0}
    return -1
  })
  assert.equal(screens.length,4)
  assert.match(screens[3].message,/4\.10/)
  assert.ok(!app.files.has(draftFile))
  const b=JSON.parse(app.files.get(filename))
  assert.equal(b.rows.length,1)
  assert.equal(b.rows[0].cents,410)
  assert.equal(b.rows[0].funding,'储蓄卡')
  assert.deepEqual(b.seen,['draft-old'])
  assert.equal((await app.run()).length,1)
})
test('旧版未知平台允许补选支付宝，保留收入方向',async()=>{
  const app=phone()
  app.files.set(draftFile,JSON.stringify({...legacy,source:'',kind:'income'}))
  await app.run(null,a=>a.title.startsWith('合账')?-1:/选择平台|收支类型/.test(a.title)?1:0)
  const row=JSON.parse(app.files.get(filename)).rows[0]
  assert.equal(row.kind,'income')
  assert.equal(row.source,'支付宝')
})
// 图形页关闭后，用备用菜单继续处理列表和多份草稿。
function selectPending(decide){
  let opened=false
  return a=>{
    if(!a.title.startsWith('合账 · '))return decide(a)
    if(opened)return -1
    opened=true
    const choice=a.actions.findIndex(action=>action.includes('待核对'))
    assert.notEqual(choice,-1,'备用菜单应保留待核对入口')
    return choice
  }
}
test('多份单笔草稿和单行列表均直接打开完整界面，取消不写入',async()=>{
  for(const list of [false,true]){
    const app=phone(),trace=[]
    app.files.set(draftFile,JSON.stringify(list?{uid:'draft-old',type:'list',source:'微信',rows:[legacy]}:legacy))
    if(!list)app.files.set(draftFile.replace('old','extra'),JSON.stringify({...legacy,uid:'draft-extra',cents:900}))
    const screens=await app.run(null,selectPending(()=>-1),{trace})
    assert.deepEqual(trace.slice(0,2),['load','present'])
    assert.match(screens[0].title,/^合账 · /)
    assert.match(screens[1].title,/待核对/)
    assert.deepEqual(app.writes,[])
    assert.equal(app.files.size,list?1:2)
  }
})
test('旧版普通列表先打开完整界面，关闭后可从备用菜单核对',async()=>{
  const app=phone()
  app.files.set(draftFile,JSON.stringify({uid:'draft-old',type:'list',source:'微信',rows:[legacy,{...legacy,cents:800}]}))
  const trace=[]
  await app.run(null,selectPending(()=>0),{trace})
  assert.deepEqual(trace.slice(0,2),['load','present'])
  assert.deepEqual(JSON.parse(app.files.get(filename)).rows.map(r=>r.cents),[400,800])
})
test('合并多张卡片与详情时防止重复记账，取消核对保留整份草稿',async()=>{
  const app=phone()
  app.files.set(draftFile,JSON.stringify(legacy))
  await app.run(null,a=>a.title.startsWith('合账')?-1:0)
  const text='微信支付\n南门面馆\n使用零钱支付\n￥8.00\n账单详情>\n老街食堂\n使用测试银行储蓄卡(1234)支付\n¥4.00\n账单详情>\n我的账单\n支付服务\n优惠'
  const output=(await app.run(text))[0]
  assert.match(output,/8\.00、¥4\.00/)
  assert.match(output,/尚未入账/)
  assert.match((await app.run(text))[0],/没有重复添加/)
  const day='2026-03-08'
  let first=true
  const interrupted=await app.run(null,selectPending(a=>{
    if(!first)return -1
    first=false
    a.fields[2]=day
    return 0
  }))
  assert.match(interrupted[0].title,/^合账 · /)
  assert.match(interrupted[2].title,/待核对/)
  assert.equal(JSON.parse(app.files.get(filename)).rows.length,1)
  const reviewed=await app.run(null,selectPending(a=>{
    if(a.fields.length)a.fields[2]=day
    return 0
  }))
  assert.ok(reviewed.some(a=>a.title.includes('可能已记过')))
  const b=JSON.parse(app.files.get(filename))
  assert.deepEqual(b.rows.map(r=>r.cents),[400,800])
  assert.equal(b.rows[1].funding,'零钱')
  assert.equal(b.rows[1].date,day+' 00:00:00')
  assert.match(reviewed.at(-1).message,/12\.00/)
  assert.equal((await app.run()).length,1)
})
