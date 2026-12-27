const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
for (const f of ['ledger','accounts','matching','schema','finance','movements','reconcile']) require('../src/'+f+'.js')

const record = (source,other={}) => ({
  source, kind:'expense', cents:1478, status:'success', merchant:'风铃书店（西门店）',
  date:'2026-06-24 09:20:23', timePrecision:'second', funding:'工商银行', ...other
})
const wx=record('微信',{id:'local:one',orderHash:Matching.fingerprint('wx-test-101'),category:'学习',note:'自定义'})
const ali=record('支付宝',{order:'ali-test-202',merchant:'支付宝-风铃书店-西门店',product:'文具'})
const bank=record('银行',{id:'bank:t:bank-test-303',merchant:'快捷支付-财付通*风铃书店西门店',funding:'工商银行储蓄卡'})

test('订单摘要兼容明文、旧标识和匿名标识，拒绝遮挡及科学计数法',()=>{
  for (const invalid of ['***','AB…01','000','1234.56e+17','未知','',undefined]) {
    const row=record('微信',{order:invalid})
    assert.equal(Matching.index([row]).match({...row,cents:200}).state,'new')
  }
  const raw='Demo/+3'
  const hash=createHash('sha256').update(raw).digest('hex')
  assert.equal(Matching.fingerprint(' Ｄｅｍｏ/+3 '),hash)
  const list=[{order:raw},{id:'wx:t:Demo%2F%2B3'},{id:'wx:h:'+hash},{orderHash:hash}]
  for(const saved of list) for(const next of list) {
    const idx=Matching.index([record('微信',saved)])
    assert.equal(idx.match(record('微信',{...next,merchant:'',date:''})).state,'duplicate')
    assert.equal(idx.match(record('微信',{...next,cents:200})).state,'conflict')
    assert.equal(idx.match(record('微信',{...next,kind:'income'})).state,'conflict')
  }
})

test('微信、支付宝、银行六种先后顺序只对应一笔消费，合并后每个来源的单号仍然生效',()=>{
  for(const [one,two,three] of [[wx,ali,bank],[wx,bank,ali],[ali,wx,bank],[ali,bank,wx],[bank,wx,ali],[bank,ali,wx]]) {
    const first=Object.freeze({...one,id:one.id||'album:one'})
    const idx=Matching.index([first])
    let saved=first
    for (const incoming of [two,three]) {
      const match=idx.match(incoming)
      assert.equal(match.state,'duplicate')
      assert.equal(match.hit,saved)
      const better=Matching.enrich(saved,incoming)
      assert.equal(better.id,first.id)
      idx.replace(saved,better)
      saved=better
    }
    assert.equal(saved.funding,'工商银行储蓄卡')
    assert.equal(saved.product,'文具')
    assert.deepEqual(new Set(saved.channels),new Set(['微信','支付宝','银行']))
    assert.equal(saved.orderHashes.length,3)
    assert.ok(saved.orderHashes.every(ref=>/^[0-9a-f]{64}$/.test(ref.hash)))
    for (const item of [wx,ali,bank]) {
      const d=idx.match({...item,merchant:'',date:''})
      assert.equal(d.state,'duplicate')
      assert.equal(d.hit,saved)
      assert.equal(Matching.enrich(saved,item),null)
      assert.equal(idx.match({...item,kind:'income'}).state,'conflict')
      assert.equal(idx.match({...item,status:'failed'}).state,'conflict')
    }
    assert.equal(idx.match({...ali,order:'ali-test-203'}).state,'new')
  }
})

test('真实连付、状态冲突、商户错字与模糊时间不被误吞',()=>{
  const match=candidate=>Matching.index([wx]).match(candidate).state
  assert.equal(match(record('微信',{order:'wx-test-102'})),'new')
  assert.equal(match({...bank,kind:'income'}),'new')
  assert.equal(match({...bank,funding:'农业银行储蓄卡'}),'new')
  assert.equal(match({...ali,merchant:'风铃书店（东门店）'}),'new')
  assert.equal(match({...ali,merchant:'风玲书店（西门店）'}),'possible')
  assert.equal(match({...ali,merchant:'风铃书店（西门店）',timePrecision:'minute'}),'possible')
  assert.equal(match({...bank,date:'2026-06-24 09:20:24'}),'possible')
  assert.equal(match({...ali,status:'closed'}),'possible')
  assert.equal(match({...bank,status:'pending'}),'possible')
  assert.equal(match({...bank,status:'confirmed'}),'duplicate')
  assert.equal(match({...bank,accountConflict:true}),'possible')
  const tails=Matching.index([{...wx,tailHash:'f'.repeat(64)}])
  assert.equal(tails.match({...bank,tailHash:'e'.repeat(64)}).state,'possible')
  assert.equal(tails.match({...wx,tailHash:'e'.repeat(64)}).state,'conflict')
  assert.equal(match({...bank,timePrecision:'day'}),'possible')
  assert.equal(match({...bank,timePrecision:'estimated'}),'possible')
  assert.equal(match({...bank,cents:2020}),'new')
  assert.equal(match({...ali,funding:'余额'}),'new')
  assert.equal(Matching.index([wx,{...wx,orderHash:Matching.fingerprint('wx-test-102')}]).match(bank).state,'possible')
})

test('补充精度、银行、截图摘要和商品，不替换分类及备注，不向旧记录复制明文单号',()=>{
  const photoKey='c'.repeat(64)+'-0'
  const first=Object.freeze({...wx,date:'2026-06-24 09:20:00',timePrecision:'minute',photoKey})
  const incoming={...bank,photoKey:'b'.repeat(64)+'-1',product:'图书',note:'收据',category:'其他',order:'bank-test-303'}
  const r=Matching.enrich(first,incoming)
  assert.deepEqual([r.date,r.timePrecision,r.id,r.category,r.note,r.product],[bank.date,'second',wx.id,'学习','自定义','图书'])
  assert.deepEqual(r.photoKeys,[photoKey,incoming.photoKey])
  assert.equal(r.photoKey,photoKey)
  assert.equal(r.order,undefined)
  assert.ok(!JSON.stringify(r).includes(incoming.order))
  assert.equal(Matching.enrich(r,incoming),null)
  assert.equal(Matching.enrich(first,{...incoming,cents:1499}),null)
  assert.equal(Matching.enrich(first,{...incoming,status:'failed'}),null)
})

test('转账只对照同方向的两个账户，反向交易、转往其他账户和部分退款分别处理',()=>{
  const x={...wx,kind:'neutral',type:'withdrawal',fromAccount:'零钱',toAccount:'工商银行',merchant:'提现'}
  const y={...bank,kind:'neutral',type:'transfer',fromAccount:'零钱',toAccount:'工商银行',merchant:'转入'}
  const idx=Matching.index([x])
  assert.equal(idx.match(y).state,'duplicate')
  assert.equal(idx.match({...y,fromAccount:'工商银行',toAccount:'零钱'}).state,'new')
  assert.equal(idx.match({...y,toAccount:'农业银行'}).state,'new')
  assert.equal(idx.match({...x,toAccount:'农业银行'}).state,'conflict')
  assert.equal(idx.match({...y,timePrecision:'day'}).state,'possible')
  const refund={...wx,kind:'refund'}
  const refunds=Matching.index([refund])
  assert.equal(refunds.match({...refund}).state,'possible')
  assert.equal(refunds.match({...refund,cents:11}).state,'new')
  const specific={...refund,refundHash:Matching.fingerprint('refund-A')}
  const partial=Matching.index([specific])
  assert.equal(partial.match({...specific}).state,'duplicate')
  assert.equal(partial.match({...specific,refundHash:Matching.fingerprint('refund-B')}).state,'new')
})

const fileHeader=['交易时间','交易分类','交易对方','商品说明','收/支','金额(元)','付款账户','到账账户','交易状态','交易订单号','手续费(元)','实际到账','原交易单号','退款单号']
const purchase=['2026-06-24 09:20:00','消费','南山咖啡','抹茶','支出','12.34','中国农业银行储蓄卡(1234)','工商银行储蓄卡(9999)','交易成功','demo-01']
const withdrawal=['2026-06-24 18:03:42','余额提现','本人','提现','不计收支','50','支付宝余额','中国工商银行储蓄卡(2222)','提现成功','demo-w01','0.20','49.80']
const file=(...rows)=>Ledger.parse([fileHeader,...rows],'支付宝',true)
const edit=(row,fields)=>Object.assign([...row],fields)

test('文件导入保留精度、商品、状态和本人账户证据，跳过待处理和无效记录',()=>{
  const p=file(purchase,
    edit(purchase,{0:'2026-06-24 09:20',4:'收入',9:'demo-02'}),
    edit(purchase,{0:'2026-06-24',8:'',9:'A***D'}),
    edit(purchase,{5:'未知'}),edit(purchase,{8:'待入账'}),edit(purchase,{8:'支付失败'}))
  assert.deepEqual([p.source,p.records.length,p.invalid,p.skipped],['支付宝',3,1,2])
  const [a,b,c]=p.records
  assert.deepEqual([a.product,a.timePrecision,a.status,a.fromAccount,a.confident],['抹茶','second','success','农业银行',true])
  assert.equal(a.orderHash,Matching.fingerprint('demo-01'))
  assert.equal(a.tailHash,Matching.fingerprint('card:1234'))
  assert.deepEqual([b.timePrecision,b.toAccount,b.tailHash],['minute','工商银行',Matching.fingerprint('card:9999')])
  assert.deepEqual([c.timePrecision,c.status,c.confident,c.orderHash],['day','unknown',false,undefined])
  assert.match(c.id,/^ali:f:/)
  assert.equal(a.funding,'农业银行储蓄卡')
  assert.equal(Ledger.parse([fileHeader,purchase],'支付宝').records[0].product,undefined)
})

test('对账文件区分本人提现、充值、他人转账、话费消费，单列手续费并检查差额',()=>{
  const p=file(withdrawal,edit(withdrawal,{11:'48.00'}),edit(withdrawal,{10:'未知'}),
    edit(purchase,{1:'余额充值',3:'充值',7:'',8:'充值成功'}),
    edit(purchase,{1:'话费充值',3:'话费',8:'充值成功'}),edit(purchase,{1:'转账',3:'转账给朋友'}))
  const [x,bad,unknown,y,phone,friend]=p.records
  assert.deepEqual([x.kind,x.type,x.fromAccount,x.toAccount,x.cents,x.feeCents,x.confident],
    ['neutral','withdrawal','余额','工商银行',4980,20,true])
  assert.equal(bad.confident,false)
  assert.equal(unknown.confident,false)
  assert.deepEqual([y.kind,y.type,y.fromAccount,y.toAccount],['neutral','recharge','农业银行','余额'])
  assert.equal(phone.kind,'expense')
  assert.equal(friend.kind,'expense')
  const [cashOut,cashIn]=Ledger.parse([
    ['交易时间','交易类型','交易对方','收/支','金额','支付方式','当前状态','交易单号'],
    [wx.date,'零钱提现','本人','不计收支','20','农行储蓄卡(1234)','提现成功','demo-cashout'],
    [wx.date,'零钱充值','本人','不计收支','20','工商银行储蓄卡(9999)','充值成功','demo-cashin']
  ],'微信',true).records
  assert.deepEqual([cashOut.fromAccount,cashOut.toAccount,cashIn.fromAccount,cashIn.toAccount],
    ['零钱','农业银行','工商银行','零钱'])
  const start=Finance.migrate(BookSchema.fresh())
  const plan=Reconcile.plan(start,[file(withdrawal)])
  const b=Reconcile.apply(start,plan,plan.rows,'move','2026-06-25')
  assert.equal(b.rows.length,2)
  assert.equal(b.rows[1].feeOf,b.rows[0].id)
  assert.equal(b.rows[1].cents,20)
  const again=Reconcile.plan(b,[file(withdrawal)])
  assert.equal(again.duplicates,1)
  assert.deepEqual(Reconcile.apply(b,again,again.rows,'move2','2026-06-25'),b)
})

test('升级后旧银行流水从两份支付账单补充两个订单摘要，重导不创建批次',()=>{
  const start=Finance.migrate({...BookSchema.fresh(),rows:[{...bank,category:'学习',note:'已记'}]})
  const aliFile=file(edit(purchase,{0:bank.date,2:ali.merchant,3:'文具',5:'14.78',6:'工商银行',7:'',9:ali.order}))
  const wxFile=Ledger.parse([['交易时间','交易类型','交易对方','商品','收/支','金额','支付方式','当前状态','交易单号'],
    [wx.date,'消费',wx.merchant,'','支出','14.78','工商银行','支付成功','wx-test-101']],'微信',true)
  const files=[aliFile,wxFile]
  const p=Reconcile.plan(start,files)
  assert.deepEqual([p.rows.length,p.fuzzy.length,p.duplicates,p.enhancements.size],[0,0,2,1])
  const next=Reconcile.apply(start,p,[],'check','2026-06-25')
  assert.deepEqual([next.rows.length,next.history.length,next.rows[0].id,next.rows[0].product],[1,0,start.rows[0].id,'文具'])
  assert.deepEqual(new Set(next.rows[0].channels),new Set(['微信','支付宝','银行']))
  assert.equal(next.rows[0].orderHashes.length,3)
  assert.ok(!JSON.stringify(next).includes('-test-'))
  const again=Reconcile.plan(next,files)
  assert.deepEqual([again.rows.length,again.duplicates,again.enhancements.size],[0,2,0])
  const clash=Reconcile.plan(next,[file(edit(purchase,{9:ali.order}))])
  assert.equal(clash.conflicts.length,1)
})

test('迁移后的支付和多次退款按原单、退款单号及文件序号分别保留，重导稳定',()=>{
  const first=edit(purchase,{1:'退款',4:'收入',5:'1.00',8:'退款成功',9:'demo-adjust',12:'demo-01',13:'demo-return-a'})
  const second=edit(first,{13:'demo-return-b'})
  const files=[file(purchase,first,second)]
  const start=Finance.migrate(BookSchema.fresh())
  const p=Reconcile.plan(start,files)
  assert.equal(p.rows.length,3)
  const next=Reconcile.apply(start,p,p.rows,'refund','2026-06-25')
  const [paid,a,b]=next.rows
  assert.equal(a.originalHash,paid.orderHash)
  assert.equal(b.originalHash,paid.orderHash)
  assert.notEqual(a.refundHash,b.refundHash)
  assert.match(paid.id,/^ali:h:[0-9a-f]{64}$/)
  assert.match(a.id,/^ali:r:[0-9a-f]{64}:1$/)
  assert.match(b.id,/^ali:r:[0-9a-f]{64}:1$/)
  assert.notEqual(a.id,b.id)
  assert.ok(!JSON.stringify(next).includes('demo-'))
  const again=Reconcile.plan(next,[file(purchase,second),file(first)])
  assert.deepEqual([again.rows.length,again.conflicts.length,again.duplicates],[0,0,3])
  const unspecified=edit(first,{13:''})
  const split=Reconcile.plan(start,[file(unspecified,unspecified)])
  assert.equal(split.rows.length,2)
  assert.match(split.rows[1].id,/^ali:r:[0-9a-f]{64}:2$/)
})
