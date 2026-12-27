const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const name of ['ledger','schema','accounts','balances','receipt','quick','wxdetail','wxcards','alicards','income','bankspend','afterbalance','billlist','matching','finance','movements','capture','photos','intake'])
  require('../src/'+name+'.js')

const now=new Date(2026,2,3,21,30,45)
const stamp='2026-03-03 08:10:30'
const four=['微信零钱 123.00','支付宝余额 200.00','中国农业银行储蓄卡 (0000)','可用余额 500.00元',
  '中国工商银行储蓄卡(0000)','账户余额 ¥600.00','余额更新时间 '+stamp].join('\n')
const salary=['中国农业银行','入账通知','入账时间 2026-03-03 11:30:11','交易摘要 代发工资',
  '入账金额 +1,000.00','入账账户 农业银行储蓄卡(0000)','交易单号 BANK20260303001','余额 ¥8,000.00'].join('\n')
const interest='工商银行\n动账通知\n入账时间 2026-03-03 15:22:19\n交易摘要 活期结息\n入账金额 +1.16\n入账账户 工商银行储蓄卡(0000)\n可用余额 ¥983.00'
const wallet='支付宝\n收钱成功\n收款金额 10.00元\n手续费 ¥0.15\n实际到账 ¥9.85\n付款方 青云公司\n转入账户 支付宝余额\n到账时间 2026-03-03 09:51\n账户余额 182.70元\n支付宝交易号 ALI000001'
const cash='微信支付\n账单详情\n+８．８０\n收款成功\n收款时间 2026年3月3日 11:23:45\n付款方：测试团队\n付款方式：工商银行信用卡(0000)\n收款账户：零钱\n交易单号：4200000000202603030000000007'
const run=(text,book=BookSchema.fresh())=>Intake.shortcut(book,text,now)
const snapshot=()=>run(four).book
function photo(text) {
  const meta=[]
  const {rows,skipped}=PhotoBatch.parse(text,now,meta)
  assert.equal(skipped,0)
  assert.equal(rows.length,meta.length)
  return rows.map((r,i)=>({...r,...meta[i]}))
}
const report=book=>Accounts.report(book,now)
const values=book=>Object.fromEntries(report(book).list.map(r=>[r.funding,r.value]))
const item=(funding,cents,date=stamp,timePrecision='second')=>({funding,cents,date,timePrecision})

test('一个页面更新四项余额，重复执行、关闭自动入账、同一家银行多张卡均不重复累加',()=>{
  const first=run(four)
  assert.equal(first.status,'balances')
  assert.deepEqual(first.updates,[
    item('零钱',12300),item('余额',20000),item('农业银行',50000),item('工商银行',60000)
  ])
  assert.deepEqual(first.book.rows,[])
  assert.deepEqual(first.book.history,[])
  assert.equal(first.report.sum,142300)
  assert.doesNotMatch(JSON.stringify(first.book),/储蓄卡|尾号|\(0000\)/)
  const again=run(four,first.book)
  assert.deepEqual([again.updates.length,again.duplicate,again.skipped],[0,4,0])
  assert.equal(again.book,first.book)
  const off={...BookSchema.fresh(),smartCapture:false}
  const preview=run(four,off)
  assert.equal(preview.preview,true)
  assert.equal(preview.book,off)
  assert.equal(preview.report.sum,142300)
  const ambiguous=run('农业银行\n储蓄卡（1111）\n余额 75.00元\n储蓄卡（2222）\n余额 140.02元',first.book)
  assert.deepEqual([ambiguous.updates.length,ambiguous.skipped],[0,2])
  assert.equal(ambiguous.book,first.book)
})

test('微信与支付宝按实际扣款银行合并，确认退款返还至原银行，撤销后重新计算',()=>{
  const shop='微信支付\n账单详情\n支付成功\n商户名称 风车书屋\n实付金额 ¥15.28\n交易时间 2026-03-03 13:28:32\n付款方式 农业银行储蓄卡\n交易单号 4200000000202603030000000010'
  const meal='支付宝\n账单详情\n交易成功\n交易对方 青松食堂\n实付金额 ¥10.11\n交易时间 2026-03-03 12:10:32\n付款方式 农业银行储蓄卡\n支付宝交易号 ALI900001'
  const back='支付宝\n退款成功\n交易对方 青松食堂\n退款金额 ¥3.05\n退款时间 2026-03-03 13:15:32\n退款账户 农业银行储蓄卡\n支付宝交易号 ALI900001'
  const book=run(meal,run(shop,snapshot()).book).book
  assert.deepEqual(book.rows.map(r=>r.source),['微信','支付宝'])
  assert.equal(values(book).农业银行,47461)
  const rows=photo(back)
  assert.equal(rows[0].kind,'refund')
  assert.equal(Intake.check(book,rows,now).get(rows[0]).auto,true)
  const next=Intake.batch(book,rows,'相册截图',now)
  assert.deepEqual(Accounts.summary(next.rows),[{funding:'农业银行',income:0,expense:2539,refund:305,n:3}])
  assert.equal(values(next).农业银行,47766)
  assert.equal(report(next).sum,140066)
  const undone={...next,rows:next.rows.filter(r=>r.batch!==next.history[0].id)}
  assert.deepEqual(report(undone),report(book))
})

test('四渠道到账正确归集，交易后的余额校准一次，付款人卡号不参与计算',()=>{
  let book=snapshot()
  for(const [text,name,cents] of [[cash,'零钱',880],[wallet,'余额',985],[salary,'农业银行',100000],[interest,'工商银行',116]]){
    const x=run(text,book)
    assert.deepEqual([x.status,x.added,x.pending,x.sum],['batch',1,0,cents])
    assert.deepEqual(x.groups,[{funding:name,income:cents,expense:0,refund:0,n:1}])
    if(text===cash)assert.deepEqual(x.book.balances,book.balances)
    else assert.equal(x.book.balances.find(r=>r.funding===name).anchorId,x.book.rows.at(-1).id)
    book=x.book
    const again=run(text,book)
    assert.deepEqual([again.added,again.duplicate,again.pending],[0,1,0])
  }
  assert.deepEqual(values(book),{'零钱':13180,'余额':18270,'农业银行':800000,'工商银行':98300})
  assert.equal(report(book).sum,929750)
  assert.equal(report(book).uncertain,0)
  assert.deepEqual(book.rows.map(r=>[r.source,r.kind,r.category]),['微信','支付宝','银行','银行'].map(s=>[s,'income','收入']))
  assert.equal(book.rows[2].id,'bank:t:BANK20260303001')
  assert.doesNotMatch(JSON.stringify(book),/尾号|8,000|信用卡|983\.00|余额更新时间/)
})

test('银行收入在相册和操作按钮间查重，同一交易号金额不同不能默默覆盖',()=>{
  const rows=photo(salary)
  const r=rows[0]
  assert.deepEqual([r.source,r.kind,r.merchant,r.cents,r.funding,r.confident,r.needsDate,r.timePrecision],
    ['银行','income','工资',100000,'农业银行储蓄卡',true,false,'second'])
  const book=snapshot()
  assert.equal(Intake.check(book,rows,now).get(r).auto,true)
  const imported=Intake.batch(book,rows,'相册截图',now)
  assert.equal(imported.rows[0].id,'bank:t:BANK20260303001')
  assert.equal(run(salary,imported).duplicate,1)
  assert.equal(Intake.check(run(salary,book).book,rows,now).get(r).state,'duplicate')
  const conflict=run(salary.replace('1,000.00','1,100.00'),imported)
  assert.deepEqual([conflict.added,conflict.pending,conflict.duplicate],[0,1,0])
  assert.equal(values(conflict.book).农业银行,800000)
})

test('相对时间的收入截图待核对，快捷指令可用当日时间。转账、账户不明或关闭智能入账时停在草稿',()=>{
  const book=snapshot()
  const today=cash.replace('2026年3月3日','今天')
  const rows=photo(today)
  assert.deepEqual([rows[0].relativeDays,rows[0].needsDate],[0,true])
  assert.equal(Intake.check(book,rows,now).get(rows[0]).auto,false)
  assert.equal(run(today,book).added,1)
  const transfer='微信支付\n收到转账\n来自：测试甲\n+¥10.50\n到账账户 零钱\n今天 15:10'
  for(const result of [run(transfer,book),run(cash.replace('收款账户：零钱',''),book),
    run(salary,{...book,smartCapture:false})]){
    assert.deepEqual([result.added,result.pending,result.book.rows.length],[0,1,0])
    assert.equal(report(result.book).sum,142300)
  }
})

test('按账户余额时间推算，只加减快照后且已发生的流水，同秒同分钟或仅日期算不确定',()=>{
  const base=snapshot()
  const dates=[['08:10:29','second'],['08:10:30','second'],['08:10:31','second'],['08:10:00','minute'],
    ['08:11:00','minute'],['00:00:00','day'],['21:30:45','second'],['21:30:46','second']]
  const rows=dates.map(([t,timePrecision],i)=>({funding:'零钱',kind:'expense',cents:2**i,date:'2026-03-03 '+t,timePrecision}))
  const r=report({...base,rows})
  assert.equal(r.uncertain,3)
  assert.equal(r.sum,142300-4-16-64)
  const minute=Accounts.apply(BookSchema.fresh(),[item('零钱',1000,'2026-03-03 08:10:00','minute')],now).book
  const m=report({...minute,rows})
  assert.equal(m.uncertain,5)
  assert.equal(m.sum,1000-16-64)
  const renewed=run('微信零钱 ¥0.00\n余额更新时间 2026-03-03 09:00:00',base).book
  assert.equal(values({...renewed,rows}).零钱,-64)
  assert.equal(renewed.balances[0].previous.cents,12300)
})

test('未标明的付款不猜来源，信用卡与储蓄卡分开，标为不计收支的转账不改变余额',()=>{
  const date='2026-03-03 15:35:12'
  const rows=['','储蓄卡','银行卡','组合支付','花呗','农业银行信用卡','工商银行储蓄卡'].map(funding=>({funding,cents:100,kind:'expense',date}))
  rows.push({kind:'neutral',merchant:'本人转账',funding:'工商银行',date,cents:4000})
  const b={...snapshot(),rows}
  assert.deepEqual(values(b),{'零钱':12300,'余额':20000,'农业银行':50000,'工商银行':59900})
  assert.equal(report(b).unknown,4)
  const groups=Accounts.summary(rows)
  assert.equal(groups.length,7)
  assert.deepEqual(groups.map(x=>Accounts.label(x.funding)),['未标明','储蓄卡','银行卡','组合支付','花呗','农业银行信用卡','工商银行'])
  assert.deepEqual(Accounts.common.map(Accounts.label),['微信零钱','支付宝余额','农业银行','工商银行'])
})

test('连续余额照片查重，较旧、同刻不同金额、未来快照不会覆盖当前值',()=>{
  const first={...item('工商银行储蓄卡',18000),photoKey:'a'.repeat(64)+'-1'}
  const second={...item('工商银行',25200,'2026-03-03 15:00:00'),photoKey:'b'.repeat(64)+'-1'}
  const one=Accounts.apply(BookSchema.fresh(),[first],now).book
  const two=Accounts.apply(one,[second],now).book
  assert.equal(two.balances.length,1)
  assert.deepEqual(two.balances[0].previous,{...first,funding:'工商银行'})
  for(const item of [first,second]){
    const repeated=Accounts.apply(two,[{...item,date:'2026-03-03 16:00:00'}],now)
    assert.deepEqual([repeated.updates.length,repeated.duplicate],[0,1])
    assert.equal(repeated.book,two)
  }
  for(const date of [stamp,second.date,'2026-03-04 00:00:00']){
    const rejected=Accounts.apply(two,[item('工商银行',45000,date)],now)
    assert.deepEqual([rejected.updates.length,rejected.skipped],[0,1])
    assert.equal(rejected.book,two)
  }
  const manual=Accounts.apply(two,[item('工商银行',45000,stamp)],now,true).book
  assert.equal(values(manual).工商银行,45000)
  assert.deepEqual(manual.balances[0].previous,second)
})

test('新旧备份可恢复，拒绝重复账户、无效金额时间和非法历史快照',()=>{
  const base=run(salary,snapshot()).book
  const book=run('支付宝余额 99.90\n更新时间 2026-03-03 12:00:00',base).book
  const restore=b=>BookSchema.validate(JSON.parse(JSON.stringify(b)))
  assert.deepEqual(restore(book),book)
  assert.deepEqual(report(restore(book)),report(book))
  const old={v:1,rows:[],history:[]}
  assert.deepEqual(restore(old),old)
  assert.equal(report(old).sum,0)
  const b=book.balances.find(x=>x.funding==='余额')
  for(const invalid of [[b,b],[{...b,cents:-1}],[{...b,cents:12.5}],[{...b,date:'2026-02-30 10:02:00'}],
    [{...b,timePrecision:'now'}],[{...b,photoKey:'raw-image'}],[{...b,previous:item('零钱',100)}],
    [item('工商银行储蓄卡',1200)],[item('花呗',1200)],[item('未知账户',1200)]]){
    assert.throws(()=>restore({...book,balances:invalid}),/备份/)
  }
})

test('农行与微信的同笔支出仅扣一次，明确的交易后余额校准一次',()=>{
  const bank='【中国农业银行】您尾号0000的储蓄卡于2026年03月03日12:35在校园餐厅消费人民币23.40元，余额人民币4,201.45元。'
  const wx='微信支付\n账单详情\n校园餐厅\n-23.40\n支付成功\n支付时间 2026-03-03 12:35:12\n支付方式 农业银行储蓄卡'
  const a=run(bank,snapshot())
  assert.equal(a.added,1)
  assert.equal(a.book.rows[0].funding,'农业银行储蓄卡')
  assert.equal(values(a.book).农业银行,420145)
  assert.equal(run(wx,a.book).status,'duplicate')
  const b=run(wx,snapshot())
  assert.equal(b.added,1)
  assert.equal(run(bank,b.book).duplicate,1)
  assert.equal(photo(bank)[0].confident,true)
})

test('收支混合账单只归入明确的到账账户和扣款账户',()=>{
  const list='微信支付账单\n月光影院 -5.00 2026-03-03 10:05\n收款账户 工行\n扣款账户 微信零钱\n校内补助 +6.00 2026-03-03 09:05 收款账户：工行借记卡(4321)\n付款方式 花呗\n勤工补助 +7.00 2026-03-03 08:05\n到账方式\n农行'
  const x=run(list,snapshot())
  assert.equal(x.added,3)
  assert.equal(x.pending,0)
  assert.deepEqual(values(x.book),{零钱:11800,余额:20000,农业银行:50000,工商银行:60600})
  assert.equal(x.groups.reduce((n,r)=>n+r.income,0),1300)
})

test('孤立的余额金额不自动入账，相册可选账户，明确快捷来源可直接同步',()=>{
  const hint=run('余额（元）\n275.00')
  assert.equal(hint.status,'balanceHint')
  assert.equal(hint.book.balanceHints[0].cents,27500)
  assert.equal(hint.book.rows.length,0)
  assert.equal(run('余额（元）\n275.00',hint.book).book.balanceHints.length,1)
  assert.deepEqual(Balances.parse('余额（元）\n275.00',now,true).items.map(x=>[x.funding,x.cents]),[['',27500]])
  assert.equal(values(run('合账来源：支付宝\n余额（元）\n275.00').book).余额,27500)
  assert.equal(values(run('合账来源：工行手机银行\n账户余额（元）\n100.00').book).工商银行,10000)
  assert.equal(Balances.parse('信用卡\n可用余额 200.00',now,true),null)
})

test('批量余额逐账户决定，只核对无来源、时间冲突或未标时间的覆盖',()=>{
  const old=snapshot()
  const known=item('零钱',19200,'2026-03-03 13:00:00')
  const latest={...known,cents:19500,date:'2026-03-03 14:00:00'}
  const missing={...known,funding:''}
  const uncertain={...known,funding:'余额',timePrecision:'estimated'}
  const same={...known,funding:'工商银行',cents:60900}
  const conflict={...same,cents:61500}
  const bank={...known,funding:'农业银行储蓄卡',date:'2026-03-03 19:12:46',timePrecision:'estimated',trustedTime:true}
  const plan=Accounts.plan(old,[known,latest,missing,uncertain,same,conflict,bank],now)
  assert.deepEqual(plan.auto,[latest,bank])
  assert.deepEqual(plan.review,[missing,uncertain,same,conflict])
  assert.equal(plan.skipped,1)
  const next=Accounts.apply(old,plan.auto,now).book
  assert.deepEqual(values(next),{'零钱':19500,'余额':20000,'农业银行':19200,'工商银行':60000})
  assert.equal(next.rows.length,0)
  assert.equal(Accounts.plan(next,[known,latest,bank],now).skipped,3)
  assert.equal(Accounts.plan({...old,smartCapture:false},[latest],now).review.length,1)
})

test('删除或撤销校准过余额的流水时恢复原余额，保留其他账户独立校准',()=>{
  const initial=snapshot()
  const withSalary=run(salary,initial).book
  const current=run(interest,withSalary).book
  const again=Accounts.detach(current,new Set([current.rows[0].id]))
  assert.equal(again.balances.find(r=>r.funding==='农业银行').cents,50000)
  assert.deepEqual(again.balances.find(r=>r.funding==='工商银行'),current.balances.find(r=>r.funding==='工商银行'))
  const removed=Accounts.detach(current,new Set(current.rows.map(r=>r.id)))
  assert.deepEqual(removed.balances,initial.balances)
  assert.deepEqual(Accounts.detach(run(salary).book,new Set([current.rows[0].id])).balances,[])
})

test('首页合计只加已录账户的现有余额，同一张卡跨平台支出、零钱收入和退款各归各处',()=>{
  const base=run('农业银行\n账户余额 500.00\n微信零钱 80.00\n余额更新时间 '+stamp).book
  assert.equal(report(base).sum,58000)
  const wx='微信支付\n账单详情\n春水书屋\n-20.00\n支付成功\n支付时间 2026-03-03 12:35:12\n支付方式 农业银行储蓄卡'
  const ali='支付宝\n账单详情\n交易成功\n交易对方 小鹿面馆\n实付金额 ¥10.00\n交易时间 2026-03-03 13:42:32\n付款方式 农业银行储蓄卡\n支付宝交易号 ALI900001'
  const first=run(wx,base).book
  assert.deepEqual(values(first),{农业银行:48000,零钱:8000})
  assert.equal(report(first).sum,56000)
  const second=run(ali,first).book
  const third=run(cash,second).book
  assert.deepEqual(values(third),{农业银行:47000,零钱:8880})
  const refund={...third.rows[1],id:'partial',kind:'refund',date:'2026-03-03 16:12:15',cents:222}
  const final={...third,rows:[...third.rows,refund]}
  assert.deepEqual(values(final),{农业银行:47222,零钱:8880})
  assert.equal(report(final).sum,56102)
  assert.equal(Accounts.summary(final.rows).find(r=>r.funding==='农业银行').expense,3000)
})
