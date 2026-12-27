// 只把本人资金账户之间的交易归为流转。外部转账、话费充值等不因几个字改成中性交易。
;(()=>{
  'use strict'
  const amount=s=>{
    if(!s)return 0
    const parts=s.replace(/,/g,'').split('.')
    const cents=Number(parts[0])*100+Number((parts[1]||'').padEnd(2,'0'))
    return Number.isSafeInteger(cents)&&cents>=0?cents:0
  }
  function identify(text,from,to){
    const s=text.replace(/[\s·:：-]/g,'')
    if(/(?:手机|话费|交通卡|校园卡|游戏|话费卡|会员|油卡)充值|信用卡还款|花呗还款/.test(s))return null
    const t=Accounts.cashKey(Ledger.fundingOf(from)||from)
    const u=Accounts.cashKey(Ledger.fundingOf(to)||to)
    const recharge=/(?:微信)?零钱充值|(?:支付宝)?余额充值|充值(?:到|至)?(?:微信)?零钱|充值(?:到|至)?(?:支付宝)?余额|充值成功/.test(s)
    const withdraw=/提现/.test(s)
    if(/收款人|对方账户|对方开户行|转给他人|给他人转账|转账给|向他人/.test(s))return null
    const own=/(?:本人|同名|自己).{0,6}(?:转账|互转)|转(?:至|到|入)(?:本人|自己|同名)|内部转账|(?:银行卡|账户)互转/.test(s)
    const wealth=/(零钱通|余额宝)(?:自动)?(转入|转出)|(?:转入|转出)(零钱通|余额宝)/.exec(s)
    if(!recharge&&!withdraw&&!own&&!wealth&&!(t&&u&&/转出账户/.test(s)&&/转入账户/.test(s)))return null
    let fromAccount=t,toAccount=u
    if(wealth){
      const wallet=Ledger.fundingOf(wealth[1]||wealth[3])
      if(/转入/.test(wealth[0]))toAccount||=wallet
      else fromAccount||=wallet
    }
    if(recharge)toAccount||=/零钱充值|充值(?:至|到)?(?:微信)?零钱/.test(s)?'零钱':/余额充值|充值(?:至|到)?(?:支付宝)?余额/.test(s)?'余额':''
    if(withdraw)fromAccount||=/零钱提现/.test(s)?'零钱':/余额提现/.test(s)?'余额':''
    const type=withdraw?'withdrawal':recharge?'recharge':'transfer'
    return {type,kind:'neutral',fromAccount,toAccount,funding:fromAccount}
  }
  function parse(text,now){
    const s=text.normalize('NFKC').replace(/[ \t\r]/g,'').replace(/帐/g,'账')
    if(/失败|待处理|处理中|已取消|已撤销|未成功|退款|退回|对方账户|对方开户行|收款人|外币|港币|美元|[€$£]/.test(s))return null
    const field=re=>{
      const data=[...s.matchAll(new RegExp('^(?:'+re+')[:]?\\n?([^\\n]+)$','gm'))].map(m=>m[1])
      return [...new Set(data)].length===1?data[0]:''
    }
    const from=field('从|付款方式|支付方式|扣款账户|转出账户|转出银行卡|付款账户|提现账户|资金来源|充值方式|转出方|转出')
    const to=field('至|转入账户|转入银行卡|到账账户|到账银行卡|提现至|提现到|充值至|充值到|转入方|转入|收款账户')
    const flow=identify(s,from,to)
    if(!flow)return null
    const numbers=[...s.matchAll(/^(?:转账金额|转入金额|转出金额|提现金额|充值金额|交易金额|金额):?\n?[¥+-]*([\d,]+(?:\.\d\d?)?)元?$/gm)]
    const standalone=[...s.matchAll(/^[¥+-]+([\d,]+(?:\.\d\d?)?)元?$/gm)]
    if(numbers.length>1||(!numbers.length&&standalone.length!==1))return null
    const cents=amount((numbers[0]||standalone[0])[1])
    if(!cents)return null
    const fee=s.match(/^(?:手续费|服务费|提现手续费):?\n?¥?([\d,]+(?:\.\d\d?)?)元?$/m)
    const dt=s.match(/(?:^|时间:?[\n]?)(20\d\d)[年./-](\d\d?)[月./-](\d\d?)日?(\d\d?):(\d\d)(?::(\d\d))?$/m)
    const date=dt?[dt[1],dt[2].padStart(2,'0'),dt[3].padStart(2,'0')].join('-')+' '+dt[4].padStart(2,'0')+':'+dt[5]+':'+(dt[6]||'00'):Accounts.stamp(now).slice(0,10)+' 00:00:00'
    const source=/^微信(?:支付)?$|微信零钱/m.test(s)?'微信':/^支付宝(?:账单|支付)?$|支付宝余额/m.test(s)?'支付宝':
      /^(?:中国)?[\u3400-\u9fff]{2,8}银行|本人银行卡|银行卡互转/m.test(s)?'银行':''
    const order=field('交易单号|交易订单号|转账单号|交易号|订单号')
    const merchant=({transfer:'内部转账',withdrawal:'提现',recharge:'充值'})[flow.type]
    const paid=/成功|已到账|已完成/.test(s)&&!/待到账|预计|暂未|未完成|将到账/.test(s)
    const feeCents=amount(fee?.[1])
    const net=amount(s.match(/^(?:实际到账|到账金额|实际到账金额):?¥?([\d,]+(?:\.\d\d?)?)元?$/m)?.[1])
    const included=feeCents&&net&&net+feeCents===cents
    const conflict=!!(net&&net!==cents&&!included||/手续费|服务费/.test(s)&&!fee&&!/免手续费|免服务费/.test(s))
    if(!BookSchema.validDate(date))return null
    return {...flow,date,merchant,source,cents:included?net:cents,feeCents,needsDate:!dt,
      timePrecision:!dt?'unknown':dt[6]?'second':'minute',order:/^[\w-]{6,64}$/.test(order)?order:'',
      confident:!!(paid&&dt&&!conflict&&flow.fromAccount&&flow.toAccount&&flow.fromAccount!==flow.toAccount),
      reason:conflict?'请核对手续费和实际到账金额':!paid?'请确认转账已完成':''}
  }
  globalThis.Movements={parse,identify}
})()
