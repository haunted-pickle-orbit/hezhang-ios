const {test}=require('node:test')
const assert=require('node:assert/strict')
require('../src/ledger.js')
require('../src/balances.js')
const now=new Date(2026,3,5,9,17,26)
const parse=text=>Balances.parse(text,now,true)
const item=(funding,cents)=>({funding,cents,date:'2026-04-05 09:17:26',timePrecision:'estimated'})
function check(text,...items){
  assert.equal(Balances.isAccountScreen(text),true,text)
  assert.equal(Balances.isTransactionScreen(text),false,text)
  assert.deepEqual(parse(text),{items,skipped:0},text)
}

test('微信服务首页只取钱包按钮下的人民币金额，整行、分栏与拆字均可读',()=>{
  const menu=['金融理财','信用卡还款 理财通 保险服务','生活服务','手机充值 生活缴费 城市服务',
    '腾讯公益 医疗健康','交通出行','打车出行 火车票 酒店']
  const full=['09:41 5G','服务','收付款 钱包','¥216.47',...menu]
  for(const text of [full.join('\n'),full.join(' '),full.join(''),full.join('\n').replace('收付款 钱包','收付\n款\n钱 包').replace('¥216.47','￥\n２１６．\n４７')])
    check(text,item('零钱',21647))
  check('微信支付\n收付款 | 钱包 ¥28.80 微信支付分\n信用卡还款',item('零钱',2880))
  check('收付款 钱包\n￥0.00\n腾讯公益\n广告：最高领88元红包',item('零钱',0))
  check('收付款钱包\n23.85\n生活服务 城市服务',item('零钱',2385))
})

test('残缺的服务页只能预选零钱待核对，金额不完整或仅有入口时禁止作为消费兜底',()=>{
  for(const text of ['收付款 钱包\n¥62.10','收付款\n钱包 ￥62.10','收付款钱包62.10'])
    check(text,{...item('零钱',6210),needsReview:true})
  check('钱包\n¥45.60',{...item('',4560),needsReview:true})
  for(const fragment of ['','¥***.**','¥3O.88','¥83.357','¥23.55\n￥6.50','00:23','88.00元红包',
    '信用卡还款\n可用额度 ¥8,000.00','领红包\n￥8.80','￥8.80\n新人红包','金融理财\n¥99.00','总资产 721.11']){
    const text='微信\n服务\n收付款 钱包\n'+fragment+'\n腾讯公益'
    assert.equal(Balances.isAccountScreen(text),true,text)
    assert.equal(parse(text)?.items.length||0,0,text)
  }
})

test('微信我的零钱、零钱明细与零钱通互不借用金额，充提按钮、广告均不是交易',()=>{
  check('微信支付\n钱包\n我的零钱 ¥38.59 充值 提现 零钱明细\n信用卡还款',item('零钱',3859))
  check('零钱明细\n￥100.50\n充值 提现',item('零钱',10050))
  check('我的零钱 零钱明细\n¥8.56\n充值 提现\n开户领红包',item('零钱',856))
  check('微信钱包零钱 ￥63.80 > 银行卡 支付分 亲属卡\n零钱通 21.02\n信用卡还款',item('零钱',6380),item('零钱通',2102))
  check('微信\n我的零钱 32。50元 > 查看明细',item('零钱',3250))
})

test('支付宝余额页的明细、充提和服务提供方可拆行，不以总资产、花呗或余额宝收益代替余额',()=>{
  check(['09:41 5G','余额 明细','余额 (元)','184.63','充值 提现','转入余额宝','让闲钱赚收益',
    '自动转入 未开启','常用服务','银行卡 转账 账单 帮助中心','支付宝余额服务由支付宝提供'].join('\n'),item('余额',18463))
  check('支付宝我的总资产9999.00余额808.17元余额宝23.00元花呗可用额度10000.00',item('余额',80817),item('余额宝',2300))
  check('支付宝\n余额 明细\n¥235.00\n充值提现',item('余额',23500))
  check('支付宝\n总资产 ¥10,025.00\n花呗 可用额度 ¥888.00\n余额 ¥80.22',item('余额',8022))
  check('支付宝余额¥199.05元转入余额宝领红包',item('余额',19905))
  check('支付宝\n余额 ￥98.20 立即领取红包',item('余额',9820))
  check('余额\n(元)\n¥88.50\n充值 提现',item('',8850))
})

test('完整农行及工行首页保留可用或活期余额，忽略数字尾号、积分、贷款与理财导航',()=>{
  for(const [bank,card,label] of [['农业银行','借记卡','活期可用余额'],['工商银行','储蓄卡','人民币活期余额']]){
    const text=['09:41 5G','中国'+bank,'扫一扫 收付款 转账 我的账户',card+' (0000) 一类账户',label+' (元)',
      '1,236.82','查询明细 账户管理','常用功能','存款 贷款 信用卡 生活缴费','理财 基金 养老金 全部','积分商城',
      '可用积分1280','首页 财富 生活 我的'].join('\n')
    check(text,item(bank+'储蓄卡',123682))
    assert.doesNotMatch(JSON.stringify(parse(text)),/\(0000\)|1280|尾号|积分|信用卡/)
  }
})

test('省略平台名的支付宝余额页需同时有充提与余额宝入口。银行可用金额缺借记卡证据时必须确认',()=>{
  check('余额 明细\n余额（元）\n65.20\n充值 提现\n转入余额宝',item('余额',6520))
  check('余额\n余额(元)\n123.65\n充值 提现\n余额宝自动转入',item('余额',12365))
  check('余额\n65.20元\n转入余额宝',item('',6520))
  check('中国农业银行\n我的账户\n卡余额 57.63',item('农业银行',5763))
  check('中国工商银行\n手机银行\n我的账户\n可用金额（元）\n25.67',{...item('工商银行',2567),needsReview:true})
  check('中国工商银行\n我的账户\n可用金额 ¥25.67\n账户余额 ****',{...item('工商银行',2567),needsReview:true})
  check('中国工商银行\n我的账户\n可用金额 ¥25.67\n账户余额 ¥35.67',item('工商银行',3567))
  for(const label of ['信用卡','可用额度','贷款','信用卡（0000）','授信额度']){
    assert.equal(parse('中国工商银行\n手机银行\n我的账户\n'+label+'\n可用金额（元）\n25.67')?.items.length||0,0)
  }
})

test('掌银、手机银行和银行专属卡种可定位发行行，带数字掩码也不保存号码',()=>{
  const a='农行掌银\n储蓄卡 6228 **** **** 0000 Ⅰ类户 人民币活期余额88.50 交易记录'
  const b='中国工商银行手机银行 我的账户 储蓄卡(0000) 一类账户 人民币活期余额 350.30元 转账汇款 交易记录 存款 贷款 信用卡 理财'
  const c='ICBC中国工商银行手机银行\n我的账户\n工银灵通卡 尾号0000\n账户余额 (人民币元) 256.09 交易记录'
  check(a,item('农业银行储蓄卡',8850))
  check(b,item('工商银行储蓄卡',35030))
  check(c,item('工商银行储蓄卡',25609))
  check('工行手机银行\n卡号 6222 **** **** 0000\n人民币活期余额 ¥300.00\n交易记录 账户管理',item('工商银行',30000))
  check('农行掌银\n我的账户\n金穗借记卡(0000)\n人民币活期 45.00\n快捷支付 转账汇款 交易记录',item('农业银行储蓄卡',4500))
  check('工行\n我的账户\n借记卡 1234 **** 0000\n人民币活期可用金额 ¥42.56\n交易记录',item('工商银行储蓄卡',4256))
  check('工商银行手机银行\n信用卡 贷款 理财\n可用余额 105.00',item('工商银行',10500))
  assert.doesNotMatch(JSON.stringify(parse(a)),/6228|0000|卡号|尾号/)
  assert.throws(()=>parse(a.replace('6228 **** **** 0000','0000 0000 0000 0000')),/敏感/)
})

test('真实流水、付款失败、转账和交易记录一律回到交易路由，避免误把交易后余额当作新快照',()=>{
  for(const text of ['微信支付\n收付款 钱包\n支付成功\n¥3.50\n付款方式 零钱','微信支付\n账单详情\n交易关闭\n零钱 ¥6.00',
    '农业银行\n动账通知\n余额 88.00','农业银行\n入账通知\n账户余额 160.00','微信支付\n钱包\n收到转账 18.70元',
    '支付宝\n全部账单\n余额 55.00\n今天 12:30 -12.00','支付宝\n账单\n余额 50.00\n测试书店 -15.50 今天 12:30',
    '交易记录\n农业银行储蓄卡\n余额 321.00','中国农业银行\n账户余额 ￥18.00\n交易记录\n昨天 12:35 消费 -5.00',
    '微信支付\n收款到账\n收款金额 ¥33.11\n付款方 小河便利店\n到账账户 零钱']){
    assert.equal(Balances.isTransactionScreen(text),true,text)
    assert.equal(Balances.isAccountScreen(text),false,text)
    assert.equal(parse(text),null,text)
  }
})

test('仅有授信、总资产、收益和推广的页面无论是否允许无来源都不产生余额',()=>{
  for(const text of ['工商银行手机银行\n我的账户\n信用卡（0000）\n可用余额 200.00\n本期应还 5.00',
    '工行手机银行\n我的账户\n个人总资产 8800.00\n理财产品 888.00\n信用卡 贷款',
    '支付宝\n总资产 1500.00\n花呗 可用余额 2500.00\n借呗 额度 3000.00',
    '支付宝\n余额\n广告 领红包\n88.00元','微信支付\n钱包\n零钱通开通送 65.00元','我的账户\n储蓄卡 (0000)\n总资产 ¥810.00']){
    assert.equal(Balances.isAccountScreen(text),true,text)
    for(const allow of [true,false])assert.equal(Balances.parse(text,now,allow)?.items.length||0,0,text)
  }
  for(const text of [null,undefined,'','随意文字']){
    assert.equal(Balances.isAccountScreen(text),false)
    assert.equal(Balances.isTransactionScreen(text),false)
  }
})
