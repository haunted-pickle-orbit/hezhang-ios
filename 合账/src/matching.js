// 单笔、截图和表格共用同一套判定。match 只查询，调用方决定是否将本批候选 add 到索引。
;(() => {
  'use strict'
  const text = s => typeof s === 'string' ? s.trim() : ''
  const fresh = () => ({ state: 'new', hit: null, reason: '' })
  const result = (state, hit, reason) => ({ state, hit, reason })

  const prefixOf = source => source === '微信' ? 'wx:' : source === '支付宝' ? 'ali:' : source === '银行' ? 'bank:' : ''
  const asList = a => Array.isArray(a) ? a : []
  const validHash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
  const unique = values => [...new Set(values)]
  const channels = row => unique([row.source,...asList(row.channels)].filter(prefixOf))
  function canonical(value) {
    const order = text(value).normalize('NFKC').trim()
    if (!order || /^(?:0+|[-/]+|无|未知|null|undefined|N\/A|\d+(?:\.\d+)?e[+-]?\d+)$/i.test(order) ||
        /[*…•\u0000-\u001f]|\.{3,}/.test(order)) return ''
    return order
  }
  // 同一单号在不同渠道的摘要相同，但查找精确订单时必须同时匹配渠道。
  function fingerprint(value) {
    const order = text(value).normalize('NFKC').trim()
    if (!order) return ''
    if (typeof sha256 === 'function') return sha256(order)
    if (typeof require === 'function') return require('node:crypto').createHash('sha256').update(order).digest('hex')
    return ''
  }
  function orders(row) {
    // 分次退款常会复用原支付单号。只用明确的退款流水号和文件内序号查重。
    if (row.kind === 'refund') {
      const hash = row.refundHash===true ? row.orderHash : row.refundHash
      return validHash(hash) ? [{source:row.source,hash}] : []
    }
    const refs = []
    const push = (source,hash) => {
      if (prefixOf(source) && hash && !refs.some(x => x.source === source && x.hash === hash)) refs.push({source,hash})
    }
    const stored = text(row.id).startsWith(prefixOf(row.source)+'h:') && row.id.split(':')[2]
    if (validHash(row.orderHash)) push(row.source,row.orderHash)
    else if (validHash(stored)) push(row.source,stored)
    else {
      let raw = text(row.order)
      const prefix = prefixOf(row.source)+'t:'
      if (text(row.id).startsWith(prefix)) {
        try { raw = decodeURIComponent(row.id.slice(prefix.length)) } catch { raw = '' }
      }
      raw = canonical(raw)
      // 旧脚本环境若未加载 SHA 库，仍允许在内存中比较旧记录，不把明文写入合并结果。
      if (raw) push(row.source,fingerprint(raw) || 'legacy:'+raw)
    }
    for (const ref of asList(row.orderHashes)) if (validHash(ref?.hash)) push(ref.source,ref.hash)
    return refs
  }

  function merchantOf(row) {
    // 商品、用途、分类及备注均不能补作商户证据。只去掉收款渠道、字段名和排版符号。
    let name = text(row.merchant).normalize('NFKC').toLowerCase()
      .replace(/[\s\u200b-\u200f\ufeff]/g, '').replace(/[−–—﹣]/g, '-')
    const prefix = /^(?:(?:微信支付|财付通|支付宝|支付宝支付|微信|商户消费|商家消费|扫码支付|扫码付款|扫二维码付款|二维码付款|二维码收款|特约商户|商户名称|商家名称|商户全称|收款方|交易对方|消费|付款|支付|快捷支付|银联在线支付|银联|pos消费)[-:·_/*]+|(?:支付给|付款给|收款商户)[:\-]?)/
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
    const raw = text(row.funding) || text(row.kind==='expense'?row.fromAccount:row.toAccount)
    if (!raw) return null
    if (raw.startsWith('custom:')) return {account:raw,type:raw}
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

  const generic = /^(?:银行|支付宝|微信(?:支付)?|银行卡)?(?:收款|入账|到账|转账收入|转账到账|工资|工资收入|薪资|代发工资|利息|活期结息|结息|消费扣款|快捷支付|动账通知|资金变动|商户扣款|pos消费|网联支付|支付交易)$/
  const settled = row => !text(row.status) || /^(?:success|confirmed|completed|paid|交易成功|付款成功|支付成功|入账成功|转账成功|退款成功|已完成|成功)$/i.test(text(row.status))
  const route = r => r.kind === 'neutral' && r.fromAccount && r.toAccount && r.fromAccount !== r.toAccount
     ? [r.fromAccount,r.toAccount].join('→') : ''
  const distinctRoute = (a,b) => !!(route(a) && route(b) && route(a) !== route(b))
  const accountConflict = (a,b) => a.accountConflict || b.accountConflict ||
    (validHash(a.tailHash) && validHash(b.tailHash) && a.tailHash!==b.tailHash)
  function describe(row) {
    const prefix = prefixOf(row?.source)
    if (!prefix || !Number.isSafeInteger(row.cents) || row.cents <= 0 ||
        !['income','expense','refund','neutral'].includes(row.kind)) return null
    const refs = orders(row), id = text(row.id)
    // Ledger.parse 的无单号标识含文件内出现次序，不能合并两个不同序号。
    const file = id.startsWith(prefix) && /^(?:wx|ali|bank):[fr]:.+:[1-9]\d*$/.test(id) ? id : ''
    const time = when(row), pay = payment(row)
    const key = time ? [row.kind,row.cents,time.day].join('|') : ''
    const ids = refs.map(x=>prefixOf(x.source)+(row.kind==='refund'?'refund:':'t:')+x.hash)
    if (file) ids.push(file)
    return { row, refs, ids, file, key, time, name: merchantOf(row), pay, channels: channels(row) }
  }

  // 仅将无语义差异的排版和公司后缀归一。一个错字也只能触发核对，分店和编号仍有区分度。
  function identity(name) {
    const clean = name.replace(/[-·_.,，:()]/g,'')
    const short = clean.replace(/(?:有限责任公司|股份有限公司|有限公司)$/,'')
    return short.length >= 4 ? short : clean
  }
  function similar(left,right) {
    const a=identity(left), b=identity(right)
    if (Math.min(a.length,b.length)<4 || Math.abs(a.length-b.length)>1) return false
    if (a.replace(/[^\d东西南北]/g,'')!==b.replace(/[^\d东西南北]/g,'')) return false
    if (left.split('-').slice(1).join('-')!==right.split('-').slice(1).join('-')) return false
    let i=0
    while(i<a.length && a[i]===b[i])i++
    return a.slice(i+Number(a.length>=b.length))===b.slice(i+Number(b.length>=a.length))
  }

  function compare(a,b) {
    if (a.file && b.file && (a.row.kind === 'refund' ||
        a.file.slice(0,a.file.lastIndexOf(':')) === b.file.slice(0,b.file.lastIndexOf(':')))) return null
    // 同一渠道已知单号不同，无论何时都保留两笔。银行的流水号与钱包订单号各自独立。
    if (a.refs.some(r=>b.refs.some(s=>s.source===r.source && s.hash!==r.hash))) return null
    const p = a.time.precision, q = b.time.precision
    const dayOnly = p === 'day' || q === 'day'
    const estimated = p === 'estimated' || q === 'estimated'
    const cross = !a.channels.some(source=>b.channels.includes(source))
    const bank = a.channels.includes('银行') || b.channels.includes('银行')
    const gap = Math.abs(a.time.seconds - b.time.seconds)
    if (!dayOnly && gap > (estimated || cross ? 300 : 60)) return null
    const check = why => result('possible', b.row, why)
    const minute = p === 'minute' || q === 'minute'
    const same = minute ? Math.floor(a.time.seconds / 60) === Math.floor(b.time.seconds / 60) : gap === 0
    const settledPair = settled(a.row) && settled(b.row)
    const sharedOrder = a.refs.some(r=>b.refs.some(s=>s.hash===r.hash))
    if (a.row.feeOf && b.row.feeOf && a.row.feeOf!==b.row.feeOf) return null
    if (a.row.kind === 'neutral' && (route(a.row)||route(b.row))) {
      if (distinctRoute(a.row,b.row)) return null
      if (!route(a.row)||!route(b.row)) return check('转账信息不完整，请核对双方账户。')
      if (!settledPair||dayOnly||estimated||!same) return check('同方向同额转账的状态或时间需要核对。')
      return result('duplicate',b.row,'转出账户、转入账户、金额和交易时间相同。')
    }
    if (cross && (!a.pay?.account || a.pay.account !== b.pay?.account)) return null
    // 活期结息等交易在银行流水内有确定含义，不可据此与另一渠道的泛称合并。
    const named = a.name && b.name && (!cross || (!generic.test(a.name) && !generic.test(b.name)))
    const sameName = named && identity(a.name)===identity(b.name)
    if (cross && !bank) {
      // 两钱包共用同一张卡并不罕见。仅在精确到秒、同一明确交易对方时才跨钱包归并。
      if (a.row.kind!=='expense' && !sharedOrder && !(a.row.status && b.row.status)) return null
      if (!sameName && !sharedOrder && !(named && similar(a.name,b.name))) return null
      if (minute && !sharedOrder) return check('两个支付平台同分钟同额，缺少精确秒数。')
    }
    if (!settledPair) return check('交易状态尚未确认或不一致。')
    if (accountConflict(a.row,b.row)) return check('账户或尾号记录有冲突，请核对。')
    if (!sameName) {
      if (cross && bank) return check('同一银行账户有同日同额的收支，银行摘要和支付平台的交易对方需要核对。')
      if (!named) return check('同额记录的商户信息不足，请核对。')
      if (sharedOrder || (!dayOnly && !estimated && same && similar(a.name,b.name)))
        return check('同额记录的商户名称相近，请核对。')
      return null
    }
    if (dayOnly) return check('同日同商户有同额记录，缺少准确时间。')
    if (estimated) return check('同商户有相近的同额记录，时间可能由程序补全。')
    if (incompatible(a.pay,b.pay)) return check('商户、金额和时间相近，但付款方式不同。')
    if (a.row.kind === 'refund') return check('同一笔付款可能分次退款，请核对退款流水。')
    if (!same) return check('同商户有同额记录，但交易时间略有不同。')
    if (cross) return result('duplicate',b.row,'不同渠道的账户、交易对方、方向、金额和时间一致。')
    return result('duplicate',b.row,minute ? '平台、商户、收支、金额相同，交易时间在同一分钟。' :
      '平台、商户、收支、金额和交易时间都相同。')
  }

  // 只在调用方已确定重复时更新。保留原记录 id、批次、分类、备注以及用户已细化的付款方式。
  function enrich(hit,incoming) {
    if (!hit || !incoming || hit.cents !== incoming.cents || hit.kind !== incoming.kind || accountConflict(hit,incoming) ||
        !settled(hit) || !settled(incoming) || distinctRoute(hit,incoming)) return null
    const patch = {}
    const before = channels(hit), sources = unique([...before,...channels(incoming)])
    if (sources.length > before.length) patch.channels = sources
    const refs = orders(hit).filter(r=>validHash(r.hash))
    const oldCount = refs.length
    for (const ref of orders(incoming)) {
      if (!validHash(ref.hash)) continue
      const old = refs.find(r=>r.source===ref.source)
      if (old && old.hash!==ref.hash) return null
      if (!old) refs.push(ref)
    }
    if (refs.length > oldCount) {
      const primary = refs.find(r=>r.source===hit.source)
      if (primary) {
        patch.orderHash = primary.hash
        if (hit.kind==='refund') patch.refundHash = primary.hash
      }
      if (refs.length>1 || !primary || hit.orderHashes) patch.orderHashes = refs
    }
    const keys = r => unique([r.photoKey,...asList(r.photoKeys)].filter(k=>typeof k==='string' && /^[a-f0-9]{64}-\d{1,4}$/.test(k)))
    const seen = keys(hit), photos = unique([...seen,...keys(incoming)])
    if (photos.length>seen.length) {
      if (!hit.photoKey) patch.photoKey = photos[0]
      if (photos.length>1) patch.photoKeys = photos
    }
    const funding = globalThis.Ledger?.fundingUpgrade?.(hit.funding,incoming.funding) ||
      (!hit.funding && globalThis.Finance?.custom?.(incoming.funding) ? incoming.funding : '')
    if (funding) {
      patch.funding = funding
      const key = globalThis.Accounts?.cashKey?.(funding)
      if (key && hit.kind==='expense' && !hit.fromAccount && 'fromAccount' in hit) patch.fromAccount = key
      if (key && ['income','refund'].includes(hit.kind) && !hit.toAccount && 'toAccount' in hit) patch.toAccount = key
      if (incoming.fundingEvidence) patch.fundingEvidence = incoming.fundingEvidence
    }
    if (!hit.tailHash && validHash(incoming.tailHash)) patch.tailHash = incoming.tailHash
    const prev = when(hit), next = when(incoming), rank={day:0,estimated:1,minute:2,second:3}
    if (prev && next && rank[next.precision]>=2 && rank[next.precision]>rank[prev.precision] &&
        prev.day===next.day && (prev.precision!=='minute'||Math.floor(prev.seconds/60)===Math.floor(next.seconds/60))) {
      patch.timePrecision = next.precision
      patch.date = incoming.date.replace('T',' ').padEnd(19,':00')
      if (hit.needsDate) patch.needsDate = false
    }
    const oldName = merchantOf(hit), name = merchantOf(incoming)
    if ((!oldName || generic.test(oldName)) && name && !generic.test(name)) patch.merchant = incoming.merchant
    if (!text(hit.product) && text(incoming.product)) patch.product = text(incoming.product)
    if (!hit.status && incoming.status==='success') patch.status = 'success'
    if(route(incoming)&&incoming.feeCents&&!hit.feeCents&&!hit.batch)patch.feeCents=incoming.feeCents
    if (route(incoming) && !route(hit)) {
      patch.fromAccount = incoming.fromAccount
      patch.toAccount = incoming.toAccount
      if (!hit.type && incoming.type) patch.type = incoming.type
    }
    return Object.keys(patch).length ? {...hit,...patch} : null
  }
  function index(rows = []) {
    const exact = new Map(), buckets = new Map(), records = new Map()
    function group(map,key) {
      if (!map.has(key)) map.set(key,new Set())
      return map.get(key)
    }
    function add(row) {
      if (records.has(row)) return
      const a = describe(row)
      if (!a) return
      records.set(row,a)
      for (const id of a.ids) group(exact,id).add(row)
      if (a.key) group(buckets,a.key).add(a)
    }
    function replace(hit,improved) {
      const prev = records.get(hit)
      if (!prev || !improved) return
      for (const id of prev.ids) exact.get(id).delete(hit)
      if (prev.key) buckets.get(prev.key).delete(prev)
      records.delete(hit)
      add(improved)
    }
    function match(row) {
      const a = describe(row)
      if (!a) return fresh()
      let hit
      for (const id of a.ids) {
        for (const saved of exact.get(id)||[]) {
          if (hit && hit!==saved) return result('possible',hit,'同一个交易标识关联了多条记录，请核对。')
          hit = saved
        }
      }
      if (hit) {
        if (hit.cents !== row.cents || hit.kind !== row.kind || distinctRoute(hit,row))
          return result('conflict',hit,'同一交易标识的金额或收支方向不同，请核对。')
        if (!settled(hit)||!settled(row)) return result('conflict',hit,'同一交易标识的交易状态需要核对。')
        if (accountConflict(hit,row)||incompatible(payment(hit),payment(row))) return result('conflict',hit,'同一交易标识的账户或尾号记录有冲突。')
        return result('duplicate',hit,a.refs.length ? '同平台的订单号、金额及收支方向相同。' : '对账文件中已出现同一笔流水。')
      }
      let strong, weak
      for (const b of buckets.get(a.key)||[]) {
        const found = compare(a,b)
        if (!found) continue
        if (found.state === 'duplicate') {
          if (strong && strong.hit !== found.hit) return result('possible',strong.hit,'有多笔同额、同商户的交易时间重合，请逐笔核对。')
          strong = found
        } else if (!weak) weak = found
      }
      return strong || weak || fresh()
    }
    rows.forEach(add)
    return { add, replace, match }
  }
  globalThis.Matching = Object.freeze({ index, fingerprint, enrich })
})()
