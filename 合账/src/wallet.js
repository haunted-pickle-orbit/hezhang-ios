// 账户余额独立于所选月份。未录入与真实零余额分别展示。
function walletStrip(){
  const {list,sum}=Accounts.report(book)
  return btn('accounts',icon('Wallet')+'<span class="grow">当前余额估算</span><b>'+(list.length?cash(sum):'录入余额')+'</b>'+icon('ChevronRight'),'menuitem walletStrip')
}
function openAccounts(){
  const {list,sum,uncertain,unknown}=Accounts.report(book)
  const balances=new Map(list.map(b=>[b.funding,b]))
  const keys=[...new Set([...Accounts.common,...balances.keys()])]
  const items=keys.map((f,i)=>{
    const r=balances.get(f)
    const note=r?(r.timePrecision==='estimated'?'约 ':'')+r.date.slice(r.date.startsWith(today().slice(0,4))?5:0,16)+(r.uncertain?' · 时间重叠':''):''
    return btn('editBalance','<i class="accountDot color'+i+'"></i><span class="grow">'+e(Accounts.label(f))+
      (note?'<small>'+e(note)+'</small>':'')+'</span>'+(r?'<b>'+cash(r.value)+'</b>':'<span class="muted">未录入</span>')+icon('ChevronRight'),'menuitem accountItem',f)
  }).join('')
  sheet('我的账户','<div class="walletTotal"><small>已录 '+list.length+' 个账户 · 当前估算合计</small><strong>'+
    (list.length?cash(sum):'—')+'</strong></div>'+items+
    (list.length<Accounts.all.length?btn('editBalance',icon('Plus')+' 其他账户','link otherAccount'):'')+
    (list.length?'<p class="subhint">从各账户余额时间起，按已记收支与退款估算。与所选月份无关。</p>':'')+
    (unknown||uncertain?'<p class="banner warn">'+[unknown?unknown+' 笔账户未明确':'',uncertain?uncertain+' 笔与余额时间重叠':''].filter(Boolean).join('，')+'，未调整余额。</p>':'')+
    (demo?'':btn('photos','从相册更新余额','primary full')))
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
function editBalance(f){
  if(masked)return sheet('金额已隐藏','<p class="bodycopy">请先在首页显示金额，再校准余额。</p>'+btn('accounts','返回','secondary full'))
  const list=Accounts.report(book).list
  const r=list.find(x=>x.funding===f)
  const more=Accounts.all.filter(k=>!list.some(x=>x.funding===k))
  const details=r?line('余额之后收入',cash(r.income))+line('支出',cash(r.expense))+line('退款',cash(r.refund))+line('当前估算',cash(r.value)):''
  sheet(f?Accounts.label(f):'添加账户',(f?'':'<label>账户<select id="balanceName">'+opts(more.map(k=>[k,Accounts.label(k)]),more[0])+'</select></label>')+
    details+'<label>校准余额（元）'+balanceAmount('balanceAmount',r?.cents)+'</label>'+
    '<label>余额时间'+balanceDate('balanceDate',r?.date||Accounts.stamp(new Date()))+'</label>'+
    (r?btn('stampNow','改用现在的时间'):'')+
    '<p class="subhint">更新余额不会新增收入或支出。</p><p class="attention" id="balanceWarning" role="alert"></p>'+
    '<div class="actions">'+btn('accounts','返回','secondary')+btn('setBalance','保存余额','primary',f)+'</div>'+
    (r?.previous?btn('restoreBalance','恢复上次余额 '+cash(r.previous.cents),'link full',f):'')+
    (r?btn('forgetBalance','移除余额','link full danger',f):''))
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
  const next=book.balances.flatMap(r=>r.funding!==f?[r]:undo&&r.previous?[r.previous]:[])
  return updateAccounts({...book,balances:next})
}
// 相册可混选余额和流水，保留各张候选供更正时间，同账户最多选一张。
async function showBalanceReview(s){
  const groups=new Set(),old=new Map((book.balances||[]).map(b=>[b.funding,b]))
  const rows=[]
  s.balances.sort((a,b)=>b.date.localeCompare(a.date))
  for(const b of s.balances){
    const latest=old.get(b.funding)
    if(latest&&(b.date<latest.date||b.date===latest.date&&b.cents===latest.cents||
      b.photoKey&&[latest.photoKey,latest.previous?.photoKey].includes(b.photoKey)))continue
    if(b.funding&&rows.some(t=>t.funding===b.funding&&t.date===b.date&&t.cents===b.cents))continue
    b.checked=!!b.funding&&!groups.has(b.funding)&&b.date!==latest?.date
    groups.add(b.funding)
    rows.push(b)
  }
  s.balanceSkipped=s.balances.length-rows.length
  s.balances=rows
  if(!rows.length)return commitBalances(true)
  const contents=rows.map((b,i)=>'<div class="balanceRow"><label class="balancePick"><input class="balanceCheck" type="checkbox" value="'+i+'" '+(b.checked?'checked':'')+'>'+
    '图 '+(b.pic+1)+'<small>'+(b.timePrecision==='estimated'?'时间待核':'已读到时间')+'</small></label>'+
    balanceAmount('ba'+i,b.cents)+'<select class="chooseBalance" aria-label="第 '+(b.pic+1)+' 张的账户">'+opts([['','请选择账户'],...Accounts.all.map(f=>[f,Accounts.label(f)])],b.funding)+'</select>'+balanceDate('bd'+i,b.date)+'</div>').join('')
  sheet('核对余额','<p class="subhint">每个账户选一张。请核对截图时间，余额不计入收入。</p>'+contents+
    '<div class="checkbottom"><div id="balanceSum" role="status"></div>'+btn('confirmBalances','更新余额','primary full')+
    btn('skipBalances',s.rows.length?'跳过余额，继续导入收支':'取消','link full')+'</div>')
  const checks=[...panel.querySelectorAll('.balanceCheck')]
  function refresh(){
    let n=0,total=0,bad=false
    checks.forEach((box,i)=>{
      if(!box.checked)return
      const x=balanceInput('ba'+i,'bd'+i)
      if(!x||!rows[i].funding||old.get(rows[i].funding)?.date>=x.date)bad=true
      else{total+=x.cents;n++}
    })
    by('balanceSum').textContent=bad?'请选择账户并检查金额，时间须晚于已录余额':n?'已选 '+n+' 个账户 · '+cash(total):'请选择余额'
    panel.querySelector('[data-act="confirmBalances"]').disabled=bad||!n
  }
  checks.forEach((box,i)=>box.onchange=()=>{
    if(box.checked)checks.forEach((x,j)=>{if(j!==i&&rows[i].funding===rows[j].funding)x.checked=false})
    refresh()
  })
  panel.querySelectorAll('.chooseBalance').forEach((x,i)=>x.onchange=()=>{
    rows[i].funding=x.value
    checks[i].checked=!!x.value
    checks[i].onchange()
  })
  panel.querySelectorAll('.balanceRow input:not([type="checkbox"])').forEach(x=>x.oninput=refresh)
  refresh()
}
async function commitBalances(skip){
  const s=albumSession
  if(!s||!visibleAlbum(s)||demo||saving)return
  if(skip&&!s.rows.length&&s.balances.length)return panel.close()
  const items=[]
  if(!skip)s.balances.forEach((b,i)=>{
    if(!by('ba'+i).closest('.balanceRow').querySelector('input').checked)return
    const x=balanceInput('ba'+i,'bd'+i)
    if(!x)throw Error('余额或时间无效。')
    items.push({...b,...x,timePrecision:b.date===x.date?b.timePrecision:'second'})
  })
  const result=Accounts.apply(book,items)
  if(result.updates.length){
    saving=true
    try{await write(result.book);book=result.book;render()}finally{saving=false}
    if(!visibleAlbum(s))return
  }
  const count=s.balanceSkipped+result.skipped+result.duplicate
  s.balanceInfo=[result.updates.length?'更新 '+result.updates.length+' 个账户 · 估算合计 '+cash(Accounts.report(book).sum):'未更新余额',
    count?'已跳过 '+count+' 条较早、重复或时间冲突的余额':''].filter(Boolean).join('，')
  if(s.rows.length)return routePhotos(s)
  donePhotos(s)
}
