const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const vm=require('node:vm')
for(const name of ['ledger','schema','receipt','quick','billlist','wxdetail','wxcards','alicards','accounts','balances','income','bankspend','afterbalance','matching','finance','movements','capture','photos','intake','scan'])require('../src/'+name+'.js')
const window={}
vm.runInNewContext(readFileSync(join(__dirname,'../src/ocr.js'),'utf8'),{window})
const now=new Date(2026,5,3,15,20,45)

// 虚构文字框。每行一列时居中，两列时分别左、右对齐，故意打乱检测顺序。
function page(...lines){
  const boxes=lines.flatMap((line,i)=>{
    const cells=Array.isArray(line)?line:[line]
    return cells.map((cell,k)=>{
      const w=cells.length===1?440:cells.length===3?[275,35,165][k]:275
      const x=cells.length===1?140:cells.length===3?[40,440,488][k]:k?405:40
      return {x,y:75+i*84+k*4,w,h:45,confidence:.98,detectionConfidence:.91,
        ...(typeof cell==='string'?{text:cell}:cell)}
    })
  })
  return window.LocalOCR.layout(boxes.reverse(),720,1600)
}
async function scan(layout,options={}){
  globalThis.LocalOCR={read:async(file,stopped,enhanced,callback)=>{
    callback(layout)
    return layout.text
  }}
  try{return await PhotoScan.read({},now,options)}finally{delete globalThis.LocalOCR}
}
test('检测顺序不决定阅读顺序，同列关联及像素框保留在当次回调中',async()=>{
  const layout=page('服务',['收付款','钱包'],['本次奖励 ¥8.00','¥46.38'],'金融理财')
  assert.equal(layout.text,'服务\n收付款 钱包\n本次奖励 ¥8.00 ¥46.38\n金融理财')
  const amount=layout.boxes[4]
  assert.deepEqual([amount.x,amount.y,amount.w,amount.h,amount.row,amount.column],[405,247,275,45,2,1])
  assert.deepEqual([amount.left,amount.right,amount.above,amount.below],[3,null,2,5])
  assert.equal(layout.boxes[amount.above].text,'钱包')
  let viewed
  const result=await scan(layout,{onLayout:l=>{viewed=l}})
  assert.equal(viewed.pageType,'wechat-service')
  assert.equal(viewed.fields.find(f=>f.role==='balance').label,2)
  assert.equal(viewed.fields.find(f=>f.role==='promotion').cents,800)
  assert.equal(result.snap.items[0].cents,4638)
  assert.equal(result.snap.items[0].needsReview,undefined)
  assert.doesNotMatch(JSON.stringify(result),/钱包|奖励|boxes|detectionConfidence/)
})
test('支付宝可用余额为零，历史变动与金额不能覆盖或生成交易',async()=>{
  const layout=page('余额','可用余额(元)','0.00',['提现','充值'],'余额青春版 全新升级',
    '余额变动明细',['余额宝自动转入','-96.00'],['2026-02-05 12:00','余额 96.00元'])
  const info=PhotoScan.inspect(layout)
  assert.equal(info.pageType,'alipay-balance')
  assert.ok(info.fields.some(f=>f.cents===0&&f.role==='balance'))
  assert.ok(info.fields.some(f=>f.cents===9600&&f.role==='history'))
  const result=await scan(layout)
  assert.equal(result.bills,undefined)
  assert.deepEqual(result.snap.items.map(x=>[x.funding,x.cents,x.needsReview]),[['余额',0,undefined]])
})
test('银行面板分开信用额度、遮挡卡尾和借记卡余额，不带出卡尾',async()=>{
  const debit=page('我的账户','我是您的掌银助手','广告 ¥9.90','借记卡','I类 **** 0000 设置别名',
    ['人民币可用余额：','863.22'],'查询明细 我要转账 活钱理财','信用卡',['可用额度','¥5000.00'])
  const info=PhotoScan.inspect(debit)
  assert.ok(info.fields.some(f=>f.role==='credit'&&f.cents===500000))
  assert.ok(info.fields.some(f=>f.role==='card-tail'&&!('cents' in f)))
  const icbc=page('余额查询服务',['工商银行','**** 0000'],['余额','¥1.97'],'明细查询 余额变动提醒')
  for(const [layout,type,n] of [[debit,'abc-account',86322],[icbc,'icbc-account',197]]){
    const result=await scan(layout)
    assert.equal(result.pageType,type)
    assert.equal(result.snap.items[0].cents,n)
    assert.equal(result.snap.items[0].needsReview,undefined)
    assert.doesNotMatch(JSON.stringify(result),/0000|5000|广告/)
  }
})
test('微信通知、支付详情、支付宝列表、银行交易及其他成功页分别识别',()=>{
  for(const [type,lines] of [
    ['wechat-wallet',['微信钱包','零钱','¥19.15']],
    ['wechat-notifications',['微信支付','海风食堂','使用零钱支付','¥9.20','账单详情']],
    ['wechat-detail',['账单详情','-21.99','支付时间 2026-05-06 08:30','本服务由财付通提供']],
    ['alipay-detail',['支付宝','交易详情','交易成功','¥14.60','交易号 TEST0001']],
    ['alipay-notifications',['商店','付款成功','¥14.60','查看详情','付款方式 花呗']],
    ['alipay-list',['支付宝','全部账单',['青禾小馆','-8.00'],'2026-05-06 09:30']],
    ['bank-transactions',['农业银行','动账通知','交易摘要 消费','交易金额 -12.50','可用余额 350.00']],
    ['payment-success',['支付成功','¥7.50','收款方 春日餐厅']]
  ])assert.equal(PhotoScan.inspect(page(...lines)).pageType,type)
})
test('同一详情页保留实付，标签右方和下方的优惠、推广金额单独归类',async()=>{
  const layout=page('支付宝','付款成功','收款方 河畔书店',['订单金额','¥18.80'],['优惠金额','¥3.20'],
    ['实付金额','¥15.60'],'付款时间 2026-05-15 11:25:09','付款方式 花呗','本次奖励','¥9.99')
  const info=PhotoScan.inspect(layout)
  assert.ok(info.fields.some(f=>f.role==='promotion'&&f.cents===999))
  assert.ok(info.fields.some(f=>f.role==='discount'&&f.cents===320))
  assert.ok(info.fields.some(f=>f.role==='transaction'&&f.cents===1560))
  const result=await scan(layout)
  assert.deepEqual(result.bills.rows.map(r=>r.cents),[1560])
})
test('一图多笔只降级数字模糊的行，同额不同时间不会串用置信度',async()=>{
  const layout=page('支付宝','全部账单',['南风饭店',{text:'-16.88',numberConfidence:.45}],
    '2026-05-03 10:15',['西园超市','-16.88'],'2026-05-03 09:30')
  const result=await scan(layout)
  assert.deepEqual(result.bills.rows.map(r=>r.cents),[1688,1688])
  assert.deepEqual(result.meta.map(m=>m.confident),[false,true])
  assert.equal(result.meta[0].ocrConfidence,.45)
  const balance=await scan(page('服务',['收付款','钱包'],{text:'¥42.86',numberConfidence:.49},'金融理财'))
  assert.equal(balance.snap.items[0].needsReview,true)
})
test('独立货币符号不阻断金额标签，历史余额与营销面额不作实付',async()=>{
  const layout=page('余额查询服务','工商银行 **** 0000',['余额','¥','9.45'],'明细查询 余额变动提醒','昨日余额 13.00')
  const info=PhotoScan.inspect(layout)
  assert.ok(info.fields.some(f=>f.cents===945&&f.role==='balance'))
  assert.ok(info.fields.some(f=>f.cents===1300&&f.role==='history'))
  const ad=await scan(page('微信支付','支付成功','收款方 测试茶馆','本次奖励','¥19.80'))
  assert.ok(!ad.bills&&!ad.snap)
})
