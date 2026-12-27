// 运行在 app.js 的闭包内。桌面端与手机端用同一套预览、核对和查重规则。
function quickSetup(){
  const enabled=book.quickLimit>0
  const allowed=window.onPhone&&!demo
  const controls=allowed?'<label class="switchline"><span><b>小额支出直接入账</b><small>关闭时，识别成功后都先存草稿</small></span><input id="qenable" type="checkbox" role="switch" '+(enabled?'checked':'')+'></label>'+
    '<label id="qlabel" '+(enabled?'':'hidden')+'>单笔上限（元）<input id="qlimit" inputmode="decimal" maxlength="8" value="'+(enabled?book.quickLimit/100:50)+'"></label>':
    '<p class="banner">'+(demo?'正在演示，请先退出演示。':'这是电脑预览。')+' 在 iPhone 合账里打开此页，可以设置直接入账的金额上限。</p>'
  sheet('操作按钮记账',controls+
    '<p class="bodycopy">在付款成功页长按一次操作按钮。仅当天、平台和商户明确、金额唯一且在上限内的普通人民币支出可直接入账。其他可识别记录留待核对。</p>'+
    '<ol class="steps"><li><b>新建快捷指令</b><span>依次添加「截屏」和「从图像中提取文本」，再用「文本」接收识别结果。</span></li>'+
    '<li><b>把文字交给合账</b><span>添加 Scriptable 的「运行脚本」，选「合账识别版」。Text Input 选上一步提取的文本。最后添加「显示通知」，内容选脚本结果。</span></li>'+
    '<li><b>绑定侧边的操作按钮</b><span>在「设置 → 操作按钮 → 快捷指令」选刚建的指令。只在支付页或账单列表触发。</span></li></ol>'+
    '<details class="tip"><summary>页面没写微信或支付宝怎么办？'+icon('ChevronRight')+'</summary><p>把「获取当前 App」放到截屏前。在「文本」首行写“合账来源：”，后接当前 App 的名称变量。换行后再插入提取的文字。两个变量请从快捷指令里选择。</p></details>'+
    '<p class="bodycopy">需要你主动按键。合账不会在后台读取其他 App。截取账单列表时，整批都要核对。未识别到日期的即时付款页会使用当前时间。</p>'+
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
function paste(){
  sheet('识别账单文字','<p class="bodycopy">可粘贴付款详情、账单列表或微信支付消息卡片的截屏文字，保留换行。列表请保留每笔的商户、金额和日期。卡片请保留付款方式和「账单详情」。请勿粘贴聊天、密码或验证码。</p>'+
    '<label>一笔或整屏账单<textarea rows="7" maxlength="40000" id="paste" placeholder="微信支付&#10;校园食堂 -12.50&#10;今天 12:10&#10;城市地铁 -3.00&#10;今天 08:20"></textarea></label>'+
    (demo?btn('sample','填入演示账单','link'):'')+'<div id="pastewarn"></div>'+btn('recognize','在本机识别','primary full'))
}
function recognize(){
  try{
    const {draft:d}=Capture.recognize(by('paste').value)
    if(d.type==='list')return review(d)
    draft(d)
  }catch(err){by('pastewarn').innerHTML='<p class="banner warn">'+e(err.message)+'</p>'}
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
    '<div id="lcards"></div>'+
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
    const funding=cards&&r.funding?' · '+e(r.funding):''
    return '<div class="checkrow"><div class="row"><input type="checkbox" aria-label="选择第 '+(i+1)+' 笔" class="include" value="'+i+'" '+(hit||excluded.has(i)?'':'checked')+'>'+
      '<button type="button" class="row grow expand" data-act="editline" data-val="'+i+'"><span class="grow"><b>'+e(r.merchant)+'</b><small>'+e(when)+' · '+names[r.kind]+funding+'</small></span><b>'+money(r.cents)+'</b>'+icon('ChevronDown')+'</button></div>'+
      (hit?'<p class="maybe">可能重复，已取消勾选　'+e(hit.merchant)+' · '+e(hit.date.slice(5,cards&&hit.date.endsWith(' 00:00:00')?10:16))+'</p>':'')+'<div id="ledit'+i+'" hidden></div></div>'
  }).join('')
  by('lcards').onchange=event=>{
    const n=event.target
    if(cards&&n.classList.contains('include')){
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
    (listDraft.cards?fundingField('lfund',r.funding):'')+
    (listDraft.cards&&r.needsDate?'<label>实际交易日期<input id="ldate" type="date" value="'+e(r.date.slice(0,10))+'"></label>':
      '<label>交易时间<input id="ldate" type="datetime-local" step="1" value="'+e(r.date.replace(' ','T'))+'"></label>')+
    '<div id="lwarn"></div><div class="actions">'+btn('cancelLine','取消','secondary',i)+btn('saveLine','完成修改','primary',i)+'</div>'
  by('lsource').disabled=true
  panel.querySelectorAll('.expand,.include,#lcardday,#lconfirmdate,[data-act="addlist"]').forEach(b=>b.disabled=true)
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
    if(listDraft.cards)listDraft.rows[i].funding=by('lfund').value
  }
  const checked=[...panel.querySelectorAll('.include')].map(n=>n.checked)
  by('lsource').disabled=false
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
  add.disabled=!canAddLines(rows)
  by('ltotal').textContent=!listDraft.source?'请先选择微信或支付宝':!rows.length?'没有选中记录，未入账':'已选 '+rows.length+' 笔　净支出 '+money(t.net)+'　收入 '+money(t.income)
}
async function addList(){
  const rows=selectedLines()
  if(!canAddLines(rows))return
  const batch=uid()
  const added=rows.map(r=>({id:'list:'+uid(),source:listDraft.source,merchant:r.merchant,kind:r.kind,cents:r.cents,date:r.date,
    category:r.kind==='expense'?BookSchema.category(book,r.merchant):r.kind==='income'?'收入':classify(r.merchant),
    ...(listDraft.cards&&r.funding?{funding:r.funding}:{}),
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
