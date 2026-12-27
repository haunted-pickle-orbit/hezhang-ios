// 手选微信和支付宝对账文件。先核对差异，再写入用户确认的交易。
;(() => {
  'use strict'
  const manual = r => !r.batch || r.via==='list' || r.via==='inbox'
  function plan(book,parsed){
    const existing=new Map(book.rows.map(r=>[r.id,r]))
    const singles=Capture.index(book.rows.filter(manual)),matched=new Set()
    const summaries=[],rows=[],fuzzy=[],conflicts=[],pairs=[],funds=new Map()
    let invalid=0,duplicates=0,skipped=0
    for(const p of parsed){
      summaries.push(p.source+' · '+p.records.length+' 笔')
      invalid+=p.invalid||0
      skipped+=p.skipped||0
      for(const r of p.records){
        const prev=existing.get(r.id)
        if(prev){
          if(prev.source!==r.source||prev.cents!==r.cents||prev.kind!==r.kind)conflicts.push({before:prev,after:r})
          else{
            duplicates++
            matched.add(prev.id)
            const funding=Ledger.fundingUpgrade(funds.get(prev.id)||prev.funding,r.funding)
            if(funding)funds.set(prev.id,funding)
          }
          continue
        }
        existing.set(r.id,r)
        const item=r.kind==='expense'?{...r,category:BookSchema.category(book,r.merchant,r.category)}:r
        const {hit,state}=singles.match(item)
        if(state==='duplicate'&&!matched.has(hit.id)){
          matched.add(hit.id)
          duplicates++
          const funding=Ledger.fundingUpgrade(funds.get(hit.id)||hit.funding,item.funding)
          if(funding)funds.set(hit.id,funding)
        }
        else if(hit){fuzzy.push(item);pairs.push(hit)}
        else rows.push(item)
      }
    }
    return {rows,fuzzy,pairs,conflicts,summaries,invalid,duplicates,skipped,funds}
  }
  function apply(book,plan,incoming,batch,date){
    const arr=book.rows.concat(incoming.map(r=>({...r,batch})))
    const rows=plan.funds.size?arr.map(r=>{
      const funding=plan.funds.has(r.id)&&Ledger.fundingUpgrade(r.funding,plan.funds.get(r.id))
      return funding?{...r,funding}:r
    }):arr
    const sources=new Set(incoming.map(r=>r.source))
    const source=sources.size===2?'两个平台':sources.has('微信')?'微信支付':'支付宝'
    const h={id:batch,source,date,n:incoming.length,mode:'manual'}
    return BookSchema.validate({...book,rows,history:incoming.length?[h,...book.history]:book.history})
  }
  globalThis.Reconcile=Object.freeze({plan,apply})
})()
