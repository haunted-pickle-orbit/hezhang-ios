const test = require('node:test')
const assert = require('node:assert/strict')
require('../src/receipt.js')

const now = new Date(2026, 0, 9, 7, 1, 2)
const read = (...rows) => globalThis.Receipt.parse(rows.join('\n'), now)

test('微信支付详情，忽略优惠和商户订单号码，交易单号按字符串保留', () => {
  const result = read('10:35', '账单详情', '校园咖啡', '− １２．３０', '微信支付', '当前状态', '支付成功',
    '支付时间', '2025年12月31日 10：34：55', '支付方式', '零钱', '优惠', '¥0.50',
    '商户单号 9876543210', '交易单号', '000000001234567890123456789012')
  assert.deepEqual(result, { source: '微信', merchant: '校园咖啡', date: '2025-12-31 10:34:55',
    cents: 1230, kind: 'expense', order: '000000001234567890123456789012' })
})

test('支付宝实付优先，创建时间早于支付时间，金额和时间可以折行', () => {
  const result = read('支付宝', '付款成功', '收款方：学生食堂', '订单金额：¥1,250.00', '已优惠 15.5元',
    '实付金额', '￥', '1,234.50', '创建时间 2025-06-25 09:15:45', '付款时间：2025-06-25', '09:16:20',
    '商家订单号 9876543', '支付宝交易号 202506250012345678901234')
  assert.deepEqual(result, { source: '支付宝', merchant: '学生食堂', date: '2025-06-25 09:16:20',
    cents: 123450, kind: 'expense', order: '202506250012345678901234' })
})

test('转账入账，金额一位小数和带加号的金额', () => {
  assert.deepEqual(read('微信支付', '收款成功', '￥8.1', '付款方', '同学甲'), {
    source: '微信', merchant: '同学甲', date: '2026-01-09 07:01:02', cents: 810, kind: 'income', order: ''
  })
  assert.equal(read('账单详情', '二手书店', '+0.01', '交易成功').kind, 'income')
})

test('退款不误判为收入，优先取退款时间和退款金额', () => {
  assert.deepEqual(read('支付宝', '退款成功', '交易对方', '校内超市', '退款金额：+¥5.00', '原订单金额 ¥15.00',
    '创建时间 2025/09/30 08:26:33', '退款时间 2025/10/01 09:05'), {
    source: '支付宝', merchant: '校内超市', date: '2025-10-01 09:05:00', cents: 500, kind: 'refund', order: ''
  })
})

test('来源和订单号不能确定时留空。缺年取近一次日期', () => {
  assert.deepEqual(read('支付成功', '¥9', '交易时间', '12月31日 20:05', '商家订单号 1234567890'), {
    source: '', merchant: '', date: '2025-12-31 20:05:00', cents: 900, kind: 'expense', order: ''
  })
  assert.equal(read('账单详情', '咖啡', '¥ 7 . 05').cents, 705)
})

test('同一行包含多个标签，拆成独立字段。不能把验证码或另一笔消费当账目', () => {
  assert.deepEqual(read('微信支付 支付成功 ¥ 12.50 收款方 学生食堂 交易时间 2026-01-08 16:02:45 交易单号 1000000123456'), {
    source: '微信', merchant: '学生食堂', date: '2026-01-08 16:02:45', cents: 1250, kind: 'expense', order: '1000000123456'
  })
  assert.equal(read('支付宝', '便利店 - 6.50', '交易成功').merchant, '便利店')
  assert.equal(read('微信支付', '收入：28元').kind, 'income')
  assert.throws(() => read('微信支付', '验 证 码 301012', '¥12.56'), /敏感/)
  assert.throws(() => read('奶茶店 - 2.30', '便利店 + 40.00'), /多个金额/)
})

test('拒绝汇总、重复单号及金额不唯一的列表', () => {
  assert.throws(() => read('本月支出', '¥23.50'), /多笔/)
  assert.throws(() => read('咖啡店', '−10.00', '便利店', '−10.00'), /多个金额/)
  assert.throws(() => read('交易单号：12345678', '交易单号：12345679', '支付金额 20元'), /多笔/)
  assert.throws(() => read('账单详情', '¥18', '¥20'), /多个金额/)
})

test('拒绝验证码、失败、等待支付、异常日期与无效金额', () => {
  for (const state of ['验证码 123456', '输入支付密码', '支付失败', '交易关闭', '待支付', '等待对方收款', '退款中'])
    assert.throws(() => read('微信支付', '¥23.55', state), /敏感|未完成/)
  for (const amount of ['', '支付时间 2026-02-20 10:08:05', '商户单号 006600', '888666', '¥12.345', '¥0.00', '优惠金额: 10元'])
    assert.throws(() => read(amount), /金额|文字/)
  assert.throws(() => read('支付成功', '¥18', '支付时间：2026年2月30日 11:20'), /时间/)
  assert.throws(() => read('微信支付', '-12.00', '已退款'), /退款/)
})
