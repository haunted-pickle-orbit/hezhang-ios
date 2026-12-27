const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const name of ['ledger','schema','accounts','balances'])require('../src/'+name+'.js')

// 合成导航、交易和卡片数据。可用余额和历史流水特意使用不同数值。
const now=new Date(2026,2,3,9,41,36)
const wechat=['服务','收付款 钱包','¥12.34','金融理财','信用卡还款 理财通','生活服务']
const alipay=['余额','资金安全有保障>','可用余额（元）','0.00','提现 充值',
  '余额青春版 全新升级 去体验','转账 银行卡 亲情卡 生活费 小荷包',
  '余额变动明细 全部〉','余额宝-自动转入 -38.18','2026-01-10 11:23:01 余额 72.00元',
  '收钱码收款 +110.18','2026-01-10 11:21:55 余额 110.18元']
const agri=['我的账户','我是您的掌银助手','本月支出 -8,564.90','【广告】','借记卡',
  'Ⅰ类 0000 **** 1111 查看/分享 设置别名','人民币可用余额：321.54','详情>','时时付',
  '查询明细 我要转账 活钱理财','信用卡','一键办卡','积分 权益 活动 优惠','立即申请']
const icbc=['余额查询服务 ☆','工商银行 **** 2222','余额 ￥2.86',
  '目 明细查询 余额变动提醒','余额变动短信提醒','本服务由中国工商银行提供']

function expectAccount(text,funding,cents){
  assert.equal(Balances.isAccountScreen(text),true,text)
  assert.equal(Balances.isTransactionScreen(text),false,text)
  for(const unknown of [true,false]){
    const result=Balances.parse(text,now,unknown)
    assert.deepEqual(result,{items:[{funding,cents,date:'2026-03-03 09:41:36',timePrecision:'estimated'}],skipped:0},text)
  }
}
test('四类账户页支持相册和快捷指令的同排、分行、紧凑文字',()=>{
  for(const [data,account,cents] of [[wechat,'零钱',1234],[alipay,'余额',0],
    [agri,'农业银行储蓄卡',32154],[icbc,'工商银行',286]]){
    for(const separator of ['\n',' ','']){
      const text=['09:41 5G',...data].join(separator)
      expectAccount(separator?text:text.replace(/\s/g,''),account,cents)
    }
  }
  expectAccount(alipay.join('\n').replace('0.00','68.\n91').replace('（元）','（元）◎')
    .replace('余额变动明细','余 额\n变 动\n明细'),'余额',6891)
  expectAccount(agri.join('\n').replace('掌银助手','掌银\n助手').replace('可用余额：','可\n用\n余额：\n'),'农业银行储蓄卡',32154)
  expectAccount(icbc.join('\n').replace('￥2.86','￥\n2.\n86').replace('变动提醒','变动\n提醒'),'工商银行',286)
})
test('账户更新不生成收支，重复导入四张也不增加合计，不保留掩码和历史内容',()=>{
  let book=BookSchema.fresh()
  const screens=[wechat,alipay,agri,icbc].map(data=>data.join('\n'))
  for(const text of [...screens,...screens]){
    const result=Accounts.live(book,text,now)
    assert.equal(result.status,'balances')
    assert.equal(result.skipped,0)
    book=result.book
  }
  assert.deepEqual(book.rows,[])
  assert.equal(book.balances.length,4)
  assert.equal(Accounts.report(book,now).sum,33674)
  assert.doesNotMatch(JSON.stringify(book.balances),/1111|2222|2026-01|广告|信用卡/)
})
test('隐藏余额不取历史、广告或信用额度，缺少银行归属时不推测卡种',()=>{
  for(const text of [alipay.join('\n').replace('0.00','****'),agri.join('\n').replace('321.54','****'),
    icbc.join('\n').replace('￥2.86','••••'),agri.join('\n').replace('借记卡','贷记卡')]){
    assert.equal(Balances.parse(text,now,true)?.items.length||0,0,text)
  }
  const noBank=agri.join('\n').replace('掌银助手','个人助理')
  assert.ok(!Balances.parse(noBank,now,true)?.items.some(r=>r.funding==='农业银行储蓄卡'))
  assert.throws(()=>Balances.parse(alipay.join('\n')+'\n验证码',now),/敏感/)
  assert.throws(()=>Balances.parse(agri.join('\n').replace('****','0000 0000'),now),/敏感/)
})
test('余额变动通知和单独打开的流水明细仍然属于交易页面',()=>{
  for(const text of [alipay.slice(7).join('\n'),'工商银行\n余额变动提醒\n消费 31.20元\n余额 40.00元',
    '余额查询服务\n工商银行\n已扣款 13.00元\n余额 223.00元\n明细查询 余额变动提醒',
    '交易详情\n'+alipay.join('\n')]){
    assert.equal(Balances.isTransactionScreen(text),true,text)
    assert.equal(Balances.parse(text,now,true),null,text)
  }
})
