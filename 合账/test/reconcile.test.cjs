const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const f of ['ledger','schema','receipt','quick','billlist','wxdetail','wxcards','alicards','accounts','balances','income','bankspend','matching','finance','movements','capture','reconcile'])require('../src/'+f+'.js')
const day='2026-12-27'
const date=day+' 12:10:00'
const base={id:'wx:t:20012345',date,merchant:'海风食堂',source:'微信',category:'餐饮',kind:'expense',cents:1350,note:''}
const blank=BookSchema.fresh()
const wx=(...rows)=>Ledger.parse([
 ['交易时间','交易对方','收/支','金额(元)','支付方式','当前状态','交易单号'],
 ...rows
])
const payment=(method='/',amount='13.50',id='20012345',direction='支出')=>
 [date,base.merchant,direction,amount,method,'支付成功',id]
const ali=()=>Ledger.parse([
 ['交易时间','交易分类','交易对方','收/支','金额','收/付款方式','交易状态','交易订单号'],
 [date,'餐饮','海风食堂','支出','13.50','余额','交易成功','20012345']
])
function selectFiles(book,files){
 const plan=Reconcile.plan(book,files)
 return {plan,book:Reconcile.apply(book,plan,plan.rows,'batch-a',day)}
}
test('手选表格先预览，跳过未完成流水并报告无效行，确认只写入有效记录',()=>{
 const parsed=wx(payment(),payment('零钱','金额不详','2'),[date,'虚构店铺','支出','9.99','零钱','支付失败','3'])
 const plan=Reconcile.plan(blank,[parsed])
 assert.equal(plan.invalid,1)
 assert.equal(plan.skipped,1)
 assert.deepEqual(plan.rows,[base])
 assert.deepEqual(plan.summaries,['微信 · 1 笔'])
 assert.equal(blank.rows.length,0)
 const book=Reconcile.apply(blank,plan,plan.rows,'batch-a',day)
 assert.deepEqual(book.rows,[{...base,batch:'batch-a'}])
 assert.deepEqual(book.history,[{id:'batch-a',date:day,source:'微信支付',n:1,mode:'manual'}])
 assert.equal('consumed' in book,false)
 assert.equal(blank.rows.length,0)
})
test('两平台相同单号各自记账，一次确认只建一个批次，再次导入不创建空历史',()=>{
 const files=[wx(payment()),ali(),wx(payment())]
 const x=selectFiles(blank,files)
 assert.equal(x.plan.duplicates,1)
 assert.equal(x.book.history.length,1)
 assert.deepEqual(x.book.rows.map(r=>r.id),['wx:t:20012345','ali:t:20012345'])
 assert.equal(x.book.history[0].source,'两个平台')
 assert.equal(x.book.history[0].n,2)
 const repeat=selectFiles(x.book,files)
 assert.equal(repeat.plan.duplicates,3)
 assert.deepEqual(repeat.book,x.book)
})
test('旧账本和旧历史可继续使用，补全付款方式不覆盖分类和金额',()=>{
 const old=BookSchema.validate({...blank,rows:[{...base,category:'学习'}],consumed:['legacy'],
   history:[{id:'legacy',date:day,n:1,source:'微信支付',mode:'scheduled'}]})
 const next=selectFiles(old,[wx(payment('零钱'))])
 assert.equal(next.plan.funds.size,1)
 assert.deepEqual(next.book.rows,[{...old.rows[0],funding:'零钱'}])
 assert.deepEqual(next.book.history,old.history)
 assert.deepEqual(next.book.consumed,old.consumed)
 assert.equal(old.rows[0].funding,undefined)
 assert.equal(selectFiles(next.book,[wx(payment('信用卡'))]).book.rows[0].funding,'零钱')
})
test('同单号补齐旧卡种和银行名，卡种不符、银行冲突或非银行卡时不改',()=>{
 for(const [before,incoming,expected] of [
   ['储蓄卡','农业银行储蓄卡','农业银行储蓄卡'],
   ['信用卡','工商银行','工商银行信用卡'],
   ['银行卡','农业银行','农业银行'],
   ['农业银行','储蓄卡','农业银行储蓄卡'],
   ['工商银行','工商银行信用卡','工商银行信用卡'],
   ['工商银行','农业银行储蓄卡','工商银行'],
   ['工商银行储蓄卡','农业银行储蓄卡','工商银行储蓄卡'],
   ['信用卡','农业银行储蓄卡','信用卡'],
   ['零钱','农业银行储蓄卡','零钱'],
   ['工商银行储蓄卡','银行卡','工商银行储蓄卡']
 ]){
   const prev={...base,funding:before,category:'学习'}
   const seed=BookSchema.validate({...blank,rows:[prev]})
   const files=[wx(payment(incoming))]
   const x=selectFiles(seed,files)
   assert.deepEqual(x.book.rows,[{...prev,funding:expected}])
   assert.equal(x.plan.funds.size,Number(before!==expected))
   assert.equal(x.plan.rows.length,0)
   assert.equal(x.plan.duplicates,1)
   assert.equal(prev.funding,before)
   assert.equal(selectFiles(x.book,files).plan.funds.size,0)
 }
 assert.throws(()=>BookSchema.validate({...blank,rows:[{...base,funding:'工商银行储蓄卡(0000)'}]}))
})
test('多个文件一起导入也可补齐同笔账的银行和卡类',()=>{
 const x=selectFiles(blank,['银行卡','储蓄卡','农业银行'].map(funding=>wx(payment(funding))))
 assert.equal(x.plan.rows.length,1)
 assert.equal(x.plan.funds.size,1)
 assert.equal(x.book.rows[0].funding,'农业银行储蓄卡')
})
test('同单号金额或方向冲突逐笔列出，保留原单，其他正常记录可选入账',()=>{
 const seed={...blank,rows:[base]}
 const x=selectFiles(seed,[wx(payment('工商银行','7.77'),payment('农业银行','13.50','20012345','不计收支')),
   wx(payment('零钱','19.90','5'))])
 assert.deepEqual(x.plan.conflicts.map(pair=>[pair.before,pair.after.cents,pair.after.kind]),[[base,777,'expense'],[base,1350,'neutral']])
 assert.equal(x.plan.funds.size,0)
 assert.equal(x.plan.duplicates,0)
 assert.equal(x.book.rows.length,2)
 assert.deepEqual(x.book.rows[0],base)
 assert.equal(x.book.rows[1].cents,1990)
})
test('手工、相册与集中核对的记录均参加交叉查重，疑似重复默认排除，可逐笔选入',()=>{
 for(const origin of [{},{via:'inbox',batch:'b'},{via:'list',batch:'c'}]){
   const same={...base,id:'local:test',...origin,timePrecision:'second'}
   const exact=Reconcile.plan({...blank,rows:[same]},[wx(payment())])
   assert.equal(exact.duplicates,1)
   assert.equal(exact.fuzzy.length,0)
   const previous={...same,timePrecision:'estimated'}
   const seed={...blank,rows:[previous]}
   const plan=Reconcile.plan(seed,[wx(payment()),ali()])
   assert.deepEqual(plan.fuzzy,[base])
   assert.deepEqual(plan.pairs,[previous])
   assert.equal(plan.rows.length,1)
   const accepted=Reconcile.apply(seed,plan,plan.rows,'only-ali',day)
   assert.deepEqual(accepted.rows.map(r=>r.id),['local:test','ali:t:20012345'])
   assert.equal(accepted.history[0].source,'支付宝')
   const both=Reconcile.apply(seed,plan,[...plan.rows,...plan.fuzzy],'both',day)
   assert.equal(both.rows.length,3)
   assert.equal(both.history[0].n,2)
   assert.equal(seed.rows.length,1)
 }
})
test('支付文字仅保留明确的分类，不保存支付方式的卡片标识',()=>{
 const payment='微信支付\n支付成功\n收款方：海风食堂\n￥13.50\n付款方式\n示例银行储蓄卡(1234)'
 const x=Capture.decide({...blank,quickLimit:5000},payment,new Date(2026,11,27,12,0))
 assert.equal(x.status,'pending')
 assert.match(x.draft.reason,/扣款账户/)
 assert.equal(x.draft.funding,'储蓄卡')
 assert.doesNotMatch(JSON.stringify(x.draft),/示例银行|1234/)
 assert.equal(x.draft.merchant,'海风食堂')
 assert.throws(()=>BookSchema.validate({...blank,rows:[{...base,funding:'示例银行(1234)'}]}))
})

test('微信和支付宝单笔付款，收单机构不能冒充扣款行',()=>{
 const now=new Date(2026,11,27,12,0)
 for(const source of ['微信支付','支付宝']){
   const s=source+'\n支付成功\n收款方：海风食堂\n￥13.50\n收单机构：工商银行'
   const x=Capture.decide({...blank,quickLimit:5000},s+'\n付款方式\n中国农业银行储蓄卡(0000)',now)
   assert.equal(x.status,'saved')
   assert.equal(x.row.funding,'农业银行储蓄卡')
   assert.equal(x.row.merchant,'海风食堂')
   assert.doesNotMatch(JSON.stringify(x.row),/工商银行|0000|中国农业/)
   assert.equal(Capture.recognize(s,now).draft.funding,undefined)
   assert.equal(Capture.recognize(s+'\n付款方式：零钱',now).draft.funding,'零钱')
   const missing=Capture.recognize(source+'\n支付成功\n收单机构\n工商银行\n¥13.50',now)
   assert.equal(missing.draft.merchant,'')
   assert.equal(missing.eligible,false)
 }
})

test('付款方式不能被识别成付款方，真正的付款方仍表示收入',()=>{
 for(const label of ['付款方式','付 款 方 式','付款方\n式','付款方 式']){
   const s='支付宝\n支付成功\n小江便利店\n￥9.99\n'+label+'\n余额宝'
   const r=Capture.recognize(s)
   assert.equal(r.draft.kind,'expense')
   assert.equal(r.draft.merchant,'小江便利店')
 }
 const x=Capture.recognize('微信支付\n收款成功\n付款方\n甲同学\n¥9.90')
 const item=x.draft.rows?.[0]||x.draft
 assert.equal(item.kind,'income')
 assert.equal(item.merchant,'甲同学')
 assert.equal(x.eligible,false)
 const y=Capture.recognize('微信支付\n支付成功\n付款方式\n示例银行(1234)\n¥6.00')
 assert.equal(y.draft.merchant,'')
 assert.equal(y.eligible,false)
})
