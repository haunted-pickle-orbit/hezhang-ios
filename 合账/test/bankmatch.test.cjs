const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
require('../src/ledger.js')
require('../src/accounts.js')
require('../src/matching.js')

// 银行和支付渠道各自独立编号，账户只取已识别的银行和卡类。
const row=(source,overrides={})=>({
  source,kind:'income',merchant:'晴川图书店',date:'2026-04-15 10:06:27',
  timePrecision:'second',cents:2325,funding:'农业银行储蓄卡',...overrides
})
const bank=row('银行',{funding:'农业银行',id:'bank:t:TEST-BANK-1'})
const wx=row('微信',{order:'TEST-WX-2'})
const ali=row('支付宝',{id:'ali:t:TEST-ALI-3'})
function both(left,right,state,api=Matching){
  for(const [existing,candidate] of [[left,right],[right,left]]){
    const result=api.index([existing]).match(candidate)
    assert.equal(result.state,state)
    assert.equal(result.hit,state==='new'?null:existing)
    if(state!=='new')assert.ok(result.reason)
  }
}

test('已知同银行账户双向识别收入和支出，渠道单号不同仍可去重',()=>{
  for(const app of [wx,ali]){
    both(bank,app,'duplicate')
    both({...bank,merchant:'财付通-晴川图书店',kind:'expense'},
      {...app,kind:'expense',date:'2026-04-15 10:06:00',timePrecision:'minute'},'duplicate')
  }
  both({...bank,funding:'中国工商银行借记卡'},{...wx,funding:'工商银行'},'duplicate')
  both({...bank,order:'TEST-BANK-1',id:undefined},bank,'duplicate')
  both(bank,{...bank,order:'TEST-BANK-1',id:undefined,cents:1111},'conflict')
})

test('同额同日但平台、账户或方向不符不应互拦',()=>{
  both(wx,ali,'new')
  both({...wx,order:''},{...ali,id:''},'new')
  for(const funding of ['工商银行','建设银行储蓄卡','农业银行信用卡','银行卡','储蓄卡','零钱','余额','余额宝','组合支付','']){
    both(bank,{...wx,funding},'new')
  }
  both({...bank,funding:'储蓄卡'},wx,'new')
  both({...bank,funding:''},{...wx,funding:''},'new')
  both(bank,{...ali,kind:'expense'},'new')
  both(bank,{...ali,cents:2300},'new')
  both(bank,{...ali,date:'2026-04-16 10:06:27'},'new')
  both(bank,{...ali,date:'2026-04-15 13:06:27'},'new')
})

test('仅日期、估计时间、银行摘要、不同收款名和到账延迟均只能提示核对',()=>{
  for(const change of [
    {timePrecision:'estimated'},{timePrecision:'day',date:'2026-04-15 00:00:00'},
    {needsDate:true},{merchant:''},{merchant:'微信支付'},{merchant:'财付通'},
    {merchant:'晴川图书店北门分店'},{date:'2026-04-15 10:06:30'},{date:'2026-04-15 10:09:26'}
  ])both({...bank,...change},wx,'possible')
  for(const merchant of ['工资','利息','银行收款','转账收入']){
    both({...bank,merchant},{...ali,merchant},'possible')
  }
  both({...bank,kind:'refund'},{...wx,kind:'refund'},'possible')
})

test('同批多来源逐条加入，多个强候选不自动合并，同平台明确单号优先',()=>{
  const idx=Matching.index([])
  idx.add(wx)
  assert.equal(idx.match(ali).state,'new')
  assert.equal(idx.match(bank).state,'duplicate')
  idx.add(ali)
  assert.equal(idx.match(bank).state,'possible')
  idx.add(bank)
  assert.equal(idx.match({...wx}).hit,wx)
  assert.equal(idx.match({...bank,cents:9999}).state,'conflict')
})

test('旧版环境没有 Accounts 时同样以已知银行归并，不误合信用卡',()=>{
  const legacy={Ledger}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/matching.js'),'utf8'),legacy)
  both(bank,wx,'duplicate',legacy.Matching)
  both(bank,{...ali,funding:'农业银行信用卡'},'new',legacy.Matching)
  both(bank,{...ali,funding:'工商银行储蓄卡'},'new',legacy.Matching)
  both(wx,ali,'new',legacy.Matching)
})
