const {test}=require('node:test')
const assert=require('node:assert/strict')
for(const f of ['ledger','schema','receipt','billlist','quick','wxdetail','wxcards','alicards','accounts','balances','income','bankspend','matching','finance','movements','capture'])require('../src/'+f+'.js')
const now=new Date(2026,11,27,13,10,0)
const wx='微信支付\n支付成功\n收款方：云杉咖啡\n￥13.50\n付款方式 零钱\n完成'
const ali='支付宝\n付款成功\n实付金额：13.50元\n商户名称：云杉咖啡\n付款方式 余额'
const multiple='微信支付\n全部账单\n校园食堂 -12.50\n今天 12:10\n城市地铁 -3.00\n昨天 18:20'
const book={...BookSchema.fresh(),quickLimit:1350}
const decide=(text,b=book)=>Capture.decide(b,text,now)
test('旧账本直接兼容，智能入账默认开启，旧金额上限不会拦截信息完整的交易',()=>{
  const legacy=BookSchema.fresh()
  assert.deepEqual(BookSchema.validate(legacy),legacy)
  assert.equal(decide(wx,legacy).status,'saved')
  assert.equal(decide(wx,{...book,smartCapture:false}).status,'pending')
  assert.equal(decide(wx.replace('13.50','13.51')).status,'saved')
  assert.equal(decide(wx).status,'saved')
  assert.equal(decide(ali).status,'saved')
  assert.equal(decide(ali).book.rows[0].source,'支付宝')
  assert.equal(book.rows.length,0)
})
test('同名分类可撤销，仅改变后续支出分类',()=>{
  const b=BookSchema.customize(book,'云杉咖啡','学习')
  const next=decide(wx,b).book
  assert.equal(next.rows[0].category,'学习')
  assert.equal(decide(ali,BookSchema.customize(next,'云杉咖啡','')).row.category,'餐饮')
  assert.equal(next.rows[0].category,'学习')
})
test('来源可用当前 App 名补全，冲突不直接入账，其他 App 拒绝',()=>{
  assert.equal(decide(wx.replace('微信支付','合账来源：微信')).status,'saved')
  assert.equal(decide(ali.replace('支付宝','合账来源：Alipay')).status,'saved')
  assert.equal(decide('合账来源：微信\n'+ali).status,'pending')
  assert.throws(()=>decide('合账来源：浏览器\n'+ali),/微信或支付宝/)
  assert.equal(decide(wx.replace('微信支付','')).status,'pending')
})
test('整屏列表只产生可编辑的候选，没有保存原文',()=>{
  const x=decide(multiple)
  assert.equal(x.status,'pending')
  assert.equal(x.draft.rows.length,2)
  assert.equal(x.draft.rows[1].date,'2026-12-26 18:20:00')
  assert.equal(JSON.stringify(x).includes('全部账单'),false)
  assert.throws(()=>decide('验证码 123456\n'+multiple))
  assert.throws(()=>decide('账单列表\n校园食堂 -12.50\n今天 12:10'))
})
test('同单号不重记，金额冲突、时间相近的同额支付保留核对',()=>{
  const x=wx+'\n交易单号 1000000123456\n交易时间 2026-12-27 13:10:00'
  const b=decide(x).book
  assert.equal(decide(x,b).status,'duplicate')
  assert.equal(decide(x.replace('13.50','12.50'),b).status,'pending')
  assert.equal(decide(wx,b).status,'pending')
  assert.equal(decide(ali,b).status,'saved')
})
test('列表、快捷指令和对账单交叉查重，缺少时间时按当天核对',()=>{
  const row=decide(wx).row
  const idx=Capture.index([row])
  const near={...row,id:'wx:t:01234',merchant:'门店',date:'2026-12-27 13:14:10'}
  assert.equal(idx.find(near),row)
  assert.equal(idx.find({...near,date:'2026-12-27 00:00:00'}),row)
  assert.equal(idx.find({...near,date:'2026-12-26 00:00:00'}),undefined)
  assert.equal(idx.find({...near,kind:'income'}),undefined)
  assert.equal(idx.find({...near,source:'支付宝',channels:['支付宝'],funding:'余额',fromAccount:'余额'}),undefined)
})
test('无效的设置和非法日历字段不能覆盖账本',()=>{
  for(const quickLimit of [-1,Infinity,0.01,1000001,'100'])assert.throws(()=>BookSchema.validate({...book,quickLimit}))
  assert.throws(()=>BookSchema.validate({...book,merchants:[{name:'甲',category:'未知'}]}))
  assert.throws(()=>BookSchema.validate({...book,rows:[{...decide(wx).row,date:'2026-02-29 16:00:00'}]}))
})
