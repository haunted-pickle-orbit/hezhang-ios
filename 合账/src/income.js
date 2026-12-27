// 仅解析明确的收款详情或到账通知。付款方的支付方式和卡后的余额都不是到账账户。
;(() => {
  'use strict'
  const invalid = '请完整截取收款到账的金额、账户和时间。'
  const sensitive = '含敏感信息，请只截取收款详情。'
  const pad = n => String(n).padStart(2, '0')
  const day = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-')
  const relative = ['今天','昨天','前天']
  const dateExpr = /(?:(今天|昨天|前天)|(?:(20\d\d)[年./-])?(\d{1,2})[月/-](\d{1,2})日?|((?:20\d\d)\.\d{1,2}\.\d{1,2}))(?![\d.])(?:\s*(?:周|星期)[一二三四五六日天])?/
  const clockExpr = /^(?:上午|下午|中午|晚上)?\d{1,2}:\d\d(?::\d\d)?$/
  const timeLabel = /^(?:到账|收款|收钱|入账|交易|记账|发生)时间:?/
  const orderLabel = /(?:微信支付订单号|支付宝交易号|交易订单号|交易单号|收款单号|收款订单号|交易流水号|银行流水号|交易号|订单号)/
  const orderField = new RegExp('(?:^|[\\n ,;])' + orderLabel.source + '[: \\n]*([a-zA-Z0-9_-]{6,64})(?![a-zA-Z0-9_-])','g')
  const unsafe = /验证码|安全码|校验码|密码|口令|身份证|预留手机|手机号|联系电话|银行卡号|OTP|CVV|CVC/i
  const risk = /失败|未到账|未收款|未入账|待确认|待收款|待入账|待到账|处理中|到账中|已关闭|已取消|已撤销|冻结|预计到账|延迟到账|等待收款|交易异常|尚未支付|未完成/
  const notIncome = /退[款回还货]|退至|冲正|撤账|撤销入账|充值|提现|取现|还款|贷款|借款|赎回|本人转|转给自己|转入本人|同名转|自有资金|内部转账|账户互转|自己转|余额宝转[入出]|零钱通转[入出]/
  const list = /账单列表|交易列表|本月支出|本月收入|收支统计|共\d+笔|全部交易|收支明细|全部账单(?!账单详情)|支出.{0,16}收入|收入.{0,16}支出/
  // 「转入账户」是收款详情中的到账字段，单独的「转入」仍需核对交易性质。
  const transfer = /转账|转帐|转入(?!账户|帐户|账号)|汇款|汇入/
  const wages = /工资|薪资|薪酬|薪金|代发薪|奖金|津贴/
  const interest = /利息|结息/
  const bankEvent = /入账|到账|贷方发生额|代发工资|结息|收入(?:工资|奖金|利息|人民币|金额|[¥+\d])|(?:工资|薪资|奖金|利息)收入/
  const strong = /收款(?:已)?到账|收款成功|收钱成功|收钱到账|已成功收款|已收款|收款通知|二维码收款|扫码收款|收款码收款|支付宝到账|零钱到账|余额到账|到账通知|入账通知|入账成功|收到转账|转账收入|转账已收款|收款金额|实际到账|实收金额|到账金额|入账金额|已入账|已到账/
  const destination = /(?:到账|入账|收款|收钱)(?:账户名称|账户|帐户|账号|银行|方式|渠道)|转入(?:账户名称|账户|帐户|账号)|(?:已)?(?:存入|存至|计入|进入|收至|到账至|入账至|转入至)|已转入|到账到/
  const rowLabel = /(?:付款方(?!式)|付款人|汇款人|打款方|付款单位|付款账户名|对方户名|对方名称|交易对方|来自)/
  const nextField = /收款金额|收款时间|收款方式|收款账户|付款方式|支付方式|到账时间|到账账户|入账账户|转入(?:账户|帐户|账号)|交易时间|交易单号|收款单号|交易号|订单号|交易对方|付款方|付款人|查看|账单详情|收款备注|付款备注|备注|手续费|服务费|当前余额|可用余额|账户余额|[。;,¥+>›]/

  function timestamp(body, now) {
    const entries = []
    const compact = body.replace(/(今天|昨天|前天|日)(?=\d{1,2}:)/g,'$1 ')
      .replace(/(20\d\d[./-]\d\d[./-]\d\d)(?=\d\d:)/g,'$1 ')
    const dates = new RegExp('(?:' + dateExpr.source + ')(?:\\s*((?:上午|下午|中午|晚上)?\\d{1,2}:\\d\\d(?::\\d\\d)?))?', 'g')
    for (const match of compact.matchAll(dates)) {
      if (match.index && /\d/.test(compact[match.index-1])) continue
      const [,word,year,month,date,dotted,time] = match
      const offset = relative.indexOf(word)
      let d
      if (offset>=0) d=new Date(now.getFullYear(),now.getMonth(),now.getDate()-offset)
      else {
        const [y,m,n] = dotted ? dotted.split('.') : [year,month,date]
        const previous=+m*100 + +n > (now.getMonth()+1)*100 + now.getDate()
        d=new Date(y ? +y : now.getFullYear()-Number(previous),+m-1,+n)
        if (d.getMonth()+1!==+m||d.getDate()!==+n) return null
      }
      const before = compact.slice(Math.max(0,match.index-8),match.index)
      const rank = /(?:到账|入账|收款|收钱)时间:?\s*$/.test(before) ? 3 : /交易时间:?\s*$/.test(before) ? 2 : 1
      entries.push({date:day(d),offset,time,rank})
    }
    entries.sort((a,b)=>b.rank-a.rank)
    const best = entries[0]
    if (best && entries.some(x=>x.rank===best.rank&&(x.date!==best.date||x.time!==best.time))) return null
    const clocks = compact.split('\n').map(s=>s.replace(timeLabel,'').trim()).filter(s=>clockExpr.test(s))
    const time = best?.time || (clocks.length===1 ? clocks[0] : '')
    const parts = time.match(/^(上午|下午|中午|晚上)?(\d{1,2}):(\d\d)(?::(\d\d))?$/)
    const [,period,h='00',m='00',s='00'] = parts||[]
    let hour=+h
    if (hour>23||+m>59||+s>59||(period&&(!hour||hour>12))) return null
    if (period==='上午'&&hour===12) hour=0
    if (/下午|晚上|中午/.test(period)&&hour<12) hour+=12
    return {date:(best?.date||day(now))+' '+pad(hour)+':'+m+':'+s,
      needsDate:!best||(!time&&best.offset>=0),
      timePrecision:time?(parts[4]?'second':'minute'):best?'day':'unknown',
      ...(best?.offset>=0?{relativeDays:best.offset}:{})}
  }

  // 卡片只能从本段读取时间和金额。前一张末尾的详情入口不属于下一笔。
  function splitCards(body) {
    const titles = /(?:微信(?:支付)?|支付宝)?(?:收款已?到账|收款成功|收钱到账|收钱成功|已收款)|支付宝到账|收款通知|入账通知|动账通知|账户变动通知|到账通知/g
    const markers=[...body.matchAll(titles)]
    if (markers.length<2) return [body]
    const starts=[0]
    for (let i=1;i<markers.length;i++) {
      const part=body.slice(markers[i-1].index,markers[i].index)
      // 同一张卡上的「收款通知 / 收款成功」只是一组标题。
      if (!/¥|\d元|\d\.\d|查看详情|账单详情/.test(part) && markers[i][0]!==markers[i-1][0]) continue
      let start=markers[i].index
      const lead=part.match(/(?:^|\n)((?:(?:微信支付|支付宝|微信收款助手|[\u3400-\u9fff]{2,14}银行)\n)?(?:(?:今天|昨天|前天|(?:20\d\d[年./-])?\d{1,2}[月/-]\d{1,2}日?)\s*)?(?:上午|下午|晚上|中午)?\d{1,2}:\d\d(?::\d\d)?\s*)$/)||
        part.match(/(?:^|\n)((?:微信支付|支付宝|微信收款助手|【?[\u3400-\u9fff]{2,14}银行】?)\s*)$/)
      if (lead) start-=lead[1].length
      starts.push(start)
    }
    return starts.map((start,i)=>body.slice(start,starts[i+1]))
  }

  function channel(body) {
    const wx=/微信(?:支付|收款|零钱|钱包)|财付通|(?:^|\n)微信(?:\n|$)/.test(body)
    const ali=/支付宝|蚂蚁金服/.test(body)
    return wx===ali?'':wx?'微信':'支付宝'
  }
  function bankHeader(body) {
    const lines=body.split('\n').slice(0,4)
    for (const [i,raw] of lines.entries()) {
      if (/(?:付款|支付|汇款|转出|收单|服务机构|交易对方|对方)/.test(lines[i-1]||''))continue
      const title=raw.match(/^[【\[]?([\u3400-\u9fff]{2,14}银行|工行|农行|建行|招行|中行|交行|邮储)(?:【|】|\]|$|[ ,]|您|账户|动账|收入|入账|工资|利息|交易提醒)/)
      const bank=title&&Ledger.bankOf(Ledger.fundingOf(title[1]))
      if (bank) return bank
    }
    return ''
  }
  function account(body,bank) {
    const fields = new Set()
    const re=new RegExp('(?:'+destination.source+')[ :\\n]*([^\\n;,。>›]{1,60})','g')
    for (const m of body.matchAll(re)) {
      const value=m[1].split(nextField)[0].trim()
      const name=Ledger.fundingOf(value)
      if (['零钱','零钱通','余额','余额宝'].includes(name)||Ledger.bankOf(name)) fields.add(name)
    }
    if (/(?:微信零钱|零钱)到账/.test(body)) fields.add('零钱')
    if (/(?:支付宝余额|余额)到账/.test(body)) fields.add('余额')
    if (fields.size>1) return ''
    const found=[...fields][0]||''
    if (bank && found && Ledger.bankOf(found)!==bank) return ''
    const card=bank&&body.match(/(?:您(?:的)?|账户|尾号)\s*[\d*]{0,8}(?:的)?(储蓄卡|借记卡)/)?.[1]
    return found||(card&&Ledger.fundingOf(bank+card))||bank||''
  }
  function payer(body) {
    const raw=body.match(new RegExp(rowLabel.source+'[: \\n]*([^\\n]{1,90})'))?.[1]
    const name=raw?.split(nextField)[0].trim()||''
    if (!name || name.length>48 || !/[\u3400-\u9fffA-Za-z]/.test(name) ||
        /[<>@:/\\¥+]|尾号|卡号|银行|账户|银行卡|微信支付|支付宝|成功|失败|收款|通知|到账|交易|付款|收入|转账|余额|\d{4}/.test(name)) return ''
    return name
  }

  function amount(body) {
    // 只把明确的实收、入账金额作为候选。可用余额、累计收款和手续费不参与取值。
    const clean = body.replace(orderField,'\n')
      .replace(/(?:今日|本月|累计|共计|合计)(?:已)?(?:收款|收钱|收入|入账|到账)?(?:金额|总额)?\s*:?\s*(?:人民币)?[¥+]?\s*[\d,.]+元?/g,' ')
      .replace(/(?:(?:可用|账户|帐户|当前|卡内|活期|剩余)?余额(?:为)?|手续费|服务费|优惠金额|奖励|积分|返现)\s*:?\s*(?:人民币)?[+\-¥]?\s*[\d,.]+元?/g,' ')
      .replace(/(?:20\d\d[年./-])?\d{1,2}[月/-]\d{1,2}日?|20\d\d\.\d\d?\.\d\d?/g,' ')
      .replace(/\d{1,2}:\d\d(?::\d\d)?/g,' ')
    const found=[]
    if (/[¥+]\s*[\d,.]*[OoIl][\d,.]|[¥+]\s*\d+\s+\d+\.\d/.test(clean))return null
    const money=/(?:人民币|[¥+-])?[ \t]*[¥+-]?[ \t]*(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,9})(?:\.\d{1,2})?[ \t]*元?/g
    for (const m of clean.matchAll(money)) {
      const raw=m[0].trim(),pos=m.index
      const before=clean.slice(Math.max(0,pos-24),pos)
      const after=clean.slice(pos+m[0].length)
      if (/[\d.]$|\d,$/.test(before)||/^[\d.]|^,\d/.test(after)) continue
      const net=/(?:实际到账|实际入账|实收|实到账)(?:金额)?[:\s]*$/.test(before)
      const gross=/(?:交易|订单|收款|付款)金额[:\s]*$/.test(before)
      const labeled=/(?:收款|收钱|收入|贷记|到账|入账|工资|薪资|利息|结息|金额|收款成功|已收款|转账)[:\s]*$/.test(before)
      const alone=/^\d+\.\d\d$/.test(raw)&&/(?:^|\n)\s*$/.test(before)&&/^(?:\n|$)/.test(after)
      if (!/[¥+元-]|人民币/.test(raw)&&!alone&&!((net||gross||labeled)&&(/\./.test(raw)||/金额[:\s]*$/.test(before)))) continue
      if (raw.includes('-')) return null
      const match=raw.replace(/人民币|[¥+元,\s]/g,'').match(/^(\d+)(?:\.(\d\d?))?$/)
      if (!match) return null
      const cents=+match[1]*100 + +(match[2]||'').padEnd(2,'0')
      if (!Number.isSafeInteger(cents)||cents<=0) return null
      found.push({cents,net,gross})
    }
    if (found.length===1) return found[0].cents
    if (found.length===2 && found.some(r=>r.gross)&&found.some(r=>r.net)) {
      const net=found.find(r=>r.net).cents
      if (net<=found.find(r=>r.gross).cents) return net
    }
    return null
  }

  function parse(text,now=new Date()) {
    if (typeof text!=='string'||!text.trim()) return null
    if (text.length>40000) throw Error(invalid)
    const body=text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/\r\n?/g,'\n')
      .replace(/[−–—﹣]/g,'-').replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g,'$1')
      .replace(/(\d)[ \t]*[:∶][ \t]*(?=\d\d)/g,'$1:').replace(/(\d)[ \t]*[。\.][ \t]*(?=\d)/g,'$1.')
      .replace(/(\d)[ \t]*([年月日])[ \t]*/g,'$1$2').replace(/(¥|\+)\s*(?=\d)/g,'$1')
      .split('\n').map(x=>x.trim()).filter(Boolean).join('\n')
      .replace(/^\d{1,2}:\d\d(?:\s*(?:[345]G|LTE|Wi-Fi))?\n(?=微信|支付宝|【?[\u3400-\u9fff]{2,14}银行)/i,'')
    const compact=body.replace(/\s/g,'')
    if (list.test(compact)||notIncome.test(compact)||/累计(?:工资|利息)|预计收益|收入统计|本人账户转|转至本人|余额互转/.test(compact)||
        /^(?:(?:微信支付|微信|支付宝)?账单|(?:20\d\d年)?\d{1,2}月(?:\s*[∨▾▼])?)$/m.test(body)||
        /总资产|我的资产|账户总览|资产明细/.test(compact)) return null
    const platform=channel(body),bank=bankHeader(body)
    const bankNotice=!platform && bankEvent.test(compact) && (bank || /银行|借记卡|储蓄卡|尾号/.test(compact)) &&
      /通知|提醒|详情|账户变动|入账|到账|代发|结息|\d{1,2}:\d\d/.test(compact)
    // “交易成功 / 收款方”可能相邻，不能拼出“成功收款”。付款页也可能列出商家的收款账户。
    const paid=/(?:(?:实付|实际付款|实际支付)(?:金额)?|付款金额|支付金额):?(?:人民币)?[¥-]?\d/.test(compact)
    if (paid&&!/实收金额|实际到账|到账金额|入账金额|收款成功|收钱成功|收款到账/.test(compact)) return null
    const received=strong.test(compact)||/^(?:微信支付|支付宝)?成功收款(?!方|人|账|帐|银行)/m.test(body)||
      /支付宝收钱(?:通知|成功|到账|[¥+\d])|(?:工资|奖金|利息|薪资)(?:到账|入账)/.test(compact)||
      /(?:交易成功|收入详情)/.test(compact) && !/收款方(?!式)|收款人/.test(compact) &&
      /(?:到账|入账|收款)账户|付款方(?!式)|付款人/.test(compact) && /[+¥]/.test(compact)
    if (!received&&!bankNotice) return null
    if (/支付成功|付款成功|扣款成功|支付给|付款给|支出|消费人民币|已支付|转出|取款|借方发生额/.test(compact)) return null
    if (unsafe.test(compact)||/(?:^|\D)(?:\d[ -]*){11,}(?!\d)/.test(body.replace(orderField,'\n'))) throw Error(sensitive)
    if (risk.test(compact)||/[$€£₩]|美元|港币|外币|日元|USD|JPY|HKD|EUR/i.test(compact)) throw Error(invalid)
    const rows=[]
    let skipped=0
    for (const card of splitCards(body)) {
      const cents=amount(card),stamp=timestamp(card,now)
      if (!cents||!stamp) { skipped++;continue }
      const orders=[...card.matchAll(orderField)].map(m=>m[1]).filter(s=>/\d/.test(s)&&!/^0+$|^1[3-9]\d{9}$/.test(s))
      if (orders.length>1) { skipped++;continue }
      const order=orders[0]||''
      const accountBank=bankNotice?bankHeader(card)||bank:''
      const funding=account(card,accountBank)
      const source=channel(card)||platform||(bankNotice?'银行':'')
      const name=payer(card)
      const summary=wages.test(card)?'工资':interest.test(card)?'利息':transfer.test(card)?'转账收入':
        /扫码收款|二维码收款|收款码/.test(card)?'二维码收款':''
      const merchant=name||summary||(source||'')+'收款'
      const certain=source&&funding&&(name||summary||order)&&!transfer.test(card)&&!stamp.needsDate&&
        ['second','minute'].includes(stamp.timePrecision)&&stamp.date.slice(0,10)<=day(now)&&
        !(source==='支付宝'&&/^零钱/.test(funding)||source==='微信'&&/^余额/.test(funding))&&
        /到账|成功|已收款|已入账|收入|入账|结息/.test(card)
      rows.push({source,kind:'income',merchant,cents,...stamp,funding,order,confident:!!certain})
    }
    if (!rows.length) throw Error(invalid)
    const sources=new Set(rows.map(r=>r.source))
    return {type:'list',incomeCards:true,source:sources.size===1?rows[0].source:'',rows,skipped}
  }
  globalThis.IncomeCapture=Object.freeze({parse})
})()
