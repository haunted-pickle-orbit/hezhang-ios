const { test } = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
require('../src/alicards.js')

const now = new Date(2026, 0, 1, 19, 15, 23)
const parse = text => AliCards.parse(text, now)
const card = (name, time, amount, method = '农业银行储蓄卡(0000)') =>
  [name, time, '付款成功', amount, '查看详情>', '付款方式 ' + method].join('\n')
const first = card('云帆文具店', '08:32', '￥6.79')
const second = card('湖心茶馆', '昨天 19:24', '￥25.40', '农行储蓄卡(0000)')
const third = card('云帆文具店', '昨天11:52', '￥2.75')
const reward = '本次奖励 领本周到店支付红包 去看看'
const oldAlert = '19:16 e !! 68\n未记账。检测到单笔详情，请切换到多笔\n账单列表。\n取消 完成\n'

test('三张支付宝通知卡片，遮挡标题、旧版提示、银行简称和奖励横幅', () => {
  const feed = [first, second, reward, third].join('\n')
  const result = parse(oldAlert + feed)
  assert.deepEqual(result, parse('支付宝\n' + feed))
  assert.deepEqual(result, parse('支付宝\n' + oldAlert + feed))
  assert.equal(result.source, '支付宝')
  assert.equal(result.type, 'list')
  assert.equal(result.aliCards, true)
  assert.equal('cards' in result, false)
  assert.equal(result.skipped, 0)
  assert.match(result.reason, /核对/)
  assert.deepEqual(result.rows.map(r => [r.merchant, r.cents, r.date, r.relativeDays]), [
    ['云帆文具店', 679, '2026-01-01 08:32:00', 0],
    ['湖心茶馆', 2540, '2025-12-31 19:24:00', 1],
    ['云帆文具店', 275, '2025-12-31 11:52:00', 1]
  ])
  assert.ok(result.rows.every(r => r.source === '支付宝' && r.kind === 'expense' &&
    r.funding === '农业银行储蓄卡' && !r.needsDate))
  assert.doesNotMatch(JSON.stringify(result), /0000|奖励|红包|未记账|查看详情|19:16/)
})

test('单卡中英文商户、汉字和金额拆分、全角字符、字段合行和未知付款方式', () => {
  const text = '茶 山 小 馆 前天 下午 １：３５\n付 款 成 功 ￥\n１，２３０ ． ５ ６ 查 看 详 情 ›\n付 款 方 式：花呗'
  assert.deepEqual(parse(text).rows, [{
    source: '支付宝', merchant: '茶山小馆', kind: 'expense', cents: 123056,
    date: '2025-12-30 13:35:00', needsDate: false, relativeDays: 2, funding: '花呗'
  }])
  const single = parse(card('North Tea', '今天 12:18:03', '18.85', '余额宝').replaceAll('\n', ' ')).rows[0]
  assert.equal(single.merchant, 'North Tea')
  assert.equal(single.funding, '余额宝')
  assert.equal(single.date, '2026-01-01 12:18:03')
  assert.equal(single.relativeDays, 0)
  const unknown = parse(card('樱桃便利店', '昨天\n上午12:40', '15元', '未知扣款账户(0000)')).rows[0]
  assert.equal(unknown.funding, undefined)
  assert.equal(unknown.date, '2025-12-31 00:40:00')
  assert.equal(unknown.cents, 1500)
})

test('明确日期按日历校验，省略年份时跨年，时间缺失不挪用状态栏和其他卡片', () => {
  const at = time => parse(card('示例餐馆', time, '¥3.80')).rows[0]
  for (const time of ['2025-12-22 07:12', '2025年12月22日 07:12', '12月22日\n07:12', '12/22 07:12']) {
    const r = at(time)
    assert.equal(r.date, '2025-12-22 07:12:00')
    assert.equal(r.relativeDays, undefined)
    assert.equal(r.needsDate, false)
  }
  for (const time of ['25:00', '昨天 12:70', '2026年2月29日 08:20', '上周 14:23'])
    assert.throws(() => at(time), /支付宝/)
  const missing = card('南山食堂', '', '￥2.55')
  const result = parse('21:19\n' + missing + '\n' + second + '\n' + missing)
  assert.equal(result.rows.length, 3)
  for (const r of [result.rows[0], result.rows[2]]) {
    assert.equal(r.date, '2026-01-01 00:00:00')
    assert.equal(r.needsDate, true)
    assert.equal(r.relativeDays, undefined)
  }
  assert.match(result.reason, /缺少交易时间/)
  assert.equal(at('昨天').date, '2025-12-31 00:00:00')
  assert.equal(at('昨天').needsDate, true)
  assert.equal(at('周一 14:30').needsDate, true)
  assert.equal(at('2025-11-21').date, '2025-11-21 00:00:00')
})

test('同店同额分别保留，残片与缺失字段不能向下一张卡借金额、商户或日期', () => {
  assert.equal(parse([first, first].join('\n')).rows.length, 2)
  const incomplete = [
    card('虚拟超市', '09:41', ''), second, card('', '今天12:40', '￥89.00'),
    first, '虚拟超市\n12:00\n付款成功\n¥16.00'
  ].join('\n')
  const result = parse(incomplete)
  assert.deepEqual(result.rows.map(r => [r.merchant, r.cents]), [['湖心茶馆', 2540], ['云帆文具店', 679]])
  assert.equal(result.skipped, 3)
  assert.throws(() => parse('虚拟超市\n12:00\n付款成功\n查看详情>\n付款方式 储蓄卡(0000)\n¥33.00'), /保留/)
})

test('不猜金额，不把卡尾、奖励或外币当成人民币金额', () => {
  for (const amount of ['0.00', '¥0', '0000', '1O.09', '￥7.349', '¥1 2.00', '¥4.50\n¥3.00', '+¥7.00', '¥-9.00', 'USD 14.50', '$3.50'])
    assert.throws(() => parse(card('金桔面馆', '08:00', amount)))
})

test('混有退款、转账、失败或敏感信息时拒绝整屏，不回显内容', () => {
  for (const status of ['付款失败', '支付中', '交易已关闭', '已取消', '退款成功', '退款中', '转账', '红包', '提现', '充值'])
    assert.throws(() => parse(first + '\n' + status + '\n' + second), /非消费/)
  for (const info of ['验证码', '验 证 码', '支付密码', '银行卡号', '手机号', '0000 0000 0000 0000', '0000-0000-0000-0000'])
    assert.throws(() => parse(oldAlert + first + '\n' + info), /^Error: 发现敏感信息，请只截取付款卡片。$/)
})

test('其他付款页面、微信卡片与标准账单列表均交给原流程', () => {
  for (const input of [null, '', '随意消息', '支付宝\n付款成功\n¥3.90\n收款方：示例面包房\n付款方式 花呗',
    '支付宝\n付款成功\n￥8.88\n查看详情>\n付款方式 余额',
    '支付宝\n账单详情\n青山面馆\n-3.90\n付款成功\n查看详情\n付款方式 花呗\n交易时间 2025-01-01 08:00',
    '微信支付\n青山面馆\n使用零钱支付\n¥8.00\n账单详情>\n我的账单\n支付服务',
    '微信支付\n' + first, '支付宝\n全部账单\n面馆 -13.00\n昨天 16:30\n茶馆 -5.00\n今天 10:30'])
    assert.equal(parse(input), null)
})
