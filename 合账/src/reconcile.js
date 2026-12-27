// 手选微信和支付宝对账文件。先核对差异，再写入用户确认的交易。
;(() => {
  'use strict'
  function plan(book,parsed){
    const existing=new Map(book.rows.map(r=>[r.id,r]))
    const index=Matching.index(book.rows),unlinked=Matching.index(),matched=new Set()
    const migrated=book.modelVersion>=2 && !!globalThis.Finance
    const enhancements=new Map()
    const summaries=[],rows=[],fuzzy=[],conflicts=[],pairs=[],funds=new Map()
    let invalid=0,duplicates=0,skipped=0
    function merge(hit,item){
      duplicates++
      const prev=enhancements.get(hit.id)||hit
      existing.set(item.id,hit)
      const better=Matching.enrich(prev,item)
      if(!better)return
      // 旧截图只有分钟和商户。补上首个单号后，另一笔同分钟付款仍应留作核对。
      if(!matched.has(hit.id)&&!prev.orderHash&&!prev.order&&!/^(wx|ali|bank):[thfr]:/.test(prev.id)){
        unlinked.add(prev)
        matched.add(hit.id)
      }
      if(better.funding!==prev.funding)funds.set(hit.id,better.funding)
      enhancements.set(hit.id,better)
      index.replace(prev,better)
    }
    for(const p of parsed){
      summaries.push(p.source+' · '+p.records.length+' 笔')
      invalid+=p.invalid||0
      skipped+=p.skipped||0
      for(const raw of p.records){
        const r=migrated?Finance.scrub(Finance.record(raw,raw,'对账文件')):raw
        const item=r.kind==='expense'?{...r,category:BookSchema.category(book,r.merchant,r.category)}:r
        const prev=existing.get(item.id)
        const {hit,state}=index.match(item)
        // 兼容尚未迁移的原始订单，旧版会保留已填的付款方式。
        if(prev&&(prev.cents!==r.cents||prev.kind!==r.kind)||state==='conflict'&&(migrated||!prev)){
          conflicts.push({before:prev||hit,after:r})
          continue
        }
        if(prev||state==='duplicate'){
          merge(prev||hit,item)
          continue
        }
        existing.set(item.id,item)
        const possible=hit||unlinked.match(item).hit
        if(possible){fuzzy.push(item);pairs.push(possible)}
        else {rows.push(item);index.add(item)}
      }
    }
    return {rows,fuzzy,pairs,conflicts,summaries,invalid,duplicates,skipped,funds,enhancements}
  }
  function apply(book,plan,incoming,batch,date){
    const updated=r=>plan.enhancements.get(r.id)||r
    const added=incoming.map(r=>({...updated(r),...(r.status==='unknown'?{status:'confirmed'}:{}),batch}))
    const fees=added.filter(r=>r.feeCents&&globalThis.Finance?.isMove(r)).map(r=>Finance.fee(r,r.feeCents))
    const rows=book.rows.map(updated).concat(added,fees)
    const sources=new Set(incoming.map(r=>r.source))
    const source=sources.size===2?'两个平台':sources.has('微信')?'微信支付':'支付宝'
    const h={id:batch,source,date,n:added.length+fees.length,mode:'manual'}
    return BookSchema.validate({...book,rows,history:incoming.length?[h,...book.history]:book.history})
  }
  globalThis.Reconcile=Object.freeze({plan,apply})
})()
