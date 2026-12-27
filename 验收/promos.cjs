// 一张合成支付宝截图，三笔交易。仅通过相册入口使用本机识别包。
const {chromium}=require('playwright')
const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
const project=(...s)=>path.resolve(__dirname,'..',...s)
const bills=[
  {merchant:'星河书店',date:'2026-05-12 16:31:20',cents:1250,funding:'农业银行储蓄卡'},
  {merchant:'红包便利店',date:'2026-05-11 13:45:20',cents:880,funding:'余额'},
  {merchant:'晴天咖啡',date:'2026-05-10 09:31:20',cents:1560,funding:'工商银行储蓄卡'}
]
async function picture(p){
  const base64=await p.evaluate(items=>{
    const c=document.createElement('canvas')
    c.width=1080;c.height=2430
    const ctx=c.getContext('2d')
    ctx.fillStyle='#f2f4f8';ctx.fillRect(0,0,c.width,c.height)
    let y=78
    function draw(text,size=50){
      ctx.font=size+'px "Microsoft YaHei","PingFang SC",sans-serif'
      ctx.fillStyle='#14171c'
      ctx.fillText(text,72,y,935)
      y+=99
    }
    draw('支付宝',54)
    for(const [i,bill] of items.entries()){
      ctx.fillStyle='#fff'
      ctx.fillRect(28,y-62,1024,594+(i===1?297:0))
      draw(bill.merchant)
      draw(bill.date,48)
      draw('付款成功')
      draw('￥'+(bill.cents/100).toFixed(2),62)
      draw('查看详情')
      draw('付款方式  '+bill.funding)
      if(i===1){
        draw('本次奖励')
        draw('领本周到店支付红包')
        draw('去看看')
      }
      y+=35
    }
    return c.toDataURL('image/png').split(',')[1]
  },bills)
  return {name:'mock-cards.png',mimeType:'image/png',buffer:Buffer.from(base64,'base64')}
}

let browser,page,file
async function recognizedText(){
  return page.evaluate(async b64=>{
    if(!LocalOCR.ready())return '未载入识别包'
    const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
    return LocalOCR.read(new Blob([bytes],{type:'image/png'}))
  },file.buffer.toString('base64'))
}
;(async()=>{
  browser=await chromium.launch({channel:'chrome',headless:true})
  const p=page=await browser.newPage({viewport:{width:430,height:932},isMobile:true,hasTouch:true,deviceScaleFactor:1})
  const errors=[],external=[]
  p.setDefaultTimeout(7000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))external.push(r.url())})
  await p.clock.setFixedTime(new Date('2026-05-16T12:00:00Z'))
  await p.goto(pathToFileURL(project('合账.html')).href)
  file=await picture(p)
  const action=name=>p.locator('[data-act="'+name+'"]:visible').first()
  async function scan(first){
    await p.locator('#nav [data-act="import"]').click()
    await Promise.all([p.waitForEvent('filechooser'),action('photos').click()])
    await p.locator('#album').setInputFiles(file)
    if(first){
      await action('pickModel').waitFor()
      await p.locator('#modelFile').setInputFiles(project('ocr','hezhang-ocr-v1.zip'))
    }
    const title=p.locator('#sheet-title:visible')
    await title.filter({hasText:/^(导入结果|核对账单|核对余额|没有识别出账单|请检查)$/}).waitFor({timeout:90000})
    const sheet=p.locator('#sheet'),message=await sheet.innerText()
    assert.equal(await title.innerText(),'导入结果',message)
    assert.ok(message.includes(first?'已入账 3 笔':'已跳过 3 笔重复'),message)
    assert.doesNotMatch(message,/行不完整|未识别|已更新/)
    assert.equal(await p.locator('#photoRows').count(),0)
    await action('close').click()
    await sheet.waitFor({state:'hidden'})
    return p.evaluate(()=>BookStore.read())
  }
  const initial=await scan(true)
  assert.equal(initial.history.length,1)
  assert.equal(initial.history[0].n,3)
  assert.equal(initial.rows.length,3)
  assert.doesNotMatch(JSON.stringify(initial),/领本周|支付红包|奖励|去看看/)
  for(const item of bills){
    const r=initial.rows.find(r=>r.merchant===item.merchant)
    assert.ok(r,JSON.stringify(initial.rows))
    assert.deepEqual([r.source,r.kind,r.date,r.cents,r.funding],['支付宝','expense',item.date,item.cents,item.funding])
    assert.notEqual(r.category,'人情')
  }
  assert.equal(await p.locator('.periods b').nth(1).innerText(),'¥36.90')
  // 同一张合成图复读一次，确保测试中的活动文字确实进入了识别结果。
  const ocr=(await recognizedText()).replace(/\s/g,'')
  assert.match(ocr,/领本周到店支付红包/)
  assert.match(ocr,/去看看/)
  const repeated=await scan(false)
  assert.deepEqual(repeated.rows,initial.rows)
  assert.deepEqual(repeated.history,initial.history)
  assert.deepEqual(external,[])
  assert.deepEqual(errors,[])
  console.log('支付宝合成图三笔共 36.90 元自动入账，保留红包便利店，忽略领红包推广，重复导入跳过 3 笔。')
})().catch(async err=>{
  console.error(err)
  if(page&&!page.isClosed()){
    console.error((await page.locator('body').innerText().catch(()=>'')).slice(-640))
    if(file)console.error(await recognizedText().catch(e=>e.message))
  }
  process.exitCode=1
}).finally(async()=>{if(browser)await browser.close()})
