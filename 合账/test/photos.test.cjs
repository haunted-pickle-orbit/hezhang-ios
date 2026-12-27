const { test } = require('node:test')
const assert = require('node:assert/strict')
for (const f of ['ledger', 'schema', 'receipt', 'billlist', 'quick', 'wxdetail', 'wxcards', 'alicards','accounts','balances','income','bankspend','afterbalance','matching','finance','movements','capture', 'photos'])
  require('../src/' + f + '.js')
const now = new Date(2026, 0, 3, 17, 35, 42)
const parse = s => PhotoBatch.parse(s, now)
const order = '42' + '0'.repeat(25) + '7'
const barcode = '32' + '0'.repeat(26)
const wechat = [
  '09:41 5G', '全部账单', '帐单详情', '松云餐厅', '− ４ ． ５ ０', '当 前 状 态 支付成功',
  '支付时间 2025 年 12 月 28 日 11：35：01', '商品 松云餐厅', '商户全称 示例大学',
  '收单机构 测试商业银行', '支付方式 招商银行储蓄卡(9999)', '交易单号 ' + order,
  '商户单号', '可在支持的商户扫码退款', barcode, '账单服务', '本服务由财付通提供'
].join('\n')
const ali = [
  '支村宝', '付款成功', '收款方：河畔书店', '订单金额 ¥28.00', '实付金额 ￥ 25 。 0 5',
  '付款时间 2025-12-20 10:11:12', '付款方式 花呗', '支付宝交易号 ALI000123', '商家订单号 OTHER9876'
].join('\n')
const cards = '微信支付\n账单详情 >\n松云餐厅\n使用招商银行储蓄卡(9999)支付\n￥4.50\n账单详情 >\n' +
  '12月29日 20:05\n河畔书店\n使用零钱支付\n¥ 7.80\n账单详情 >\n缺金额的商店\n使用零钱支付\n我的账单\n支付服务'

test('微信两栏详情保留交易单号、商户及付款方式，只传递核对字段', () => {
  const result = parse(wechat)
  assert.deepEqual(result, { rows: [{ source: '微信', merchant: '松云餐厅', kind: 'expense', cents: 450,
    order, date: '2025-12-28 11:35:01', needsDate: false, funding: '招商银行储蓄卡' }], skipped: 0 })
  assert.doesNotMatch(JSON.stringify(result), /9999|32000000|示例大学|账单服务|财付通/)
})

test('支付宝实付、付款方式、文字间隔和同一行多个字段', () => {
  assert.deepEqual(parse(ali).rows[0], {
    source: '支付宝', merchant: '河畔书店', kind: 'expense', cents: 2505, order: 'ALI000123',
    date: '2025-12-20 10:11:12', needsDate: false, funding: '花呗'
  })
  const row = parse('微信支付 支付成功 ¥ 12.50 收款方 学生食堂 交易时间 2025-12-30 16:02:45 交易单号 T0000007').rows[0]
  assert.equal(row.merchant, '学生食堂')
  assert.equal(row.order, 'T0000007')
})

test('微信卡片按张分隔，不串用其他卡片的时间，漏读计数保留', () => {
  const result = parse('19:30\n' + cards)
  assert.equal(result.skipped, 1)
  assert.deepEqual(result.rows.map(r => [r.merchant, r.cents, r.funding, r.date, r.needsDate]), [
    ['松云餐厅', 450, '招商银行储蓄卡', '2026-01-03 00:00:00', true],
    ['河畔书店', 780, '零钱', '2025-12-29 20:05:00', false]
  ])
  assert.doesNotMatch(JSON.stringify(result), /9999|账单详情|我的账单/)
})

test('仅跳过两种完整的旧版提示弹窗，保留后方的账单和敏感信息检查', () => {
  const first = '17:58 e !!89\n未记账。文字中含有敏感信息，请仅截取\n账单列表。\n取消 完成\n'
  const second = '17:57 e ! 89\n未记账。没有识别到人民币金额。请打开\n一笔交易的付款成功页或账单详情页，再\n提取文字。\n取消 完成\n'
  const detail = '-4.00\n当前状态 支付成功\n支付时间 2025年12月28日 11:35:01\n商品 松云餐厅\n商户全称 示例大学\n' +
    '收单机构 测试银行\n支付方式 农业银行储蓄卡(0000)\n交易单号 ' + order + '\n商户单号\n' + barcode + '\n本服务由财付通提供'
  const feed = '账单详情>\n示例面馆\n使用农业银行储蓄卡（0000)支付\n￥8.00\n账单详情>\n' +
    '示例餐厅\n使用农业银行储蓄卡(0000)支付\n￥4.00\n账单详情>\n我的账单 支付服务 优惠'
  assert.deepEqual(parse(first + detail), parse(detail))
  assert.equal(parse(first + detail).rows[0].cents, 400)
  assert.deepEqual(parse(second + feed), parse(feed))
  assert.deepEqual(parse(second + feed).rows.map(r => [r.merchant, r.cents, r.funding]), [
    ['示例面馆', 800, '农业银行储蓄卡'], ['示例餐厅', 400, '农业银行储蓄卡']
  ])
  assert.throws(() => parse(first.replace('取消 完成', '完成') + detail))
  assert.throws(() => parse(first.replace('请仅截取', '请仅截取验证码') + detail), /敏感/)
  assert.throws(() => parse(second + feed + '\n安全码'), /敏感/)
})

test('列表保留同店同额的不同交易和退款，未知平台留空，未配对的金额计入跳过', () => {
  const result = parse('全部账单\n早餐店 -8.00 2025-12-28 08:01\n早餐店 -8.00 2025-12-28 08:04\n退款-书店 +9.00 12月28日\n丢失日期 -4.00')
  assert.equal(result.skipped, 1)
  assert.deepEqual(result.rows.map(r => [r.source, r.kind, r.cents, r.date]), [
    ['', 'expense', 800, '2025-12-28 08:01:00'], ['', 'expense', 800, '2025-12-28 08:04:00'],
    ['', 'refund', 900, '2025-12-28 00:00:00']
  ])
  assert.ok(result.rows.every(r => !r.needsDate && !r.order))
})

test('历史截图缺少日期时禁止套用当前时分或状态栏时钟，保留已有日期和相对日期提示', () => {
  const noDay = parse('13:42\n支付成功\n收款方：校内书店\n¥12.00').rows[0]
  assert.equal(noDay.source, '')
  assert.equal(noDay.date, '2026-01-03 00:00:00')
  assert.equal(noDay.needsDate, true)
  const dated = parse('支付宝\n收款成功\n+12.00\n交易时间 12月29日').rows[0]
  assert.equal(dated.date, '2025-12-29 00:00:00')
  assert.equal(dated.needsDate, false)
  assert.equal(dated.kind, 'income')
  const relative = parse('微信支付\n全部账单\n食堂 -12.50\n今天 12:10\n地铁 -3.00\n昨天 18:20')
  assert.deepEqual(relative.rows.map(r => [r.date, r.needsDate]), [
    ['2026-01-03 12:10:00', true], ['2026-01-02 18:20:00', true]
  ])
})

test('失败、歧义、敏感或非账单页面拒绝，错误中不回显原文', () => {
  for (const s of [null, '', 'x'.repeat(40001), '商品促销\n¥8.00', '支付失败\n¥17.50', '微信支付\n支付成功\n¥4O.00',
    '账单详情\n¥12.50\n¥13.25', '支付成功\n¥0.00', '支付成功\n¥1 2', '支付宝\n收款成功\nUSD 4.50'])
    assert.throws(() => parse(s), err => err.message.length < 30 && !/\d/.test(err.message))
  for (const field of ['验 证 码', '支付密码', '银行卡号', '联系电话', '身份证号', '0000 0000 0000 0000'])
    assert.throws(() => parse(ali + '\n' + field + '\n仅测试'), /^Error: 含敏感信息，请只截取账单。$/)
})

test('选中的照片记录与账单按订单查重，退款与缺单号用独立 id，保留自定义分类', () => {
  const b = BookSchema.customize(BookSchema.fresh(), '松云餐厅', '学习')
  const previous = JSON.stringify(b)
  const make = (r, id) => PhotoBatch.materialize(r, 'batch', id, b)
  const wx = make(parse(wechat).rows[0], 'one')
  const alipay = make(parse(ali).rows[0], 'two')
  const r = parse(cards).rows[0]
  const card = make({ ...r, date: '2025-12-28 00:00:00', ocr: '不保留', phone: '不保留' }, 'three')
  const refund = make({ ...r, kind: 'refund', order }, 'four')
  assert.deepEqual([wx.id, alipay.id, card.id, refund.id], ['wx:t:' + order, 'ali:t:ALI000123', 'list:three', 'list:four'])
  assert.equal(wx.category, '学习')
  assert.equal(card.funding, '招商银行储蓄卡')
  assert.match(card.note, /仅日期/)
  assert.doesNotMatch(JSON.stringify(card), /不保留|9999|needsDate|"order":/)
  assert.equal(Capture.index([wx]).find(card), wx)
  const rows = [wx, alipay, card, refund]
  assert.ok(rows.every(r => r.batch === 'batch' && r.via === 'list'))
  assert.ok(BookSchema.validate({ ...b, rows }))
  assert.equal(JSON.stringify(b), previous)
})

test('持久化前要求有效平台、商户、日期和分值，拒绝夹带原文或付款尾号', () => {
  const row = parse(ali).rows[0]
  const make = override => PhotoBatch.materialize({ ...row, ...override }, 'group', 'entry', BookSchema.fresh())
  for (const change of [{ source: '' }, { merchant: '' }, { merchant: '某卡(9999)' }, { kind: '???' },
    { date: '2026-02-29 00:00:00' }, { cents: 0 }, { cents: 2.5 }]) assert.throws(() => make(change))
  const safe = make({ kind: 'income', funding: '银行卡(9999)', order: '无效单号', note: '原始备注' })
  assert.equal(safe.category, '收入')
  assert.equal(safe.id, 'list:entry')
  assert.doesNotMatch(JSON.stringify(safe), /9999|无效单号|原始备注/)
})
