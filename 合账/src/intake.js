// 共享相册、操作按钮的交易分流逻辑。自动入账的批次也允许整批撤销。
;(()=>{
  'use strict'
  const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
  const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  const readyTime=r=>!r.needsDate&&['minute','second'].includes(r.timePrecision)
  function caution(r,now){
    if(!r.source||!r.merchant||r.merchant.length<2||/未知|未识别|待补充|待确认|^(?:商家|商户|收款方|个人|交易|付款|支付|消费|完成|查看详情|付款方式|交易成功|账单|全部)$/.test(r.merchant))return '商户或平台不明确'
    if(r.needsDate)return '需要确认日期'
    if(!readyTime(r))return '交易时间不完整'
    if(r.date.slice(0,10)>day(now))return '日期晚于今天'
    if(r.kind==='income'&&r.date>Accounts.stamp(now))return '请核对收入时间'
    if(r.kind==='income')return r.confident&&Accounts.cashKey(r.funding)?'':'请核对收入和到账账户'
    if(!r.confident||r.kind!=='expense'||/退款|转账|还款|代付|冲正|充值|提现|红包|理财/.test(r.merchant))return '请确认交易类型和金额'
    return ''
  }
  // 已确认过的同一张图片再次选入时，仍能认出相对日期及后来编辑过的记录。
  function check(book,rows,now=new Date()){
    const index=Matching.index(book.rows)
    const photos=new Set(book.rows.map(r=>r.photoKey).filter(Boolean))
    const priority=r=>(r.needsDate?8:0)+(r.order?0:4)+(readyTime(r)?0:2)+(r.confident?0:1)
    const decisions=new Map()
    for(const r of rows.slice().sort((a,b)=>priority(a)-priority(b))){
      let result
      if(r.photoKey&&photos.has(r.photoKey))result={state:'duplicate',reason:'相同截图'}
      else if(r.source&&r.merchant&&r.cents>0&&BookSchema.validDate(r.date)){
        result=index.match(r)
        // 同一页里确实出现两行，缺少订单号时不能仅凭相同分钟、店名和金额丢弃第二行。
        if(result.state==='duplicate'&&(!r.order||!result.hit.order)&&
           (r.distinctLine||decisions.has(result.hit)&&result.hit.pic===r.pic)){
          result={...result,state:'possible',distinctLine:true,reason:'这页有两笔同时间、同商户的同额消费，请确认是否付了两次。'}
        }
        if(result.state!=='duplicate'){
          index.add(r)
          if(r.photoKey)photos.add(r.photoKey)
        }
      }else result={state:'new'}
      const why=result.state==='new'?caution(r,now):result.reason
      decisions.set(r,{...result,reason:why||'',auto:result.state==='new'&&!why&&book.smartCapture!==false})
    }
    return decisions
  }
  function batch(book,items,via,now=new Date()){
    if(!items.length)return book
    const id=uid()
    const added=items.map(r=>{
      const row=PhotoBatch.materialize(r,id,uid(),book)
      if(via==='快捷指令'){
        row.via='inbox'
        row.note='快捷指令 · 自动入账'
      }
      return row
    })
    const history={id,source:via,date:day(now),n:added.length}
    return BookSchema.validate({...book,rows:book.rows.concat(added),history:[history,...book.history]})
  }
  function shortcut(book,text,now=new Date()){
    const balances=Accounts.live(book,Capture.fromApp(text),now)
    if(balances)return balances
    const {draft}=Capture.recognize(text,now)
    const list=draft.type==='list'
    const raw=String(text).normalize('NFKC')
    // 即时成功页常常不含交易时间，继续尊重原有的单笔上限和用户授权。
    if(!list&&!/(?:20\d\d\s*[年./-]\s*)?\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?\s*\d{1,2}\s*:\s*\d\d/.test(raw))
      return Capture.decide(book,text,now)
    const rows=(list?draft.rows:[draft]).map(r=>({...r,...PhotoBatch.evidence(draft,r,raw)}))
    const decisions=check(book,rows,now)
    const save=[],review=[]
    let duplicate=0
    for(const r of rows){
      const d=decisions.get(r)
      if(d.state==='duplicate'){duplicate++;continue}
      let reason=d.reason
      if(book.quickLimit&&r.cents>book.quickLimit)reason='金额超过直接入账上限。'
      if(!list&&!draft.wxDetail&&(!r.order&&!r.funding)&&!draft.aliCards)reason=reason||'缺少付款凭据。'
      if(d.auto&&!reason){
        try{PhotoBatch.materialize(r,'preview',uid(),book);save.push(r);continue}
        catch{reason='核对商户或交易信息'}
      }
      review.push({...r,...(d.distinctLine?{distinctLine:true}:{}),reason:reason||'已设置为手动核对。'})
    }
    const next=batch(book,save,'快捷指令',now)
    if(!list&&!save.length&&!review.length)return {status:'duplicate'}
    let held
    if(review.length){
      held=list?{...draft,smartList:book.smartCapture!==false&&(!draft.cards||review.some(r=>!r.needsDate)),rows:review}:{...review[0]}
      held.uid='draft-'+uid()
    }
    return {status:'batch',book:next,draft:held,n:rows.length,added:save.length,
      sum:save.reduce((n,r)=>n+r.cents,0),groups:Accounts.summary(save),duplicate,pending:review.length,skipped:draft.skipped||0}
  }
  // 仅对展示层过滤。撤销整批入账后，原先被遮盖的草稿还能恢复。
  function outstanding(book,drafts){
    const seen=new Set(book.seen||[])
    const idx=Matching.index(book.rows),out=[]
    for(const d of drafts){
      if(seen.has(d.uid))continue
      const rows=(d.rows||[d]).filter(r=>{
        const v={...r,source:r.source||d.source}
        if(!v.timePrecision&&!d.rows&&!v.order)v.timePrecision='estimated'
        if(!v.date||!v.cents)return true
        if(!v.distinctLine&&idx.match(v).state==='duplicate')return false
        idx.add(v)
        return true
      })
      if(rows.length)out.push(d.rows?{...d,rows}:d)
    }
    return out
  }
  globalThis.Intake=Object.freeze({check,batch,shortcut,outstanding})
})()
