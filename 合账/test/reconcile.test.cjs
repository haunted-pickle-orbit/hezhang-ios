const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const f of ['ledger','schema','receipt','quick','billlist','wxdetail','wxcards','capture','reconcile'])require('../src/'+f+'.js')
const day='2026-12-27'
const date=day+' 12:10:00'
const base={id:'wx:t:20012345',date,merchant:'海风食堂',source:'微信',category:'餐饮',kind:'expense',cents:1350,note:''}
const blank=BookSchema.fresh()
const part=(key,records=[base],extra={})=>({key,parsed:{source:'微信',records,skipped:0,invalid:0,...extra}})
const schedule=(seed,parts)=>Reconcile.scheduled(seed,parts,'a',day)
test('可导入文件单独处理，异常表没有被当作完成',()=>{
 const x=schedule(blank,[part('w'),{key:'x'},part('a',[{...base,id:'wx:t:3'}],{invalid:1}),part('d')])
 assert.deepEqual(x.book.consumed,['w','d'])
 assert.equal(x.report.failed,1)
 assert.equal(x.report.held,1)
 assert.equal(x.report.duplicates,1)
 assert.equal(x.book.rows.length,1)
 assert.equal(x.book.history[0].mode,'scheduled')
 assert.equal(blank.rows.length,0)
 assert.equal(schedule(x.book,[part('w'),part('d')]).report.processed,0)
})
test('一次任务只建一个批次，重复表格不创建空历史',()=>{
 const x=schedule(blank,[part('x'),part('y',[{...base,id:'ali:t:1',source:'支付宝'}])])
 assert.equal(x.book.history.length,1);assert.equal(x.book.rows.length,2)
 assert.equal(x.book.history[0].source,'两个平台')
 const next=schedule(x.book,[part('z')])
 assert.equal(next.report.duplicates,1)
 assert.deepEqual(next.book.history,x.book.history)
})
test('旧版遇到同订单可补全付款方式，不覆盖已选的分类和金额',()=>{
 const old={...blank,rows:[{...base,category:'学习'}]}
 const next=schedule(old,[part('a',[{...base,funding:'零钱'}])])
 assert.equal(next.report.updated,1)
 assert.equal(next.book.rows[0].category,'学习')
 assert.equal(next.book.rows[0].funding,'零钱')
 assert.equal(next.book.history.length,0)
 assert.equal(old.rows[0].funding,undefined)
 assert.equal(schedule(next.book,[part('b',[{...base,funding:'信用卡'}])]).book.rows[0].funding,'零钱')
})
test('同单号金额或方向变动不跳过，整份转核对，其他表照常处理',()=>{
 const seed={...blank,rows:[base]}
 const x=schedule(seed,[part('a',[{...base,cents:777}]),part('b',[{...base,kind:'neutral'}]),part('c',[{...base,cents:1990,id:'wx:t:5'}])])
 assert.equal(x.report.held,2)
 assert.deepEqual(x.book.consumed,['c'])
 assert.equal(x.book.rows[0].cents,1350)
 assert.equal(x.book.rows.length,2)
})
test('集中核对的支出与原表交叉检查，未完成交易不会每次重试',()=>{
 const seed={...blank,rows:[{...base,id:'inbox:test',batch:'b',via:'inbox'}]}
 const x=schedule(seed,[part('a'),part('b',[],{skipped:1})])
 assert.deepEqual(x.book.consumed,['b'])
 assert.equal(x.report.held,1)
 assert.equal(x.book.rows.length,1)
})
test('支付文字仅保留明确的分类，不保存支付方式的卡片标识',()=>{
 const payment='微信支付\n支付成功\n收款方：海风食堂\n￥13.50\n付款方式\n示例银行储蓄卡(1234)'
 const x=Capture.decide({...blank,quickLimit:5000},payment,new Date(2026,11,27,12,0))
 assert.equal(x.status,'saved')
 assert.equal(x.row.funding,'储蓄卡')
 assert(!JSON.stringify(x.book).includes('示例银行'))
 assert(!JSON.stringify({...x.row,id:''}).includes('1234'))
 assert.equal(x.row.merchant,'海风食堂')
 assert.throws(()=>BookSchema.validate({...blank,rows:[{...base,funding:'示例银行(1234)'}]}))
})

test('付款方式不能被识别成付款方，真正的付款方仍表示收入',()=>{
 for(const label of ['付款方式','付 款 方 式','付款方\n式','付款方 式']){
   const s='支付宝\n支付成功\n小江便利店\n￥9.99\n'+label+'\n余额宝'
   const r=Capture.recognize(s)
   assert.equal(r.draft.kind,'expense')
   assert.equal(r.draft.merchant,'小江便利店')
 }
 const x=Capture.recognize('微信支付\n收款成功\n付款方\n甲同学\n¥9.90')
 assert.equal(x.draft.kind,'income')
 assert.equal(x.draft.merchant,'甲同学')
 assert.equal(x.eligible,false)
 const y=Capture.recognize('微信支付\n支付成功\n付款方式\n示例银行(1234)\n¥6.00')
 assert.equal(y.draft.merchant,'')
 assert.equal(y.eligible,false)
})
