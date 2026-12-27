const test = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
const { parse, merge, fundings, fundingOf, fundingFromText } = globalThis.Ledger

test('付款方式统一为固定类型，不返回银行名称和账号标识', () => {
  assert.ok(Object.isFrozen(fundings))
  assert.equal(new Set(fundings).size, fundings.length)
  for (const name of fundings) {
    assert.ok(name && !/\d/.test(name))
    assert.equal(fundingOf(name), name)
  }
  for (const [raw, expected] of [
    ['微信支付-零钱', '零钱'], ['微信零钱通', '零钱通'], ['支付宝账户余额', '余额'],
    ['余额宝（示例基金）', '余额宝'], ['花呗分期（3期免息）', '花呗'],
    ['蚂蚁花呗', '花呗'], ['亲情卡（家人）', '亲情卡'], ['微信亲属卡', '亲属卡'],
    ['示例银行储蓄卡（４３２１）', '储蓄卡'], ['工行借记卡 尾号 1234', '储蓄卡'],
    ['中国银行 VISA 信用卡(**** 4567)', '信用卡'], ['贷记卡(尾号：1234)', '信用卡'],
    ['示例银行（4321）', '银行卡'], ['银行卡 0000000000000000', '银行卡'],
    ['余额宝 & 示例银行储蓄卡(4321)', '组合支付'], ['零钱＋零钱通', '组合支付']
  ]) assert.equal(fundingOf(raw), expected, raw)
})

test('付款方式未知、商家促销、只有号码或指定不明时留空', () => {
  for (const raw of [null, undefined, 0, {}, '', '--', '/', '微信支付', '支付宝', '原路退回', '示例商家',
    '银行卡优惠', '零钱充值', '余额宝收益', '花呗还款', '信用卡还款', '余额或花呗',
    '示例银行股份有限公司', '0000000000000000', '18800000000', '尾号4321', '花呗+未知来源']) {
    assert.equal(fundingOf(raw), '')
  }
})

test('支付页只读明确的同一行或下一行字段', () => {
  assert.equal(fundingFromText('微信支付\n商家名称：示例超市\n付款方式：示例银行储蓄卡（1234）\n支付成功'), '储蓄卡')
  assert.equal(fundingFromText('支付宝\r\n支 付 方 式 ：\r\n花 呗\r\n付款时间 2026-01-01'), '花呗')
  assert.equal(fundingFromText('支付成功\n扣款账户\n零钱通 ›'), '零钱通')
  assert.equal(fundingFromText('付款方式：余额宝\n扣款方式：余额宝'), '余额宝')
  assert.equal(fundingFromText('付款方式: 零钱\n支付方式: 信用卡'), '')
  assert.equal(fundingFromText('付款方式:\n\n花呗'), '')
  assert.equal(fundingFromText('付款方式\n订单详情\n零钱'), '')
  assert.equal(fundingFromText('商品说明：付款方式花呗\n收款方：示例银行\n余额宝'), '')
  assert.equal(fundingFromText('商户名称\n支付方式：零钱'), '')
  assert.equal(fundingFromText('花呗账单\n支付成功\n信用卡(1234)\n余额宝'), '')
  assert.equal(fundingFromText('选择付款方式：零钱\n默认付款方式：花呗'), '')
})

test('微信账单仅提取支付方式，不保留原文，不影响交易身份与去重', () => {
  const header = ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '支付方式', '当前状态', '交易单号']
  const row = ['2026-04-01 11:31', '商户消费', '示例食堂', '午餐', '支出', '12.30', '示例银行储蓄卡(尾号4321)', '支付成功', 'wx001']
  const [current] = parse([header, row]).records
  const [legacy] = parse([header, row.map((s, i) => i === 6 ? '/' : s)]).records
  assert.deepEqual(current, { ...legacy, funding: '储蓄卡' })
  assert.doesNotMatch(JSON.stringify(current), /4321|示例银行|尾号/)
  assert.ok(!('funding' in legacy))
  assert.equal(merge([legacy], [current]).duplicates, 1)
  assert.equal(current.category, '餐饮')
})

test('支付宝账户列、商品说明、商户和备注不参与付款方式判断', () => {
  const header = ['交易时间', '交易分类', '交易对方', '对方账号', '商品说明', '收/支', '金额', '收／付款方式', '交易状态']
  const row = ['2026-02-05 08:00', '购物', '余额宝', '18800000000', '信用卡', '支出', '6.50', '花呗', '交易成功']
  const [a] = parse([header, row]).records
  assert.equal(a.source, '支付宝')
  assert.equal(a.funding, '花呗')
  assert.doesNotMatch(JSON.stringify(a), /18800000000/)
  const [b] = parse([header.slice(0, 7), row.slice(0, 7)]).records
  assert.ok(!('funding' in b))
  assert.deepEqual(a, { ...b, funding: '花呗' })
})
