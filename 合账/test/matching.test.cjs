const {test} = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
require('../src/matching.js')

// 纯合成记录。默认有明确秒数，没有订单号。
const row = (fields = {}) => ({
  source:'微信', merchant:'云杉咖啡（北门店）', kind:'expense', cents:1234,
  date:'2026-04-05 12:40:27', note:'', ...fields
})
function both(a,b,state) {
  for (const [old,next] of [[a,b],[b,a]]) {
    const result = Matching.index([old]).match(next)
    assert.equal(result.state,state,JSON.stringify({old,next,result}))
    assert.equal(result.hit,state==='new'?null:old)
    if (state!=='new') assert.ok(result.reason)
  }
}

test('单号支持账本编码与草稿字段，优先于商户、时间和付款方式',()=>{
  const old = row({id:'wx:t:TEST%2F%2B01',funding:'零钱'})
  const draft = row({order:'TEST/+01',merchant:'其他名称',date:'2026-04-06 00:00:00',funding:'工商银行'})
  both(old,draft,'conflict')
  both(old,{...draft,funding:'零钱'},'duplicate')
  both(old,{...draft,cents:1235},'conflict')
  both(old,{...draft,kind:'income'},'conflict')
  both(old,row({order:'TEST/+02'}),'new')
  both(row({source:'支付宝',id:'ali:t:ABC-01'}),row({source:'支付宝',order:'ABC-01'}),'duplicate')
  both(row({id:'wx:t:ABC-01'}),row({source:'支付宝',id:'ali:t:ABC-01'}),'new')
})
test('平台、收支和金额严格分开，隔天和明显不同时刻放行',()=>{
  for (const change of [{source:'支付宝'},{kind:'income'},{kind:'refund'},{kind:'neutral'},{cents:1250},
    {date:'2026-04-04 12:40:27'},{date:'2026-04-05 13:40:27'},{date:'2026-04-05 12:47:27',timePrecision:'estimated'}]) {
    both(row(),row(change),'new')
  }
  both(row({source:''}),row({source:''}),'new')
  both(row({date:'2026-02-30 12:40:27'}),row({date:'2026-02-30 12:40:27'}),'new')
})
test('渠道前缀、全角空格和分店格式归一，不混淆门店',()=>{
  for (const merchant of ['财付通-微信支付-云 杉 咖 啡 (北门店)','商户消费：云杉咖啡－北门店',
    '支付给　云杉咖啡（北门店）','扫二维码付款-云杉咖啡(北门店)']) {
    both(row(),row({merchant}),'duplicate')
  }
  both(row({merchant:'ＫＦＣ 肯德基（东门店）'}),row({merchant:'肯德基-东门店'}),'duplicate')
  for (const merchant of ['云杉咖啡（南门店）','晨曦咖啡（北门店）','云杉咖啡']) {
    both(row(),row({merchant}),'new')
    both(row(),row({merchant,timePrecision:'day'}),'new')
  }
})
test('精确秒互不相同则不直接合并，分钟记录和同分钟的秒级流水可以对应',()=>{
  both(row(),row({id:'wx:t:TEST-02'}),'duplicate')
  both(row({timePrecision:'second'}),row({date:'2026-04-05 12:40:00',timePrecision:'second'}),'possible')
  both(row(),row({date:'2026-04-05 12:40:51'}),'possible')
  both(row(),row({date:'2026-04-05 12:40',timePrecision:'minute'}),'duplicate')
  both(row(),row({date:'2026-04-05 12:40:00',via:'list',note:'账单列表识别'}),'duplicate')
  both(row(),row({date:'2026-04-05 12:41:00',timePrecision:'minute'}),'possible')
  both(row({date:'2026-04-05 00:00:00',timePrecision:'second'}),row({date:'2026-04-05 00:00:00',timePrecision:'second'}),'duplicate')
})
test('不把自动填充的日期、时间、用途或备注当作可靠证据',()=>{
  for(const changes of [{needsDate:true},{timePrecision:'day'},{timePrecision:'unknown'},{timePrecision:'estimated'},
    {date:'2026-04-05'},{date:'2026-04-05 00:00:00'},{via:'quick'},{via:'inbox'},{note:'相册识别 · 仅日期'},
    {note:'快捷指令 · 付款页'},{note:'手动添加'},{merchant:''},{merchant:'未知商户'}]) {
    both(row(),row(changes),'possible')
  }
  for(const merchant of ['早餐','交易成功','备注：云杉咖啡','扫码付款','二维码收款','用途:文具','']) {
    const r=row({merchant,note:'云杉咖啡（北门店）'})
    both(r,{...r},'possible')
  }
  both(row({via:'quick',timePrecision:'second'}),row(),'duplicate')
  both(row({merchant:'蜂鸟便利店',note:'云杉咖啡（北门店）'}),row(),'new')
})
test('可兼容付款方式细化，矛盾时保留核对',()=>{
  const named = row({funding:'工商银行储蓄卡'})
  for (const funding of ['银行卡','储蓄卡','工商银行','中国工商银行借记卡','']) both(named,row({funding}),'duplicate')
  for (const funding of ['农业银行储蓄卡','信用卡','工商银行信用卡','零钱']) both(named,row({funding}),'possible')
  both(row({funding:'零钱'}),row({funding:'零钱通'}),'possible')
})
test('官方文件内的序号区分同秒同额消费和部分退款，重读原文件识别为重复',()=>{
  const body = type=>['2026-04-05 12:40:27','云杉咖啡（北门店）',type,'12.34',type==='支出'?'支付成功':'退款成功',type==='支出'?'':'TEST-SPLIT']
  const records=Ledger.parse([['交易时间','交易对方','收/支','金额','当前状态','交易单号'],
    body('支出'),body('支出'),body('收入'),body('收入')],'微信').records
  assert.equal(records.length,4)
  const index=Matching.index([])
  for(const r of records){
    assert.equal(index.match(r).state,'new')
    index.add(r)
  }
  for(const r of records)assert.equal(index.match({...r}).state,'duplicate')
  const original=row({order:'TEST-SPLIT'})
  both(original,{...original,kind:'refund'},'new')
  both({...original,kind:'refund'},records[2],'possible')
  both({...original,kind:'refund'},row({kind:'refund',order:'TEST-SPLIT',cents:500}),'new')
})
test('批内增量匹配只读调用方记录，精确订单优先，多个同额候选不猜',()=>{
  const old=Object.freeze(row({merchant:'未知商户'}))
  const items=Object.freeze([old]),index=Matching.index(items)
  const a=Object.freeze(row({id:'wx:t:TEST-A'})),b=Object.freeze(row({id:'wx:t:TEST-B'}))
  assert.equal(index.match(a).state,'possible')
  index.add(a)
  assert.equal(index.match(row()).hit,a)
  index.add(b)
  assert.equal(index.match(row()).state,'possible')
  assert.equal(index.match({...b}).hit,b)
  assert.equal(index.match({...b,cents:100}).state,'conflict')
  assert.equal(items.length,1)
  const drafts=Matching.index([])
  const first=row({timePrecision:'minute'})
  drafts.add(first)
  assert.equal(drafts.match({...first}).state,'duplicate')
  assert.deepEqual(drafts.match(row({merchant:'橘子茶馆'})),{state:'new',hit:null,reason:''})
})
