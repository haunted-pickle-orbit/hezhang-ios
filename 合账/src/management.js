// 本地统计、快捷指令草稿与定时导入
const unknown='未标明'
let lastSchedule=null
function fundingField(id,value='',filter=false){
  const choices=filter?[['','全部方式'],...same([...Ledger.fundings,unknown])]:[['',unknown],...same(Ledger.fundings)]
  return '<label>付款方式<select id="'+id+'">'+opts(choices,value||'')+'</select></label>'
}
function fundingView(rows){
  const total=sum(rows,'expense')
  if(!total)return ''
  const colors=['#4570ff','#34ce9b','#a896fe','#f09a49','#9775db','#ef8081','#317b87','#8b8eaf','#6a7dce','#974ca6','#42825f']
  const groups=new Map()
  for(const r of rows)if(r.kind==='expense'){
    const key=r.funding||unknown
    const t=groups.get(key)||{key,n:0,amount:0}
    t.n++;t.amount+=r.cents;groups.set(key,t)
  }
  const list=[...groups.values()].sort((a,b)=>b.amount-a.amount).map((a,i)=>({...a,color:a.key===unknown?'#9697a7':colors[i%colors.length]}))
  const graph=masked?'':'<div class="fundbar" aria-hidden="true">'+list.map(r=>'<i style="background:'+r.color+';width:'+r.amount/total*100+'%"></i>').join('')+'</div>'
  return '<section class="section fundview"><div class="row"><h2 class="grow">钱从哪里扣</h2><small>退款前支出</small></div>'+graph+
    list.map(r=>btn('fund','<i class="dot" style="background:'+r.color+'"></i><span class="grow">'+e(r.key)+' <small>'+r.n+' 笔</small></span><b>'+cash(r.amount)+'</b>'+icon('ChevronRight'),'menuitem funding',r.key)).join('')+
    (groups.has(unknown)?'<p class="subhint">账单没写明的付款方式可点进明细补充。</p>':'')+'</section>'
}
function scheduleSummary(){
  if(!book.scheduleEnabled)return '设置快捷指令，按时检查已导出的文件'
  if(!lastSchedule)return '已允许导入，等待快捷指令运行'
  return '上次运行 '+lastWhen()+' · 查看结果'
}
function lastWhen(){
  const d=new Date(lastSchedule.when)
  return [d.getMonth()+1,d.getDate()].join('/')+' '+two(d.getHours())+':'+two(d.getMinutes())
}
function scheduleBox(){
  if(!window.onPhone||demo)return
  sheet('定时导入', '<p class="bodycopy">把微信和支付宝已导出、解压的表格放进专用文件夹。快捷指令按时读取新表格，遇到疑似重复或异常时留给你处理。</p>'+
    (lastSchedule?'<div class="banner"><b>上次运行 · '+e(lastWhen())+'</b><br>'+e(lastSchedule.message)+'</div>':'')+
    '<ol class="steps"><li><b>授权专用文件夹</b><span>在「快捷指令」中用 Scriptable 的 Create File Bookmark 动作选本机专用文件夹，命名为「合账定时导入」。运行一次即可。</span></li>'+
    '<li><b>先试跑，不写入</b><span>另建快捷指令，添加「运行脚本」，选「合账识别版」，Text Input 填「预检账单」。关闭运行时打开 App，后接「显示结果」。没有新文件时会用内置样例自检。</span></li>'+
    '<li><b>设置每天运行</b><span>打开下方开关并保存。把参数改成「定时导入」，改用「显示通知」接收结果。创建「特定时间」自动化，选每天、立即运行这条指令。</span></li></ol>'+
    '<label class="switchline"><span><b>允许定时导入</b><small>只控制合账写入，需另设系统自动化</small></span><input type="checkbox" role="switch" id="allowSync" '+(book.scheduleEnabled?'checked':'')+'></label>'+
    '<p class="bodycopy">试用功能。每轮至多 8 份、共 4 MB。锁屏或权限限制可能中断。如果不能授权文件夹，请改用「打开时自动导入」。</p>'+
    btn('saveschedule','保存设置','primary full'))
}
function saveSchedule(){
  if(!window.onPhone||demo)return
  const enabled=by('allowSync').checked
  return save({...book,scheduleEnabled:enabled},enabled?'已允许，请在快捷指令中设置运行时间':'已关闭定时导入')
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
window.runSchedule=async (saved,files,preview)=>{
  const seed=saved?validate(saved):fresh()
  if(!preview&&!seed.scheduleEnabled)throw Error('请先在合账中允许定时导入。')
  if(preview&&!files.length){
    const source='交易时间,交易对方,收/支,金额,支付方式,当前状态,交易单号\n2026-12-20 09:12:00,样例食堂,支出,9.50,零钱,支付成功,TEST1001\n2026-12-20 15:32:00,样例书店,支出,16.00,储蓄卡,支付成功,TEST1002'
    const {rows,sourceHint}=await BillFiles.read(new File([source],'微信自检.csv'))
    const parsed=Ledger.parse(rows,sourceHint)
    const result=Reconcile.scheduled(fresh(),[{key:'test',parsed}],'trial',today())
    if(result.report.added!==2||totals(result.book.rows).net!==2550)throw Error('自检未通过')
    return {selfTest:true}
  }
  const parts=[]
  for(const f of files){
    try{
      parts.push({key:f.key,parsed:await parsePhoneFile(f)})
    }catch{parts.push({key:f.key})}
  }
  const result=Reconcile.scheduled(seed,parts,uid(),today())
  return preview||!result.report.processed?{report:result.report}:result
}
function inboxBox(){
  if(demo||!pending.length)return
  const plan=Inbox.plan(book,pending)
  const lines=new Map(plan.map(r=>[r.draft,r]))
  const ready=plan.filter(r=>r.state==='ready'),exact=plan.filter(r=>r.state==='exact')
  let html=ready.length?'<p class="bodycopy">已选中信息完整的当日支出。请核对后一起记账，点商户可以单独修改。</p>':''
  const make=(d,i)=>{
    const info=lines.get(d)
    const t=d.type==='list'?'list':info.state
    const meta= t==='list'?d.rows.length+' 笔 · 整屏核对':(d.source||'平台待确认')+' · '+String(d.date||'').slice(5,16)+(d.funding?' · '+d.funding:'')
    const title=t==='list'?(d.source||'账单')+'列表':d.merchant||'待核对'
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
    const n=by('clearDrafts')?.checked?exact.length:0
    by('draftsum').textContent=docs.length?'已选 '+docs.length+' 笔　合计 '+cash(docs.reduce((a,d)=>a+d.cents,0))+(n?'　忽略 '+n+' 笔':''):(n?'忽略 '+n+' 笔已有订单':'请先选择要处理的草稿')
    const b=panel.querySelector('[data-act="commitInbox"]')
    b.textContent=!docs.length&&n?'确认忽略':'确认入账'
    b.disabled=!n&&!docs.length
  }
  panel.querySelectorAll('.pickdraft,#clearDrafts').forEach(c=>c.onchange=update)
  update()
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
  if(selected.length){month=nowMonth();reset()}
  try{
    await save(next,'已记 '+selected.length+' 笔'+(ignored.length?'，忽略 '+ignored.length+' 笔重复草稿':''),'list',true)
  }catch(err){pending=before;throw err}
}
