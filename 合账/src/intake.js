// 共享相册、操作按钮的交易分流逻辑。自动入账的批次也允许整批撤销。
;(()=>{
  'use strict'
  const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
  const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  const readyTime=r=>!r.needsDate&&['minute','second'].includes(r.timePrecision)
  function caution(r,now){
    if(r.ocrConfidence!=null&&r.ocrConfidence<0.70)return '金额或账户的文字识别把握不足'
    if(r.status&&!['success','confirmed'].includes(r.status))return '交易状态未确认'
    if(r.refundConflict)return '已退金额与原消费金额冲突'
    if(Finance.missing(r))return Finance.missing(r)
    if(!r.source||!r.merchant||r.merchant.length<2||/未知|未识别|待补充|待确认|^(?:商家|商户|收款方|个人|交易|付款|支付|消费|完成|查看详情|付款方式|交易成功|账单|全部)$/.test(r.merchant))return '商户或平台不明确'
    if(r.needsDate)return '需要确认日期'
    if(!readyTime(r))return '交易时间不完整'
    if(r.date.slice(0,10)>day(now))return '日期晚于今天'
    if(r.date>Accounts.stamp(now))return '交易时间晚于现在'
    if(r.kind==='neutral'&&!Finance.isMove(r)&&r.fileId&&r.confident)return ''
    if(Finance.isMove(r))return r.confident?'':r.reason||'请核对转账状态、金额和手续费'
    if(r.kind==='refund')return r.confident&&(r.refundOf||r.refundHash||r.refundSuccess)?'':'退款状态或原交易不明确'
    if(r.kind==='income')return r.confident&&Accounts.cashKey(r.funding)?'':'请核对收入和到账账户'
    if(!r.confident||r.kind!=='expense'||Ledger.giftTransaction(r.merchant)||/退款|转账|还款|代付|冲正|充值|提现|理财/.test(r.merchant))return '请确认交易类型和金额'
    return ''
  }
  // 已确认过的同一张图片再次选入时，仍能认出相对日期及后来编辑过的记录。
  function check(book,rows,now=new Date(),snapshots=[]){
    Finance.resolve(book,rows,snapshots)
    const originals=new Map(),current=new Map()
    const index=Matching.index(book.rows)
    const photos=new Set(book.rows.flatMap(r=>[r.photoKey,...(r.photoKeys||[])]).filter(Boolean))
    const priority=r=>(caution(r,now)?16:0)+(r.needsDate?8:0)+(r.order||r.orderHash?0:4)+(readyTime(r)?0:2)+(r.confident?0:1)
    const decisions=new Map(),matched=new Map()
    const fees=new Map(book.rows.filter(r=>r.feeOf).map(r=>[r.feeOf,r.cents]))
    for(const r of rows.slice().sort((a,b)=>priority(a)-priority(b))){
      let result
      if(r.photoKey&&photos.has(r.photoKey))result={state:'duplicate',reason:'相同截图'}
      else if(r.source&&(r.merchant||r.order||r.orderHash)&&r.cents>0&&BookSchema.validDate(r.date)){
        result=index.match(r)
        // 两条独立的记录不能共用同一个匹配结果，重叠截图中的同一行除外。
        if(result.state==='duplicate'){
          const hit=originals.get(result.hit)||result.hit
          result.hit=hit
          const first=matched.get(hit)?.get(r.source)||(decisions.has(hit)&&hit.source===r.source&&hit.pic===r.pic?hit:null)
          const sameOrder=first&&r.source===first.source&&Finance.orderHash(r)&&Finance.orderHash(r)===Finance.orderHash(first)
          const fee=fees.get(hit.id)||current.get(hit)?.feeCents||hit.feeCents
          if(Finance.isMove(r)&&r.feeCents&&fee&&fee!==r.feeCents){
            result={...result,state:'conflict',reason:'同一笔转账的手续费金额不同，请对照原凭证'}
          }else if(r.distinctLine||first&&!sameOrder&&(first.pic===r.pic||Finance.orderHash(first)&&Finance.orderHash(r))){
            result={...result,state:'possible',distinctLine:true,reason:'有多笔记录同时匹配这笔账，请确认是否发生了多次。'}
          }else{
            if(!matched.has(hit))matched.set(hit,new Map())
            matched.get(hit).set(r.source,r)
            const before=current.get(hit)||hit
            const improved=Matching.enrich(before,r)
            if(improved){
              current.set(hit,improved);originals.set(improved,hit)
              index.replace(before,improved)
            }
          }
        }
        if(result.state!=='duplicate'){
          index.add(r)
          if(r.photoKey)photos.add(r.photoKey)
        }
      }else result={state:'new'}
      const why=result.state==='new'?caution(r,now):result.reason
      decisions.set(r,{...result,reason:why||'',auto:result.state==='new'&&!why&&book.smartCapture!==false})
    }
    // 同一批中可能包含多次退款，分别看都没有超额，合计却超过了原消费。
    const refunds=new Map()
    for(const r of rows)if(r.kind==='refund'&&decisions.get(r).auto&&(r.refundOf||r.originalHash)){
      const key=r.refundOf||r.originalHash
      if(!refunds.has(key))refunds.set(key,[])
      refunds.get(key).push(r)
    }
    for(const group of refunds.values())if(group.length>1){
      const first=group[0]
      const paid=first.refundOf?book.rows.find(x=>x.id===first.refundOf):
        rows.find(x=>x.kind==='expense'&&Finance.orderHash(x)===first.originalHash&&decisions.get(x).auto)
      const old=paid?.id?book.rows.filter(x=>x.refundOf===paid.id).reduce((n,x)=>n+x.cents,0):0
      if(paid&&group.reduce((n,x)=>n+x.cents,old)>paid.cents)
        for(const r of group)Object.assign(decisions.get(r),{auto:false,reason:'本批退款合计超过原消费金额'})
    }
    decisions.enriched=current
    return decisions
  }
  function batch(book,items,via,now=new Date(),decisions){
    if(!items.length)return book
    const id=uid()
    const added=items.map(r=>{
      const merged=decisions?.enriched?.get(r)||r
      const row=PhotoBatch.materialize(merged,id,uid(),book)
      row.dataSource=merged.dataSource||via
      for(const k of ['channels','orderHashes','photoKeys'])if(merged[k])row[k]=merged[k]
      if(merged.fileId){row.id=merged.fileId;row.via='file';row.note=merged.note||''}
      if(merged.category)row.category=row.kind==='expense'?BookSchema.category(book,row.merchant,merged.category):merged.category
      if(via==='快捷指令'){
        row.via='inbox'
        row.note='快捷指令 · 自动入账'
      }
      return row
    })
    const combined={...book,rows:book.rows.concat(added)}
    for(const r of added)if(r.kind==='refund')Finance.refundLink(combined,r)
    const fees=added.flatMap((x,i)=>{
      const cents=(decisions?.enriched?.get(items[i])||items[i]).feeCents
      return Finance.isMove(x)&&cents?[Finance.fee(x,cents)]:[]
    })
    const history={id,source:via,date:day(now),n:added.length+fees.length}
    const updated=BookSchema.validate({...book,rows:book.rows.concat(added,fees),history:[history,...book.history]})
    const linked=added.map((row,i)=>({row,snapshot:items[i].afterBalance}))
    if(decisions){
      const saved=new Map(items.map((r,i)=>[r,added[i]]))
      for(const [r,d] of decisions){
        if(d.state==='duplicate'&&r.confident&&r.afterBalance&&saved.has(d.hit))
          linked.push({row:saved.get(d.hit),snapshot:r.afterBalance})
      }
    }
    return Accounts.syncAfter(updated,linked,now).book
  }
  // 后到的银行通知可以补上余额。只在确切匹配同一账户、同一时刻和已有流水时使用。
  function syncDuplicates(book,decisions,now=new Date()){
    if(book.smartCapture===false)return book
    const updates=[]
    const supplements=new Map()
    if(decisions.enriched?.size){
      const rows=book.rows.map(r=>decisions.enriched.get(r)||r)
      if(rows.some((r,i)=>book.rows[i]!==r))book=BookSchema.validate({...book,rows})
    }
    for(const [r,d] of decisions){
      if(d.state!=='duplicate'||!r.confident||!d.hit)continue
      const hit=decisions.enriched?.get(d.hit)||d.hit
      if(r.feeCents&&Finance.isMove(hit)&&hit.id&&book.rows.includes(hit)&&!book.rows.some(x=>x.feeOf===hit.id))
        supplements.set(hit.id,Finance.fee(hit,r.feeCents))
      if(!r.afterBalance)continue
      if(!hit.id||hit.cents!==r.cents||hit.kind!==r.kind)continue
      updates.push({row:hit,snapshot:r.afterBalance})
    }
    if(supplements.size){
      const rows=book.rows.concat([...supplements.values()])
      const batches=new Set([...supplements.values()].map(x=>x.batch))
      book=BookSchema.validate({...book,rows,history:book.history.map(h=>batches.has(h.id)?{...h,n:rows.filter(r=>r.batch===h.id).length}:h)})
    }
    return updates.length?Accounts.syncAfter(book,updates,now).book:book
  }
  function shortcut(book,text,now=new Date()){
    const sourceText=Capture.fromApp(text)
    const balances=Accounts.live(book,sourceText,now)
    if(balances)return balances
    let raw=Ledger.cleanPromos(sourceText).normalize('NFKC')
    // 只替换交易时间字段或独占一行的相对时间，避免把状态栏的时钟当作付款时间。
    const timed=raw.replace(/^([ \t]*(?:(?:交易|支付|付款|收款|到账|入账|退款)时间[ \t:]*?)?)(今天|昨天|前天)[ \t]*(上午|下午|中午|晚上)?[ \t]*(\d{1,2})(:\d\d(?::\d\d)?)[ \t]*$/gm,
      (all,label,relative,period,h,ms)=>{
        if(+h>23||period&&(+h>12||+h===0))return all
        const d=new Date(now)
        d.setDate(d.getDate()-['今天','昨天','前天'].indexOf(relative))
        const hour=period?(+h%12+(period==='上午'?0:12)):+h
        return label+day(d)+' '+String(hour).padStart(2,'0')+ms
      })
    let {draft}=Capture.recognize(text,now)
    if(draft.type!=='list'&&raw!==timed){
      raw=timed
      draft=Capture.recognize(raw,now).draft
    }
    const list=draft.type==='list'
    // 即时成功页常常不含交易时间，单独判断即时付款凭据与附近的重复项。
    if(!list&&!Finance.isMove(draft)&&!/(?:20\d\d\s*[年./-]\s*)?\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?\s*\d{1,2}\s*:\s*\d\d/.test(raw))
      return Capture.decide(book,text,now)
    const rows=(list?draft.rows:[draft]).map(r=>({...r,...PhotoBatch.evidence(draft,r,raw)}))
    if(rows.length===1&&!draft.skipped){
      const snapshot=AfterBalance.parse(raw,rows[0])
      if(snapshot)rows[0].afterBalance=snapshot
    }
    const decisions=check(book,rows,now)
    const save=[],review=[]
    let duplicate=0
    for(const r of rows){
      const d=decisions.get(r)
      if(d.state==='duplicate'){duplicate++;continue}
      let reason=d.reason
      if(d.auto&&!reason){
        try{PhotoBatch.materialize(r,'preview',uid(),book);save.push(r);continue}
        catch{reason='核对商户或交易信息'}
      }
      review.push({...r,...(d.distinctLine?{distinctLine:true}:{}),reason:reason||'已设置为手动核对。'})
    }
    const next=syncDuplicates(batch(book,save,'快捷指令',now,decisions),decisions,now)
    if(!list&&!save.length&&!review.length)return {status:'duplicate',book:next,duplicate}
    let held
    if(review.length){
      held=list?{...draft,smartList:book.smartCapture!==false&&(!draft.cards||review.some(r=>!r.needsDate)),rows:review}:{...review[0]}
      held.uid='draft-'+uid()
      if(list)held.smartList=true
    }
    return {status:'batch',book:next,draft:held,n:rows.length,added:save.length,
      sum:save.reduce((n,r)=>n+r.cents,0),expense:save.reduce((n,r)=>n+(r.kind==='expense'?r.cents:r.feeCents||0),0),groups:Accounts.summary(save),duplicate,pending:review.length,skipped:draft.skipped||0}
  }
  // 仅对展示层过滤。撤销整批入账后，原先被遮盖的草稿还能恢复。
  function outstanding(book,drafts){
    const seen=new Set(book.seen||[])
    const idx=Matching.index(book.rows),out=[]
    const savedPhotos=new Set(book.rows.flatMap(r=>[r.photoKey,...(r.photoKeys||[])]).filter(Boolean))
    for(const d of [...(book.reviewQueue||[]),...drafts]){
      if(seen.has(d.uid))continue
      const candidates=(d.rows||[d]).map(r=>({...r}))
      Finance.resolve(book,candidates)
      const rows=candidates.filter(r=>{
        if(r.photoKey&&savedPhotos.has(r.photoKey))return false
        const v={...r,source:r.source||d.source}
        if(!v.timePrecision&&!d.rows&&!v.order)v.timePrecision='estimated'
        if(!v.date||!v.cents)return true
        if(!v.distinctLine&&idx.match(v).state==='duplicate')return false
        idx.add(v)
        return true
      })
      if(rows.length)out.push(d.rows?{...d,rows}:rows[0])
    }
    return out
  }
  globalThis.Intake=Object.freeze({check,batch,shortcut,outstanding,syncDuplicates})
})()
