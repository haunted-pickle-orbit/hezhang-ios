const test = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
require('../src/wxcards.js')
const now = new Date(2026, 0, 3, 19, 50)
const parse = s => WxCards.parse(s, now)
const head = '微信支付\n'
const next = '\n账单详情 >\n'
const footer = '我的账单\n支付服务\n优惠'
const first = '橙云咖啡\n使用测试银行储蓄卡 (0000) 支付\n￥ 11.10'
const second = '小舟餐厅\n使用测试银行储蓄卡(0000)支付\n¥ 6.05'
const screen = head + next + first + next + second + next + footer

test('两张微信支付卡片，时间默认占位，付款工具只保留类型', () => {
  const result = parse(screen)
  assert.equal(result.type, 'list')
  assert.equal(result.cards, true)
  assert.equal(result.source, '微信')
  assert.equal(result.skipped, 0)
  assert.match(result.reason, /逐笔确认日期/)
  const base = { source: '微信', kind: 'expense', order: '', funding: '储蓄卡', needsDate: true, date: '2026-01-03 00:00:00' }
  assert.deepEqual(result.rows, [
    { ...base, merchant: '橙云咖啡', cents: 1110 },
    { ...base, merchant: '小舟餐厅', cents: 605 }
  ])
  assert.doesNotMatch(JSON.stringify(result), /测试银行|0000|使用|账单详情/)
})

test('文字合并为一行、中文插空格、货币符号和小数位拆行、无货币符号', () => {
  assert.deepEqual(parse(screen.replace(/\n/g, ' ')).rows, parse(screen).rows)
  assert.deepEqual(parse(screen.replace(/\n/g, '')).rows, parse(screen).rows)
  const x = parse('微 信 支 付\n北 岛 茶 室\n使 用 零 钱 支 付\n￥\n９ ． ０ ７\n账 单 详 情 ＞')
  assert.equal(x.rows[0].merchant, '北岛茶室')
  assert.equal(x.rows[0].cents, 907)
  assert.equal(x.rows[0].funding, '零钱')
  const y = parse(head + '松树林手作坊\n使用零钱通支付\n20.35' + next)
  assert.equal(y.rows[0].cents, 2035)
  assert.equal(y.rows[0].funding, '零钱通')
})

test('两笔分别使用不同银行，逐笔保留付款行，不保留原文与卡尾号', () => {
  const text = screen.replace('测试银行', '中国农业银行').replace('测试银行储蓄卡', '工行信用卡')
  for (const s of [text, text.replace(/\s/g, '')]) {
    const r = parse(s)
    assert.deepEqual(r.rows.map(t => t.funding), ['农业银行储蓄卡', '工商银行信用卡'])
    assert.deepEqual(r.rows.map(t => t.needsDate), [true, true])
    assert.doesNotMatch(JSON.stringify(r), /0000|储蓄卡\(|信用卡\(|中国农业|使用/)
  }
})

test('单张完整卡可读，残缺前卡或后卡不与相邻卡片拼接', () => {
  const x = parse(head + '使用测试银行信用卡(0000)支付\n¥90.00' + next + first + next + '另一家店\n使用零钱支付')
  assert.equal(x.rows.length, 1)
  assert.equal(x.rows[0].merchant, '橙云咖啡')
  assert.equal(x.rows[0].cents, 1110)
  assert.equal(x.skipped, 2)
  assert.throws(() => parse(head + '橘子快餐\n使用零钱支付' + next + '￥2.00' + next + footer), /完整/)
  assert.throws(() => parse(head + '橘子快餐' + next + '使用零钱支付 9.80' + next + footer), /完整/)
  assert.throws(() => parse(head + footer), /完整/)
  assert.throws(() => parse(head + next + footer), /完整/)
})

test('只采纳本张卡片的完整日期和时间，状态栏时钟不冒充支付时间', () => {
  const x = parse('18:25\n' + head + '2025年12月31日 18:08:35\n' + first + next + '07:40\n' + second + next + footer)
  assert.equal(x.rows[0].date, '2025-12-31 18:08:35')
  assert.equal(x.rows[0].needsDate, false)
  assert.equal(x.rows[1].date, '2026-01-03 00:00:00')
  assert.equal(x.rows[1].needsDate, true)
  const y = parse(head + '昨天 下午1:25\n' + first + next + '12月29日 20:10\n' + second + next)
  assert.deepEqual(y.rows.map(r => r.date), ['2026-01-02 13:25:00', '2025-12-29 20:10:00'])
  assert.throws(() => parse(head + '2025年2月29日 13:33\n' + first + next), /完整/)
})

test('同张卡金额冲突、无法区分卡尾号或转账退款时不产生支出', () => {
  for (const s of ['¥10.00 ¥2.00', '¥5.00\n4.00', '9.00 8.00', '¥0.00', '+¥11.05', '￥8.888', '¥4O.00', 'USD 15', '0000']) {
    assert.throws(() => parse(head + '南风杂货店\n使用零钱支付\n' + s + next), /完整/, s)
  }
  for (const s of ['支付失败', '交易关闭', '退款中', '微信转账', '账单已取消', '提现', '未支付']) {
    assert.throws(() => parse(head + s + '\n' + first + next), /未完成|非消费/)
  }
})

test('密码、验证码、完整卡号和分隔卡号禁止识别，不在错误中回显', () => {
  for (const s of ['验证码', '校 验 码', '支付密码', '临时口令', '银行卡号', '身份证', '0000 0000 0000 0000', '0000-0000-0000-0000', '0000000000000000']) {
    assert.throws(() => parse(screen + '\n' + s), /^Error: 发现敏感信息，请只截取付款卡片。$/)
  }
})

test('普通微信单笔、支付宝单笔与标准账单列表不被消息卡片抢占', () => {
  for (const s of [null, '', '账单详情', head + '支付成功\n' + first + next, '微信支付\n账单详情\n商品说明\n使用零钱支付\n交易单号 abc123456\n¥12.00',
    '微信支付\n支付成功\n南风咖啡\n使用零钱支付\n￥3.00\n完成', '微信支付\n账单列表\n便利店 -5.00\n昨天 19:03',
    '支付宝\n账单详情\n南风咖啡\n使用储蓄卡支付\n¥6.00', '随便一段聊天消息\n使用零钱支付 9.80\n账单详情'])
    assert.equal(parse(s), null)
})
