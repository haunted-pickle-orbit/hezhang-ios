const test = require('node:test')
const assert = require('node:assert/strict')
for (const f of ['ledger', 'schema', 'receipt', 'billlist', 'quick', 'wxdetail','wxcards','alicards','accounts','balances','income','bankspend','matching','finance','movements','capture', 'inbox']) require('../src/' + f + '.js')
const now = new Date(2026, 11, 27, 19, 15)
const book = BookSchema.fresh()
const draft = { uid: 'draft-a', reason: '直接入账未开启。', merchant: '云杉咖啡', kind: 'expense',
  source: '微信', cents: 1350, date: '2026-12-27 12:10:00', order: '000001234567890123456' }
const other = { ...draft, source: '支付宝', uid: 'draft-b', order: '' }
const saved = Inbox.commit(book, [draft], [draft.uid], [], 'A', now)
const plan = (list, b = book) => Inbox.plan(b, list, now)
const states = (list, b) => plan(list, b).map(x => x.state)

test('实际关闭直接入账产生的草稿可预选，沿用商户分类，订单号和无号 ID 稳定', () => {
  const b = BookSchema.customize(book, '云杉咖啡', '学习')
  const { draft: live } = Capture.decide({...b,smartCapture:false}, '微信支付\n支付成功\n收款方：云杉咖啡\n￥13.50\n付款方式 零钱\n完成', now)
  const lines = plan([live, other], b)
  assert.deepEqual(lines.map(t => t.state), ['ready', 'ready'])
  assert.deepEqual(plan([live, other], b), lines)
  assert.equal(lines[0].row.category, '学习')
  assert.equal(lines[1].row.via, 'inbox')
  assert.equal(lines[1].row.batch, undefined)
  assert.equal(saved.rows[0].id, 'wx:t:' + draft.order)
  assert.deepEqual(book, BookSchema.fresh())
})

test('列表和已确认记录不参与，旧版或字段不全都留下逐笔处理', () => {
  const invalid = [{ date: '2026-02-29 12:30:00' }, { date: '2026-12-26 12:30:00' },
    { date: '' }, { date: null }, { date: '2026-12-27 00:00:00' }, { merchant: '' }, { merchant: '未知商户' },
    { cents: 0 }, { cents: -1 }, { cents: '1350' }, { source: '' }, { kind: 'refund' }, { kind: 'income' },
    { kind: 'neutral' }, { reason: '请核对实付金额。' }, { reason: undefined }, { reason: '' }, { uid: '' },
    { merchant: '甲同学转账' }, { reason: '金额超过直接入账上限。' }, { order: '???' }]
  for (const p of invalid) assert.deepEqual(states([{ ...draft, ...p }]), ['check'], JSON.stringify(p))
  assert.deepEqual(states([draft, { ...other, type: 'list' }], saved), [])
  assert.deepEqual(states([draft, other], { ...book, quickLimit: 1000 }), ['ready', 'ready'])
  assert.deepEqual(states([draft, draft]), ['check', 'check'])
  assert.deepEqual(states([draft, { ...draft, type: 'list' }]), ['check'])
})

test('同组疑似重复两侧都不选，不受顺序影响，同单号异额或异向均拦截', () => {
  const peer = { ...draft, order: '999001', uid: 'draft-2', date: '2026-12-27 12:15:00' }
  assert.deepEqual(states([peer, draft, other]), ['ready', 'ready', 'ready'], '交易号不同独立入账')
  assert.deepEqual(states([draft, peer]), ['ready', 'ready'])
  assert.deepEqual(states([draft, {...peer,order:''}]), ['possible', 'possible'])
  assert.deepEqual(states([draft, { ...peer, date: '2026-12-27 12:15:01' }]), ['ready', 'ready'])
  assert.deepEqual(states([draft, { ...peer, order: draft.order, date: '2026-12-27 13:30:00' }]), ['possible', 'possible'])
  for (const p of [{ kind: 'income' }, { cents: 1500 }])
    assert.deepEqual(states([draft, { ...draft, uid: 'draft-x', ...p }]), ['check', 'check'])
})

test('只有已入账的同平台、同单号、同额、同向记录才允许批量忽略', () => {
  const again = { ...draft, uid: 'draft-again' }
  assert.deepEqual(states([again], saved), ['exact'])
  assert.deepEqual(states([{ ...again, order: '' }], saved), ['possible'])
  assert.deepEqual(states([{ ...again, order: '', reason: '发现一笔金额和时间相近的记录，请检查是否重复。' }], saved), ['possible'])
  assert.deepEqual(states([{ ...again, source: '支付宝' }], saved), ['ready'])
  assert.deepEqual(states([{ ...again, cents: 1250 }], saved), ['check'])
  assert.deepEqual(states([{ ...again, kind: 'income' }], saved), ['check'])
  const n = Inbox.commit(saved, [again], [], [again.uid], '', now)
  assert.deepEqual(n.rows, saved.rows)
  assert.deepEqual(n.history, saved.history)
  assert.deepEqual(n.seen, ['draft-a', 'draft-again'])
})

test('确认的和忽略的写入 seen，其他草稿保留；支持 Set 和数组，输入账本不变', () => {
  const again = { ...draft, uid: 'draft-abc' }
  const untouched = { ...other, uid: 'draft-skip', cents: 1400 }
  const list = [again, other, untouched]
  const n = Inbox.commit(saved, list, new Set([other.uid]), [again.uid], 'B', now)
  assert.deepEqual(n.history[0], { id: 'B', source: '快捷指令核对', date: '2026-12-27', n: 1 })
  assert.equal(n.rows[1].batch, 'B')
  assert.equal(n.rows[1].via, 'inbox')
  assert.equal(n.rows.length, 2)
  assert.deepEqual(plan(list, n).map(t => t.draft.uid), [untouched.uid])
  assert.deepEqual(saved.seen, [draft.uid])
  assert.equal(saved.rows.length, 1)
  assert.equal(saved.history.length, 1)
})

test('过时选项、跨日、已有批次、非 ready 入账、非 exact 忽略都中止整批', () => {
  const nextDay = new Date(2026, 11, 28)
  assert.throws(() => Inbox.commit(saved, [draft], [draft.uid], [], 'C', now))
  assert.throws(() => Inbox.commit(saved, [other], [other.uid], [], 'A', now))
  assert.throws(() => Inbox.commit(book, [draft], [draft.uid], [], 'C', nextDay))
  assert.throws(() => Inbox.commit(book, [draft], [], [draft.uid], 'C', now))
  assert.throws(() => Inbox.commit(book, [draft, other], [draft.uid, 'missing'], [], 'C', now))
  assert.throws(() => Inbox.commit(book, [{ ...draft, reason: '高风险' }], [draft.uid], [], 'C', now))
  assert.throws(() => Inbox.commit(saved, [{ ...draft, uid: 'e' }], ['e'], [], 'C', now))
  assert.deepEqual(saved.seen, [draft.uid])
})

test('仅转存合法付款来源，不保存无关字段', () => {
  const funding = Ledger.fundings?.[0]
  const entry = { ...draft, funding, extra: '不入账' }
  const result = Inbox.commit(book, [entry], [entry.uid], [], 'C', now)
  assert.equal(result.rows[0].funding, funding)
  assert.equal(result.rows[0].extra, undefined)
  assert.equal(plan([{ ...draft, funding: '随意输入' }])[0].row.funding, undefined)
})
