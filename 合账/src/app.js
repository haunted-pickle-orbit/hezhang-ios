(() => {
'use strict'
const by=id=>document.getElementById(id), main=by('page'), panel=by('sheet'), nav=by('nav')
const {classify,categories}=Ledger, {read,write,fresh,download,validate}=BookStore
const e=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const icon=k=>ICONS[k], two=x=>String(x).padStart(2,'0')
function today(){const d=new Date();return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())}
const nowMonth=()=>today().slice(0,7)
const label=m=>m.slice(0,4)+'年'+Number(m.slice(5))+'月'
const names={expense:'支出',income:'收入',refund:'退款',neutral:'不计收支'}
const platform=s=>s==='微信'?'微信支付':'支付宝'
const sum=(rows,k)=>rows.reduce((n,r)=>r.kind===k?n+r.cents:n,0)
const totals=rs=>{const expense=sum(rs,'expense'),income=sum(rs,'income'),refund=sum(rs,'refund');return {expense,income,refund,net:expense-refund,balance:income+refund-expense}}
const months=rows=>[...new Set(rows.map(r=>r.date.slice(0,7)))].sort().reverse()
const byDate=(x,y)=>y.date.slice(0,10).localeCompare(x.date.slice(0,10))||x.date.localeCompare(y.date)
const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
const sourceList=['微信','支付宝']
let book=fresh(), backup, demo=false, screen='list', month=nowMonth(), source='',query='',kind='',cat='',fund='',masked=false,limit=70
let saving=false, timer, staged, rawDraft, pending=[], listDraft
const money=n=>(n<0?'-':'')+'¥'+(Math.abs(n)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const cash=n=>masked?'••••':money(n)
const btn=(action,text,cls='link',arg='')=>'<button type="button" data-act="'+action+'" data-val="'+e(arg)+'" class="'+cls+'">'+text+'</button>'
const ibtn=(a,k,title,extra='')=>'<button type="button" class="icon '+extra+'" aria-label="'+title+'" data-act="'+a+'">'+icon(k)+'</button>'
const line=(k,v)=>'<div class="line"><span class="muted">'+e(k)+'</span><span>'+e(v)+'</span></div>'
const menu=(action,k,title)=>btn(action,icon(k)+e(title)+icon('ChevronRight'),'menuitem')
const opts=(a,selected)=>a.map(([v,t])=>'<option value="'+e(v)+'" '+(v===selected?'selected':'')+'>'+e(t)+'</option>').join('')
const same=a=>a.map(s=>[s,s])
function toast(t){clearTimeout(timer);by('toast').textContent=t;by('toast').hidden=false;timer=setTimeout(()=>by('toast').hidden=true,2900)}
function sheet(title,body){
  panel.innerHTML='<div class="shead"><h2 id="sheet-title">'+e(title)+'</h2>'+ibtn('close','X','关闭')+'</div>'+body
  if(!panel.open)panel.showModal()
  panel.scrollTop=0
}
function error(err){sheet('请检查', '<p class="bodycopy">'+e(err.message||String(err))+'</p>'+btn('close','知道了','primary full'))}
function reset(){query=cat=kind=source=fund='';limit=70}
function go(s,top=true){panel.close();by('toast').hidden=true;screen=s;render();if(top)window.scrollTo(0,0)}
async function save(next,msg,s=screen,top=false){
  if(saving)return
  saving=true
  try{
    if(!demo)await write(next)
    book=next;go(s,top);toast(msg)
  } finally {saving=false}
}
/*DASHBOARD*/
function tile(r){
  const v=r.kind==='refund'?['RotateCcw','money']:r.kind==='income'?['Wallet','money']:/咖啡|茶饮|奶茶/.test(r.merchant)?['Coffee','tea']:({
    '餐饮':['Utensils','food'],'日用':['Store','misc'],'购物':['ShoppingCart','tea'],'交通':['TrainFront','train'],'娱乐':['Gamepad2','tea'],'学习':['BookOpen','train'],'医疗':['Cross','food'],'住房':['House','misc'],'通讯':['Phone','train'],'转账':['ArrowLeftRight','money'],'人情':['Gift','food']
  }[r.category]||['ReceiptText','tea'])
  return '<span class="tile '+v[1]+'">'+icon(v[0])+'</span>'
}
function entry(r,idx){
  const pos=r.kind==='income'||r.kind==='refund',neutral=r.kind==='neutral'
  return btn('detail',tile(r)+'<span class="grow"><b>'+e(r.merchant)+'</b><small>'+platform(r.source)+' · '+(r.note.includes('仅日期')?'仅日期':r.date.slice(11,16))+(r.funding?' · '+e(r.funding):'')+(neutral||r.kind==='refund'?' · '+names[r.kind]:'')+(r.via==='quick'?' · 快捷记账':r.via==='list'?' · 列表':r.via==='inbox'?' · 核对':'')+'</small></span><span class="amt '+(pos?'pos':neutral?'muted':'')+'">'+(masked||neutral?'':pos?'+':'-')+cash(r.cents)+'</span>','entry',idx)
}
function home(){
  const isStats=screen==='stats', noData=!book.rows.length
  const base=book.rows.filter(r=>r.date.startsWith(month)&&(!source||r.source===source))
  const rows=isStats?base:base.filter(r=>(!fund||(r.funding||unknown)===fund)&&(!cat||r.category===cat)&&(!kind||r.kind===kind)&&(!query||[r.merchant,r.note,r.category,r.source,r.date,r.funding||unknown,masked?'':(r.cents/100).toFixed(2)].join(' ').toLowerCase().includes(query.toLowerCase()))).sort(byDate)
  const active=!isStats&&(cat||kind||query||fund)
  let html=head(isStats?'统计':'合账')+hero(rows,!!active)
  if(!demo&&pending.length)html+=inboxCard()
  if(noData)return html+welcome()
  if(isStats)html+=trend(rows)
  html+='<div class="filters"><h2 class="grow">'+(isStats?'支付平台':'收支明细')+'</h2>'+['',...sourceList].map((s,i)=>btn('src',(s||'全部'),'chip '+(source===s?'on':''),s)).join('')+
    (isStats?'':ibtn('filter','SlidersHorizontal','筛选',active?'active':''))+'</div>'

  if(!demo&&!isStats){
    const old=book.rows.findIndex(oldMerchantError)
    if(old>=0)html+=btn('detail','有一笔旧记录的商户可能识别有误，点此核对 '+icon('ChevronRight'),'banner warn full',old)
  }
  if(isStats)return html+stats(base)
  if(active)html+=btn('clear',e([query,cat,names[kind],fund].filter(Boolean).join(' · '))+' ×','tag break')
  const idx=new Map(book.rows.map((r,i)=>[r,i]))
  if(!rows.length)return html+'<section class="empty"><h2>没有符合条件的账单</h2>'+btn('clear','重置筛选')+'　'+btn('month','切换月份')+'</section>'
  const daily={}
  for(const r of rows)(daily[r.date.slice(0,10)]??=[]).push(r)
  html+='<div class="days">'
  let used=0
  for(const [d,rs] of Object.entries(daily)){
    const dt=new Date(d+'T12:00:00'), t=totals(rs)
    html+='<div class="dhead"><b>'+Number(d.slice(5,7))+'月'+dt.getDate()+'日  周'+'日一二三四五六'[dt.getDay()]+'</b><span>'+(t.refund?'净支出 ':'支出 ')+cash(t.net)+'</span></div>'
    html+='<div class="group">'+rs.slice(0,limit-used).map(r=>entry(r,idx.get(r))).join('')+'</div>'
    used+=rs.length;if(used>=limit)break
  }
  return html+'</div>'+(rows.length>limit?btn('next','继续查看明细','secondary full'):'')
}
function stats(rows){
  const t=totals(rows)
  let html='<div class="section"><h2>收支汇总</h2>'+line('支出原额',cash(t.expense))+line('已退回',cash(t.refund))+line('收入',cash(t.income))+line('不计收支',cash(sum(rows,'neutral')))+
  '<p class="bodycopy" style="margin-top:12px">净支出按支出减去当月退款计算。只按独立退款流水抵扣，原单上的退款状态不重复抵扣。</p></div>'
  const list=categories.map(c=>[c,sum(rows.filter(r=>r.category===c),'expense')]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1])
  return fundingView(rows)+html+'<div class="section"><h2>支出分类</h2><p class="muted">按退款前金额统计，可点分类查看明细</p>'+list.map(([c,n])=>btn('rank','<span class="row"><span>'+c+'</span><b>'+cash(n)+'</b></span><div class="bar"><i style="width:'+(masked?0:100*n/t.expense)+'%"></i></div>','rank',c)).join('')+(list.length?'':'<p class="empty">本月暂无支出</p>')+'</div>'
}
function disclosure(i,n,k,body){return '<details><summary><span class="round '+i+'">'+icon(k)+'</span>'+n+icon('ChevronRight')+'</summary><p>'+body+'</p></details>'}
function importView(){
  const quick=window.onPhone?(book.quickLimit?'不超过 '+money(book.quickLimit)+' 可直接记':'每笔核对，可开启直接入账'):'查看 iPhone 设置方法'
  return head('导入账单')+'<section class="importbox smallbox"><div class="bigicon">'+icon('FileDown')+'</div><div class="grow"><h2>导入对账文件</h2><p>微信 XLSX · 支付宝 CSV</p></div>'+btn('pick','选文件','primary')+'</section>'+
  '<section class="tools">'+tool('text','ScanText','识别账单文字','付款详情或整屏账单，批量核对')+
  tool('quick','Phone','操作按钮记账',quick)+
  (window.onPhone&&!demo?tool('schedule','RotateCcw','定时导入',scheduleSummary()):'')+tool('manual','Plus','手动补一笔','填写金额、商户和时间')+'</section>'+
  '<section class="section"><h2>如何获取账单？</h2>'+
  disclosure('wx','微信支付','Banknote','微信 → 我 → 服务 → 钱包 → 账单 → 右上角常见问题或客服中心 → 下载账单 → 用于个人对账。选择时间范围和全部交易，下载后保存到「文件」，选原始 XLSX。')+
  disclosure('ali','支付宝','Wallet','支付宝 → 我的 → 账单 → 右上角 ··· → 开具交易流水证明（或下载交易流水）→ 用于个人对账。按提示下载并解压，选里面的 CSV。请勿用 Excel 另存。')+
  '</section><section class="section"><h2>导入记录</h2>'+
  (book.history.slice(0,20).map(h=>'<div class="hist"><span>'+e(h.date)+'</span><span>'+(h.mode==='scheduled'?'定时 · ':'')+e(h.source)+'</span><small>新增 '+h.n+' 笔</small>'+btn('undo','撤销','link',h.id)+'</div>').join('')||'<p class="muted">还没有导入记录</p>')+
  '</section><div class="notice">'+icon('ShieldCheck')+'账单仅在本机处理</div>'
}
function tool(action,k,title,sub){
  return btn(action,'<span class="tile">'+icon(k)+'</span><span class="grow"><b>'+title+'</b><small>'+e(sub)+'</small></span>'+icon('ChevronRight'),'menuitem tool')
}
function demoBook(){
  const data=[[26,13.5,'瑞幸咖啡','10:24'],[26,40,'校园食堂','12:08'],[25,3,'城市地铁','08:17'],[25,2000,'生活费','11:00'],[25,89,'京东商城','20:36']]
  const rest=[23,37,44,28,56,36,18,41,76,35,22,39,73,26,52,21,30,31,54,37,94,51,35,67]
  rest[0]+=1123-rest.reduce((a,b)=>a+b,0)
  rest.forEach((n,i)=>data.push([24-i,n,['南门超市','校园食堂','书店','同学聚餐','电影院','网约车','文具店','体育用品'][i%8],'16:00']))
  const rows=data.map(([d,n,m,t],i)=>{const alipay=i===1||i===4||i>4&&i%2;return {id:String(i),date:'2026-12-'+two(d)+' '+t+':00',cents:Math.round(n*100),merchant:m,kind:i===3?'income':'expense',category:i===3?'收入':classify(m),source:alipay?'支付宝':'微信',funding:alipay?['花呗','余额','信用卡'][i%3]:['零钱','储蓄卡'][i%4===0?0:1],note:'演示数据',batch:'demo'+Number(!!alipay)}})
  const history=[0,1].map(i=>({id:'demo'+i,source:i?'支付宝':'微信支付',n:rows.filter(r=>r.batch==='demo'+i).length,date:'2026-12-'+(26-i)}))
  return {v:1,rows,history}
}

function pickMonth(){
  const all=[...new Set([nowMonth(),...months(book.rows)])].sort().reverse()
  sheet('选择月份',all.map(m=>btn('usemonth',label(m)+(m===month?icon('Check'):''),'menuitem',m)).join(''))
}
function oldMerchantError(r){
  return !r.corrected&&r.note==='单笔详情'&&/^式(?:$|[:：\s]|零钱|余额|花呗|.*银行)/.test(r.merchant)
}
function detail(i){
  const r=book.rows[i]
  const edit=(!r.batch||['list','inbox'].includes(r.via))&&!masked
  sheet(r.merchant,(oldMerchantError(r)?'<p class="banner warn">旧版可能把付款方式当成付款方。请对照原单检查商户和收支方向。'+(masked?'请先关闭隐藏金额，再来修改。':'')+'</p>':'')+
  line('金额',cash(r.cents))+line('平台',platform(r.source))+line('交易时间',r.date)+
  line('来源',r.via==='quick'?'快捷指令 · 直接入账':r.via==='list'?'账单列表识别':r.via==='inbox'?'快捷指令 · 集中核对':r.batch?'文件导入':'单笔记录')+(r.note&&r.via!=='quick'&&r.via!=='list'?'<p class="bodycopy" style="margin:12px 0">'+e(r.note)+'</p>':'')+
  (edit?'<label>商户或用途<input id="revisedname" maxlength="100" value="'+e(r.merchant)+'"></label><label>金额（元）<input inputmode="decimal" id="revisedcents" maxlength="13" value="'+(r.cents/100).toFixed(2)+'"></label>':'')+
  '<label>收支类型<select id="editkind">'+opts(Object.entries(names),r.kind)+'</select></label>'+
  '<label>分类<select id="editcat">'+opts(same(categories),r.category)+'</select></label>'+
  fundingField('editfund',r.funding)+
  (r.merchant==='未知商户'?'':'<label class="previewcheck"><input id="remember" type="checkbox" '+((book.merchants||[]).some(m=>m.name===r.merchant)?'checked':'')+'>以后同名商户的支出也用这个分类</label>')+
  '<div id="editerr"></div><div class="actions">'+btn('delete','删除','secondary danger',i)+btn('update','保存','primary',i)+'</div>')
}
function filterBox(search){
  sheet(search?'搜索本月明细':'筛选本月明细','<label>商户、备注、日期或金额<input id="needle" maxlength="80" type="search" placeholder="例如 食堂" value="'+e(query)+'"></label>'+
  '<label>收支类型<select id="types">'+opts([['','全部类型'],...Object.entries(names)],kind)+'</select></label>'+
  '<label>分类<select id="cats">'+opts([['','全部分类'],...same(categories)],cat)+'</select></label>'+
  '<div class="actions">'+btn('clear','重置','secondary')+btn('apply','查看结果','primary')+'</div>')
  by('cats').parentElement.insertAdjacentHTML('afterend',fundingField('filterfund',fund,true))
  if(search)by('needle').focus()
}
/*REVIEW*/
function draft(d={},pendingID=''){
  rawDraft={...d,pendingID}
  const date=d.date||today()+' '+new Date().toTimeString().slice(0,8)
  sheet(d.cents?'核对单笔详情':'手动补一笔',(d.cents?'<p class="banner">'+e(d.reason||'请核对金额、收支方向和交易时间。')+' 未识别到时间时默认使用当前时间。</p>':'')+
  '<div class="compact"><label>平台<select id="dsrc">'+opts([['','请选择'],...same(sourceList)],d.source||source)+'</select></label><label>类型<select id="dkind">'+opts(Object.entries(names),d.kind||'expense')+'</select></label></div>'+
  '<label>金额（元）<input id="dcents" inputmode="decimal" maxlength="13" placeholder="0.00" value="'+(d.cents?(d.cents/100).toFixed(2):'')+'"></label><label>商户或用途<input id="dname" maxlength="100" value="'+e(d.merchant)+'"></label>'+
  '<label>时间<input type="datetime-local" step="1" id="dtime" value="'+e(date.replace(' ','T'))+'"></label>'+
  fundingField('dfund',d.funding)+'<label>分类<select id="dcat">'+opts([['','自动判断'],...same(categories)],'')+'</select></label><div id="dwarning"></div>'+
  '<div class="actions">'+(pendingID?btn('ignore','忽略这笔','secondary',pendingID):'')+btn('submit','保存这笔','primary')+'</div>')
}
async function saveDraft(force){
  const s=by('dsrc').value,v=by('dcents').value.trim(),m=by('dname').value.trim(),k=by('dkind').value
  let d=by('dtime').value.replace('T',' ')
  if(d.length===16)d+=':00'
  const bad=t=>by('dwarning').innerHTML='<p class="banner warn">'+t+'</p>'
  if(!sourceList.includes(s)||!m||!/^\d{1,10}(\.\d{1,2})?$/.test(v)||!Number(v)||d.length!==19)return bad('请选择平台，填写有效的时间、金额和商户。')
  const r={id:'single:'+uid(),merchant:m,funding:by('dfund').value,cents:Math.round(Number(v)*100),category:by('dcat').value||(k==='expense'?BookSchema.category(book,m):classify(m)),source:s,date:d,kind:k,note:rawDraft.cents?'单笔详情':'手动添加'}
  if(rawDraft.order&&k!=='refund'&&(!rawDraft.source||s===rawDraft.source))r.id=(s==='微信'?'wx':'ali')+':t:'+encodeURIComponent(rawDraft.order)
  if(book.rows.some(t=>t.id===r.id))return bad('相同订单号已在账本中，无需再记。')
  const existing=Capture.index(book.rows).find(r)
  if(!force&&existing){
    bad('可能已记过。账本中有 '+e(existing.merchant)+' '+e(existing.date)+' '+cash(existing.cents)+'，请核对。')
    by('dwarning').innerHTML+=btn('force','仍要保存为另一笔','link');return
  }
  const next={...book,rows:[...book.rows,r]}
  if(rawDraft.pendingID)next.seen=[...(book.seen||[]),rawDraft.pendingID]
  const old=pending
  pending=pending.filter(t=>t.uid!==rawDraft.pendingID)
  month=d.slice(0,7);reset()
  try{await save(next,'已记一笔','list',true)}catch(err){pending=old;throw err}
}
async function prepare(files,keys=[]){
  if(!files.length)return
  if(demo)throw Error('请先退出演示，再导入实际账单。')
  if(files.length>8)throw Error('一次最多选择 8 个文件。')
  staged=null
  sheet('正在读取','<p class="bodycopy">正在本机读取账单，请稍候。</p>')
  const requests=[]
  for(const file of files){
    const {rows:cells,sourceHint}=await BillFiles.read(file)
    requests.push(Ledger.parse(cells,sourceHint))
  }
  if(!panel.open)return
  const plan=Reconcile.plan(book,requests)
  const {rows,fuzzy,pairs,summaries,invalid,skipped,duplicates,funds,conflicts}=plan
  staged={...plan,keys}
  if(keys.length&&!invalid&&!fuzzy.length&&!conflicts.length){
    if(rows.length||funds.size)return commit()
    if(duplicates||skipped)return save({...book,consumed:[...(book.consumed||[]),...keys]},'文件夹内没有需要新增的记录','list')
  }
  const t=totals(rows)
  sheet('核对导入','<p class="bodycopy">'+summaries.join('　')+'</p>'+
    '<div id="importcount">'+line('新增',rows.length+' 笔')+'</div>'+line('已重复',duplicates+' 笔')+line('跳过 / 无法识别',skipped+' / '+invalid+' 笔')+
    '<div id="importsum" aria-live="polite">'+line('新增净支出',money(t.net))+line('新增收入',money(t.income))+'</div>'+
    (funds.size?'<p class="banner">同订单补全付款方式 '+funds.size+' 笔，保留原分类和金额。</p>':'')+
    (conflicts.length?'<p class="banner warn">同单号金额或方向有变化，共 '+conflicts.length+' 笔，保留原记录。请核对。<br>'+conflicts.slice(0,6).map(({before:b,after:a})=>e(b.date.slice(5,16)+' '+b.merchant+'　账本 '+names[b.kind]+money(b.cents)+'，文件 '+names[a.kind]+money(a.cents))).join('<br>')+'</p>':'')+
    (skipped||invalid?'<p class="banner warn">'+(skipped?'已跳过未完成或零元交易。':'')+(invalid?'无法识别的行请与原文件核对。':'')+'</p>':'')+
    (fuzzy.length?'<p class="banner warn">以下 '+fuzzy.length+' 笔与已有记录金额相同且时间接近，默认不导入。确认属于另一笔再勾选。上方金额会随选择更新。</p>'+fuzzy.map((r,i)=>{const t=pairs[i];return '<label class="previewcheck"><input class="fuzzy" type="checkbox" value="'+i+'"><span>'+e(r.date)+' '+e(r.merchant)+' '+money(r.cents)+'<br><small>账本已有　'+e(t.merchant)+' · '+e(t.date)+'</small></span></label>'}).join(''):'')+
    (rows.length?'<p class="banner">'+e(rows.map(r=>r.date.slice(0,10)).sort()[0])+' 至 '+e(rows.map(r=>r.date.slice(0,10)).sort().pop())+' · 退款抵减支出，不计收支的记录保留在明细中。</p>':'')+
    '<div class="actions">'+btn('close','取消','secondary')+(rows.length||fuzzy.length||funds.size?btn('commit',!rows.length&&!fuzzy.length?'补全付款方式':'确认导入','primary'):btn('close','没有新账单','primary'))+'</div>')
  for(const check of panel.querySelectorAll('.fuzzy'))check.onchange=()=>{
    const selected=chosenImport(),ts=totals(selected)
    by('importcount').innerHTML=line('新增',selected.length+' 笔')
    by('importsum').innerHTML=line('新增净支出',money(ts.net))+line('新增收入',money(ts.income))
  }
}
function chosenImport(){
  return staged.rows.concat([...panel.querySelectorAll('.fuzzy:checked')].map(x=>staged.fuzzy[+x.value]))
}
async function commit(){
  const incoming=chosenImport()
  const keys=staged.invalid||staged.conflicts.length?[]:staged.keys
  if(!incoming.length&&!staged.funds.size){
    if(keys.length&&staged.fuzzy.length)return save({...book,consumed:[...(book.consumed||[]),...keys]},'已跳过疑似重复记录','list')
    panel.close();return
  }
  const next=Reconcile.apply(book,staged,incoming,keys,uid(),today(),keys.length?'folder':'manual')
  if(incoming.length){month=months(incoming)[0];reset()}
  const msg=(keys.length?'从文件夹导入，':'')+'已新增 '+incoming.length+' 笔'+(staged.funds.size?'，补全付款方式 '+staged.funds.size+' 笔':'')
  await save(next,msg,'list',true)
  staged=null
}
function options(){
  sheet('账本管理',menu('manual','Plus','手动补一笔')+menu('text','ScanText','识别账单文字')+menu('quick','Phone','操作按钮记账')+
    (demo?menu('exit','LogOut','退出演示'):menu('backup','Download','导出完整备份')+menu('recover','FileUp','从备份恢复')+menu('csv','Table2','导出明细 CSV')+menu('demo','List','查看演示账本'))+
    menu('help','CircleHelp','使用说明')+'<p class="bodycopy" style="margin-top:16px">'+(window.onPhone?'账本保存在本机 Scriptable 中。删除应用前请导出备份。':'账本只保存在当前浏览器，清除网站数据、更换地址或使用无痕浏览可能丢失记录。请定期备份。')+' 导出的文件含明文交易信息，请妥善保管。</p>')
}
function help(){
  sheet('使用说明','<p class="bodycopy">合账读取你选择的文件或详情文字。它无法在后台进入微信或支付宝。建议定期把两个平台同一时段的账单一起导入。</p><p class="bodycopy">选择「用于个人对账」，不要选盖章证明 PDF。收到加密压缩包时，在 iPhone「文件」中用平台提供的密码解压，再选里面的表格。每个文件最多 16 MB。</p><p class="bodycopy">先按平台和交易单号查重，缺号时比对时间、金额等字段。原单状态出现退款字样但缺少退款流水时不会假设已退全款。建议对照两边官方账单再核实。</p><p class="bodycopy">点明细可以改分类、调整收支类型。金额旁的眼睛用来隐藏概览和列表金额。备份和导出始终包含金额。</p>'+btn('close','知道了','primary full'))
  if(window.onPhone)panel.querySelector('.primary').insertAdjacentHTML('beforebegin','<p class="bodycopy"><b>可选自动导入</b>　新建一个只放解压后对账表的文件夹，在 Scriptable 设置的 File Bookmarks 中将它命名为「合账自动导入」。以后在 Scriptable 打开合账时会读取其中新增的 CSV 与 XLSX 并自动去重。遇到疑似重复或异常需核对。删除这个书签即可停用。</p>')
}
function exportCSV(){
  const quote=v=>{let s=String(v);if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
  const lines=[['日期','来源','商户','分类','类型','金额（元）','备注','付款方式'],...book.rows.slice().sort(byDate).map(r=>[r.date,r.source,r.merchant,r.category,names[r.kind],(r.cents/100).toFixed(2),r.note,r.funding||''])]
  return download('合账明细-'+today()+'.csv','\ufeff'+lines.map(row=>row.map(quote).join(',')).join('\r\n'))
}
let restoring
async function restore(file){
  if(!file)return
  if(file.size>50*1024*1024)throw Error('备份文件超过 50 MB。')
  try{restoring=validate(JSON.parse(await file.text()))}catch{throw Error('请使用合账导出的完整 JSON 备份。')}
  sheet('确认恢复','<p class="bodycopy">备份内有 '+restoring.rows.length+' 笔，恢复后会替换当前 '+book.rows.length+' 笔记录。请确保已备份。</p><div class="actions">'+btn('close','取消','secondary')+btn('restoreOK','替换账本','primary')+'</div>')
}
// 操作按钮可能在界面已经打开时写入本地文件。只在可见且没有编辑中的表单时接收刷新。
let refreshing=false,deferredRefresh=false
async function checkBook(announce=false){
  if(!window.onPhone||demo||document.hidden)return
  if(panel.open||saving||refreshing){deferredRefresh=true;return}
  refreshing=true
  deferredRefresh=false
  try{
    const data=await BookStore.post('refresh')
    if(!data){if(announce)toast('已是最新账本');return}
    if(panel.open||saving||demo||document.hidden){deferredRefresh=true;return}
    const state=JSON.parse(data),next=state.saved?validate(state.saved):fresh()
    const nextPending=state.drafts.filter(d=>!(next.seen||[]).includes(d.uid))
    if(next.rows.length>book.rows.length&&month!==nowMonth()){month=months(next.rows)[0]||nowMonth();reset()}
    book=next;pending=nextPending;BookStore.adopt(state.revision)
    render()
    toast(pending.length?'账本已刷新，有待核对的记录':'账本已刷新')
  }catch(err){toast('未能刷新。请关闭后重新打开账本。')}
  finally{refreshing=false}
}
if(window.onPhone){
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkBook()})
  panel.addEventListener('close',()=>{if(deferredRefresh)setTimeout(()=>checkBook(),100)})
}
async function act(a,v){
  if(saving)return
  switch(a){
    case 'list':case 'import':case 'stats':{
      const repeat=screen===a
      go(a,!repeat)
      if(a==='list'&&repeat){window.scrollTo(0,0);await checkBook(true)}
      return
    }
    case 'close':return panel.close()
    case 'mask':masked=!masked;return render()
    case 'month':return pickMonth()
    case 'usemonth':month=v;reset();return go(screen)
    case 'src':source=v;limit=70;return render()
    case 'next':limit+=100;return render()
    case 'search':case 'filter':return filterBox(a==='search')
    case 'apply':query=by('needle').value.trim();cat=by('cats').value;fund=by('filterfund').value;kind=by('types').value;limit=70;return go('list')
    case 'fund':fund=v;cat=query='';kind='expense';limit=70;return go('list')
    case 'rank':fund='';cat=v;query='';kind='expense';limit=70;return go('list')
    case 'clear':reset();return go('list')
    case 'more':return options()
    case 'help':return help()
    case 'demo':backup=book;demo=true;book=demoBook();month='2026-12';masked=false;reset();return go('list')
    case 'exit':book=backup;demo=false;month=months(book.rows)[0]||nowMonth();reset();return go('list')
    case 'pick':if(demo)throw Error('请先退出演示，再导入实际账单。');return by('pick').click()
    case 'commit':return commit()
    case 'detail':return detail(+v)
    case 'manual':return draft()
    case 'text':return paste()
    case 'quick':return quickSetup()
    case 'savequick':return saveQuick()
    case 'schedule':return scheduleBox()
    case 'saveschedule':return saveSchedule()
    case 'commitInbox':return commitInbox()
    case 'sample':by('paste').value='微信支付\n全部账单\n校园食堂 -12.50\n2026年12月26日 12:08\n城市地铁 -3.00\n2026年12月25日 08:17\n南门书店 -28.00\n2026年12月24日 17:48';return
    case 'recognize':return recognize()
    case 'editline':return editLine(+v)
    case 'cancelLine':case 'saveLine':return finishLine(+v,a==='saveLine')
    case 'addlist':return addList()
    case 'submit':case 'force':return saveDraft(a==='force')
    case 'inbox':return inboxBox()
    case 'openpending':return pending[+v].type==='list'?review(pending[+v]):draft(pending[+v],pending[+v].uid)
    case 'ignore':{const next={...book,seen:[...(book.seen||[]),v]};if(!demo)await write(next);book=next;pending=pending.filter(d=>d.uid!==v);return go('list')}
    case 'update':case 'updateAgain':{
      const old=book.rows[+v]
      const category=by('editcat').value,kind=by('editkind').value,remember=by('remember')
      const changed={...old,category,kind,funding:by('editfund').value}
      if(by('revisedname')){
        const m=by('revisedname').value.trim(),x=by('revisedcents').value.trim()
        if(!m||!/^\d{1,10}(\.\d{1,2})?$/.test(x)||!Number(x)){
          by('editerr').innerHTML='<p class="banner warn">请填写商户和有效金额。</p>';return
        }
        Object.assign(changed,{merchant:m,cents:Math.round(+x*100),corrected:true})
        if(a!=='updateAgain'&&(changed.cents!==old.cents||kind!==old.kind)&&Capture.index(book.rows.filter(r=>r!==old)).find(changed)){
          by('editerr').innerHTML='<p class="banner warn">修改后与另一笔记录金额和时间相近，请核对是否重复。</p>'+btn('updateAgain','确认仍要修改','link',v);return
        }
      }
      const next=remember&&(remember.checked||changed.merchant===old.merchant)?BookSchema.customize(book,changed.merchant,remember.checked?category:''):book
      return save({...next,rows:book.rows.map((r,i)=>i===+v?changed:r)},remember?.checked?'已更新，以后将沿用这个分类':'已更新')
    }
    case 'delete':return sheet('删除这笔记录？','<p class="bodycopy">删除后，再次导入原文件时这笔会重新出现。</p><div class="actions">'+btn('close','取消','secondary')+btn('deleteOK','确定删除','secondary danger',v)+'</div>')
    case 'deleteOK':return save({...book,rows:book.rows.filter((r,i)=>i!==+v)},'已删除')
    case 'undo':return sheet('撤销本批导入？','<p class="bodycopy">将撤销本批仍在账本中的 '+book.rows.filter(r=>r.batch===v).length+' 笔，包括后来修改过的记录。其他批次不受影响。</p><div class="actions">'+btn('close','取消','secondary')+btn('undoOK','确认撤销','secondary danger',v)+'</div>')
    case 'undoOK':return save({...book,rows:book.rows.filter(r=>r.batch!==v),history:book.history.filter(h=>h.id!==v)},'已撤销本批导入')
    case 'backup':panel.close();return download('合账备份-'+today()+'.json',JSON.stringify(book))
    case 'csv':panel.close();return exportCSV()
    case 'recover':return by('restore').click()
    case 'restoreOK':month=months(restoring.rows)[0]||nowMonth();reset();return save({...restoring,seen:book.seen||[],quickLimit:book.quickLimit||0,scheduleEnabled:!!book.scheduleEnabled},'已恢复本地备份','list',true)
  }
}
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-act]');if(b)act(b.dataset.act,b.dataset.val).catch(error)})
by('pick').onchange=ev=>{const ff=Array.from(ev.target.files);ev.target.value='';prepare(ff).catch(error)}
by('restore').onchange=ev=>{const f=ev.target.files[0];ev.target.value='';restore(f).catch(error)}
panel.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.id==='needle')act('apply').catch(error)})
window.startBook=(saved,inbox=[],last=null)=>{
  lastSchedule=last
  try{
    book=saved?validate(saved):fresh()
    pending=inbox.filter(d=>!(book.seen||[]).includes(d.uid))
    month=months(book.rows)[0]||nowMonth()
    render()
    return true
  } catch(err){main.innerHTML='<h1>合账</h1><p class="banner warn">未能打开账本，已停止写入。'+e(err.message)+'</p>';return false}
}
window.phoneWarning=t=>error(new Error(t))
window.fromPhone=(files,keys=[])=>{
  const list=files.map(f=>new File([Uint8Array.from(atob(f.body),c=>c.charCodeAt(0))],f.name))
  if(list.length===1&&/\.json$/i.test(list[0].name))restore(list[0]).catch(error)
  else prepare(list,keys).catch(error)
}
if(window.onPhone&&window.__initial){
  const {saved,drafts,last,files,keys,fault}=window.__initial
  delete window.__initial
  if(window.startBook(saved,drafts,last)){
    if(fault)window.phoneWarning(fault)
    else if(files.length)window.fromPhone(files,keys)
  }
}else if(!window.onPhone)read().then(saved=>window.startBook(saved)).catch(err=>{
  main.innerHTML='<h1>合账</h1><p class="banner warn">未能打开账本，已停止写入。'+e(err.message)+'</p>'
})
})()
