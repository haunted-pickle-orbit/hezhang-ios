const test = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
const { parse, merge, fundings, fundingOf, fundingFromText, bankOf, cardType } = globalThis.Ledger

test('付款方式统一为固定选项，已知银行保留名称和卡类，不返回账号标识', () => {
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
    ['示例银行储蓄卡（４３２１）', '储蓄卡'], ['工行借记卡 尾号 1234', '工商银行储蓄卡'],
    ['中国银行 VISA 信用卡(**** 4567)', '中国银行信用卡'], ['贷记卡(尾号：1234)', '信用卡'],
    ['中国农业银行储蓄卡(0000)', '农业银行储蓄卡'], ['农行(0000)借记卡', '农业银行储蓄卡'],
    ['农业银行(储蓄卡0000)', '农业银行储蓄卡'], ['银行卡（工商银行0000）', '工商银行'],
    ['使用工商银行信用卡(0000)支付', '工商银行信用卡'], ['农业银行(0000)-快捷支付', '农业银行'],
    ['农行卡(0000)', '农业银行'], ['中行', '中国银行'], ['中国工商银行', '工商银行'],
    ['中国邮政储蓄银行储蓄卡（００００）', '邮储银行储蓄卡'], ['招行银联贷记卡', '招商银行信用卡'],
    ['中国建设银行股份有限公司', '建设银行'], ['平安银行 (0000)', '平安银行'],
    ['ICBC 信用卡(0000)', '工商银行信用卡'], ['农信社(0000)', '银行卡'],
    ['示例银行（4321）', '银行卡'], ['银行卡 0000000000000000', '银行卡'],
    ['余额宝 & 示例银行储蓄卡(4321)', '组合支付'], ['零钱＋零钱通', '组合支付']
  ]) assert.equal(fundingOf(raw), expected, raw)
})

test('付款方式未知、商家促销、只有号码或指定不明时留空', () => {
  for (const raw of [null, undefined, 0, {}, '', '--', '/', '微信支付', '支付宝', '原路退回', '示例商家',
    '银行卡优惠', '零钱充值', '余额宝收益', '花呗还款', '信用卡还款', '余额或花呗',
    '示例银行股份有限公司', '0000000000000000', '18800000000', '尾号4321', '花呗+未知来源',
    '收单机构农业银行储蓄卡', '收款银行工商银行', '支付服务机构中国银行', '银行优惠工商银行']) {
    assert.equal(fundingOf(raw), '')
  }
})

test('银行和卡类只从规范选项提取，旧通用卡类可用', () => {
  for (const value of fundings) {
    const bank = bankOf(value)
    if (bank) assert.ok(['储蓄卡', '信用卡', '银行卡'].includes(cardType(value)))
    assert.equal(value.includes('银行') && value !== '银行卡', !!bank)
  }
  assert.equal(bankOf('农业银行信用卡'), '农业银行')
  assert.equal(bankOf('农业银行'), '农业银行')
  assert.equal(cardType('农业银行'), '银行卡')
  assert.equal(cardType('信用卡'), '信用卡')
  assert.equal(cardType('工商银行储蓄卡'), '储蓄卡')
  for (const s of [null, '工商银行(0000)', '工行', '备注', '零钱', {}]) {
    assert.equal(bankOf(s), '')
    assert.equal(cardType(s), '')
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
  assert.equal(fundingFromText('收单机构\n工商银行\n支付方式：中国农业银行\n储蓄卡 (0000)'), '农业银行储蓄卡')
  assert.equal(fundingFromText('收单机构：工商银行\n付款方式：零钱'), '零钱')
  assert.equal(fundingFromText('收单机构：工商银行\n收款银行：农业银行'), '')
  assert.equal(fundingFromText('支付方式：工行储蓄卡\n付款方式：农行储蓄卡'), '')
  assert.equal(fundingFromText('扣款银行：农行（0000）'), '农业银行')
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
  const [named] = parse([header, row.map((s, i) => i === 6 ? '中国农业银行储蓄卡(0000)' : s)]).records
  assert.deepEqual(named, { ...current, funding: '农业银行储蓄卡' })
  assert.deepEqual(merge([current], [named]), { records: [named], added: 0, duplicates: 1 })
  assert.equal(current.funding, '储蓄卡')
  assert.deepEqual(merge([named], [current]).records, [named])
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
  const [c] = parse([[...header, '收单机构'], [...row.map((s, i) => i === 7 ? '工行信用卡（0000）' : s), '中国农业银行']]).records
  assert.deepEqual(c, { ...b, funding: '工商银行信用卡' })
  assert.doesNotMatch(JSON.stringify(c), /18800000000|0000|农业银行/)
})
