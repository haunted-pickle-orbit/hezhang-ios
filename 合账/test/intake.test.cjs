const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const name of ['ledger','schema','receipt','quick','billlist','wxdetail','wxcards','alicards','accounts','balances','income','bankspend','afterbalance','matching','finance','movements','capture','photos','intake','reconcile'])
  require('../src/'+name+'.js')
const now=new Date(2026,0,5,16,0)
const card=(shop,time,amount,method='农行储蓄卡')=>[shop,time,'付款成功','￥'+amount,'查看详情','付款方式 '+method].join('\n')
const first=card('春日书屋','11:33','6.27')
const yesterday=card('春日书屋','昨天 11:33','6.27')
const other=card('小鹿面馆','昨天 13:22','13.00','工商银行储蓄卡')
const three=[first,other,yesterday].join('\n')
const run=(text,book=BookSchema.fresh())=>Intake.shortcut(book,text,now)
const photo=text=>{
  const meta=[]
  const {rows}=PhotoBatch.parse(text,now,meta)
  return rows.map((r,i)=>({...r,...meta[i],pic:0}))
}
test('操作按钮可直接记一张卡，也可记整屏，重新运行和部分重叠均只计新增',()=>{
  const one=run(first)
  assert.deepEqual([one.added,one.sum,one.pending],[1,627,0])
  const a=run(three,one.book)
  assert.deepEqual([a.n,a.added,a.duplicate,a.pending,a.sum],[3,2,1,0,1927])
  assert.deepEqual(a.book.rows.map(r=>r.funding),['农业银行储蓄卡','工商银行储蓄卡','农业银行储蓄卡'])
  assert.equal(a.book.history.length,2)
  const b=run(three,a.book)
  assert.deepEqual([b.added,b.duplicate,b.pending,b.draft],[0,3,0,undefined])
  assert.equal(b.book,a.book)
  assert.equal(run(three).sum,2554)
})
test('新账、确定重复、时间相近的同额支出分流，换商户保留',()=>{
  const b=run(first).book
  const t=run([first,card('春日书屋','11:34','6.27'),card('风车面馆','11:33','6.27'),yesterday].join('\n'),b)
  assert.deepEqual([t.added,t.duplicate,t.pending],[2,1,1])
  assert.equal(t.draft.rows.length,1)
  assert.match(t.draft.rows[0].reason,/时间/)
  const hold=run(three,{...BookSchema.fresh(),smartCapture:false})
  assert.equal(hold.pending,3)
  assert.deepEqual(Intake.outstanding(t.book,[hold.draft])[0].rows.map(r=>r.cents),[1300])
  assert.equal(Intake.outstanding(run(three).book,[hold.draft]).length,0)
})
test('同屏两笔同分钟同店同价且无单号，保留第二行供核对',()=>{
  const a=run(first+'\n'+first)
  assert.deepEqual([a.added,a.duplicate,a.pending],[1,0,1])
  assert.equal(Intake.outstanding(a.book,[a.draft]).length,1)
  const rows=a.draft.rows
  assert.equal(Intake.check(a.book,rows,now).get(rows[0]).state,'possible')
})
test('支付宝明确标出平台时兼容另一种消息卡用词',()=>{
  const single='支付宝\n'+first.replace('付款成功','支付成功').replace('查看详情','查看账单').replace('付款方式','支付方式')
  assert.deepEqual([run(single).added,run(single).sum],[1,627])
  assert.equal(photo(single)[0].merchant,'春日书屋')
})
test('同分钟同额且店名疑似识别错一个字时，提示对照，不自动合并或新增',()=>{
  const t=run(first.replace('春日书屋','春曰书屋'),run(first).book)
  assert.deepEqual([t.added,t.duplicate,t.pending],[0,0,1])
  assert.match(t.draft.rows[0].reason,/商户名称/)
})
test('相册的相对日期需确认，确认后相同图片序号或订单不再重复询问',()=>{
  const rows=photo(three)
  assert.deepEqual(rows.map(r=>r.relativeDays),[0,1,1])
  assert.equal([...Intake.check(BookSchema.fresh(),rows,now).values()].some(r=>r.auto),false)
  const fixed=rows.map((r,i)=>({...r,needsDate:false,photoKey:'e'.repeat(64)+'-'+i}))
  const b=Intake.batch(BookSchema.fresh(),fixed,'相册截图',now)
  assert.ok(b.rows.every(r=>r.photoKey&&!r.relativeDays&&!r.confident))
  const again=fixed.map(r=>({...r,date:'2026-01-04 09:10:00',needsDate:true}))
  assert.ok([...Intake.check(b,again,now).values()].every(i=>i.state==='duplicate'))
  assert.equal(run(three,b).duplicate,3)
})
test('单笔详情自动入账，再遇同平台订单跳过，同号不同金额必须人工核对',()=>{
  const detail='支付宝\n账单详情\n交易成功\n交易对方 风车书屋\n实付金额 ¥15.28\n交易时间 2026-01-04 13:28:32\n付款方式 工商银行储蓄卡\n支付宝交易号 ALI900001'
  const a=run(detail)
  assert.equal(a.added,1)
  assert.equal(a.book.rows[0].id,'ali:t:ALI900001')
  assert.equal(run(detail,a.book).status,'duplicate')
  const changed=run(detail.replace('15.28','16.28'),a.book)
  assert.equal(changed.added,0)
  assert.match(changed.draft.reason,/金额/)
  assert.equal(run(detail.replace('900001','900002'),a.book).added,1)
})
test('明确负号、无符号、收入逐行判断，不能借用旁边一笔的负号',()=>{
  const preview='微信支付\n全部账单\n春日书屋 -6.27\n2026年1月5日 11:33\n小鹿面馆 ¥13.00\n2026年1月4日 13:22\n风车面馆 +5.00\n2026年1月3日 09:10'
  const a=run(preview)
  assert.deepEqual([a.added,a.pending,a.sum],[0,3,0])
  assert.deepEqual(a.draft.rows.map(r=>r.kind),['expense','expense','income'])
  assert.match(a.draft.rows[0].reason,/扣款账户/)
})
test('支付失败、敏感信息不应自动保存。旧金额上限不再拦截',()=>{
  assert.throws(()=>run(first.replace('付款成功','付款失败')))
  assert.throws(()=>run(first+'\n验证码 123456'))
  const a=run(three,{...BookSchema.fresh(),quickLimit:1000})
  assert.deepEqual([a.added,a.sum,a.pending],[3,2554,0])
  assert.equal(a.draft,undefined)
})
test('同一个截图条目不能抹去文件中同分钟的两张不同订单',()=>{
  const b=run(first).book
  const records=['ali:t:A10001','ali:t:B10002'].map(id=>({...b.rows[0],id,via:undefined,batch:undefined}))
  const plan=Reconcile.plan(b,[{records,source:'支付宝'}])
  assert.equal(plan.duplicates,1)
  assert.equal(plan.fuzzy.length,1)
})

test('相册与快捷指令只忽略营销行，三张付款卡片均保留，第二次都跳过',()=>{
  const screen=[first,other,'本次奖励 领本周到店支付红包 去看看',yesterday].join('\n')
  const a=run(screen)
  assert.deepEqual([a.added,a.pending,a.sum],[3,0,2554])
  assert.equal(run(screen,a.book).duplicate,3)
  const dates=screen.replace('昨天 13:22','2026-01-04 13:22').replace('昨天 11:33','2026-01-04 11:33').replace('11:33','2026-01-05 11:33')
  const rows=photo(dates)
  assert.equal(rows.length,3)
  assert.ok([...Intake.check(BookSchema.fresh(),rows,now).values()].every(d=>d.auto))
  assert.ok([...Intake.check(a.book,rows,now).values()].every(d=>d.state==='duplicate'))
  assert.equal(run(first.replace('春日书屋','红包便利店')).added,1)
})

test('同一交易先扫银行或先扫支付平台结果一致，余额补齐且不会新增重复历史',()=>{
  const bank='【中国农业银行】您尾号0000的储蓄卡于2026年01月05日11:33在春日书屋消费人民币6.27元，余额人民币410.45元。'
  const receipt='支付宝\n付款成功\n实付金额：6.27元\n商户名称：春日书屋\n今天 11:33\n付款方式 农业银行储蓄卡'
  assert.equal(run(receipt).book.rows[0].date,'2026-01-05 11:33:00')
  for(const bill of [first,receipt]){
    const one=run(bill).book
    const two=run(bank,one)
    assert.deepEqual([two.added,two.duplicate,two.pending],[0,1,0])
    const fromPhoto=Intake.syncDuplicates(one,Intake.check(one,photo(bank),now),now)
    const album=[{...photo(receipt)[0],needsDate:false},{...photo(bank)[0],pic:1}]
    const ds=Intake.check(BookSchema.fresh(),album,now)
    const combined=Intake.batch(BookSchema.fresh(),album.filter(r=>ds.get(r).auto),'相册截图',now,ds)
    const bankFirst=run(bank).book
    const reverse=run(bill,bankFirst)
    assert.ok(reverse.duplicate===1||reverse.status==='duplicate')
    for(const b of [two.book,fromPhoto,combined,reverse.book||bankFirst]){
      assert.equal(b.rows.length,1)
      assert.equal(b.history.length,1)
      assert.equal(Accounts.report(b,now).sum,41045)
      assert.equal(Accounts.report(b,now).uncertain,0)
      assert.equal(b.balances[0].anchorId,b.rows[0].id)
    }
    assert.equal(run(bank,two.book).book,two.book)
    assert.equal(run(bank,{...one,smartCapture:false}).book.balances,undefined)
  }
})

test('已入账的一笔不能抵消同屏多笔，未来时间与日期不完整的记录保留核对',()=>{
  const book=run(first).book
  const repeated=run(first+'\n'+first,book)
  assert.deepEqual([repeated.duplicate,repeated.pending,repeated.added],[1,1,0])
  assert.equal(Intake.outstanding(book,[repeated.draft]).length,1)
  const bank={...book,rows:book.rows.map(r=>({...r,source:'银行'}))}
  const r={...book.rows[0],id:'',confident:true,order:'ALI900001',pic:0}
  const rows=[r,{...r,order:'ALI900002',pic:1}]
  const decisions=Intake.check(bank,rows,now)
  assert.deepEqual(rows.map(t=>decisions.get(t).state),['duplicate','new'])
  assert.equal(run(first.replace('11:33','19:33')).pending,1)
  assert.equal(run('支付宝\n付款成功\n商户名称 春日书屋\n¥6.27\n交易时间 2026-01-05').status,'pending')
})

test('商户漏识别但平台单号、方向、金额全对，仍然跳过，金额冲突要核对',()=>{
  const text='支付宝\n账单详情\n交易成功\n交易对方 春日书屋\n实付金额 ¥6.27\n交易时间 2026-01-05 11:33:32\n付款方式 农业银行储蓄卡\n支付宝交易号 ALI900001'
  const first=run(text).book
  const missing=text.replace('交易对方 春日书屋\n','')
  assert.equal(run(missing,first).status,'duplicate')
  assert.equal(run(missing.replace('6.27','6.37'),first).pending,1)
})
