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
    ['人情', /人情|礼金|随礼|礼物|亲友/],
    ['转账', /转账|转帐|提现|还款|转入余额|转入零钱/]
  ]
  function classify(merchant = '', note = '') {
    const label = merchant + ' ' + note
    if (label.includes('红包') && giftTransaction(merchant + '\n' + note)) return '人情'
    for (const [name, match] of rules) if (match.test(label)) return name
    return '其他'
  }

  // 只移除完整的营销短句。用白名单约束其中的词，不能从“领”一路删到下一笔的“红包”。
  const promoWords = /本次奖励|支付奖励|本次福利|支付有礼|支付有优惠|支付后|付款后|推荐|广告|推广|活动|奖励|福利|惊喜|恭喜你|恭喜您|你有|您有|还有|已为你准备|专属|新人|新客|本周|每周|今日|今天|天天|每天|每日|下次|到店支付|到店付款|到店|消费|外卖|购物|通用|商家|支付宝|微信支付|花呗|付款|支付|红包|最高|最大|至高|随机|大额|现金|可抵|可减|立减|满减|限时|限量|即将过期|等你领|等您领|待领取|待使用|去看看|去领取|立即领取|点击领取|马上领取|免费领取|去使用|立即使用|去领|再领|可领取|可领|领取|领|扫码|签到|抽取|抽|可用|可得|有机会得|去抢|抢|得|个|张|¥?\d{1,5}(?:\.\d{1,2})?元?|[!·,:。>›»→~|]/g
  const promoStart = /本次奖励|支付奖励|本次福利|支付有礼|支付有优惠|广告|推广|你有|您有|领(?:取)?(?:本周|到店|最高|支付|红包)|天天领|最高可领|红包待领取/
  const button = /^(?:去看看|去领取|去使用|立即领取|点击领取|马上领取|立即使用|去抢|去领)[!>›»→]*$/
  function banner(s) {
    if (s.length > 100 || !s.includes('红包') || /\d{6}|红包.*红包/.test(s) || s.replace(promoWords, '')) return false
    if (/^[¥\d]/.test(s) && !/^¥?\d+(?:\.\d+)?元红包/.test(s)) return false
    if (/^(?:支付宝|微信)?红包(?:抵扣|立减|减免|优惠|[¥\d.元]*去看看)/.test(s)) return false
    // “领取红包”也可能是真实入账，只有带营销提示、面额上限或操作按钮时才移除。
    return /奖励|福利|广告|推广|支付有礼|支付有优惠|去看看|去领|去使用|去抢|立即|点击|马上|免费|限时|待领取|待使用|等[你您]领|即将过期|最高|至高|天天领|每天领|每日领|再领|可领|领(?:本周|到店|支付|消费)|领\d+(?:\.\d+)?元红包|领红包$/.test(s)
  }
  function cleanPromos(input) {
    if (typeof input !== 'string' || input.length > 40000 || !/红[\s\u200b-\u200f\ufeff]*包/.test(input)) return input
    const lines = input.split(/\r\n?|\n/)
    const compact = lines.map(s => s.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g, ''))
    const output = []
    for (let i = 0; i < lines.length; i++) {
      // OCR 可能把奖励标题、红包面额和按钮分在不同的行，也可能把奖励横幅接在付款方式后面。
      const line = compact[i]
      if (!line || (!line.includes('红') && !promoStart.test(line) && !/^(?:最高|领取|再领|领|到店支付|本周)$/.test(line))) {
        output.push(lines[i]); continue
      }
      const at = line.search(promoStart)
      const suffix = at > 0 && !/(?:已|收到|发给|叫|店名:?|商[户家]名称:?|收款方:?)$/.test(line.slice(0,at))
      let cut = -1, end = i, s = ''
      for (let j = i; j < lines.length && j < i + 5; j++) {
        s += compact[j]
        if (s.length > line.length + 100) break
        // 不能吞掉横幅前后的独立实付金额、平台或下一笔商户名。
        if (j > i && !button.test(compact[j]) && !/红包|最高|等你领|待领取|领$/.test(compact[j])) continue
        if (j > i && line.includes('红包') && compact[j].includes('红包')) break
        if (banner(s)) cut = 0
        else if (suffix && banner(s.slice(at))) cut = at
        else continue
        end = j
      }
      if (cut < 0) output.push(lines[i])
      else {
        // 面额单独一行时，只吸收明确的营销面额，仍保留带收支方向或实付标签的金额。
        const caption = compact.slice(i,end+1).join('').slice(cut)
        if (/推广|奖励|待领取|即将过期|广告|最高|至高/.test(caption) && !/\d/.test(caption) &&
            /^¥?\d{1,5}(?:\.\d{1,2})?元?$/.test(compact[end+1] || '')) end++
        if (cut) {
          const raw = lines[i].normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '')
          output.push(raw.slice(0, [...raw.matchAll(/\S/g)][cut].index).trimEnd())
        }
        i = end
      }
    }
    return output.join('\n')
  }

  function giftTransaction(value) {
    if (typeof value !== 'string' || !/红[\s\u200b-\u200f\ufeff]*包/.test(value)) return false
    const body = cleanPromos(value).normalize('NFKC').replace(/[ \t\u200b-\u200f\ufeff]/g, '')
    // 真实红包有收发动作、交易类型或独立名称。“红包便利店”“红包抵扣”都不代表发红包。
    return /(?:^|[\n:·(,]|交易(?:类型|对方|分类)|商品(?:说明)?|收款方|商户名称|付款给|支付给)(?:微信(?:支付)?|支付宝|拼手气|普通|群|单个|转账)?红包(?=$|[\n():,·¥+\-]|\d|来自|发给|已领取|已退|收入|支出|已?到账|退回|退款|支付成功|付款成功|使用|对方|金额|详情)/m.test(body) ||
      /(?:收到了?|已领|领取了?|发出|发送|发放|发了?|收取)(?:微信|支付宝|群|拼手气|普通|[^¥\n]{1,20}的)?红包(?=$|[\n:·¥+\-]|\d|来自|给|成功|已领取|已退|收入|支出|已?到账|退回|退款|金额)/m.test(body)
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
  // 方向相反的字段属于交易对方。只接受完整列名，不匹配「商户收款账户」「收单机构」等。
  const fundingRoles = {
    shared: ['收/付款方式', '收付款方式', '收/付款账户', '收付款账户'],
    expense: ['支付方式', '付款方式', '扣款方式', '付款账户', '支付账户', '扣款账户', '转出账户',
      '付款银行', '扣款银行', '付款银行卡', '扣款银行卡', '支付银行卡', '扣款卡'],
    income: ['到账方式', '入账方式', '收款方式', '到账账户', '入账账户', '收款账户', '转入账户',
      '到账银行', '收款银行', '到账银行卡', '收款银行卡', '转入银行卡'],
    refund: ['退款去向', '退款方式', '退款账户', '退款到账账户', '退回账户', '退至']
  }
  const roleOf = new Map()
  for (const [role, names] of Object.entries(fundingRoles)) for (const name of names) roleOf.set(name, role)
  const fundingLabels = Object.freeze([...roleOf.keys()].sort((a, b) => b.length - a.length))
  const fundingLabel = new RegExp('^(' + fundingLabels.join('|') + '):?')
  const accountKey = value => key(value).replace(/帐/g, '账')
  // 对账表的商品说明和备注有时也带有卡片标识。先清理再生成无订单号交易的去重键。
  const cardSuffix = /((?:银行|工行|农行|建行|中行|招行|交行|邮储|储蓄卡|借记卡|信用卡|贷记卡|银行卡))\s*[-:：]?\s*[(（]?\s*(?:(?:尾号|卡号)(?:为)?[:：]?\s*)?[*xX•·]{0,16}\s*[\d０-９]{4,19}[)）]?/g
  const description = value => field(value).replace(cardSuffix, '$1')
    .replace(/[(（]?(?:卡号|尾号)(?:为)?\s*[:：]?\s*[*xX•·]{0,16}\s*[\d０-９]{4,19}[)）]?/g, '').trim()
  const issuer = name => aliasesByBank.get(name.replace(/股份有限公司$/, '').toUpperCase()) || ''
  const unknownBank = /^(?:[\u3400-\u9fffA-Za-z]{1,24}银行|农信社|农村信用社|农商行)$/

  function singleFunding(value) {
    const s = value.replace(/^(?:微信支付|支付宝|微信钱包|微信)\(([^()]+)\)$/, '$1')
      .replace(/^(?:微信支付|支付宝|微信钱包|微信)[-:·]?/, '')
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
    if (!s || /商品|商户|商家|订单|备注|验证码|手机号|还款|提现|账户充值|收款方|收单|收款银行|服务机构|清算机构/.test(s)) return ''
    if (/^组合(?:支付|付款)(?:\(.+\))?$/.test(s)) return '组合支付'
    const parts = s.split(/[+&、]/)
    if (parts.length === 1) return singleFunding(s)
    return parts.every(singleFunding) ? '组合支付' : ''
  }

  // 先选与收支方向对应的字段。只有较具体的银行名和卡类可以互补，冲突时保持未知。
  function fundingFor(entries, kind) {
    const priority = kind === 'income' ? ['income', 'shared'] :
      kind === 'refund' ? ['refund', 'income', 'shared', 'expense'] : ['expense', 'shared']
    let rank = Infinity, found = '', conflict = false
    for (const [label, method] of entries) {
      const next = label ? priority.indexOf(roleOf.get(label)) : priority.length
      if (next < 0 || next > rank) continue
      if (next < rank) { rank = next; found = ''; conflict = false }
      if (!fundings.includes(method)) { conflict = true; continue }
      if (!found || found === method) { found = method; continue }
      const better = fundingUpgrade(found, method)
      if (better) found = better
      else if (!fundingUpgrade(method, found)) conflict = true
    }
    return conflict ? '' : found
  }

  function fundingFromText(value, kind = 'expense') {
    if (typeof value !== 'string' || value.length > 40000) return ''
    const lines = value.split(/\r\n?|\n/).map(accountKey)
    const entries = []
    for (let i = 0; i < lines.length; i++) {
      const label = lines[i].match(fundingLabel)
      if (!label) continue
      if (/^(?:商品(?:说明|名称|描述)?|商[家户](?:名称|全称|简称)?|交易对方|收款方|付款方|备注|交易说明):?$/.test(lines[i - 1] || '')) continue
      const at = lines[i].length === label[0].length ? i + 1 : i
      const raw = at === i ? lines[i].slice(label[0].length) : lines[at]
      const suffix = lines[at + 1] || ''
      const method = (/^(?:银联|VISA|MasterCard)?(?:储蓄卡|借记卡|信用卡|贷记卡)(?:\(|尾号|\d|$)/i.test(suffix) &&
        raw && fundingOf(raw + suffix)) || fundingOf(raw)
      entries.push([label[1], method])
    }
    return fundingFor(entries, kind)
  }

  const aliases = {
    date: ['交易时间', '交易日期时间', '交易日期', '交易创建时间', '付款时间', '支付时间'],
    amount: ['金额', '交易金额', '收支金额', '实付金额', '付款金额'],
    direction: ['收/支', '收支', '收支类型', '收入/支出', '收支方向'],
    merchant: ['交易对方', '交易对方名称', '对方名称', '商户名称', '商家名称'],
    item: ['商品', '商品说明', '商品名称', '交易说明', '商品描述'],
    type: ['交易分类', '交易类型', '类型', '分类'],
    status: ['当前状态', '交易状态', '支付状态', '状态'],
    order: ['交易单号', '交易订单号', '交易号', '微信支付订单号', '支付宝交易号', '订单号'],
    original: ['原交易单号','原交易号','原订单号','原支付单号','原支付订单号'],
    refund: ['退款单号','退款交易号','退款订单号','退款交易单号'],
    fee: ['手续费','提现手续费','服务费','转账手续费'],
    net: ['实际到账金额','实际到账','到账金额'],
    memo: ['备注', '交易备注']
  }

  function origin(value) {
    if (/微信|wechat|weixin|^wx$/i.test(value)) return '微信'
    if (/支付宝|alipay|^ali$|^zfb$/i.test(value)) return '支付宝'
    return ''
  }
  function header(rows, hint, detailed) {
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
        const wx = names.some(n=>/^(?:微信支付订单号|当前状态|商户单号|交易单号)$/.test(n))
        const source = (ali !== wx ? (ali ? '支付宝' : '微信') : '') || preamble || origin(hint)
        if (!source) throw new Error('无法判断账单来自微信还是支付宝，请选择带原始表头的个人对账文件。')
        const accounts = []
        for (const [j, name] of names.entries()) {
          let label = accountKey(name)
          if (detailed) {
            if (/^(?:提现账户|充值方式|资金来源|转出方|转出银行卡)$/.test(label)) label = '转出账户'
            if (/^(?:提现至|提现到|充值至|充值到|转入方|转入银行卡)$/.test(label)) label = '转入账户'
          }
          if (roleOf.has(label)) accounts.push([j, label])
        }
        return { source, cols, accounts, start: i + 1 }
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

  function internalTransfer(value) {
    const s = key(value).replace(/帐/g, '账').replace(/[-·:]/g, '')
    return /提现|(?:零钱通?|余额宝?)(?:自动)?(?:充值|转入|转出)|(?:充值到?|转入|转出至?)(?:微信|支付宝)?(?:零钱通?|余额宝?)/.test(s) ||
      /(?:信用卡|花呗|借呗|白条|网商贷|微粒贷).{0,6}还款/.test(s) ||
      /(?:本人|自己|同名|自有)(?:银行)?(?:账户|银行卡|卡)?(?:间|之间)?(?:互转|转账|转入|转出)|转(?:至|到|入)(?:本人|自己|同名)(?:账户|银行卡)|账户互转/.test(s)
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
    if (/还款/.test(type) || internalTransfer(type) || internalTransfer(item)) return 'neutral'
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
  function usableOrder(v) {
    const order=orderOf(v)
    return /[*…•\u0000-\u001f]|\.{3,}|^(?:未知|undefined)$/i.test(order) ? '' : order
  }

  function precisionOf(value, date) {
    const raw = key(value)
    if (value instanceof Date || /^\d{5}(?:\.\d+)?$/.test(raw))
      return date.endsWith(' 00:00:00') ? 'day' : date.endsWith(':00') ? 'minute' : 'second'
    if (raw.match(/:/g)?.length === 2 || /^\d{14}$/.test(raw)) return 'second'
    return raw.includes(':') ? 'minute' : 'day'
  }

  // 只在本方付款或到账列内取尾号。保留与本机账户匹配所需的摘要，不保留号码。
  function cardEvidence(record, methods) {
    const priority = record.kind === 'expense' ? ['expense','shared'] :
      record.kind === 'income' ? ['income','shared'] : ['refund','income','shared']
    for (const role of priority) {
      const entries = methods.filter(([label])=>roleOf.get(label) === role)
      if (!entries.length) continue
      if (entries.length>1 && !fundingFor(entries,record.kind)) record.accountConflict=true
      const tails = new Set()
      for (const [,method,raw] of entries) {
        if (method && !cardType(method)) continue
        const normalized = key(raw)
        if (/对方|收单|商家|商户|信用卡|贷记卡/.test(normalized)) continue
        const tail = normalized.match(/(?:尾号(?:为)?[:]?|\(|[*•xX]{2,}|卡)(\d{4})\)?$/)?.[1]
        if (tail) tails.add(tail)
      }
      if (tails.size > 1) record.accountConflict = true
      if (tails.size === 1 && globalThis.Matching) record.tailHash = Matching.fingerprint('card:' + [...tails][0])
      break
    }
  }

  // 显式启用的导入路径才增加字段，原始 CSV/XLSX 解析接口仍可独立使用。
  function details(record,cell,methods,type,item,status,order) {
    const state = key(status)
    record.product = item.slice(0,120)
    record.timePrecision = precisionOf(cell('date'),record.date)
    const success = /^(?:成功|已到账|已转入|已转出|已收款|已入账|已收钱|已支付|已完成|已存入|已退款|已退回|已退还|部分退款|(?:交易|付款|支付|转账|收款|收钱|充值|提现|退款|到账|转入|转出|扣款)成功)(?:$|[(,])/.test(state)
    record.status = success ? 'success' : 'unknown'
    record.confident = success
    record.type = record.kind
    if (record.kind === 'refund') {
      record.refundSuccess = success && /退款|已退还|已退回/.test(state)
      const refund = usableOrder(cell('refund'))
      if (order && globalThis.Matching) record.originalHash = Matching.fingerprint(order)
      if (refund && globalThis.Matching) {
        record.refundHash = Matching.fingerprint(refund)
        record.orderHash = record.refundHash
      }
    } else if (order && globalThis.Matching) {
      record.orderHash = Matching.fingerprint(order)
    }
    // 共享列的含义随流向改变，不能同时给转出与转入填同一张卡。
    const label = type+' '+item
    const intoBank = /提现/.test(label)
    const destination=([k,f])=>roleOf.get(k)==='shared' && intoBank && !['余额','零钱','余额宝','零钱通'].includes(f)
    const from = fundingFor(methods.filter(m=>!destination(m)),'expense')
    const to = fundingFor(methods.filter(m=>roleOf.get(m[0])!=='shared'||destination(m)),'income')
    // 普通转账记录的收款人可能是他人，不能据对方银行名称推断本人账户间流转。
    const flow = record.kind!=='refund' && globalThis.Movements?.identify(label,
        record.kind==='income'?'':from,record.kind==='expense'?'':to)
    if (flow) {
      if(!flow.toAccount&&flow.fromAccount&&/本人账户转账|同名转账|内部转账/.test(label)&&
         /^(?:微信)?零钱通$|^(?:支付宝)?余额宝$/.test(record.merchant))flow.toAccount=fundingOf(record.merchant)
      Object.assign(record,flow)
      record.category='转账'
      if (!flow.fromAccount || !flow.toAccount || flow.fromAccount===flow.toAccount) record.confident=false
      if (flow.fromAccount && flow.fromAccount===flow.toAccount) {
        record.toAccount=''
        record.accountConflict=true
      }
      const rawFee=field(cell('fee')), rawNet=field(cell('net'))
      const fee=rawFee ? centsOf(rawFee) : 0
      const net=rawNet ? centsOf(rawNet) : record.cents
      // 主金额已含手续费时按实到金额流转，手续费单列。无法解释差额时保留核对。
      if (fee===null || net===null || !net || (net!==record.cents && net+fee!==record.cents) ||
          /手续费|服务费/.test(label) && !rawFee && !/免手续费|免服务费/.test(label)) {
        record.confident=false
        record.reason='请核对手续费和实际到账金额'
      } else if (fee) {
        record.cents=net
        record.feeCents=fee
      }
    } else if (record.kind!=='neutral') {
      cardEvidence(record,methods)
      const account=globalThis.Accounts?.cashKey?.(record.funding)||''
      if (record.kind==='expense') record.fromAccount=account
      else record.toAccount=account
    }
  }

  function parse(rows, sourceHint = '', detailed = false) {
    if (!Array.isArray(rows)) throw new Error('无法读取账单表格。')
    const { source, cols, accounts, start } = header(rows, sourceHint, detailed)
    const records = []
    const seen = new Map()
    let invalid = 0, skipped = 0
    for (let i = start; i < rows.length; i++) {
      const row = rows[i]
      if (!Array.isArray(row) || !row.some(v => text(v))) continue
      const cell = name => row[cols[name]]
      const dateCell = text(cell('date'))
      if (aliases.date.includes(key(dateCell)) || /^(?:[-=＊*]{3,}|总计|总共|合计|共计|共\s*\d+\s*笔|收入[:：]|支出[:：]|说明[:：]|温馨提示|导出时间)/.test(dateCell)) continue
      const type = description(cell('type')), status = description(cell('status')), item = description(cell('item'))
      const kind = kindOf(key(cell('direction')), type, status, item)
      if (kind === 'skip' || detailed && /未成功|未完成|待处理|待入账|待到账|待确认|暂未|将到账|未到账|已拒绝|预授权|已失效|已过期/.test(key(status))) { skipped++; continue }
      const date = dateOf(cell('date'))
      const cents = centsOf(cell('amount'))
      if (!date || !kind || cents === null) { invalid++; continue }
      if (!cents) { skipped++; continue }

      const merchant = description(cell('merchant')) || item || type || '未知商户'
      const note = [...new Set([item, description(cell('memo')), /退/.test(status) ? status : '']
        .filter(s => s && s !== merchant))].join(' · ')
      let category = classify(merchant, item + ' ' + type)
      if (kind === 'income' && category === '其他') category = '收入'

      const order = !detailed ? orderOf(cell('order')) : kind==='refund' && field(cell('original'))
        ? usableOrder(cell('original')) : usableOrder(cell('order'))
      const prefix = source === '微信' ? 'wx:' : 'ali:'
      let id
      if (order && kind !== 'refund') id = prefix + 't:' + encodeURIComponent(order)
      else {
        // 同一原单可分多次退款。缺少单号时用文件内出现次数保留同秒同额的真实多笔交易。
        const facets = order ? [order, date, cents] : [date, cents, kind, merchant, item]
        // 两份文件可能各自只包含其中一次分次退款，不能让各自的第 1 行共享标识。
        const refund = detailed && kind==='refund' && usableOrder(cell('refund'))
        if (refund) facets.push(refund)
        const base = prefix + (order ? 'r:' : 'f:') + encodeURIComponent(JSON.stringify(facets))
        const ordinal = (seen.get(base) || 0) + 1
        seen.set(base, ordinal)
        id = base + ':' + ordinal
      }
      const record = { id, source, date, merchant, note, category, kind, cents }
      const methods = []
      for (const [index, label] of accounts) {
        const raw = field(row[index])
        if (!raw) continue
        // 微信对账表把同一列「支付方式」用于收支两侧，单笔付款页没有这个约定。
        const shared = source === '微信' && label === '支付方式' &&
          (kind === 'income' || detailed && kind === 'neutral' && /提现/.test(type+' '+item))
        methods.push([shared ? '收/付款方式' : label, fundingOf(raw), raw])
      }
      const funding = fundingFor(methods, kind)
      if (funding) record.funding = funding
      if (detailed) details(record,cell,methods,type,item,status,order)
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

  globalThis.Ledger = Object.freeze({ parse, merge, classify, categories, cleanPromos, giftTransaction, fundingOf, fundingFromText, fundings,
    bankOf, cardType, fundingUpgrade, fundingLabels, fundingFor, internalTransfer })
})()
