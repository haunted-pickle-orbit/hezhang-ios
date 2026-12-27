const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const mod of ['ledger','schema','accounts','matching','finance','movements','photos','intake'])require('../src/'+mod+'.js')
const now=new Date(2026,5,1,15,0,0)
const row={id:'wx:t:SYNTHETIC001',source:'微信',merchant:'飞鸟书店',category:'学习',note:'原分类已确认',
  cents:2300,funding:'农业银行储蓄卡',date:'2026-06-01 12:31:12',kind:'expense'}
const snap={funding:'农业银行',date:row.date,cents:17700,anchorId:row.id,timePrecision:'second'}
test('旧版表格、快照、原单与退款引用按同一组标识迁移，多次打开一致',()=>{
  const back={...row,id:'wx:r:'+encodeURIComponent(JSON.stringify(['SYNTHETIC001',row.date,400]))+':1',refundOf:row.id,
    date:'2026-06-01 12:32:20',kind:'refund',cents:400}
  const legacy={v:1,history:[],rows:[{...row},back],balances:[{...snap,previous:{funding:'农业银行',cents:20000,date:'2026-05-02 00:00:00',timePrecision:'day'}}]}
  const old=JSON.stringify(legacy),book=Finance.migrate(legacy)
  assert.equal(JSON.stringify(legacy),old)
  assert.ok(!JSON.stringify(book).includes('SYNTHETIC001'))
  assert.equal(book.accounts.length,6)
  assert.equal(book.rows[0].id,'wx:h:'+Matching.fingerprint('SYNTHETIC001'))
  assert.equal(book.rows[0].fromAccount,'农业银行')
  assert.equal(book.rows[0].note,row.note)
  assert.equal(book.rows[1].toAccount,'农业银行')
  assert.equal(book.rows[1].originalHash,book.rows[0].orderHash)
  assert.equal(book.rows[1].refundOf,book.rows[0].id)
  assert.equal(book.balances[0].anchorId,book.rows[0].id)
  assert.equal(book.snapshots.length,2)
  assert.equal(Accounts.report(book,now).sum,18100)
  assert.deepEqual(Finance.migrate(JSON.parse(JSON.stringify(book))),book)
  assert.equal(Matching.index(book.rows).match(row).state,'duplicate')
  assert.equal(Accounts.report(Finance.remove(book,book.rows.map(x=>x.id)),now).sum,20000)
})
test('自定义账户落账、历史收入、删改回算及隐藏卡号',()=>{
  const custom='custom:lake'
  let book=Finance.configure(Finance.migrate(BookSchema.fresh()),custom,'星湖钱包','1234')
  assert.ok(!JSON.stringify(book).includes('"1234"'))
  book=Accounts.apply(book,[{...snap,anchorId:undefined,funding:custom,cents:7200}],now).book
  const income=Finance.record({...row,kind:'income',date:'2026-06-01 14:09:11',funding:undefined,toAccount:custom})
  const later=Finance.migrate({...book,rows:[income]})
  assert.equal(later.rows[0].toAccount,custom)
  assert.equal(Accounts.report(later,now).sum,9500)
  assert.equal(Accounts.report({...later,rows:[{...income,date:'2026-06-01 09:09:09'}]},now).sum,7200)
  assert.equal(Accounts.report(Finance.remove(later,[later.rows[0].id]),now).sum,7200)
})
test('尾号只匹配明确已记过的本方银行卡，尾号相同的不同银行不能代猜',()=>{
  const tailHash=Matching.fingerprint('card:1234')
  const stored=Finance.record({...row,tailHash})
  const data=rows=>{
    const r={kind:'expense',tailHash,merchant:'画室',funding:'银行卡'}
    Finance.resolve({...BookSchema.fresh(),rows},[r])
    return r
  }
  assert.equal(data([stored]).funding,'农业银行')
  assert.ok(Finance.missing(data([stored,{...stored,funding:'工商银行'}])))
  assert.ok(Finance.missing(data([{...stored,fundingEvidence:'跨平台凭据'}])))
})
test('只有相邻可信快照和单笔精确流水都吻合，才允许余额佐证',()=>{
  const snapshots=[{...snap,date:'2026-06-01 12:31:00',cents:20000},{...snap,date:'2026-06-01 12:31:26'}]
  const input={...row,source:'支付宝',timePrecision:'second',confident:true,funding:''}
  for(const [extra,ok] of [[snapshots,true],[[snapshots[0],{...snapshots[1],trustedTime:false}],false],
    [snapshots.concat(snapshots.map(s=>({...s,funding:'工商银行'}))),false]]){
    const r={...input}
    Finance.resolve(BookSchema.fresh(),[r],extra)
    assert.equal(r.funding,ok?'农业银行':'')
  }
})
test('外部转账不能把收款银行计作自己的资产',()=>{
  assert.equal(Movements.identify('转账给同学','农业银行','工商银行'),null)
  assert.equal(Movements.identify('银行卡转账成功 收款人某某','农业银行','工商银行'),null)
  assert.equal(Movements.identify('话费充值成功','零钱','工商银行'),null)
})
