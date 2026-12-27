// 手选文件、打开时导入和定时导入使用同一套记录判断规则。
;(() => {
  'use strict'
  const manual = r => !r.batch || r.via==='list' || r.via==='inbox'
  function plan(book,parsed){
    const existing=new Map(book.rows.map(r=>[r.id,r]))
    const singles=Capture.index(book.rows.filter(manual))
    const summaries=[],rows=[],fuzzy=[],conflicts=[],pairs=[],funds=new Map()
    let invalid=0,duplicates=0,skipped=0
    for(const p of parsed){
      summaries.push(p.source+' · '+p.records.length+' 笔')
      invalid+=p.invalid||0
      skipped+=p.skipped||0
      for(const r of p.records){
        const prev=existing.get(r.id)
        if(prev){
          if(prev.cents!==r.cents||prev.kind!==r.kind)conflicts.push({before:prev,after:r})
          else{
            duplicates++
            if(!prev.funding&&r.funding&&Ledger.fundings.includes(r.funding))funds.set(prev.id,r.funding)
          }
          continue
        }
        existing.set(r.id,r)
        const item=r.kind==='expense'?{...r,category:BookSchema.category(book,r.merchant,r.category)}:r
        const hit=singles.find(item)
        if(hit){fuzzy.push(item);pairs.push(hit)}
        else rows.push(item)
      }
    }
    return {rows,fuzzy,pairs,conflicts,summaries,invalid,duplicates,skipped,funds}
  }
  function apply(book,plan,incoming,keys,batch,date,mode='manual'){
    const arr=book.rows.concat(incoming.map(r=>({...r,batch})))
    const rows=plan.funds.size?arr.map(r=>r.funding||!plan.funds.has(r.id)?r:{...r,funding:plan.funds.get(r.id)}):arr
    const sources=new Set(incoming.map(r=>r.source))
    const source=sources.size===2?'两个平台':sources.has('微信')?'微信支付':'支付宝'
    const h={id:batch,source,date,n:incoming.length,mode}
    const consumed=[...new Set([...(book.consumed||[]),...keys])]
    return BookSchema.validate({...book,rows,consumed,history:incoming.length?[h,...book.history]:book.history})
  }
  // 定时运行按文件跳过异常，未写入的文件不打上已处理标记。
  function scheduled(book,parts,batch,date){
    let current=book
    const accepted=[],keys=[],report={added:0,duplicates:0,held:0,failed:0,updated:0,skipped:0,processed:0}
    const seen=new Set(book.consumed||[])
    for(const part of parts){
      if(!part.key||seen.has(part.key))continue
      if(!part.parsed){report.failed++;continue}
      const p=plan(current,[part.parsed])
      if(p.invalid||p.fuzzy.length||p.conflicts.length||!(p.rows.length+p.duplicates+p.skipped)){
        report.held++
        continue
      }
      keys.push(part.key);seen.add(part.key);accepted.push(part.parsed)
      current=apply(current,p,p.rows,[part.key],batch,date,'scheduled')
    }
    if(!keys.length)return {book,report}
    const p=plan(book,accepted)
    Object.assign(report,{processed:keys.length,added:p.rows.length,duplicates:p.duplicates,updated:p.funds.size,skipped:p.skipped})
    return {book:apply(book,p,p.rows,keys,batch,date,'scheduled'),report}
  }
  globalThis.Reconcile=Object.freeze({plan,apply,scheduled})
})()
