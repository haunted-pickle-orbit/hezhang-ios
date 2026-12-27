// 账单列表 OCR 只产生待核对的候选。拒绝跨明细、跨汇总或从缺失日期推算流水。
;(() => {
  'use strict'

  const invalid = '请截取账单列表，至少保留两笔交易的商户、日期和金额。'
  const detail = /账单详情|交易详情|支付详情|付款详情|付款成功页|交易单号|交易订单号|商户单号|商家订单号|订单编号|交易时间[:\s]|支付凭证|付款方式|支付方式|收款方[:\s]|付款时间[:\s]/
  const sensitive = /验证码|动态口令|短信校验码|支付密码|安全码|一次性密码|银行卡号|身份证号|(?:^|\W)OTP(?:\W|$)|\d{15,}/i
  const failed = /失败|交易关闭|已关闭|已取消|已撤销|支付中|退款中|退款处理中|未付款|未支付|待收款|待付款|待支付|等待付款|交易异常|退款关闭/
  const summary = /(?:支出.*收入|收入.*支出|本月支出|本月收入|总支出|总收入|共\s*\d+\s*笔|收支统计|累计|合计|总计|本月结余|剩余预算|账户余额|可用余额|零钱余额|银行卡余额|余额[:\s¥\d]|已优惠|优惠金额|已节省)|^(?:收入|支出|余额|结余|优惠|小计|总额|手续费)(?:$|[\s:¥+\d-])/
  const heading = /^(?:(?:微信支付|微信|支付宝)?(?:账单|支付账单|交易记录|交易明细|账单列表|全部交易|全部账单|我的账单)?|微信支付|支付宝|微信|收支明细|全部|收入|支出|筛选|分类|搜索|统计|本月|上月|本周|(?:20\d{2}年)?\d{1,2}月|(?:账单|交易)筛选|没有更多了|加载中|查看更多|已全部加载)(?:[ >›»∨…]*)$/
  const datePattern = /(?:今天|昨天|前天|(?:20\d{2}\s*[-年/.]\s*)?\d{1,2}\s*[-月/]\s*\d{1,2}\s*日?|20\d\d\.\d{1,2}\.\d{1,2})(?![\d.])(?:\s*(?:星期|周)[一二三四五六日天])?(?:\s*(?:上午|下午|晚上|中午)?\s*\d{1,2}:\d{2}(?::\d{2})?)?/g
  const amountPattern = /(?:(?:[+-]\s*¥?|¥\s*[+-]?)\s*(?:\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?\s*元?|\d{1,9}(?:\.\d{1,2})?\s*元|(?:^|\s)\d{1,9}\.\d{2})(?![\d.,])/g
  const two = n => String(n).padStart(2, '0')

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

  // Keep the horizontal order of fields. Do not split an OCR line between two bills.
  function splitLine(line, now, context) {
    const fields = []
    let bad = failed.test(line) || /[¥+-]\s*[\d,.]*[OoIl][\d,.]/.test(line)
    let rest = line.replace(datePattern, (raw, pos) => {
      if (pos && /[\d:.]/.test(line[pos - 1])) return raw
      const date = dateOf(raw, now, context)
      if (!date) bad = true
      fields.push({ type: 'd', pos, value: date })
      return ' '.repeat(raw.length)
    })
    rest = rest.replace(amountPattern, (raw, pos) => {
      const amount = amountOf(raw)
      if (!amount) bad = true
      fields.push({ type: 'a', pos, value: amount })
      return ' '.repeat(raw.length)
    })
    const cash = fields.some(f => f.type === 'a')
    const name = rest.replace(/交易成功|支付成功|已完成|已支付|付款成功|已到账|交易完成|已收款/g, ' ')
      .replace(/^[\s|·>:›•-]+|[\s|·>:›•-]+$/g, '').replace(/\s+/g, ' ')
    if (name && !heading.test(name) && /[a-zA-Z\u3400-\u9fff]/.test(name)) {
      if (name.length > 72 || /\d{7,}|https?:|@|[<>]|^订单|^交易类型|^银行卡|^备注/i.test(name)) bad = true
      fields.push({ type: 'm', pos: rest.search(/\S/), value: name })
    }
    fields.sort((a, b) => a.pos - b.pos)
    if (new Set(fields.map(f => f.type)).size !== fields.length) bad = true
    return { fields, bad, cash }
  }

  function record(parts, source) {
    const { m: merchant, d: date, a: amount } = Object.fromEntries(parts.map(f => [f.type, f.value]))
    const { cents, sign } = amount
    let kind = sign === '+' || (!sign && /收款|收到转账|转账来自|转账-来自|工资|收钱/.test(merchant))
      ? 'income' : 'expense'
    if (/退款|原路退回|退货款|退还/.test(merchant)) {
      if (sign === '-') return null
      kind = 'refund'
    } else if (/信用卡还款|花呗还款|提现|零钱充值|余额充值|(?:余额宝|零钱通)[\s-]*(?:转入|转出)|不计收支/.test(merchant)) {
      kind = 'neutral'
    }
    return { source, merchant, date, cents, kind, order: '' }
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

  function parse(text, now = new Date()) {
    if (typeof text !== 'string' || !text.trim() || text.length > 40000) throw new Error(invalid)
    const body = text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/[−–—﹣]/g, '-')
      .replace(/(\d)[ \t]*:[ \t]*(?=\d{2})/g, '$1:')
    if (sensitive.test(body.replace(/[ \t]/g, '')) || /(?:^|\D)1[3-9]\d{9}(?!\d)/.test(body))
      throw new Error('文字中含有敏感信息，请仅截取账单列表。')
    if (detail.test(body)) throw new Error('检测到单笔详情，请切换到多笔账单列表。')
    const wx = /微信|财付通|零钱通/.test(body), ali = /支付宝|花呗|余额宝/.test(body)
    const source = wx === ali ? '' : wx ? '微信' : '支付宝'
    const words = body.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean)
    const lines = []
    let cashLines = 0, context = null, afterSummary = false
    for (let i = 0; i < words.length; i++) {
      let line = words[i]
      const month = line.match(/^(20\d{2})年(\d{1,2})月/)
      if (month && !/月\d/.test(line)) context = { year: +month[1], month: +month[2] }
      if (summary.test(line)) {
        afterSummary = !/\d/.test(line)
        lines.push(null)
        continue
      }
      if (heading.test(line)) { lines.push(null); continue }
      if (/^(?:交易失败|付款失败|交易关闭|已取消|已关闭|退款中|待付款|支付失败)$/.test(line)) {
        // A separate unsuccessful status belongs to the row immediately above it.
        if (lines.length) lines[lines.length - 1] = null
        lines.push(null)
        continue
      }
      if (/^(?:交易成功|已支付|已完成|支付成功)$/.test(line)) continue
      if (/^(?:上午|下午|晚上|中午)?\d{1,2}:\d\d(?::\d\d)?$/.test(words[i + 1] || '')
          && !line.includes(':') && line.match(datePattern)) line += ' ' + words[++i]
      const item = splitLine(line, now, context)
      if (afterSummary && item.cash && item.fields.length === 1) {
        afterSummary = false
        continue
      }
      afterSummary = false
      if (item.cash) cashLines++
      lines.push(item.bad || !item.fields.length ? null : item.fields)
    }
    if (cashLines < 2) throw new Error(invalid)
    const rows = candidates(lines, source)
    if (!rows.length) throw new Error(invalid)
    return { source, rows, skipped: cashLines - rows.length }
  }

  globalThis.BillList = Object.freeze({ parse })
})()
