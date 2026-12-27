// 仅单笔草稿先在原生弹窗核对。多笔和列表直接进入图形账本，关闭或加载失败后可用备用菜单。
async function nativeHome(){
  const pad=n=>String(n).padStart(2,'0')
  const now=()=>{
    const d=new Date()
    return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')
  }
  const id=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
  const money=c=>(c<0?'-':'')+'¥'+(Math.abs(c)/100).toFixed(2)
  const kinds={expense:'支出',income:'收入',refund:'退款',neutral:'不计收支'}
  const cents=s=>/^\d{1,10}(\.\d{1,2})?$/.test(s.trim())?Math.round(Number(s)*100):0
  const summary=rs=>{
    const sum=k=>rs.reduce((a,r)=>r.kind===k?a+r.cents:a,0)
    return {net:sum('expense')-sum('refund'),income:sum('income'),refund:sum('refund')}
  }
  const latest=rs=>rs.reduce((s,r)=>s>r.date?s:r.date,'').slice(0,7)
  const book=()=>saved||BookSchema.fresh()
  const save=next=>storeBook(JSON.stringify(next))
  const pending=()=>Intake.outstanding(book(),drafts)
  let month=latest(book().rows)||now().slice(0,7),note=''
  async function ask(title,message,actions=['知道了'],cancel=true){
    const a=new Alert()
    a.title=title
    a.message=message
    for(const t of actions)a.addAction(t)
    if(cancel)a.addCancelAction('取消')
    return await a.presentAlert()
  }
  async function add(){
    const a=new Alert()
    a.title='记一笔'
    a.message='按现在的时间记录。选好平台和收支方向后保存。'
    const field=a.addTextField('金额（元）','')
    if(field&&typeof field.setDecimalPadKeyboard==='function')field.setDecimalPadKeyboard()
    a.addTextField('商户或用途','')
    for(const text of ['微信支出','支付宝支出','微信收入','支付宝收入'])a.addAction(text)
    a.addCancelAction('取消')
    const n=await a.presentAlert()
    if(n<0)return
    const amount=cents(a.textFieldValue(0)),merchant=a.textFieldValue(1).trim()
    if(!amount||!merchant||merchant.length>100)throw Error('请填写正数金额，最多两位小数，商户或用途限 1 至 100 个字。')
    const b=book(),r={id:'single:'+id(),source:n%2?'支付宝':'微信',kind:n<2?'expense':'income',
      cents:amount,merchant,date:now(),category:n<2?BookSchema.category(b,merchant):'收入',note:'手动添加'}
    const hit=Capture.index(b.rows).find(r)
    if(hit&&await ask('可能已经记过',hit.date+'\n'+hit.merchant+'  '+money(hit.cents),['另存为新的一笔'])!==0)return
    save({...b,rows:b.rows.concat(r)})
    month=r.date.slice(0,7)
    note='已记入'+r.source+kinds[r.kind]+' '+money(amount)
  }
  async function details(r){
    const text=[when(r),r.source+' · '+(Accounts.label(r.funding)),r.category+' · '+kinds[r.kind]+' '+money(r.cents),r.note].join('\n')
    const n=await ask(r.merchant,text,['返回','删除这笔'])
    if(n===1&&await ask('确认删除这笔记录？',r.merchant+'  '+money(r.cents)+'\n仅从本机账本删除。',['确认删除'])===0){
      const b=book()
      save(Finance.remove(b,[r.id]))
      note='已从账本删除'
    }
  }
  async function quick(){
    const b=book(),a=new Alert()
    a.title='操作按钮记账'
    a.message='在收付款或余额页长按操作按钮。智能入账会跳过重复记录，只请你核对不确定的部分。'
    a.addAction(b.smartCapture===false?'开启智能入账':'改为逐笔核对')
    a.addCancelAction('取消')
    if(await a.presentAlert()!==0)return
    save({...b,smartCapture:b.smartCapture===false})
    note=b.smartCapture===false?'已开启智能入账':'已切换为逐笔核对'
  }
  function refresh(){
    const data=readBook()
    if(!data&&initial)throw Error('暂时无法读取账本，请稍后再刷新。')
    const checked=data?Finance.migrate(JSON.parse(data)):null
    initial=data
    saved=checked
    reloadDrafts()
    note='已刷新，待核对 '+pending().length+' 份'
  }
  async function choose(title,message,labels,cancel='返回'){
    const menu=new Alert()
    menu.title=title
    menu.message=message
    for(const text of labels)menu.addAction(text)
    menu.addCancelAction(cancel)
    return await menu.presentSheet()
  }
  // 与账单解析器支持的年份一致。按年月序号移动，避免 31 日跳过短月。
  const firstYear=1900,lastYear=2199
  const thisMonth=()=>now().slice(0,7)
  function adjacent(step){
    const index=Number(month.slice(0,4))*12+Number(month.slice(5))-1+step
    const year=Math.floor(index/12)
    return year>=firstYear&&year<=lastYear?year+'-'+pad(index%12+1):''
  }
  async function selectCalendar(used){
    const year=Math.min(lastYear,Math.max(firstYear,Number(month.slice(0,4))))
    const end=Math.min(lastYear,Math.max(firstYear+8,year+4))
    const years=Array.from({length:9},(_,i)=>end-i)
    const n=await choose('选择年份','当前 '+month,[...years.map(y=>y+' 年'),'输入其他年份'])
    if(n<0)return
    let y=years[n]
    if(y===undefined){
      const a=new Alert()
      a.title='输入年份'
      a.message=firstYear+' 至 '+lastYear+' 年'
      const field=a.addTextField('四位年份','')
      if(field&&typeof field.setNumberPadKeyboard==='function')field.setNumberPadKeyboard()
      a.addAction('选择月份')
      a.addCancelAction('取消')
      if(await a.presentAlert()!==0)return
      const value=a.textFieldValue(0).trim()
      if(!/^\d{4}$/.test(value)||+value<firstYear||+value>lastYear){
        note='请输入 '+firstYear+' 至 '+lastYear+' 年'
        return
      }
      y=Number(value)
    }
    const months=Array.from({length:12},(_,i)=>y+'-'+pad(i+1))
    const labels=months.map((m,i)=>(i+1)+' 月'+(used.has(m)?' · '+used.get(m)+' 笔':''))
    const selected=await choose(y+' 年','选择月份',labels)
    if(months[selected])month=months[selected]
  }
  async function switchMonth(rows,refund){
    const used=new Map()
    for(const r of rows){
      const m=r.date.slice(0,7)
      used.set(m,(used.get(m)||0)+1)
    }
    const history=[...used.keys()].sort().reverse()
    let start=0
    for(;;){
      const choices=[]
      const add=(label,value)=>choices.push({label,value})
      const prev=adjacent(-1),next=adjacent(1)
      if(prev)add('上个月 · '+prev,prev)
      if(next)add('下个月 · '+next,next)
      add('回到本月',thisMonth())
      add('选择年份','year')
      for(const m of history.slice(start,start+8))add(m,m)
      if(start>0)add('较新的账单月份','newer')
      if(start+8<history.length)add('更早的账单月份','older')
      const selected=await choose('切换月份',month+' · 退款 '+money(refund)+' 已抵扣',choices.map(c=>c.label))
      if(!choices[selected])return
      const target=choices[selected].value
      if(target==='year')return selectCalendar(used)
      if(target==='older'){start+=8;continue}
      if(target==='newer'){start-=8;continue}
      month=target
      return
    }
  }
  const when=r=>r.date.endsWith(' 00:00:00')?r.date.slice(0,10):r.date
  // 旧草稿、待确认的单笔和整屏列表都走同一个原生弹窗，不依赖网页或表格点击回调。
  async function reviewDraft(d){
    const b=book(),input=d.type==='list'?d.rows:[d],added=[],batch=id()
    const index=Capture.index(b.rows)
    for(const [i,r] of input.entries()){
      let source=r.source||d.source,kind=r.kind
      let merchant=r.merchant||'',price=r.cents?(r.cents/100).toFixed(2):''
      let date=r.date?when(r):''
      const hit=r.date&&r.cents&&index.find(r)
      for(;;){
        const a=new Alert()
        a.title='待核对'+(input.length>1?' · '+(i+1)+' / '+input.length:'')+'  '+(r.cents?money(r.cents):'')
        a.message=(source||'平台待选')+' · '+(kinds[kind]||'类型待选')+(r.funding?' · '+r.funding:'')+'\n'+
          (r.needsDate?'缺少时间，预填的是截图日期。请核实或修改。':d.cards?'请核对日期和金额。':d.reason||'请核对以下信息。')+
          (hit?'\n可能已记过 '+hit.merchant+' '+when(hit):'')
        a.addTextField('商户或用途',merchant)
        a.addTextField('人民币金额（元）',price)
        a.addTextField('日期或日期和时间',date)
        const missing=!['微信','支付宝','银行'].includes(source)||!Object.keys(kinds).includes(kind)
        a.addAction(missing?'选择平台和类型':'确认入账')
        a.addAction('跳过这笔')
        if(!missing)a.addAction('改平台或收支类型')
        a.addCancelAction('先看账本')
        const choice=await a.presentAlert()
        if(choice<0)return
        if(choice===1)break
        merchant=a.textFieldValue(0).trim()
        price=a.textFieldValue(1).trim()
        date=a.textFieldValue(2).trim()
        if(choice===2||missing){
          const platforms=['微信','支付宝','银行']
          const p=await choose('待核对 · 选择平台',merchant,platforms)
          if(p<0)continue
          const k=await choose('待核对 · 收支类型',merchant,Object.values(kinds))
          if(k<0)continue
          source=platforms[p]
          kind=Object.keys(kinds)[k]
          continue
        }
        const value=cents(price)
        if(date.length===10)date+=' 00:00:00'
        if(date.length===16)date+=':00'
        if(!merchant||merchant.length>100||!value||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date)||!BookSchema.validDate(date))
          throw Error('请填写商户、金额和正确日期，如 2026-12-27。草稿已保留。')
        const order=r.order&&source===r.source&&kind!=='refund'&&/^[A-Za-z0-9_-]{6,64}$/.test(r.order)
        const row={source,merchant,date,cents:value,kind,category:kind==='income'?'收入':BookSchema.category(b,merchant),
          id:order?(source==='银行'?'bank:t:':source==='微信'?'wx:t:':'ali:t:')+encodeURIComponent(r.order):'list:'+id(),batch,via:d.type==='list'?'list':'inbox',
          note:(d.cards?'微信支付卡片':'快捷指令核对')+(date.endsWith(' 00:00:00')?' · 仅日期':''),
          ...(source===r.source&&Ledger.fundings.includes(r.funding)?{funding:r.funding}:{})}
        if(r.orderHash&&source===r.source)row.orderHash=r.orderHash
        const match=index.find(row)
        if(match){
          const exact=match.id===row.id
          const n=await ask(exact?'相同订单已在账本中':'这笔可能已记过',
            '已有 '+match.merchant+' '+money(match.cents)+'\n'+when(match)+'\n本次 '+merchant+' '+money(value),
            exact?['跳过这笔']:['跳过这笔','确实是另一笔，保留'])
          if(n<0)return
          if(exact||n===0)break
        }
        added.push(row)
        index.add(row)
        break
      }
    }
    const skipped=input.length-added.length
    const sums=summary(added)
    if((skipped||input.length>1)&&await ask('完成本次核对？','新增 '+added.length+' 笔，净支出 '+money(sums.net)+'，收入 '+money(sums.income)+
      (skipped?'。\n跳过的 '+skipped+' 笔会从待核对移除，不计入收支。':''),[added.length?'确认入账':'移除这份草稿'])!==0)return
    const history=added.length?[{id:batch,source:'快捷指令核对',date:now().slice(0,10),n:added.length},...b.history]:b.history
    save({...b,history,rows:b.rows.concat(added),seen:[...(b.seen||[]),d.uid]})
    if(added.length)month=latest(added)
    note='已新增 '+added.length+' 笔，跳过 '+skipped+' 笔'
  }
  async function review(){
    const b=book(),ds=pending()
    if(!ds.length){note='目前没有待核对记录';return}
    if(ds.some(d=>d.uid.startsWith('review-')||(d.rows||[d]).some(Finance.isMove)))return fullBook()
    if(ds.length===1)return reviewDraft(ds[0])
    const ready=Inbox.plan(b,ds).filter(t=>t.state==='ready').slice(0,6)
    const titles=ds.map(d=>d.type==='list'?(d.source||'账单')+' · '+d.rows.length+' 笔':
      (d.merchant||'待填写商户').slice(0,16)+'  '+(d.cents?money(d.cents):'待填金额'))
    if(ready.length>1)titles.push('一起核对 '+ready.length+' 笔当日消费')
    const selected=await choose('待核对 · '+ds.length+' 份','选择一份核实，确认后才计入收支。',titles,'先看账本')
    if(selected<0)return
    if(ds[selected])return reviewDraft(ds[selected])
    const descriptions=ready.map(({row:r})=>r.date.slice(11,16)+' '+r.source+' '+r.merchant+' '+money(r.cents))
    if(await ask('确认这 '+ready.length+' 笔支出？',descriptions.join('\n')+'\n合计 '+money(summary(ready.map(t=>t.row)).net),['确认入账'])!==0)return
    save(Inbox.commit(b,ds,ready.map(t=>t.draft.uid),[],id()))
    month=now().slice(0,7)
    note='已确认 '+ready.length+' 笔'
  }
  async function importBills(paths){
    if(!paths.length)return
    if(paths.some(p=>!/\.((csv)|(xlsx))$/i.test(p)))throw Error('请选择已解压的微信或支付宝 CSV、XLSX 账单。恢复备份请用完整界面。')
    const packs=packFiles(paths)
    // 仅解析文件时使用后台页面，无须显示网页或与其交互。
    const worker=new WebView()
    await worker.loadHTML(page)
    const reply=await worker.evaluateJavaScript('void Promise.resolve().then(()=>window.parseForPhone('+js(packs)+')).then(p=>{completion(JSON.stringify({parsed:p}))},e=>{completion(JSON.stringify({error:String(e.message||e)}))});true',true)
    const output=JSON.parse(reply)
    if(!output.parsed)throw Error(output.error||'本次读取失败，请检查文件后重试。')
    const b=book()
    if(b.smartCapture!==false)return fullBook(paths)
    const plan=Reconcile.plan(b,output.parsed)
    const {rows,fuzzy,invalid,skipped,duplicates,conflicts,funds}=plan
    const risky=invalid||fuzzy.length||conflicts.length
    const sums=summary(rows)
    const info=['新增 '+rows.length+' 笔，重复 '+duplicates+' 笔','净支出 '+money(sums.net)+'，收入 '+money(sums.income),
      '补全付款方式 '+funds.size+' 笔，跳过 '+skipped+' 笔']
    if(risky)info.push('另有疑似重复 '+fuzzy.length+' 笔，冲突 '+conflicts.length+' 笔，无法识别 '+invalid+' 行。这些记录不会自动保存。')
    const choices=rows.length||funds.size||plan.enhancements?.size?['确认导入','逐笔核对']:['逐笔核对']
    const n=await ask('核对账单',info.join('\n'),choices)
    if(n<0)return
    if(choices[n]==='逐笔核对')return await fullBook(paths)
    if(!rows.length&&!funds.size&&!duplicates&&!skipped)throw Error('这份账单没有识别到可导入的记录。')
    save(Reconcile.apply(b,plan,rows,id(),now().slice(0,10)))
    if(rows.length)month=latest(rows)
    note='已新增 '+rows.length+' 笔，重复 '+duplicates+' 笔'
  }
  if(!note&&invalidDrafts)note='有 '+invalidDrafts+' 份异常草稿，已保留原文件。'
  async function records(rows){
    let page=0
    for(;;){
      const group=rows.slice(page*10,page*10+10)
      const labels=group.map(r=>when(r).slice(5,16)+'  '+r.merchant.slice(0,12)+'  '+kinds[r.kind]+money(r.cents))
      if(rows.length>(page+1)*10)labels.push('下一页')
      if(page)labels.push('上一页')
      const n=await choose(month+' 月度明细','选择一笔查看详情',labels)
      if(n<0)return
      if(group[n])return details(group[n])
      page+=labels[n]==='下一页'?1:-1
    }
  }
  async function perform(action){
    try{await action()}catch(err){
      await ask('操作未完成',String(err.message||err),['返回账本'],false)
    }
  }
  // 列表即使只有一条也走图形核对页，保留日期等校验。
  const inbox=pending()
  if(inbox.length===1&&!inbox[0].type&&!inbox[0].smartList){
    stage='核对草稿'
    await perform(review)
  }
  await perform(()=>fullBook())
  month=latest(book().rows)||now().slice(0,7)
  for(;;){
    stage='打开本机账本'
    const b=book(),ds=pending(),rows=b.rows.filter(r=>r.date.slice(0,7)===month).sort((a,b)=>b.date.localeCompare(a.date))
    const sums=summary(rows),entries=[]
    const item=(label,action)=>entries.push({label,action})
    if(ds.length)item('待核对 · '+ds.length+' 份',review)
    item('记一笔',add)
    if(rows.length)item('查看明细 · '+rows.length+' 笔',()=>records(rows))
    item('操作按钮记账 · '+(b.smartCapture===false?'逐笔核对':'智能入账'),quick)
    item('导入账单',async()=>{
      let selected
      try{selected=await DocumentPicker.open(['public.data'])}catch{return}
      if(selected?.length)await importBills(selected)
    })
    item('刷新账本',refresh)
    item('切换月份',()=>switchMonth(b.rows,sums.refund))
    if(month!==thisMonth())item('回到本月',()=>{month=thisMonth()})
    item('完整界面 · 统计与设置',()=>fullBook())
    if(b.balances?.length)item('我的账户',async()=>{
      const report=Accounts.report(b)
      await choose('当前估算合计 '+money(report.sum),report.list.map(r=>Accounts.label(r.funding)+'  '+money(r.value)).join('\n'),[],'完成')
    })
    item('导出本机备份',()=>DocumentPicker.exportString(JSON.stringify(b),'合账备份-'+now().slice(0,10)+'.json'))
    const current=month===now().slice(0,7)
    const view=current?Accounts.report(b):month>now().slice(0,7)?null:Accounts.report(b,new Date(+month.slice(0,4),Number(month.slice(5)),0,23,59,59),true)
    const message=[view?.list.length?(current?'总资产':'月末总资产')+' · 已知账户估算 '+money(view.sum):'余额资料不足',
      '净支出 '+money(sums.net)+'    月收入 '+money(sums.income)+'    结余 '+money(sums.income-sums.net)+'    '+rows.length+' 笔',
      note,ds.length?'草稿未计入收支，点「待核对」处理。':''].filter(Boolean).join('\n')
    const n=await choose('合账 · '+month.replace('-',' 年 ')+' 月',message,entries.map(x=>x.label),'关闭')
    if(!entries[n])return
    note=''
    await perform(entries[n].action)
  }
}
