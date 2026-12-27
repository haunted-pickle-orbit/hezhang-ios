const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const name of ['ledger','schema','receipt','quick','billlist','wxdetail','wxcards','alicards','accounts','balances','income','bankspend','afterbalance','matching','finance','movements','capture','photos','intake','scan'])require('../src/'+name+'.js')

const base=new Date(2026,5,3,13,11,22)
const wallet='服务\n收付款 钱包\n¥63.18\n金融理财\n生活服务'
const pay='微信支付\n支付成功\n收款方：云杉咖啡\n￥13.50\n完成'
const blank=()=>BookSchema.fresh()
const scan=async(first,second,options={})=>{
  const seen=[]
  globalThis.LocalOCR={read:async(file,stop,enhanced)=>{
    seen.push(!!enhanced)
    const value=enhanced?second:first
    if(value instanceof Error)throw value
    return value
  }}
  try{return {data:await PhotoScan.read({},base,options),seen}}finally{delete globalThis.LocalOCR}
}

test('微信服务页在快捷指令和相册都同步零钱，不创建支出候选',async()=>{
  const {data,seen}=await scan(wallet)
  assert.deepEqual(seen,[false])
  assert.equal(data.bills,undefined)
  assert.equal(data.snap.items[0].cents,6318)
  const live=Intake.shortcut(blank(),wallet,base)
  assert.equal(live.status,'balances')
  assert.equal(live.book.balances[0].funding,'零钱')
  assert.equal(live.report.sum,6318)
  assert.deepEqual(live.book.rows,[])
  assert.throws(()=>PhotoBatch.parse(wallet,base),/账户页/)
})
test('余额入口拒绝把成功付款当作账户，普通入口保留付款',async()=>{
  const {data,seen}=await scan(pay,wallet,{balanceOnly:true})
  assert.deepEqual(seen,[false])
  assert.match(data.issue,/交易/)
  assert.ok(!data.bills&&!data.snap)
  const mixed=await scan(pay)
  assert.equal(mixed.data.bills.rows[0].cents,1350)
})
test('模糊钱包金额预填并待核对，快捷指令再次识别不重复保存提示',async()=>{
  const text='收付款 钱包\n¥63.18'
  const x=await scan(text,text)
  const [r]=x.data.snap.items
  assert.equal(r.funding,'零钱')
  assert.equal(r.needsReview,true)
  assert.deepEqual(Accounts.plan(blank(),[r],base).review,[r])
  const first=Intake.shortcut(blank(),text,base)
  assert.equal(first.status,'balanceHint')
  assert.equal(first.book.balanceHints[0].suggested,'零钱')
  assert.equal(first.book.balanceHints[0].cents,6318)
  assert.equal(first.book.rows.length,0)
  assert.equal(Intake.shortcut(first.book,text,base).book.balanceHints.length,1)
})
test('放大重读找回账户名或余额，只生成一次候选',async()=>{
  for(const text of ['','余额（元）\n63.18','收付款 钱包\n¥63.18','收付款 钱包\n金融理财']){
    const {data,seen}=await scan(text,wallet)
    assert.deepEqual(seen,[false,true])
    const plan=Accounts.plan(blank(),data.snap.items,base)
    assert.equal(plan.auto.length,1)
    assert.equal(plan.auto[0].funding,'零钱')
    assert.equal(plan.auto[0].cents,6318)
  }
})
test('两遍不同金额只预填，不覆盖账户',async()=>{
  const {data}=await scan('余额（元）\n53.18',wallet)
  assert.ok(data.snap.items[0].conflict)
  const plan=Accounts.plan(blank(),data.snap.items,base)
  assert.equal(plan.review.length,1)
  assert.equal(plan.auto.length,0)
})
test('账户页两次都没有读出余额时不借用交易或广告金额',async()=>{
  const text='服务\n收付款 钱包\n***\n金融理财'
  const {data}=await scan(text,pay)
  assert.ok(!data.bills&&!data.snap)
  assert.match(data.issue,/余额/)
  assert.throws(()=>Intake.shortcut(blank(),text,base),/余额/)
})
test('读图失败、取消和含敏感内容的页面不返回原文或误存',async()=>{
  const failure=await scan(new Error('不可暴露的日志'))
  assert.deepEqual(failure.data,{issue:'图片无法读取'})
  const stopped=await scan('',wallet,{stopped:()=>true})
  assert.equal(stopped.data,null)
  const hidden=await scan('我的零钱\n验证码\n1.00',wallet)
  assert.match(hidden.data.issue,/敏感/)
  assert.deepEqual(hidden.seen,[false])
  assert.ok(!JSON.stringify(hidden).includes('验证码'))
})
test('首遍为付款失败提示或交易详情的图，重读不得自动更新余额',async()=>{
  for(const s of ['交易失败','支付成功\n支付方式 微信零钱','账单详情\n支付时间']){
    const result=await scan(s,wallet)
    assert.equal(result.data.snap,undefined)
  }
})
