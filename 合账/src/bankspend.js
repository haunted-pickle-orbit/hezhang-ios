// 银行消费提醒。银行只来自页面标题或短信签名，支付详情里的收单行不代表付款账户。
;(() => {
  'use strict'
  const pad=n=>String(n).padStart(2,'0')
  const dateOf=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
  const event=/动账(?:通知|提醒)|(?:账户|帐户|余额|资金)(?:变动|变更)(?:通知|提醒)|(?:消费|交易|扣款|支出)(?:详情|通知|提醒)|借方发生额/
  const expense=/支出|消费|扣款|借方发生额|支付(?:人民币|¥|\d)|交易金额:?(?:人民币|¥)?-/
  const sms=/您(?:的)?(?:尾号|账户|帐户|卡号|储蓄卡|借记卡|\d{4}卡)|尾号[:为]?\d{4}(?:的)?(?:账户|卡|储蓄卡|借记卡)/
  const skip=/还款|转[账帐入出]|汇款|汇出|提现|取现|取款|存款|存入|贷款|借款|充值|理财|赎回|退款|退回|冲正|撤销|返还|收入|收款成功|到账通知|贷方发生额|结息|工资|信用卡|贷记卡|分期|手续费扣款|代还|失败|未成功|不成功|未支付|未扣款|待支付|待扣款|处理中|待确认|取消|关闭|冻结|预授权|待入账|异常|未完成|外币|境外|美元|日元|港币|欧元|USD|HKD|JPY|EUR|[$€£]/i
  const other=/收单机构|收单银行|清算机构|支付服务机构|付款方式|支付方式|微信支付订单|支付宝交易号|账单详情|支付详情|付款详情|交易单号|账单列表|收支明细|全部交易|本月支出|支出统计|交易列表|全部账单/
  const bankTitle=/^(?:中国)?[\u3400-\u9fff]{1,10}银行|^(?:农行|工行|中行|建行|交行|招行|ABC|ICBC|CCB|BOC|CMB)/i
  function issuer(body) {
    const banks=new Set()
    const add=name=>{
      const bank=Ledger.bankOf(Ledger.fundingOf(name))
      if(bank)banks.add(bank)
    }
    for(const m of body.matchAll(/【([^【】\n]{2,16})】/g))add(m[1])
    const first=body.split('\n',1)[0].replace(/\s/g,'')
    const title=first.match(bankTitle)?.[0]
    if(title){
      const tail=first.slice(title.length)
      if(!tail||/^(?:手机银行|掌上银行|动账|账户变动|余额变动|交易|支出|消费|扣款|您|[:·-])/.test(tail))add(title)
    }
    return banks.size===1?[...banks][0]:''
  }
  function stamp(s,now){
    const pattern=/(?:^|[^\d])(?:(今天|昨天|前天)|(?:(20\d\d)[年./-])?(\d\d?)[月/-](\d\d?)日?|((?:20\d\d)\.\d\d?\.\d\d?))(?:[ T\n]*(\d\d?):(\d\d)(?::(\d\d))?)?(?![\d.])/g
    const dates=[...s.matchAll(pattern)]
    if(dates.length>1)return null
    let [,relative,y,m,d,dotted,h,mi,sec]=dates[0]||[]
    if(dotted)[y,m,d]=dotted.split('.')
    let dt=now
    const offset=['今天','昨天','前天'].indexOf(relative)
    if(offset>=0)dt=new Date(now.getFullYear(),now.getMonth(),now.getDate()-offset)
    else if(m){
      const previous=+m*100 + +d>(now.getMonth()+1)*100+now.getDate()
      dt=new Date(y?+y:now.getFullYear()-Number(previous),+m-1,+d)
      if(dt.getMonth()+1!==+m||dt.getDate()!==+d)return null
    }
    if(+h>23||+mi>59||+sec>59)return null
    return {date:dateOf(dt)+' '+pad(h||0)+':'+(mi||'00')+':'+(sec||'00'),
      timePrecision:h?(sec?'second':'minute'):dates.length?'day':'unknown',needsDate:!dates.length||!!relative&&!h,
      ...(offset>=0?{relativeDays:offset}:{})}
  }
  function merchant(s){
    const labeled=/(?:交易对方|对方户名|对方名称|商户(?:名称|全称|简称)?|商家名称|收款方(?:名称)?|消费地点)[:\s]*([^\n,;。]{1,70})/
    const location=/在([^,;。\n]{2,48}?)(?:刷卡|POS|快捷)?(?:消费|扣款|支付)/
    const memo=/(?:消费|扣款|支付)\(([^()]{2,48})\)/
    const name=(s.match(labeled)?.[1]||s.match(location)?.[1]||s.match(memo)?.[1]||'')
      .split(/交易(?:时间|金额|日期)|消费金额|扣款金额|入账时间|账户余额|可用余额|余额|手续费|交易摘要|交易类型|查看详情|【|[¥<>]/)[0]
      .replace(/^(?:财付通|微信支付|支付宝|微信)[-·:*]+/,'').trim()
    if(name.length<2||name.length>48||!/[\u3400-\u9fffA-Za-z]/.test(name)||
        /尾号|卡号|银行卡|银行|账户|电话|手机|账号|密码|通知|交易时间|[¥@:*]|(?:\d[\s-]*){4}/.test(name)||
        /^(?:消费|支付|微信|微信支付|支付宝|财付通|快捷支付|网联|银联|未知|商户|特约商户|POS消费|扫码付款)$/.test(name))return ''
    return name
  }
  function amount(s){
    // 余额、优惠和手续费不是本次扣款额。一次只接受一个带方向或币种的候选。
    const body=s.replace(/(?:余额(?:为)?|手续费|红包(?:抵扣|优惠|立减|减免)|优惠(?:金额)?|原价|累计消费|剩余额度)(?:\((?:人民币|元|CNY)\))?[:\s]*(?:人民币|CNY|RMB)?[-¥\s]*[\d,.]+元?/gi,' ')
      .replace(/(?:消费|扣款|支付)\([^()\n]{1,48}\)/g,'消费')
    const token=/(?:借方发生额|(?:消费|支出|扣款|支付|交易)(?:成功)?(?:金额)?(?:\((?:人民币|元)\))?|金额)?[:\s]*[-]?[\s]*(?:人民币|CNY|RMB|¥)\s*[-]?\s*[\d,]+(?:\.\d+)?元?|(?:借方发生额|消费金额|支出金额|扣款金额|交易金额|支付金额|金额|支出|消费|扣款|支付)[:\s]*-?[\d,]+(?:\.\d+)?元?|-\s*\d+\.\d{1,2}(?:元)?/gi
    const candidates=[...body.matchAll(token)]
    if(candidates.length!==1)return null
    const part=candidates[0],raw=part[0]
    if(!/[¥元]|人民币|CNY|RMB|金额|发生额|\.\d/i.test(raw)||/^(?:[.\dOoIl年月日:时分笔]|[-/]\d)/.test(body.slice(part.index+raw.length)))return null
    if(/余额(?!变动|变更)|手续费|优惠|原价|累计|额度/.test(body.slice(Math.max(0,part.index-12),part.index)))return null
    const n=raw.match(/([\d,]+)(?:\.(\d+))?元?$/)
    if(!n||!/^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,3})$/.test(n[1])||n[2]?.length>2)return null
    const cents=Number(n[1].replace(/,/g,''))*100+Number((n[2]||'').padEnd(2,'0'))
    return cents>0&&Number.isSafeInteger(cents)?cents:null
  }
  function parse(text,now=new Date()){
    if(typeof text!=='string'||!text.trim()||text.length>40000)return null
    const body=Ledger.cleanPromos(text).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/\r\n?/g,'\n')
      .replace(/[−–—﹣]/g,'-').replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g,'$1')
      .replace(/(\d)[ \t]*[:∶][ \t]*(?=\d\d)/g,'$1:').replace(/(\d)[ \t]*时[ \t]*(\d\d)分/g,'$1:$2')
      .split('\n').map(x=>x.trim()).filter(Boolean).join('\n').replace(/^\d\d?:\d\d(?:\s*(?:4G|5G|LTE))?\n/,'')
    const compact=body.replace(/\s/g,'')
    if(other.test(compact)||skip.test(compact)||Ledger.giftTransaction(body)||/额度|消费券|积分兑换|预约扣款|即将扣款|扣款计划|代扣提醒|尚未|预计|拟消费|消费预算/.test(compact)||/^(?:合账来源[:：])?(?:微信|支付宝)/.test(body))return null
    const bank=issuer(body)
    if(!bank||(!event.test(compact)&&!sms.test(compact)))return null
    if(!expense.test(compact))return null
    if(/验证码|校验码|安全码|口令|密码|手机号|联系电话|身份证|OTP|CVC|CVV/i.test(compact)||
        /\d{11,}/.test(body.replace(/20\d\d[年./-]\d\d?[月./-]\d\d?日?\s*\d\d?:\d\d(?::\d\d)?/g,'').replace(/[ \t-]/g,'')))
      throw Error('含敏感信息，请只截取银行消费通知。')
    const cards=body.split(/\n(?=(?:【[^】]+】)?(?:动账通知|账户变动通知|消费提醒|消费通知|您(?:的)?尾号))/)
    const rows=[]
    let skipped=0
    for(const card of cards){
      const c=card.replace(/\s/g,'')
      if(!expense.test(c))continue
      if(/\+\s*(?:¥|人民币)?\s*\d/.test(card)){skipped++;continue}
      const cents=amount(card),when=stamp(card,now)
      if(!cents||!when){skipped++;continue}
      const name=merchant(card)
      if(Ledger.giftTransaction(name)){skipped++;continue}
      const funding=bank+(/借记卡|储蓄卡|灵通卡/.test(c)?'储蓄卡':'')
      const confident=!!name&&!when.needsDate&&['minute','second'].includes(when.timePrecision)&&
        when.date<=dateOf(now)+' '+pad(now.getHours())+':'+pad(now.getMinutes())+':'+pad(now.getSeconds())
      rows.push({kind:'expense',source:'银行',merchant:name,cents,...when,funding,order:'',confident})
    }
    return rows.length?{type:'list',bankCards:true,source:'银行',rows,skipped}:null
  }
  globalThis.BankSpend=Object.freeze({parse})
})()
