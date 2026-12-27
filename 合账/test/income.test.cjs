const test=require('node:test')
const assert=require('node:assert/strict')
require('../src/ledger.js')
require('../src/income.js')
const now=new Date(2026,2,3,21,30)
const parse=s=>IncomeCapture.parse(s,now)
const order='42'+'0'.repeat(25)+'7'
const receipt=[
  '微信支付','账单详情','+８．８０','收款成功','收款时间 2026年3月2日 11:23:45',
  '付款方：测试团队','付款方式：工商银行信用卡(0000)','收款账户：零钱','交易单号：'+order
].join('\n')
const ali=[
  '支付宝','收钱成功','收款金额 10.00元','手续费 ¥0.15','实际到账 ¥9.85','付款方 青云公司',
  '收款账户 支付宝余额','到账时间 2026-03-03 09:51','账户余额 182.70元','支付宝交易号 ALI000001'
].join('\n')
const first='今天 18:20\n收 款 到 账\n¥\n12.50\n付款方 测试甲\n已存入零钱\n查看详情 >'
const second='昨天 下午2:53\n收款到账 ¥6.05\n付款人 测试乙\n到账账户 零钱\n查看详情>'

test('微信收款详情严格区分付款人的卡和收款账户，保留明确的平台单号',()=>{
  assert.deepEqual(parse(receipt),{
    type:'list',incomeCards:true,source:'微信',skipped:0,
    rows:[{source:'微信',kind:'income',merchant:'测试团队',cents:880,date:'2026-03-02 11:23:45',
      funding:'零钱',order,needsDate:false,timePrecision:'second',confident:true}]
  })
  const r=parse(receipt.replace('收款账户：零钱','')).rows[0]
  assert.equal(r.funding,'')
  assert.equal(r.confident,false)
  assert.doesNotMatch(JSON.stringify(r),/工商银行|信用卡|付款方/)
})

test('微信收款助手多卡分别核实相对日、时分和金额，不把下一张的付款人借给上一张',()=>{
  const x=parse('微信收款助手\n'+first+'\n'+second)
  assert.equal(x.skipped,0)
  assert.deepEqual(x.rows.map(r=>[r.merchant,r.cents,r.date,r.relativeDays,r.needsDate,r.timePrecision,r.confident]),[
    ['测试甲',1250,'2026-03-03 18:20:00',0,false,'minute',true],
    ['测试乙',605,'2026-03-02 14:53:00',1,false,'minute',true]
  ])
  const y=parse('微信收款助手\n'+first.replace('¥\n12.50','')+'\n'+second)
  assert.equal(y.skipped,1)
  assert.deepEqual(y.rows,[x.rows[1]])
})

test('支付宝只记明确的净到账，订单金额、手续费和可用余额不计为收入',()=>{
  assert.deepEqual(parse(ali).rows,[{source:'支付宝',kind:'income',merchant:'青云公司',cents:985,
    date:'2026-03-03 09:51:00',needsDate:false,timePrecision:'minute',funding:'余额',order:'ALI000001',confident:true}])
  const x=parse('支付宝\n账单详情\n交易成功\n付款人 纸船文具\n+12.30\n收款账户：余额\n交易时间 2026-03-02 18:05:33')
  assert.equal(x.rows[0].funding,'余额')
  assert.equal(x.rows[0].cents,1230)
  assert.equal(x.rows[0].confident,true)
})

test('交易成功与收款方相邻不能拼成收入，收款账户不能盖过实付金额',()=>{
  const text='支付宝\n账单详情\n交易成功\n收款方 春日书屋\n实付金额 ¥6.27\n交易时间 2026-01-05 11:33:32\n付款方式 农业银行储蓄卡\n支付宝交易号 ALI900001'
  for(const name of ['收款方','收款方名称','收款人']){
    const paid=text.replace('收款方',name)
    assert.equal(parse(paid),null)
    assert.equal(parse(paid.replace('实付金额 ','')+'\n收款账户 工商银行储蓄卡'),null)
    assert.equal(parse(paid.replace('交易成功\n','交易成功 ')),null)
  }
  for(const label of ['实付金额','实际支付','实际付款金额','支付金额','付款金额']){
    assert.equal(parse(text.replace('收款方','交易对方').replace('实付金额',label)+'\n收款账户 余额'),null)
  }
  const incoming='支付宝\n成功收款\n¥6.27\n付款人 春日书屋\n收款账户 余额\n交易时间 2026-01-05 11:33:32'
  assert.equal(parse(incoming).rows[0].confident,true)
  assert.equal(parse(incoming.replace('成功收款','收款成功').replace('¥6.27','付款金额 ¥6.27')).rows[0].kind,'income')
})

test('同一支付宝付款页走操作按钮或相册时按付款方银行记一笔支出',()=>{
  for(const name of ['schema','receipt','quick','billlist','wxdetail','wxcards','alicards','accounts','balances','bankspend','afterbalance','matching','finance','movements','capture','photos','intake']){
    require('../src/'+name+'.js')
  }
  const text='支付宝\n账单详情\n交易成功\n收款方 春日书屋\n实付金额 ¥6.27\n交易时间 2026-01-05 11:33:32\n付款方式 农业银行储蓄卡\n支付宝交易号 ALI900001'
  const fields=r=>[r.source,r.kind,r.merchant,r.cents,r.funding,r.date]
  const expected=['支付宝','expense','春日书屋',627,'农业银行储蓄卡','2026-01-05 11:33:32']
  for(const suffix of ['', '\n收款账户 工商银行储蓄卡', '\n收款账户 支付宝余额']){
    const s=text+suffix
    const result=Intake.shortcut(BookSchema.fresh(),s,now)
    assert.deepEqual([result.added,result.pending],[1,0])
    assert.deepEqual(result.book.rows.map(fields),[expected])
    assert.deepEqual(PhotoBatch.parse(s,now).rows.map(fields),[expected])
  }
})

test('支付宝收款详情的转入账户是目标账户，真实转账或转入仍需人工确认',()=>{
  const s='支付宝\n收款成功\n付款人：星月商店\n到账金额 +12.15\n转入账户 支付宝余额\n到账时间 2026-03-02 11:05'
  const row=parse(s).rows[0]
  assert.equal(row.funding,'余额')
  assert.equal(row.confident,true)
  for(const type of ['收到转账','转入'])assert.equal(parse(s+'\n交易类型 '+type).rows[0].confident,false)
  assert.equal(parse(s+'\n交易类型 本人转账'),null)
})

test('工资、利息通过本行通知或明确的入账账户识别，卡尾号与账户余额不落盘',()=>{
  const payroll=parse('【中国农业银行】您尾号0000的储蓄卡于2026年03月02日12:35收入工资人民币3,520.80元，余额人民币4,201.45元。')
  assert.deepEqual(payroll.rows,[{source:'银行',kind:'income',merchant:'工资',cents:352080,
    date:'2026-03-02 12:35:00',needsDate:false,timePrecision:'minute',funding:'农业银行储蓄卡',order:'',confident:true}])
  const bank=parse('【农业银行】您尾号0000账户3月1日08:05工资入账人民币5000元，可用余额9000元。').rows[0]
  assert.equal(bank.funding,'农业银行')
  assert.equal(bank.cents,500000)
  const interest=parse('工商银行\n动账通知\n入账时间 2026-03-03 15:22:19\n交易摘要 活期结息\n入账金额 +1.16\n入账账户 工商银行储蓄卡(0000)\n可用余额 ¥983.00')
  assert.equal(interest.rows[0].merchant,'利息')
  assert.equal(interest.rows[0].funding,'工商银行储蓄卡')
  assert.equal(interest.rows[0].cents,116)
  assert.doesNotMatch(JSON.stringify([payroll,interest]),/0000|尾号|4,201|983\.00|动账通知/)
})

test('多家银行连续通知各用本段行名和余额，状态栏的时钟不当交易时间',()=>{
  const a='农业银行\n动账通知\n2026年03月02日 11:00\n工资入账 5000.00元\n可用余额 6200.00元'
  const b='工商银行\n动账通知\n2026年03月01日 12:35\n利息入账 0.25元\n余额 125.00元'
  const x=parse(a+'\n'+b)
  assert.deepEqual(x.rows.map(r=>[r.funding,r.cents,r.confident]),[['农业银行',500000,true],['工商银行',25,true]])
  const untimed=parse('08:12\n微信支付\n收款到账 ¥3.50\n收款账户 零钱\n付款方 测试甲').rows[0]
  assert.equal(untimed.date,'2026-03-03 00:00:00')
  assert.equal(untimed.confident,false)
})

test('对方转来的款项、未知平台、无时间或仅日期的记录只供核对',()=>{
  const transfer=parse('微信支付\n收到转账\n来自：测试甲\n+¥10.50\n到账账户 零钱\n今天 15:10').rows[0]
  assert.equal(transfer.confident,false)
  assert.equal(transfer.cents,1050)
  const unknown=parse('收款成功\n对方名称 小橘商行\n+9.90\n今天 18:11').rows[0]
  assert.equal(unknown.source,'')
  assert.equal(unknown.funding,'')
  assert.equal(unknown.confident,false)
  const missing=parse('微信支付\n收款成功\n付款方\n甲同学\n¥9.90').rows[0]
  assert.equal(missing.merchant,'甲同学')
  assert.equal(missing.date,'2026-03-03 00:00:00')
  assert.equal(missing.needsDate,true)
  assert.equal(missing.timePrecision,'unknown')
  assert.equal(missing.confident,false)
  const dated=parse('支付宝\n收款成功\n+12.00\n交易时间 12月29日').rows[0]
  assert.equal(dated.date,'2025-12-29 00:00:00')
  assert.equal(dated.needsDate,false)
  assert.equal(dated.timePrecision,'day')
  assert.equal(dated.confident,false)
})

test('普通余额页、付款、普通明细和退款等非新收入交回原路由',()=>{
  for(const s of [null,'','支付宝\n余额 102.00\n可用余额 88.00','微信支付\n零钱\n¥300.00',
    '中国银行\n余额 1,000.00元\n累计工资收入 8,000元','工商银行\n我的资产\n利息收入 1.00元',
    '支付宝\n账单\n收款到账 +8.90\n昨天 10:20\n商店 -3.50\n昨天 10:10',
    '农业银行\n动账通知\n2026年3月2日 08:12 支出人民币250元\n余额100元',
    '微信支付\n支付成功\n收款方：测试甲\n￥8.30','支付宝\n收款码\n保存图片',
    '微信支付\n全部账单\n二维码收款 +8.30\n昨天 12:30\n测试书店 -9.00\n昨天 10:00',
    '支付宝\n收支明细\n工资 +3000.00\n昨天 11:20\n利息 +3.00\n今天 10:25',
    '支付宝\n退款成功\n已到账 12.00元','微信支付\n零钱充值到账通知\n+20.00',
    '余额宝转入\n收款到账 ¥40.00','银行入账通知\n本人转账\n+¥30.00',
    '提现到账 12.30元','信用卡还款到账 12.30元']) assert.equal(parse(s),null,s)
})

test('敏感验证资料、多个到账金额、失败状态、异常日期和损坏金额不生成收入',()=>{
  for(const value of ['验证码','安全码','支付密码','手机号','身份证','0000 0000 0000 0000','0000000000000000000'])
    assert.throws(()=>parse(ali+'\n'+value),/^Error: 含敏感信息，请只截取收款详情。$/)
  for(const value of ['交易失败','已撤销','未到账','处理中','冻结','待收款','¥1.30','USD 10.00'])
    assert.throws(()=>parse(receipt+'\n'+value),/请完整截取/)
  for(const value of ['0.00','¥1O.20','¥1 2.50','-2.00','¥12.345'])assert.throws(()=>parse(receipt.replace('+８．８０',value)),/请完整截取/)
  assert.throws(()=>parse(receipt.replace('3月2日','2月30日')),/请完整截取/)
})
