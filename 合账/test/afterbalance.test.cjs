const { test } = require('node:test')
const assert = require('node:assert/strict')
for (const name of ['ledger','schema','accounts','bankspend','income','afterbalance']) require('../src/' + name + '.js')

const { parse } = AfterBalance
const now = new Date(2026,5,20,21,5,7)
const stamp = '2026-06-14 17:25:38'
const expected = (funding,cents,date=stamp,timePrecision='second') => ({funding,cents,date,timePrecision})
const sms = '【中国农业银行】您尾号0000的借记卡于2026年6月14日17:25在松月书局消费人民币36.75元，余额人民币1,260.05元。'
const icbc = '中国工商银行\n动账通知\n交易时间 '+stamp+'\n交易摘要 POS消费\n交易金额 -20.60\n交易对方 栗子书铺\n扣款账户 工商银行储蓄卡(0000)\n可用余额 ¥782.15'
const salary = '【中国农业银行】您尾号0000的储蓄卡于2026年06月14日17:25收入工资人民币3,200.00元，余额人民币4,100.55元。'
const interest = '工行\n动账通知\n入账时间 '+stamp+'\n交易摘要 活期结息\n入账金额 +1.88\n入账账户 工行储蓄卡(0000)\n可用余额 ¥904.00'
const ali = '支付宝\n收钱成功\n收款金额 12.00元\n手续费 ¥0.12\n实际到账 ¥11.88\n付款方 茶山工坊\n转入账户 支付宝余额\n到账时间 '+stamp+'\n账户余额 288.70元\n支付宝交易号 ALI000009'
const wx = '微信支付\n账单详情\n青山面馆\n-18.50\n支付成功\n支付时间 '+stamp+'\n付款方式：微信零钱\n交易后余额：¥61.20'
const payment = Object.freeze({source:'微信',kind:'expense',cents:1850,date:stamp,timePrecision:'second',funding:'零钱'})

test('农行、工行消费和到账通知只返回本笔后的账户余额，时间沿用交易精度', () => {
  for (const [text,method,answer] of [
    [sms,BankSpend,expected('农业银行',126005,'2026-06-14 17:25:00','minute')],
    [icbc,BankSpend,expected('工商银行',78215)],
    [salary,IncomeCapture,expected('农业银行',410055,'2026-06-14 17:25:00','minute')],
    [interest,IncomeCapture,expected('工商银行',90400)],
    [sms.replace('【中国农业银行】','').replace('17:25','17时25分')+'【农行】',BankSpend,
      expected('农业银行',126005,'2026-06-14 17:25:00','minute')]
  ]) {
    const row = Object.freeze(method.parse(text,now).rows[0])
    assert.deepEqual(parse(text,row),answer)
    assert.equal(Accounts.validSet([answer]),true)
    assert.doesNotMatch(JSON.stringify(answer),/尾号|0000|工坊|工资|动账|商户|消费|储蓄卡/)
  }
})

test('微信支付、支付宝余额付款仅提取明确的交易后余额，允许为零及分行数字', () => {
  for (const field of ['交易后余额','扣款后可用余额','支付后零钱余额','当前余额','剩余余额','可用余额','账户余额']) {
    assert.deepEqual(parse(wx.replace('交易后余额',field),payment),expected('零钱',6120),field)
  }
  const other = wx.replace('微信支付','支付宝').replace('微信零钱','支付宝余额')
  const row = {...payment,source:'支付宝',funding:'余额'}
  assert.deepEqual(parse(other,row),expected('余额',6120))
  assert.deepEqual(parse(other.replace('付款方式：支付宝余额','付款方式\n支付宝余额'),row),expected('余额',6120))
  assert.deepEqual(parse(other.replace('交易后余额：¥61.20','余额（元）\n０．００'),row),expected('余额',0))
  assert.deepEqual(parse(wx.replace('¥61.20','￥\n１，０３０．０７元'),payment),expected('零钱',103007))
  assert.deepEqual(parse(wx.replace('¥61.20','人民币 15元'),payment),expected('零钱',1500))
  assert.deepEqual(parse('09:41\n'+wx,payment),expected('零钱',6120))
})

test('收款页区分实收、手续费和到账后余额，结果不带单号及付款人', () => {
  const paid = '微信支付\n收款成功\n+12.45\n付款方 纸舟工作室\n收款账户 零钱\n收款时间 '+stamp+
    '\n交易单号 4200000000000000000000000007\n入账后余额 68.55元'
  for (const [text,answer] of [[ali,expected('余额',28870)],[paid,expected('零钱',6855)]]) {
    const row = IncomeCapture.parse(text,now).rows[0]
    assert.deepEqual(parse(text,row),answer)
    assert.equal(parse(text,{...row,cents:row.cents+1}),null)
    assert.equal(parse(text,{...row,kind:'expense'}),null)
  }
})

test('支付前、对方、信用、促销、余额不清和多笔信息不自动更新', () => {
  for (const label of ['支付前可用余额','交易前余额','付款人余额','商家账户余额','对方\n可用余额','收款方的余额',
    '本次可用额度','剩余信用额度','信用卡可用余额','剩余优惠券余额','优惠后余额','上次余额','历史余额',
    '预计交易后余额','到账后余额','红包余额','原余额','备注：当前余额','最近查询余额','账户总余额','余额宝余额']) {
    assert.equal(parse(wx.replace('交易后余额',label),payment),null,label)
  }
  for (const extra of ['\n支付成功','\n余额 ¥61.21','\n¥30.00','\n可用余额 ¥61.20','\n冻结','\n已撤销',
    '\n货币 USD','\n付款方式 其他','\n验证码 000000','\n卡号 0000-0000-0000-0000','\n'+wx])
    assert.equal(parse(wx+extra,payment),null,extra)
  for (const raw of ['¥1O.50','-1.50','1.005','1,2.15','¥1 2.54','¥1.00元起','***','0000','-¥10',''])
    assert.equal(parse(wx.replace('¥61.20',raw),payment),null,raw)
  const first = '付款方式 微信零钱\n当前余额 ¥61.20\n支付成功\n-18.50\n支付时间 '+stamp
  assert.equal(parse(first,payment),null)
  assert.equal(parse('支付成功\n'+first.replace('\n支付成功',''),payment),null)
  assert.equal(parse(wx.replace('交易后余额：¥61.20',''),payment),null)
})

test('同银行多卡、跨平台、未注明账户或交易归属不一致均保留旧值', () => {
  const row = BankSpend.parse(icbc,now).rows[0]
  for (const extra of ['\n储蓄卡(1111)','\n农业银行','\n支付宝余额','\n消费金额 ¥11.00','\n收单机构 工行'])
    assert.equal(parse(icbc+extra,row),null,extra)
  assert.equal(parse(icbc,{...row,funding:'农业银行储蓄卡'}),null)
  assert.equal(parse(wx.replace('微信零钱','农业银行储蓄卡'),{...payment,funding:'农业银行'}),null)
  for (const funding of ['','储蓄卡','组合支付','花呗','工行','工商银行信用卡','零钱通','余额'])
    assert.equal(parse(wx,{...payment,funding}),null,funding)
  assert.equal(parse(wx.replace('微信零钱','支付宝余额'),payment),null)
  assert.equal(parse(wx,{...payment,source:'支付宝'}),null)
  assert.equal(parse(wx.replace('付款方式：微信零钱',''),payment),null)
})

test('日期、时间、方向与原交易必须相符，旧日期不改为识别时刻', () => {
  for (const update of [{date:'2026-06-01 17:25:38'},{date:'2026-06-14 17:26:38'},{date:'2026-06-14 17:25:37'},
    {date:'2026-02-30 17:25:38'},{needsDate:true},{timePrecision:'estimated'},{timePrecision:'day'},
    {timePrecision:'unknown'},{kind:'neutral'},{kind:'refund'},{kind:'income'},{cents:1},{cents:0}])
    assert.equal(parse(wx,{...payment,...update}),null,JSON.stringify(update))
  for (const old of ['截至昨天','余额更新时间 2026-05-22 09:00','2026.05.31','2026年6月12日'])
    assert.equal(parse(wx+'\n'+old,payment),null,old)
  assert.equal(parse(null,payment),null)
  assert.equal(parse(wx,null),null)
})
