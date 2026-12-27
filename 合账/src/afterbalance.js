// 仅供已经确认的单笔收支使用。交易后余额与交易同一时点，不再加减本笔金额。
;(() => {
  'use strict'
  const invalid = /失败|已撤销|未成功|未完成|未支付|未到账|待付款|待入账|待确认|处理中|冻结|预授权|预约|预计|将于|扣款前|支付前|交易前|付款前|消费前|入账前|到账前|上次余额|上笔余额|期初|昨日余额|历史余额|上期|截至|截止|更新时间|查询时间|已关闭|取消|冲正|退款|退回|还款|转账|转出|充值|提现|贷款|分期|组合支付|信用卡|贷记卡|花呗|借呗|白条|额度|授信|负债|欠款|优惠|满减|折扣|抵扣|积分|总资产|总余额|累计|合计|账单列表|交易列表|全部交易|本月支出|本月收入|外币|美元|日元|欧元|港币|USD|EUR|HKD|JPY|[€£$]|验证码|身份证|密码|安全码|口令|手机号|CVV|CVC|OTP/i
  const thirdParty = /(?:对方|收款方|付款方|商户|商家|他人|付款人|收款人)(?:的|账户|钱包|银行卡|零钱|当前|可用|剩余|交易后){0,4}余额/
  const platform = {微信: ['零钱','零钱通'], 支付宝: ['余额','余额宝']}
  const bankNames = Ledger.fundings.filter(f => Ledger.bankOf(f) === f)
  const bankPattern = new RegExp(bankNames.concat('农行','工行','中行','建行','交行','招行','邮储','ICBC','ABC').join('|'), 'gi')
  const marked = /(?:交易|支付|付款|消费|扣款|收款|到账|入账)(?:成功|完成)?后/
  const value = /^(?:(?:人民币|CNY|RMB)?¥?)(\d{1,3}(?:,\d{3}){1,3}|\d{1,10})(?:\.(\d{1,2}))?元?$/i
  function money(s) {
    const m = s.match(value)
    if (!m || !(m[2] || /[¥元]|人民币|CNY|RMB/i.test(s) || s === '0')) return null
    const cents = Number(m[1].replace(/,/g,'')) * 100 + Number((m[2] || '').padEnd(2,'0'))
    return Number.isSafeInteger(cents) && cents <= 999999999999 ? cents : null
  }

  // 状态栏时钟不能补作交易时间。出现其他日期或时刻时，不把另一段通知配给这笔交易。
  function sameTime(s, row) {
    const [date,time] = row.date.split(' ')
    const [year,month,day] = date.split('-').map(Number)
    s = s.replace(/(20\d\d)\.(\d\d?)\.(\d\d?)/g,'$1-$2-$3')
    const relative = s.match(/今天|昨天|前天/g) || []
    if (new Set(relative).size > 1 || (row.relativeDays != null && relative.length &&
        relative[0] !== ['今天','昨天','前天'][row.relativeDays])) return false
    for (const m of s.matchAll(/(?:^|\D)(?:(20\d\d)[年./-])?(\d{1,2})[月/-](\d{1,2})日?(?![\d.])/g)) {
      if ((m[1] && +m[1] !== year) || +m[2] !== month || +m[3] !== day) return false
    }
    for (const m of s.matchAll(/(?:^|\D)(上午|下午|晚上|中午)?(\d{1,2}):(\d\d)(?::(\d\d))?/g)) {
      let h = +m[2]
      if (m[1] === '上午' && h === 12) h = 0
      if (/下午|晚上|中午/.test(m[1]) && h < 12) h += 12
      if (h !== +time.slice(0,2) || +m[3] !== +time.slice(3,5) ||
          (m[4] && row.timePrecision === 'second' && +m[4] !== +time.slice(6))) return false
    }
    return true
  }

  function sameAccount(body, row, funding) {
    const flat = body.replace(/\s/g,'')
    const banks = new Set((flat.match(bankPattern) || []).map(name => Ledger.bankOf(Ledger.fundingOf(name))))
    const tails = [...flat.matchAll(/(?:尾号[:为]?|\(|\*{2,})(\d{4})(?!\d)/g)]
    if (new Set(tails.map(m => m[1])).size > 1) return false
    const method = Ledger.fundingFromText(body, row.kind)
    if (method && Accounts.cashKey(method) !== funding) return false
    if (row.source === '银行') {
      // 不能把第三方支付页的收单银行、付款方银行当作本人余额的来源。
      if (banks.size !== 1 || !banks.has(funding) || /微信|支付宝|财付通|零钱|余额宝|收单|服务机构|清算机构/.test(flat)) return false
      const titles = [body.split('\n')[0].replace(/^合账来源:/,''), ...[...body.matchAll(/【([^】\n]+)】/g)].map(m => m[1])]
      return titles.some(t => {
        const name = t.replace(/\s/g,'').match(/^([\u3400-\u9fff]{1,10}?银行|农行|工行|建行|中行|交行|招行|邮储|ABC|ICBC)/i)?.[1]
        return name && Ledger.bankOf(Ledger.fundingOf(name)) === funding
      })
    }
    if (!platform[row.source]?.includes(funding) || banks.size || /储蓄卡|借记卡|银行卡|本卡|卡内|活期余额/.test(flat)) return false
    if (row.source === '微信' ? /支付宝|余额宝/.test(flat) : /微信|零钱|财付通/.test(flat)) return false
    if (funding === '零钱' && /零钱通/.test(flat) || funding === '余额' && /余额宝/.test(flat)) return false
    if (funding === '零钱通' && /零钱(?!通)/.test(flat) || funding === '余额宝' && /支付宝余额(?!宝)/.test(flat)) return false
    if (method) return true
    if (Ledger.fundingLabels.some(label => flat.includes(label))) return false
    const destination = row.kind === 'income' ? /(?:存入|收至|到账至|入账至)(?:微信|支付宝)?(零钱通?|余额宝?)/ :
      /使用(?:微信|支付宝)?(零钱通?|余额宝?)(?:付款|支付)/
    return flat.match(destination)?.[1] === funding
  }

  function samePayment(body, income, cents) {
    // 实际到账已扣除手续费，不能把收款总额、手续费或卡尾号当作第二笔。
    let s = body.replace(/(?:手续费|服务费)[:\s]*(?:人民币|CNY|RMB)?¥?\s*[\d,.]+元?/gi, '')
      .replace(/(?:20\d\d[年./-])?\d\d?[月/-]\d\d?日?|20\d\d\.\d\d?\.\d\d?/g,' ')
    if (income && /实际到账|实际入账|实收金额/.test(s))
      s = s.replace(/(?:订单|收款|交易)金额[:\s]*(?:人民币|CNY|RMB)?¥?\s*[\d,.]+元?/gi,'')
    const amounts = s.match(/[+-]?\s*(?:(?:人民币|CNY|RMB|¥)\s*[+-]?\s*[\d,]{1,16}(?:\.\d+)?元?|[\d,]{1,16}\.\d+元?|[\d,]{1,16}元)/gi)
    if (amounts?.length !== 1 || (income ? /-/ : /\+/).test(amounts[0])) return false
    return money(amounts[0].replace(/[\s+-]/g,'')) === cents
  }

  function parse(text, row) {
    if (typeof text !== 'string' || !text || text.length > 40000 || !row || row.needsDate ||
        !['微信','支付宝','银行'].includes(row.source) || typeof row.date !== 'string' ||
        !['expense','income'].includes(row.kind) || !['minute','second'].includes(row.timePrecision) ||
        !Number.isSafeInteger(row.cents) || row.cents <= 0 || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.date) ||
        !BookSchema.validDate(row.date)) return null
    const funding = Accounts.cashKey(row.funding)
    if (!funding) return null
    const body = text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/[−–—﹣]/g,'-')
      .replace(/帐/g,'账').replace(/\r\n?/g,'\n').replace(/(\d)时(\d\d)分/g,'$1:$2')
      .replace(/(\d)[ \t]*[:∶][ \t]*(?=\d\d)/g,'$1:').replace(/(\d)[ \t]*[.。][ \t]*(?=\d)/g,'$1.')
      .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g,'$1')
      .replace(/^\s*\d\d?:\d\d(?:\s*(?:5G|4G|LTE))?\s*\n/,'').trim()
      .replace(/(?:微信支付订单号|支付宝交易号|交易单号|交易订单号|银行流水号|收款单号|订单号)[:\s]*[a-zA-Z0-9_-]{6,64}/g,'')
    const flat = body.replace(/\s/g,'')
    const headings = flat.match(/动账通知|账单详情|支付成功|收款成功|付款成功/g) || []
    if (!flat.includes('余额') || Ledger.giftTransaction(body) || invalid.test(flat) || thirdParty.test(flat) || new Set(headings).size !== headings.length ||
        /(?:\d[ -]*){11,}/.test(body) || !sameTime(body,row) || !sameAccount(body,row,funding)) return null
    const income = row.kind === 'income'
    const lines = body.replace(/[,;。](?!\d)/g,'\n').replace(/(?=[【])/g,'\n')
      .replace(/([\d元])\s+(?=(?:交易后|扣款后|支付后|入账后|到账后|账户|当前|可用|剩余)?余额)/g,'$1\n')
      .split(/\n+/).map(line => line.trim()).filter(Boolean)
    let found = null
    for (let i = 0; i < lines.length; i++) {
      const field = lines[i].match(/^(.{0,36}?余额)(?!宝|变动|变更)(.*)$/)
      if (!field) continue
      const label = field[1].replace(/\s/g,'')
      const raw = field[2].replace(/^[\s:为]*(?:\((?:人民币元?|元|CNY|¥)\))?[\s:]*/i,'')
      // 「付款方式 支付宝余额」是账户名。余额必须带有自己的数值。
      if (!raw && /^(?:(?:收款|付款|支付|扣款|转入|入账|到账)(?:方式|账户)|已?存入|收至|到账至|入账至):?(?:支付宝)?(?:账户)?余额$/.test(label)) continue
      if (!raw && Ledger.fundingOf(label) === funding && Ledger.fundingLabels.includes(lines[i-1]?.replace(/:$/,''))) continue
      const owner = label.replace(/^本次/,'').replace(marked,'')
      if (!/^(?:当前|剩余|可用)?(?:本人|我的)?(?:人民币|活期|本卡|卡内|账户|银行卡|储蓄卡|微信)?(?:零钱通?|支付宝|余额宝)?(?:账户)?(?:当前|剩余|可用)?余额$/.test(owner)) return null
      if (income ? /扣款后|支付后|消费后|付款后/.test(label) : /到账后|入账后|收款后/.test(label)) return null
      if (found || !i || /^(?:付款方|收款方|对方|商户|付款人|收款人|备注|商品说明):?$/.test(lines[i-1])) return null
      if (row.source !== '银行' && /^(?:[付收]款方(?!式)|对方|商户|付款人|收款人|备注|商品说明)/.test(lines[i-1])) return null
      const before = lines.slice(0,i).join('\n')
      const paid = row.source === '银行' ? /消费|扣款|支出|借方发生额|交易金额\s*:?\s*-/ : /付款成功|支付成功|交易成功|已支付|扣款成功/
      const received = /收款成功|收钱成功|收款到账|已收款|已到账|入账|收入|结息|实际到账|到账金额|到账通知|交易成功/
      if (!(income ? received : paid).test(before) || !samePayment(before,income,row.cents)) return null
      let amount = raw
      if (/^(?:人民币|CNY|RMB|¥)?$/i.test(amount)) amount += lines[++i] || ''
      if (/\d\s+\d/.test(amount)) return null
      const cents = money(amount.replace(/\s/g,''))
      if (cents === null) return null
      found = {funding,cents,date:row.date,timePrecision:row.timePrecision}
      lines[i] = ''
    }
    return found && samePayment(lines.join('\n'),income,row.cents) ? found : null
  }
  globalThis.AfterBalance = Object.freeze({parse})
})()
