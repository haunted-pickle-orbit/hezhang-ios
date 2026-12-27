// 本地统计、快捷指令草稿与手动账单导入
const unknown='未标明'
function fundingField(id,value='',filter=false){
  const used=book.rows.map(r=>r.funding||unknown)
  const preferred=['农业银行储蓄卡','工商银行储蓄卡','农业银行信用卡','工商银行信用卡','零钱','余额','零钱通','余额宝','花呗','银行卡','信用卡','储蓄卡','农业银行','工商银行']
  const items=filter?[...new Set([...used,...used.map(Accounts.key)])]:[...new Set([...preferred,...used.filter(x=>x!==unknown),...Ledger.fundings,value].filter(Boolean))]
  const choices=[['',filter?'全部方式':unknown],...items.map(v=>[v,Accounts.label(v)])]
  return '<label>扣款或到账账户<select id="'+id+'">'+opts(choices,value||'')+'</select></label>'
}
function fundingView(rows,type='expense'){
  const incoming=type==='income',total=sum(rows,type)
  if(!total)return ''
  const colors=['var(--signal)','#62b59e','#7e9bb1','#a69fae','#c8ab89','#9fbaa2','#abbbbb']
  const groups=new Map()
  for(const r of rows)if(r.kind===type){
    const key=Accounts.key(r.funding)||unknown
    const t=groups.get(key)||{key,n:0,amount:0}
    t.n++;t.amount+=r.cents;groups.set(key,t)
  }
  const list=[...groups.values()].sort((a,b)=>b.amount-a.amount).map((a,i)=>({...a,color:a.key===unknown?'#9697a7':colors[i%colors.length]}))
  const graph=masked?'':'<div class="fundbar" aria-hidden="true">'+list.map(r=>'<i style="background:'+r.color+';width:'+r.amount/total*100+'%"></i>').join('')+'</div>'
  return '<section class="section fundview"><div class="row"><h2 class="grow">'+(incoming?'收入到账':'钱从哪里扣')+'</h2><small>'+(incoming?'合计 ':'退款前 ')+cash(total)+'</small></div>'+graph+
    list.map(r=>btn(incoming?'incomeFund':'fund','<i class="dot" style="background:'+r.color+'"></i><span class="grow">'+e(Accounts.label(r.key))+' <small>'+r.n+' 笔</small></span><b>'+cash(r.amount)+'</b>'+icon('ChevronRight'),'menuitem funding',r.key)).join('')+
    (groups.has(unknown)?'<p class="subhint">未标明的账户可点进明细补充。</p>':'')+'</section>'
}
async function parsePhoneFile(f){
  const bytes=Uint8Array.from(atob(f.body),c=>c.charCodeAt(0))
  const {rows,sourceHint}=await BillFiles.read(new File([bytes],f.name))
  return Ledger.parse(rows,sourceHint)
}
window.parseForPhone=async files=>{
  const result=[]
  for(const f of files)result.push(await parsePhoneFile(f))
  return result
}
function inboxBox(){
  if(demo||!pending.length)return
  const plan=Inbox.plan(book,pending)
  const lines=new Map(plan.map(r=>[r.draft,r]))
  const ready=plan.filter(r=>r.state==='ready'),exact=plan.filter(r=>r.state==='exact')
  let html=(pending.length>1?btn('allpending','一起核对所有草稿','secondary full'):'')+(ready.length?'<p class="bodycopy">已选中信息完整的当日支出。请核对后一起记账，点商户可以单独修改。</p>'+btn('draftAll','取消全选','link'):'')
  const make=(d,i)=>{
    const info=lines.get(d)
    const t=d.type==='list'?'list':info.state
    const meta= t==='list'?d.rows.length+' 笔 · 整屏核对':(d.source||'平台待确认')+' · '+String(d.date||'').slice(5,16)+(d.funding?' · '+d.funding:'')
    const title=t==='list'?(d.incomeCards?(d.source||'')+'收入':(d.source||'账单')+'列表'):d.merchant||'待核对'
    const toggle=t==='ready'?'<input type="checkbox" class="pickdraft" value="'+i+'" aria-label="选择第 '+(i+1)+' 笔" checked>':''
    const badge=t==='possible'?'可能重复':t==='exact'?'已在账本':t==='check'?'单独核对':''
    const main='<span class="grow"><b>'+e(title)+'</b><small>'+e(meta)+'</small></span>'+(d.cents?'<b>'+cash(d.cents)+'</b>':'')+icon('ChevronRight')
    return '<div class="draftitem"><div class="row">'+toggle+btn('openpending',main,'row grow expand',i)+'</div>'+
      (badge?'<p class="subhint '+(t==='exact'?'':'attention')+'">'+e(info.reason||badge)+'</p>':'')+'</div>'
  }
  const group=(label,states)=>{
    const rows=pending.map((d,i)=>states.includes(lines.get(d)?.state||'list')?make(d,i):'').join('')
    return rows?'<h3 class="drafthead">'+label+'</h3>'+rows:''
  }
  html+=group('可以一起记',['ready'])+group('逐笔核对',['check','possible'])+group('账单列表',['list'])+group('已有相同订单',['exact'])
  if(exact.length)html+='<label class="previewcheck"><input type="checkbox" id="clearDrafts">同时忽略 '+exact.length+' 笔与账本一致的草稿</label>'
  if(ready.length||exact.length)html+='<div class="checkbottom"><div id="draftsum" aria-live="polite"></div>'+btn('commitInbox','确认入账','primary full')+'</div>'
  sheet('待核对',html)
  if(!ready.length&&!exact.length)return
  const update=()=>{
    const docs=chosenDrafts()
    const all=panel.querySelector('[data-act="draftAll"]')
    if(all)all.textContent=docs.length===ready.length?'取消全选':'全选'
    const n=by('clearDrafts')?.checked?exact.length:0
    by('draftsum').textContent=docs.length?'已选 '+docs.length+' 笔　合计 '+cash(docs.reduce((a,d)=>a+d.cents,0))+(n?'　忽略 '+n+' 笔':''):(n?'忽略 '+n+' 笔已有订单':'请先选择要处理的草稿')
    const b=panel.querySelector('[data-act="commitInbox"]')
    b.textContent=!docs.length&&n?'确认忽略':'确认入账'
    b.disabled=!n&&!docs.length
  }
  panel.querySelectorAll('.pickdraft,#clearDrafts').forEach(c=>c.onchange=update)
  update()
}
function selectDrafts(){
  const boxes=[...panel.querySelectorAll('.pickdraft')]
  const on=!boxes.every(n=>n.checked)
  boxes.forEach(c=>c.checked=on)
  boxes[0]?.onchange()
}
function chosenDrafts(){
  return [...panel.querySelectorAll('.pickdraft:checked')].map(c=>pending[+c.value])
}
async function commitInbox(){
  if(demo)return
  const selected=chosenDrafts().map(d=>d.uid)
  const ignored=by('clearDrafts')?.checked?Inbox.plan(book,pending).filter(r=>r.state==='exact').map(r=>r.draft.uid):[]
  if(!selected.length&&!ignored.length)return
  const next=Inbox.commit(book,pending,selected,ignored,uid())
  const before=pending
  const handled=new Set([...selected,...ignored])
  pending=pending.filter(d=>!handled.has(d.uid))
  if(selected.length){month=months(next.rows.filter(r=>r.batch===next.history[0].id))[0]||month;reset()}
  try{
    await save(next,'已记 '+selected.length+' 笔'+(ignored.length?'，忽略 '+ignored.length+' 笔重复草稿':''),'list',true)
  }catch(err){pending=before;throw err}
}
