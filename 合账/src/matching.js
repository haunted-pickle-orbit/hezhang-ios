// 单笔、截图和表格共用同一套判定。match 只查询，调用方决定是否将本批候选 add 到索引。
;(() => {
  'use strict'
  const text = s => typeof s === 'string' ? s.trim() : ''
  const fresh = () => ({ state: 'new', hit: null, reason: '' })
  const result = (state, hit, reason) => ({ state, hit, reason })

  function orderOf(row, prefix) {
    // 退款常会复用原交易单号，不能拿它来合并分次退款。
    if (row.kind === 'refund') return ''
    const id = text(row.id)
    let order = text(row.order)
    if (id.startsWith(prefix + 't:')) {
      try { order = decodeURIComponent(id.slice(prefix.length + 2)) } catch { return '' }
    }
    order = order.normalize('NFKC').trim()
    if (!order || /^(?:0+|[-/]+|无|未知|null|undefined|N\/A|\d+(?:\.\d+)?e[+-]?\d+)$/i.test(order) ||
        /[*…•\u0000-\u001f]/.test(order)) return ''
    return prefix + 't:' + order
  }

  function merchantOf(row) {
    // 商品、用途、分类及备注均不能补作商户证据。只去掉收款渠道、字段名和排版符号。
    let name = text(row.merchant).normalize('NFKC').toLowerCase()
      .replace(/[\s\u200b-\u200f\ufeff]/g, '').replace(/[−–—﹣]/g, '-')
    const prefix = /^(?:(?:微信支付|财付通|支付宝|支付宝支付|微信|商户消费|商家消费|扫码支付|扫码付款|扫二维码付款|二维码付款|二维码收款|特约商户|商户名称|商家名称|商户全称|收款方|交易对方|消费|付款|支付)[-:·_/]+|(?:支付给|付款给|收款商户)[:\-]?|(?:微信支付|财付通|支付宝)\*)/
    for (let i = 0; i < 3 && prefix.test(name); i++) name = name.replace(prefix, '')
    name = name.replace(/^向(.+)付款$/, '$1')
      .replace(/^luckincoffee[-·]?瑞幸咖啡/, '瑞幸咖啡').replace(/^starbucks[-·]?星巴克/, '星巴克')
      .replace(/^kfc[-·]?肯德基/, '肯德基')
      // 分店名是交易对方的一部分，只统一括号、短横线的写法。
      .replace(/[([]([^()[\]]+(?:店|分部|校区|分院))[)\]]$/, '-$1')
    if (name.length < 2 || !/[\u3400-\u9fffa-z]/.test(name) ||
        /^(?:备注|用途|商品说明|商品名称|商品|付款说明|转账说明|支付说明|订单号|交易单号)[:\-]/.test(name) ||
        /^(?:未知(?:商家|商户)?|未识别(?:商家|商户)?|未填写|未注明|待(?:核对|确认|补充商户)|商户|商家|门店|个人|收款人|收款方|付款方|微信|微信支付|支付宝|财付通|商户消费|商家消费|商家收款码|二维码收款|二维码付款|扫二维码付款|扫码支付|扫码付款|付款码支付|支付成功|付款成功|交易成功|转账|红包|收款|付款|支出|收入|消费|其他|日常消费|餐饮|餐饮美食|早餐|早饭|午餐|午饭|晚餐|晚饭|吃饭|餐费|交通费|生活费|购物|买菜|充值|还款|退款|提现|备注|用途|商品|unknown|null)$/.test(name)) return ''
    return name
  }

  function when(row) {
    const m = /^(\d{4}-\d\d-\d\d)(?:[ T]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/.exec(text(row.date))
    if (!m) return null
    const d = new Date(m[1] + 'T00:00:00Z')
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== m[1]) return null
    const seconds = (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)
    let precision = row.timePrecision
    if (row.needsDate || !m[2] || (!seconds && precision==='estimated') || precision === 'unknown' || precision === 'day') precision = 'day'
    else if (!precision) {
      // 旧版付款页可能直接使用运行时间。列表中缺失的秒和时分则会补零。
      if (!seconds || /仅日期|缺少时间|未识别到时间/.test(row.note || '')) precision = 'day'
      else if (['quick','inbox'].includes(row.via) || /^(?:快捷指令|手动添加|手动补记|单笔详情)/.test(row.note || '')) precision = 'estimated'
      else precision = m[4] && +m[4] ? 'second' : 'minute'
    } else if (precision === 'second' && !m[4]) precision = 'minute'
    else if (!['second','minute','estimated'].includes(precision)) precision = 'day'
    return { day: m[1], seconds, precision }
  }

  function payment(row) {
    const raw = text(row.funding)
    if (!raw) return null
    const ledger = globalThis.Ledger
    const f = ledger?.fundingOf ? ledger.fundingOf(raw) : raw
    if (!f || f === '组合支付') return null
    const bank = ledger?.bankOf?.(f) || f.match(/^(.+银行)(?:储蓄卡|信用卡)?$/)?.[1] || ''
    const card = ledger?.cardType?.(f) || f.match(/(?:信用卡|储蓄卡|银行卡)$/)?.[0] || (bank ? '银行卡' : '')
    // 与余额页采用同一个账户口径。旧版未加载 Accounts 时，按已知扣款行归并借记卡。
    const account = bank && (globalThis.Accounts?.key?.(f) ?? (card === '信用卡' ? f : bank))
    return { bank, type: card || f, card: !!card, account }
  }
  function incompatible(a, b) {
    if (!a || !b) return false
    if (a.bank && b.bank && a.bank !== b.bank) return true
    if (a.card && b.card && (a.type === '银行卡' || b.type === '银行卡')) return false
    return a.type !== b.type
  }

  function describe(row) {
    const prefix = row?.source === '微信' ? 'wx:' : row?.source === '支付宝' ? 'ali:' : row?.source === '银行' ? 'bank:' : ''
    if (!prefix || !Number.isSafeInteger(row.cents) || row.cents <= 0 ||
        !['income','expense','refund','neutral'].includes(row.kind)) return null
    const order = orderOf(row, prefix), id = text(row.id)
    // Ledger.parse 的无单号标识含文件内出现次序，不能合并两个不同序号。
    const file = !order && id.startsWith(prefix) && /^(?:wx|ali):[fr]:.+:[1-9]\d*$/.test(id) ? id : ''
    const time = when(row), pay = payment(row)
    const key = time ? [prefix,row.kind,row.cents,time.day].join('|') : ''
    const bankKey = time && pay?.account ? [pay.account,row.kind,row.cents,time.day].join('|') : ''
    return { row, order, file, key, bankKey, time, name: merchantOf(row), pay }
  }

  const generic = /^(?:银行|支付宝|微信(?:支付)?|银行卡)?(?:收款|入账|到账|转账收入|转账到账|工资|工资收入|薪资|代发工资|利息|活期结息|结息|消费扣款|快捷支付|动账通知|资金变动)$/
  function compare(a,b) {
    if (a.file && b.file && (a.row.kind === 'refund' ||
        a.file.slice(0,a.file.lastIndexOf(':')) === b.file.slice(0,b.file.lastIndexOf(':')))) return null
    const p = a.time.precision, q = b.time.precision
    const dayOnly = p === 'day' || q === 'day'
    const estimated = p === 'estimated' || q === 'estimated'
    const cross = a.row.source !== b.row.source
    const gap = Math.abs(a.time.seconds - b.time.seconds)
    if (!dayOnly && gap > (estimated || cross ? 300 : 60)) return null
    const check = why => result('possible', b.row, why)
    // 银行摘要可能是渠道名或结算方，入账时刻也可能稍晚。不同系统的流水号不能互相证明。
    if (cross && (!a.name || !b.name || a.name !== b.name || generic.test(a.name))) {
      return check('同一银行账户有同日同额的收支，银行摘要和支付平台的交易对方需要核对。')
    }
    if (!a.name || !b.name) return check('同平台有同额记录，商户信息不足，请核对。')
    if (a.name !== b.name) {
      // OCR 可能读错一个字；分钟和金额一致时让用户对照，不能自动合并不同分店。
      if (dayOnly || estimated || Math.floor(a.time.seconds/60) !== Math.floor(b.time.seconds/60) ||
          a.name.length < 4 || a.name.length !== b.name.length ||
          a.name.split('-').slice(1).join('-') !== b.name.split('-').slice(1).join('-')) return null
      let changes = 0
      for (let i=0; i<a.name.length; i++) if (a.name[i] !== b.name[i]) {
        if (++changes > 1 || /[\d东西南北]/.test(a.name[i]+b.name[i])) return null
      }
      return check('金额和时间一致，商户名称相差一个字。')
    }
    if (dayOnly) return check('同日同商户有同额记录，缺少准确时间。')
    if (estimated) return check('同商户有相近的同额记录，时间可能由程序补全。')
    if (incompatible(a.pay,b.pay)) return check('商户、金额和时间相近，但付款方式不同。')
    if (a.row.kind === 'refund') return check('同一笔付款可能分次退款，请核对退款流水。')
    const minute = p === 'minute' || q === 'minute'
    const same = minute ? Math.floor(a.time.seconds / 60) === Math.floor(b.time.seconds / 60) : gap === 0
    if (!same) return check('同商户有同额记录，但交易时间略有不同。')
    if (cross) return result('duplicate',b.row,'银行流水和支付平台记录的账户、交易对方、方向、金额和时间一致。')
    return result('duplicate',b.row,minute ? '平台、商户、收支、金额相同，交易时间在同一分钟。' :
      '平台、商户、收支、金额和交易时间都相同。')
  }

  function index(rows = []) {
    const exact = new Map(), buckets = new Map()
    // 双向查找银行与第三方支付，不以共用一张卡为由把微信和支付宝互相合并。
    const banks = new Map(), platforms = new Map()
    function add(row) {
      const a = describe(row)
      if (!a) return
      const id = a.order || a.file
      if (id && !exact.has(id)) exact.set(id,row)
      if (!a.key) return
      if (a.bankKey) {
        const channel = row.source === '银行' ? banks : platforms
        if (!channel.has(a.bankKey)) channel.set(a.bankKey,[])
        channel.get(a.bankKey).push(a)
      }
      let group = buckets.get(a.key)
      if (!group) buckets.set(a.key,group = { numbered: [], other: [] })
      ;(a.order ? group.numbered : group.other).push(a)
    }
    function match(row) {
      const a = describe(row)
      if (!a) return fresh()
      const hit = exact.get(a.order || a.file)
      if (hit) {
        if (hit.cents !== row.cents || hit.kind !== row.kind) return result('conflict',hit,'同一交易标识的金额或收支方向不同，请核对。')
        return result('duplicate',hit,a.order ? '同平台的订单号、金额及收支方向相同。' : '对账文件中已出现同一笔流水。')
      }
      const group = buckets.get(a.key)
      let strong, weak
      // 两边都有明确订单号但单号不同，即便在同秒付给同一店家，也应保留两笔。
      const candidates = group ? (a.order ? [group.other] : [group.other,group.numbered]) : []
      const other = (row.source === '银行' ? platforms : banks).get(a.bankKey)
      if (other) candidates.push(other)
      for (const list of candidates) {
        for (const b of list) {
          const found = compare(a,b)
          if (!found) continue
          if (found.state === 'duplicate') {
            if (strong && strong.hit !== found.hit) return result('possible',strong.hit,'有多笔同额、同商户的交易时间重合，请逐笔核对。')
            strong = found
          } else if (!weak) weak = found
        }
      }
      return strong || weak || fresh()
    }
    rows.forEach(add)
    return { add, match }
  }
  globalThis.Matching = Object.freeze({ index })
})()
