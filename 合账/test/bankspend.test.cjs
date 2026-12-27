const {test}=require('node:test')
const assert=require('node:assert/strict')
require('../src/ledger.js')
require('../src/bankspend.js')
const now=new Date(2026,4,13,17,9,4)
const parse=text=>BankSpend.parse(text,now)
const sms='【中国农业银行】您尾号0000的储蓄卡于2026年03月02日12:35在校园餐厅消费人民币23.40元，余额人民币4,201.45元。'
const icbc='中国工商银行\n动账通知\n交易时间 2026-03-03 15:22:19\n交易摘要 POS消费\n交易金额 -1.16\n交易对方 山楂书店\n扣款账户 工商银行储蓄卡(0000)\n可用余额 ¥983.00'
test('农行短信式消费通知仅提取消费，商户和扣款行可确认',()=>{
  assert.deepEqual(parse(sms),{type:'list',source:'银行',bankCards:true,skipped:0,rows:[{
    source:'银行',kind:'expense',funding:'农业银行储蓄卡',merchant:'校园餐厅',order:'',
    date:'2026-03-02 12:35:00',timePrecision:'minute',needsDate:false,cents:2340,confident:true
  }]})
  const trailing=parse('您尾号1234卡于03月02日12时35分支出人民币1,222.30元，商户：海风书店，余额人民币4,201.45元。【工行】')
  assert.equal(trailing.rows[0].funding,'工商银行')
  assert.equal(trailing.rows[0].cents,122230)
  assert.equal(trailing.rows[0].merchant,'海风书店')
  assert.doesNotMatch(JSON.stringify(trailing),/尾号|1234|4,201/)
})
test('工行动账、消费详情、银行借方金额与费用、余额分离',()=>{
  const row=parse(icbc).rows[0]
  assert.equal(row.cents,116)
  assert.equal(row.funding,'工商银行储蓄卡')
  assert.equal(row.merchant,'山楂书店')
  assert.equal(row.timePrecision,'second')
  assert.equal(row.confident,true)
  assert.doesNotMatch(JSON.stringify(row),/0000|983\.00|账户|动账/)
  const detail=parse('农行\n消费详情\n消费金额 ¥76.00\n交易对方 星月图书站\n交易时间 2026-04-15 09:15\n手续费 ¥1.00\n账户余额 ￥85.00')
  assert.equal(detail.rows[0].cents,7600)
  assert.equal(detail.rows[0].funding,'农业银行')
})
test('多条提醒分别取值，不跨卡补充商户或时间',()=>{
  const rows=parse('中国农业银行\n动账通知\n昨天 10:21\n消费金额 ¥36.26\n商户名称 小鸟商店\n动账通知\n今天 08:30\n消费金额 ¥40.00\n商户名称 晓月商店').rows
  assert.deepEqual(rows.map(r=>[r.merchant,r.cents,r.date,r.relativeDays]),[
    ['小鸟商店',3626,'2026-05-12 10:21:00',1],['晓月商店',4000,'2026-05-13 08:30:00',0]
  ])
  const missing=parse(sms.replace('在校园餐厅','')).rows[0]
  assert.equal(missing.merchant,'')
  assert.equal(missing.confident,false)
  const noTime=parse('12:35\n工商银行\n动账通知\n商户名称 海岸茶馆\n支出金额 33.30元').rows[0]
  assert.equal(noTime.needsDate,true)
  assert.equal(noTime.timePrecision,'unknown')
  assert.equal(noTime.confident,false)
})
test('微信和支付宝付款详情中的收单行、卡名、账户余额不会触发银行消费',()=>{
  for(const s of [null,'','微信支付\n交易详情\n支出金额 ¥11.00\n收单银行 中国农业银行\n商户名称 海风书店',
    '支付宝\n付款成功\n¥11.20\n付款方式 中国工商银行储蓄卡(0000)',
    '账单详情\n收单机构\n中国工商银行\n交易时间 2026年04月03日12:32\n消费金额 3.00元',
    '中国农业银行\n我的账户\n储蓄卡(尾号1234)\n账户余额 ￥88.00',
    '中国农业银行\n动账通知\n支出金额\n可用余额 128.00元','动账通知\n交易金额 -12.34元\n商户名称 春日餐厅']){
    assert.equal(parse(s),null,s)
  }
})
test('排除转账、失败、非人民币、非支出、金额冲突、异常时间和敏感信息',()=>{
  for(const reason of ['退款','转账','还款','充值','收入','撤销','失败','未支付','待扣款','冻结','处理中','外币','信用卡']){
    assert.equal(parse(icbc+'\n'+reason),null,reason)
  }
  for(const bad of [icbc+'\n交易金额 ¥2.00',sms.replace('12:35','25:30'),sms.replace('23.40','23.401'),
    icbc.replace('-1.16','+1.16'),sms.replace('23.40','0.00')])assert.equal(parse(bad),null,bad)
  for(const secret of ['手机号 18800000000','卡号 0000-0000-0000-0000','验证码 123456','安全码 987']){
    assert.throws(()=>parse(icbc+'\n'+secret),e=>/敏感/.test(e.message)&&!/\d/.test(e.message))
  }
})
test('不采纳余额、额度、扣款计划或日期数字，晚于当前的交易留作核对',()=>{
  for(const line of ['账户余额(人民币) ¥120.00','账户余额：人民币 ¥91.00','消费额度 ¥68.00','预计扣款 ¥19.00','消费金额 2026-04-12']){
    assert.equal(parse('中国农业银行\n消费提醒\n'+line),null,line)
  }
  assert.equal(parse(sms.replace('03月02日12:35','05月13日20:15')).rows[0].confident,false)
})
