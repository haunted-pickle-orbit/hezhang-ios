// 付款页文字必须先通过 Receipt 的解析，再由这里决定是否可免确认保存。
;(() => {
  'use strict'

  const pad = n => String(n).padStart(2, '0')
  const ymd = (year, month, day) => [year, pad(month), pad(day)].join('-')
  const compact = s => s.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff:]/g, '')
  const notExpense = /收入|收钱|收款成功|已收款|已到账|入账|到账金额|到账成功|实收|付款人|付款方(?!式)|收款方式|转[账帐入出]|收款码收款|收款通知|退款|退货|退回|退还|冲正|还款|充值|提现|提取现金|理财|赎回|借款|贷款|分期|代付|免密签约|兑换|汇款|缴存/
  const ambiguous = /验证码|校验码|动态口令|密码|验证身份|安全验证|失败|异常|撤销|关闭交易|交易关闭|取消|未成功|未完成|待支付|待付款|待确认|处理中|支付中|等待|已失效|汇总|合并支付|组合付款|多笔|账单列表|交易列表|支付记录|交易记录|全部账单|收支统计|月账单|共\d+笔|昨日|昨天|前天|上周|上月|明天/
  const foreign = /[$€£₩₽₹฿₫₱₪₺]|美元|美金|美分|美刀|日元|日圆|日币|港元|港币|澳元|澳币|欧元|英镑|新加坡元|新币|台币|台幣|韩元|韩币|泰铢|外币|外汇|汇率|境外|跨境|(?:^|[^A-Z])(?:USD|EUR|JPY|HKD|TWD|SGD|AUD|GBP|CAD|KRW|THB|VND|MOP|IDR|MYR|INR|PHP|NZD|CHF|RUB)(?:[^A-Z]|$)/i

  function clearMerchant(merchant, body) {
    const name = compact(merchant)
    if (name.length < 2 || name.length > 64 || !/[\u3400-\u9fffA-Za-z]/.test(name) ||
        /[¥<>]|(?:订单|返回|完成|关注|推荐|选择|方式|收款码|信用卡|储蓄卡|借记卡|零钱|余额|花呗|领取|按钮|账单|点击|优惠|查看|广告|通知|提示|服务商|已支付|付款时间|付款码|付款成功|扫一扫|支付结果|积分|奖励|联系|截图|凭证|银行卡|下一步|优惠券|设置|支付有优惠|扫码|商户名称|商家名称|收款方)/.test(name))
      return false
    const labels = body.match(/商户名称|商家名称|商家简称|商户简称|商户全称|商家全称|收款方(?!式)|收款商户|交易对方|支付给|付款给/g) || []
    if (labels.length > 1) return false
    if (labels.length) return body.includes(labels[0] + name)
    // 无字段标题时，仅信任有明显商户特征的名字，避免误把页面按钮当成商户。
    return /(?:店|超市|商场|便利|市场|食堂|咖啡|餐厅|餐饮|饭馆|面馆|快餐|奶茶|茶饮|书屋|小吃|药房|书城|便利购|百货|购物中心|公司|商行|书院|地铁|公交|酒店|饭店|烘焙|书吧|茶馆|医院|诊所|大学|学院|影城|麦当劳|肯德基|星巴克|瑞幸|蜜雪冰城|霸王茶姬|KFC)(?:[（(].+[）)])?$/i.test(name)
  }

  function capture(text, now = new Date()) {
    // 无法形成有效草稿（如验证码、零金额）沿用 Receipt 的报错，避免保存敏感原文。
    text = globalThis.Ledger?.cleanPromos(text) ?? text
    const draft = globalThis.Receipt.parse(text, now)
    const check = reason => ({ draft, eligible: false, reason })
    const raw = text.normalize('NFKC').replace(/[−–—﹣]/g, '-').replace(/[\u200b-\u200f\ufeff]/g, '')
    const body = compact(raw)
    if(/(?:商户全称|商家全称|收单机构|支付方式|付款方式|交易单号)(?:商户全称|收单机构|支付服务机构|支付方式|付款方式|交易单号|商户单号)/.test(body))
      return check('识别到分栏信息，请核对商户和金额。')
    if (!draft.source || !(draft.source === '微信' ? /微信支付|财付通/.test(body) : /支付宝/.test(body)))
      return check('无法明确付款平台。')
    if (draft.kind !== 'expense' || notExpense.test(body) || (globalThis.Ledger?.giftTransaction(raw) ?? /红包/.test(body)))
      return check('仅普通消费支出可以直接保存。')
    const success = /(?:^|[\s:：])(?:微信支付|微信|支付宝|当前状态|交易状态|支付状态)?[\s:：]*(?:支付成功|付款成功|交易成功)(?=$|[\s:：!！¥\d])/m
    if (ambiguous.test(body) || !success.test(raw) || (body.match(/支付成功|付款成功|交易成功/g) || []).length !== 1)
      return check('没有确认是单笔支付成功。')
    if (foreign.test(body)) return check('无法确认是人民币结算。')
    if (!clearMerchant(draft.merchant, body)) return check('请核对收款商户。')

    const today = ymd(now.getFullYear(), now.getMonth() + 1, now.getDate())
    const dates = []
    const moneyText = raw.replace(/(?:^|[^\d])(?:(20\d{2})\s*[-年./]\s*)?(\d{1,2})\s*[-月./]\s*(\d{1,2})(?:日|(?=\s|$))(?=\s*\d{1,2}:\d{2}|[^\d]|$)/g,
      (match, year, month, day, offset, original) => {
        if (!year && !/^\s*\d{1,2}:\d{2}/.test(original.slice(offset + match.length))) return match
        dates.push(ymd(year || now.getFullYear(), +month, +day))
        return ' '
      })
    if (draft.date.slice(0, 10) !== today || dates.some(date => date !== today))
      return check('仅支持当天的消费。')
    if (dates.length && !/\d{1,2}\s*[月./-]\s*\d{1,2}日?\s+\d{1,2}:\d\d/.test(raw))
      return check('请核对交易时间。')
    if (!dates.length && (!/支付成功|付款成功/.test(body) ||
        /详情|账单|凭证|记录|订单号|单号|交易号|状态|时间|日期|历史|年\d|月\d|20\d{2}[-./年]/.test(body)))
      return check('没有明确的当天日期，请核对交易时间。')
    if (!/支付成功|付款成功/.test(body) && !/实付|支付金额|付款金额|支出|实际支付|实际付款/.test(body) && !/-\s*(?:¥|人民币|CNY|RMB)?\s*\d/i.test(moneyText))
      return check('交易成功但付款方向不明确。')

    // 比草稿解析更严格。只允许一个带人民币单位的金额；原价、优惠、余额等数字也会要求人工核对。
    const tokens = moneyText.match(/(?:¥|人民币|RMB|CNY)\s*[+-]?\s*\d[\d,]*(?:\.\d+)?(?:\s*元)?|\d[\d,]*(?:\.\d+)?\s*(?:元|人民币|CNY|RMB)|\d[\d,]*\.\d+/gi) || []
    if (tokens.length !== 1 || !/人民币|¥|元|CNY|RMB/i.test(tokens[0]) ||
        /(?:原价|优惠|立减|抵扣|折扣|减免|应付|手续费|服务费|剩余|可用余额|账户余额|原订单金额|商品金额|订单金额)(?:金额)?[+-]?\d/.test(body))
      return check('请核对唯一的人民币实付金额。')
    const amount = tokens[0].replace(/[,\s]/g, '').match(/\d+(?:\.\d{1,2})?/)
    if (!amount || !Number.isSafeInteger(draft.cents) || draft.cents <= 0 || Math.round(Number(amount[0]) * 100) !== draft.cents)
      return check('请核对实付金额。')
    return { draft, eligible: true, reason: '' }
  }

  // 用账单上的日历字段比较，不受设备时区切换及夏令时影响。
  function seconds(date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(date)
    if (!m) return NaN
    const [, y, mo, d, h, min, sec] = m.map(v => Number(v || 0))
    const time = Date.UTC(y, mo - 1, d, h, min, sec)
    if (mo < 1 || mo > 12 || d < 1 || h > 23 || min > 59 || sec > 59 || new Date(time).getUTCDate() !== d) return NaN
    return time / 1000
  }

  function conflict(rows, r) {
    const prefix = r.source === '微信' ? 'wx:t:' : r.source === '支付宝' ? 'ali:t:' : ''
    if (!prefix) return ''
    const order = typeof r.id === 'string' && r.id.startsWith(prefix) && r.id.length > prefix.length
    const when = seconds(r.date)
    let possible = false
    for (const existing of rows) {
      if (existing.source !== r.source) continue
      if (order && existing.id === r.id) return 'exact'
      if (existing.kind === r.kind && existing.cents === r.cents && Math.abs(when - seconds(existing.date)) <= 300) possible = true
    }
    return possible ? 'possible' : ''
  }

  globalThis.Quick = Object.freeze({ capture, conflict })
})()
