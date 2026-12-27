// 端到端使用离线识别包读合成截图。数据均为虚构，不请求外部站点。
const {chromium}=require('playwright')
const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
const project=(...names)=>path.resolve(__dirname,'..',...names)
const url=pathToFileURL(project('合账.html')).href
const model=project('ocr','hezhang-ocr-v1.zip')
const examples=[
  ['微信支付','钱包','零钱','125.50','零钱通','15.00'],
  ['中国农业银行','我的账户','储蓄卡','账户余额','700.00','更新时间 2025-01-01 10:30:00'],
  ['中国工商银行','我的账户','借记卡','账户余额','500.00'],
  ['支付宝','我的','总资产 1600.00','余额','100.00'],
  ['微信支付','收款成功','收款金额 18.50元','付款方 星空科技','收款账户 零钱','收款时间 2026-04-02 13:45:20']
]
async function images(p){
  const data=await p.evaluate(items=>items.map((lines,i)=>{
    const c=document.createElement('canvas')
    c.width=1080;c.height=160*lines.length+80
    const context=c.getContext('2d')
    context.fillStyle=i%2?'#191919':'#fff';context.fillRect(0,0,c.width,c.height)
    context.fillStyle=i%2?'#fff':'#151515'
    for(const [j,line] of lines.entries()){
      context.font=(/^\d/.test(line)?64:50)+'px "Microsoft YaHei","PingFang SC",sans-serif'
      context.fillText(line,65,130+j*160,950)
    }
    return c.toDataURL('image/png').split(',')[1]
  }),examples)
  return data.map((b,i)=>({name:'mock'+i+'.png',mimeType:'image/png',buffer:Buffer.from(b,'base64')}))
}
let browser,p
;(async()=>{
  browser=await chromium.launch({channel:'chrome',headless:true})
  p=await browser.newPage({viewport:{width:430,height:932},isMobile:true,hasTouch:true,deviceScaleFactor:1,colorScheme:'dark'})
  const errors=[],external=[]
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))external.push(r.url())})
  const action=name=>p.locator('[data-act="'+name+'"]:visible').first()
  const click=name=>action(name).click()
  const stored=()=>p.evaluate(()=>BookStore.read())
  const sheet=p.locator('#sheet')
  const title=t=>p.locator('#sheet-title:visible').filter({hasText:t}).waitFor({timeout:60000})
  const close=async()=>{await click('close');await sheet.waitFor({state:'hidden'})}
  await p.clock.setFixedTime(new Date('2026-04-03T12:00:00Z'))
  await p.goto(url)
  await click('accounts')
  assert.equal(await p.locator('.accountItem .muted').count(),6)
  const files=await images(p)
  await p.locator('#album').setInputFiles(files)
  await action('pickModel').waitFor()
  await p.locator('#modelFile').setInputFiles(model)
  await title(/核对余额|导入结果|没有识别|请检查|核对账单/)
  assert.equal(await p.locator('#sheet-title').innerText(),'导入结果')
  assert.match(await sheet.innerText(),/已更新 5 个账户/)
  assert.match(await sheet.innerText(),/1,440\.50/)
  assert.match(await sheet.innerText(),/收入 ¥18\.50/)
  await close()
  let b=await stored()
  assert.equal(b.rows.length,1)
  assert.equal(b.rows[0].funding,'零钱')
  assert.equal(b.balances.length,5)
  assert.equal(b.balances.find(r=>r.funding==='农业银行').cents,70000)
  await click('accounts')
  await title('我的账户')
  assert.match(await sheet.innerText(),/1,440\.50/)
  await p.screenshot({path:path.join(__dirname,'账户.png')})
  const select=f=>p.locator('[data-act="editBalance"][data-val="'+f+'"]').click()
  await select('农业银行')
  await p.locator('.balanceManual summary').click()
  await p.locator('#balanceAmount').fill('0.00')
  await click('setBalance')
  await title('我的账户')
  assert.match(await sheet.innerText(),/740\.50/)
  await select('农业银行')
  await click('restoreBalance')
  await title('我的账户')
  assert.match(await sheet.innerText(),/1,440\.50/)
  await close()
  const book=await stored()
  await p.evaluate(async b=>{
    b.rows.push(...[['微信','农业银行',520],['支付宝','农业银行储蓄卡',625],['银行','工商银行',1250]].map(([source,funding,cents],i)=>({
      id:'sample'+i,source,funding,cents,merchant:'测试商户'+i,date:'2026-04-01 12:00:00',kind:i===2?'income':'expense',category:i===2?'收入':'学习',note:''
    })))
    await BookStore.write(b)
  },book)
  await p.reload()
  await titleHome()
  async function titleHome(){
    await p.locator('.assetRows').waitFor()
    assert.match(await p.locator('.cap').innerText(),/总资产/)
    assert.equal(await p.locator('.total').innerText(),'¥1,429.05')
  }
  const agri=p.locator('button.assetLine[data-val="农业银行"]')
  assert.equal(await agri.count(),1)
  assert.deepEqual(await agri.locator('b').allTextContents(),['¥688.55','¥11.45'])
  await p.screenshot({path:path.join(__dirname,'账户总览.png'),animations:'disabled'})
  await click('prevmonth')
  assert.match(await p.locator('.cap').innerText(),/月末总资产/)
  assert.equal(await p.locator('.total').innerText(),'¥700.00')
  assert.match(await p.locator('.assetNote').innerText(),/缺少/)
  assert.deepEqual(await agri.locator('b').allTextContents(),['¥700.00','¥0.00'])
  await click('nextmonth')
  await agri.click()
  assert.equal(await p.locator('.entry').count(),2)
  assert.equal(await p.locator('.total').innerText(),'¥11.45')
  await click('clear')
  await click('accounts')
  await title('我的账户')
  assert.match(await sheet.innerText(),/1,429\.05/)
  await close()
  await p.locator('#nav [data-act="stats"]').click()
  assert.match(await p.locator('.fundview').first().innerText(),/31\.00/)
  assert.equal(await p.locator('[data-act="fund"]').count(),1)
  assert.match(await action('fund').innerText(),/11\.45/)
  await click('fund')
  assert.equal(await p.locator('.entry').count(),2)
  await click('clear')
  for(const width of [320,430]){
    await p.setViewportSize({width,height:800})
    await p.emulateMedia({colorScheme:width===320?'light':'dark'})
    const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&(!document.querySelector('#sheet').open||document.querySelector('#sheet').scrollWidth<=document.querySelector('#sheet').clientWidth+1)))
    await fit()
    await click('accounts');await fit()
    await select('工商银行');await fit()
    await close()
    await click('mask');await click('accounts')
    assert.doesNotMatch(await p.locator('.summary').innerText(),/[¥￥]/)
    assert.doesNotMatch(await sheet.innerText(),/1,429|500\.00|700\.00/)
    await close();await click('mask')
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[])
  console.log('五张合成图本地识别、余额和收入分离、两平台同一银行扣款、校准、恢复、筛选、隐藏及窄屏通过')
  await browser.close()
})().catch(async err=>{console.error(err);if(p&&!p.isClosed())console.error((await p.locator('body').innerText()).slice(-670));if(browser)await browser.close();process.exitCode=1})
