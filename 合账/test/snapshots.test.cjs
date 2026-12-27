const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const name of ['ledger','schema','accounts','balances','matching','finance'])require('../src/'+name+'.js')

const blank=()=>BookSchema.fresh()
const now=new Date(2026,3,30,23,59,59)
const end=m=>new Date(2026,m,0,23,59,59)
const snap=(funding,cents,day,extra={})=>({funding,cents,date:'2026-'+day+' 12:00:00',timePrecision:'second',...extra})
const photo=(k)=>k.repeat(64)+'-1'
const row=(id,kind,cents,day,extra={})=>({id,kind,cents,date:'2026-'+day+' 15:00:00',timePrecision:'second',
  source:'微信',merchant:'示例商户',category:'其他',note:'',funding:'零钱',...extra})
const values=report=>Object.fromEntries(report.list.map(x=>[x.funding,x.value]))
const run=(book,...items)=>Accounts.apply(book,items,now).book

test('迁移旧账本的 previous，不变更原对象；历史月末只取当时已有的可靠读数和流水',()=>{
  const old={...blank(),balances:[{...snap('零钱',1000,'03-01'),previous:snap('零钱',500,'02-01')},
    snap('余额',550,'04-02')],rows:[row('a','expense',100,'02-02'),row('b','income',33,'03-02')]}
  const copy=structuredClone(old)
  const migrated=Accounts.migrate(old)
  assert.deepEqual(old,copy)
  assert.deepEqual(Accounts.migrate(migrated),migrated)
  assert.equal(migrated.snapshots.length,3)
  assert.ok(migrated.snapshots.every(s=>s.trustedTime&&!s.previous))
  assert.deepEqual(Accounts.report(migrated,end(1),true).missing,['零钱','余额'])
  assert.deepEqual(values(Accounts.report(migrated,end(2),true)),{零钱:400})
  assert.deepEqual(values(Accounts.report(migrated,end(3),true)),{零钱:1033})
  assert.deepEqual(values(Accounts.report(migrated,end(4))),{零钱:1033,余额:550})
  assert.deepEqual(values(Accounts.report(old,end(2))),{零钱:400})
})

test('连续导入、旧截图补录和追溯重复截图，只有可信的最新一条影响当前余额',()=>{
  const items=['03-02','01-02','02-02','04-02'].map((d,i)=>snap('余额',i*200,d,{photoKey:photo('abcd'[i])}))
  const plan=Accounts.plan(blank(),items,now)
  assert.deepEqual(plan.auto,[items[3]])
  assert.equal(plan.history.length,3)
  const result=Accounts.apply(blank(),[...plan.auto,...plan.history],now)
  assert.equal(result.archived,3)
  assert.equal(result.book.snapshots.length,4)
  for(const [i,cents] of [200,400,0,600].entries())assert.equal(Accounts.report(result.book,end(i+1),true).sum,cents)
  const delayed=snap('余额',880,'01-13',{photoKey:photo('e')})
  const later=run(result.book,delayed)
  assert.equal(Accounts.report(later,now).sum,600)
  assert.equal(Accounts.report(later,end(1),true).sum,880)
  const repeated=Accounts.apply(later,[{...items[1],date:'2026-04-25 00:00:00',cents:1}],now)
  assert.equal(repeated.book,later)
  assert.equal(repeated.duplicate,1)
  assert.equal(Accounts.apply(later,[snap('余额',1900,'05-01')],now).book,later)
  assert.equal(Accounts.report(Accounts.revert(later,'余额',true),now).sum,0)
  assert.equal(Accounts.revert(later,'余额',false).snapshots.length,0)
})

test('首次无明确时间的照片可供当前估算，无法可靠推断历史时列入缺失且不覆盖可靠记录',()=>{
  const a=snap('农业银行',838,'01-16',{timePrecision:'estimated',photoKey:photo('a')})
  const b=snap('农业银行',1045,'02-18',{timePrecision:'estimated',trustedTime:true,photoKey:photo('b')})
  const c=snap('农业银行',730,'03-14',{timePrecision:'estimated',photoKey:photo('c')})
  const one=run(blank(),a)
  assert.equal(one.snapshots[0].trustedTime,false)
  assert.equal(Accounts.report(one,now).list[0].estimated,true)
  assert.deepEqual(Accounts.report(one,end(1),true).missing,['农业银行'])
  const two=run(one,b)
  assert.deepEqual(Accounts.plan(two,[c],now).review,[c])
  assert.equal(run(two,c),two)
  assert.equal(Accounts.report(two,end(2),true).sum,1045)
  assert.equal(Accounts.report(two,end(1),true).sum,0)
  const measured=run(two,snap('农业银行',902,'04-01',{photoKey:photo('d')}))
  const back=Accounts.apply(measured,[snap('农业银行',50,'03-18',{photoKey:photo('e')})],now,true)
  assert.equal(Accounts.report(back.book,now).sum,902)
  assert.equal(back.archived,1)
})

test('转账、充值、提现只动两端账户，手续费只扣一次，退款回到账户，早于快照的流水不再次消费',()=>{
  const start=run(blank(),snap('农业银行',10000,'01-01'),snap('零钱',1200,'01-02'),snap('余额',0,'01-01'))
  const move=(id,type,cents,fromAccount,toAccount,day)=>row(id,'neutral',cents,day,{type,fromAccount,toAccount})
  const rows=[
    move('t0','recharge',600,'农业银行','零钱','01-01'),
    move('t1','transfer',400,'零钱','余额','01-03'),
    move('t2','withdrawal',100,'余额','农业银行','01-04'),
    row('fee','expense',10,'01-04',{fromAccount:'余额',feeOf:'t2'}),
    row('old','expense',200,'01-01'),
    row('shop','expense',350,'01-05',{fromAccount:'农业银行'}),
    row('back','refund',150,'01-06',{toAccount:'农业银行',refundOf:'shop'}),
    row('subsidy','income',290,'01-07',{toAccount:'余额'}),
    row('future','expense',100,'05-11')]
  const report=Accounts.report({...start,rows},now)
  assert.deepEqual(values(report),{农业银行:9300,零钱:800,余额:580})
  assert.equal(report.sum,10680)
  const wallet=report.list.find(a=>a.funding==='余额')
  assert.deepEqual([wallet.transferIn,wallet.transferOut,wallet.expense,wallet.income],[400,100,10,290])
  assert.equal(Accounts.summary(rows).reduce((n,g)=>n+g.n,0),6)
  const bad=Accounts.report({...start,rows:[move('incomplete','transfer',322,'农业银行','','02-01')]},now)
  assert.equal(bad.unknown,1)
  assert.equal(bad.sum,11200)
})

test('交易后快照锚定、历史删除和批量撤销重算每个账户，无需写入修正交易',()=>{
  const first=run(blank(),snap('零钱',1200,'01-01'))
  const rows=[1,2,3].map(i=>row('cost'+i,'expense',100,'0'+i+'-12'))
  const updates=rows.map((r,i)=>({row:r,snapshot:{...snap('零钱',1100-i*100,'01-01'),date:r.date}}))
  const incoming=Accounts.syncAfter({...first,rows},updates,now).book
  assert.equal(incoming.snapshots.length,4)
  assert.equal(Accounts.report(incoming,now).sum,900)
  assert.deepEqual(Accounts.report(incoming,now).discrepancies,[])
  const without=Finance.remove(incoming,['cost2','cost3'])
  assert.equal(without.snapshots.length,2)
  assert.equal(Accounts.report(without,now).sum,1100)
  const detached=Accounts.detach(without,new Set(['cost1']))
  const edited={...detached,rows:[{...without.rows[0],cents:55}]}
  assert.equal(Accounts.report(edited,now).sum,1145)
  assert.equal(Accounts.report(Finance.remove(edited,['cost1']),now).sum,1200)
})

test('差额显示推算、实测和可能原因；撤销误录后原因消失，绝不创建收入或消费',()=>{
  const book=run(blank(),snap('零钱',500,'01-01'),snap('零钱',400,'01-03',{photoKey:photo('d')}))
  book.rows=[row('one','expense',100,'01-02'),row('two','expense',100,'01-02')]
  const before=structuredClone(book)
  const [gap]=Accounts.report(book,now).discrepancies
  assert.deepEqual([gap.actual,gap.expected,gap.delta],[400,300,100])
  assert.match(gap.reason,/重复/)
  assert.match(gap.reason,/识别/)
  assert.deepEqual(book,before)
  assert.deepEqual(Accounts.report(Finance.remove(book,['two']),now).discrepancies,[])
  assert.equal(Accounts.report(book,end(1),true).sum,400)
})

test('自定义账户采用稳定标识，拒绝未知账户、损坏的快照和重复照片',()=>{
  const id='custom:pocket-1'
  const b=Finance.configure(blank(),id,'日常备用金','')
  const book=run(b,snap(id,645,'02-01'))
  assert.equal(Accounts.label(id,book),'日常备用金')
  assert.equal(Accounts.cashKey(id),id)
  assert.equal(Accounts.validSet(book.balances,book),true)
  assert.equal(Accounts.validSet(book.balances,blank()),false)
  assert.deepEqual(values(Accounts.report({...book,rows:[row('one','expense',25,'02-03',{fromAccount:id})]},now)),{[id]:620})
  const s=snap('零钱',205,'02-02',{photoKey:photo('b')})
  for(const invalid of [[{...s,trustedTime:'yes'}],[s,{...s,date:'2026-03-02 18:00:00'}],[s,s],[{...s,previous:s}]]){
    assert.equal(Accounts.validSnapshots(invalid,book),false)
  }
})

test('手动更正同一时点可撤销，按历史序号移除不改变其他账户及其交易',()=>{
  const account='工商银行'
  const history=snap(account,1350,'01-02')
  const source=snap(account,1020,'02-01',{photoKey:photo('e'),previous:history})
  const original={...blank(),balances:[snap('零钱',950,'01-01'),{...snap(account,1180,'03-04'),previous:source}]}
  const migrated=Finance.migrate(original)
  assert.equal(migrated.snapshots.length,4)
  assert.equal(Accounts.report(migrated,end(1),true).sum,2300)
  const corrected=Accounts.apply(migrated,[snap(account,1200,'02-01')],now,true).book
  const entries=Accounts.records(corrected,account)
  assert.deepEqual(entries.map(r=>[r.cents,r.superseded]),[[1180,true],[1200,false],[1020,true],[1350,false]])
  assert.equal(Accounts.report(corrected,now).sum,2150)
  assert.equal(run(corrected,{...source,date:'2026-04-01 11:11:11'}),corrected)
  const undone=Accounts.removeSnapshot(corrected,entries[1].index)
  assert.deepEqual(undone,migrated)
  const erased=Accounts.removeSnapshot(undone,entries[3].index)
  assert.deepEqual(Accounts.report(erased,end(1),true).missing,[account])
  assert.equal(Accounts.report(erased,now).sum,2130)
  assert.equal(erased.rows.length,0)
})

test('同批不确定的时间不抢占可信时间，核对后补录无图片指纹的旧快照也不应更改当前值',()=>{
  const trusted=snap('余额',541,'03-06',{photoKey:photo('a')})
  const guessed=snap('余额',659,'03-14',{timePrecision:'estimated',photoKey:photo('c')})
  const earlier=snap('余额',423,'02-28',{pic:0})
  for(const batch of [[guessed,trusted],[trusted,guessed]]){
    const result=Accounts.apply(blank(),batch,now)
    assert.equal(result.skipped,1)
    assert.equal(Accounts.report(result.book,now).sum,541)
    const saved=Accounts.apply(result.book,[earlier],now,true)
    assert.equal(saved.archived,1)
    assert.equal(Accounts.report(saved.book,end(2),true).sum,423)
    assert.equal(Accounts.report(saved.book,now).sum,541)
  }
})

test('快捷指令重复读到未标时间的相同余额时保持快照不变，出现新交易后再询问',()=>{
  const text='微信零钱 ¥58.46'
  const first=Accounts.live(blank(),text,new Date(2026,2,1))
  const replay=Accounts.live(first.book,text,now)
  assert.equal(replay.status,'balances')
  assert.equal(replay.duplicate,1)
  assert.equal(replay.book,first.book)
  const updated={...first.book,rows:[row('cost','expense',130,'03-01')]}
  const conflict=Accounts.live(updated,text,now)
  assert.equal(conflict.status,'balanceHint')
  assert.equal(conflict.book.snapshots.length,1)
  assert.equal(Accounts.report(conflict.book,now).sum,5716)
})
