// 运行在 app.js 的闭包内。桌面端与手机端用同一套预览、核对和查重规则。
function quickSetup(){
  const enabled=book.quickLimit>0
  const allowed=window.onPhone&&!demo
  const controls=allowed?'<label class="switchline"><span><b>小额支出直接入账</b><small>用于未标交易时间的即时付款页</small></span><input id="qenable" type="checkbox" role="switch" '+(enabled?'checked':'')+'></label>'+
    '<label id="qlabel" '+(enabled?'':'hidden')+'>单笔上限（元）<input id="qlimit" inputmode="decimal" maxlength="8" value="'+(enabled?book.quickLimit/100:50)+'"></label>':
    '<p class="banner">'+(demo?'正在演示，请先退出演示。':'这是电脑预览。')+' 在 iPhone 合账里打开此页，可以设置直接入账的金额上限。</p>'
  sheet('操作按钮记账',controls+
    '<p class="subhint">在支付完成页长按操作按钮。已设上限也适用于操作按钮识别的账单，超额将待核对。</p>'+
    '<div id="qwarn"></div>'+btn(allowed?'savequick':'close',allowed?'保存设置':'知道了','primary full'))
  if(allowed)by('qenable').onchange=()=>by('qlabel').hidden=!by('qenable').checked
}
function saveQuick(){
  if(!window.onPhone||demo)return
  const enabled=by('qenable').checked
  const v=by('qlimit').value.trim()
  if(enabled&&(!/^\d{1,5}(\.\d\d?)?$/.test(v)||+v<0.01||+v>10000)){
    by('qwarn').innerHTML='<p class="banner warn">上限可填 0.01 至 10000 元，最多两位小数。</p>'
    by('qlimit').focus()
    return
  }
  return save({...book,quickLimit:enabled?Math.round(+v*100):0},enabled?'已保存。请确认快捷指令已绑定。':'已关闭直接入账')
}
function selectAllLines(){
  const safe=[...panel.querySelectorAll('.include:not([data-hit])')]
  const on=!safe.every(c=>c.checked)
  panel.querySelectorAll('.include').forEach(c=>{
    c.checked=on&&!c.hasAttribute('data-hit')
    if(c.checked)listDraft.excluded.delete(+c.value)
    else listDraft.excluded.add(+c.value)
  })
  if(by('lconfirmdate'))by('lconfirmdate').checked=false
  updateList()
}
function review(data){
  const cards=data.cards===true
  const missing=cards?data.rows.filter(r=>r.needsDate):[]
  listDraft={...data,cards,source:cards?'微信':data.source,rows:data.rows.map(r=>({...r})),excluded:new Set()}
  const sources=cards?[['微信','微信支付']]:[['','请选择平台'],...same(sourceList)]
  sheet(cards?'核对微信支付卡片':'核对账单列表','<div class="row sourcepick"><b>账单来源</b><select id="lsource" aria-label="账单来源">'+opts(sources,listDraft.source)+'</select></div>'+
    (cards?'<p class="bodycopy">请核对商户、金额和付款方式。可以取消勾选，或点开一笔修改。</p>':
      '<p class="bodycopy">核对商户、日期和收支方向。可以取消勾选，或点开一笔修改。时间缺失会显示为 00:00。</p>')+
    (missing.length?'<p class="banner warn">标有「仅日期」的卡片缺少完整时间，初始日期用截图当天占位。请对照微信账单，改成实际交易日期。不会推算具体时间。</p>':'')+
    (missing.length>1?'<label>统一修改「仅日期」卡片的交易日期<input type="date" id="lcardday"></label>':'')+
    (data.skipped?'<p class="banner warn">另有 '+data.skipped+' 行未能配对或状态异常，请对照原图。</p>':'')+
    btn('listAll','全选','link')+'<div id="lcards"></div>'+
    (data.uid?btn('ignore','忽略这组记录','link danger',data.uid):'')+
    '<div class="checkbottom"><div id="ltotal" role="status"></div>'+
    (missing.length?'<div id="lconfirmwrap"><label class="previewcheck"><input type="checkbox" id="lconfirmdate">我已核对所选记录的实际交易日期</label></div>':'')+
    btn('addlist','确认入账','primary full')+'</div>')
  by('lsource').onchange=()=>{listDraft.source=by('lsource').value;paintList()}
  if(missing.length)by('lconfirmdate').onchange=updateList
  if(missing.length>1)by('lcardday').onchange=()=>{
    const date=by('lcardday').value+' 00:00:00'
    if(BookSchema.validDate(date))for(const r of listDraft.rows)if(r.needsDate)r.date=date
    paintList()
  }
  paintList()
}
function paintList(){
  const {rows,source:s,cards,excluded}=listDraft
  if(cards&&by('lconfirmdate'))by('lconfirmdate').checked=false
  if(cards&&by('lcardday')){
    const days=new Set(rows.filter(r=>r.needsDate).map(r=>r.date.slice(0,10)))
    by('lcardday').value=days.size===1?[...days][0]:''
  }
  const index=Capture.index(book.rows)
  by('lcards').innerHTML=rows.map((r,i)=>{
    r.source=s
    const hit=index.find(r)
    index.add(r)
    const when=cards&&r.needsDate?r.date.slice(0,10)+' · 仅日期':r.date.slice(0,16)
    const funding=r.funding?' · '+e(r.funding):''
    return '<div class="checkrow"><div class="row"><input type="checkbox" aria-label="选择第 '+(i+1)+' 笔" class="include" '+(hit?'data-hit="1" ':'')+'value="'+i+'" '+(hit||excluded.has(i)?'':'checked')+'>'+
      '<button type="button" class="row grow expand" data-act="editline" data-val="'+i+'"><span class="grow"><b>'+e(r.merchant)+'</b><small>'+e(when)+' · '+names[r.kind]+funding+'</small></span><b>'+money(r.cents)+'</b>'+icon('ChevronDown')+'</button></div>'+
      (hit?'<p class="maybe">可能重复，已取消勾选　'+e(hit.merchant)+' · '+e(hit.date.slice(5,cards&&hit.date.endsWith(' 00:00:00')?10:16))+'</p>':'')+'<div id="ledit'+i+'" hidden></div></div>'
  }).join('')
  by('lcards').onchange=event=>{
    const n=event.target
    if(n.classList.contains('include')){
      if(n.checked)excluded.delete(+n.value)
      else excluded.add(+n.value)
      if(by('lconfirmdate'))by('lconfirmdate').checked=false
    }
    updateList()
  }
  updateList()
}
function editLine(i){
  const div=by('ledit'+i),r=listDraft.rows[i]
  if(!div.hidden){div.hidden=true;return}
  div.hidden=false
  div.innerHTML='<label>商户<input id="lname" maxlength="100" value="'+e(r.merchant)+'"></label>'+
    '<div class="compact"><label>金额（元）<input id="lmoney" inputmode="decimal" value="'+(r.cents/100).toFixed(2)+'"></label>'+
    '<label>类型<select id="lkind">'+opts(Object.entries(names),r.kind)+'</select></label></div>'+
    fundingField('lfund',r.funding)+
    (listDraft.cards&&r.needsDate?'<label>实际交易日期<input id="ldate" type="date" value="'+e(r.date.slice(0,10))+'"></label>':
      '<label>交易时间<input id="ldate" type="datetime-local" step="1" value="'+e(r.date.replace(' ','T'))+'"></label>')+
    '<div id="lwarn"></div><div class="actions">'+btn('cancelLine','取消','secondary',i)+btn('saveLine','完成修改','primary',i)+'</div>'
  by('lsource').disabled=true
  panel.querySelectorAll('[data-act="listAll"],.expand,.include,#lcardday,#lconfirmdate,[data-act="addlist"]').forEach(b=>b.disabled=true)
  div.scrollIntoView({block:'nearest'})
}
function finishLine(i,saveLine){
  if(saveLine){
    const name=by('lname').value.trim(),amount=by('lmoney').value.trim()
    let date=by('ldate').value.replace('T',' ')
    if(listDraft.cards&&listDraft.rows[i].needsDate)date+=' 00:00:00'
    else if(date.length===16)date+=':00'
    if(!name||!/^\d{1,10}(\.\d\d?)?$/.test(amount)||!+amount||date.length!==19||!BookSchema.validDate(date)){
      by('lwarn').innerHTML='<p class="banner warn">请填写有效的商户、金额和时间。</p>';return
    }
    Object.assign(listDraft.rows[i],{merchant:name,cents:Math.round(+amount*100),date,kind:by('lkind').value})
    listDraft.rows[i].funding=by('lfund').value
  }
  const checked=[...panel.querySelectorAll('.include')].map(n=>n.checked)
  by('lsource').disabled=false
  panel.querySelector('[data-act="listAll"]').disabled=false
  if(listDraft.cards){
    if(by('lcardday'))by('lcardday').disabled=false
    return paintList()
  }
  paintList()
  panel.querySelectorAll('.include').forEach((n,j)=>{n.checked=n.checked&&checked[j]})
  updateList()
}
function selectedLines(){
  return [...panel.querySelectorAll('.include:checked')].map(n=>listDraft.rows[+n.value])
}
function canAddLines(rows){
  if(!rows.length||!listDraft.source||by('lsource').disabled)return false
  if(!listDraft.cards)return true
  return rows.every(r=>BookSchema.validDate(r.date))&&(!rows.some(r=>r.needsDate)||by('lconfirmdate')?.checked===true)
}
function updateList(){
  const rows=selectedLines(),t=totals(rows)
  const add=panel.querySelector('[data-act="addlist"]')
  if(listDraft.cards&&by('lconfirmdate')){
    const needsDate=rows.some(r=>r.needsDate)
    by('lconfirmwrap').hidden=!needsDate
    by('lconfirmdate').disabled=!needsDate||by('lsource').disabled
  }
  const all=panel.querySelector('[data-act="listAll"]'),safe=panel.querySelectorAll('.include:not([data-hit])')
  all.disabled=!safe.length||by('lsource').disabled
  all.textContent=safe.length&&[...safe].every(c=>c.checked)?'取消全选':'全选'
  add.disabled=!canAddLines(rows)
  by('ltotal').textContent=!listDraft.source?'请先选择微信或支付宝':!rows.length?'没有选中记录，未入账':'已选 '+rows.length+' 笔　净支出 '+money(t.net)+'　收入 '+money(t.income)
}
async function addList(){
  const rows=selectedLines()
  if(!canAddLines(rows))return
  const batch=uid()
  const added=rows.map(r=>({id:'list:'+uid(),source:listDraft.source,merchant:r.merchant,kind:r.kind,cents:r.cents,date:r.date,
    category:r.kind==='expense'?BookSchema.category(book,r.merchant):r.kind==='income'?'收入':classify(r.merchant),
    ...(r.funding?{funding:r.funding}:{}),
    ...(r.timePrecision?{timePrecision:r.timePrecision}:{}),
    note:listDraft.cards?'微信支付卡片'+(r.needsDate?' · 仅日期':''):'账单列表识别',batch,via:'list'}))
  const h={id:batch,source:listDraft.source+'列表',date:today(),n:added.length}
  const next={...book,rows:book.rows.concat(added),history:[h,...book.history]}
  const old=pending
  if(listDraft.uid){
    next.seen=[...(book.seen||[]),listDraft.uid]
    pending=pending.filter(d=>d.uid!==listDraft.uid)
  }
  month=months(added)[0];reset()
  try{await save(next,'已记 '+added.length+' 笔，可从导入记录撤销','list',true);listDraft=null}
  catch(err){pending=old;throw err}
}
