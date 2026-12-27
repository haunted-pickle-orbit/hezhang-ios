// 本次选择只保留在内存，账本仅写入核对后的结构化字段。
let albumSession, previewURL
const visibleAlbum=s=>s===albumSession&&panel.open
function clearPreview(){
  if(previewURL)URL.revokeObjectURL(previewURL)
  previewURL=null
}
panel.addEventListener('close',()=>{
  if(panel.open)return
  clearPreview()
  albumSession=null
})
by('album').onchange=ev=>{
  const files=Array.from(ev.target.files)
  ev.target.value=''
  if(!files.length||demo)return
  albumSession={files,rows:[],bad:[],skipped:0}
  prepareEngine('cache').catch(error)
}
by('modelFile').onchange=ev=>{
  const file=ev.target.files[0]
  ev.target.value=''
  if(file&&albumSession)prepareEngine('file',file).catch(error)
}
function packChoice(msg=''){
  sheet('本机识别','<div class="pack"><span class="tile">'+icon('ShieldCheck')+'</span><b>中文识别包 · 17.3 MB</b><p>首次使用需要安装。截图只在本机处理。</p></div>'+
    (msg?'<p class="banner warn">'+e(msg)+'</p>':'')+
    (window.onPhone?btn('downloadModel','从 GitHub 下载并继续','primary full'):'')+
    btn('pickModel',window.onPhone?'选择本地识别包':'选择 hezhang-ocr-v1.zip',window.onPhone?'secondary full':'primary full'))
}
async function prepareEngine(mode,file){
  const s=albumSession
  if(!s||s.busy)return
  s.busy=true
  const stopped=()=>!visibleAlbum(s)
  sheet('相册截图','<div class="pack"><b id="photoProgress" role="status">'+(mode==='download'?'正在下载识别包':'准备本机识别')+'</b><progress id="photoBar"></progress></div>'+btn('close','取消','secondary full'))
  function progress(i,n){
    if(stopped())return
    const bar=by('photoBar')
    bar.max=n;bar.value=i
  }
  try{
    if(!LocalOCR.ready()){
      let bytes
      try{bytes=await ModelPack.load(mode,file,stopped,progress)}
      catch(err){
        if(!stopped())packChoice(err.message||'请重新选择识别包。')
        return
      }
      if(stopped())return
      if(!bytes)return packChoice()
      by('photoProgress').textContent='正在启动本机识别'
      try{await LocalOCR.open(bytes)}
      catch{
        if(!stopped())packChoice('未能启动识别。请重新打开合账，或改用账单文件。')
        return
      }
    }
    const now=new Date()
    for(let i=0;i<s.files.length;i++){
      if(stopped())return
      by('photoProgress').textContent='正在识别第 '+(i+1)+' / '+s.files.length+' 张'
      progress(i,s.files.length)
      await new Promise(r=>setTimeout(r,30))
      try{
        const text=await LocalOCR.read(s.files[i],stopped)
        if(stopped())return
        const result=PhotoBatch.parse(text,now)
        s.skipped+=result.skipped
        for(const row of result.rows)s.rows.push({...row,pic:i})
      }catch{s.bad.push(i+1)}
      progress(i+1,s.files.length)
    }
    if(stopped())return
    if(!s.rows.length){
      sheet('没有识别出账单','<p class="bodycopy">请换用清晰的微信或支付宝账单截图。没有写入记录。</p>'+btn('photoRetry','重新选图','primary full'))
      s.files=[]
      return
    }
    showPhotos()
  }finally{s.busy=false}
}
function allPending(){
  if(demo||!pending.length)return
  const rows=pending.flatMap((d,pic)=>(d.rows||[d]).map(r=>({
    ...r,source:r.source||d.source||'',date:r.date||today()+' 00:00:00',needsDate:r.needsDate||!r.date,
    kind:r.kind||'expense',pic,parent:d.uid
  })))
  albumSession={files:[],rows,bad:[],skipped:pending.reduce((n,d)=>n+(d.skipped||0),0),drafts:true}
  showPhotos()
}
function photoCheck(){
  const index=Capture.index(book.rows)
  // 有交易时间和订单号的详情优先，避免同笔支付的卡片排在详情前。
  const priority=r=>(r.needsDate?4:0)+(r.order?0:2)+(r.date.endsWith(' 00:00:00')?1:0)
  for(const r of albumSession.rows.slice().sort((a,b)=>priority(a)-priority(b))){
    const was=r.state
    try{
      const item=PhotoBatch.materialize(r,'check',r.key??=uid(),book)
      const hit=index.find(item)
      r.state=!hit?'ok':hit.id===item.id?'exact':'possible'
      if(r.state!=='exact')index.add(item)
    }catch{r.state='incomplete'}
    if(r.state==='exact'||r.state==='incomplete')r.checked=false
    else if(was!==r.state||r.checked===undefined)r.checked=r.state==='ok'
  }
}
function showPhotos(scroll=0){
  clearPreview()
  const s=albumSession,rows=s.rows
  photoCheck()
  const missing=rows.filter(r=>!r.source).length,uncertain=rows.filter(r=>r.needsDate&&r.state!=='exact')
  const days=new Set(uncertain.map(r=>r.date.slice(0,10)))
  const issues=[]
  if(s.bad.length)issues.push('第 '+s.bad.join('、')+' 张未识别')
  if(s.skipped)issues.push(s.skipped+' 行不完整')
  const status={incomplete:'待补充',possible:'疑似重复',exact:'相同订单',ok:''}
  const list=rows.map((r,i)=>{
    const locked=r.state==='exact'||r.state==='incomplete'
    const meta=[s.drafts?'草稿 '+(r.pic+1):'图 '+(r.pic+1),r.source,r.funding,r.kind!=='expense'?names[r.kind]:''].filter(Boolean)
    const date=r.date.slice(0,10)+(r.needsDate?' · 待核日期':r.date.endsWith(' 00:00:00')?'':r.date.slice(10,16))
    return '<div class="photoRow"><input type="checkbox" class="photoPick" value="'+i+'" aria-label="选择第 '+(i+1)+' 笔" '+(locked?'disabled':'')+(r.checked?' checked':'')+'>'+
      btn('editphoto','<span class="row"><b class="grow">'+e(r.merchant||'补充商户')+'</b><strong>'+(r.kind==='expense'?'−':r.kind==='neutral'?'':'+')+cash(r.cents)+'</strong></span>'+
        '<small>'+e(meta.join(' · '))+'</small><small>'+e(date)+(status[r.state]?' <span class="attention">'+status[r.state]+'</span>':'')+'</small>','photoDetail',i)+'</div>'
  }).join('')
  sheet(s.drafts?'集中核对':'核对账单',
    '<div class="photoTools"><b>'+(s.drafts?pending.length+' 份':s.files.length+' 张')+' · '+rows.length+' 笔</b>'+btn('photoAll','全选')+'</div>'+
    (issues.length?'<p class="banner warn">'+e(issues.join('，'))+'</p>':'')+
    (missing?'<label>补全 '+missing+' 笔未知平台<select id="photoSource">'+opts([['','请选择'],...same(sourceList)],'')+'</select></label>':'')+
    (uncertain.length?'<div class="dateBatch"><label>'+uncertain.length+' 笔待核日期<input id="albumDate" type="date" value="'+(days.size===1?e(uncertain[0].date.slice(0,10)):'')+'"></label>'+btn('albumDay',days.size===1?'应用日期':'逐笔确认日期','secondary')+'</div>':'')+
    '<div id="photoRows">'+list+'</div><div class="checkbottom"><div id="photoSum" role="status"></div>'+btn('photoCommit','确认导入','primary full')+'</div>')
  if(days.size>1)by('albumDate').oninput=()=>panel.querySelector('[data-act="albumDay"]').textContent=by('albumDate').value?'统一日期':'逐笔确认日期'
  if(missing)by('photoSource').onchange=ev=>{
    if(!ev.target.value)return
    rows.filter(r=>!r.source).forEach(r=>r.source=ev.target.value)
    showPhotos()
  }
  panel.querySelectorAll('.photoPick').forEach(x=>x.onchange=()=>{
    rows[+x.value].checked=x.checked
    photoTotals()
  })
  photoTotals()
  panel.scrollTop=scroll
}
function fixAlbumDate(){
  const value=by('albumDate').value+' 00:00:00'
  if(!BookSchema.validDate(value)){
    const i=albumSession.rows.findIndex(r=>r.needsDate&&r.state!=='exact')
    if(i>=0)return photoEditor(i)
    return
  }
  for(const r of albumSession.rows)if(r.needsDate&&r.state!=='exact'){r.date=value.slice(0,10)+r.date.slice(10);r.needsDate=false}
  showPhotos()
}
function togglePhotos(){
  const rows=albumSession.rows,select=rows.some(r=>r.state==='ok'&&!r.checked)
  for(const r of rows)r.checked=select&&r.state==='ok'
  panel.querySelectorAll('.photoPick').forEach(x=>x.checked=rows[+x.value].checked)
  photoTotals()
}
function photoTotals(){
  const rows=albumSession.rows,chosen=rows.filter(r=>r.checked),t=totals(chosen)
  const all=panel.querySelector('[data-act="photoAll"]'),add=panel.querySelector('[data-act="photoCommit"]')
  const ready=rows.filter(r=>r.state==='ok')
  all.disabled=!ready.length&&!chosen.length
  all.textContent=!ready.some(r=>!r.checked)&&chosen.length?'取消全选':'全选'
  const need=chosen.some(r=>r.needsDate)
  add.disabled=!chosen.length||need
  add.textContent=need?'请先确认日期':'确认导入 '+chosen.length+' 笔'
  by('photoSum').textContent=chosen.length?'净支出 '+cash(t.net)+(t.income?'　收入 '+cash(t.income):''):rows.every(r=>r.state==='exact')?'已有相同订单':'尚未选择'
}
function photoEditor(i){
  const s=albumSession,r=s.rows[i]
  s.scroll=panel.scrollTop
  clearPreview()
  if(s.files[r.pic])previewURL=URL.createObjectURL(s.files[r.pic])
  sheet('核对明细',
    (previewURL?'<details class="preview"><summary>查看第 '+(r.pic+1)+' 张原图</summary><img alt="所选账单截图" loading="lazy" src="'+previewURL+'"></details>':'')+
    '<label>商户<input id="phName" maxlength="100" value="'+e(r.merchant)+'"></label>'+
    '<div class="pair"><label>金额（元）<input id="phCash" inputmode="decimal" value="'+(r.cents/100).toFixed(2)+'"></label>'+
    '<label>类型<select id="phKind">'+opts(Object.entries(names),r.kind)+'</select></label></div>'+
    '<label>支付平台<select id="phSource">'+opts([['','请选择'],...same(sourceList)],r.source)+'</select></label>'+
    fundingField('phFund',r.funding)+'<label>交易日期<input id="phDay" type="date" value="'+e(r.date.slice(0,10))+'"></label>'+
    '<label>交易时间<input id="phTime" type="time" step="1" value="'+(r.date.endsWith(' 00:00:00')?'':e(r.date.slice(11)))+'"></label>'+
    '<div id="phMsg" role="status"></div><div class="actions">'+btn('cancelphoto','返回','secondary',i)+btn('finishphoto','完成','primary',i)+'</div>')
}
function finishPhoto(i,apply){
  const s=albumSession,r=s.rows[i]
  if(apply){
    const amount=by('phCash').value.trim(),platform=by('phSource').value
    const time=by('phTime').value||'00:00:00'
    const row={...r,source:platform,kind:by('phKind').value,merchant:by('phName').value.trim(),
      cents:/^\d{1,10}(\.\d{1,2})?$/.test(amount)?Math.round(+amount*100):0,
      date:by('phDay').value+' '+(time.length===5?time+':00':time),needsDate:false,funding:by('phFund').value}
    if(r.source&&platform!==r.source)row.order=''
    try{PhotoBatch.materialize(row,'check',uid(),book)}
    catch(err){by('phMsg').textContent=err.message;return}
    s.rows[i]=row
  }
  showPhotos(s.scroll)
}
async function savePhotos(){
  const s=albumSession
  if(!visibleAlbum(s)||demo||saving)return
  const rows=s.rows.filter(r=>r.checked)
  if(!rows.length||rows.some(r=>r.needsDate||['exact','incomplete'].includes(r.state)))return
  const batch=uid()
  const added=rows.map(r=>{
    const item=PhotoBatch.materialize(r,batch,uid(),book)
    if(s.drafts)item.note=item.note.replace('相册识别','快捷指令')
    return item
  })
  const history={id:batch,source:s.drafts?'快捷指令':'相册截图',date:today(),n:added.length}
  const next={...book,rows:book.rows.concat(added),history:[history,...book.history]}
  const old=pending
  if(s.drafts){
    // 只移走处理完的组。部分勾选时保留原草稿，已入账的行下次由查重排除。
    const done=pending.filter(d=>s.rows.filter(r=>r.parent===d.uid).every(r=>r.checked||r.state==='exact')).map(d=>d.uid)
    next.seen=[...(book.seen||[]),...done]
    pending=pending.filter(d=>!done.includes(d.uid))
  }
  month=months(added)[0];reset()
  try{await save(next,'已导入 '+added.length+' 笔，可撤销','list',true)}
  catch(err){pending=old;throw err}
}
