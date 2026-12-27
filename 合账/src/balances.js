// 余额是账户快照，不是流水。只返回可核对的金额和标准账户名，不写账、不保留原文。
;(() => {
  'use strict'
  const pad = n => String(n).padStart(2,'0')
  function snapshotTime(lines, now) {
    // 状态栏时钟、上次登录时间、收益日期均不代表余额更新时间。
    for (let i=0; i<lines.length; i++) {
      const label = lines[i].match(/^(?:数据|余额|账户)?(?:更新(?:时间|于)?|查询时间|截至(?:时间)?|截止(?:时间)?)[:]?/)
      if (!label) continue
      const raw = lines[i].slice(label[0].length) || lines[i+1] || ''
      const m = raw.match(/^(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?T?(\d{1,2}):(\d\d)(?::(\d\d))?$/)
      if (!m) continue
      const [,y,mo,d,h,mi,s='00'] = m
      const date = new Date(Date.UTC(+y,+mo-1,+d,+h,+mi,+s))
      if (!+mo || +mo>12 || +d!==date.getUTCDate() || +h>23 || +mi>59 || +s>59) continue
      return {date:date.toISOString().slice(0,19).replace('T',' '),timePrecision:m[6]?'second':'minute'}
    }
    return {date:[now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-')+' '+
      [now.getHours(),now.getMinutes(),now.getSeconds()].map(pad).join(':'),timePrecision:'estimated'}
  }

  const unit = /^(?:\((?:元|人民币|人民币元|CNY|RMB|¥)\)|人民币(?:元)?|CNY|RMB|¥)[:]?/i
  function money(text, labeled) {
    const m = text.match(/^(?:人民币|CNY|RMB)?¥?(\d{1,3}(?:,\d{3}){1,3}|\d{1,12})(?:\.(\d{1,2}))?(?:元|人民币|CNY|RMB)?$/i)
    if (!m || (!labeled && !m[2] && !/[¥元]|人民币|RMB|CNY/i.test(text))) return null
    const cents = Number(m[1].replace(/,/g,''))*100 + Number((m[2]||'').padEnd(2,'0'))
    return Number.isSafeInteger(cents) && cents<=999999999999 ? cents : null
  }

  // OCR 有时把固定标题和金额小数部分切成多行。只拼已知词、标点和单位，绝不把相邻两串数字连成金额。
  const splitWords = new RegExp([
    '零钱通','零钱','余额宝','余额','支付宝','工商银行','农业银行','金穗借记卡','工银灵通卡',
    '牡丹灵通卡','借记卡','储蓄卡','人民币','可用','账户','活期','总金额','持有金额','昨日收益'
  ].map(word=>word.split('').join('\\n?')).join('|'),'g')
  function ocrLines(normalized) {
    const packed=normalized.split(/\n+/).map(v=>v.replace(/(20\d\d[年./-]\d\d?[月./-]\d\d?日?)\s+(?=\d\d?:)/,'$1T')
      .replace(/[\s👁\ufe0f]/gu,'').replace(/^[<‹〈《]+|[>›»〉》→]+$/g,'')).filter(Boolean).join('\n')
    return packed.replace(splitWords,v=>v.replace(/\n/g,''))
      .replace(/^(中国)\n(?=(?:农业|工商)银行)/gm,'$1')
      .replace(/^((?:人民币)?(?:账户|帐户|可用|活期|当前|活期存款|可用资金|银行卡|存款))\n(?=余额)/gm,'$1')
      .replace(/(\d)\n(?=\.\d{1,2}(?:元)?$)/gm,'$1')
      .replace(/(\d[.,])\n(?=\d)/g,'$1')
      .replace(/(\d)\n(?=,\d{3}(?:[.,]|元?$))/gm,'$1')
      .replace(/(\d)\n元$/gm,'$1元')
      .split('\n')
  }

  // 先识别交易页。付款详情中的“剩余余额”和动账通知不能抢占已有识别流程。
  const transaction = /支付成功|已支付|付款成功|交易成功|扣款成功|收款成功|转账成功|充值成功|提现成功|到账通知|动账|账户变动|余额变动|收支通知|交易通知|消费通知|付款通知|交易提醒|短信通知|快捷支付|交易详情|账单详情|支付详情|账单列表|全部账单|全部交易|交易记录|交易时间|支付时间|付款时间|交易单号|交易对方|付款方式|支付方式|收款方|付款金额|实付|收款金额|退款成功|支付失败|付款失败|交易失败|待付款|已到账|收到转账|向.+付款|使用[^\n]{1,30}(?:支付|付款)|(?:支出|收入|转入|转出|消费|扣款|存入|入账|取款|到账|支付|付款|收款|退款)(?:金额|人民币)?[:¥]?\d+(?:[.,]\d+)?元?/
  const forbidden = /信用卡|贷记卡|贷记账户|还款|授信|花呗|借呗|白条|贷款|信贷|额度|负债|应还|欠款|分期|透支|外币|美元|港币|港元|欧元|日元|英镑|USD|HKD|EUR|GBP|JPY|[$€£]/i
  const excluded = /总资产|资产总额|资产合计|总余额|合计|总计|总市值|总负债|收益|利息|年化|利率|积分|优惠|原价|优惠券|红包|手续费|限额|冻结|理财产品|基金市值|累计|笔数|已用|剩余次数/
  const balance = /^(?:人民币)?(?:活期(?:存款)?|银行卡|储蓄卡|借记卡)?(?:账户|帐户|卡内|卡片|当前|存款|账面|可用|可取|可支取|账户可用|帐户可用|实时|可使用|可用资金)?余额/
  const debit = /(?:储蓄卡|借记卡|工银灵通卡|牡丹灵通卡|金穗借记卡)/
  const promo = /红包|立减|领券|领钱|可领|领取|去领|福利|满减|优惠|专享|活动价|首充|开通送|新客|新人|奖励|彩金|抽奖|消费券|代金券|体验金|最高可得|限时|广告/
  const nav = /^(?:明细|零钱明细|余额明细|零钱通明细|余额宝明细|查看明细|收支明细)$/
  const cashDeposit = /^(?:人民币活期(?:存款)?|活期(?:存款)?(?:人民币)?)(?=[:(¥\d]|$)/
  // 没有标签的两串金额可能是 OCR 按列读出的两个账户，也可能丢失了小数点，不能只取前半截。
  const ambiguousTail = s => money(s,true)!=null || /^[.,]\d/.test(s) ||
    /^(?:新人|新人专享|现金|专享|福利|开通|支付|消费)?(?:红包|代金券|消费券|体验金|立减金)$/.test(s)
  function issuer(s) {
    if (/^金穗借记卡/.test(s)) return {bank:'农业银行',rest:s}
    if (/^(?:工银|牡丹)灵通卡/.test(s)) return {bank:'工商银行',rest:s}
    const cleaned = s.replace(/^(?:ABC|ICBC)(?=中国)/i,'')
    const first = cleaned.match(/^([\u3400-\u9fff]{1,12}?银行(?:股份有限公司)?|(?:中国)?[农工建招中交]行|邮储|ABC|ICBC|CCB|BOC|CMB|PSBC)/i)
    if (!first) return null
    const bank = Ledger.bankOf(Ledger.fundingOf(first[1]))
    return {bank,rest:cleaned.slice(first[0].length).replace(/^(?:掌上银行|手机银行|网上银行|ABC|ICBC)/i,'')}
  }

  function parse(text,now=new Date(),allowUnknown=false) {
    if (typeof text!=='string'||!text.trim()||text.length>40000) return null
    const normalized = text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
      .replace(/\r\n?/g,'\n').replace(/零[ \t]*钱(?:[ \t]*通)?|余[ \t]*额[ \t]*宝/g,m=>m.replace(/\s/g,''))
      .replace(/[\t ]+(?=(?:微信)?零钱通?|支付宝余额|余额宝|(?:中国)?(?:工商|农业|建设|招商|交通)银行|(?:昨日|累计)收益|(?:信用卡|贷款|花呗|借呗|可用额度))/g,'\n')
      .replace(/([\d元])[\t ]+(?=(?:账户|可用)?余额|(?:储蓄卡|借记卡)[(])/g,'$1\n')
    const lines = ocrLines(normalized)
    const body = lines.join('\n'), compact = lines.join('')
    if (!/零钱|余额|储蓄卡|借记卡|灵通卡/.test(compact)) return null
    if (transaction.test(compact) ||
        /交易后余额|交易摘要|交易金额|订单号|商户单号|消费详情|扣款账户|扣款方式|到账金额|入账金额|收钱成功|收款到账|已扣款|已付款|已收款|已转账|资金变动|退款到账|申请退款|退款详情|退回方式|退款去向|收单机构|收单银行|支付凭证|余额变更|收支记录|本月支出|本月收入|提现金额|充值金额|支付给|转账详情|转账金额/.test(compact) ||
        /^(?:收入|支出|付款|退款|收款通知|支付通知|资金变动通知|银行通知|余额通知|账单明细)(?:[:\n]|$)/m.test(body) ||
        /^(?:交易明细|收支明细)(?:[:\n]|$)/.test(body) ||
        lines.some((line,i)=>/(?:^|[^\d])(?:[+−-]¥?|¥[+−-])\d+[.,]\d{1,2}(?:元)?$/.test(line) &&
          !excluded.test(line) && !excluded.test(lines[i-1]||''))) return null
    const privacy = compact.replace(/20\d\d[年./-]\d\d?[月./-]\d\d?日?\d\d?:\d\d(?::\d\d)?/g,'')
    if (/验证码|校验码|动态口令|支付密码|登录密码|取款密码|安全码|身份证|密码验证|OTP|CVV|CVC|[\w.+-]+@[\w.-]+\.\w+/i.test(privacy) ||
        /\d{11,}/.test(privacy.replace(/[-‐‑–—]/g,''))) {
      throw Error('发现敏感信息。请遮住完整号码和验证信息，只保留账户类型及余额。')
    }
    // 余额宝广告或“转入余额宝”按钮本身不能把一张未知账户的截图认作支付宝余额。
    const ali = lines.some(s=>!promo.test(s)&&/^(?:支付宝(?:账户|我的|钱包|余额|$)|(?:我的)?余额宝(?=余额|总金额|金额|可用|人民币|[(:¥\d*#]|$))/.test(s))
    const controls = /充值/.test(compact)&&/提现/.test(compact)
    const time = snapshotTime(lines,now), items=[]
    let account=null, bank='', pageBank='', blocked=false, skipped=0, identified=false
    function finish() {
      if (account?.seen) {
        if (account.amount==null||account.ambiguous) skipped++
        else items.push({funding:account.funding,cents:account.amount,...time})
      }
      account=null
    }
    function start(funding,isBank) {
      finish()
      account={funding,isBank,seen:false,rank:0,amount:null,ambiguous:false,expect:0}
    }
    function accept(s,rank,i) {
      account.seen=identified=true
      const valued = unit.test(s)
      s=s.replace(unit,'')
      if (!s) { account.expect=rank; return }
      const cents=money(s,valued||rank>1)
      if (cents===null||rank<account.rank) return
      const unclear=ambiguousTail(lines[i+1]||'')
      if (rank===account.rank && account.amount!==cents) account.ambiguous=true
      if (rank>account.rank) {
        account.rank=rank
        account.amount=cents
        account.ambiguous=false
      }
      if (unclear) account.ambiguous=true
    }
    for (let i=0;i<lines.length;i++) {
      const line=lines[i]
      const pending=account?.expect||0
      if (account) account.expect=0
      if (forbidden.test(line)||promo.test(line)) { finish(); bank=''; blocked=true; continue }
      if (excluded.test(line)) continue
      if (nav.test(line)||controls&&/^(?:充值|提现|充值提现|提现充值)$/.test(line)) {
        // 标题栏中独立的“明细”可夹在账户名和金额之间。只有具体的明细入口、充值和提现同时出现时才推断零钱页。
        if (!account&&controls&&!bank&&!blocked&&(line==='零钱明细'&&!ali||line==='余额明细'&&ali)) {
          start(ali?'余额':'零钱',false)
          accept('',3,i)
        } else if (pending) account.expect=pending
        continue
      }
      // 仅留下遮挡标记，绝不将卡号或尾号用作账户名称。
      let s=line.replace(/(?:银行卡号|卡号|账号|账户)?[:]?[\d]{0,8}[*xX•·●]{2,}\d{0,6}/g,'#')
        .replace(/(?:尾号(?:为)?|末四位|后四位):?\d{4}|\(\d{4}\)/g,'#')
        .replace(/\(#\)/g,'#')
      const wallet=s.match(/^(?:微信支付|微信钱包|微信|支付宝|我的)?(零钱通|零钱|余额宝)(?=余额|总金额|持有金额|金额|可用|人民币|[(:¥\d*#]|$)/)
      const subBalance=account?.funding==='余额宝'&&(/^(?:账户|可用)余额/.test(s)||account.amount==null&&s.startsWith('余额'))
      const alipay=ali&&((!bank&&!blocked)||s.startsWith('支付宝'))&&!subBalance&&
        /^(?:支付宝|我的)?(?:账户|可用)?余额(?=人民币|[(:¥\d*#]|$)/.test(s)
      if (wallet||alipay) {
        const name=wallet?wallet[1]:'余额'
        if (account?.funding!==name) start(name,false)
        bank=pageBank=''
        blocked=false
        s=s.slice(wallet?wallet[0].length:s.indexOf('余额')+2).replace(/^:/,'')
        s=s.replace(/^(?:总金额|持有金额|金额|可用余额|余额|可用金额)[:]?/,'')
        accept(s,3,i)
        continue
      }
      const head=issuer(s)
      if (head) {
        finish()
        bank=pageBank=head.bank
        if (!bank) continue
        s=head.rest
        start(bank,true)
      }
      const card=debit.test(s), masked=s.includes('#')&&!/余额.*#/.test(s)
      if (card&&!bank) bank=pageBank
      if (bank&&(card||masked)) {
        if (!account||account.amount!=null||(masked&&account.masked)) start(bank,true)
        if (card) account.funding=bank+'储蓄卡'
        if (masked) account.masked=true
        s=s.replace(debit,'').replace(/#|\([IⅠⅡⅢ一二三]+类(?:户|账户|卡)?\)/g,'').replace(/^[:·-]/,'')
      }
      if (!account) continue
      const label=s.match(balance)||(account.isBank
        ? (account.masked||account.funding.endsWith('储蓄卡'))&&s.match(cashDeposit)
        : s.match(/^(?:总金额|可用金额|持有金额|金额(?=\(元\)))/))
      if (label) {
        accept(s.slice(label[0].length).replace(/^:/,''),/可用|可取|可支取/.test(label[0])?2:3,i)
      } else if (pending&&!head&&!card&&!masked) {
        accept(s,pending,i)
      } else if (account.isBank&&(card||masked)) {
        // 无“余额”标签时，只有明确卡片紧邻的带币种或小数的金额可作为候选。
        if (!s) account.expect=1
        else if (unit.test(s)||money(s,false)!=null) accept(s,1,i)
      }
    }
    finish()
    // 只有金额而没有行名的余额页只给用户核对，不自动归为支付宝余额或某张卡。
    if(!identified && allowUnknown && !forbidden.test(compact) && !promo.test(compact) &&
      !/银行(?!卡)|总资产|赚取|收益|明细列表|支付给|开通|转账成功|总余额|代金|积分|优惠|冻结/.test(compact)){
      const cardPage=/我的账户|我的银行卡|账户详情|银行卡详情|活期账户/.test(compact)
      const hasCard=debit.test(compact)
      const matches=lines.map((line,i)=>{
        const head=(controls&&line.match(/^余额明细/))||line.match(balance)||(hasCard&&line.match(cashDeposit))||
          (cardPage&&line.match(/^(?:储蓄卡|借记卡)(?:\((?:尾号)?\d{4}\)|[*•●]{2,}\d{4})?$/))
        if(!head)return null
        let value=line.slice(head[0].length).replace(/^:/,''),labeled=false
        for(let j=i;j<=i+4&&j<lines.length;j++){
          if(j>i)value=lines[j]
          if(nav.test(value))continue
          labeled=labeled||unit.test(value)
          value=value.replace(unit,'')
          if(value)return ambiguousTail(lines[j+1]||'')?null:money(value,labeled)
        }
        return null
      }).filter(v=>v!==null)
      if(matches.length===1)return {items:[{funding:'',cents:matches[0],...time}],skipped:0}
    }
    return identified ? {items,skipped} : null
  }
  globalThis.Balances=Object.freeze({parse})
})()
