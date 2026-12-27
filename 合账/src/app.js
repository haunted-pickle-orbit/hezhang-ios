(() => {
'use strict'
const by=id=>document.getElementById(id), main=by('page'), panel=by('sheet'), nav=by('nav')
const {classify,categories}=Ledger, {read,write,fresh,download,validate}=BookStore
const e=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const icon=k=>ICONS[k], two=x=>String(x).padStart(2,'0')
function today(){const d=new Date();return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())}
const nowMonth=()=>today().slice(0,7)
const label=m=>m.slice(0,4)+'年'+Number(m.slice(5))+'月'
const names={expense:'支出',income:'收入',refund:'退款',neutral:'不计收支',transfer:'内部转账',recharge:'充值',withdrawal:'提现'}
const platform=s=>s==='微信'?'微信支付':s
const sum=(rows,k)=>rows.reduce((n,r)=>r.kind===k||r.type===k?n+r.cents:n,0)
const totals=rs=>{const expense=sum(rs,'expense'),income=sum(rs,'income'),refund=sum(rs,'refund');return {expense,income,refund,net:expense-refund,balance:income+refund-expense}}
const months=rows=>[...new Set(rows.map(r=>r.date.slice(0,7)))].sort().reverse()
const byDate=(x,y)=>y.date.slice(0,10).localeCompare(x.date.slice(0,10))||x.date.localeCompare(y.date)
const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
const sourceList=['微信','支付宝','银行']
let book=fresh(), backup, demo=false, screen='list', month=nowMonth(), source='',query='',kind='',cat='',fund='',masked=false,limit=70
let saving=false, timer, staged, rawDraft, pending=[], allDrafts=[], listDraft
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
    next=Finance.migrate(next)
    if(!demo)await write(next)
    book=next;if(!demo)pending=Intake.outstanding(book,allDrafts);go(s,top);toast(msg)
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
  return btn('detail',tile(r)+'<span class="grow"><b>'+e(r.merchant)+'</b><small>'+platform(r.source)+' · '+(r.note.includes('仅日期')?'仅日期':r.date.slice(11,16))+(r.funding?' · '+e(Accounts.label(r.funding,book)):'')+(neutral||r.kind==='refund'?' · '+names[r.type||r.kind]:'')+(r.via==='quick'?' · 快捷记账':r.via==='list'?' ':r.via==='inbox'?' · 核对':'')+'</small></span><span class="amt '+(pos?'pos':neutral?'muted':'')+'">'+(masked||neutral?'':pos?'+':'-')+cash(r.cents)+'</span>','entry',idx)
}
function viewRows(period=''){
  return book.rows.filter(r=>(!period||r.date.startsWith(period))&&(!source||r.source===source||r.channels?.includes(source))&&
    (screen==='stats'||(!fund||(r.funding||unknown)===fund||Accounts.key(r.funding)===fund||r.toAccount===fund)&&(!cat||r.category===cat)&&(!kind||r.kind===kind||r.type===kind||kind==='net'&&['expense','refund'].includes(r.kind))&&
    (!query||[r.merchant,r.note,r.category,r.source,r.date,r.funding||unknown,masked?'':(r.cents/100).toFixed(2)].join(' ').toLowerCase().includes(query.toLowerCase()))))
}
function home(){
  const isStats=screen==='stats',noData=!book.rows.length
  const rows=viewRows(month)
  if(!isStats)rows.sort(byDate)
  const active=!isStats&&(cat||kind||query||fund)
  let html=head(isStats?'统计':'合账')+hero(rows,!!active)
  if(!demo&&book.balanceHints?.length)html+=balancePrompt()
  if(!demo&&pending.length)html+=inboxCard()
  if(noData)return html+(isStats?walletStrip():'')+welcome()

  html+='<div class="filters"><h2 class="grow">'+(isStats?'支付平台':'明细')+'</h2>'+['',...sourceList.filter(s=>s!=='银行'||source===s||book.rows.some(r=>r.source===s))].map((s,i)=>btn('src',(s||'全部'),'chip '+(source===s?'on':''),s)).join('')+
    (isStats?'':ibtn('filter','SlidersHorizontal','筛选',active?'active':''))+'</div>'

  if(!demo&&!isStats){
    const old=book.rows.findIndex(r=>r.date.startsWith(month)&&oldMerchantError(r))
    if(old>=0)html+=btn('detail','有一笔旧记录的商户可能识别有误，点此核对 '+icon('ChevronRight'),'banner warn full',old)
  }
  if(isStats)html+=walletStrip()
  if(isStats&&rows.length)return html+stats(rows)
  if(active)html+=btn('clear',e([query,cat,kind==='net'?'净支出':names[kind],fund&&Accounts.label(fund,book)].filter(Boolean).join(' · '))+' ×','tag break')
  if(!rows.length)return html+emptyMonth()
  const idx=new Map(book.rows.map((r,i)=>[r,i]))
  const daily={}
  for(const r of rows)(daily[r.date.slice(0,10)]??=[]).push(r)
  html+='<div class="days">'
  let used=0
  for(const [d,rs] of Object.entries(daily)){
    const dt=new Date(d+'T12:00:00'), t=totals(rs)
    html+='<div class="dhead"><b>'+Number(d.slice(5,7))+'月'+dt.getDate()+'日  周'+'日一二三四五六'[dt.getDay()]+'</b><span>'+(t.income?'收入 '+cash(t.income)+(t.net?'　':''):'')+(!t.income||t.net?(t.refund?'净支出 ':'支出 ')+cash(t.net):'')+'</span></div>'
    html+='<div class="group">'+rs.slice(0,limit-used).map(r=>entry(r,idx.get(r))).join('')+'</div>'
    used+=rs.length;if(used>=limit)break
  }
  return html+'</div>'+(rows.length>limit?btn('next','继续查看明细','secondary full'):'')
}
function stats(rows){
  const t=totals(rows)
  let html='<div class="section"><h2>收支汇总</h2>'+line('支出原额',cash(t.expense))+line('已退回',cash(t.refund))+line('收入',cash(t.income))+line('不计收支',cash(sum(rows,'neutral')))+
  '<p class="bodycopy" style="margin-top:12px">净支出已扣除独立退款。</p></div>'
  const list=categories.map(c=>[c,sum(rows.filter(r=>r.category===c),'expense')]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1])
  return fundingView(rows,'income')+fundingView(rows)+html+'<div class="section"><h2>支出分类</h2><p class="muted">按退款前金额统计</p>'+list.map(([c,n])=>btn('rank','<span class="row"><span>'+c+'</span><b>'+cash(n)+'</b></span><div class="bar"><i style="width:'+(masked?0:100*n/t.expense)+'%"></i></div>','rank',c)).join('')+(list.length?'':'<p class="empty">该月暂无支出</p>')+'</div>'
}
function importView(){
  const history=book.history.slice(0,20).map(h=>'<div class="hist"><div class="grow"><b>'+e(h.source)+'</b><small>'+e(h.date)+'</small></div><span>'+h.n+' 笔</span>'+btn('undo','撤销','link',h.id)+'</div>').join('')
  return head('导入')+'<div class="tools">'+tool('photos','album','相册截图','收支与余额 · 可多选')+tool('pick','FileDown','账单文件','微信 XLSX · 支付宝 CSV')+'</div>'+
    (!demo&&pending.length?inboxCard():'')+(history?'<section class="section"><h2>导入记录</h2>'+history+'</section>':'')
}
function tool(action,k,title,sub){
  return btn(action,'<span class="tile">'+(k==='album'?albumIcon:icon(k))+'</span><span class="grow"><b>'+title+'</b><small>'+e(sub)+'</small></span>'+icon('ChevronRight'),'menuitem tool')
}
function demoBook(){
  const data=[[26,13.5,'瑞幸咖啡','10:24'],[26,40,'校园食堂','12:08'],[25,3,'城市地铁','08:17'],[25,2000,'生活费','11:00'],[25,89,'京东商城','20:36']]
  const rest=[23,37,44,28,56,36,18,41,76,35,22,39,73,26,52,21,30,31,54,37,94,51,35,67]
  rest[0]+=1123-rest.reduce((a,b)=>a+b,0)
  rest.forEach((n,i)=>data.push([24-i,n,['南门超市','校园食堂','书店','同学聚餐','电影院','网约车','文具店','体育用品'][i%8],'16:00']))
  const rows=data.map(([d,n,m,t],i)=>{const alipay=i===1||i===4||i>4&&i%2;return {id:String(i),date:'2026-12-'+two(d)+' '+t+':00',cents:Math.round(n*100),merchant:m,kind:i===3?'income':'expense',category:i===3?'收入':classify(m),source:alipay?'支付宝':'微信',funding:alipay?['花呗','余额','工商银行信用卡'][i%3]:['零钱','农业银行储蓄卡','工商银行储蓄卡'][i%3],note:'演示数据',batch:'demo'+Number(!!alipay)}})
  const history=[0,1].map(i=>({id:'demo'+i,source:i?'支付宝':'微信支付',n:rows.filter(r=>r.batch==='demo'+i).length,date:'2026-12-'+(26-i)}))
  const balances=Accounts.common.map((funding,i)=>({funding,cents:[29140,48600,189030,81000][i],date:'2026-12-27 00:00:00',timePrecision:'second'}))
  return {v:1,rows,history,balances}
}

// 用整数年月运算，避免 31 日加一个月时跳过二月。
function monthBounds(){
  let first=1900,last=2199
  for(const r of book.rows){
    const year=+r.date.slice(0,4)
    if(year<first)first=year
    if(year>last)last=year
  }
  return {first,last}
}
const ym=(y,m)=>String(y).padStart(4,'0')+'-'+two(m)
function shiftMonth(delta){
  const i=+month.slice(0,4)*12+Number(month.slice(5))-1+delta
  return ym(Math.floor(i/12),i%12+1)
}
function switchMonth(value){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||saving)return
  const {first,last}=monthBounds()
  if(value<ym(first,1)||value>ym(last,12))return
  if(value===month)return panel.close()
  month=value
  limit=70
  go(screen)
}
function stepButton(action,title,disabled){
  return '<button type="button" class="step" data-act="'+action+'" aria-label="'+title+'" '+(disabled?'disabled':'')+'>'+icon('ChevronRight')+'</button>'
}
function monthControls(){
  const {first,last}=monthBounds()
  return '<div class="months" role="group" aria-label="切换月份">'+stepButton('prevmonth','上个月',month===ym(first,1))+
    '<button type="button" data-act="month" class="period" aria-haspopup="dialog" aria-label="选择月份，当前'+label(month)+'">'+label(month)+icon('ChevronDown')+'</button>'+
    stepButton('nextmonth','下个月',month===ym(last,12))+'</div>'
}
function pickMonth(year=+month.slice(0,4)){
  const {first,last}=monthBounds(),now=nowMonth()
  if(!Number.isInteger(year)||year<first||year>last)return
  const counts=new Map()
  for(const r of viewRows()){
    const key=r.date.slice(0,7)
    counts.set(key,(counts.get(key)||0)+1)
  }
  const years=Array.from({length:last-first+1},(_,i)=>[last-i,(last-i)+'年'])
  const cells=Array.from({length:12},(_,i)=>{
    const key=ym(year,i+1),n=counts.get(key)||0,active=key===month,current=key===now
    return '<button type="button" class="monthCell'+(n?'':' vacant')+(current?' current':'')+'" data-act="usemonth" data-val="'+key+
      '" aria-pressed="'+active+'" aria-label="'+label(key)+(current?'，本月':'')+'，'+n+' 笔"><b>'+(i+1)+'月</b>'+
      '<small>'+n+' 笔</small></button>'
  }).join('')
  const filtered=source||screen==='list'&&(query||kind||cat||fund)
  const recent=[...counts.keys()].sort().reverse().filter(m=>!m.startsWith(String(year).padStart(4,'0')+'-')).slice(0,3)
  sheet('选择月份','<div class="yearRow">'+stepButton('prevyear','上一年',year===first)+
    '<div class="yearValue"><select id="monthYear" aria-label="选择年份">'+opts(years,year)+'</select>'+icon('ChevronDown')+'</div>'+
    stepButton('nextyear','下一年',year===last)+'</div><div class="monthGrid">'+cells+'</div>'+
    '<div class="monthFoot"><span>'+(filtered?'当前筛选下的笔数':'每月账单笔数')+'</span>'+btn('thismonth','回到本月')+'</div>'+
    (recent.length?'<div class="monthRecent">'+recent.map(m=>btn('jumpmonth',label(m),'tag',m)).join('')+'</div>':''))
  by('monthYear').onchange=ev=>pickMonth(Number(ev.target.value))
}
function emptyMonth(){
  const nearest=months(viewRows()).sort((a,b)=>{
    const distance=m=>Math.abs((+m.slice(0,4)-Number(month.slice(0,4)))*12+Number(m.slice(5))-Number(month.slice(5)))
    return distance(a)-distance(b)
  })[0]
  const filtered=source||screen==='list'&&(cat||kind||query||fund)
  const title=Number(month.slice(5))+'月'+(filtered?'没有符合条件的账单':'还没有账单')
  return '<section class="empty monthEmpty"><h2>'+title+'</h2>'+
    (nearest?btn('jumpmonth','查看'+label(nearest)+icon('ChevronRight'),'link'):'')+
    (filtered?btn('clear','重置筛选'):btn('month','切换月份'))+'</section>'
}
function oldMerchantError(r){
  return !r.corrected&&r.note==='单笔详情'&&/^式(?:$|[:：\s]|零钱|余额|花呗|.*银行)/.test(r.merchant)
}
function detail(i){
  const r=book.rows[i]
  const edit=!masked
  sheet(r.merchant,(oldMerchantError(r)?'<p class="banner warn">旧版可能把付款方式当成付款方。请对照原单检查商户和收支方向。'+(masked?'请先关闭隐藏金额，再来修改。':'')+'</p>':'')+
  line('金额',cash(r.cents))+line('支付渠道',(r.channels||[r.source]).map(platform).join('、'))+line('交易时间',r.date)+(r.product?line('商品',r.product):'')+(r.refundOf?line('原消费',book.rows.find(t=>t.id===r.refundOf)?.merchant||'已删除'):'')+(r.fundingEvidence?line('账户依据',r.fundingEvidence):'')+
  line('来源',r.dataSource|| (r.via==='quick'?'快捷指令 · 直接入账':r.via==='list'?(r.note.includes('相册')?'相册截图':'账单列表识别'):r.via==='inbox'?r.note.includes('自动入账')?'快捷指令 · 自动入账':'快捷指令 · 集中核对':r.batch?'文件导入':'单笔记录'))+(r.note&&r.via!=='quick'&&r.via!=='list'?'<p class="bodycopy" style="margin:12px 0">'+e(r.note)+'</p>':'')+
  (edit?'<label>商户或用途<input id="revisedname" maxlength="100" value="'+e(r.merchant)+'"></label><label>金额（元）<input inputmode="decimal" id="revisedcents" maxlength="13" value="'+(r.cents/100).toFixed(2)+'"></label>':'')+
  '<label>收支类型<select id="editkind">'+opts(Object.entries(names),r.type||r.kind)+'</select></label>'+
  '<label>分类<select id="editcat">'+opts(same(categories),r.category)+'</select></label>'+
  (edit?'<label>时间<input type="datetime-local" step="1" id="editTime" value="'+e(r.date.replace(' ','T'))+'"></label>':'')+
  routingFields('editfund',r)+
  (r.merchant==='未知商户'?'':'<label class="previewcheck"><input id="remember" type="checkbox" '+((book.merchants||[]).some(m=>m.name===r.merchant)?'checked':'')+'>以后同名商户的支出也用这个分类</label>')+
  '<div id="editerr"></div><div class="actions">'+btn('delete','删除','secondary danger',i)+btn('update','保存','primary',i)+'</div>')
  watchType('editkind','editfund')
}
function filterBox(search){
  sheet((search?'搜索':'筛选')+(month===nowMonth()?'本月':label(month))+'明细','<label>商户、备注、日期或金额<input id="needle" maxlength="80" type="search" placeholder="例如 食堂" value="'+e(query)+'"></label>'+
  '<label>收支类型<select id="types">'+opts([['','全部类型'],['net','净支出（含退款）'],...Object.entries(names)],kind)+'</select></label>'+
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
  '<div class="compact"><label>平台<select id="dsrc">'+opts([['','请选择'],...same(sourceList)],d.source||source)+'</select></label><label>类型<select id="dkind">'+opts(Object.entries(names),d.type||d.kind||'expense')+'</select></label></div>'+
  '<label>金额（元）<input id="dcents" inputmode="decimal" maxlength="13" placeholder="0.00" value="'+(d.cents?(d.cents/100).toFixed(2):'')+'"></label><label>商户或用途<input id="dname" maxlength="100" value="'+e(d.merchant)+'"></label>'+
  '<label>时间<input type="datetime-local" step="1" id="dtime" value="'+e(date.replace(' ','T'))+'"></label>'+
  routingFields('dfund',d)+'<label>分类<select id="dcat">'+opts([['','自动判断'],...same(categories)],'')+'</select></label><div id="dwarning"></div>'+
  '<div class="actions">'+(pendingID?btn('ignore','忽略这笔','secondary',pendingID):'')+btn('submit','保存这笔','primary')+'</div>')
  watchType('dkind','dfund')
}
async function saveDraft(force){
  const s=by('dsrc').value,v=by('dcents').value.trim(),m=by('dname').value.trim(),k=by('dkind').value
  let d=by('dtime').value.replace('T',' ')
  if(d.length===16)d+=':00'
  const bad=t=>by('dwarning').innerHTML='<p class="banner warn">'+t+'</p>'
  if(!sourceList.includes(s)||!m&&!Finance.isMove({type:k})||!/^\d{1,10}(\.\d{1,2})?$/.test(v)||!Number(v)||d.length!==19)return bad('请选择平台，填写有效的时间、金额和商户。')
  let route
  try{route=readRoute('dfund',k)}catch(err){return bad(e(err.message))}
  if(rawDraft.pendingID&&Finance.missing(route))return bad(e(Finance.missing(route)))
  const r={id:'single:'+uid(),merchant:m||names[k],cents:Math.round(Number(v)*100),category:by('dcat').value||(k==='income'?'收入':k==='expense'?BookSchema.category(book,m):classify(m)),source:s,date:d,...route,note:rawDraft.cents?'单笔详情':'手动添加'}
  if(rawDraft.order&&k!=='refund'&&(!rawDraft.source||s===rawDraft.source))r.id=(s==='微信'?'wx':s==='银行'?'bank':'ali')+':t:'+encodeURIComponent(rawDraft.order)
  if(s===rawDraft.source){for(const key of ['product','orderHash','refundOf','originalHash','refundHash','ocrConfidence'])if(rawDraft[key])r[key]=rawDraft[key]}
  delete r.feeCents
  r.timePrecision=d===rawDraft.date&&rawDraft.timePrecision||'second'
  r.dataSource=rawDraft.pendingID?'快捷指令':'手动'
  if(book.rows.some(t=>t.id===r.id))return bad('相同订单号已在账本中，无需再记。')
  const hit=Matching.index(book.rows).match(r),existing=hit.hit
  if(hit.state==='conflict'||hit.state==='duplicate'&&r.orderHash)return bad(e(hit.reason))
  if(!force&&existing){
    bad('可能已记过。账本中有 '+e(existing.merchant)+' '+e(existing.date)+' '+cash(existing.cents)+'，请核对。')
    by('dwarning').innerHTML+=btn('force','仍要保存为另一笔','link');return
  }
  const next={...book,rows:applyFee([...book.rows,r],r,route.feeCents)}
  if(rawDraft.pendingID)next.seen=[...(book.seen||[]),rawDraft.pendingID]
  const old=pending
  pending=pending.filter(t=>t.uid!==rawDraft.pendingID)
  month=d.slice(0,7);reset()
  try{await save(next,'已记一笔','list',true)}catch(err){pending=old;throw err}
}
async function prepare(files){
  if(!files.length)return
  if(demo)throw Error('请先退出演示，再导入实际账单。')
  if(files.length>8)throw Error('一次最多选择 8 个文件。')
  staged=null
  sheet('正在读取','<p class="bodycopy">正在本机读取账单，请稍候。</p>')
  const requests=[]
  for(const file of files){
    const {rows:cells,sourceHint}=await BillFiles.read(file)
    requests.push(Ledger.parse(cells,sourceHint,true))
  }
  if(!panel.open)return
  if(book.smartCapture!==false){
    // 主动选择表格与相册走同一条入账路径。无单号的行保留文件序号。
    const rows=requests.flatMap((p,pic)=>p.records.map(raw=>{
      const item=Finance.scrub(raw)
      return {...item,pic,fileId:item.id,dataSource:'对账文件',needsDate:false}
    }))
    const count=requests.reduce((n,p)=>n+p.invalid+p.skipped,0)
    albumSession={files:[],fileCount:requests.length,fromFile:true,rows,bad:[],balances:[],skipped:count}
    return routePhotos(albumSession)
  }
  const plan=Reconcile.plan(book,requests)
  const {rows,fuzzy,pairs,summaries,invalid,skipped,duplicates,funds,conflicts}=plan
  staged=plan
  const t=totals(rows)
  sheet('核对导入','<p class="bodycopy">'+summaries.join('　')+'</p>'+
    '<div id="importcount">'+line('新增',rows.length+' 笔')+'</div>'+line('已重复',duplicates+' 笔')+line('跳过 / 无法识别',skipped+' / '+invalid+' 笔')+
    '<div id="importsum" aria-live="polite">'+line('新增净支出',money(t.net))+line('新增收入',money(t.income))+'</div>'+
    (funds.size?'<p class="banner">同订单补全付款方式 '+funds.size+' 笔，保留原分类和金额。</p>':'')+
    (conflicts.length?'<p class="banner warn">同单号金额或方向有变化，共 '+conflicts.length+' 笔，保留原记录。请核对。<br>'+conflicts.slice(0,6).map(({before:b,after:a})=>e(b.date.slice(5,16)+' '+b.merchant+'　账本 '+names[b.kind]+money(b.cents)+'，文件 '+names[a.kind]+money(a.cents))).join('<br>')+'</p>':'')+
    (skipped||invalid?'<p class="banner warn">'+(skipped?'已跳过未完成或零元交易。':'')+(invalid?'无法识别的行请与原文件核对。':'')+'</p>':'')+
    (fuzzy.length?'<p class="banner warn">以下 '+fuzzy.length+' 笔与已有记录金额相同且时间接近，默认不导入。确认属于另一笔再勾选。上方金额会随选择更新。</p>'+fuzzy.map((r,i)=>{const t=pairs[i];return '<label class="previewcheck"><input class="fuzzy" type="checkbox" value="'+i+'"><span>'+e(r.date)+' '+e(r.merchant)+' '+money(r.cents)+'<br><small>账本已有　'+e(t.merchant)+' · '+e(t.date)+'</small></span></label>'}).join(''):'')+
    (rows.length?'<p class="banner">'+e(rows.map(r=>r.date.slice(0,10)).sort()[0])+' 至 '+e(rows.map(r=>r.date.slice(0,10)).sort().pop())+' · 退款抵减支出，不计收支的记录保留在明细中。</p>':'')+
    '<div class="actions">'+btn('close','取消','secondary')+(rows.length||fuzzy.length||plan.enhancements.size?btn('commit',!rows.length&&!fuzzy.length?'补全交易信息':'确认导入','primary'):btn('close','没有新账单','primary'))+'</div>')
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
  if(!incoming.length&&!staged.enhancements.size){
    panel.close();return
  }
  const next=Reconcile.apply(book,staged,incoming,uid(),today())
  if(incoming.length){month=months(incoming)[0];reset()}
  const msg='已新增 '+incoming.length+' 笔'+(staged.funds.size?'，补全付款方式 '+staged.funds.size+' 笔':'')
  await save(next,msg,'list',true)
  staged=null
}
function options(){
  const smart=demo?'':'<label class="switchline"><span><b>智能入账</b><small>明确的收支自动记，余额单独更新</small></span><input type="checkbox" role="switch" id="smartCapture" '+(book.smartCapture===false?'':'checked')+'></label>'
  sheet('设置',smart+menu('quick','Phone','操作按钮记账')+
    (demo?menu('exit','LogOut','退出演示'):menu('backup','Download','导出备份')+menu('recover','FileUp','恢复备份')+menu('csv','Table2','导出 CSV')+menu('demo','List','演示账本'))+
    '<small class="version">合账 1.0.0</small>')
  if(!demo)by('smartCapture').onchange=ev=>{
    const on=ev.target.checked
    save({...book,smartCapture:on},on?'已开启智能入账':'新账将先核对，重复记录仍会跳过').catch(error)
  }
}
function exportCSV(){
  const quote=v=>{let s=String(v);if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
  const lines=[['日期','来源','商户','分类','类型','金额（元）','备注','资金账户','转入账户','商品','时间精度','状态'],...book.rows.slice().sort(byDate).map(r=>[r.date,r.source,r.merchant,r.category,names[r.type||r.kind],(r.cents/100).toFixed(2),r.note,r.funding?Accounts.label(r.funding,book):'',r.toAccount?Accounts.label(r.toAccount,book):'',r.product||'',r.timePrecision||'',r.status||''])]
  return download('合账明细-'+today()+'.csv','\ufeff'+lines.map(row=>row.map(quote).join(',')).join('\r\n'))
}
let restoring
async function restore(file){
  if(!file)return
  if(file.size>50*1024*1024)throw Error('备份文件超过 50 MB。')
  try{restoring=validate(JSON.parse(await file.text()))}catch{throw Error('请使用合账导出的完整 JSON 备份。')}
  sheet('确认恢复','<p class="bodycopy">备份内有 '+restoring.rows.length+' 笔和 '+(restoring.balances||[]).length+' 个账户余额，恢复后会替换当前 '+book.rows.length+' 笔记录和全部余额。请确保已备份。</p><div class="actions">'+btn('close','取消','secondary')+btn('restoreOK','替换账本','primary')+'</div>')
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
    const state=JSON.parse(data),next=state.saved?Finance.migrate(state.saved):fresh()
    allDrafts=state.drafts
    const nextPending=Intake.outstanding(next,allDrafts)
    // 自动刷新只更新数据，保留用户正在查看的月份和筛选条件。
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
    case 'accounts':return openAccounts()
    case 'configureAccount':return configureAccount(v)
    case 'saveAccount':return saveAccount(v)
    case 'balanceHint':return chooseBalanceHint()
    case 'assignBalance':return assignBalanceHint(v)
    case 'balancePicker':return chooseBalancePhoto(v||by('balanceName')?.value||'')
    case 'editBalance':return editBalance(v)
    case 'stampNow':by('balanceDate').value=Accounts.stamp(new Date()).replace(' ','T');return
    case 'setBalance':return setBalance(v)
    case 'forgetBalance':return sheet('移除'+Accounts.label(v,book)+'余额？','<p class="bodycopy">将移除此账户的全部余额快照，保留收支和退款记录。</p><div class="actions">'+btn('accounts','取消','secondary')+btn('removeBalance','移除','secondary danger',v)+'</div>')
    case 'removeBalance':case 'restoreBalance':return revertBalance(v,a==='restoreBalance')
    case 'confirmBalances':case 'skipBalances':return commitBalances(a==='skipBalances')
    case 'close':return panel.close()
    case 'mask':masked=!masked;return render()
    case 'month':return pickMonth()
    case 'prevmonth':case 'nextmonth':return switchMonth(shiftMonth(a==='prevmonth'?-1:1))
    case 'thismonth':return switchMonth(nowMonth())
    case 'prevyear':case 'nextyear':return pickMonth(Number(by('monthYear').value)+(a==='prevyear'?-1:1))
    case 'usemonth':case 'jumpmonth':return switchMonth(v)
    case 'src':source=v;limit=70;return render()
    case 'next':limit+=100;return render()
    case 'search':case 'filter':return filterBox(a==='search')
    case 'apply':query=by('needle').value.trim();cat=by('cats').value;fund=by('filterfund').value;kind=by('types').value;limit=70;return go('list')
    case 'accountDetail':return editBalance(v)
    case 'accountNet':reset();fund=v;kind='net';return go('list')
    case 'incomeFund':case 'fund':fund=v;cat=query='';kind=a==='incomeFund'?'income':'expense';limit=70;return go('list')
    case 'rank':fund='';cat=v;query='';kind='expense';limit=70;return go('list')
    case 'clear':reset();return go(screen==='stats'?'stats':'list')
    case 'more':return options()
    case 'demo':backup={book,month,masked,source,query,kind,cat,fund};demo=true;book=demoBook();month='2026-12';masked=false;reset();return go('list')
    case 'exit':({book,month,masked,source,query,kind,cat,fund}=backup);demo=false;limit=70;return go('list')
    case 'pick':if(demo)throw Error('请先退出演示，再导入实际账单。');return by('pick').click()
    case 'commit':return commit()
    case 'detail':return detail(+v)
    case 'manual':return draft()
    case 'photos':return chooseBalancePhoto('',v==='balances')
    case 'downloadModel':return prepareEngine('download')
    case 'pickModel':return by('modelFile').click()
    case 'photoCommit':return savePhotos()
    case 'editphoto':return photoEditor(+v)
    case 'finishphoto':case 'cancelphoto':return finishPhoto(+v,a==='finishphoto')
    case 'photoAll':return togglePhotos()
    case 'photoRetry':return chooseBalancePhoto(albumSession?.hint||'',!!albumSession?.balanceOnly)
    case 'listAll':return selectAllLines()
    case 'draftAll':return selectDrafts()
    case 'allpending':return allPending(pending)
    case 'albumDay':return fixAlbumDate(v)
    case 'quick':return quickSetup()
    case 'commitInbox':return commitInbox()
    case 'editline':return editLine(+v)
    case 'cancelLine':case 'saveLine':return finishLine(+v,a==='saveLine')
    case 'addlist':return addList()
    case 'submit':case 'force':return saveDraft(a==='force')
    case 'inbox':return inboxBox()
    case 'openpending':return (pending[+v].bankCards||pending[+v].incomeCards||pending[+v].aliCards||pending[+v].smartList)?allPending([pending[+v]]):pending[+v].type==='list'?review(pending[+v]):draft(pending[+v],pending[+v].uid)
    case 'ignore':{const next={...book,seen:[...(book.seen||[]),v]};if(!demo)await write(next);book=next;pending=pending.filter(d=>d.uid!==v);return go('list')}
    case 'update':case 'updateAgain':{
      const old=book.rows[+v]
      const category=by('editcat').value,remember=by('remember')
      let route
      try{route=readRoute('editfund',by('editkind').value)}catch(err){by('editerr').textContent=err.message;return}
      const {feeCents,kind}=route
      const changed={...old,category,...route}
      delete changed.feeCents
      if(kind!=='refund')delete changed.refundOf
      if(old.funding!==changed.funding){delete changed.tailHash;changed.fundingEvidence='手动指定'}
      if(by('editTime')){
        const date=by('editTime').value.replace('T',' ').replace(/^(.+ \d\d:\d\d)$/,'$1:00')
        if(!BookSchema.validDate(date)){by('editerr').textContent='请检查交易时间';return}
        if(date!==old.date){changed.date=date;changed.timePrecision='second'}
      }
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
      const affectsBalance=old.date!==changed.date||old.fromAccount!==changed.fromAccount||old.toAccount!==changed.toAccount||old.cents!==changed.cents||old.kind!==changed.kind||Accounts.cashKey(old.funding)!==Accounts.cashKey(changed.funding)
      const adjusted=affectsBalance?Accounts.detach(next,new Set([old.id])):next
      return save({...adjusted,rows:applyFee(book.rows.map((r,i)=>i===+v?changed:r),changed,feeCents)},remember?.checked?'已更新，以后将沿用这个分类':'已更新')
    }
    case 'delete':return sheet('删除这笔记录？','<p class="bodycopy">删除后，再次导入原文件时这笔会重新出现。</p><div class="actions">'+btn('close','取消','secondary')+btn('deleteOK','确定删除','secondary danger',v)+'</div>')
    case 'deleteOK':return save(Finance.remove(book,[book.rows[+v].id]),'已删除')
    case 'undo':return sheet('撤销本批导入？','<p class="bodycopy">将撤销本批仍在账本中的 '+book.rows.filter(r=>r.batch===v).length+' 笔，包括后来修改过的记录。其他批次不受影响。</p><div class="actions">'+btn('close','取消','secondary')+btn('undoOK','确认撤销','secondary danger',v)+'</div>')
    case 'undoOK':return save(Finance.remove(book,book.rows.filter(r=>r.batch===v).map(r=>r.id),v),'已撤销本批导入')
    case 'backup':panel.close();return download('合账备份-'+today()+'.json',JSON.stringify(book))
    case 'csv':panel.close();return exportCSV()
    case 'recover':return by('restore').click()
    case 'restoreOK':month=months(restoring.rows)[0]||nowMonth();reset();return save({...restoring,seen:book.seen||[],quickLimit:book.quickLimit||0,scheduleEnabled:false},'已恢复本地备份','list',true)
  }
}
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-act]');if(b)act(b.dataset.act,b.dataset.val).catch(error)})
by('pick').onchange=ev=>{const ff=Array.from(ev.target.files);ev.target.value='';prepare(ff).catch(error)}
by('restore').onchange=ev=>{const f=ev.target.files[0];ev.target.value='';restore(f).catch(error)}
panel.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.id==='needle')act('apply').catch(error)})
window.startBook=(saved,inbox=[])=>{
  try{
    book=Finance.migrate(saved||fresh())
    allDrafts=inbox
    pending=Intake.outstanding(book,inbox)
    month=book.balances?.length?nowMonth():months(book.rows)[0]||nowMonth()
    render()
    return true
  } catch(err){main.innerHTML='<h1>合账</h1><p class="banner warn">未能打开账本，已停止写入。'+e(err.message)+'</p>';return false}
}
window.phoneWarning=t=>error(new Error(t))
window.fromPhone=(files)=>{
  const list=files.map(f=>new File([Uint8Array.from(atob(f.body),c=>c.charCodeAt(0))],f.name))
  if(list.length===1&&/\.json$/i.test(list[0].name))restore(list[0]).catch(error)
  else prepare(list).catch(error)
}
if(window.onPhone&&window.__initial){
  const {saved,drafts,files,fault}=window.__initial
  delete window.__initial
  if(window.startBook(saved,drafts)){
    if(fault)window.phoneWarning(fault)
    else if(files.length)window.fromPhone(files)
  }
}else if(!window.onPhone)read().then(saved=>window.startBook(saved)).catch(err=>{
  main.innerHTML='<h1>合账</h1><p class="banner warn">未能打开账本，已停止写入。'+e(err.message)+'</p>'
})
})()
