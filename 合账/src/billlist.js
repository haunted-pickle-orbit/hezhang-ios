// 账单列表 OCR 按行提取候选。拒绝跨明细、跨汇总或从缺失日期推算流水。
;(() => {
  'use strict'

  const invalid = '请保留账单列表标题、每笔的商户、日期和金额。缺少标题时请保留至少两笔交易。'
  const detail = /账单详情|交易详情|支付详情|付款详情|付款成功页|交易单号|交易订单号|支付宝交易号|商户单号|商家订单号|订单编号|支付凭证|商户全称|交易对方|当前状态|(?:交易|付款|支付)时间[:\d]|收款方[:]|实付金额/
  const sensitive = /验证码|动态口令|短信校验码|密码|安全码|银行卡号|身份证|手机号|联系电话|(?:^|\W)(?:OTP|CVV|CVC)(?:\W|$)|\d{15,}/i
  const failed = /失败|交易关闭|已关闭|已取消|已撤销|支付中|退款中|退款处理中|未付款|未支付|待收款|待付款|待支付|等待付款|交易异常|退款关闭|已撤回|未完成|已作废/
  const title = /全部交易|全部账单|账单列表|我的账单|收支明细|交易明细|交易记录|(?:微信(?:支付)?|支付宝)账单|本月(?:收入|支出)|收支统计|20\d\d年\d{1,2}月(?!\d)|(?:^|\n)20\d\d[-/.]\d\d(?:$|\n)/
  const spaced = /微[ \t]*信[ \t]*支[ \t]*付|支[ \t]*付[ \t]*宝|全[ \t]*部[ \t]*(?:账[ \t]*单|交[ \t]*易)|账[ \t]*单[ \t]*列[ \t]*表|(?:支[ \t]*付|付[ \t]*款)[ \t]*方[ \t]*式/g
  const filter = /^(?:交易分类|分类|全部|账户|时间|收支|类型|账单类型|付款方式|支付方式|交易类型|筛选|统计|搜索|支出|收入|[\s|·>›»∨▽⌄▼▾…])+$/
  const category = /^(?:餐饮美食|美食餐饮|日用百货|交通出行|购物消费|休闲娱乐|文化教育|生活服务|医疗健康|服饰装扮|其他消费|商户消费|扫码付款|二维码收付款|转账红包|网络购物|充值缴费|日常消费)$/
  const otherSide = /^(?:收单机构|支付服务机构|清算机构|(?:商家|商户|对方)(?:收款)?(?:账户|银行卡?|方式)|(?:收款|付款)[方人](?:账户|银行卡?)):?/
  const account = new RegExp('^(' + Ledger.fundingLabels.join('|') + '):?')
  const separator = new RegExp('\\s*[|·•]\\s*|\\s+(?=' +
    Ledger.fundingLabels.join('|') + '|' + otherSide.source.slice(1) + ')')
  const discount = /^(?:已优惠|已省|已减|优惠|原价|优惠券|(?:使用|支付宝|支付)?红包(?:抵扣|优惠|立减|减免)|抵扣|立减|折扣|商家优惠|订单金额|商品金额|手续费|服务费|应付金额)(?:金额)?(?:$|[:\s¥+\d-])/
  const summary = /(?:支出.*收入|收入.*支出|本月支出|本月收入|总支出|总收入|共\s*\d+\s*笔|收支统计|累计|合计|总计|本月结余|剩余预算|账户余额|可用余额|零钱余额|银行卡余额|余额[:\s¥\d]|已优惠|优惠金额|已节省)|^(?:收入|支出|余额|结余|优惠|小计|总额|手续费)(?:$|[\s:¥+\d-])/
  const heading = /^(?:(?:微信支付|微信|支付宝)?(?:账单|支付账单|交易记录|交易明细|账单列表|全部交易|全部账单|我的账单)?|微信支付|支付宝|微信|收支明细|全部|收入|支出|筛选|分类|搜索|统计|本月|上月|本周|(?:20\d{2}年)?\d{1,2}月|(?:账单|交易)筛选|没有更多了|加载中|查看更多|已全部加载)(?:[ >›»∨…]*)$/
  const datePattern = /(?:今天|昨天|前天|(?:20\d{2}\s*[-年/.]\s*)?\d{1,2}\s*[-月/]\s*\d{1,2}\s*日?|20\d\d\.\d{1,2}\.\d{1,2})(?![\d.])(?:\s*(?:星期|周)[一二三四五六日天])?(?:\s*(?:上午|下午|晚上|中午)?\s*\d{1,2}:\d{2}(?::\d{2})?)?/g
  const groupedTime = /(^|\s)((?:上午|下午|晚上|中午)?\d{1,2}:\d\d(?::\d\d)?)(?=\s|$)/
  const amountPattern = /(?:(?:[+-]\s*¥?|¥\s*[+-]?)\s*(?:\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?\s*元?|\d{1,9}(?:\.\d{1,2})?\s*元|(?:^|\s)\d{1,9}\.\d{2})(?![\d.,])/g
  const two = n => String(n).padStart(2, '0')
  function isDetail(text) {
    if (typeof text !== 'string') return false
    const normalized = Ledger.cleanPromos(text).normalize('NFKC').replace(/帐单/g, '账单')
    const s = normalized.replace(/[ \t\r]/g, '')
    if (detail.test(s.replace(/\n/g,''))) return true
    if ((normalized.match(datePattern) || []).length >= 2 && (normalized.match(amountPattern) || []).length >= 2) return false
    // 「支付方式」也可能只是列表上方的筛选按钮。「收单机构」不代表本人的扣款银行。
    return /付款方式|支付方式|扣款方式|收单机构/.test(s) &&
      (!title.test(s) && !title.test(s.replace(/\n/g,'')) || ((s.match(/交易成功|付款成功|支付成功/g) || []).length === 1 &&
        !/本月收入|本月支出|收支统计/.test(s) && (s.match(datePattern) || []).length < 2))
  }

  function dateOf(raw, now, context) {
    const s = raw.replace(/\s/g, '')
    const time = s.match(/(上午|下午|晚上|中午)?(\d{1,2}):(\d\d)(?::(\d\d))?/)
    let h = +(time?.[2] || 0)
    const m = +(time?.[3] || 0), sec = +(time?.[4] || 0)
    if (h > 23 || m > 59 || sec > 59 || (time?.[1] && h > 12)) return ''
    if (time?.[1] === '上午' && h === 12) h = 0
    if (/下午|晚上|中午/.test(time?.[1]) && h < 12) h += 12
    let y = now.getFullYear(), month = now.getMonth() + 1, day = now.getDate()
    const relative = ['今天', '昨天', '前天'].indexOf(s.slice(0, 2))
    if (relative >= 0) {
      const d = new Date(y, month - 1, day - relative)
      y = d.getFullYear()
      month = d.getMonth() + 1
      day = d.getDate()
    } else {
      const parts = s.match(/^(?:(20\d\d)[-年/.])?(\d{1,2})[-月/.](\d{1,2})/)
      if (!parts) return ''
      const md = +parts[2] * 100 + +parts[3]
      if (parts[1]) y = +parts[1]
      else if (context && context.month === +parts[2]) y = context.year
      else if (md > month * 100 + day) y--
      month = +parts[2]
      day = +parts[3]
    }
    const check = new Date(Date.UTC(y, month - 1, day))
    if (check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return ''
    return y + '-' + two(month) + '-' + two(day) + ' ' + two(h) + ':' + two(m) + ':' + two(sec)
  }

  function amountOf(raw) {
    const parts = raw.replace(/[\s¥元,]/g, '').match(/^([+-]?)(\d+)(?:\.(\d{1,2}))?$/)
    if (!parts) return null
    const cents = +parts[2] * 100 + +(parts[3] || '').padEnd(2, '0')
    return cents > 0 && Number.isSafeInteger(cents) ? { cents, sign: parts[1] } : null
  }

  function isSummary(line) {
    if (!summary.test(line)) return false
    // 「余额 ¥20」为汇总。「支付宝余额 | 12月3日」中的余额是账户。
    return summary.test(line.replace(datePattern, '').replace(/(?:支付宝)?(?:账户)?余额(?=\s*(?:$|[|·•]))/g, ''))
  }

  function metadata(raw) {
    const entries = [], names = []
    let transfer = false
    const parts = raw.split(separator)
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const token = part.replace(/\s/g, '')
      if (!token) continue
      const label = token.match(account) || token.match(otherSide)
      if (label) {
        const value = token.slice(label[0].length)
        // 「收款银行 | 工行」中，分隔符后的银行仍属于收款方。
        const next = !value && Ledger.fundingOf(parts[i+1])
        if (next) i++
        if (label[1]) entries.push([label[1], next || Ledger.fundingOf(value)])
        continue
      }
      const value = part.replace(/^(?:交易分类|账单分类|分类)[:\s]+/, '')
      const words = value.split(/\s+/)
      const rest = words.filter(word => {
        if (!category.test(word)) return true
        if (word === '转账红包') transfer = true
        return false
      }).join(' ')
      if (!rest || /^(?:交易分类|账单分类)[:\s]/.test(part)) continue
      let method = Ledger.fundingOf(rest)
      // 商户和工具只有空格相隔时，后缀必须能独立识别为具名银行或钱包。
      const chunks = rest.split(' ')
      if (chunks.length > 1 && (!method || ['储蓄卡', '信用卡', '银行卡'].includes(method))) {
        for (let i = Math.max(1, chunks.length - 5); i < chunks.length; i++) {
          const suffix = Ledger.fundingOf(chunks.slice(i).join(''))
          if (!suffix || (Ledger.cardType(suffix) && !Ledger.bankOf(suffix))) continue
          names.push(chunks.slice(0, i).join(' '))
          method = suffix
          break
        }
      }
      if (method) entries.push(['', method])
      else names.push(rest)
    }
    return { name: names.join(' '), entries, transfer }
  }

  // Keep the horizontal order of fields. Do not split an OCR line between two bills.
  function splitLine(line, now, context) {
    const fields = []
    let bad = failed.test(line) || /[¥+-]\s*[\d,.]*[OoIl][\d,.]/.test(line)
    let rest = line.replace(datePattern, (raw, pos) => {
      if (pos && /[\d:.]/.test(line[pos - 1])) return raw
      const date = dateOf(raw, now, context)
      if (!date) bad = true
      fields.push({ type: 'd', pos, value: date })
      return '|' + ' '.repeat(raw.length - 1)
    })
    rest = rest.replace(amountPattern, (raw, pos) => {
      const amount = amountOf(raw)
      if (!amount) bad = true
      fields.push({ type: 'a', pos, value: amount })
      return '|' + ' '.repeat(raw.length - 1)
    })
    const cash = fields.some(f => f.type === 'a')
    const dated = fields.some(f => f.type === 'd')
    const raw = rest.replace(/交易成功|支付成功|已完成|已支付|付款成功|已到账|交易完成|已收款/g, ' ')
      .replace(/^[\s|·>:›•-]+|[\s|·>:›•-]+$/g, '')
    const { name, entries, transfer } = metadata(raw)
    if (name && !heading.test(name) && /[a-zA-Z\u3400-\u9fff]/.test(name)) {
      if (name.length > 72 || /\d{7,}|https?:|@|[<>]|^订单|^交易类型|^银行卡|^备注|储蓄卡|借记卡|信用卡\s*\(|尾号|[卡行][\s*:x-]*\d{4}|\(\s*[*xX\d]{4,}\s*\)|[¥$€£]|商品金额|已优惠/i.test(name)) bad = true
      fields.push({ type: 'm', pos: rest.search(/[^\s|]/), value: name })
    }
    fields.sort((a, b) => a.pos - b.pos)
    if (new Set(fields.map(f => f.type)).size !== fields.length) bad = true
    return { fields, bad, cash, entries, transfer, auxiliary: !cash && !dated && !name && !!raw }
  }

  function record(parts, source) {
    const { m: merchant, d: date, a: amount } = Object.fromEntries(parts.map(f => [f.type, f.value]))
    const { cents, sign } = amount
    const gift = Ledger.giftTransaction(merchant)
    let kind = sign === '+' || (!sign && (/收款|收到转账|转账来自|转账-来自|工资|收钱/.test(merchant) ||
      gift && /收到|^(?:已领|领取)|红包(?:收入|已?到账|[-:]?来自)/.test(merchant)))
      ? 'income' : 'expense'
    if (/退款|原路退回|退货款|退还/.test(merchant)) {
      if (sign === '-') return null
      kind = 'refund'
    } else if (Ledger.internalTransfer(merchant) || /不计收支/.test(merchant) ||
        (!gift && sign !== '-' && (/转[账帐]|转入|转出/.test(merchant) || parts.some(f => f.transfer)))) {
      kind = 'neutral'
    }
    const funding = Ledger.fundingFor(parts.flatMap(f => f.entries || []), kind)
    return { source, merchant, date, cents, kind, order: '', ...(!sign ? { unsigned: true } : {}), ...(funding ? { funding } : {}) }
  }

  function candidates(lines, source) {
    const variants = [], counts = new Map()
    for (let i = 0; i < lines.length; i++) {
      const fields = []
      for (let j = i; j < i + 3 && lines[j]?.length; j++) {
        fields.push(...lines[j])
        if (fields.length < 3) continue
        if (fields.length === 3 && new Set(fields.map(f => f.type)).size === 3) {
          const order = fields.map(f => f.type).join('')
          // An orphan amount immediately followed by a date may be a cropped row.
          // Never borrow that date for the following merchant.
          if (lines[i].length === 1 && order[0] === 'd' && lines[i-1]?.length === 1 &&
              lines[i-1][0].type === 'a' && lines[i+1]?.length === 2) break
          if (order === 'adm' && lines[i].length === 1 && lines[i+1]?.length === 1) break
          variants.push({ start: i, end: j, order, fields })
          counts.set(order, (counts.get(order) || 0) + 1)
        }
        break
      }
    }
    // The same three lines can overlap the next record. Prefer complete single lines,
    // then the order repeated in the screenshot, with merchant-first as a tie-break.
    const used = new Set(), selected = []
    const rank = v => (v.start === v.end ? 10000 : 0) + 10 * counts.get(v.order)
      + (v.order.startsWith('m') ? 3 : 0) + (v.order.endsWith('d') ? 1 : 0)
    for (const v of variants.sort((a, b) => rank(b) - rank(a) || a.start - b.start)) {
      if (v.fields.some(f => used.has(f))) continue
      for (const f of v.fields) used.add(f)
      const row = record(v.fields, source)
      if (row) selected.push({ start: v.start, row })
    }
    return selected.sort((a, b) => a.start - b.start).map(v => v.row)
  }

  // OCR 把多笔连成同一行时，必须整行都能按同一顺序拆成完整记录。
  function unwrap(line, now, context) {
    const dates = [...line.matchAll(datePattern)]
    if (dates.length < 2 || dates.length > 100 || failed.test(line)) return [line]
    const segments = []
    const first = !line.slice(0, dates[0].index).trim()
    let start = 0, order = ''
    for (const [i, date] of dates.entries()) {
      const end = first ? dates[i+1]?.index ?? line.length : date.index + date[0].length
      const part = line.slice(start, end).trim()
      const {fields,bad} = splitLine(part, now, context)
      const kinds = fields.map(f => f.type).join('')
      if (bad || kinds.length !== 3 || (order && order !== kinds)) return [line]
      order = kinds
      segments.push(part)
      start = end
    }
    return line.slice(start).trim() ? [line] : segments
  }

  function layout(body, now) {
    const result = []
    let context = null, shared = '', headingAt = -1
    for (let line of body.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean)) {
      line = line.replace(/^(?:微信支付|微信|支付宝)?\s*(?:全部账单|账单列表|收支明细|全部交易|账单|交易明细)\s*/, '')
      line = line.replace(/^(20\d\d)[./-](\d\d)(?=$|\s*(?:统计|筛选|[›»∨▽⌄▼▾]))/,'$1年$2月')
      const top = line.match(/^(?:(?:微信支付|微信|支付宝)\s*)?(?:(20\d\d)\s*[年./-]\s*)?(\d{1,2})\s*月(?!\s*\d)[\s>›»∨▽⌄▼▾…]*/)
      if (top && +top[2] >= 1 && +top[2] <= 12) {
        context = {year:top[1] ? +top[1] : now.getFullYear() - Number(+top[2] > now.getMonth()+1),month:+top[2]}
        shared = ''
        result.push({line:'账单',context})
        line = line.slice(top[0].length)
      }
      if (!line) { result.push({line:'账单',context}); continue }
      // 逐日标题后的时分可以复用该日，但不能拿手机状态栏时钟作为日期。
      if (context) line = line.replace(/^(?=\d{1,2}日(?:\s|周|星期|$))/, context.month + '月')
      if (/^(?:今天|昨天|前天|(?:20\d\d年)?\d{1,2}月\d{1,2}日)(?:\s*(?:周|星期)[一二三四五六日天])?$/.test(line)) {
        shared = line
        headingAt = result.length
      } else if (shared && !line.match(datePattern) && groupedTime.test(line)) {
        if (result.at(-1)?.line !== shared || line.match(groupedTime)[2] !== line) {
          // 该日期为分组标题，不再让它额外匹配第一个商户。
          result[headingAt].line = '账单'
          line = line.replace(groupedTime,'$1'+shared+' $2')
        } else shared = ''
      } else if (line.match(datePattern) || isSummary(line) || heading.test(line)) shared = ''
      const segments = isSummary(line) ? [line] : unwrap(line, now, context)
      for (const segment of segments) result.push({line:segment,context})
    }
    return result
  }

  function parse(text, now = new Date()) {
    if (typeof text !== 'string' || !text.trim() || text.length > 40000) throw new Error(invalid)
    const body = Ledger.cleanPromos(text).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/[−–—﹣]/g, '-').replace(/帐/g, '账')
      .replace(spaced,word=>word.replace(/[ \t]/g,'')).replace(/[ \t]+/g, ' ')
      .replace(/[•·●]{2,}(?= *\d{4})/g, '****')
      .replace(/(储蓄卡|借记卡|信用卡|贷记卡|银行卡|尾号)-(\d{4})(?![\d.])/g, '$1($2)')
      .replace(/(\d)[ \t]*:[ \t]*(?=\d{2})/g, '$1:')
      .replace(/(\d)[ \t]*[。\.][ \t]*(?=\d)/g, '$1.')
      .replace(/(\d)[ \t]*([年月])[ \t]*(?=\d)/g, '$1$2').replace(/(\d)[ \t]+日/g, '$1日')
      .replace(/([+-]\s*¥?|¥)[ \t]*\r?\n[ \t]*(?=\d+(?:\.\d\d)?(?:元|\s|$))/g, '$1')
    if (sensitive.test(body.replace(/[ \t-]/g, '')) || /(?:^|\D)1[3-9]\d{9}(?!\d)/.test(body.replace(/[ \t-]/g, '')))
      throw new Error('文字中含有敏感信息，请仅截取账单列表。')
    if (isDetail(body)) throw new Error('检测到单笔详情，请切换到多笔账单列表。')
    let wx = /^微信(?:支付)?\s*(?:全部)?(?:账单|交易|收支明细|我的账单|$)/m.test(body)
    let ali = /^支付宝\s*(?:全部)?(?:账单|交易|收支明细|我的账单|$)/m.test(body)
    if (!wx && !ali) { wx = /微信|财付通/.test(body); ali = /支付宝/.test(body) }
    if (!wx && !ali) { wx = /零钱通/.test(body); ali = /花呗|余额宝/.test(body) }
    // 仅限银行流水表头。摘要里出现“微信支付”“支付宝”不改变流水所属渠道。
    const header=body.split('\n').slice(0,4).map(s=>s.replace(/\s/g,''))
    const bankHeader=header.slice(0,2).find(x=>/^(?:中国)?(?:农业银行|工商银行|农行|工行)(?:手机银行|掌上银行)?(?:交易明细|收支明细|交易记录|借记卡|储蓄卡)?$/.test(x))
    const issuers=new Set(header.flatMap(s=>/工商银行|工行/.test(s)?['工商银行']:/农业银行|农行/.test(s)?['农业银行']:[]))
    const statement=bankHeader&&issuers.size===1&&header.some(x=>/(?:交易明细|收支明细|交易记录)$/.test(x))&&
      !/收单机构|商户开户行|支付方式|付款方式|信用卡|贷记卡|可用额度|全部账户|所有账户|多卡|^微信(?:支付)?\n|^支付宝\n/m.test(body)
    const deposit=statement&&header.some(s=>/^(?:(?:中国)?(?:农业银行|工商银行|农行|工行))?(?:借记卡|储蓄卡)(?:\D*\d{4}\)?)?$/.test(s))
      ?(/农业银行|农行/.test(bankHeader)?'农业银行':'工商银行'):''
    const source = statement ? '银行' : wx === ali ? '' : wx ? '微信' : '支付宝'
    const words = layout(body, now)
    const lines = []
    let cashLines = 0, afterSummary = false
    for (let i = 0; i < words.length; i++) {
      let {line,context} = words[i]
      if (discount.test(line)) {
        if (!/\d/.test(line) && /^[+-]?¥?\s*\d+(?:\.\d{1,2})?元?$/.test(words[i+1]?.line||'')) i++
        continue
      }
      const compact = line.split(separator).at(-1).replace(/\s/g, '')
      const prefix = compact.match(account) || compact.match(otherSide)
      if (prefix && compact === prefix[0]) {
        const next = words[i+1]?.line || ''
        const value = next.split(separator)[0].replace(datePattern, '').trim()
        if (Ledger.fundingOf(value) && !next.match(amountPattern)) line += ' ' + words[++i].line
      }
      if (isSummary(line) || (/^(?:账户)?余额$/.test(line) && /^¥?\s*\d/.test(words[i+1]?.line || '') && !words[i+1].line.match(datePattern))) {
        afterSummary = !/\d/.test(line)
        lines.push(null)
        continue
      }
      if (heading.test(line) || filter.test(line)) { lines.push(null); continue }
      if (failed.test(line) && !/\d/.test(line)) {
        // A separate unsuccessful status belongs to the row immediately above it.
        if (lines.length) lines[lines.length - 1] = null
        lines.push(null)
        continue
      }
      if (/^(?:交易成功|已支付|已完成|支付成功|付款成功)$/.test(line)) continue
      if (/^(?:上午|下午|晚上|中午)?\d{1,2}:\d\d(?::\d\d)?$/.test(words[i+1]?.line || '')
          && !line.includes(':') && line.match(datePattern)) line += ' ' + words[++i].line
      const item = splitLine(line, now, context)
      // 独立的账户或分类行只补充紧邻上方的字段。表头、摘要、失败状态或残缺行均切断关联。
      if (!item.bad) {
        const owner = item.auxiliary ? lines.at(-1)?.at(-1) : item.fields[0]
        if (owner && item.entries.length) (owner.entries ||= []).push(...item.entries)
        if (owner && item.transfer) owner.transfer = true
        if (item.auxiliary) continue
      }
      if (afterSummary && item.cash && item.fields.length === 1) {
        afterSummary = false
        continue
      }
      afterSummary = false
      if (item.cash) cashLines++
      lines.push(item.bad || !item.fields.length ? null : item.fields)
    }
    if (cashLines < 2 && !(cashLines === 1 && (title.test(body)||title.test(body.replace(/\s/g,''))) &&
       (source || lines.some(row => row?.length === 3)))) throw new Error(invalid)
    const rows = candidates(lines, source)
    if(deposit)for(const r of rows){
      if(!r.funding&&!r.unsigned&&header.slice(0,3).some(s=>/借记卡|储蓄卡/.test(s)))r.funding=deposit
    }
    if (!rows.length) throw new Error(invalid)
    return { source, rows, skipped: cashLines - rows.length }
  }

  globalThis.BillList = Object.freeze({ parse, isDetail })
})()
