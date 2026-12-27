// 单笔支付页的本机 OCR 文本，只生成待核对的草稿。
;(() => {
  'use strict'

  const single = '请打开一笔交易的付款成功页或账单详情页，再提取文字。'
  const paid = /(?:(?:优惠后)?实付(?:款|金额)?|(?:实际|本次)(?:支付|付款|扣款)(?:金额)?|实收(?:金额)?|到账金额|退款金额|已退金额)/
  const normal = /(?:付款金额|支付金额|转账金额|交易金额|收款金额|消费金额|收入金额|支出金额|收款成功|支付成功|付款成功|交易成功|退款成功|转账成功|收款|收入|支出|金额)/
  const amountLabel = new RegExp('^(' + paid.source + '|' + normal.source + '):?')
  const secondary = /^(?:原价|优惠(?!后实付)|已(?:为[你您])?优惠|平台优惠|立减|商家优惠|折扣|减免|(?:使用|支付宝|支付)?红包(?:抵扣|优惠|立减|减免)|抵扣|券抵扣|小计|原订单|原交易|订单(?:总)?金额|商品(?:总)?金额|商品总价|应付|合计|手续费|服务费|可用余额|剩余|账户余额|零钱余额|余额[:¥\d]|节省|已省|已节省|累计|奖励|返现|返券|再领|可领|满减)/
  const meta = /^(?:交易时间|付款时间|支付时间|创建时间|转账时间|收款时间|退款时间|交易单号|交易号|订单号|商户单号|商家订单号|商户订单号|付款方式|支付方式|收款方式|扣款方式|收\/?付款方式|(?:付款|扣款|支付)账户|(?:付款|扣款|收款)银行|商品说明|当前状态|交易状态|备注|商户全称|交易对方|收款方|付款方)/
  const value = /^([+-]?)((?:¥|人民币|RMB|CNY)?)([+-]?)((?:\d{1,3}(?:,\d{3}){1,3}|\d{1,12}))(?:\.(\d{1,2}))?(元|人民币|CNY|RMB)?$/i
  const clean = s => s.replace(/^[\s:：]+|[\s>›»]+$/g, '')
  const fieldNames = ['微信支付','支付宝','全部账单','账单详情','交易详情','交易成功','付款成功','支付成功',
    '交易对方','商户全称','商家名称','商户名称','收款方','付款方式','收款方式','支付方式','扣款方式',
    '支付时间','付款时间','交易时间','创建时间','实际支付','实际付款','实付金额','订单金额','商品金额',
    '支付金额','付款金额','交易金额','优惠金额','支付宝交易号','交易订单号','交易单号','商家订单号']
  const labels = new RegExp(fieldNames.map(name => name.split('').join('[ \\t]*')).join('|'),'g')

  function amountOf(lines) {
    const options = []
    let label = ''
    for (let i = 0; i < lines.length; i++) {
      const compact = lines[i].replace(/\s+/g, '')
      let prefix = label
      label = ''
      if (secondary.test(compact) || meta.test(compact)) {
        if (secondary.test(compact) && !/\d/.test(compact)) label = 'skip'
        continue
      }
      let token = compact
      const heading = compact.match(amountLabel)
      if (heading) {
        prefix = heading[1]
        token = compact.slice(heading[0].length)
        if (!token) { label = prefix; continue }
      }
      if (/^(?:[+-]?¥|[+-])$/.test(token) && /^\d/.test(lines[i + 1] || '')) {
        token += lines[++i].replace(/\s+/g, '')
      }
      if (prefix === 'skip') continue
      const m = token.match(value)
      if (!m || (m[1] && m[3])) continue
      const sign = m[1] || m[3]
      // 纯整数常是手机尾号、订单号或时间。只有明确金额标记时才接受。
      if (!m[2] && !m[6] && !sign && !m[5] && !/金额|实付|实收/.test(prefix)) continue
      const cents = Number(m[4].replace(/,/g, '')) * 100 + Number((m[5] || '').padEnd(2, '0'))
      if (!Number.isSafeInteger(cents)) continue
      options.push({ i, cents, sign, rank: paid.test(prefix) ? 3 : normal.test(prefix) ? 2 : 1 })
    }
    if (!options.length) throw new Error('没有识别到人民币金额。' + single)
    options.sort((a, b) => b.rank - a.rank)
    const best = options[0]
    if (options.some((o, j) => j && (o.rank === best.rank || (o.cents !== best.cents && best.rank !== 3) ||
        (o.sign && best.sign && o.sign !== best.sign)))) {
      throw new Error('检测到多个金额，无法确认实付。' + single)
    }
    if (!best.cents) throw new Error('实付金额为零，请核对这笔交易。')
    return best
  }

  function field(lines, re) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re)
      if (m) return clean(lines[i].slice(m[0].length)) || lines[i + 1] || ''
    }
    return ''
  }

  function merchantOf(lines, index, kind) {
    const valid = s => s && s.length < 75 && /[\u3400-\u9fffA-Za-z]/.test(s) &&
      !/储蓄卡|借记卡|信用卡|贷记卡|尾号|^花呗|^余额宝|^亲属卡|^亲情卡|银行.*\d{4}|(?:^|\D)1[3-9]\d{9}(?!\d)|\d{12}/.test(s) &&
      !meta.test(s) && !secondary.test(s) && !paid.test(s) && !normal.test(s) &&
      !/收单机构|支付服务机构|账单服务|商户单号|退款条码|发起群收款|电子凭证|^商品$|交易分类|收支分类|[¥<>]|[+-]\s*\d+\.\d/.test(s) &&
      !/微信支付|支付宝|账单|交易详情|支付详情|交易记录|成功|已收款|已到账|已支付|已完成|已退款|退款详情|服务通知|支付凭证|查看|返回|详情|完成|订单|交易类型|联系商家|点击|^时间|^商品|^分类|^币种|^支付$|^转账$|^退款$|^微信$|^零钱|^银行卡|^今天|^昨天|^人民币|^CNY$|^RMB$|^\d{4}年/.test(s)
    const named = [
      field(lines, /^(?:交易对方|商户名称|商家名称|对方名称|商户简称|商家简称|交易商户)/),
      field(lines, kind === 'income' ? /^(?:付款方(?!式)|付款人|转账来自|来自)/ : /^(?:收款方(?!式)|收款人|转账给|付款给|支付给)/),
      field(lines, /^(?:商户全称|商家全称|收款商户|收款单位)/)
    ]
    // 实付标签可能在优惠明细下方，保留顶部交易金额紧邻的店名作为备选。
    const top = lines.slice(0,8).findIndex(s => /^[+-]?¥?[+-]?\d[\d,]*\.\d{2}元?$/.test(s.replace(/\s/g,'')))
    const nearby = [index - 1, index - 2, index + 1, index - 3, top - 1]
      .filter(j => !/^(?:收单机构|支付服务机构|(?:付款|支付|收款|扣款|收\/?付款)方式|(?:扣款|付款|支付)账户|(?:付款|收款|扣款)银行):?$/.test((lines[j-1] || '').replace(/\s/g,'')))
      .map(j => clean(lines[j] || ''))
      .filter(s => !globalThis.Ledger?.fundingOf(s))
    return named.concat(nearby).find(valid) || ''
  }

  function dateOf(lines, now, kind) {
    const pad = n => String(n).padStart(2, '0')
    const format = d => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-') +
      ' ' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':')
    const special = kind === 'refund' ? /^(?:退款时间|退回时间|退款成功时间)/ : /^(?:付款时间|支付时间|收款时间|到账时间|转账时间)/
    const candidates = [field(lines, special), field(lines, /^交易时间/), field(lines, /^(?:交易创建时间|创建时间)/), ...lines]
    for (const s of candidates) {
      const parts = s.match(/(?:^|[^\d])(?:(20\d{2})\s*[-年./]\s*)?(\d{1,2})\s*[-月./]\s*(\d{1,2})(?:日|\s|$)(?:\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?(?!\d)/)
      if (!parts || (!parts[1] && !parts[4])) continue
      const [, year, month, day, h = 0, min = 0, sec = 0] = parts
      const previous = +month * 100 + +day > (now.getMonth() + 1) * 100 + now.getDate()
      const d = new Date(year ? +year : now.getFullYear() - Number(previous), +month - 1, +day, +h, +min, +sec)
      if (d.getMonth() + 1 !== +month || d.getDate() !== +day || +h > 23 || +min > 59 || +sec > 59)
        throw new Error('交易时间无效，请核对原始账单。')
      return format(d)
    }
    return format(now)
  }

  function parse(text, now = new Date()) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('没有收到文字。' + single)
    if (text.length > 10000) throw new Error(single)
    const normalized = (globalThis.Ledger?.cleanPromos(text) ?? text).normalize('NFKC').replace(/[−–—﹣]/g, '-').replace(/[\u200b-\u200f\ufeff]/g, '')
      .replace(/帐单/g,'账单').replace(labels,label=>label.replace(/[ \t]/g,''))
    const oneDetail = (/(?:账单|交易|付款|支付)详情/.test(normalized) &&
      /(?:支付|交易|付款|退款)成功|(?:付款|支付|交易)时间|(?:交易单|交易订单|支付宝交易)号/.test(normalized)) ||
      ((normalized.match(/(?:交易|付款|支付)成功/g)||[]).length===1 && /(?:付款|支付|扣款)方式/.test(normalized) &&
        /(?:付款|支付|交易)时间|交易对方|商家名称|收款方|商户名称/.test(normalized))
    // 单笔详情页顶部的「全部账单」是返回按钮。列表汇总和重复订单仍然拒绝。
    const lines = (oneDetail ? normalized.replace(/^(?:[<‹〈←][ \t]*)?(?:全部账单|全部交易)[ \t]*(?=\r?$|(?:账单|交易|支付|付款)详情)/m,'') : normalized)
      .replace(/([付收])\s*款\s*方\s*式/g,'$1款方式')
      .replace(/(\d{1,2})[ \t]*:[ \t]*(?=\d{2})/g, '$1:')
      .replace(/(\d)[ \t]*[.。][ \t]*(?=\d)/g, '$1.')
      .replace(/(\d)[ \t]*([年月])[ \t]*(?=\d)/g,'$1$2').replace(/(\d)[ \t]+日/g,'$1日')
      .replace(/(20\d\d[-./]\d\d[-./]\d\d)(?=\d\d:\d\d)/g,'$1 ')
      .replace(/(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)[ \t]*[\r\n]+[ \t]*(?=\d{1,2}:\d{2})/g, '$1 ')
      // 部分快捷指令把相邻文字块连成一行。保留日期与时分之间的空格。
      .replace(/([)\d元])[ \t]*(?=(?:使用|支付宝|支付)?红包(?:抵扣|优惠|立减|减免)|实付(?:金额)?[:¥\d])/g,'$1\n')
      .replace(/([)\d元])(?=交易成功|支付成功|付款成功|付款时间|支付时间|交易时间|商户名称|收款方|支付方式|付款方式|订单金额|交易单号|订单号|实付金额|已优惠)/g, '$1\n')
      .replace(/[ \t]+(?=支付成功|付款成功|交易成功|退款成功|收款成功|(?:交易|支付|付款|收款|创建|转账|退款)时间|(?:交易订单|交易单|交易|订单|商家订单|商户单|支付宝交易|微信支付订单)号|交易对方|商户全称|商户名称|商家名称|收款方|付款方|支付方式|付款方式|扣款方式|实际支付|实际付款|实付|已优惠|优惠|原价|(?:退款|交易|支付|付款|订单|商品)金额)/g, '\n')
      .replace(/^(.*?[\u3400-\u9fffA-Za-z)])([ \t]*)([+-]?[ \t]*¥[ \t]*[\d,.]+元?|[+-][ \t]*\d+\.\d{1,2}元?|\d+\.\d\d元?)[ \t]*$/gm,
        (line, name, gap, money) => secondary.test(name) || (amountLabel.test(name) && !/^收款方/.test(name)) ||
          (!/^[¥+-]/.test(money) && (!gap || !/店|食堂|超市|餐厅|咖啡|商场|面馆|公司|商户名称|收款方/.test(name))) ? line : name + '\n' + money)
      .split(/[\r\n]+/).map(clean).filter(Boolean)
    const body = lines.join('\n')
    const joined = body.replace(/\s/g, '')
    if (/验证码|动态口令|密码|短信校验码|安全码|身份证|银行卡号|手机号|联系电话|(?:^|\D)(?:OTP|CVV|CVC)(?:\D|$)|(?:储蓄卡|信用卡|借记卡|卡号)[:(]*[\d-]{12,}/i.test(joined))
      throw new Error('有敏感验证信息，请勿传入。' + single)
    if (/失败|(?:交易|支付|付款|退款|转账|扣款|收款|订单)(?:关闭|取消|未完成|异常)|已关闭|已取消|已撤销|已作废|未支付|未付款|未成功|支付中|待支付|待付款|待收款|等待(?:付款|支付|对方)|退款中|处理中|部分退款|已退全款|已全额退款/.test(joined))
      throw new Error('这笔交易未完成或有多种状态，请核对原始账单。')
    if (/账单列表|全部账单|全部交易|本月支出|本月收入|共\s*\d+\s*笔|月账单|收支统计|(?:支出.*收入|收入.*支出)/.test(body) ||
        (body.match(/^(?:微信支付|支付宝)?(?:交易单号|交易订单号|交易号|订单号)/gm) || []).length > 1)
      throw new Error('检测到多笔交易或汇总。' + single)

    const best = amountOf(lines)
    const refund = /退款成功|退款金额|退款到账|已退款|退款入账|已退回|退款时间|^退款$|^退款[-:]/m.test(body)
    if (refund && best.sign === '-') throw new Error('原消费和退款信息混在一起，请单独打开退款详情页。')
    const received = /收款成功|收到转账|转账收入|转账来自|^收入|^收款金额|^付款方(?!式)|^实收/m.test(body) ||
      globalThis.Ledger?.giftTransaction(body) && /收到|^(?:已领|领取)|红包(?:收入|已?到账|[-:]?来自)/m.test(body)
    const income = best.sign === '+' || (best.sign !== '-' && received)
    const kind = refund ? 'refund' : income ? 'income' : 'expense'
    const wx = /微信|财付通|零钱通|^零钱$/m.test(body)
    const ali = /支付宝|花呗|余额宝|蚂蚁金服/.test(body)
    const orderText = field(lines, /^(?:微信支付|支付宝)?(?:交易单号|交易订单号|交易号|订单号|转账单号)/).replace(/\s/g, '')
    const order = /^[a-zA-Z0-9_-]{6,64}$/.test(orderText) && /\d/.test(orderText) ? orderText : ''
    const funding = globalThis.Ledger?.fundingFromText(body,kind)
    return { source: wx === ali ? '' : wx ? '微信' : '支付宝', merchant: merchantOf(lines, best.i, kind),
      date: dateOf(lines, now, kind), cents: best.cents, kind, order, ...(funding ? { funding } : {}) }
  }

  globalThis.Receipt = { parse }
})()
