const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const name of ['ledger','schema','receipt','quick','alicards','wxcards','wxdetail','billlist','bankspend'])
  require('../src/'+name+'.js')
const now=new Date(2026,4,16,20,0)
const ad='本次奖励\n领本周到店支付红包\n去看看'
const timed='今天 12:03'
const plain='支付宝\n付款成功\n商户名称 红包便利店\n¥8.20\n完成'
const card=name=>[name,timed,'付款成功','¥6.20','查看详情 >','付款方式 农业银行储蓄卡'].join('\n')
const wx=name=>[timed,name,'使用零钱支付','￥9.00','账单详情 >'].join('\n')

test('清理完整推广横幅、面额、按钮及付款方式后的推广，重复清理结果不变',()=>{
  for(const promotion of [ad,'本 次 奖 励 ： 领 本 周 到 店 支 付 红 包 去 看 看',
    '领红包，最高立减88元','你有1个红包待领取','本次奖励：领最高8.88元红包 去领取',
    '支付宝红包\n￥８．８８\n立即领取','红包推广\n最高99元\n去领取','扫码领红包']){
    const text=['付款方式 余额',promotion,'实付金额 ¥8.80'].join('\n')
    const cleaned=Ledger.cleanPromos(text)
    assert.equal(cleaned,'付款方式 余额\n实付金额 ¥8.80',promotion)
    assert.equal(Ledger.cleanPromos(cleaned),cleaned)
    assert.equal(Ledger.giftTransaction(promotion),false)
  }
  assert.equal(Ledger.cleanPromos('付款方式 余额 本次奖励 领本周到店支付红包 去看看'),'付款方式 余额')
  assert.equal(Ledger.cleanPromos('¥8.80 领红包'),'¥8.80')
  assert.equal(Ledger.cleanPromos('实付 ¥1.00\n领红包\n¥8.80'),'实付 ¥1.00\n¥8.80')
  assert.equal(Ledger.cleanPromos('实付金额 ¥1.00\n红包推广\n¥8.80'),'实付金额 ¥1.00')
  assert.equal(Ledger.cleanPromos('红包待领取\n+¥8.80'),'+¥8.80')
})

test('真实红包及其金额不能与旁边的领券活动一并清理，店名和抵扣不算收发红包',()=>{
  for(const name of ['红包','微信红包','红包-发给测试甲','微信红包-来自测试乙','收到测试甲的红包','已领取红包','已领红包','发红包','群红包','转账红包']){
    const text=name+'\n¥8.80'
    assert.equal(Ledger.giftTransaction(name),true,name)
    assert.equal(Ledger.cleanPromos(ad+'\n'+text+'\n'+ad),text)
    assert.equal(Ledger.classify(name),'人情')
  }
  for(const name of ['红包咖啡','小红包商行','微信红包便利店','红包抵扣 ¥2.00','支付红包立减 ¥3.00','领取红包店']){
    assert.equal(Ledger.cleanPromos(name),name)
    assert.equal(Ledger.giftTransaction(name),false,name)
    assert.notEqual(Ledger.classify(name),'人情')
  }
  for(const item of ['验证码 666999','支付失败','退款成功','0000 0000 0000 0000','实付 15.25元']){
    assert.ok(Ledger.cleanPromos('领红包\n'+item+'\n去领取').includes(item))
  }
})

test('支付宝多张付款卡片不丢商户和付款行，支付失败、真实红包与银行卡信息按原规则拒绝',()=>{
  const a=card('红包书店'),b=card('北岸食堂')
  const result=AliCards.parse([a,'本次奖励：领取最高50元红包 去看看',b].join('\n'),now)
  assert.deepEqual(result.rows.map(r=>[r.merchant,r.cents,r.funding]),[
    ['红包书店',620,'农业银行储蓄卡'],['北岸食堂',620,'农业银行储蓄卡']
  ])
  assert.equal(result.skipped,0)
  assert.deepEqual(AliCards.parse(a+' '+ad.replaceAll('\n',' '),now),AliCards.parse(a,now))
  for(const risk of ['付款失败','交易已取消','退款成功','微信红包','银行卡号 0000 0000 0000 0000'])
    assert.throws(()=>AliCards.parse([a,ad,risk,b].join('\n'),now))
})

test('微信多卡中间的推广可清理，保留店名，单张缺金额不从广告中补数',()=>{
  const first=wx('红包便利店'),second=wx('小鲸书店')
  const screen=['微信支付',first,'红包推广\n最高88元\n去领取',second].join('\n')
  const result=WxCards.parse(screen,now)
  assert.deepEqual(result.rows.map(r=>[r.merchant,r.cents,r.funding]),[['红包便利店',900,'零钱'],['小鲸书店',900,'零钱']])
  assert.equal(result.skipped,0)
  assert.throws(()=>WxCards.parse(screen+'\n支付失败',now),/未完成/)
  assert.throws(()=>WxCards.parse('微信支付\n'+first.replace('￥9.00','本次奖励\n领10元红包\n去领取'),now),/完整/)
})

test('单笔普通付款、真实红包、红包抵扣各自判断。广告缺失实付金额时不能补写广告面额',()=>{
  const ready=Quick.capture(plain+'\n本次奖励 领最高88元红包 去领取',now)
  assert.equal(ready.eligible,true)
  assert.equal(ready.draft.cents,820)
  assert.equal(ready.draft.merchant,'红包便利店')
  assert.equal(Quick.capture(plain+'\n发红包',now).eligible,false)
  assert.equal(Receipt.parse('微信支付\n收到红包\n¥6.66',now).kind,'income')
  assert.equal(Receipt.parse('微信支付\n发红包已领取\n¥6.66',now).kind,'expense')
  assert.throws(()=>Receipt.parse(plain.replace('¥8.20','扫码领红包，最高立减88元'),now),/金额/)
  assert.throws(()=>Quick.capture(plain+'\n'+ad+'\n验证码 111222',now),/敏感/)
  assert.throws(()=>Quick.capture(plain+'\n'+ad+'\n交易失败',now),/未完成/)
  const discount=plain.replace('¥8.20','订单金额 ¥9.00\n红包抵扣 ¥0.80\n实付金额 ¥8.20')
  const x=Quick.capture(discount+'\n'+ad,now)
  assert.equal(x.eligible,false)
  assert.equal(x.draft.cents,820)
  assert.equal(Receipt.parse(discount.replace('9.00\n红包','9.00 红包').replace('0.80\n实付','0.80实付'),now).cents,820)
  assert.throws(()=>Receipt.parse('支付宝\n支付成功\n红包抵扣 ¥3.50',now),/金额/)
})

test('微信详情与银行支出支持使用红包字样的商铺，实际红包交易不能冒充消费',()=>{
  const detail=['微信支付','红包便利店','-¥6.80','当前状态 支付成功','支付时间 2026年5月16日 16:12:31','商品 红包便利店',
    '商户全称 红包便利店','支付方式 零钱','交易单号 4200000000202605160000000009',ad].join('\n')
  const wx=WxDetail.capture(detail,now)
  assert.deepEqual([wx.draft.merchant,wx.draft.cents,wx.eligible],['红包便利店',680,true])
  assert.equal(WxDetail.capture(detail+'\n交易类型 微信红包',now).eligible,false)
  const bank=['中国农业银行','动账通知','消费金额 ¥8.80','商户名称 红包文具店','交易时间 2026-05-16 12:11:13',ad].join('\n')
  const row=BankSpend.parse(bank,now).rows[0]
  assert.deepEqual([row.merchant,row.cents,row.confident],['红包文具店',880,true])
  assert.equal(BankSpend.parse(bank.replace('红包文具店','微信红包'),now),null)
  assert.equal(BankSpend.parse(bank+'\n扣款失败',now),null)
})

test('账单列表保留真实红包收支与日期，推广面额、抵扣和未成功记录均不计入',()=>{
  const list=['微信支付','全部账单','微信红包-来自测试甲 +8.80','转账红包 | 今天 15:20',ad,
    '红包书店 -7.00','红包抵扣 ¥2.00','今天 12:00','本次奖励：最高可领99元红包',
    '微信红包-发给测试乙 -9.90','昨天 11:30','测试超市 -2.00 昨天 10:00','支付失败'].join('\n')
  const x=BillList.parse(list,now)
  assert.deepEqual(x.rows.map(r=>[r.merchant,r.cents,r.kind]),[
    ['微信红包-来自测试甲',880,'income'],['红包书店',700,'expense'],['微信红包-发给测试乙',990,'expense']
  ])
  assert.equal(x.skipped,1)
})
