// 每次只处理一张图片的文字。不调用快捷记账的自动保存逻辑，也不保留识别原文。
;(() => {
  'use strict'
  const invalid = '请选清晰的付款详情或账单截图。'
  const sensitive = '含敏感信息，请只截取账单。'
  const unclear = '金额不清楚，请核对原图。'
  const pad = n => String(n).padStart(2, '0')
  const day = d => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
  const sourceOf = s => ['微信', '支付宝', '银行'].includes(s) ? s : ''
  const kinds = ['expense', 'income', 'refund', 'neutral']
  const labels = new RegExp(['微信支付', '支付宝', '账单详情', '支付成功', '付款成功', '交易成功', '收款成功',
    '交易单号', '交易订单号', '交易号', '交易对方', '商户名称', '商户全称', '商户单号', '收款方', '当前状态',
    '支付时间', '付款时间', '交易时间', '支付方式', '付款方式', '实付金额', '支付金额', '付款金额', '退款金额']
    .map(word => word.split('').join('[ \\t]*')).join('|'), 'g')
  const validOrder = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(s) &&
    /\d/.test(s) && !/^1[3-9]\d{9}$/.test(s)
  const validDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) && BookSchema.validDate(s)
  // 旧版运行结果弹窗可能挡住账单页标题。仅移除开头完整匹配的提示及其按钮。
  const oldAlert = new RegExp('^(?:\\d{1,2}:\\d\\d[ \\t]*e[ \\t]*!{1,2}[ \\t]*\\d{1,3}[ \\t]*\\n\\s*)?(?:' + [
    '未记账。文字中含有敏感信息，请仅截取账单列表。',
    '未记账。检测到单笔详情，请切换到多笔账单列表。',
    '未记账。没有识别到人民币金额。请打开一笔交易的付款成功页或账单详情页，再提取文字。'
  ].map(message => message.normalize('NFKC').split('').join('\\s*')).join('|') + ')\\s*取消\\s*完成[ \\t]*\\n')

  function merchantOf(s) {
    if (typeof s !== 'string') return ''
    const name = s.normalize('NFKC').trim()
    // 防止 OCR 将旁边的付款账户、号码或一整段界面文字放进商户栏。
    if (name.length > 100 || /[\r\n<>@¥]|https?:|电话|手机|尾号|卡号|条形?码|二维码|订单号|单号|验证码|密码|(?:\d[ \t\-*]*){4}/i.test(name)) return ''
    return name
  }

  function orderOf(r, input) {
    if (!validOrder(r.order)) return ''
    if (!r.wxDetail) return r.order
    // 右栏缺失交易单号时，底部退款条码也可能形似微信订单号。只认对应字段或已对齐的右栏。
    const compact = input.replace(/\s/g, '')
    if (compact.match(/交易单号:?(42\d{26})(?!\d)/)?.[1] === r.order) return r.order
    if (!/商品(?:说明)?商户全称收单机构(?:支付|付款)方式交易单号/.test(compact)) return ''
    const lines = input.split('\n').map(line => line.replace(/\s/g, '')).filter(Boolean)
    const at = lines.findIndex(line => /\d{1,2}:\d\d:\d\d/.test(line))
    return at >= 0 && Ledger.fundingOf(lines[at + 4]) && lines[at + 5] === r.order ? r.order : ''
  }

  function normalize(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 40000) throw Error(invalid)
    const s = text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\r\n?/g, '\n')
      .replace(/[−–—﹣]/g, '-').replace(labels, word => word.replace(/\s/g, ''))
      .replace(/帐单/g, '账单').replace(/商尸(?=全称|名称|单号)/g, '商户').replace(/支[村忖](?=宝|成功|方式|时间)/g, '支付')
      .replace(/(\d)[ \t]*[:∶][ \t]*(?=\d\d)/g, '$1:')
      .replace(/(\d)[ \t]*[.。][ \t]*(?=\d)/g, '$1.')
      .replace(/(\d\.\d)[ \t]+(\d)(?![\d:/年月日])/g, '$1$2')
      .replace(/(\d)[ \t]*([年月])[ \t]*(?=\d)/g, '$1$2').replace(/(\d)[ \t]+日/g, '$1日')
      .trim().replace(/^\d{1,2}:\d\d(?::\d\d)?[ \t]*(?:(?:[345]G|LTE|Wi-?Fi)[ \t]*)?(?:\d{1,3}%[ \t]*)?\n/i, '')
      .replace(oldAlert, '')
    const compact = s.replace(/\s/g, '')
    if (/密码|口令|验证码|校验码|安全码|身份证|银行卡号|手机号|联系电话|OTP|CVV|CVC/i.test(compact) ||
        /(?:^|[^\d])1[3-9]\d{9}(?!\d)/.test(s.replace(/[ \t-]/g, '')) ||
        /(?:^|\n)[ \t]*\d{4}(?:[ \t-]+\d{4}){3}(?:[ \t-]+\d{3})?[ \t]*(?:\n|$)/.test(s) ||
        /(?:银行卡|储蓄卡|信用卡|卡号|借记卡)[:(]*[\d-]{12,}/.test(compact)) throw Error(sensitive)
    if (/[€$£₩]|美元|欧元|日元|港币|港元|外币|汇率|USD|HKD|JPY|EUR/i.test(compact))
      throw Error('请只选择人民币账单。')
    // 不把 O、I 等当作数字，也不把间隔的两个整数拼成一个金额。
    if (/(?:¥|[+-])\s*[\d.,]*[OoIl][\d.,]|(?:¥|[+-])\s*\d+[ \t]+\d+(?:\.\d+)?(?:元|$)/m.test(s)) throw Error(unclear)
    return s
  }

  function parse(text, now = new Date(), meta = null) {
    const s = Ledger.cleanPromos(normalize(text))
    if(Balances.isAccountScreen(s))throw Error('这是账户页，请识别余额。')
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const relative = new Set()
    // 相册中的「今天」相对于截图日期。这里只给出候选日期，交给用户确认。
    const input = s.replace(/(今天|昨天|前天)(?=\s|(?:上午|中午|下午|晚上)?\d{1,2}:\d\d|$)/gm, word => {
      const d = new Date(base)
      d.setDate(d.getDate() - ['今天', '昨天', '前天'].indexOf(word))
      relative.add(day(d))
      return day(d) + ' '
    })
    let draft
    try {
      // Receipt 对无日期的即时付款默认取当前时间。相册入口只允许用日历日期占位。
      const originalCards = Movements.parse(input,base) || BankSpend.parse(s, now) || IncomeCapture.parse(s, now) || AliCards.parse(s, base)
      draft = originalCards || Capture.recognize(input, base).draft
    } catch (err) {
      const message = String(err.message || '')
      if (/敏感|密码|验证/.test(message)) throw Error(sensitive)
      if (/退款|失败|未完成|状态/.test(message)) throw Error('请核对交易状态。')
      if (/金额/.test(message)) throw Error(unclear)
      throw Error(invalid)
    }
    const list = draft.type === 'list'
    if (!list && !/账单|凭证|支付|付款|收款|交易|实付|实收|退款|转账|充值|提现|转入|转出|财付通|商户名称|商户全称/.test(input))
      throw Error(invalid)
    // 微信详情有时只有顶部店名，缺少「商品」「商户全称」。仅在同笔同金额时采用单笔解析的店名。
    if (draft.wxDetail && !draft.merchant) {
      try {
        const single = Receipt.parse(input, base)
        if (single.cents === draft.cents && single.kind === draft.kind) draft.merchant = single.merchant
      } catch {}
    }
    const rows = (list ? draft.rows : [draft]).map(r => {
      if (!Number.isSafeInteger(r.cents) || r.cents <= 0 || !kinds.includes(r.kind)) throw Error(unclear)
      let date = r.date, needsDate = !!r.needsDate
      if (!list && (needsDate || date === day(base) + ' 00:00:00')) {
        const calendar = input.match(/(?:^|[^\d])(?:(20\d\d)[年./-])?(\d{1,2})[月/-](\d{1,2})(?:日|(?=\s|$))/)
        const dotted = /(?:^|[^\d])20\d\d\.\d{1,2}\.\d{1,2}(?!\d)/.test(input)
        if (!calendar && !dotted) {
          date = day(base) + ' 00:00:00'
          needsDate = true
        } else if (calendar) {
          const [, year, m, d] = calendar
          const prior = +m * 100 + +d > (base.getMonth() + 1) * 100 + base.getDate()
          date = [year || base.getFullYear() - Number(prior), pad(+m), pad(+d)].join('-') + ' 00:00:00'
          needsDate = false
        }
      }
      if (!validDate(date)) throw Error('请核对交易日期。')
      const order = orderOf(r, input)
      // 相册里相对日期的基准是截图日，操作按钮的基准是当前日。
      let offset = r.relativeDays
      if (offset == null && relative.has(date.slice(0, 10))) {
        offset = (Date.parse(day(base)) - Date.parse(date.slice(0, 10))) / 86400000
      }
      if (meta) {
        const info = evidence(draft, r, input)
        if(!list||draft.rows.length===1&&!draft.skipped){
          const after=AfterBalance.parse(s,{...r,...info})
          if(after)info.afterBalance=after
        }
        meta.push({ ...info, ...(offset != null ? { relativeDays: offset } : {}) })
      }
      return {
        source: sourceOf(r.source), merchant: merchantOf(r.merchant), cents: r.cents, kind: r.kind,
        date, needsDate: needsDate || offset != null, order,
        ...(Ledger.fundings.includes(r.funding) ? { funding: r.funding } : {})
      }
    })
    if (!rows.length) throw Error(invalid)
    return { rows, skipped: draft.skipped || 0 }
  }

  // 不保存图像、识别原文或卡号。仅带出影响是否可以免核对的证据。
  function evidence(draft, r, input) {
    if(Finance.isMove(r))return {type:r.type,fromAccount:r.fromAccount,toAccount:r.toAccount,feeCents:r.feeCents,
      timePrecision:r.timePrecision,confident:r.confident,reason:r.reason}
    const detail=draft.type!=='list'||draft.rows.length===1&&!draft.skipped?Finance.evidence(input,r):{}
    if(draft.incomeCards||draft.bankCards)return {...detail,timePrecision:r.timePrecision||'unknown',confident:!!r.confident&&!!r.funding}
    const time = (r.date || '').slice(11)
    const hasSeconds = time && input.includes(time)
    const timePrecision = r.needsDate ? 'unknown' : time === '00:00:00' && !hasSeconds ? 'day' :
      hasSeconds ? 'second' : 'minute'
    const body = input.replace(/\s/g, '')
    const card = !!(draft.cards || draft.aliCards)
    const list = draft.type === 'list'
    const cardOrList = card || list
    const unsafe = Ledger.giftTransaction(cardOrList ? r.merchant : input) || /待付|支付中|待确认|失败|交易关闭|未成功|已取消|退款中|已退款|已退还|已退全款|撤销|转账|转帐|充值|提现|理财|还款|分期|代付|合并支付|组合支付/.test(cardOrList ? (r.merchant || '') + (r.funding || '') : body) ||
      /汇率|外币|美元|港币|港元|欧元|日元|境外|跨境|[€$£₩]|USD|HKD|JPY|EUR/i.test(body)
    const signed = /(?:^|[^\d])[-−﹣–—]\s*¥?\s*\d+(?:[,.]\d+)*|支出[:¥\s]*\d/.test(input)
    const promo = /原价|订单金额|应付|立减|折扣|优惠金额|减免|手续费|抵扣/.test(body)
    const paidFields = [...input.matchAll(/(?:实付|实际支付|实际付款|实际扣款)(?:金额)?[\s:：¥￥]*([\d,]+(?:\.\d{1,2})?)(?![\d.])/g)]
    const paid = paidFields.length===1&&Math.round(Number(paidFields[0][1].replace(/,/g,''))*100)===r.cents
    const success = /支付成功|付款成功|交易成功|已支付/.test(body)
    const evidence = card ? !!r.funding || !!draft.aliCards : list ? !r.unsigned :
      success && (paid || !promo && !paidFields.length) && (signed || paid || /(?:付款金额|支付金额)[:¥]*\d/.test(body) || /付款成功|支付成功/.test(body) && /[¥元]/.test(body))
    const received = list && r.kind === 'income' && !r.unsigned && !!Accounts.cashKey(r.funding) &&
      !/转入|转出|融资|借款|贷款|冲正|赎回|提现|收益预估/.test(r.merchant)
    if(r.kind==='refund')return {...detail,timePrecision,confident:!!detail.refundSuccess}
    return { ...detail,timePrecision, confident: !!(evidence && !unsafe && (r.kind === 'expense' || received)) }
  }

  function materialize(row, batch, id, book) {
    const { kind, date, cents, order, funding } = row
    const source = sourceOf(row.source), merchant = row.fileId?row.merchant.trim():merchantOf(row.merchant)
    if (!source || !merchant || !validDate(date) || !Number.isSafeInteger(cents) || cents <= 0 || !kinds.includes(kind))
      throw Error('请核对平台、商户、金额和日期。')
    // 同一原单可多次退款。其他交易与对账文件沿用相同的订单标识。
    const exact = kind !== 'refund' && validOrder(order)
    const key = exact ? (source === '微信' ? 'wx:t:' : source === '银行' ? 'bank:t:' : 'ali:t:') + encodeURIComponent(order) : 'list:' + id
    return Finance.record({
      id: key, batch, via: 'list', source, merchant, kind, cents, date,
      category: kind === 'expense' ? BookSchema.category(book, merchant) : kind === 'income' ? '收入' : Ledger.classify(merchant),
      note: '相册识别' + (date.endsWith(' 00:00:00') ? ' · 仅日期' : ''),
      ...(['minute','second','day','estimated','unknown'].includes(row.timePrecision) ? {timePrecision:row.timePrecision} : {}),
      ...(typeof row.photoKey==='string' && /^[a-f0-9]{64}-\d{1,4}$/.test(row.photoKey) ? {photoKey:row.photoKey} : {}),
      ...(Ledger.fundings.includes(funding)||Finance.custom(funding) ? { funding } : {})
    },row,'相册截图')
  }
  globalThis.PhotoBatch = Object.freeze({ parse, materialize, evidence })
})()
