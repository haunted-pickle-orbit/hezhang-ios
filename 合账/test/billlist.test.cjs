const test = require('node:test')
const assert = require('node:assert/strict')
require('../src/ledger.js')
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

test('支付宝列表筛选区的付款方式不是详情，日期旁分类与付款银行不串入商户名', () => {
  const s = '支 付 宝\n全部账单\n2024 年 11 月 ▾\n全部分类 付款方式 筛选\n支出 ¥33.45 收入 ¥0.00\n' +
    '小桥餐厅 -15.30\n餐饮美食 | 11-25 11:50\n田园商店 -10.10\n11-24 18:23 | 农业银行储蓄卡(0000)\n' +
    '星河便利店\n-8.05\n付款方式\n花呗\n11-20 12:40'
  assert.equal(BillList.isDetail(s), false)
  const result = parse(s)
  assert.equal(result.source, '支付宝')
  assert.deepEqual(result.rows.map(r=>[r.merchant,r.cents,r.date,r.funding]), [
    ['小桥餐厅',1530,'2024-11-25 11:50:00',undefined],
    ['田园商店',1010,'2024-11-24 18:23:00','农业银行储蓄卡'],
    ['星河便利店',805,'2024-11-20 12:40:00',undefined]
  ])
  assert.doesNotMatch(JSON.stringify(result),/0000|付款方式|餐饮美食/)
})

test('年月、逐日分组、跨行货币金额与独立时分，其他行不继承上一个日期', () => {
  const result=parse('微信支付\n账单\n2024-12\n15日 星期一\n晴天书店 -12.50\n11:30\n茶室 -¥\n6.05\n13:15\n14日 18:30\n地铁 -2.00\n今日汇总')
  assert.deepEqual(result.rows.map(r=>[r.merchant,r.cents,r.date]),[
    ['晴天书店',1250,'2024-12-15 11:30:00'],['茶室',605,'2024-12-15 13:15:00'],['地铁',200,'2024-12-14 18:30:00']
  ])
  const inline=parse('支付宝账单\n2024年12月\n15日\n11:30 晴天书店 -12.50\n茶室 -6.05 13:15')
  assert.deepEqual(inline.rows.map(r=>r.date),['2024-12-15 11:30:00','2024-12-15 13:15:00'])
})

test('完整列表只剩一笔或多笔文字合并为一行，也按表头和日期核对', () => {
  const one='松月书店 -18.50 12月21日 14:30'
  for (const data of ['微信支付\n账单\n2024年12月\n'+one,'全部账单 2024年12月 '+one]) {
    const result=parse(data)
    assert.equal(result.rows.length,1)
    assert.equal(result.rows[0].date,'2024-12-21 14:30:00')
  }
  const all=parse('微信支付 全部账单 2024年12月 '+one+' 校园便利店 -7.00 12月20日 10:30')
  assert.deepEqual(all.rows.map(r=>[r.merchant,r.cents]),[['松月书店',1850],['校园便利店',700]])
  assert.throws(()=>parse('账单列表\n校园食堂 -12.50\n今天 12:10'),/两笔/)
})

test('筛掉优惠、未完成与银行卡号，普通详情仍交单笔识别', () => {
  const s='微信支付\n账单\n市场 -19.80\n已优惠 ¥1.00\n昨天 09:41\n便利店 -10.00\n昨天 09:11\n已撤销\n原价 18.00'
  assert.deepEqual(parse(s).rows.map(r=>r.cents),[1980])
  assert.throws(()=>parse(s+'\n0000-0000-0000-0000'),/敏感/)
  const detail='支付宝\n全部账单\n账单详情\n小桥商场-19.80\n交易成功\n付款方式 工商银行信用卡(0000)\n付款时间 2025年12月20日 10:50'
  assert.equal(BillList.isDetail(detail),true)
  assert.throws(()=>parse(detail),/单笔/)
})
