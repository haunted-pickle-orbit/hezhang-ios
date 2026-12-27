// 本次选择只保留在内存，账本仅写入结构化字段。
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
  const files=Array.from(ev.target.files),hint=ev.target.dataset.funding||''
  const balanceOnly=ev.target.dataset.mode==='balances'
  delete ev.target.dataset.mode
  delete ev.target.dataset.funding
  ev.target.value=''
  if(!files.length||demo)return
  if(masked)return error(Error('请先显示金额，再核对截图。'))
  albumSession={files,hint,balanceOnly,rows:[],bad:[],skipped:0,balances:[]}
  prepareEngine('cache').catch(error)
}
by('modelFile').onchange=ev=>{
  const file=ev.target.files[0]
  ev.target.value=''
  if(file&&albumSession)prepareEngine('file',file).catch(error)
}
function packChoice(msg=''){
  sheet('本机识别','<div class="pack"><span class="tile">'+icon('ShieldCheck')+'</span><b>中文识别包 · 17.3 MB</b><p>直接选择 hezhang-ocr-v1.zip，无需解压。<br>截图只在本机处理。</p></div>'+
    (msg?'<p class="banner warn">'+e(msg)+'</p>':'')+
    btn('pickModel',window.onPhone?'选择本地 ZIP':'选择 hezhang-ocr-v1.zip','primary full')+
    (window.onPhone?btn('downloadModel','从 GitHub 下载识别包','secondary full'):''))
}
async function prepareEngine(mode,file){
  const s=albumSession
  if(!s||s.busy)return
  s.busy=true
  const stopped=()=>!visibleAlbum(s)
  sheet('相册截图','<div class="pack"><b id="photoProgress" role="status">'+(mode==='download'?'正在下载识别包':mode==='file'?'正在校验 ZIP':'准备本机识别')+'</b><progress id="photoBar"></progress></div>'+btn('close','取消','secondary full'))
  function progress(i,n){
    if(stopped())return
    const bar=by('photoBar')
    bar.max=n;bar.value=i
  }
  try{
    if(!LocalOCR.ready()){
      let bytes
      try{
        bytes=await ModelPack.load(mode,file,stopped,(i,n)=>{
          if(!stopped()&&mode==='file')by('photoProgress').textContent='正在保存识别包'
          progress(i,n)
        },()=>{s.cacheHint='识别包仅本次可用，重开合账时请再选一次 ZIP。'})
      }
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
        const file=s.files[i]
        const base=new Date(file.lastModified||now)
        if(!Number.isFinite(+base)||base.getFullYear()<2000||+base>+now)base.setTime(+now)
        const scan=await PhotoScan.read(file,base,{balanceOnly:s.balanceOnly,stopped,retrying:()=>{
          if(!stopped())by('photoProgress').textContent='正在放大重读第 '+(i+1)+' / '+s.files.length+' 张'
        }})
        if(stopped())return
        if(scan.issue){s.bad.push({pic:i+1,reason:scan.issue});continue}
        const {snap,bills,meta}=scan
        // 指纹仅用于本机查重，图像和识别原文不会存入账本。
        const key=file.size<=20*1024*1024?sha256(new Uint8Array(await file.arrayBuffer())):''
        if(stopped())return
        const trustedTime=!!file.lastModified&&+base===file.lastModified&&+now-+base>5000
        if(snap){
          s.skipped+=snap.skipped||0
          for(const [j,b] of snap.items.entries()){
            const found=Accounts.cashKey(b.funding)
            const hint=s.files.length===1&&snap.items.length===1?s.hint:''
            const mismatch=!!(found&&hint&&found!==hint)
            s.balances.push({...b,funding:found||hint,needsReview:b.needsReview||mismatch,
              mismatch,trustedTime,pic:i,photoKey:key?key+'-'+j:''})
          }
        }else{
          s.skipped+=bills.skipped
          bills.rows.forEach((row,j)=>s.rows.push({...row,...meta[j],pic:i,
            needsDate:row.needsDate&&!(trustedTime&&meta[j].relativeDays!=null&&['minute','second'].includes(meta[j].timePrecision)&&row.date<=Accounts.stamp(base)),
            photoKey:key?key+'-'+j:'',baseDate:[base.getFullYear(),two(base.getMonth()+1),two(base.getDate())].join('-')}))
        }
      }catch{s.bad.push({pic:i+1,reason:'未能解析这张图'})}
      finally{progress(i+1,s.files.length)}
    }
    if(stopped())return
    if(!s.balances.length&&!s.rows.length){
      const detail=feedback(s).map(t=>'<p class="bodycopy">'+e(t)+'</p>').join('')
      sheet(s.balanceOnly?'没有读到余额':'没有识别出账单',detail+'<p class="subhint">未改动账本。</p>'+btn('photoRetry','重新选图','primary full'))
      s.files=[]
      return
    }
    await routePhotos(s)
  }finally{s.busy=false}
}
function allPending(group){
  if(demo||!group.length)return
  const rows=group.flatMap((d,pic)=>(d.rows||[d]).map(r=>({
    ...r,source:r.source||d.source||'',date:r.date||today()+' 00:00:00',needsDate:r.needsDate||!r.date,
    kind:r.kind||'expense',pic,parent:d.uid
  })))
  albumSession={files:[],rows,bad:[],group,skipped:group.reduce((n,d)=>n+(d.skipped||0),0),drafts:true}
  showPhotos()
}
function scanIssues(s){
  const groups=new Map()
  for(const {reason,pic} of s.bad){
    if(!groups.has(reason))groups.set(reason,[])
    groups.get(reason).push(pic)
  }
  return Array.from(groups,([reason,pics])=>'图 '+pics.join('、')+' · '+reason)
}
function feedback(s){
  return [s.balanceInfo,s.added?'已入账 '+s.added+' 笔'+(s.sum?' · 支出 '+cash(s.sum):'')+(s.income?' · 收入 '+cash(s.income):''):'',
    ...(s.flow||[]),
    s.duplicates?'已跳过 '+s.duplicates+' 笔重复':'',
    ...scanIssues(s),
    s.skipped?s.skipped+' 行不完整':'',s.cacheHint].filter(Boolean)
}
function donePhotos(s){
  const lines=feedback(s).filter(t=>t!==s.balanceInfo)
  s.files=[]
  if(s.added||s.updated?.size){screen='list';reset();render();window.scrollTo(0,0)}
  const balances=s.updated?.size||s.balanceSkipped
  const summary=(balances?'<div class="walletTotal"><small>当前余额合计 · 估算</small><strong>'+cash(Accounts.report(book).sum)+'</strong></div>'+
    '<p class="receiptNote">'+[s.updated.size?'已更新 '+s.updated.size+' 个账户':'',s.balanceSkipped?'已跳过 '+s.balanceSkipped+' 条较早或重复的余额':''].filter(Boolean).join('，')+'</p>':'')+
    (lines.length?'<div class="pack resultNotes">'+(balances?'':icon('Check'))+lines.map(t=>'<b>'+e(t)+'</b>').join('')+'</div>':'')
  sheet('导入结果',summary+updatedBalances(s)+btn('close','完成','primary full')+
    (s.bad.length?btn('photoRetry','重新选图','link full'):''))
}
async function routePhotos(s){
  const options=Intake.check(book,s.rows)
  const auto=[],review=[]
  s.duplicates=0
  for(const r of s.rows){
    const d=options.get(r)
    if(d.state==='duplicate'){s.duplicates++;continue}
    if(d.auto){
      try{PhotoBatch.materialize(r,'check',uid(),book);auto.push(r);continue}catch{}
    }
    if(d.distinctLine)r.distinctLine=true
    review.push(r)
  }
  const nextBills=Intake.syncDuplicates(Intake.batch(book,auto,'相册截图',new Date(),options),options)
  const plan=Accounts.plan(nextBills,s.balances)
  const result=Accounts.apply(nextBills,plan.auto)
  const next=result.book
  // 选中已经导过的图时，结果里仍列出对应账户的当前余额，不拿旧截图覆盖它。
  const pendingRows=new Set(plan.review)
  s.kept=new Set(s.balances.filter(r=>r.funding&&!pendingRows.has(r)).map(r=>r.funding))
  s.balances=plan.review
  s.balanceSkipped=plan.skipped+result.skipped+result.duplicate
  s.updated=new Set(result.updates.map(r=>r.funding))
  for(const b of nextBills.balances||[])if(b.anchorId&&!(book.balances||[]).includes(b))s.updated.add(b.funding)
  if(next!==book){
    saving=true
    try{
      await write(next)
      book=next
      pending=Intake.outstanding(book,allDrafts)
      if(auto.length){month=months(auto)[0];reset()}
      s.added=auto.length;s.sum=totals(auto).net;s.income=totals(auto).income
      s.flow=Accounts.summary(auto).map(g=>[Accounts.label(g.funding),g.income?'收入 '+cash(g.income):'',g.expense?'支出 '+cash(g.expense):''].filter(Boolean).join(' · '))
      render()
    }finally{saving=false}
    if(!visibleAlbum(s))return
  }
  s.rows=review
  balanceFeedback(s)
  if(s.balances.length)return showBalanceReview(s)
  nextPhotoReview(s)
}
function updatedBalances(s){
  if(!s.updated?.size&&!s.kept?.size)return ''
  const rows=Accounts.report(book).list.filter(r=>s.updated.has(r.funding)||s.kept?.has(r.funding))
  if(!rows.length)return ''
  return '<div class="balanceResult">'+rows.map(r=>{
    const kept=s.updated.has(r.funding)?'':'<small>已保留</small>'
    return '<div>'+accountMark(r.funding)+'<span>'+e(Accounts.label(r.funding))+'</span>'+kept+'<b>'+cash(r.value)+'</b></div>'
  }).join('')+'</div>'
}
function balanceFeedback(s){
  s.balanceInfo=[s.updated.size?'已更新 '+s.updated.size+' 个账户 · 估算合计 '+cash(Accounts.report(book).sum):'',
    s.balanceSkipped?'已跳过 '+s.balanceSkipped+' 条较早或重复的余额':''].filter(Boolean).join('，')
}
function nextPhotoReview(s){
  if(s.rows.length)return showPhotos()
  donePhotos(s)
}
function photoCheck(){
  const s=albumSession,decisions=Intake.check(book,s.rows)
  for(const r of s.rows){
    const was=r.state,result=decisions.get(r)
    if(result.distinctLine)r.distinctLine=true
    r.warning=''
    try{
      PhotoBatch.materialize(r,'check',r.key??=uid(),book)
      r.state=({duplicate:'exact',conflict:'conflict',possible:'possible',new:'ok'})[result.state]
      if(result.state==='possible'||result.state==='conflict'){
        const hit=result.hit
        const match=hit&&!masked?[hit.merchant,hit.date?.slice(0,19),cash(hit.cents)].filter(Boolean).join(' · '):''
        r.warning=result.reason+(match?' 对照记录　'+match:'')
      }
      else if(r.reason&&!r.needsDate)r.warning=r.reason
      else if(!s.drafts&&book.smartCapture!==false&&!r.needsDate)r.warning=result.reason
    }catch{r.state='incomplete'}
    if(['exact','conflict','incomplete'].includes(r.state))r.checked=false
    else if(was!==r.state||r.checked===undefined)r.checked=r.state==='ok'
  }
  const remaining=s.rows.filter(r=>r.state!=='exact')
  s.duplicates=(s.duplicates||0)+s.rows.length-remaining.length
  s.rows=remaining
}
function dateFields(rows){
  const dates=new Map()
  for(const r of rows)if(r.needsDate){
    const key=r.baseDate||r.date.slice(0,10)
    if(!dates.has(key))dates.set(key,[])
    dates.get(key).push(r)
  }
  return Array.from(dates,([key,items],i)=>{
    const label=items.some(r=>r.relativeDays!=null)?'截图日期':'交易日期'
    const pics=[...new Set(items.map(r=>r.pic+1))]
    const ids=pics.length<=3?'图 '+pics.join('、'):pics.length+' 张'
    const id=i?'albumDate'+i:'albumDate'
    return '<div class="dateBatch"><label>'+ids+' · '+label+'<input id="'+id+'" type="date" value="'+e(key)+'"></label>'+
      btn('albumDay','应用日期','secondary',id+'|'+key)+'</div>'
  }).join('')
}
function showPhotos(scroll=0){
  clearPreview()
  const s=albumSession
  photoCheck()
  const rows=s.rows
  if(!rows.length)return donePhotos(s)
  const missing=rows.filter(r=>!r.source).length
  const issues=feedback(s)
  const status={incomplete:'待补充',possible:'疑似重复',conflict:'订单信息冲突',ok:''}
  const list=rows.map((r,i)=>{
    const locked=r.state==='conflict'||r.state==='incomplete'
    const meta=[s.drafts?'草稿 '+(r.pic+1):'图 '+(r.pic+1),r.source,Accounts.label(r.funding),r.kind!=='expense'?names[r.kind]:''].filter(Boolean)
    const date=r.date.slice(0,10)+(r.date.endsWith(' 00:00:00')?'':r.date.slice(10,16))+(r.needsDate?' · 待核日期':'')
    return '<div class="photoRow"><input type="checkbox" class="photoPick" value="'+i+'" aria-label="选择第 '+(i+1)+' 笔" '+(locked?'disabled':'')+(r.checked?' checked':'')+'>'+
      btn('editphoto','<span class="row"><b class="grow">'+e(r.merchant||'补充商户')+'</b><strong>'+(r.kind==='expense'?'−':r.kind==='neutral'?'':'+')+cash(r.cents)+'</strong></span>'+
        '<small>'+e(meta.join(' · '))+'</small><small>'+e(date)+(status[r.state]?' <span class="attention">'+status[r.state]+'</span>':'')+'</small>'+(r.warning?'<small class="attention">'+e(r.warning)+'</small>':''),'photoDetail',i)+'</div>'
  }).join('')
  sheet(s.drafts?'集中核对':'核对账单',
    '<div class="photoTools"><b>'+(s.drafts?s.group.length+' 份':s.files.length+' 张')+' · '+rows.length+' 笔</b>'+btn('photoAll','全选')+'</div>'+
    (issues.length?'<p class="banner warn">'+e(issues.join('　'))+'</p>':'')+
    (missing?'<label>补全 '+missing+' 笔未知平台<select id="photoSource">'+opts([['','请选择'],...same(sourceList)],'')+'</select></label>':'')+
    dateFields(rows)+
    '<div id="photoRows">'+list+'</div>'+
    (s.drafts&&s.group.length===1?btn('ignore','忽略这组记录','link danger',s.group[0].uid):'')+
    '<div class="checkbottom"><div id="photoSum" role="status"></div>'+btn('photoCommit','确认导入','primary full')+'</div>')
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
function fixAlbumDate(arg){
  const [id,key]=arg.split('|'),base=by(id).value
  const direct=canApplyAndSave()
  if(!BookSchema.validDate(base+' 00:00:00'))return by(id).focus()
  for(const r of albumSession.rows){
    if(!r.needsDate||(r.baseDate||r.date.slice(0,10))!==key)continue
    const actual=new Date(Date.parse(base+'T00:00:00Z')-(r.relativeDays||0)*86400000)
    r.date=actual.toISOString().slice(0,10)+r.date.slice(10)
    r.needsDate=false
    if(r.timePrecision==='unknown')r.timePrecision='day'
  }
  if(direct){
    photoCheck()
    const rows=albumSession.rows
    if(rows.length&&[...Intake.check(book,rows).values()].every(d=>d.auto)&&rows.every(r=>r.state==='ok'&&r.checked))return savePhotos()
  }
  showPhotos()
}
function canApplyAndSave(){
  const s=albumSession
  return !s.drafts&&book.smartCapture!==false&&panel.querySelectorAll('[data-act="albumDay"]').length===1&&
    s.rows.every(r=>r.checked&&r.state==='ok'&&r.needsDate&&r.relativeDays!=null&&r.confident&&['minute','second'].includes(r.timePrecision))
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
  const direct=canApplyAndSave()
  for(const b of panel.querySelectorAll('[data-act="albumDay"]'))b.textContent=direct?'确认日期并导入':'应用日期'
  add.hidden=direct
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
    if(['source','date','funding','kind','cents','merchant'].some(k=>row[k]!==r[k]))delete row.afterBalance
    if(r.source&&platform!==r.source)row.order=''
    row.timePrecision=!by('phTime').value?'day':time.length===5?'minute':'second'
    row.reason=''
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
  if(!rows.length||rows.some(r=>r.needsDate||['exact','incomplete','conflict'].includes(r.state)))return
  const batch=uid()
  const added=rows.map(r=>{
    const item=PhotoBatch.materialize(r,batch,uid(),book)
    if(s.drafts)item.note=item.note.replace('相册识别','快捷指令')
    return item
  })
  const history={id:batch,source:s.drafts?'快捷指令':'相册截图',date:today(),n:added.length}
  const updated={...book,rows:book.rows.concat(added),history:[history,...book.history]}
  const next=Accounts.syncAfter(updated,added.map((row,i)=>({row,snapshot:rows[i].afterBalance}))).book
  const old=pending
  if(s.drafts){
    // 只移走处理完的组。部分勾选时保留原草稿，已入账的行下次由查重排除。
    const done=s.group.filter(d=>s.rows.filter(r=>r.parent===d.uid).every(r=>r.checked||r.state==='exact')).map(d=>d.uid)
    next.seen=[...(book.seen||[]),...done]
    pending=pending.filter(d=>!done.includes(d.uid))
  }
  month=months(added)[0];reset()
  const income=sum(added,'income')
  try{await save(next,'已导入 '+added.length+' 笔'+(income?' · 收入 '+cash(income):'')+'，可撤销','list',true)}
  catch(err){pending=old;throw err}
}
