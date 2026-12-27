// 微信支付会话中的「商户 / 使用…支付 / 金额 / 账单详情」卡片。按卡片提取候选。
;(() => {
  'use strict'
  const invalid = '请完整截取微信支付消息卡片，保留商户、使用的付款方式、金额和「账单详情」。'
  const sensitive = '发现敏感信息，请只截取付款卡片。'
  const pad = n => String(n).padStart(2, '0')
  const day = d => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
  const trim = s => s.replace(/^[\s>›»→〉》·|‧]+|[\s>›»→〉》·|‧]+$/g, '')
  // 只读取本卡开头的日期。状态栏时钟或上一条消息的时间均不能作为本次交易时间。
  const stamp = /^(?:(今天|昨天|前天)|(?:(20\d\d)[-年./])?(\d{1,2})[-月/](\d{1,2})日?)(?:\s*(?:星期|周)[日一二三四五六天])?(?:\s*(上午|下午|晚上|中午)?(\d{1,2}):(\d\d)(?::(\d\d))?)?(?![\d:])/
  function extractTime(raw, now) {
    let body = trim(raw).replace(/(\d)\s*:\s*(?=\d)/g, '$1:')
    const unknown = { date: day(now) + ' 00:00:00', needsDate: true }
    const match = body.match(stamp)
    if (!match) {
      body = trim(body.replace(/^(?:上午|下午|中午|晚上)?\s*\d{1,2}:\d\d(?::\d\d)?(?![\d:])/, ''))
      return { body, ...unknown }
    }
    body = trim(body.slice(match[0].length))
    const [, relative, year, month, date, period, hour, minute, second = '00'] = match
    if (!hour) return { body, ...unknown }
    let h = Number(hour)
    if (h > 23 || +minute > 59 || +second > 59 || (period && (!h || h > 12))) return null
    if (period === '上午' && h === 12) h = 0
    if (/^(下午|中午|晚上)$/.test(period) && h < 12) h += 12
    let d
    if (relative) {
      const delta = ['今天', '昨天', '前天'].indexOf(relative)
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - delta)
    } else {
      const prior = (+month * 100 + +date) > ((now.getMonth() + 1) * 100 + now.getDate())
      d = new Date(year ? +year : now.getFullYear() - Number(prior), +month - 1, +date)
      if (d.getMonth() + 1 !== +month || d.getDate() !== +date) return null
    }
    return { body, date: day(d) + ' ' + pad(h) + ':' + minute + ':' + second, needsDate: false }
  }

  function amount(raw) {
    // ¥ 可以独占一行。无货币符号时至少要有两个小数位，避免拿卡尾号当金额。
    const parts = trim(raw).match(/^¥?\s*(\d{1,3}(?:,\d{3}){1,2}|\d{1,9})(?:\s*\.\s*(\d)(?:\s*(\d))?)?\s*元?$/)
    if (!parts || (!/[¥元]/.test(raw) && !parts[3])) return 0
    return Number(parts[1].replace(/,/g, '')) * 100 + Number(parts[2] || 0) * 10 + Number(parts[3] || 0)
  }

  function card(piece, now) {
    const when = extractTime(piece, now)
    if (!when) return null
    const parts = when.body.split('使用')
    if (parts.length !== 2) return null
    const merchant = trim(parts[0]).replace(/[ \t]+/g, ' ')
    if (merchant.length < 2 || merchant.length > 64 || !/[\u3400-\u9fffA-Za-z]/.test(merchant) ||
        Ledger.giftTransaction(merchant) ||
        /[\r\n<>¥$€£@:+]|[\d.]\s*\.\s*\d|\d{4,}|付款|支付|退款|提现|充值|银行卡|储蓄卡|信用卡|尾号|我的账单|账单详情|交易详情|转账|收款|优惠|还款|服务通知|消息|详情|成功|失败|账户余额|订单/.test(merchant)) return null
    const payment = parts[1].match(/^([\s\S]{1,70}?)支付([\s\S]+)$/)
    if (!payment) return null
    const method = payment[1].replace(/\s/g, '')
    if (method.replace(/\D/g, '').length > 4) return null
    const funding = Ledger.fundingOf(method)
    if (!Ledger.cardType(funding) && !['零钱', '零钱通', '亲属卡', '亲情卡'].includes(funding)) return null
    const cents = amount(payment[2])
    if (!cents) return null
    return { source: '微信', merchant, cents, date: when.date, kind: 'expense', order: '', funding, needsDate: when.needsDate }
  }

  function parse(text, now = new Date()) {
    if (typeof text !== 'string' || !text.trim()) return null
    if (text.length > 40000) throw Error(invalid)
    const normalized = Ledger.cleanPromos(text).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '')
      .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1')
    const compact = normalized.replace(/\s/g, '')
    const menu = /我的账单支付服务/.test(compact)
    const detail = /账单详情/.test(compact)
    const use = /使用.{1,60}?支付/.test(compact)
    if ((!menu && (!detail || !use)) || (!menu && !compact.includes('微信支付'))) return null
    // 普通单笔详情也含「账单详情」，不抢占这些页面。
    if (!menu && /支付成功|付款成功|支付方式|付款方式|商户单号|交易单号|交易订单号|交易时间|商户全称|商品说明|交易状态|当前状态|收款方/.test(compact)) return null
    if (/验证码|密码|口令|校验码|安全码|身份证|银行卡号|卡号|手机号|OTP|CVV|CVC|\d{11,}/i.test(compact.replace(/[-‐‑–—]/g, '')))
      throw Error(sensitive)
    if (Ledger.giftTransaction(normalized) || /支付宝|支付失败|付款失败|交易失败|取消|失败|交易关闭|待付|待支付|未付|未支付|已撤销|支付中|退款|待收款|转账|充值|提现|还款|收款成功|入账|处理中|交易异常/.test(compact))
      throw Error('存在未完成或非消费记录，请单独截取成功付款的卡片。')
    if (!use) throw Error(invalid)
    const start = normalized.indexOf('微信支付')
    const body = (start < 0 ? normalized : normalized.slice(start + '微信支付'.length))
      .replace(/^\s*微信支付/, '')
      .split(/我的账单\s*支付服务/)[0]
    const rows = []
    let skipped = 0
    // 绝不跨越详情入口拼接。孤立的上一张卡片尾部可跳过。
    for (const piece of body.split(/账单详情/)) {
      if (!trim(piece)) continue
      const row = card(piece, now)
      if (row) rows.push(row)
      else skipped++
    }
    if (!rows.length) throw Error(invalid)
    const missing = rows.some(r => r.needsDate)
    const reason = (missing ? '部分卡片没有完整时间，日期仅为占位，请逐笔确认日期和金额。' : '请核对微信支付卡片的日期和金额。') +
      (skipped ? '另有 ' + skipped + ' 个片段无法完整识别。' : '')
    return { type: 'list', source: '微信', rows, cards: true, skipped, reason }
  }

  globalThis.WxCards = Object.freeze({ parse })
})()
