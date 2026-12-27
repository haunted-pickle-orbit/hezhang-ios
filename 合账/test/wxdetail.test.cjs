const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const f of ['ledger','schema','receipt','billlist','quick','wxdetail','wxcards','alicards','accounts','balances','income','bankspend','matching','finance','movements','capture'])require('../src/'+f+'.js')
const now=new Date(2026,2,8,13,20,0),book={...BookSchema.fresh(),quickLimit:5000}
const order='4200000000202603080000000001'
const barcode='3200000000000000000000000000'
const fields=[['当前状态','支付成功'],['支付时间','2026年3月8日 12:34:56'],['商品','样例餐厅粥铺'],['商户全称','虚构大学'],
  ['收单机构','示例商业银行'],['支付方式','农业银行储蓄卡(9876)'],['交易单号',order],['商户单号','可在支持的商户扫码退款']]
const header='18:00 5G\n全部账单\n账单详情\n样例餐厅粥铺\n-4.00\n'
const footer='\n'+barcode+'\n账单服务\n对订单有疑惑 发起群收款\n在此商户的交易 申请电子凭证\n本服务由财付通提供'
const text=header+fields.map(x=>x.join(' ')).join('\n')+footer
const decide=(s,b=book)=>Capture.decide(b,s,now)
test('微信详情绕开列表的长号拦截，按商品识别食堂商户与餐饮分类，条码和卡片标识不存储',()=>{
 for(const t of [text,text.replaceAll('\n',' '),text.replaceAll(' ', '\n'),text.replace(/\s/g,''),text.replace('-4.00','− ４ ． ００'),text.replace(order,order.slice(0,17)+'\n'+order.slice(17))]){
   const x=decide(t)
   assert.equal(x.status,'saved',x.draft?.reason)
   const r=x.row
   assert.equal(r.cents,400)
   assert.equal(r.kind,'expense')
   assert.equal(r.merchant,'样例餐厅粥铺')
   assert.equal(r.category,'餐饮')
   assert.equal(r.date,'2026-03-08 12:34:56')
   assert.equal(r.funding,'农业银行储蓄卡')
   assert.equal(r.id,'wx:t:'+order)
   assert.doesNotMatch(JSON.stringify(x),/扫码退款|9876|示例银行|32000000000000/)
 }
})
test('微信识别列顺序与标签值分行，零钱、信用卡识别；不会将字段标签当成商户',()=>{
 const columns=header+fields.map(x=>x[0]).join('\n')+'\n'+fields.map(x=>x[1]).join('\n')+footer
 const x=decide(columns)
 assert.equal(x.status,'saved')
 assert.equal(x.row.merchant,'样例餐厅粥铺')
 assert.equal(x.row.id,'wx:t:'+order)
 for(const funding of ['零钱','零钱通','工商银行信用卡']){
   assert.equal(decide(text.replace('农业银行储蓄卡(9876)',funding)).row.funding,funding)
 }
})
test('收单行与付款行不同时只认支付方式对应的银行，列错位时不猜',()=>{
 const rows=fields.map(([label,value])=>[label,label==='收单机构'?'中国工商银行':label==='支付方式'?'中国农业银行储蓄卡(0000)':value])
 const paired=header+rows.map(x=>x.join(' ')).join('\n')+footer
 const cols=header+rows.map(x=>x[0]).join('\n')+'\n'+rows.map(x=>x[1]).join('\n')+footer
 for(const s of [paired,paired.replace(/\s/g,''),cols]){
   const x=decide(s)
   assert.equal(x.status,'saved',x.draft?.reason)
   assert.equal(x.row.funding,'农业银行储蓄卡')
   assert.equal(decide(s.replace('中国农业银行储蓄卡(0000)','零钱')).row.funding,'零钱')
   assert.equal(decide(s.replace('中国农业银行储蓄卡(0000)','中国建设银行')).row.funding,'建设银行')
   const missing=decide(s.replace('中国农业银行储蓄卡(0000)',''))
   assert.equal(missing.status,'pending')
   assert.equal(missing.draft.funding,undefined)
   assert.doesNotMatch(JSON.stringify(x.row),/工商银行|中国农业|储蓄卡\(/)
 }
})
test('同单号去重，旧金额上限不再拦截，正常退款和混合金额保持警惕',()=>{
 const b=decide(text).book
 assert.equal(decide(text,b).status,'duplicate')
 assert.equal(decide(text.replace('-4.00','-6.00'),b).status,'pending')
 assert.equal(decide(text,BookSchema.fresh()).status,'saved')
 assert.equal(decide(text,{...book,quickLimit:399}).status,'saved')
 for(const bad of ['已退款','已退回','退款中','支付失败','短信验证码','支付密码','动态口令','银行卡号','OTP','+¥10.00','本月支出']){
   assert.throws(()=>decide(text+'\n'+bad))
 }
 for(const t of [text.replace('3月8日','3月7日'),text.replace('-4.00','4.00'),text.replace('支付时间 2026年3月8日 12:34:56','支付时间 时间不清楚'),text.replace('财付通',''),text.replace(order,order.slice(0,17)),text+'\n优惠 1元',text+'\n外币']){
   assert.equal(decide(t).status,'pending')
 }
})
test('支持将多卡片和单笔详情交叉核对，金额不同不受影响',()=>{
 const x=decide(text)
 const r=decide('微信支付\n账单详情>\n样例面店\n使用测试银行储蓄卡(1234) 支付\n¥ 8.00\n账单详情>\n样例餐厅粥铺\n使用零钱支付\n￥4.00\n账单详情>\n我的账单\n支付服务\n优惠',x.book)
 assert.equal(r.status,'pending')
 assert.ok(r.draft.cards)
 assert.deepEqual(r.draft.rows.map(t=>t.cents),[800,400])
 assert.ok(r.draft.rows.every(t=>t.needsDate))
 const index=Capture.index(x.book.rows)
 assert.equal(index.find(r.draft.rows[1]).id,x.row.id)
 assert.equal(index.find(r.draft.rows[0]),undefined)
})

test('微信详情带优惠和明确实付时仅生成待核对草稿，不把优惠当消费',()=>{
 const t=text.replace('当前状态 支付成功','当前状态 支付成功\n订单金额 ¥4.00\n已优惠 ¥0.20\n实付金额 ¥3.80')
 const x=decide(t)
 assert.equal(x.status,'pending')
 assert.equal(x.draft.cents,380)
 assert.equal(x.draft.order,order)
 assert.equal(x.draft.merchant,'样例餐厅粥铺')
 assert.equal(decide(text.replace('支付成功','交易成功')).status,'pending')
 assert.throws(()=>decide(t+'\n¥2.00'),/金额/)
 assert.throws(()=>decide(t.replace('-4.00','').replace('实付金额 ¥3.80','')),/金额/)
})
