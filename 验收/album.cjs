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
  const sheet=p.locator('#sheet')
  const tab=name=>p.locator('#nav [data-act="'+name+'"]').click()
  // 固定在三笔虚构交易之后，避免测试机器的当前日期触发未来交易检查。
  await p.clock.setFixedTime(new Date('2026-12-27T12:00:00Z'))
  await p.goto(url)
  await p.getByText('导入第一份账单').first().waitFor()
  const images=await makeImages(p)
  async function importImages(first,expected){
    await tab('import')
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),click('photos')])
    assert.equal(chooser.isMultiple(),true)
    await p.locator('#album').setInputFiles(images)
    if(first){
      await action('pickModel').waitFor()
      await p.locator('#modelFile').setInputFiles(model)
    }
    await p.locator('#sheet-title:visible').filter({hasText:/^(导入结果|核对账单|没有识别出账单|请检查|本机识别)$/}).waitFor({timeout:120000})
    const text=await sheet.innerText()
    if(!expected){
      assert.ok(await rows.isVisible(),text)
      return
    }
    assert.equal(await p.locator('#sheet-title').innerText(),'导入结果',text)
    assert.ok(text.includes(expected),text)
    assert.equal(await rows.count(),0,'整批自动入账或全部重复时不应出现核对列表')
    await click('close')
    await sheet.waitFor({state:'hidden'})
  }
  async function verifyBatch(){
    await entries.nth(2).waitFor()
    assert.equal(await entries.count(),3)
    assert.equal(await p.locator('.total').innerText(),'—')
    assert.equal(await p.locator('.periods b').nth(1).innerText(),'¥54.35')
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
      if(bill.order){
        assert.equal(r.orderHash,require('node:crypto').createHash('sha256').update(bill.order).digest('hex'))
        assert.equal(r.id,(bill.source==='支付宝'?'ali:h:':'wx:h:')+r.orderHash)
        assert.ok(!JSON.stringify(book).includes(bill.order))
      }
      else assert.ok(!r.id.startsWith('wx:t:'))
      const entry=entries.filter({hasText:bill.merchant})
      assert.ok((await entry.innerText()).includes(bill.funding))
    }
    return book
  }
  async function undoBatch(){
    await tab('import')
    await click('undo')
    await click('undoOK')
    await action('undo').waitFor({state:'hidden'})
    await tab('list')
    await p.getByText('导入第一份账单').first().waitFor()
    assert.equal(await entries.count(),0)
    const empty=await stored()
    assert.equal(empty.rows.length,0)
    assert.equal(empty.history.length,0)
  }

  // 默认智能入账。重开页面后使用本机识别包，重复导入不应覆盖原记录或生成空批次。
  await importImages(true,'已入账 3 笔')
  await tab('list')
  const automatic=await verifyBatch()
  await p.reload()
  await entries.nth(2).waitFor()
  await importImages(false,'已跳过 3 笔重复')
  const repeated=await stored()
  assert.deepEqual(repeated.rows,automatic.rows)
  assert.deepEqual(repeated.history,automatic.history)
  await undoBatch()

  // 关闭智能入账，再选刚撤销的三张合成图，保留逐笔编辑、全选和手动提交的回归检查。
  await tab('more')
  const smart=p.locator('#smartCapture')
  assert.equal(await smart.isChecked(),true)
  await smart.uncheck()
  await sheet.waitFor({state:'hidden'})
  assert.equal((await stored()).smartCapture,false)
  await importImages(false)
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
  await verifyBatch()
  await tab('stats')
  await p.locator('.pulse button').nth(19).click()
  assert.equal(await p.locator('#dayValue').innerText(),'20日支出 ¥25.05')
  await undoBatch()
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('三张微信和支付宝合成图通过本机识别、智能入账、重复跳过、撤销及手动核对测试，单批 54.35 元')
})().catch(async err=>{
  console.error(err)
  if(page)console.error((await page.locator('body').innerText().catch(()=>'')).slice(0,800))
  process.exitCode=1
}).finally(async()=>{if(browser)await browser.close()})
