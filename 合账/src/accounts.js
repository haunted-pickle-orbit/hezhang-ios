// 余额是某个时间点的存量，收支是流水。仅用余额时间之后的已记流水推算，不累计多次截图。
;(()=>{
  'use strict'
  const common=['零钱','余额','农业银行','工商银行']
  const wallets=['零钱','余额','零钱通','余额宝']
  const label=f=>({'零钱':'微信零钱','余额':'支付宝余额','零钱通':'微信零钱通','余额宝':'支付宝余额宝'})[f]||f||'未标明'
  // 同一银行的一张储蓄卡可以通过微信和支付宝付款。信用账户不计入现金余额。
  function key(f){
    const bank=Ledger.bankOf(f)
    return bank&&Ledger.cardType(f)!=='信用卡'?bank:f||''
  }
  const cashKey=f=>wallets.includes(f)||!!Ledger.bankOf(f)&&Ledger.cardType(f)!=='信用卡'?key(f):''
  const all=[...new Set([...common,...wallets,...Ledger.fundings.map(cashKey).filter(Boolean)])]
  const pad=n=>String(n).padStart(2,'0')
  const stamp=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')
  function valid(x){
    return x&&all.includes(x.funding)&&Number.isSafeInteger(x.cents)&&x.cents>=0&&x.cents<=999999999999&&
      typeof x.date==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(x.date)&&BookSchema.validDate(x.date)&&
      ['estimated','second','minute','day'].includes(x.timePrecision)&&
      (x.anchorId===undefined||typeof x.anchorId==='string'&&x.anchorId.length>0&&x.anchorId.length<=256)&&
      (!x.photoKey||/^[a-f0-9]{64}-\d{1,4}$/.test(x.photoKey))
  }
  function validSet(rows){
    return Array.isArray(rows)&&rows.every(x=>valid(x)&&(!x.previous||valid(x.previous)&&x.previous.funding===x.funding))&&
      new Set(rows.map(x=>x.funding)).size===rows.length
  }
  function summary(rows){
    const groups=new Map()
    for(const r of rows){
      if(r.kind==='neutral')continue
      const f=key(r.funding)
      const g=groups.get(f)||{funding:f,income:0,expense:0,refund:0,n:0}
      g[r.kind]+=r.cents;g.n++;groups.set(f,g)
    }
    return [...groups.values()]
  }
  function report(book,now=new Date()){
    const until=stamp(now),map=new Map()
    for(const b of book.balances||[])map.set(b.funding,{...b,value:b.cents,income:0,expense:0,refund:0,uncertain:0})
    let unknown=0
    for(const r of book.rows){
      if(r.kind==='neutral'||r.date>until)continue
      const f=cashKey(r.funding)
      if(!f){
        if(!r.funding||['组合支付','储蓄卡','银行卡'].includes(r.funding))unknown++
        continue
      }
      const acct=map.get(f)
      if(!acct||acct.anchorId&&acct.anchorId===r.id)continue
      const dayOnly=r.timePrecision==='day'||r.timePrecision==='unknown'||!r.timePrecision&&r.date.endsWith(' 00:00:00')
      const precision=dayOnly||acct.timePrecision==='day'?10:r.timePrecision==='minute'||acct.timePrecision==='minute'||
        !r.timePrecision&&r.date.endsWith(':00')?16:19
      const a=acct.date.slice(0,precision),t=r.date.slice(0,precision)
      if(t===a){acct.uncertain++;continue}
      if(t<a)continue
      acct[r.kind]+=r.cents
      acct.value+=r.kind==='expense'?-r.cents:r.cents
    }
    const list=[...map.values()]
    const sum=list.reduce((n,r)=>n+r.value,0)
    return {list,sum,unknown,uncertain:list.reduce((n,r)=>n+r.uncertain,0)}
  }
  // 一次保存同一账户最多一个余额，较早或重复的快照不能覆盖新值。手动校准可明确替换旧记录。
  function apply(book,items,now=new Date(),manual=false){
    const values=new Map((book.balances||[]).map(x=>[x.funding,x]))
    const seen=new Set(),updates=[]
    let duplicate=0,skipped=0
    for(const entry of items){
      const {cents,date,timePrecision='estimated',photoKey}=entry,funding=cashKey(entry.funding)
      const item={funding,cents,date,timePrecision,...(photoKey?{photoKey}:{}),...(entry.anchorId?{anchorId:entry.anchorId}:{})}
      if(!valid(item)||date>stamp(now)||seen.has(funding)){skipped++;continue}
      seen.add(funding)
      const old=values.get(funding)
      if(old){
        if(!manual&&photoKey&&[old.photoKey,old.previous?.photoKey].includes(photoKey)||
           old.date===date&&old.cents===cents){duplicate++;continue}
        if(!manual&&old.date>=date){skipped++;continue}
        const {previous,...prev}=old
        item.previous=prev
      }
      values.set(funding,item)
      updates.push(item)
    }
    const next=updates.length?BookSchema.validate({...book,balances:[...values.values()]}):book
    return {book:next,updates,duplicate,skipped}
  }
  // 一次多选只用每个账户最新的一张。相同时间、不同金额需要选一张，不能按文件顺序猜。
  function plan(book,items,now=new Date()){
    const groups=new Map(),auto=[],review=[]
    let skipped=0
    const old=new Map((book.balances||[]).map(r=>[r.funding,r]))
    for(const row of items){
      const f=cashKey(row.funding),b=old.get(f)
      if(!f){review.push(row);continue}
      if(b&&(row.date<b.date||row.date===b.date&&row.cents===b.cents||
        row.photoKey&&[b.photoKey,b.previous?.photoKey].includes(row.photoKey))){skipped++;continue}
      if(!groups.has(f))groups.set(f,[])
      groups.get(f).push(row)
    }
    for(const [f,group] of groups){
      const sorted=group.sort((a,b)=>b.date.localeCompare(a.date))
      const first=sorted[0],last=old.get(f)
      const top=sorted.filter(r=>r.date===first.date)
      const conflict=new Set(top.map(r=>r.cents)).size>1
      const unclear=!!first.needsReview||first.date>stamp(now)||first.date===last?.date||
        first.timePrecision==='estimated'&&(!first.trustedTime&&(!!last||group.length>1))
      if(conflict||unclear||book.smartCapture===false)review.push(...sorted)
      else{auto.push(first);skipped+=sorted.length-1}
    }
    return {auto,review,skipped}
  }

  // 仅把已经入账、账户一致的流水所附交易后余额作为新起点，防止二次扣款。
  function syncAfter(book,items,now=new Date()){
    const candidates=[]
    for(const {row,snapshot} of items){
      if(!snapshot||!row||snapshot.funding!==cashKey(row.funding)||snapshot.date>stamp(now)||snapshot.date.slice(0,16)!==row.date.slice(0,16))continue
      if(row.timePrecision==='second'&&snapshot.timePrecision==='second'&&row.date!==snapshot.date)continue
      candidates.push({...snapshot,anchorId:row.id})
    }
    return apply(book,plan(book,candidates,now).auto,now)
  }
  function detach(book,remove){
    if(!book.balances?.some(r=>remove.has(r.anchorId)||remove.has(r.previous?.anchorId)))return book
    const balances=book.balances.flatMap(r=>{
      const {previous,...current}=r
      const keep=previous&&!remove.has(previous.anchorId)
      if(remove.has(current.anchorId))return keep?[previous]:[]
      return [keep?r:current]
    })
    return {...book,balances}
  }
  function live(book,text,now=new Date()){
    const parsed=Balances.parse(text,now,true)
    if(!parsed){
      if(Balances.isAccountScreen(text))throw Error('已识别到账户页，请显示余额后再试。')
      return null
    }
    const items=parsed.items.filter(r=>cashKey(r.funding)&&!r.needsReview)
    const single=items.filter(r=>parsed.items.filter(x=>cashKey(x.funding)===cashKey(r.funding)).length===1)
    const result=apply(book,single,now)
    const preview=book.smartCapture===false
    const hint=parsed.items.find(r=>(!r.funding||r.needsReview)&&r.date<=stamp(now))
    if(hint){
      const {date,cents,timePrecision}=hint
      const suggested=cashKey(hint.funding)
      const pending=book.balanceHints||[]
      const same=pending.some(r=>(r.suggested||'')===suggested&&r.cents===cents&&(r.date===date||timePrecision==='estimated'&&r.date.slice(0,16)===date.slice(0,16)))
      const base=preview?book:result.book
      const next=same?base:BookSchema.validate({...base,balanceHints:[...pending,{date,cents,timePrecision,...(suggested?{suggested}:{})}]})
      return {status:'balanceHint',book:next,cents,suggested,duplicate:same,updates:preview?[]:result.updates}
    }
    result.skipped+=(parsed.skipped||0)+parsed.items.length-single.length
    return {...result,status:'balances',preview,report:report(result.book,now),book:preview?book:result.book}
  }
  globalThis.Accounts=Object.freeze({common,all,key,cashKey,label,validSet,validHint:x=>valid({...x,funding:x?.suggested??'零钱'}),report,summary,apply,plan,syncAfter,detach,live,stamp})
})()
