// 两组手机首页均在内存中绘制。使用合账网页的本机模型和相册入口，不接触真实账户或截图。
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
const basic={samples,expected:{'零钱':31647,'余额':28463,'农业银行':153682,'工商银行':267435},total:'4,812.27'}
const detailed={
  samples:[
    {account:'零钱',title:'服务',amount:'68.42',theme:'#22a465',layout:'dark'},
    {account:'余额',title:'余额',amount:'0.00',theme:'#1777ed',layout:'history'},
    {account:'农业银行',title:'我的账户',amount:'386.25',theme:'#087764',layout:'debit'},
    {account:'工商银行',title:'余额查询服务',amount:'0.86',theme:'#c44448',layout:'notice'}
  ],
  expected:{'零钱':6842,'余额':0,'农业银行':38625,'工商银行':86},total:'455.53'
}

async function pictures(page,batch){
  const strings=await page.evaluate(data=>data.map(({account,title,amount,theme,layout})=>{
    const c=document.createElement('canvas')
    c.width=1284;c.height=2778
    const dark=layout==='dark'
    const g=c.getContext('2d'),ink=dark?'#eeeeee':'#19222d',muted=dark?'#b3b3b3':'#667283',white='#fff'
    const panel=dark?'#1e1e1e':white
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
    box(0,0,1284,2778,dark?'#101010':'#f2f4f7',0)
    if(layout==='history')box(0,0,1284,640,theme,0)
    const header=layout==='history'?white:ink
    label('09:41',155,85,48,'center',header,600)
    label('5G',1035,85,40,'center',header);box(1115,64,92,40,header,11)
    label(title,642,224,56,'center',header,600)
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
      label('￥'+amount,948,770,58,'center',dark?'#a6e6c2':white)
      box(34,939,1216,425,panel)
      label('金融理财',89,1016,45,'left',muted)
      grid(['信用卡还款','理财通','保险服务'],1158,3)
      box(34,1413,1216,664,panel)
      label('生活服务',89,1490,45,'left',muted)
      grid(['手机充值','生活缴费','城市服务','医疗健康','出行服务','公益'],1630,3)
      box(34,2127,1216,405,panel)
      label('交通出行',89,2205,45,'left',muted)
      grid(['打车出行','火车票','酒店'],2332,3)
    }else if(layout==='history'){
      // 没有“支付宝”字样。页面下方是旧流水，不能用其中任一非零金额替代顶部零余额。
      box(40,350,1204,1110,white)
      label('资金安全有保障',642,425,44,'center',theme)
      label('可用余额（元）',642,586,50)
      label(amount,642,748,118,'center',ink,600)
      box(82,1000,535,165,'#f7f8fa',82);box(667,1000,535,165,theme,82)
      label('提现',350,1082,56);label('充值',935,1082,56,'center',white)
      label('余额青春版 全新升级',218,1350,50,'left')
      label('去体验',1100,1350,43,'center',theme)
      box(40,1490,1204,315,white)
      grid(['转账','银行卡','亲情卡','生活费','小荷包'],1608,5)
      box(40,1860,1204,832,white)
      label('余额变动明细',86,1940,52,'left',ink,600)
      label('全部',1160,1940,44,'right',muted)
      const history=[
        ['余额宝-自动转入','-36.00','2026-05-20 14:32:10','0.00'],
        ['收钱码收款','+36.00','2026-05-20 14:32:09','36.00'],
        ['余额宝-自动转入','-12.00','2026-05-12 10:18:35','0.00']
      ]
      history.forEach(([name,value,date,balance],i)=>{
        const y=2090+i*219
        label(name,120,y,48,'left');label(value,1182,y,52,'right',value.startsWith('+')?'#e8801a':ink)
        label(date,120,y+80,40,'left',muted);label('余额 '+balance+'元',1182,y+80,40,'right',muted)
      })
    }else if(layout==='debit'){
      // 没有银行全称，广告内有其他数字，真正的可用余额在借记卡区域。
      box(50,348,1184,342,'#daf5ec')
      label('我是您的掌银助手',95,455,56,'left',theme,600)
      label('本月累计',820,425,37,'left',theme)
      label('8,134.60',820,490,43,'left',theme)
      label('看看这个月钱都花在哪儿了',95,568,42,'left',theme)
      label('【广告】',1190,638,36,'right',muted)
      label('借记卡',56,795,61,'left',ink,600)
      box(52,935,1180,588,white)
      label('I类 0000 **** 1111',100,1035,53,'left')
      label('查看/分享',790,1035,42,'center',theme);label('设置别名',1050,1035,48)
      label('人民币可用余额：',107,1195,48,'left');label(amount,531,1195,78,'left',ink,600)
      label('详情',1128,1298,46,'center',theme)
      for(const [i,name] of ['查询明细','我要转账','活钱理财'].entries())label(name,249+i*393,1450,50)
      label('信用卡',56,1620,61,'left',ink,600)
      box(52,1730,1180,476,white)
      label('一键办卡',642,1850,57);label('积分、权益、活动、优惠',642,1954,44,'center',muted)
      label('立即申请',642,2129,51)
    }else if(layout==='notice'){
      box(52,376,1180,611,theme,33)
      label('工商银行',217,482,58,'left',white,600)
      label('**** 2222',1160,482,52,'right',white)
      label('余额',113,701,49,'left',white);label('￥'+amount,1160,701,77,'right',white,600)
      label('明细查询',366,899,46,'center',white);label('余额变动提醒',956,899,46,'center',white)
      label('余额变动短信提醒',80,1215,47,'left')
      label('本服务由中国工商银行提供',642,2560,43,'center',muted)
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
  }),batch.samples)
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
  const errors=[],external=[]
  // 各组使用隔离的空账本，避免已有余额的时间校验影响自动填充测试。
  async function openBook(batch){
    if(p)await p.close()
    p=await browser.newPage({viewport:{width:428,height:926},deviceScaleFactor:1,isMobile:true,hasTouch:true})
    p.setDefaultTimeout(9000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))external.push(r.url())})
    await p.clock.setFixedTime(new Date('2026-06-14T12:00:00Z'))
    await p.goto(pathToFileURL(project('合账.html')).href)
    files=await pictures(p,batch)
  }
  const action=name=>p.locator('[data-act="'+name+'"]:visible').first()
  async function scan(batch,first){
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
    await title.filter({hasText:/^(导入结果|核对账单|核对余额|没有识别出账单|没有读到余额|请检查)$/}).waitFor({timeout:120000})
    const message=await p.locator('#sheet').innerText()
    assert.equal(await title.innerText(),'导入结果',message)
    const book=await p.evaluate(()=>BookStore.read())
    assert.equal(book.rows.length,0,'余额页不能新增收支流水')
    assert.equal(book.history.length,0,'余额页不能生成收支批次')
    assert.equal(book.balances?.length,4,message)
    assert.deepEqual(Object.fromEntries(book.balances.map(b=>[b.funding,b.cents])),batch.expected)
    assert.equal(await p.locator('#photoRows').count(),0,'服务页不能变成支出草稿')
    assert.match(message,first?/已更新 4 个账户/:/已跳过 4 条.*余额/)
    const summary=p.locator('#sheet .balanceResult')
    assert.equal(await summary.locator('b').count(),4)
    assert.equal(await summary.getByText('已保留').count(),first?0:4)
    for(const sample of batch.samples)assert.ok((await summary.innerText()).includes('¥'+sample.amount))
    assert.ok(message.includes('¥'+batch.total),message)
    await action('close').click()
    await p.locator('#sheet').waitFor({state:'hidden'})
    assert.equal(await p.locator('.total').innerText(),'¥'+batch.total)
    assert.equal(await p.locator('.assetRows button.assetLine').count(),4)
    return book
  }
  await openBook(detailed)
  await scan(detailed,true)
  await openBook(basic)
  const initial=await scan(basic,true)
  const repeated=await scan(basic,false)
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
  console.log('两组共八张账户首页合成图均已自动填充，合计正确，无新增流水，基础组重复导入四张均跳过。')
})().catch(async err=>{
  console.error(err)
  process.exitCode=1
  await diagnostics()
}).finally(async()=>{if(browser)await browser.close()})
