// 四张手机首页均在内存中绘制。使用合账网页的本机模型和相册入口，不接触真实账户或截图。
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright')
const project=(...names)=>path.resolve(__dirname,'..',...names)
const samples=[
  {account:'零钱',title:'服务',amount:'316.47',theme:'#17a470'},
  {account:'余额',title:'余额',amount:'284.63',theme:'#1677ef'},
  {account:'农业银行',title:'中国农业银行',amount:'1,536.82',theme:'#007e72'},
  {account:'工商银行',title:'中国工商银行',amount:'2,674.35',theme:'#bb2f36'}
]
const expected={'零钱':31647,'余额':28463,'农业银行':153682,'工商银行':267435}

async function pictures(page){
  const strings=await page.evaluate(data=>data.map(({account,title,amount,theme})=>{
    const c=document.createElement('canvas')
    c.width=1284;c.height=2778
    const g=c.getContext('2d'),ink='#19222d',muted='#667283',white='#fff'
    function box(x,y,w,h,fill,r=30){
      g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill()
    }
    function label(text,x,y,size=48,align='center',color=ink,weight=400){
      g.font=weight+' '+size+'px "Microsoft YaHei","PingFang SC",sans-serif'
      g.textAlign=align;g.textBaseline='middle';g.fillStyle=color;g.fillText(text,x,y)
    }
    function grid(names,y,cols=4,step=228){
      const width=1160/cols
      for(const [i,name] of names.entries()){
        const x=62+(i%cols+.5)*width,cy=y+Math.floor(i/cols)*step
        const color=[theme,'#377ae4','#e2982c','#10a98a'][i%4]
        box(x-45,cy-45,90,90,color,i%2?45:23)
        box(x-23,cy-8,46,16,white,7)
        label(name,x,cy+102,42)
      }
    }
    function menu(names,selected){
      box(0,2480,1284,298,white,0)
      names.forEach((s,i)=>{
        const x=(i+.5)*1284/names.length,color=s===selected?theme:muted
        box(x-28,2538,56,56,color,17);label(s,x,2650,42,'center',color)
      })
    }
    box(0,0,1284,2778,'#f2f4f7',0)
    label('09:41',155,85,48,'center',ink,600)
    label('5G',1035,85,40);box(1115,64,92,40,ink,11)
    label(title,642,224,56,'center',ink,600)
    if(account==='零钱'){
      box(34,351,1216,538,theme,37)
      // 微信服务页没有“零钱”标签。收付款是与钱包并列的按钮，金额只显示在钱包下方。
      for(const x of [336,948]){
        box(x-70,460,140,108,white,21)
        box(x-59,471,118,86,theme,13)
        box(x-37,510,74,10,white,4)
      }
      label('收付款',336,658,57,'center',white)
      label('钱包',948,658,57,'center',white)
      label('￥'+amount,948,770,58,'center',white)
      box(34,939,1216,425,white)
      label('金融理财',89,1016,45,'left',muted)
      grid(['信用卡还款','理财通','保险服务'],1158,3)
      box(34,1413,1216,664,white)
      label('生活服务',89,1490,45,'left',muted)
      grid(['手机充值','生活缴费','城市服务','医疗健康','出行服务','公益'],1630,3)
      box(34,2127,1216,405,white)
      label('交通出行',89,2205,45,'left',muted)
      grid(['打车出行','火车票','酒店'],2332,3)
    }else if(account==='余额'){
      label('明细',1145,224,46)
      box(36,350,1212,688,white)
      label('余额（元）',97,485,52,'left')
      label(amount,97,665,116,'left',ink,600)
      box(100,809,509,154,theme,29);box(664,809,509,154,'#eaf2ff',29)
      label('充值',355,886,54,'center',white);label('提现',918,886,54,'center',theme)
      box(36,1091,1212,430,white)
      label('转入余额宝',106,1195,55,'left')
      label('让闲钱赚收益',106,1295,43,'left',muted)
      label('自动转入',106,1434,49,'left');label('未开启',1101,1434,43,'center',muted)
      box(36,1572,1212,615,white)
      label('常用服务',95,1670,48,'left')
      grid(['银行卡','转账','账单','帮助中心'],1880)
      label('支付宝余额服务由支付宝提供',642,2380,40,'center',muted)
    }else{
      const agri=account==='农业银行'
      box(35,342,1214,300,white)
      grid(['扫一扫','收付款','转账','我的账户'],448)
      box(35,694,1214,713,theme,45)
      label(agri?'借记卡（0000）':'储蓄卡（0000）',100,820,52,'left',white)
      label('一类账户',1118,820,44,'right',white)
      label(agri?'活期可用余额（元）':'人民币活期余额（元）',100,1007,52,'left',white)
      label(amount,100,1168,97,'left',white,600)
      label('查询明细',100,1323,45,'left',white)
      label('账户管理',1163,1323,45,'right',white)
      box(35,1454,1214,664,white)
      label('常用功能',96,1542,48,'left')
      grid(['存款','贷款','信用卡','生活缴费','理财','基金','养老金','全部'],1685)
      box(35,2163,1214,257,white)
      label('积分商城',94,2244,50,'left')
      label('可用积分  1280',94,2341,42,'left',muted)
      menu(['首页','财富','生活','我的'],'首页')
    }
    box(432,2724,420,16,ink,8)
    return c.toDataURL('image/png').split(',')[1]
  }),samples)
  return strings.map((s,i)=>({name:'wallet-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(s,'base64')}))
}

let browser,p,files=[]
async function diagnostics(){
  if(!p||p.isClosed())return
  console.error((await p.locator('#sheet').innerText().catch(()=>'' )).slice(0,1000))
  for(const [i,file] of files.entries()){
    const result=await p.evaluate(async data=>{
      if(!window.LocalOCR?.ready())return '本机识别包未启动'
      const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
      const text=await LocalOCR.read(new Blob([bytes],{type:'image/png'}))
      let snapshot
      try{snapshot=Balances.parse(text,new Date(),true)}catch(err){snapshot=err.message}
      return text+'\n余额解析 '+JSON.stringify(snapshot)
    },file.buffer.toString('base64')).catch(e=>e.message)
    console.error('合成图 '+(i+1)+' '+samples[i].account+'\n'+result)
  }
}
;(async()=>{
  browser=await chromium.launch({channel:'chrome',headless:true})
  p=await browser.newPage({viewport:{width:428,height:926},deviceScaleFactor:1,isMobile:true,hasTouch:true})
  p.setDefaultTimeout(9000)
  const errors=[],external=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))external.push(r.url())})
  await p.clock.setFixedTime(new Date('2026-06-14T12:00:00Z'))
  await p.goto(pathToFileURL(project('合账.html')).href)
  files=await pictures(p)
  const action=name=>p.locator('[data-act="'+name+'"]:visible').first()
  async function scan(first){
    if(first)await p.locator('#nav [data-act="import"]').click()
    else await action('accounts').click()
    const trigger=first?action('photos'):p.locator('#sheet [data-act="photos"]')
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),trigger.click()])
    assert.equal(chooser.isMultiple(),true)
    await chooser.setFiles(files)
    if(first){
      await action('pickModel').waitFor()
      await p.locator('#modelFile').setInputFiles(project('ocr','hezhang-ocr-v1.zip'))
    }
    const title=p.locator('#sheet-title:visible')
    await title.filter({hasText:/^(导入结果|核对账单|核对余额|没有识别出账单|请检查)$/}).waitFor({timeout:120000})
    const message=await p.locator('#sheet').innerText()
    assert.equal(await title.innerText(),'导入结果',message)
    const book=await p.evaluate(()=>BookStore.read())
    assert.equal(book.rows.length,0,'余额页不能新增收支流水')
    assert.equal(book.history.length,0,'余额页不能生成收支批次')
    assert.equal(book.balances?.length,4,message)
    assert.deepEqual(Object.fromEntries(book.balances.map(b=>[b.funding,b.cents])),expected)
    assert.equal(await p.locator('#photoRows').count(),0,'服务页不能变成支出草稿')
    assert.match(message,first?/已更新 4 个账户/:/已跳过 4 条.*余额/)
    if(first){
      const summary=p.locator('#sheet .balanceResult')
      assert.equal(await summary.locator('b').count(),4)
      for(const sample of samples)assert.ok((await summary.innerText()).includes('¥'+sample.amount))
      assert.match(message,/4,812\.27/)
    }
    await action('close').click()
    await p.locator('#sheet').waitFor({state:'hidden'})
    return book
  }
  const initial=await scan(true)
  assert.equal(await p.locator('.total').innerText(),'¥4,812.27')
  assert.equal(await p.locator('.assetRows button.assetLine').count(),4)
  const repeated=await scan(false)
  assert.deepEqual(repeated,initial)
  // 以下只替换读图输出，确保识别不足时页面预填且不提前修改账本。
  await p.evaluate(()=>{
    window.testRead=LocalOCR.read
    LocalOCR.read=async()=> '收付款 钱包\n¥46.28'
  })
  async function balancePicker(){
    await action('accounts').click()
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#sheet [data-act="photos"]').click()])
    await chooser.setFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from('test')})
  }
  await balancePicker()
  await p.locator('#sheet-title').filter({hasText:'核对余额'}).waitFor()
  assert.equal(await p.locator('#ba0').inputValue(),'46.28')
  assert.equal(await p.locator('.chooseBalance').inputValue(),'零钱')
  assert.equal(await p.locator('#photoRows').count(),0)
  assert.deepEqual(await p.evaluate(()=>BookStore.read()),initial)
  await action('close').click()
  await p.evaluate(()=>{LocalOCR.read=async()=> '微信支付\n支付成功\n收款方 星光百货\n¥64.00\n完成'})
  await balancePicker()
  await p.locator('#sheet-title').filter({hasText:'没有读到余额'}).waitFor()
  assert.match(await p.locator('#sheet').innerText(),/交易页/)
  assert.deepEqual(await p.evaluate(()=>BookStore.read()),initial)
  await p.evaluate(()=>{LocalOCR.read=window.testRead;delete window.testRead})
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('微信服务、支付宝余额、农行与工行四张手机比例合成图识别正确，无收支，重复导入四张均跳过。')
})().catch(async err=>{
  console.error(err)
  process.exitCode=1
  await diagnostics()
}).finally(async()=>{if(browser)await browser.close()})
