const {chromium}=require('playwright')
const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
const project=(...names)=>path.resolve(__dirname,'..',...names)
const url=pathToFileURL(project('合账.html')).href
const model=project('ocr','hezhang-ocr-v1.zip')
const bills=[
  {merchant:'星河书店',funding:'农业银行储蓄卡',date:'2026-12-12 09:30:15',cents:1250,order:'4201234567202612120102030405'},
  {merchant:'晴天咖啡',funding:'工商银行信用卡',date:'2026-12-15 14:25:30',cents:1680,order:''},
  {source:'支付宝',merchant:'河畔书店',funding:'工商银行储蓄卡',date:'2026-12-20 10:11:12',cents:2505,order:'ALI000123'}
]
// 只在内存中生成虚构付款详情。第一张带虚构交易号，第二张用日期、金额核对重复。
async function makeImages(p){
  const pictures=await p.evaluate(items=>items.map(bill=>{
    const [year,month,rest]=bill.date.split('-')
    const time=year+'年'+month+'月'+rest.replace(' ','日 ')
    const canvas=document.createElement('canvas')
    canvas.width=1080;canvas.height=1240
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000'
    function draw(text,y,size=46){
      ctx.font=size+'px "Microsoft YaHei","PingFang SC",sans-serif'
      ctx.fillText(text,80,y,920)
    }
    if(bill.source==='支付宝'){
      canvas.height=1210
      ctx.fillStyle='#141517';ctx.fillRect(0,0,1080,1210);ctx.fillStyle='#fff'
      const lines=['支付宝','付款成功','收款方  '+bill.merchant,'订单金额 ¥28.00','实付金额 ￥25.05',
        '付款时间 '+bill.date,'付款方式  '+bill.funding,'支付宝交易号 '+bill.order]
      lines.forEach((s,i)=>draw(s,110+140*i,i===4?58:48))
      return canvas.toDataURL('image/png').split(',')[1]
    }
    draw('微信支付',100,54)
    draw('账单详情',206)
    draw(bill.merchant,312,52)
    draw('-'+(bill.cents/100).toFixed(2),435,70)
    draw('当前状态  支付成功',562)
    draw('支付时间  '+time,678)
    draw('商品  '+bill.merchant,790)
    draw('商户全称  '+bill.merchant,895)
    draw('收单机构  中国银行',995)
    draw('支付方式  '+bill.funding,1095)
    if(bill.order)draw('交易单号  '+bill.order,1190,39)
    return canvas.toDataURL('image/png').split(',')[1]
  }),bills)
  return pictures.map((data,i)=>({name:'test-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')}))
}

let browser,page
;(async()=>{
  browser=await chromium.launch({channel:'chrome',headless:true})
  page=await browser.newPage({viewport:{width:430,height:854},isMobile:true,hasTouch:true,deviceScaleFactor:1})
  const p=page,errors=[],external=[]
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))external.push(r.url())})
  const action=name=>p.locator('[data-act="'+name+'"]:visible').first()
  const click=name=>action(name).click()
  const stored=()=>p.evaluate(()=>BookStore.read())
  const picks=p.locator('#photoRows .photoPick:checked')
  const rows=p.locator('#photoRows')
  const entries=p.locator('.entry')
  await p.goto(url)
  await p.getByText('导入第一份账单').first().waitFor()
  const images=await makeImages(p)
  async function importImages(first){
    await click('import')
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),click('photos')])
    assert.equal(chooser.isMultiple(),true)
    await p.locator('#album').setInputFiles(images)
    if(first){
      await action('pickModel').waitFor()
      await p.locator('#modelFile').setInputFiles(model)
    }
    await p.locator('#photoRows:visible,[data-act="photoRetry"]:visible,[data-act="pickModel"]:visible').first().waitFor({timeout:120000})
    assert.ok(await rows.isVisible(),await p.locator('#sheet').innerText())
  }

  await importImages(true)
  await rows.locator('.photoPick').nth(2).waitFor({state:'attached',timeout:30000})
  assert.equal(await rows.locator('.photoPick').count(),3)
  assert.equal(await picks.count(),3)
  for(const bill of bills){
    const line=await rows.locator('.photoRow').filter({hasText:bill.merchant}).innerText()
    assert.ok(line.includes(bill.funding)&&line.includes(bill.date.slice(0,16)),line)
  }
  assert.ok((await p.locator('#photoSum').innerText()).includes('54.35'))
  assert.equal((await stored()).rows.length,0,'核对前不应写进账本')
  await click('photoAll')
  assert.equal(await picks.count(),0)
  assert.equal(await action('photoCommit').isDisabled(),true)
  await click('photoAll')
  assert.equal(await picks.count(),3)
  assert.equal(await action('photoCommit').isEnabled(),true)
  assert.equal(await p.evaluate(()=>document.body.scrollWidth>innerWidth),false)
  await p.screenshot({animations:'disabled',path:path.join(__dirname,'相册导入.png')})

  await click('editphoto')
  assert.equal(await p.inputValue('#phName'),bills[0].merchant)
  await p.fill('#phCash','0')
  await click('finishphoto')
  assert.match(await p.locator('#phMsg').innerText(),/金额/)
  await p.fill('#phCash','12.50')
  await click('finishphoto')
  await rows.locator('.photoPick').last().uncheck()
  assert.equal(await picks.count(),2)
  assert.match(await p.locator('#photoSum').innerText(),/29\.30/)
  await click('photoAll')
  assert.equal(await picks.count(),3)
  await click('photoCommit')
  await entries.nth(2).waitFor()
  assert.equal(await entries.count(),3)
  await p.locator('.pulse button').nth(19).click()
  assert.equal(await p.locator('#dayValue').innerText(),'20日支出 ¥25.05')
  assert.equal(await p.locator('.total').innerText(),'¥54.35')
  const book=await stored()
  assert.equal(book.rows.length,3)
  assert.equal(book.history.length,1)
  assert.equal(book.history[0].n,3)
  for(const bill of bills){
    const r=book.rows.find(row=>row.merchant===bill.merchant)
    assert.ok(r,bill.merchant)
    assert.equal(r.source,bill.source||'微信')
    assert.equal(r.kind,'expense')
    assert.equal(r.batch,book.history[0].id)
    assert.equal(r.cents,bill.cents)
    assert.equal(r.date,bill.date)
    assert.equal(r.funding,bill.funding)
    if(bill.order)assert.equal(r.id,(bill.source==='支付宝'?'ali:t:':'wx:t:')+bill.order)
    else assert.ok(!r.id.startsWith('wx:t:'))
    const entry=entries.filter({hasText:bill.merchant})
    assert.ok((await entry.innerText()).includes(bill.funding))
  }

  // 重开页面，使用浏览器中已安装的识别包，再次选取同一组图片。
  await p.reload()
  await entries.nth(2).waitFor()
  await importImages(false)
  assert.equal(await rows.locator('.photoPick').count(),3)
  assert.match(await rows.innerText(),/相同订单/)
  assert.match(await rows.innerText(),/疑似重复/)
  assert.equal(await picks.count(),0,'交易号相同或时间金额重合的记录不应默认勾选')
  assert.equal(await action('photoCommit').isDisabled(),true)
  await click('close')
  await click('undo')
  await click('undoOK')
  await action('undo').waitFor({state:'hidden'})
  await click('list')
  await p.getByText('导入第一份账单').first().waitFor()
  assert.equal(await entries.count(),0)
  const empty=await stored()
  assert.equal(empty.rows.length,0)
  assert.equal(empty.history.length,0)
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('相册三张微信和支付宝合成图、本机识别、银行与日期、全选切换、批量入账 54.35 元、重选查重、撤销通过')
})().catch(async err=>{
  console.error(err)
  if(page)console.error((await page.locator('body').innerText().catch(()=>'')).slice(0,800))
  process.exitCode=1
}).finally(async()=>{if(browser)await browser.close()})
