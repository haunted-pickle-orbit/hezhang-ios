/* 微信支付 / 支付宝个人对账表。纯内存解析，金额统一用正整数分。 */
(() => {
  'use strict'

  const categories = Object.freeze([
    '餐饮', '购物', '交通', '住房', '日用', '娱乐', '学习', '医疗', '通讯', '人情', '转账', '收入', '其他'
  ])
  const rules = [
    ['餐饮', /餐饮|餐厅|食堂|早餐|早饭|午餐|午饭|晚餐|晚饭|夜宵|外卖|饿了么|美团餐|小吃|火锅|烧烤|快餐|麻辣烫|面馆|米线|包子|汉堡|麦当劳|肯德基|KFC|瑞幸|咖啡|奶茶|茶饮|茶百道|喜茶|蜜雪|星巴克|霸王茶姬|蛋糕|烘焙|甜品|饮品|零食|水果|美食|餐费/i],
    ['交通', /交通出行|交通费|地铁|公交|乘车|打车|出租车|滴滴|高德|网约车|单车|哈啰|骑行|火车|高铁|铁路|12306|机票|航空|加油|停车|高速费|通行费|充电桩|中石油|中石化/],
    ['住房', /住房|房租|租金|物业|水电|水费|电费|燃气|居家|酒店|民宿|住宿|家装|维修费/],
    ['通讯', /通讯|通信|话费|流量费|宽带|中国移动|中国电信|中国联通/],
    ['医疗', /医疗|医院|门诊|药房|药店|诊所|医药|挂号|体检|医保/],
    ['学习', /学习|教育|学费|书费|书店|图书|考试|课程|文具|打印|教材|培训|校园卡/],
    ['娱乐', /娱乐|电影|影院|游戏|音乐|视频会员|爱奇艺|哔哩哔哩|腾讯视频|优酷|网吧|演出|门票|运动|健身|休闲|旅游|KTV/i],
    ['日用', /日用|百货|超市|便利店|生鲜|买菜|菜场|洗衣|清洁|生活服务|快递|物流|洗护|理发/],
    ['购物', /购物|网购|商场|淘宝|天猫|京东|拼多多|唯品会|闲鱼|抖音商城|服饰|箱包|鞋帽|数码|电子产品|服装|美妆/],
    ['收入', /工资|薪金|奖金|津贴|助学金|奖学金|薪资|利息收入/],
    ['人情', /人情|红包|礼金|随礼|礼物|亲友/],
    ['转账', /转账|转帐|提现|还款|转入余额|转入零钱/]
  ]
  function classify(merchant = '', note = '') {
    const label = merchant + ' ' + note
    for (const [name, match] of rules) if (match.test(label)) return name
    return '其他'
  }

  const text = v => String(v ?? '').replace(/[\uFEFF\u200B]/g, '').trim()
  const key = v => text(v).normalize('NFKC').replace(/[\s"']/g, '').replace(/\((?:人民币|人民币元|元|CNY)\)$/i, '')
  const field = v => /^(?:\/|--?|\(空\)|无)$/.test(text(v)) ? '' : text(v)

  // 仅用固定名称生成付款方式。永不把 OCR、卡号、尾号、持卡人或任意银行名称拼进账本。
  // 第一项为展示名，其余是可在付款字段中识别的常见别名。
  const bankNames = [
    ['农业银行', '中国农业银行', '农行', '中国农行', 'ABC'],
    ['工商银行', '中国工商银行', '工行', '中国工行', 'ICBC'],
    ['建设银行', '中国建设银行', '建行', '中国建行', 'CCB'],
    ['中国银行', '中行', 'BOC'],
    ['交通银行', '交行', 'BOCOM'],
    ['邮储银行', '中国邮政储蓄银行', '邮政储蓄银行', '中国邮储银行', '邮政储蓄', '邮储', 'PSBC'],
    ['招商银行', '招行', 'CMB'],
    ['中信银行', '中信', 'CITIC'],
    ['光大银行', '中国光大银行', '光大'],
    ['华夏银行', '华夏'],
    ['民生银行', '中国民生银行', '民生'],
    ['广发银行', '广东发展银行', '广发'],
    ['平安银行', '平安'],
    ['兴业银行', '兴业'],
    ['浦发银行', '上海浦东发展银行', '浦东发展银行', '浦发'],
    ['浙商银行', '浙商'],
    ['渤海银行'],
    ['恒丰银行'],
    ['北京银行'], ['上海银行'], ['江苏银行'], ['南京银行'], ['宁波银行'], ['杭州银行'],
    ['广州银行'], ['长沙银行'], ['重庆银行'], ['成都银行'], ['徽商银行'], ['中原银行'],
    ['网商银行', '浙江网商银行'], ['微众银行', '深圳前海微众银行']
  ]
  const aliasesByBank = new Map()
  const namedCards = new Map()
  for (const names of bankNames) {
    const bank = names[0]
    for (const name of names) aliasesByBank.set(name, bank)
    for (const type of ['', '储蓄卡', '信用卡']) namedCards.set(bank + type, bank)
  }
  const fundings = Object.freeze([
    '零钱', '零钱通', '余额', '余额宝', '花呗', '储蓄卡', '信用卡', '银行卡', '亲属卡', '亲情卡', '组合支付',
    ...namedCards.keys()
  ])
  const bankOf = funding => namedCards.get(funding) || ''
  function cardType(funding) {
    if (['储蓄卡', '信用卡', '银行卡'].includes(funding)) return funding
    const bank = bankOf(funding)
    return bank ? funding.slice(bank.length) || '银行卡' : ''
  }
  // 旧数据可增加缺少的行名或卡类。任何冲突都保留原选择。
  function fundingUpgrade(previous, incoming) {
    if (!fundings.includes(incoming) || previous === incoming) return ''
    if (!previous) return incoming
    const a = cardType(previous), b = cardType(incoming)
    const old = bankOf(previous), bank = bankOf(incoming)
    if (!a || !b || (old && bank && old !== bank) || (a !== b && a !== '银行卡' && b !== '银行卡')) return ''
    const name = old || bank, type = a === '银行卡' ? b : a
    const result = name && type === '银行卡' ? name : name + type
    return result !== previous ? result : ''
  }
  const fundingColumns = [
    '支付方式', '付款方式', '收/付款方式', '收付款方式', '扣款方式', '付款账户', '支付账户', '扣款账户',
    '付款银行', '扣款银行'
  ]
  const fundingLabel = new RegExp('^(?:' + fundingColumns.join('|') + '):?')
  const issuer = name => aliasesByBank.get(name.replace(/股份有限公司$/, '').toUpperCase()) || ''
  const unknownBank = /^(?:[\u3400-\u9fffA-Za-z]{1,24}银行|农信社|农村信用社|农商行)$/

  function singleFunding(value) {
    const s = value.replace(/^(?:微信支付|支付宝|微信钱包|微信)[-:·]?/, '')
      .replace(/^使用(?=.+(?:支付|付款)$)/, '').replace(/(?:快捷)?(?:支付|付款)$/, '')
    if (/^零钱通(?:\([^()]{1,25}\))?$/.test(s)) return '零钱通'
    if (/^零钱$/.test(s)) return '零钱'
    if (/^余额宝(?:\([^()]{1,25}\))?$/.test(s)) return '余额宝'
    if (/^(?:账户)?余额$/.test(s)) return '余额'
    if (/^(?:蚂蚁)?花呗(?:分期|先享后付)?(?:\((?:分期|免息|\d{1,2}期(?:免息)?)\))?$/.test(s)) return '花呗'
    if (/^亲属卡(?:\([^()]{1,25}\))?$/.test(s)) return '亲属卡'
    if (/^亲情卡(?:\([^()]{1,25}\))?$/.test(s)) return '亲情卡'

    // 只在明确的银行或卡类型周围允许出现卡片标识，号码本身不代表付款方式。
    const card = s.replace(/(?:尾号(?:为)?|卡号)?[:\-]?[\d*xX•·]{4,25}/g, '')
      .replace(/[-·]|\(\)/g, '').replace(/\((储蓄卡|借记卡|信用卡|贷记卡)\)$/, '$1')
      .replace(/^银行卡\(([^()]+)\)$/, '$1')
    const known = issuer(card) || (card.endsWith('卡') && issuer(card.slice(0, -1)))
    if (known) return known
    const match = card.match(/^(.*?)(?:银联|VISA|MasterCard)?(储蓄卡|借记卡|信用卡|贷记卡|银行卡)$/i)
    if (!match) return card !== s && unknownBank.test(card) ? '银行卡' : ''
    const bank = issuer(match[1])
    if (match[1] && !bank && !unknownBank.test(match[1])) return ''
    if (/储蓄|借记/.test(match[2])) return bank + '储蓄卡'
    if (/信用|贷记/.test(match[2])) return bank + '信用卡'
    return bank || '银行卡'
  }

  function fundingOf(value) {
    if (typeof value !== 'string' || value.length > 200) return ''
    const s = key(value).replace(/[\u200c-\u200f]/g, '').replace(/^💳|[>›»]+$/g, '')
    if (!s || /商品|商户|订单|备注|验证码|手机号|还款|提现|账户充值|收款方|收单|收款银行|服务机构|清算机构/.test(s)) return ''
    if (/^组合(?:支付|付款)(?:\(.+\))?$/.test(s)) return '组合支付'
    const parts = s.split(/[+&、]/)
    if (parts.length === 1) return singleFunding(s)
    return parts.every(singleFunding) ? '组合支付' : ''
  }

  function fundingFromText(value) {
    if (typeof value !== 'string' || value.length > 40000) return ''
    const lines = value.split(/\r\n?|\n/).map(key)
    let found = ''
    for (let i = 0; i < lines.length; i++) {
      const label = lines[i].match(fundingLabel)
      if (!label) continue
      if (/^(?:商品(?:说明|名称|描述)?|商[家户](?:名称|全称|简称)?|交易对方|收款方|付款方|备注|交易说明):?$/.test(lines[i - 1] || '')) continue
      const at = lines[i].length === label[0].length ? i + 1 : i
      const raw = at === i ? lines[i].slice(label[0].length) : lines[at]
      const suffix = lines[at + 1] || ''
      const method = (/^(?:银联|VISA|MasterCard)?(?:储蓄卡|借记卡|信用卡|贷记卡)(?:\(|尾号|\d|$)/i.test(suffix) &&
        raw && fundingOf(raw + suffix)) || fundingOf(raw)
      if (!method || (found && found !== method)) return ''
      found = method
    }
    return found
  }

  const aliases = {
    date: ['交易时间', '交易日期时间', '交易日期', '交易创建时间', '付款时间', '支付时间'],
    amount: ['金额', '交易金额', '收支金额', '实付金额', '付款金额'],
    direction: ['收/支', '收支', '收支类型', '收入/支出', '收支方向'],
    merchant: ['交易对方', '交易对方名称', '对方名称', '商户名称', '商家名称'],
    item: ['商品', '商品说明', '商品名称', '交易说明', '商品描述'],
    type: ['交易分类', '交易类型', '类型', '分类'],
    status: ['当前状态', '交易状态', '支付状态', '状态'],
    funding: fundingColumns,
    order: ['交易单号', '交易订单号', '交易号', '微信支付订单号', '支付宝交易号', '订单号'],
    memo: ['备注', '交易备注']
  }

  function origin(value) {
    if (/微信|wechat|weixin|^wx$/i.test(value)) return '微信'
    if (/支付宝|alipay|^ali$|^zfb$/i.test(value)) return '支付宝'
    return ''
  }
  function header(rows, hint) {
    let preamble = ''
    for (let i = 0; i < Math.min(rows.length, 150); i++) {
      const row = rows[i]
      if (!Array.isArray(row)) continue
      const names = row.map(key)
      const cols = {}
      for (const [name, choices] of Object.entries(aliases)) {
        const match = choices.find(v => names.includes(v))
        cols[name] = match ? names.indexOf(match) : -1
      }
      if (cols.date >= 0 && cols.amount >= 0 && cols.direction >= 0 &&
          (cols.merchant >= 0 || cols.item >= 0 || cols.type >= 0)) {
        const signature = names.join('|')
        const ali = /支付宝交易号|交易分类|交易订单号|商品说明|对方账号|收\/付款方式|交易创建时间|商家订单号/.test(signature)
        const wx = /微信支付订单号|当前状态|商户单号|交易单号/.test(signature)
        const source = (ali !== wx ? (ali ? '支付宝' : '微信') : '') || preamble || origin(hint)
        if (!source) throw new Error('无法判断账单来自微信还是支付宝，请选择带原始表头的个人对账文件。')
        return { source, cols, start: i + 1 }
      }
      preamble ||= origin(names.join(' '))
    }
    throw new Error('没有找到交易时间、收支、金额等列，请使用微信或支付宝导出的「用于个人对账」原文件。')
  }

  // 官方时间是北京时间的日历字段，不随查看者设备时区平移。Excel 序号从 1899-12-30 起算。
  const two = n => String(n).padStart(2, '0')
  function dateOf(v) {
    const s = text(v).normalize('NFKC').replace(/^'/, '')
    let dt
    if (v instanceof Date) {
      dt = v
    } else if (/^\d{5}(?:\.\d+)?$/.test(s)) {
      dt = new Date(Math.round((Number(s) - 25569) * 86400) * 1000)
    } else {
      const parts = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?)?$/) ||
        s.match(/^(\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d)(\d\d))?$/)
      if (!parts) return ''
      const [, y, m, d, h, min, sec] = parts.map(v => Number(v || 0))
      dt = new Date(Date.UTC(y, m - 1, d, h, min, sec))
      if (m < 1 || m > 12 || d < 1 || dt.getUTCDate() !== d || h > 23 || min > 59 || sec > 59) return ''
    }
    if (!Number.isFinite(dt.getTime()) || dt.getUTCFullYear() < 1900 || dt.getUTCFullYear() > 2199) return ''
    return dt.getUTCFullYear() + '-' + two(dt.getUTCMonth() + 1) + '-' + two(dt.getUTCDate()) +
      ' ' + [dt.getUTCHours(), dt.getUTCMinutes(), dt.getUTCSeconds()].map(two).join(':')
  }

  function centsOf(v) {
    if (typeof v === 'number') {
      const n = Math.abs(v) * 100
      return Math.abs(n - Math.round(n)) < 1e-6 && Number.isSafeInteger(Math.round(n)) ? Math.round(n) : null
    }
    const s = text(v).normalize('NFKC').replace(/\s/g, '').replace(/^'/, '')
      .replace(/^([+-]?)(?:人民币|CNY|RMB|¥)/i, '$1').replace(/元$/, '')
    const m = s.match(/^[+-]?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2})0*)?$/)
    if (!m) return null
    const cents = Number(m[1].replace(/,/g, '')) * 100 + Number((m[2] || '').padEnd(2, '0'))
    return Number.isSafeInteger(cents) ? cents : null
  }

  function kindOf(dir, type, status, item) {
    // 原订单上“已退款”只表示状态，不能再冲减一次；退款以单列的流水为准。
    if (/退款失败|退款关闭|退款中|退款处理中/.test(status)) {
      if (!/^支(?:出)?$/.test(dir) || /退款/.test(type)) return 'skip'
    } else if (/失败|已取消|已撤销|已作废|已关闭|交易关闭|未支付|待付款|等待付款|未付款|待支付|处理中|等待对方|待收款/.test(status)) {
      return 'skip'
    }
    if (/退款|退回|退还|退货/.test(type) ||
        (!/^支(?:出)?$/.test(dir) && (/退款成功|已退还|已退款|已退回/.test(status) || /^(?:退款|退回)(?:$|[-:： ])/.test(item)))) return 'refund'
    if (/还款|提现|余额宝转入|余额宝转出|零钱通转[入出]|零钱充值|余额充值/.test(type) ||
        /^(?:信用卡|花呗|借呗|白条|网商贷|微粒贷).{0,6}还款/.test(item)) return 'neutral'
    if (/^(?:支出|支|付款)$/.test(dir)) return 'expense'
    if (/^(?:收入|收|收款)$/.test(dir)) return 'income'
    if (/^(?:不计(?:入)?收支|其他|中性|\/|--?)$/.test(dir)) return 'neutral'
    return ''
  }

  function orderOf(v) {
    // Excel 把长流水号转为浮点数会丢尾数，宁可退回到字段匹配。
    if (typeof v === 'number' && (!Number.isSafeInteger(v) || v >= 1e15)) return ''
    const s = field(v).replace(/^'/, '').trim()
    return /^(?:0+|\d+(?:\.\d+)?e[+-]?\d+|null|N\/A)$/i.test(s) ? '' : s
  }

  function parse(rows, sourceHint = '') {
    if (!Array.isArray(rows)) throw new Error('无法读取账单表格。')
    const { source, cols, start } = header(rows, sourceHint)
    const records = []
    const seen = new Map()
    let invalid = 0, skipped = 0
    for (let i = start; i < rows.length; i++) {
      const row = rows[i]
      if (!Array.isArray(row) || !row.some(v => text(v))) continue
      const cell = name => row[cols[name]]
      const dateCell = text(cell('date'))
      if (aliases.date.includes(key(dateCell)) || /^(?:[-=＊*]{3,}|总计|总共|合计|共计|共\s*\d+\s*笔|收入[:：]|支出[:：]|说明[:：]|温馨提示|导出时间)/.test(dateCell)) continue
      const type = field(cell('type')), status = field(cell('status')), item = field(cell('item'))
      const kind = kindOf(key(cell('direction')), type, status, item)
      if (kind === 'skip') { skipped++; continue }
      const date = dateOf(cell('date'))
      const cents = centsOf(cell('amount'))
      if (!date || !kind || cents === null) { invalid++; continue }
      if (!cents) { skipped++; continue }

      const merchant = field(cell('merchant')) || item || type || '未知商户'
      const note = [...new Set([item, field(cell('memo')), /退/.test(status) ? status : '']
        .filter(s => s && s !== merchant))].join(' · ')
      let category = classify(merchant, item + ' ' + type)
      if (kind === 'income' && category === '其他') category = '收入'

      const order = orderOf(cell('order'))
      const prefix = source === '微信' ? 'wx:' : 'ali:'
      let id
      if (order && kind !== 'refund') id = prefix + 't:' + encodeURIComponent(order)
      else {
        // 同一原单可分多次退款。缺少单号时用文件内出现次数保留同秒同额的真实多笔交易。
        const facets = order ? [order, date, cents] : [date, cents, kind, merchant, item]
        const base = prefix + (order ? 'r:' : 'f:') + encodeURIComponent(JSON.stringify(facets))
        const ordinal = (seen.get(base) || 0) + 1
        seen.set(base, ordinal)
        id = base + ':' + ordinal
      }
      const record = { id, source, date, merchant, note, category, kind, cents }
      const funding = fundingOf(cell('funding'))
      if (funding) record.funding = funding
      records.push(record)
    }
    return { source, records, skipped, invalid }
  }

  function merge(previous, incoming) {
    const index = new Map(previous.map(row => [row.id, row]))
    let added = 0, duplicates = 0
    for (const row of incoming) {
      if (index.has(row.id)) {
        duplicates++
        const prev = index.get(row.id)
        const funding = prev.source === row.source && prev.cents === row.cents && prev.kind === row.kind &&
          fundingUpgrade(prev.funding, row.funding)
        if (funding) index.set(row.id, { ...prev, funding })
      }
      else { index.set(row.id, row); added++ }
    }
    return { records: [...index.values()], added, duplicates }
  }

  globalThis.Ledger = Object.freeze({ parse, merge, classify, categories, fundingOf, fundingFromText, fundings, bankOf, cardType, fundingUpgrade })
})()
