const {test}=require('node:test')
const assert=require('node:assert/strict')
for (const file of ['ledger','schema','receipt','quick','billlist','wxdetail','wxcards','alicards',
  'accounts','balances','income','bankspend','afterbalance','matching','finance','movements','capture','photos','intake'])
  require('../src/'+file+'.js')

// 以下均为虚构凭据。金额断言以分为单位，四个账户各有 1000 元期初余额。
const now=new Date(2026,2,3,12,0,0)
const at='2026-03-02 12:23:45'
function fresh(){
  const items=['农业银行','工商银行','零钱','余额'].map(funding=>({
    funding,cents:100000,date:'2026-03-01 09:00:00',timePrecision:'second'
  }))
  return Accounts.apply(Finance.migrate(BookSchema.fresh()),items,now).book
}

const wx='微信支付\n支付成功\n收款方 星河书店\n¥16.20\n支付时间 '+at+'\n支付方式 农业银行储蓄卡(0000)\n交易单号 WXTEST000001'
const ali='支付宝\n付款成功\n收款方 星河书店\n实付金额 ¥16.20\n付款时间 '+at+'\n付款方式 农业银行储蓄卡(0000)\n支付宝交易号 ALITEST00002'
const bank='中国农业银行\n动账通知\n交易时间 '+at+'\n交易摘要 POS消费\n交易金额 -16.20\n交易对方 星河书店\n扣款账户 农业银行储蓄卡(0000)'
const refund='支付宝\n退款成功\n商户名称 星河书店\n退款金额 ¥16.20\n退款时间 2026-03-03 08:20:01\n退款去向 原路退回\n原交易号 ALITEST00002\n退款单号 REFUND000003'
const transfer='中国农业银行\n内部转账成功\n转出账户 农业银行储蓄卡\n转入账户 工商银行储蓄卡\n转账金额 ¥45.00\n交易时间 '+at+'\n交易单号 MOVE001'
const recharge='微信支付\n零钱充值成功\n付款方式 工商银行储蓄卡\n充值到 微信零钱\n充值金额 ¥31.00\n交易时间 '+at+'\n交易单号 MOVE002'
const withdrawal='支付宝\n余额提现成功\n提现账户 支付宝余额\n提现到 农业银行储蓄卡\n提现金额 ¥30.00\n手续费 ¥0.50\n实际到账金额 ¥29.50\n交易时间 '+at+'\n交易单号 MOVE003'

const pages={微信:wx,支付宝:ali,银行:bank}

test('借记卡交易明细里的收入和支出分别重放，银行名称本身不能替代账户证据',()=>{
  const text='中国农业银行\n交易明细\n借记卡(1234)\n星河书店 -16.20\n2026-03-02 12:23:45\n云杉公司 +80.00\n2026-03-02 09:05:12'
  const first=album(accept(fresh(),wx),[text])
  assert.equal(first.book.rows.length,2)
  expectBalances(first.book,{农业银行:6380})
  const second=Intake.shortcut(first.book,text,now)
  assert.equal(second.duplicate,2)
  expectBalances(second.book,{农业银行:6380})
  const uncertain=Intake.shortcut(fresh(),text.replace('借记卡(1234)\n',''),now)
  assert.equal(uncertain.pending,2)
  assert.equal(uncertain.added,0)
  expectBalances(uncertain.book)
})

test('先看本金后补齐手续费，多次扫描手续费只记一次，矛盾手续费核对',()=>{
  const bill=transfer.replace('交易时间','手续费 ¥0.15\n交易时间')
  const synced=accept(accept(fresh(),transfer),bill,true)
  const repeated=accept(synced,bill,true)
  assert.equal(repeated.rows.length,2)
  assert.equal(repeated.history[0].n,2)
  expectBalances(repeated,{农业银行:-4515,工商银行:4500})
  const conflict=Intake.shortcut(repeated,bill.replace('0.15','0.75'),now)
  assert.equal(conflict.pending,1)
  assert.match(conflict.draft.reason,/手续费/)
  expectBalances(conflict.book,{农业银行:-4515,工商银行:4500})
})
test('原路退款和消费同批出现时生成正确关联，分次退款合计超额须核对',()=>{
  const {book}=album(fresh(),[refund,ali])
  assert.equal(book.rows.length,2)
  assert.equal(book.rows.find(x=>x.kind==='refund').refundOf,book.rows.find(x=>x.kind==='expense').id)
  expectBalances(book)
  const other=refund.replace('REFUND000003','REFUND000007')
  const two=album(accept(fresh(),ali),[refund,other])
  assert.equal(two.book.rows.length,1)
  expectBalances(two.book,{农业银行:-1620})
})
test('先传入缺扣款行的草稿，再传入银行明确凭据，待核对自动消退',()=>{
  const first=Intake.shortcut(fresh(),noCard,now)
  assert.equal(first.pending,1)
  const next=accept(first.book,bank)
  assert.deepEqual(Intake.outstanding(next,[first.draft]),[])
  expectBalances(next,{农业银行:-1620})
})
const orders=[['微信','支付宝','银行'],['微信','银行','支付宝'],['支付宝','微信','银行'],
  ['支付宝','银行','微信'],['银行','微信','支付宝'],['银行','支付宝','微信']]

// 相册批量导入走同一组解析、判重、写入和补全步骤。
function album(book,screens){
  const rows=screens.flatMap((text,i)=>{
    const meta=[]
    return PhotoBatch.parse(text,now,meta).rows.map((r,j)=>({...r,...meta[j],pic:i,photoKey:Matching.fingerprint('sample-'+text)+'-'+j}))
  })
  const decisions=Intake.check(book,rows,now)
  const chosen=rows.filter(r=>decisions.get(r).auto)
  const next=Intake.batch(book,chosen,'相册截图',now,decisions)
  return {book:Intake.syncDuplicates(next,decisions,now),decisions:[...decisions.values()].map(d=>d.state)}
}

const brief=wx.split('\n交易单号')[0]
const wx2=wx.replace('WXTEST000001','WXTEST000002')
const byTail=wx.replace('农业银行','')
const noCard=wx.replace('支付方式 农业银行储蓄卡(0000)\n','')

function expectBalances(book,delta={}){
  const report=Accounts.report(BookSchema.validate(book),now)
  const amounts=Object.fromEntries(report.list.map(r=>[r.funding,r.value]))
  const expected={农业银行:100000,工商银行:100000,零钱:100000,余额:100000}
  for(const [name,diff] of Object.entries(delta))expected[name]+=diff
  assert.deepEqual(amounts,expected)
  assert.equal(report.sum,Object.values(expected).reduce((sum,n)=>sum+n,0))
  assert.equal(report.unknown,0)
  assert.equal(report.uncertain,0)
}
function accept(book,text,duplicate=false){
  const result=Intake.shortcut(book,text,now)
  assert.equal(result.draft,undefined)
  assert.equal(result.duplicate,Number(duplicate))
  assert.equal(result.added??0,duplicate?0:1)
  return result.book
}
function expectMerged(book){
  assert.equal(book.rows.length,1)
  const [row]=book.rows
  assert.deepEqual([row.kind,row.cents,row.merchant,row.date,row.fromAccount],['expense',1620,'星河书店',at,'农业银行'])
  assert.deepEqual(new Set(row.channels),new Set(Object.keys(pages)))
  assert.deepEqual(new Map(row.orderHashes.map(r=>[r.source,r.hash])),new Map([
    ['微信',Matching.fingerprint('WXTEST000001')],['支付宝',Matching.fingerprint('ALITEST00002')]
  ]))
  expectBalances(book,{农业银行:-1620})
}

for(const order of orders){
  test('快捷指令及同批相册只扣一次，保留各渠道凭据 · '+order.join(' → '),()=>{
    const screens=order.map(k=>pages[k])
    let book=fresh()
    for(const [i,text] of screens.entries()){
      book=accept(book,text,i>0)
      expectBalances(book,{农业银行:-1620})
    }
    expectMerged(book)
    const batch=album(fresh(),screens)
    assert.deepEqual(batch.decisions.sort(),['duplicate','duplicate','new'])
    expectMerged(batch.book)
    assert.equal(new Set(batch.book.rows[0].photoKeys).size,3)
    const replay=album(batch.book,screens.slice().reverse())
    assert.deepEqual(replay.decisions,['duplicate','duplicate','duplicate'])
    expectMerged(replay.book)
  })
}

test('迟到的详情补足订单、商品和秒数，收单机构不作扣款行',()=>{
  const short=brief.replace('12:23:45','12:23')
  const detail=wx.replace('支付方式','商品 示例文具\n收单机构 中国工商银行\n支付方式')
  const initial=accept(fresh(),short)
  const [original]=initial.rows
  assert.equal(original.timePrecision,'minute')
  assert.ok(!original.orderHash)
  const better=accept(initial,detail,true)
  assert.equal(better.rows[0].id,original.id)
  for(const book of [better,album(fresh(),[short,detail]).book,album(fresh(),[detail,short]).book]){
    assert.equal(book.rows.length,1)
    const [row]=book.rows
    assert.deepEqual([row.orderHash,row.product,row.date,row.timePrecision],[
      Matching.fingerprint('WXTEST000001'),'示例文具',at,'second'
    ])
    assert.equal(row.fromAccount,'农业银行')
    expectBalances(book,{农业银行:-1620})
  }
})

test('已有明确订单的旧流水补全实际扣款账户，不另建一笔',()=>{
  const initial=accept(fresh(),wx)
  const old={...initial,rows:initial.rows.map(r=>({...r,funding:'',fromAccount:'',tailHash:''}))}
  assert.equal(Accounts.report(old,now).unknown,1)
  const book=accept(old,wx,true)
  assert.equal(book.rows.length,1)
  assert.equal(book.rows[0].id,old.rows[0].id)
  assert.equal(book.rows[0].fromAccount,'农业银行')
  expectBalances(book,{农业银行:-1620})
})

test('同秒同额同店的两张微信单分别扣款，再次导入不重复扣款',()=>{
  for(const [a,b] of [[wx,wx2],[wx2,wx]]){
    const two=accept(accept(fresh(),a),b)
    const again=accept(accept(two,b,true),a,true)
    const batch=album(fresh(),[a,b,a,b])
    assert.deepEqual(batch.decisions.sort(),['duplicate','duplicate','new','new'])
    for(const book of [two,again,batch.book]){
      assert.equal(book.rows.length,2)
      assert.deepEqual(new Set(book.rows.map(r=>r.orderHash)),new Set([
        Matching.fingerprint('WXTEST000001'),Matching.fingerprint('WXTEST000002')
      ]))
      expectBalances(book,{农业银行:-3240})
    }
    const ambiguous=Intake.shortcut(two,bank,now)
    assert.equal(ambiguous.pending,1)
    assert.equal(ambiguous.book.rows.length,2)
    expectBalances(ambiguous.book,{农业银行:-3240})
  }
})

test('尾号只和本机配置匹配，未匹配、银行冲突、缺少渠道或付款方式时均不扣款',()=>{
  const book=Finance.configure(fresh(),'农业银行','','0000')
  const linked=accept(book,byTail)
  assert.equal(linked.rows[0].fromAccount,'农业银行')
  assert.equal(linked.rows[0].tailHash,Matching.fingerprint('card:0000'))
  expectBalances(linked,{农业银行:-1620})
  for(const text of [byTail.replace('0000','1111'),wx.replace('农业银行','工商银行'),
      wx.replace('微信支付\n',''),noCard,noCard.replace('交易单号','收单机构 中国工商银行\n交易单号')]){
    const result=Intake.shortcut(book,text,now)
    assert.equal(result.pending,1)
    assert.ok(result.draft.reason)
    assert.equal(result.book.rows.length,0)
    expectBalances(result.book)
  }
})

test('同一订单的两张凭据明确指向不同银行，保留冲突供核对',()=>{
  const paid=accept(fresh(),wx)
  const incoming=wx.replace('农业银行储蓄卡(0000)','工商银行储蓄卡')
  const result=Intake.shortcut(paid,incoming,now)
  assert.equal(result.pending,1)
  assert.ok(result.draft.reason)
  assert.equal(result.book.rows.length,1)
  assert.equal(result.book.rows[0].fromAccount,'农业银行')
  expectBalances(result.book,{农业银行:-1620})
})

test('同批明确银行凭据可以佐证缺失的扣款账户，正序倒序都只扣一次',()=>{
  for(const screens of [[bank,noCard],[noCard,bank]]){
    const {book,decisions}=album(fresh(),screens)
    assert.deepEqual(decisions.sort(),['duplicate','new'])
    assert.equal(book.rows.length,1)
    assert.deepEqual(new Set(book.rows[0].channels),new Set(['微信','银行']))
    assert.equal(book.rows[0].fromAccount,'农业银行')
    expectBalances(book,{农业银行:-1620})
  }
})

test('银行流水先到，支付宝原交易号补全后两笔退款原路返还，重复或超额退款不增加余额',()=>{
  const charged=accept(accept(fresh(),bank),ali,true)
  const partial=refund.replace('16.20','8.10')
  const first=accept(charged,partial)
  expectBalances(first,{农业银行:-810})
  const repeated=accept(first,partial,true)
  expectBalances(repeated,{农业银行:-810})
  const paid=accept(repeated,partial.replace('REFUND000003','REFUND000004'))
  assert.equal(paid.rows.length,3)
  for(const r of paid.rows.slice(1)){
    assert.deepEqual([r.kind,r.cents,r.refundOf,r.toAccount],['refund',810,charged.rows[0].id,'农业银行'])
    assert.equal(r.originalHash,Matching.fingerprint('ALITEST00002'))
  }
  expectBalances(paid)
  const extra=Intake.shortcut(paid,partial.replace('REFUND000003','REFUND000005'),now)
  assert.equal(extra.pending,1)
  assert.equal(extra.book.rows.length,3)
  expectBalances(extra.book)
})

test('原路退款找不到原单、流转缺少一方或实际到账与手续费不符时不更新余额',()=>{
  for(const text of [refund,transfer.replace('转入账户 工商银行储蓄卡\n',''),
      recharge.replace('付款方式 工商银行储蓄卡\n',''),withdrawal.replace('¥29.50','¥27.50')]){
    const result=Intake.shortcut(fresh(),text,now)
    assert.equal(result.pending,1)
    assert.ok(result.draft.reason)
    assert.equal(result.book.rows.length,0)
    expectBalances(result.book)
  }
})

for(const [type,text,from,to,cents,fee] of [
  ['transfer',transfer,'农业银行','工商银行',4500,0],
  ['transfer',transfer.replace('交易时间','手续费 ¥0.15\n交易时间'),'农业银行','工商银行',4500,15],
  ['recharge',recharge,'工商银行','零钱',3100,0],
  ['recharge',recharge.replace('交易时间','手续费 ¥0.20\n交易时间'),'工商银行','零钱',3100,20],
  ['withdrawal',withdrawal,'余额','农业银行',2950,50],
  ['withdrawal',withdrawal.replace('实际到账金额 ¥29.50','实际到账金额 ¥30.00'),'余额','农业银行',3000,50]
]){
  test('本人账户流转 '+type+' '+cents+' 分，只计手续费 '+fee+' 分为支出',()=>{
    const result=Intake.shortcut(fresh(),text,now)
    assert.equal(result.draft,undefined)
    assert.equal(result.added,1)
    assert.equal(result.expense,fee)
    const [row,cost]=result.book.rows
    assert.deepEqual([row.type,row.kind,row.fromAccount,row.toAccount,row.cents],[type,'neutral',from,to,cents])
    if(fee)assert.deepEqual([cost.kind,cost.cents,cost.feeOf,cost.fromAccount],['expense',fee,row.id,from])
    for(const book of [result.book,accept(result.book,text,true)]){
      assert.equal(book.rows.length,fee?2:1)
      expectBalances(book,{[from]:-cents-fee,[to]:cents})
      const totals=Accounts.summary(book.rows)
      assert.equal(totals.reduce((n,r)=>n+r.expense,0),fee)
      assert.equal(totals.reduce((n,r)=>n+r.income,0),0)
    }
  })
}
