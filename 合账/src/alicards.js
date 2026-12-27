// 支付宝通知卡片按「付款成功」分段，商户、时间在前，金额和付款方式在后。
;(() => {
  'use strict'
  const invalid = '请保留支付宝卡片的商户、付款成功、金额、查看详情和付款方式。'
  const pad = n => String(n).padStart(2, '0')
  const day = d => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
  const stamp = /(?:(今天|昨天|前天)|(?:(20\d\d)[年./-])?(\d{1,2})[月./-](\d{1,2})日?)?(?:[ \t]*(?:星期|周)[一二三四五六日天])?(?:[ \t]*(上午|下午|中午|晚上)?(\d{1,2}):(\d\d)(?::(\d\d))?)?$/
  const relative = ['今天', '昨天', '前天']

  function timestamp(match, now) {
    const [, word, year, month, date, period, hour, minute = '00', second = '00'] = match
    const weekdayOnly = !word && !month && /周|星期/.test(match[0])
    let h = Number(hour || 0)
    if (h > 23 || +minute > 59 || +second > 59 || (period && (!h || h > 12))) return null
    if (period === '上午' && h === 12) h = 0
    if (/下午|中午|晚上/.test(period) && h < 12) h += 12
    let d = now, relativeDays
    if (month) {
      const prior = +month * 100 + +date > (now.getMonth() + 1) * 100 + now.getDate()
      d = new Date(year ? +year : now.getFullYear() - Number(prior), +month - 1, +date)
      if (d.getMonth() + 1 !== +month || d.getDate() !== +date) return null
    } else if (!weekdayOnly && (word || hour)) {
      relativeDays = word ? relative.indexOf(word) : 0
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - relativeDays)
    }
    return {
      date: day(d) + ' ' + pad(h) + ':' + minute + ':' + second, needsDate: !hour || weekdayOnly,
      ...(relativeDays === undefined ? {} : { relativeDays })
    }
  }

  function header(before, now) {
    // 从本卡标题的末尾向前取一行商户。不能把更上面的状态栏时间、付款账户或奖励当作本卡字段。
    const lines = before.trim().split(/\n+/).map(s => s.trim().replace(/[ \t]+/g, ' ')).filter(Boolean)
    let last = lines.pop() || ''
    let match = last.match(stamp)
    if (match[0] && !match.index && !match[1] && !match[3] && lines.length) {
      const prev = lines.at(-1).match(stamp)
      if ((prev[1] || prev[3]) && !prev[6]) {
        last = lines.pop() + last
        match = last.match(stamp)
      }
    }
    const time = timestamp(match, now)
    const merchant = last.slice(0, match.index).trim() || lines.pop() || ''
    if (!time || merchant.length < 2 || merchant.length > 64 || !/[\u3400-\u9fffA-Za-z]/.test(merchant) ||
        /[:<>¥$€£@+]|[\d.]\.\d|\d{4,}|付款|支付|交易|收款|转账|账单|详情|通知|订单|尾号|银行卡|储蓄卡|信用卡|余额|消息|优惠|奖励|去看看|成功|失败|验证码|未记账|取消|完成|^(?:上周|本周|昨日|明天|上月|星期)$/.test(merchant) ||
        Ledger.fundingOf(merchant) || Ledger.giftTransaction(merchant)) return null
    return { merchant, ...time }
  }

  function body(after) {
    // 只接收成功提示与详情入口之间唯一的人民币金额，绝不从银行尾号、奖励或下张卡补金额。
    const details = after.trimStart().match(/^([^查看]{1,48}?)查看详情[\s>›»→〉》]*付款方式[\s:]*/)
    if (!details) return null
    const raw = details[1].trim()
    const p = raw.match(/^¥?\s*(\d{1,3}(?:,\d{3}){1,2}|\d{1,9})(?:\s*[.。]\s*(\d)(?:\s*(\d))?)?\s*元?$/)
    if (!p || (!/[¥元]/.test(raw) && !p[3])) return null
    const cents = Number(p[1].replace(/,/g, '')) * 100 + Number(p[2] || 0) * 10 + Number(p[3] || 0)
    if (!cents) return null
    const line = after.trimStart().slice(details[0].length).split('\n', 1)[0].trim().replace(/[。.]$/, '')
    const funding = Ledger.fundingOf(line)
    if (funding === '零钱' || funding === '零钱通') return null
    return { cents, ...(funding ? { funding } : {}) }
  }

  function parse(text, now = new Date()) {
    if (typeof text !== 'string' || !text.trim()) return null
    if (text.length > 40000) throw Error(invalid)
    let s = Ledger.cleanPromos(text).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\r\n?/g, '\n')
      .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1')
      .replace(/(\d)[ \t]*[:∶][ \t]*(?=\d\d)/g, '$1:')
      .replace(/(\d)[ \t]+([年月日])/g, '$1$2')
      .replace(/(今天|昨天|前天|上午|下午|晚上|中午|年|月|日)[ \t]+(?=\d)/g, '$1')
      .replace(/付\s*款\s*成\s*功/g, '付款成功').replace(/查\s*看\s*详\s*情/g, '查看详情')
      .replace(/付\s*款\s*方\s*式/g, '付款方式')
    // 只有平台明确且保留了卡片下半部的结构时，才接受其他版本的文案。
    if (/支付宝/.test(s) && /(?:查看详情|查看账单)[\s>›»→〉》]*(?:支付|付款)方式/.test(s)) {
      s = s.replace(/支付成功/g, '付款成功')
        .replace(/(?:查看详情|查看账单)[\s>›»→〉》]*(?:支付|付款)方式/g, '查看详情 付款方式')
    }
    const compact = s.replace(/\s/g, '')
    if (!/付款成功/.test(compact) || !/查看详情[>›»→〉》]*付款方式/.test(compact) || /^(?:合账来源:)?微信(?:\n|$)/.test(s.trim()) ||
        /微信支付|财付通|账单详情|交易单号|商户单号|支付宝交易号|交易时间|支付时间|付款时间|当前状态|交易状态|收款方|商户名称|交易对方/.test(compact)) return null
    if (/验证码|密码|校验码|口令|安全码|身份证|手机号|联系电话|卡号|OTP|CVV|CVC|\d{11,}/i.test(compact.replace(/[-‐‑–—]/g, '')))
      throw Error('发现敏感信息，请只截取付款卡片。')
    const content = compact
      .replace(/^(?:支付宝)?(?:\d{1,2}:\d\de!{1,2}\d{1,3})?未记账。检测到单笔详情,请切换到多笔账单列表。取消完成/, '')
    if (Ledger.giftTransaction(s) || /失败|撤销|取消|关闭|未完成|未支付|未付款|未成功|待支付|待付款|支付中|处理中|异常|退[款回还]|已退|转[账帐]|还款|充值|提现|收款成功|已到账|入账|外币|美元|港币|日元|[$€£₩]/.test(content))
      throw Error('含未完成或非消费记录，请单独截取付款成功的卡片。')
    const pieces = s.split('付款成功')
    const rows = []
    let skipped = 0
    for (let i = 1; i < pieces.length; i++) {
      const title = header(pieces[i - 1], now)
      const payment = body(pieces[i])
      if (!title || !payment) { skipped++; continue }
      rows.push({ source: '支付宝', kind: 'expense', ...title, ...payment })
    }
    if (!rows.length) {
      // 以成功提示开头、下方才有收款方的普通单笔页由单笔识别流程接手。
      if (pieces.length === 2 && /^(?:支付宝)?$/.test(pieces[0].trim())) return null
      throw Error(invalid)
    }
    const reason = (rows.some(r => r.needsDate) ? '部分卡片缺少交易时间，请核对日期和金额。' : '请核对支付宝付款卡片的日期和金额。') +
      (skipped ? '另有 ' + skipped + ' 张卡片未完整识别。' : '')
    return { source: '支付宝', type: 'list', aliCards: true, rows, skipped, reason }
  }

  globalThis.AliCards = Object.freeze({ parse })
})()
