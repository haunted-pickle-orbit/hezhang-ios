// 单笔草稿的批量核对。仅生成预览与待写入的账本，读写由调用方处理。
;(() => {
  'use strict'
  const pad = n => String(n).padStart(2, '0')
  const day = now => [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-')
  const text = value => typeof value === 'string' ? value.trim() : ''
  const safe = '直接入账未开启。'
  const suspected = '发现一笔金额和时间相近的记录，请检查是否重复。'
  const mismatch = '交易单号相同，但金额或方向不一致，请逐笔核对。'
  const outdated = '草稿或账本已变化，请重新核对后再确认。'

  function candidate(book, d) {
    const source = text(d.source), date = text(d.date), kind = text(d.kind)
    const cents = Number.isSafeInteger(d.cents) && d.cents > 0 ? d.cents : 0
    const merchant = text(d.merchant)
    const prefix = source === '微信' ? 'wx:t:' : source === '支付宝' ? 'ali:t:' : source === '银行' ? 'bank:t:' : ''
    const order = text(d.order)
    const hasOrder = prefix && kind !== 'refund' && /^[A-Za-z0-9_-]{1,64}$/.test(order)
    const row = {
      id: hasOrder ? prefix + encodeURIComponent(order) : 'inbox:' + text(d.uid),
      merchant, source, date, kind, cents,
      category: kind === 'expense' ? BookSchema.category(book, merchant)
        : kind === 'income' ? '收入' : Ledger.classify(merchant),
      note: '快捷指令 · 集中核对', via: 'inbox'
    }
    if (Ledger.fundings?.includes(d.funding)||globalThis.Finance?.custom(d.funding)) row.funding = d.funding
    for(const k of ['orderHash','tailHash','product','timePrecision','ocrConfidence','fundingEvidence'])if(d[k])row[k]=d[k]
    return row
  }

  function canCompare(r) {
    return ['微信', '支付宝', '银行'].includes(r.source) && Number.isSafeInteger(r.cents) && r.cents > 0 &&
      ['income', 'expense', 'refund', 'neutral'].includes(r.kind) &&
      typeof r.date === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.date) && BookSchema.validDate(r.date)
  }

  function caution(book, d, row, today) {
    if (!canCompare(row) || !row.merchant || /^(?:未知商户|未知|商户|待确认|未识别|未知商家|\/|-+)$/.test(row.merchant))
      return '商户、来源、金额、时间或收支方向不完整。'
    if (row.kind !== 'expense' || Ledger.giftTransaction(row.merchant) || /转[账帐入出]|退款|还款|充值|提现|收入|理财|冲正/.test(row.merchant + text(d.note)))
      return '仅普通消费支出可一并确认。'
    if (d.order && !/^(?:wx|ali):t:/.test(row.id)) return '请核对交易单号。'
    if (row.date.slice(0, 10) !== today) return '非当天付款，请核对日期。'
    if (row.date.endsWith(' 00:00:00')) return '请核对付款时间。'
    if (d.reason !== safe && d.reason !== suspected) return text(d.reason) || '旧版草稿缺少识别依据，请逐笔核对。'
    return ''
  }

  function plan(book, drafts, now = new Date()) {
    const today = day(now)
    const seen = new Set(book.seen || [])
    const saved = Capture.index(book.rows)
    const ids = new Map(), orders = new Map(), clashes = new Set()
    const lines = []
    for (const d of drafts) {
      if (!d || seen.has(d.uid)) continue
      ids.set(d.uid, (ids.get(d.uid) || 0) + 1)
      if (d.type === 'list') continue
      const row = candidate(book, d)
      lines.push({ draft: d, row, state: 'check', reason: '' })
      if (row.id.startsWith('inbox:')) continue
      const old = orders.get(row.id)
      if (old && (old.cents !== row.cents || old.kind !== row.kind)) clashes.add(row.id)
      orders.set(row.id, row)
    }

    // 正向和反向各查一次。两笔同秒同额记录都需核对，不能让排列顺序决定保留哪一笔。
    const close = new Set()
    for (const pass of [lines, lines.slice().reverse()]) {
      const peers = Capture.index([])
      for (const line of pass) {
        if (!canCompare(line.row)) continue
        if (peers.find(line.row)) close.add(line)
        peers.add(line.row)
      }
    }

    for (const line of lines) {
      const { draft: d, row } = line
      if (!text(d.uid) || d.uid !== text(d.uid) || ids.get(d.uid) !== 1) {
        line.reason = '草稿编号缺失或重复，请逐笔核对。'
        continue
      }
      if (clashes.has(row.id)) { line.reason = mismatch; continue }
      line.reason = caution(book, d, row, today)
      if (line.reason) continue
      const hit = saved.find(row)
      if (hit && hit.id === row.id) {
        if (hit.source !== row.source || hit.kind !== row.kind || hit.cents !== row.cents) {
          line.reason = mismatch
          continue
        }
        if (!row.id.startsWith('inbox:') && d.reason === safe) {
          line.state = 'exact'
          line.reason = '账本已有同平台、同单号、同金额和方向的记录。'
          continue
        }
      }
      if (hit || close.has(line)) {
        line.state = 'possible'
        line.reason = hit ? '账本里有相近的付款，请逐笔核对。' : '本组有相近的付款，请逐笔核对。'
      } else if (d.reason === suspected) {
        line.reason = suspected
      } else {
        line.state = 'ready'
        line.reason = '待你确认后入账。'
      }
    }
    return lines
  }

  function commit(book, drafts, selectedUIDs, ignoredUIDs, batch, now = new Date()) {
    const selected = new Set(selectedUIDs)
    const ignored = new Set(ignoredUIDs)
    const lines = plan(book, drafts, now)
    const eligible = lines.filter(t => t.state === 'ready' && selected.has(t.draft.uid))
    const exact = lines.filter(t => t.state === 'exact' && ignored.has(t.draft.uid))
    if (eligible.length !== selected.size || exact.length !== ignored.size) throw Error(outdated)
    if (eligible.length && (!text(batch) || book.history.some(h => h.id === batch) || book.rows.some(r => r.batch === batch)))
      throw Error('批次编号无效或已存在，请重新确认。')
    const merged = Ledger.merge(book.rows, eligible.map(t => ({ ...t.row, batch })))
    if (merged.duplicates || merged.added !== eligible.length) throw Error(outdated)
    const history = book.history.slice()
    if (merged.added) history.unshift({ id: batch, source: '快捷指令核对', date: day(now), n: merged.added })
    const seen = [...new Set([...(book.seen || []), ...selected, ...ignored])]
    return BookSchema.validate({ ...book, rows: merged.records, history, seen })
  }

  globalThis.Inbox = Object.freeze({ plan, commit })
})()
