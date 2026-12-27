// 快照是观测值，账户余额是按指定截止时点重放流水的结果。差额只提示，不写平账流水。
;(()=>{
  'use strict'
  const common=['零钱','余额','农业银行','工商银行']
  const wallets=['零钱','余额','零钱通','余额宝']
  const custom=f=>typeof f==='string'&&/^custom:[a-z0-9-]{1,64}$/.test(f)
  const label=(f,book)=>book?.accounts?.find(a=>a.id===f)?.name||
    ({'零钱':'微信零钱','余额':'支付宝余额','零钱通':'微信零钱通','余额宝':'支付宝余额宝'})[f]||f||'未标明'
  // 银行卡绑定的支付平台不决定实际扣款账户。信用账户不计入现金余额。
  function key(f){
    const bank=Ledger.bankOf(f)
    return bank&&Ledger.cardType(f)!=='信用卡'?bank:f||''
  }
  const cashKey=f=>wallets.includes(f)||custom(f)||!!Ledger.bankOf(f)&&Ledger.cardType(f)!=='信用卡'?key(f):''
  const all=[...new Set([...common,...wallets,...Ledger.fundings.map(cashKey).filter(Boolean)])]
  const pad=n=>String(n).padStart(2,'0')
  const stamp=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')
  const reliable=s=>s.timePrecision==='estimated'?s.trustedTime===true:s.trustedTime!==false
  function valid(x,book){
    return x&&(all.includes(x.funding)||custom(x.funding)&&book?.accounts?.some(a=>a.id===x.funding))&&
      Number.isSafeInteger(x.cents)&&x.cents>=0&&x.cents<=999999999999&&
      typeof x.date==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(x.date)&&BookSchema.validDate(x.date)&&
      ['estimated','second','minute','day'].includes(x.timePrecision)&&
      (x.trustedTime===undefined||typeof x.trustedTime==='boolean')&&
      (x.anchorId===undefined||typeof x.anchorId==='string'&&x.anchorId.length>0&&x.anchorId.length<=256)&&
      (!x.photoKey||/^[a-f0-9]{64}-\d{1,4}$/.test(x.photoKey))
  }
  function validSet(rows,book){
    if(!Array.isArray(rows))return false
    const seen=new Set()
    for(const row of rows){
      if(!row)return false
      for(let x=row;x;x=x.previous){
        if(seen.has(x)||!valid(x,book)||x.funding!==row.funding)return false
        seen.add(x)
      }
    }
    return new Set(rows.map(x=>x.funding)).size===rows.length
  }
  function validSnapshots(rows,book){
    const dates=new Set(),photos=new Set(),anchors=new Set()
    return Array.isArray(rows)&&rows.every(x=>{
      if(!valid(x,book)||x.previous!==undefined||x.correction!==undefined&&x.correction!==true)return false
      const id=x.funding+'|'+x.date
      if(!x.correction&&dates.has(id)||x.photoKey&&photos.has(x.photoKey)||x.anchorId&&anchors.has(x.anchorId))return false
      dates.add(id)
      if(x.photoKey)photos.add(x.photoKey)
      if(x.anchorId)anchors.add(x.anchorId)
      return true
    })
  }
  // 原图、OCR 文本、卡号和界面临时字段都不进入快照。
  function snapshot(x){
    return {funding:cashKey(x.funding),cents:x.cents,date:x.date,timePrecision:x.timePrecision||'estimated',
      trustedTime:x.timePrecision&&x.timePrecision!=='estimated'?x.trustedTime!==false:x.trustedTime===true,
      ...(x.photoKey?{photoKey:x.photoKey}:{}),...(x.anchorId?{anchorId:x.anchorId}:{})}
  }
  function history(book){
    if(book.snapshots?.length)return book.snapshots
    const rows=[]
    for(const b of book.balances||[]){
      const chain=[]
      for(let x=b;x;x=x.previous)chain.push({...snapshot(x),...(x.previous?.date>=x.date?{correction:true}:{})})
      rows.push(...chain.reverse())
    }
    return rows
  }
  // 手动更正可以撤销。更正时间之后的旧读数留在原始历史，防止再次导图时复活。
  function timelines(snapshots){
    const groups=new Map(),replaced=new Map()
    for(const x of snapshots){
      const rows=groups.get(x.funding)||[]
      if(x.correction){
        const before=rows.filter(s=>s.date>=x.date)
        if(before.length)replaced.set(x,before.reduce((a,b)=>a.date>b.date?a:b))
        groups.set(x.funding,rows.filter(s=>s.date<x.date).concat(x))
      }else{
        rows.push(x)
        groups.set(x.funding,rows)
      }
    }
    for(const list of groups.values())list.sort((a,b)=>a.date.localeCompare(b.date))
    return {groups,replaced}
  }
  function balanceView(snapshot){
    const {correction,trustedTime,...row}=snapshot
    if(row.timePrecision==='estimated'||trustedTime===false)row.trustedTime=trustedTime===true
    return row
  }
  function rebuild(book,snapshots){
    const {groups,replaced}=timelines(snapshots)
    const previous=new Map((book.balances||[]).map(s=>[s.funding,s]))
    const balances=[]
    for(const [f,list] of groups){
      const last=list.at(-1),prior=replaced.get(last)||list.at(-2)
      const view=balanceView(last)
      if(prior)view.previous=balanceView(prior)
      // 旧版导入结果按引用判断哪些账户改变了。
      const old=previous.get(f)
      balances.push(old&&JSON.stringify(old)===JSON.stringify(view)?old:view)
    }
    return {...book,snapshots,balances}
  }
  function migrate(book){
    if(!book.balances&&!book.snapshots)return {...book}
    const snapshots=history(book).map(s=>({...snapshot(s),...(s.correction?{correction:true}:{})}))
    return rebuild(book,snapshots)
  }
  function revert(book,funding,undo){
    const rows=history(book),latest=timelines(rows).groups.get(funding)?.at(-1)
    if(!latest)return book
    return rebuild(book,rows.filter(r=>undo?r!==latest:r.funding!==funding))
  }
  function records(book,funding){
    const rows=history(book)
    const active=new Set(timelines(rows).groups.get(funding))
    return rows.map((x,index)=>({...x,index,superseded:!active.has(x)})).filter(x=>x.funding===funding)
      .sort((a,b)=>b.date.localeCompare(a.date)||b.index-a.index)
  }
  function removeSnapshot(book,index){
    const rows=history(book)
    return rows[index]?rebuild(book,rows.filter((_,i)=>i!==index)):book
  }

  const internal=r=>r.kind==='neutral'&&['transfer','recharge','withdrawal'].includes(r.type)
  const account=r=>key((r.kind==='expense'?r.fromAccount:r.toAccount)||r.funding)
  function summary(rows){
    const groups=new Map()
    for(const r of rows){
      if(r.kind==='neutral')continue
      const f=account(r)
      const g=groups.get(f)||{funding:f,income:0,expense:0,refund:0,n:0}
      g[r.kind]+=r.cents;g.n++;groups.set(f,g)
    }
    return [...groups.values()]
  }
  function precision(r){
    if(r.timePrecision==='day'||r.timePrecision==='unknown'||!r.timePrecision&&r.date.endsWith(' 00:00:00'))return 10
    if(r.timePrecision==='minute'||!r.timePrecision&&r.date.endsWith(':00'))return 16
    return 19
  }
  function compare(row,b){
    const n=Math.min(precision(row),precision(b))
    return row.date.slice(0,n).localeCompare(b.date.slice(0,n))
  }
  // 费用由独立的支出记录扣减。内部本金不算收支，按两端各自的快照时间独立重放。
  function movements(rows,until){
    const groups=new Map(),unknown=[]
    function add(f,r,kind,sign){
      if(!groups.has(f))groups.set(f,[])
      groups.get(f).push({r,kind,delta:r.cents*sign})
    }
    for(const r of rows){
      if(r.date>until)continue
      if(internal(r)){
        const from=cashKey(r.fromAccount||r.funding),to=cashKey(r.toAccount)
        if(!from||!to){unknown.push(r);continue}
        if(from===to)continue
        add(from,r,'transferOut',-1)
        add(to,r,'transferIn',1)
      }else if(r.kind!=='neutral'){
        const f=account(r)
        if(cashKey(f))add(f,r,r.kind,r.kind==='expense'?-1:1)
        else if(!f||['组合支付','储蓄卡','银行卡'].includes(f))unknown.push(r)
      }
    }
    return {groups,unknown}
  }
  function difference(previous,next,window,unknown){
    const {value:expected,uncertain,rows}=window,actual=next.cents,delta=actual-expected
    const reasons=[],seen=new Set()
    let duplicate=false,transfer=false,refund=false
    for(const {r,kind,delta:change} of rows){
      const id=[r.date.slice(0,16),kind,r.merchant||'',r.cents].join('|')
      if(seen.has(id)&&change===-delta)duplicate=true
      seen.add(id)
      if(internal(r)&&r.cents===Math.abs(delta))transfer=true
      if((kind==='refund'||delta>0&&kind==='expense')&&r.cents===Math.abs(delta))refund=true
    }
    const unmatched=unknown.filter(r=>r.date>=previous.date&&r.date<=next.date&&r.cents===Math.abs(delta))
    if(uncertain)reasons.push('交易与快照时间重叠')
    if(unmatched.length)reasons.push('同金额流水未明确账户')
    if(duplicate)reasons.push('可能重复记账')
    if(transfer||unmatched.some(internal))reasons.push('核对内部转账')
    if(refund)reasons.push('核对退款')
    if(!reliable(previous)||!reliable(next))reasons.push('快照时间待核对')
    if(!reasons.length)reasons.push(delta>0?'可能遗漏收入、转入或退款':'可能遗漏支出或转出')
    if(previous.photoKey||next.photoKey)reasons.push('核对截图识别金额')
    return {funding:next.funding,fromDate:previous.date,date:next.date,actual,expected,delta,reason:reasons.join('、'),reasons}
  }
  function report(book,now=new Date(),historical=false){
    const until=stamp(now),snapshots=history(book),eligible=snapshots.filter(x=>x.date<=until&&(!historical||reliable(x)))
    const {groups,replaced}=timelines(eligible)
    const flows=movements(book.rows,until),list=[],discrepancies=[]
    const used=new Set([...snapshots.map(s=>s.funding),...flows.groups.keys()])
    const missing=[...used].filter(f=>!groups.has(f))
    for(const [f,points] of groups){
      const last=points.at(-1),prior=replaced.get(last)||points.at(-2)
      const acct={...balanceView(last),...(prior?{previous:balanceView(prior)}:{}),
        value:last.cents,income:0,expense:0,refund:0,transferIn:0,transferOut:0,uncertain:0,estimated:!reliable(last)}
      const windows=points.slice(0,-1).map(s=>({value:s.cents,uncertain:0,rows:[]}))
      const anchors=new Map(points.map((s,i)=>[s.anchorId,i]).filter(([id])=>id))
      for(const movement of flows.groups.get(f)||[]){
        const {r,kind,delta}=movement
        const related=anchors.get(r.id)
        if(related===undefined){
          const order=compare(r,last)
          if(order>0){acct.value+=delta;acct[kind]+=r.cents;continue}
          if(order===0)acct.uncertain++
        }
        if(!windows.length)continue
        // 找到流水之后的第一份快照。交易后余额已经包含关联流水，只在前一个区间核算一次。
        let hi=related??points.length,lo=0
        if(related===undefined)while(lo<hi){
          const mid=(lo+hi)>>1
          if(points[mid].date<r.date)lo=mid+1
          else hi=mid
        }
        if(!hi||hi>=points.length)continue
        const segment=windows[hi-1]
        if(compare(r,points[hi-1])<=0||related===undefined&&compare(r,points[hi])===0){segment.uncertain++;continue}
        segment.value+=delta
        segment.rows.push(movement)
      }
      for(const [i,w] of windows.entries()){
        if(w.value!==points[i+1].cents)discrepancies.push(difference(points[i],points[i+1],w,flows.unknown))
      }
      list.push(acct)
    }
    discrepancies.sort((a,b)=>b.date.localeCompare(a.date))
    return {list,sum:list.reduce((n,r)=>n+r.value,0),unknown:flows.unknown.length,
      uncertain:list.reduce((n,r)=>n+r.uncertain,0),missing,discrepancies}
  }

  function duplicate(rows,x){
    return rows.some(s=>x.photoKey&&x.photoKey===s.photoKey||x.anchorId&&x.anchorId===s.anchorId||
      s.funding===x.funding&&s.date===x.date&&s.cents===x.cents)
  }
  // 批量补录按时间保存历史，新旧截图的选择顺序不改变当前值。
  function apply(book,items,now=new Date(),manual=false){
    const existing=history(book),records=[...existing],latest=timelines(existing).groups
    const until=stamp(now),changed=new Set()
    const counts=new Map()
    for(const r of items){
      const f=cashKey(r.funding)
      counts.set(f,(counts.get(f)||0)+1)
    }
    let repeated=0,skipped=0
    for(const entry of items){
      const item=snapshot(entry)
      const {funding:f,date}=item
      if(!valid(item,book)||date>until){skipped++;continue}
      const last=latest.get(f)?.at(-1)
      const correct=manual&&entry.pic==null&&!entry.photoKey&&!entry.hint&&!item.anchorId&&item.timePrecision==='second'&&last&&date<=last.date
      if(duplicate(records,item)&&(!correct||last.date===date&&last.cents===item.cents&&reliable(last))){repeated++;continue}
      if(!correct&&records.some(s=>s.funding===f&&s.date===date)){skipped++;continue}
      if(!manual&&(!reliable(item)&&(last||counts.get(f)>1)||entry.needsReview)){skipped++;continue}
      if(correct)item.correction=true
      records.push(item)
      if(!last||correct||date>last.date)changed.add(f)
    }
    const next=records.length>existing.length?BookSchema.validate(rebuild(book,records)):book
    const updates=(next.balances||[]).filter(x=>changed.has(x.funding))
    return {book:next,updates,duplicate:repeated,skipped,archived:records.length-existing.length-updates.length}
  }
  // auto 仅包含每个账户最新的快照，history 是可单独回填的早期读数。
  function plan(book,items,now=new Date()){
    const current=history(book),until=stamp(now)
    const groups=new Map(),auto=[],review=[],archive=[]
    let skipped=0
    const old=timelines(current).groups
    for(const row of items){
      const x=snapshot(row),f=x.funding
      if(!valid(x,book)){review.push(row);continue}
      if(duplicate(current,x)){skipped++;continue}
      if(!groups.has(f))groups.set(f,[])
      const group=groups.get(f)
      if(duplicate(group.map(snapshot),x)){skipped++;continue}
      group.push(row)
    }
    for(const [f,group] of groups){
      const last=old.get(f)?.at(-1)
      const sorted=group.sort((a,b)=>b.date.localeCompare(a.date))
      let selected=false
      for(const row of sorted){
        const x=snapshot(row)
        const conflict=sorted.some(r=>r.date===row.date&&r.cents!==row.cents)||
          current.some(r=>r.funding===f&&r.date===row.date)
        if(conflict||row.needsReview||x.date>until||book.smartCapture===false||
          !reliable(x)&&(!!last||group.length>1)){review.push(row);continue}
        if(!selected&&(!last||row.date>last.date)){
          auto.push(row)
          selected=true
        }else{
          archive.push(row)
          skipped++
        }
      }
    }
    return {auto,review,skipped,history:archive}
  }

  // 已确认流水的交易后余额与交易同一时点，锚定记录不参与二次加减。
  function syncAfter(book,items,now=new Date()){
    const candidates=[]
    for(const {row,snapshot} of items){
      if(!snapshot||!row||snapshot.funding!==cashKey(account(row))||snapshot.date>stamp(now)||snapshot.date.slice(0,16)!==row.date.slice(0,16))continue
      if(row.timePrecision==='second'&&snapshot.timePrecision==='second'&&row.date!==snapshot.date)continue
      candidates.push({...snapshot,anchorId:row.id})
    }
    const p=plan(book,candidates,now)
    return apply(book,[...p.auto,...p.history],now)
  }
  function detach(book,remove){
    const records=history(book),kept=records.filter(x=>!x.anchorId||!remove.has(x.anchorId))
    return records.length===kept.length?book:rebuild(book,kept)
  }
  function live(book,text,now=new Date()){
    const parsed=Balances.parse(text,now,true)
    if(!parsed){
      if(Balances.isAccountScreen(text))throw Error('已识别到账户页，请显示余额后再试。')
      return null
    }
    const current=history(book)
    const items=parsed.items.filter(r=>cashKey(r.funding)&&!r.needsReview)
    const single=items.filter(r=>parsed.items.filter(x=>cashKey(x.funding)===cashKey(r.funding)).length===1)
    // 快捷指令只有 OCR 文本。时间靠调用时刻估算时，重复读取同一余额不能刷新时间或重复弹窗。
    // 只要期间有流水改变了推算值，仍要用户确认此图的时点。
    const latest=timelines(current).groups
    const possible=single.filter(r=>!reliable(r)&&latest.get(cashKey(r.funding))?.at(-1)?.cents===r.cents)
    const projected=possible.length?report(book,now).list:[]
    const unchanged=possible.filter(r=>projected.some(a=>a.funding===cashKey(r.funding)&&a.value===r.cents))
    const candidates=single.filter(r=>!unchanged.includes(r))
    const check=candidates.filter(r=>!reliable(r)&&latest.has(cashKey(r.funding))&&!duplicate(current,snapshot(r)))
    const result=apply(book,candidates.filter(r=>!check.includes(r)),now)
    result.duplicate+=unchanged.length
    const preview=book.smartCapture===false
    const hint=parsed.items.find(r=>(!r.funding||r.needsReview||check.includes(r))&&r.date<=stamp(now))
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
  globalThis.Accounts=Object.freeze({common,all,key,cashKey,label,validSet,validSnapshots,migrate,revert,records,removeSnapshot,
    validHint:x=>valid({...x,funding:x?.suggested??'零钱'}),report,summary,apply,plan,syncAfter,detach,live,stamp})
})()
