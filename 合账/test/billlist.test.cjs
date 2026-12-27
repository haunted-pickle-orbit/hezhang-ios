const test = require('node:test')
const assert = require('node:assert/strict')
require('../src/billlist.js')
const now = new Date(2026, 0, 2, 12, 30)
const parse = body => globalThis.BillList.parse(body, now)

test('微信同一行商户和金额，次行日期，跳过收支摘要和余额', () => {
  const { source, rows, skipped } = parse('微信支付\n全部账单\n支出¥99.00 收入¥28.00\n校园食堂 −１２．５０\n今天 12:10\n地铁 -3.00\n12月31日 18:20\n账户余额 ¥88.00')
  assert.equal(source, '微信')
  assert.deepEqual(rows, [
    { source, merchant: '校园食堂', date: '2026-01-02 12:10:00', cents: 1250, kind: 'expense', order: '' },
    { source, merchant: '地铁', date: '2025-12-31 18:20:00', cents: 300, kind: 'expense', order: '' },
  ])
  assert.equal(skipped, 0)
})

test('支付宝三行商户、日期、金额，按列表的月份识别年份', () => {
  const { rows } = parse('支付宝\n2024年12月\n便利店\n12-25 19:00\n-34.50\n退款-便利店\n12-24 17:00\n+12.30\n兼职工资\n12-23 10:15:05\n+1,200.00')
  assert.deepEqual(rows.map(r => [r.source, r.merchant, r.date, r.kind, r.cents]), [
    ['支付宝', '便利店', '2024-12-25 19:00:00', 'expense', 3450],
    ['支付宝', '退款-便利店', '2024-12-24 17:00:00', 'refund', 1230],
    ['支付宝', '兼职工资', '2024-12-23 10:15:05', 'income', 120000],
  ])
})

test('单行、跨行时间、相对日期、无来源，不填造单号', () => {
  const result = parse('2025/12/31 13:06 书店 -18.25\n信用卡还款 -88.00\n昨天\n下午2:18\n商场 -50.00\n前天')
  assert.equal(result.source, '')
  assert.deepEqual(result.rows.map(r => [r.merchant, r.date, r.kind]), [
    ['书店', '2025-12-31 13:06:00', 'expense'],
    ['信用卡还款', '2026-01-01 14:18:00', 'neutral'],
    ['商场', '2025-12-31 00:00:00', 'expense'],
  ])
  assert.ok(result.rows.every(r => r.order === ''))
})

test('遗漏日期、无效日期、失败、关闭、金额冲突与零金额不入选', () => {
  const { rows, skipped } = parse('微信账单\n奶茶 -9.00\n面包 -4.00\n今天 08:03\n便利店 -7.50 2月30日\n书店 交易关闭 -40.00 今天\n地铁 -3.00 昨天\n支付失败\n超市 -5.00 -8.00 1月1日\n公交 -0.00 今天')
  assert.deepEqual(rows.map(r => r.merchant), ['面包'])
  assert.equal(skipped, 6)
})

test('同额同商户仍提供两笔，交给预览页核对', () => {
  const { rows } = parse('美食广场\n-9.50\n今天 11:00\n美食广场\n-9.50\n今天 11:01')
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(r => r.date), ['2026-01-02 11:00:00', '2026-01-02 11:01:00'])
})

test('不将上方截断记录的日期错配给下一笔，不擅自纠正金额中的字母', () => {
  const { rows, skipped } = parse('-12.00\n12月29日 12:00\n书店 -15.00\n12月28日 17:20\n地铁 -18.50\n商场 -1O.00 昨天')
  assert.deepEqual(rows.map(r => [r.merchant, r.date]), [['书店', '2025-12-28 17:20:00']])
  assert.equal(skipped, 3)
})

test('拒绝单笔详情、未知日期、多金额错配和敏感文字', () => {
  assert.throws(() => parse('付款成功\n餐厅 -8.00\n今天 11:30'), /两笔/)
  assert.throws(() => parse('账单详情\n学校 -8.00 今天\n原价 -12.00 昨天'), /单笔/)
  assert.throws(() => parse('校园食堂 -8.00\n地铁 -3.00'), /日期/)
  assert.throws(() => parse('校园食堂 -8.00 -4.00 今天\n地铁 -3.00 -2.00 昨天'), /日期/)
  assert.throws(() => parse('今天 超市 -8.00\n昨天 地铁 -3.00\n验 证 码 233333'), /敏感/)
  assert.throws(() => parse('今天 超市 -8.00\n昨天 地铁 -3.00\n短信 6222020000000000'), /敏感/)
})
