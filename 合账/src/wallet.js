// 账户管理展示当前读数。月报按月末截止，未录入的账户始终与真实零余额分开。
function snapshotTime(r){
  const t=r.timePrecision==='day'?r.date.slice(0,10):r.timePrecision==='minute'?r.date.slice(0,16):r.date
  const note=r.trustedTime===false||r.timePrecision==='estimated'&&!r.trustedTime?'时间待核':
    r.timePrecision==='estimated'?'照片时间':r.timePrecision==='day'?'仅日期':r.timePrecision==='minute'?'精确到分':'精确到秒'
  return t+' · '+note
}
function balancePrompt(){
  const list=book.balanceHints
  return btn('balanceHint',icon('Wallet')+'<span class="grow">'+(list[0].suggested?'确认'+e(Accounts.label(list[0].suggested,book)):'选择余额账户')+(list.length>1?' · '+list.length+' 张':'')+'</span><b>'+cash(list[0].cents)+'</b>'+icon('ChevronRight'),'menuitem walletStrip')
}
function chooseBalanceHint(){
  const h=book.balanceHints?.[0]
  if(!h)return openAccounts()
  const options=Finance.defaults.map(f=>btn('assignBalance',(h.suggested===f?'确认':'')+e(Accounts.label(f,book))+icon('ChevronRight'),'menuitem',f)).join('')
  sheet('选择余额账户','<div class="walletTotal"><small>'+e(snapshotTime(h))+'</small><strong>'+cash(h.cents)+'</strong></div>'+options+
    '<label>其他账户<select id="moreBalance">'+opts([['','请选择'],...Finance.keys(book).filter(f=>!Finance.defaults.includes(f)).map(f=>[f,Accounts.label(f,book)])],'')+'</select></label>'+
    '<p class="attention" id="balanceHintMsg"></p>'+btn('assignBalance','忽略这张','link full',''))
  by('moreBalance').onchange=ev=>{if(ev.target.value)assignBalanceHint(ev.target.value).catch(error)}
}
async function assignBalanceHint(f){
  const [h,...balanceHints]=book.balanceHints
  const result=f?Accounts.apply(book,[{...h,funding:f,hint:true}],new Date(),true):{book}
  if(result.skipped){by('balanceHintMsg').textContent='已有同一时间的其他余额，请核对后再录入。';return}
  await updateAccounts({...result.book,balanceHints})
  if(panel.open&&balanceHints.length)chooseBalanceHint()
}
function chooseBalancePhoto(f,balanceOnly=true){
  if(demo)return error(Error('请先退出演示。'))
  by('album').dataset.mode=balanceOnly?'balances':'mixed'
  by('album').dataset.funding=f
  by('album').click()
}
function walletStrip(){
  const {list,sum,missing}=periodReport()
  const title=month===nowMonth()?'当前余额估算':'月末余额估算'
  return btn('accounts',icon('Wallet')+'<span class="grow">'+title+(list.length&&missing?.length?' · 部分账户':'')+'</span><b>'+(list.length?cash(sum):month===nowMonth()?'识别余额':'暂无数据')+'</b>'+icon('ChevronRight'),'menuitem walletStrip')
}
function openAccounts(){
  const {list,sum,uncertain,unknown,missing,discrepancies}=Accounts.report(book)
  const balances=new Map(list.map(b=>[b.funding,b]))
  const keys=[...new Set([...Finance.defaults,...(book.accounts||[]).map(a=>a.id),...balances.keys(),...missing])]
  const items=keys.map(f=>{
    const r=balances.get(f)
    const note=r?[r.date.slice(r.date.startsWith(today().slice(0,4))?5:0,16),r.estimated?'时间待核':'',r.uncertain?'时间重叠':'',
      discrepancies.some(d=>d.funding===f)?'有差额':''].filter(Boolean).join(' · '):''
    return btn('editBalance',accountMark(f)+'<span class="grow">'+e(Accounts.label(f,book))+
      (note?'<small>'+e(note)+'</small>':'')+'</span>'+(r?'<b>'+cash(r.value)+'</b>':'<span class="muted">未录入</span>')+icon('ChevronRight'),'menuitem accountItem',f)
  }).join('')
  sheet('我的账户',(!demo&&book.balanceHints?.length?balancePrompt():'')+'<div class="walletTotal"><small>已录 '+list.length+' 个账户 · 当前估算合计</small><strong>'+
    (list.length?cash(sum):'—')+'</strong></div>'+
    (demo?'':btn('photos',albumIcon+' 从相册更新余额','primary full walletScan','balances'))+items+
    '<div class="actions">'+btn('configureAccount',icon('Plus')+' 自定义账户','link otherAccount')+
    (Accounts.all.some(f=>!keys.includes(f))?btn('editBalance','其他银行','link otherAccount'):'')+'</div>'+
    (unknown||uncertain?'<p class="banner warn">'+[unknown?unknown+' 笔账户未明确':'',uncertain?uncertain+' 笔与余额时间重叠':''].filter(Boolean).join('，')+'，未调整余额。</p>':''))
}
function configureAccount(f){
  const account=book.accounts?.find(a=>a.id===f)
  const custom=!f||Finance.custom(f)
  sheet(!f?'新建账户':Accounts.label(f,book),
    (custom?'<label>账户名<input id="accountName" maxlength="24" placeholder="如 日常备用金" value="'+e(account?.name)+'"></label>':'')+
    '<label>匹配银行卡尾号（可选）<input id="accountTail" type="text" maxlength="4" inputmode="numeric" autocomplete="off" placeholder="'+
      (account?.tailHash?'已设置，留空保留原尾号':'四位尾号')+'"></label>'+
    (account?.tailHash?'<label class="previewcheck"><input type="checkbox" id="clearTail">移除尾号匹配</label>':'')+
    '<p class="attention" id="accountWarning" role="alert"></p><div class="actions">'+btn('accounts','取消','secondary')+btn('saveAccount','保存','primary',f)+'</div>')
  if(by('clearTail'))by('clearTail').onchange=ev=>{by('accountTail').disabled=ev.target.checked}
}
async function saveAccount(f){
  const id=f||'custom:'+uid()
  const tail=by('clearTail')?.checked?'':by('accountTail').value.trim()
  const old=book.accounts?.find(a=>a.id===id)
  let next
  try{
    next=Finance.configure(book,id,by('accountName')?.value,tail)
    if(!tail&&!by('clearTail')?.checked&&old?.tailHash){
      next={...next,accounts:next.accounts.map(a=>a.id===id?{...a,tailHash:old.tailHash}:a)}
    }
  }catch(err){by('accountWarning').textContent=err.message;return}
  await updateAccounts(next)
}
function balanceAmount(id,cents){
  return '<input id="'+id+'" aria-label="余额（元）" type="text" inputmode="decimal" maxlength="13" placeholder="0.00" value="'+(cents==null?'':(cents/100).toFixed(2))+'">'
}
function balanceDate(id,date){
  return '<input id="'+id+'" aria-label="余额时间" type="datetime-local" step="1" value="'+e(date.replace(' ','T'))+'">'
}
function balanceInput(amountId,dateId){
  const raw=by(amountId).value.trim()
  const date=by(dateId).value.replace('T',' ').replace(/^(.+ \d\d:\d\d)$/,'$1:00')
  if(!/^\d{1,10}(\.\d{1,2})?$/.test(raw)||!BookSchema.validDate(date)||date>Accounts.stamp(new Date()))return null
  return {date,cents:Math.round(+raw*100)}
}
function snapshotDetails(records,gaps){
  const history=records.map(x=>'<div class="hist"><span>'+e(snapshotTime(x))+'<small>'+cash(x.cents)+
    (x.superseded?' · 已更正':x.anchorId?' · 交易后余额':'')+'</small></span><button type="button" class="link" data-snapshot="'+x.index+
    '" aria-label="撤销 '+e(x.date)+' 的快照">撤销</button></div>').join('')
  const warnings=gaps.map(d=>'<div class="hist"><span>'+e(d.fromDate)+' 至 '+e(d.date)+'<small>'+e(d.reason)+'</small></span></div>'+
    line('账本推算',cash(d.expected))+line('快照余额',cash(d.actual))+line('差额',(d.delta>0?'+':'')+cash(d.delta))).join('')
  return (gaps.length?'<details><summary>检查差额 · '+gaps.length+' 处'+icon('ChevronRight')+'</summary>'+warnings+
    '<p>采用快照余额，差额不会生成交易。</p></details>':'')+
    (records.length?'<details id="snapshotHistory"><summary>历史快照 · '+records.length+' 份'+icon('ChevronRight')+'</summary>'+history+'</details>':'')
}
function editBalance(f){
  if(masked)return sheet('金额已隐藏','<p class="bodycopy">请先在首页显示金额，再校准余额。</p>'+btn('accounts','返回','secondary full'))
  const {list,missing,discrepancies}=Accounts.report(book)
  const r=list.find(x=>x.funding===f)
  const records=Accounts.records(book,f)
  const more=Accounts.all.filter(k=>!Finance.defaults.includes(k)&&!missing.includes(k)&&!list.some(x=>x.funding===k)&&!book.accounts?.some(a=>a.id===k))
  const details=r?'<div class="walletTotal"><small>当前估算</small><strong>'+cash(r.value)+'</strong></div>'+
    '<small class="muted">'+e(snapshotTime(r))+'</small>'+line('快照余额',cash(r.cents))+
    [['收入',r.income],['支出',r.expense],['退款',r.refund],['转入',r.transferIn],['转出',r.transferOut]]
      .filter(([,n])=>n).map(([name,n])=>line(name,cash(n))).join('')+
    (r.uncertain?'<p class="banner warn">'+r.uncertain+' 笔与快照时间重叠，未调整余额。</p>':''):''
  const canMatch=f&&(Finance.custom(f)||Ledger.bankOf(f))
  sheet(f?Accounts.label(f,book):'其他银行',(f?'':'<label>账户<select id="balanceName">'+opts(more.map(k=>[k,Accounts.label(k,book)]),more[0])+'</select></label>')+
    details+(!demo?btn('balancePicker',albumIcon+' 识别余额截图','primary full walletScan',f):'')+
    snapshotDetails(records,discrepancies.filter(d=>d.funding===f))+
    (canMatch?btn('configureAccount',(Finance.custom(f)?'名称与尾号匹配':'银行卡尾号匹配')+icon('ChevronRight'),'menuitem',f):
      !f?'<button type="button" class="menuitem" id="bankTail">银行卡尾号匹配'+icon('ChevronRight')+'</button>':'')+
    '<details class="balanceManual"><summary>手动校准</summary><label>校准余额（元）'+balanceAmount('balanceAmount',r?.cents)+'</label>'+
    '<label>余额时间'+balanceDate('balanceDate',r?.date||Accounts.stamp(new Date()))+'</label>'+
    (r?btn('stampNow','改用现在的时间'):'')+
    '<p class="subhint">'+(r?'校准会替代该时刻及之后的快照，可撤销。':'更新余额不会新增收入或支出。')+'</p><p class="attention" id="balanceWarning" role="alert"></p>'+
    '<div class="actions">'+btn('accounts','返回','secondary')+btn('setBalance','保存余额','primary',f)+'</div></details>'+
    (r?.previous?btn('restoreBalance','恢复上次余额 '+cash(r.previous.cents),'link full',f):'')+
    (records.length?btn('forgetBalance','移除全部快照','link full danger',f):''))
  if(!f)by('bankTail').onclick=()=>configureAccount(by('balanceName').value)
  if(records.length)by('snapshotHistory').onclick=ev=>{
    const button=ev.target.closest('[data-snapshot]')
    if(!button)return
    const selected=records.find(x=>x.index===Number(button.dataset.snapshot))
    const source=book
    sheet('撤销这份快照？',line(selected.date,cash(selected.cents))+'<p class="bodycopy">保留所有交易，按剩余快照重新计算余额。</p>'+
      '<div class="actions">'+btn('editBalance','取消','secondary',f)+'<button class="secondary danger" type="button" id="removeSnapshot">撤销</button></div>')
    by('removeSnapshot').onclick=()=>{
      if(book!==source)return openAccounts()
      updateAccounts(Accounts.removeSnapshot(book,selected.index)).catch(error)
    }
  }
}
async function updateAccounts(next){
  if(saving)return
  saving=true
  try{
    if(!demo)await write(next)
    book=next
    render()
    if(panel.open)openAccounts()
  }finally{saving=false}
}
function setBalance(f){
  const funding=f||by('balanceName').value
  const input=balanceInput('balanceAmount','balanceDate')
  if(!input){by('balanceWarning').textContent='请检查余额和时间，不能选择未来时间。';return}
  const result=Accounts.apply(book,[{funding,...input,timePrecision:'second'}],new Date(),true)
  return updateAccounts(result.book)
}
function revertBalance(f,undo){
  return updateAccounts(Accounts.revert(book,f,undo))
}
// 同一账户可补录多个不同时间的读数。只向用户展示还未保存的候选。
async function showBalanceReview(s){
  const old=book.snapshots?.length?book.snapshots:Accounts.migrate(book).snapshots||[]
  const rows=[]
  s.balances.sort((a,b)=>b.date.localeCompare(a.date))
  for(const b of s.balances){
    const same=t=>b.photoKey&&t.photoKey===b.photoKey||b.funding&&t.funding===b.funding&&t.date===b.date&&t.cents===b.cents
    if(old.some(same)||rows.some(same))continue
    b.checked=!!b.funding&&!b.conflict&&!b.mismatch&&!b.needsReview&&!old.some(t=>t.funding===b.funding&&t.date===b.date)&&
      !rows.some(t=>t.funding===b.funding&&t.date===b.date)&&!(b.timePrecision==='estimated'&&!b.trustedTime)
    rows.push(b)
  }
  s.balanceSkipped=(s.balanceSkipped||0)+s.balances.length-rows.length
  s.balances=rows
  if(!rows.length)return nextPhotoReview(s)
  function note(b){
    if(b.conflict)return '两次识别不一致'
    if(b.mismatch)return '账户与所选不同'
    if(!b.funding||b.needsReview)return '待确认账户'
    return b.timePrecision==='estimated'&&!b.trustedTime?'时间待核':'已读到时间'
  }
  const choices=[['','请选择账户'],...Finance.keys(book).map(f=>[f,Accounts.label(f,book)])]
  const contents=rows.map((b,i)=>'<div class="balanceRow"><label class="balancePick"><input class="balanceCheck" type="checkbox" value="'+i+'" '+(b.checked?'checked':'')+'>'+
    '图 '+(b.pic+1)+'<small>'+note(b)+'</small></label>'+
    balanceAmount('ba'+i,b.cents)+'<select class="chooseBalance" aria-label="第 '+(b.pic+1)+' 张的账户">'+opts(choices,b.funding)+'</select>'+balanceDate('bd'+i,b.date)+'</div>').join('')
  sheet('核对余额',(feedback(s).length?'<p class="subhint">'+e(feedback(s).join('　'))+'</p>':'')+updatedBalances(s)+
    '<p class="subhint">较早的余额只补入历史。请确认截图时间。</p>'+contents+
    '<div class="checkbottom"><div id="balanceSum" role="status"></div>'+btn('confirmBalances','更新余额','primary full')+
    btn('skipBalances',s.rows.length?'跳过余额，继续导入收支':'取消','link full')+'</div>')
  const checks=[...panel.querySelectorAll('.balanceCheck')]
  function refresh(){
    const selected=new Set(),dates=new Set()
    let problem=''
    checks.forEach((box,i)=>{
      if(!box.checked)return
      const x=balanceInput('ba'+i,'bd'+i)
      const f=rows[i].funding
      if(!x||!f){problem='请选择账户并检查金额和时间';return}
      const id=f+'|'+x.date
      if(dates.has(id)||old.some(t=>t.funding===f&&t.date===x.date))problem='该账户同一时间已存在快照，请检查时间'
      dates.add(id)
      selected.add(f)
    })
    by('balanceSum').textContent=problem||(selected.size?'已选 '+selected.size+' 个账户 · '+dates.size+' 份快照':'请选择余额')
    panel.querySelector('[data-act="confirmBalances"]').disabled=!!problem||!selected.size
  }
  checks.forEach(box=>box.onchange=refresh)
  panel.querySelectorAll('.chooseBalance').forEach((x,i)=>x.onchange=()=>{
    rows[i].funding=x.value
    checks[i].checked=!!x.value
    refresh()
  })
  panel.querySelectorAll('.balanceRow input:not([type="checkbox"])').forEach(x=>x.oninput=refresh)
  refresh()
}
async function commitBalances(skip){
  const s=albumSession
  if(!s||!visibleAlbum(s)||demo||saving)return
  if(skip&&!s.rows.length&&s.balances.length)return s.added||s.balanceInfo?donePhotos(s):panel.close()
  const items=[]
  if(!skip)s.balances.forEach((b,i)=>{
    if(!by('ba'+i).closest('.balanceRow').querySelector('input').checked)return
    const x=balanceInput('ba'+i,'bd'+i)
    if(!x)throw Error('余额或时间无效。')
    items.push({...b,...x,...(b.date!==x.date?{timePrecision:'second',trustedTime:true}:{})})
  })
  const result=Accounts.apply(book,items,new Date(),true)
  if(result.updates.length||result.archived){
    saving=true
    try{
      await write(result.book)
      book=result.book
      if(result.updates.length)month=nowMonth()
      render()
    }finally{saving=false}
    if(!visibleAlbum(s))return
  }
  for(const r of result.updates)s.updated.add(r.funding)
  s.balanceArchived=(s.balanceArchived||0)+result.archived
  s.balanceSkipped+=result.skipped+result.duplicate
  balanceFeedback(s)
  nextPhotoReview(s)
}
