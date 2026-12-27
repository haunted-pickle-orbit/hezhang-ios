const { test } = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
const { parse, merge, classify, categories } = globalThis.Ledger

// Invented rows, including intentionally broken and overlapping exports.
const wx = '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注'.split(',')
const ali = '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,'.split(',')
const tea = ['2026-11-3 9:03:16', '商户消费', '示例奶茶店', '绿茶', '支出', '¥11.60', '零钱', '支付成功', '90000000000000000001\t', '/', '/']
const metro = ['2026/11/8 8:03', '交通出行', '测试地铁', '*', '乘车', '支出', '2', '余额', '交易成功', '90000000000000000001', '', '']
const change = (row, update) => Object.assign([...row], update)
const amount = records => records.reduce((s, t) => s + (t.kind === 'expense' ? t.cents : t.kind === 'refund' ? -t.cents : 0), 0)

test('微信表头之前的说明、空白、末尾合计、重复表头不产生假交易', () => {
  const result = parse([['\uFEFF微信支付账单明细'], ['支出: 300.00元'], [], wx, tea, wx, [], ['合计', '', '', '', '', '99']])
  assert.equal(result.source, '微信')
  assert.deepEqual(result.records, [{
    source: '微信', date: '2026-11-03 09:03:16', merchant: '示例奶茶店', note: '绿茶',
    category: '餐饮', id: 'wx:t:90000000000000000001', kind: 'expense', cents: 1160, funding:'零钱'
  }])
  assert.equal(result.invalid + result.skipped, 0)
})

test('支付宝中文全角括号、元、千分位、可变列顺序与长单号', () => {
  const header = ['\uFEFF交易对方', '金 额（元）', '收／支', '交易时间', '交易订单号', '备注', '交易分类']
  const { source, records } = parse([header, ['项目组', '￥1,000.01元', '收入', '2026年1月2日 8:02', "'00000999999999999999", '补贴', '奖学金']])
  assert.equal(source, '支付宝')
  assert.deepEqual(records.map(t => [t.id, t.kind, t.date, t.cents, t.category, t.note]), [
    ['ali:t:00000999999999999999', 'income', '2026-01-02 08:02:00', 100001, '收入', '补贴']
  ])
})

test('旧格式支付宝与“成功退款金额”列不混淆', () => {
  const header = ['交易号', '交易创建时间', '付款时间', '交易对方', '商品名称', '金额（元）', '收/支', '交易状态', '成功退款（元）']
  const { records } = parse([header, ['123', '2024-11-10 9:5:8', '', '示例店', '药品', '29.90', '支出', '交易成功', '17.90']])
  assert.equal(records[0].cents, 2990)
})

test('跨月退款按退款日冲减，原单上“部分退款”不重复抵扣', () => {
  const old = change(tea, {7: '部分退款(￥5.60)'})
  const refund = change(tea, {0: '2026-12-2 11:03:12', 1: '商户消费-退款', 4: '收入', 5: '￥3.60', 7: '退款成功'})
  const second = change(refund, {5: '￥2.00'})
  const { records } = parse([wx, old, refund, second])
  assert.deepEqual(records.map(t => t.kind), ['expense', 'refund', 'refund'])
  assert.equal(records[1].date, '2026-12-02 11:03:12')
  assert.match(records[0].note, /部分退款/)
  assert.equal(merge([], records).added, 3)
  assert.equal(amount(records), 600)
  assert.equal(merge(records, records).added, 0)
})

test('支付宝单独的退款、还款和不计收支行，普通转账遵从明细方向', () => {
  const { records } = parse([ali, metro,
    change(metro, {1: '退款', 5: '不计收支', 6: '-2.00', 8: '退款成功'}),
    change(metro, {1: '信用借还', 4: '花呗自动还款', 5: '支出', 9: 'B'}),
    change(metro, {1: '其他', 5: '不计收支', 9: 'C'}),
    change(metro, {1: '转账红包', 5: '支出', 9: 'D'}),
    change(metro, {1: '转账红包', 5: '收入', 9: 'E'})
  ])
  assert.deepEqual(records.map(t => t.kind), ['expense', 'refund', 'neutral', 'neutral', 'expense', 'income'])
  assert.equal(amount(records), 200)
})

test('失败、未支付和零额跳过；损坏金额、日期、方向报告为无效', () => {
  const { records, skipped, invalid } = parse([wx,
    change(tea, {7: '支付失败'}), change(tea, {7: '交易关闭'}), change(tea, {7: '待付款'}),
    change(tea, {5: '0.00'}), change(tea, {0: '2026/02/29'}), change(tea, {0: '2026-02-22 25:00'}),
    change(tea, {4: ''}), change(tea, {5: '12.345'}), change(tea, {5: '1,23.88'}),
    change(tea, {5: '金额未知'}), change(tea, {5: '99999999999999999999999.00'})
  ])
  assert.equal(records.length, 0)
  assert.equal(skipped, 4)
  assert.equal(invalid, 7)
})

test('Excel 数字日期、文本序号、紧凑日期和 JS 数字精度均保持日期字段与分', () => {
  const serial = Date.UTC(2024, 1, 29, 15, 3, 13) / 86400000 + 25569
  const { records } = parse([wx, change(tea, {0: serial, 5: 0.29}),
    change(tea, {0: String(serial), 5: 0.1 + 0.2, 8: 'B'}),
    change(tea, {0: '20240229', 5: '.05', 8: 'C'}),
    change(tea, {0: '20240229', 5: '0.05', 8: 'D'}),
    change(tea, {0: '2024-02-29T08:09:10.000', 5: '99.9900', 8: 'E'})
  ])
  assert.deepEqual(records.map(t => [t.date, t.cents]), [
    ['2024-02-29 15:03:13', 29], ['2024-02-29 15:03:13', 30],
    ['2024-02-29 00:00:00', 5], ['2024-02-29 08:09:10', 9999]
  ])
})

test('同平台订单去重、微信支付宝单号互不影响、保留手工分类', () => {
  const one = parse([wx, tea]).records[0]
  const two = parse([ali, metro]).records[0]
  const existing = { ...one, category: '日用' }
  const result = merge([existing], [one, two, two])
  assert.deepEqual(result, {records: [existing, two], added: 1, duplicates: 2})
  assert.equal(one.category, '餐饮')
})

test('同表同秒同金额的无订单号交易全部保留，重复导入仍能去重', () => {
  const different = change(tea, {8: '90000000000000000002'})
  const source = [wx, tea, different, change(tea, {8: ''}), change(tea, {8: '/'}), change(tea, {8: '9.00E+19'})]
  const previous = parse(source).records
  assert.equal(new Set(previous.map(t => t.id)).size, 5)
  assert.equal(merge(previous, parse(source).records).duplicates, 5)
})

test('缺少平台特征时允许来源提示，不能把普通表格误认成账单', () => {
  const generic = [['交易时间', '交易对方', '金额', '收支'], ['2026-11-02', '商家', '2.00', '支出']]
  assert.throws(() => parse(generic), /无法判断/)
  assert.throws(() => parse([['时间', '收支', '金额']], '微信'), /没有找到/)
  assert.equal(parse(generic, '支付宝账单.csv').source, '支付宝')
  assert.equal(parse([['微信支付账单明细'], ...generic]).source, '微信')
  assert.equal(parse([wx, tea], '支付宝').source, '微信')
  assert.equal(parse([ali, metro], '微信').source, '支付宝')
})

test('分类函数总是返回已注册类别', () => {
  for (const label of ['食堂', '店铺', '公交', '地铁', '药房', '电费', '书店', '微信红包', '宽带', '超市', '快递', '电影', '工资', '转账', '京东']) {
    assert.ok(categories.includes(classify(label)))
  }
})
