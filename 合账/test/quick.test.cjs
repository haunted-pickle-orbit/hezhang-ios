const { test } = require('node:test')
const assert = require('node:assert/strict')
require('../src/receipt.js')
require('../src/quick.js')
const { capture, conflict } = globalThis.Quick
const now = new Date(2026, 11, 27, 13, 10, 1)
const good = '微信支付\n支付成功\n收款方：云杉咖啡\n￥13.50\n完成'
const check = text => capture(text, now)

test('实时微信支付与支付宝页面，单一人民币实付可自动保存', () => {
  assert.deepEqual(check(good), { draft: { source: '微信', merchant: '云杉咖啡',
    date: '2026-12-27 13:10:01', cents: 1350, kind: 'expense', order: '' }, eligible: true, reason: '' })
  assert.equal(check('支付宝\n付款成功\n实付金额：13.50元\n商户名称：云杉咖啡').eligible, true)
  assert.equal(check('微信支付\n付款成功\n南区食堂\n¥40\n完成').eligible, true)
  assert.equal(check('支付宝\n支付成功\n收款方：A商行\n实付金额：￥1,999.99').eligible, true)
})

test('明确当天日期、商户和金额的单笔付款支持详情页', () => {
  const detail = check('微信支付 支付成功 ¥ 12.50 收款方 学生食堂 交易时间 2026-12-27 11:02:45 交易单号 1000000123456')
  assert.equal(detail.eligible, true)
  assert.equal(detail.draft.order, '1000000123456')
  assert.equal(detail.draft.date, '2026-12-27 11:02:45')
  assert.equal(check('支付宝\n账单详情\n交易成功\n商户名称 云杉咖啡\n-¥18.55\n付款时间 2026年12月27日 11:03:15').eligible, true)
  assert.equal(check(good + '\n交易时间 12月27日 12:03:02').eligible, true)
})

test('收入、转账、还款、退款、充值、提现等不能自动保存为普通消费', () => {
  for (const label of ['转账', '充值', '提现', '退款成功', '已退款', '花呗还款', '信用卡还款',
    '红包', '收款成功', '转入余额宝', '转出', '入账', '收入', '钱已到账', '代付', '理财', '分期']) {
    const result = check(good + '\n' + label)
    assert.equal(result.eligible, false, label)
    assert.ok(result.reason)
  }
  assert.equal(check(good.replace('￥13.50', '+￥13.50')).eligible, false)
})

test('非当日、日期不明确的历史详情、平台商户模糊、无支付成功标记均需确认', () => {
  for (const text of [good + '\n交易时间 2026-12-26 13:10:01',
    good + '\n交易时间 2026-12-28 13:10:01', good + '\n交易时间 12月26日 18:00',
    good + '\n昨天', good + '\n账单详情', good + '\n支付凭证', good + '\n支付时间 18:00',
    good + '\n交易单号 10000012345', good.replace('微信支付', '零钱通'), good.replace('微信支付', '银行卡'),
    good + '\n支付宝', good.replace('收款方：云杉咖啡', ''), good.replace('收款方：云杉咖啡', '使用优惠券'),
    good + '\n商户名称：另一家店', good.replace('支付成功', '支付成功后请自行查看'),
    good.replace('支付成功', '支付结果'), good.replace('支付成功', '交易成功'),
    good.replace('支付成功', '交易成功') + '\n交易时间 2026/12/27 13:30:00']) {
    assert.equal(check(text).eligible, false, text)
  }
})

test('拒绝外币、优惠多金额、余额歧义及单位不明的金额', () => {
  for (const label of ['JPY', '美元', '日元', 'HKD', '外汇', 'USD 1.00', '欧元', 'SGD',
    '原价 ¥14.50', '优惠 1元', '订单金额 30', '账户余额 123.00']) {
    const result = check(good + '\n' + label)
    assert.equal(result.eligible, false, label)
    assert.match(result.reason, /人民币|金额/)
  }
  assert.equal(check(good.replace('￥13.50', '13.50')).eligible, false)
  assert.equal(check(good.replace('￥13.50', '实付金额 13')).eligible, false)
  assert.equal(check(good.replace('￥13.50', '实付金额 ￥13.50\n¥15.00')).eligible, false)
})

test('基础解析失败照常抛错，不保存验证码等原文', () => {
  for (const s of ['失败', '验证码 123456', '未支付', '交易异常', '账单列表', '交易关闭', '本月支出', '¥9.99']) {
    assert.throws(() => check(good + '\n' + s), /敏感|未完成|多笔|多个金额/)
  }
  assert.throws(() => check(''), /文字/)
})

const item = { id: 'wx:t:0000123456789', source: '微信', kind: 'expense', cents: 1350, date: '2026-12-27 00:01:00' }
const candidate = { ...item, id: 'single:x' }
test('同单号优先于疑似，同号不同平台放行，不将普通 ID 视为单号', () => {
  assert.equal(conflict([candidate, { ...item, cents: 99, date: '2020-01-01 12:00:00' }], item), 'exact')
  assert.equal(conflict([item], { ...item, source: '支付宝' }), '')
  assert.equal(conflict([candidate], candidate), 'possible')
  assert.equal(conflict([candidate], { ...candidate, cents: 10 }), '')
  const ali = { ...item, source: '支付宝', id: 'ali:t:00987%2F5566' }
  assert.equal(conflict([ali], ali), 'exact')
})

test('疑似重复需平台、方向、金额一致，含恰好五分钟和跨午夜', () => {
  for (const date of ['2026-12-26 23:56:00', '2026-12-27 00:06:00', '2026-12-27 00:01:00']) {
    assert.equal(conflict([{ ...candidate, date }], item), 'possible')
  }
  for (const changes of [{ date: '2026-12-26 23:55:59' }, { date: '2026-12-27 00:06:01' }, { date: '' },
    { source: '支付宝' }, { cents: 1351 }, { kind: 'refund' }, { kind: 'income' }])
    assert.equal(conflict([{ ...candidate, ...changes }], item), '')
  assert.equal(conflict([], item), '')
})
