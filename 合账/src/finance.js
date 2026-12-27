// 资金账户是本机账本的实体。支付渠道只描述交易发生在哪里，不参与推导扣款账户。
;(()=>{
  'use strict'
  const defaults=['零钱','余额','农业银行','工商银行','零钱通','余额宝']
  const moves=['transfer','recharge','withdrawal']
  const isMove=r=>moves.includes(r.type)
  const channels=['微信','支付宝','银行']
  const digest=s=>Matching.fingerprint(String(s))
  const custom=id=>typeof id==='string'&&/^custom:[a-z0-9-]{1,64}$/.test(id)
  const known=(book,id)=>custom(id)?book.accounts?.some(x=>x.id===id):Accounts.all.includes(id)
  const keys=book=>[...new Set([...defaults,...(book.accounts||[]).map(a=>a.id),...Accounts.all])]
  const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
  function validAccounts(items){
    return Array.isArray(items)&&items.every(a=>a&&(custom(a.id)||Accounts.all.includes(a.id))&&
      typeof a.name==='string'&&a.name.trim()&&a.name.length<=36&&(!a.tailHash||validHash(a.tailHash)))&&
      new Set(items.map(a=>a.id)).size===items.length
  }
  function configure(book,id,name,tail){
    const raw=String(tail||'').trim()
    if(raw&&!/^\d{4}$/.test(raw))throw Error('只需输入四位尾号。')
    if(!custom(id)&&!Accounts.all.includes(id))throw Error('账户无效。')
    name=custom(id)?String(name||'').trim():Accounts.label(id)
    if(!name||name.length>24||/\d{4}|[<>\n]/.test(name))throw Error('请填写简短的账户名，不要包含卡号。')
    const accounts=(book.accounts||[]).filter(a=>a.id!==id)
    const tailHash=raw?digest('card:'+raw):''
    if(custom(id)&&(Ledger.fundingOf(name)||accounts.some(a=>a.name===name)))throw Error('该账户已经存在。')
    if(tailHash&&accounts.some(a=>a.tailHash===tailHash))throw Error('有多个同尾号账户，不能仅按尾号匹配。')
    return BookSchema.validate({...book,accounts:[...accounts,{id,name,...(tailHash?{tailHash}:{})}]})
  }
  const types=['expense','income','refund','neutral',...moves]
  function validRow(r,book){
    return (!r.type||types.includes(r.type)&&(isMove(r)?r.kind==='neutral':r.kind===r.type))&&
      (!r.timePrecision||['second','minute','day','estimated','unknown'].includes(r.timePrecision))&&
      (!r.status||['success','confirmed','unknown'].includes(r.status))&&
      (!r.orderHash||validHash(r.orderHash))&&(!r.originalHash||validHash(r.originalHash))&&
      (!r.orderHashes||Array.isArray(r.orderHashes)&&r.orderHashes.every(x=>x&&channels.includes(x.source)&&validHash(x.hash)))&&
      (!r.channels||Array.isArray(r.channels)&&r.channels.every(x=>channels.includes(x)))&&
      (!r.photoKeys||Array.isArray(r.photoKeys)&&r.photoKeys.every(x=>typeof x==='string'&&/^[a-f0-9]{64}-\d{1,4}$/.test(x)))&&
      (!r.product||typeof r.product==='string')&&
      (r.confidence==null||Number.isFinite(r.confidence)&&r.confidence>=0&&r.confidence<=1)&&
      [r.fromAccount,r.toAccount].every(f=>!f||known(book,f))&&
      (!isMove(r)||!r.fromAccount||!r.toAccount||r.fromAccount!==r.toAccount)
  }
  function orderHash(r){
    if(r.orderHash)return r.orderHash
    if(r.order&&/^[a-zA-Z0-9_-]{1,64}$/.test(r.order))return digest(r.order)
    const m=/^(?:wx|ali|bank):t:(.+)$/.exec(r.id||'')
    if(m)try{const id=decodeURIComponent(m[1]);if(!/[*…•]|\.{3,}/.test(id))return digest(id)}catch{}
    return ''
  }
  function scrub(r){
    const row={...r}
    const hash=orderHash(r)
    if(hash)row.orderHash=hash
    if(hash&&/^(wx|ali|bank):t:/.test(r.id))row.id=r.id.split(':')[0]+':h:'+hash
    if(!hash&&/^(wx|ali|bank):t:/.test(r.id))row.id='legacy:'+digest(r.id)
    // 表格内的同秒同额退款可分次发生，保留行序号。
    const file=/^((?:wx|ali|bank):[rf]:)(.+)(:\d+)$/.exec(r.id||'')
    if(file&&!validHash(file[2])){
      if(file[1].endsWith(':r:'))try{
        const original=JSON.parse(decodeURIComponent(file[2]))[0]
        if(original)row.originalHash=digest(original)
      }catch{}
      row.id=file[1]+digest(file[2])+file[3]
    }
    delete row.order
    return row
  }
  function secureDraft(d){
    const row=scrub(d)
    if(d.rows)row.rows=d.rows.map(scrub)
    return row
  }
  function fields(r){
    if(isMove(r))return {type:r.type,kind:'neutral',fromAccount:r.fromAccount||'',toAccount:r.toAccount||'',funding:r.fromAccount||''}
    const acct=Accounts.cashKey(r.funding)
    return {type:r.kind,kind:r.kind,fromAccount:r.kind==='expense'?acct:'',toAccount:['refund','income'].includes(r.kind)?acct:''}
  }
  function record(r,input=r,via=''){
    const timePrecision=input.timePrecision||r.timePrecision||(r.date.endsWith(' 00:00:00')?'day':
      ['quick','inbox'].includes(r.via)?'estimated':r.date.endsWith(':00')?'minute':'second')
    const dataSource=via||input.dataSource||r.dataSource||({quick:'快捷指令',inbox:'快捷指令',list:'截图'}[r.via]||(r.batch?'对账文件':'手动'))
    const extra={}
    for(const k of ['originalHash','refundHash','refundOf','tailHash','orderHash','ocrConfidence','fundingEvidence','photoKey','feeOf'])
      if(input[k])extra[k]=input[k]
    const raw=input.funding??r.funding??(r.kind==='expense'?input.fromAccount:input.toAccount)??''
    const funding=Ledger.fundings.includes(raw)||custom(raw)?raw:''
    const flow=fields({...r,...input,funding,kind:r.kind})
    const confidence=input.confidence??input.ocrConfidence??r.confidence??(input.confident?0.95:null)
    const hash=orderHash(input)||orderHash(r)
    const product=String(input.product??r.product??'').slice(0,120)
    const channels=[...new Set([...(r.channels||[]),r.source,...(input.channels||[])])]
    return {...r,...extra,funding,...flow,product,orderHash:hash,timePrecision,confidence,
      status:input.status||r.status||(input.confident?'success':'confirmed'),dataSource,channels}
  }
  function migrate(input){
    const raw=BookSchema.validate(input)
    const aliases=new Map()
    const rows=raw.rows.map(r=>{
      const item=scrub(record(r))
      if(item.id!==r.id)aliases.set(r.id,item.id)
      return item
    })
    const convert=b=>({...b,...(b.anchorId?{anchorId:aliases.get(b.anchorId)||b.anchorId}:{}),...(b.previous?{previous:convert(b.previous)}:{})})
    const accounts=(raw.accounts||[]).slice()
    for(const id of defaults)if(!accounts.some(a=>a.id===id))accounts.push({id,name:Accounts.label(id)})
    for(const r of rows)for(const k of ['refundOf','feeOf'])if(aliases.has(r[k]))r[k]=aliases.get(r[k])
    let book={...raw,modelVersion:2,accounts,rows}
    if(aliases.size)for(const k of ['balances','snapshots'])if(book[k])book[k]=book[k].map(convert)
    if(book.reviewQueue){
      const seen=new Set(book.seen||[])
      book.reviewQueue=book.reviewQueue.filter(d=>!seen.has(d.uid)).map(secureDraft)
    }
    return BookSchema.validate(Accounts.migrate(book))
  }
  // 仅解析明确属于用户的字段。不在页面全文中搜索银行，更不使用商户、收单行或支付渠道作推断。
  function evidence(text,r){
    const s=text.normalize('NFKC').replace(/\r/g,'').trim()
    const out={}
    const product=s.match(/^(?:商品说明|商品名称|商品|产品名称)[ :\t]*\n?([^\n]{1,120})$/m)?.[1]?.trim()
    if(product&&!/(?:银行|卡号|尾号|商户全称|收单机构|订单号|\d{4,})/.test(product))out.product=product
    const field=r.kind==='expense'?/^(?:支付方式|付款方式|扣款方式|扣款账户|付款账户|扣款卡|支付银行卡|付款银行卡)[: \t]*\n?([^\n]+)/gm:
      /^(?:到账账户|收款账户|转入账户|入账账户|退回账户|退款去向|退款账户|退至)[: \t]*\n?([^\n]+)/gm
    const hashes=new Set()
    for(const m of s.matchAll(field)){
      const v=m[1].replace(/\s/g,'')
      if(/商户|收单|开户行|机构|信用卡|贷记卡/.test(v))continue
      const tail=v.match(/(?:尾号[:为]?|\(|[*•]{2,}|卡)(\d{4})(?:\)|$)/)?.[1]
      if(tail)hashes.add(digest('card:'+tail))
    }
    if(hashes.size===1)out.tailHash=[...hashes][0]
    if(hashes.size>1)out.accountConflict=true
    if(r.kind==='refund'){
      const original=s.match(/^原(?:支付|消费|交易|商户)?(?:订单号|交易单号|单号|交易号)[: \t]*([a-zA-Z0-9_-]{6,64})$/m)?.[1]
      if(original)out.originalHash=digest(original)
      const refund=s.match(/^退款(?:订单号|交易单号|单号|交易号)[: \t]*([a-zA-Z0-9_-]{6,64})$/m)?.[1]
      if(refund)out.refundHash=out.orderHash=digest(refund)
      out.refundSuccess=/退款成功|退款到账|已退回|退款入账/.test(s)&&!/退款中|处理中|退款失败/.test(s)
      out.returnOriginal=/原路退回|退回原支付账户|原支付方式/.test(s)
    }
    return out
  }
  function refundLink(book,r){
    if(r.kind!=='refund')return
    if(r.originalHash&&book.rows.some(x=>x.kind==='expense'&&[orderHash(x),...(x.orderHashes||[]).map(y=>y.hash)].includes(r.originalHash)&&(x.cents<r.cents||x.date>r.date)))r.refundConflict=true
    const items=book.rows.filter(x=>x.kind==='expense'&&!x.feeOf&&x.cents>=r.cents&&x.date<=r.date&&
      (r.originalHash?[orderHash(x),...(x.orderHashes||[]).map(y=>y.hash)].includes(r.originalHash):
       r.merchant&&r.merchant===x.merchant&&x.cents===r.cents&&r.source===x.source&&
       (!r.funding||Accounts.cashKey(x.funding)===Accounts.cashKey(r.funding))))
    if(items.length!==1)return
    const original=items[0]
    r.refundOf=original.id
    if(!r.funding&&r.returnOriginal&&r.originalHash)r.funding=original.funding
    const total=book.rows.filter(x=>x!==r&&x.kind==='refund'&&x.refundOf===original.id).reduce((n,x)=>n+x.cents,0)
    if(total+r.cents>original.cents)r.refundConflict=true
  }
  const active=f=>!!Accounts.cashKey(f)||Ledger.cardType(f)==='信用卡'&&!!Ledger.bankOf(f)||['花呗','亲情卡','亲属卡'].includes(f)
  function missing(r){
    if(r.accountConflict)return '扣款账户与尾号记录有冲突'
    if(isMove(r))return !r.fromAccount||!r.toAccount?'请补全转出、转入账户':r.fromAccount===r.toAccount?'转出和转入账户不能相同':''
    if(r.kind==='neutral'||active(r.funding))return ''
    return r.kind==='expense'?'缺少明确的扣款账户':'缺少实际到账账户'
  }
  function resolve(book,rows,extra=[]){
    const unresolved=[],bindings=new Map(),configured=new Set()
    for(const a of book.accounts||[])if(a.tailHash){
      if(!bindings.has(a.tailHash))bindings.set(a.tailHash,new Set())
      configured.add(a.tailHash);bindings.get(a.tailHash).add(a.id)
    }
    // 只从已落账且明确读到银行和尾号的同一凭据中学习。多行指向不同银行时不猜。
    for(const r of book.rows){
      if(!r.tailHash||configured.has(r.tailHash)||r.fundingEvidence||r.accountConflict||r.status==='unknown')continue
      const id=Accounts.cashKey(r.funding)
      if(!Ledger.bankOf(id))continue
      if(!bindings.has(r.tailHash))bindings.set(r.tailHash,new Set())
      bindings.get(r.tailHash).add(id)
    }
    for(const r of rows){
      if(isMove(r)||r.kind==='neutral')continue
      const tail=r.tailHash&&!r.userAssigned&&bindings.get(r.tailHash)
      if(tail?.size===1){
        const account=[...tail][0]
        if(active(r.funding)&&Accounts.cashKey(r.funding)!==account&&configured.has(r.tailHash))r.accountConflict=true
        else if(!active(r.funding)){r.funding=account;r.fundingEvidence='本机尾号'}
      }
      refundLink(book,r)
      if(r.kind==='refund'&&r.originalHash&&!r.refundOf){
        const paid=rows.filter(p=>p.kind==='expense'&&orderHash(p)===r.originalHash&&p.date<=r.date&&p.cents>=r.cents&&
          !p.needsDate&&!p.accountConflict&&p.confident&&active(p.funding))
        if(paid.length===1&&r.returnOriginal&&!r.funding)r.funding=paid[0].funding
      }
      if(!active(r.funding)&&!r.userAssigned&&!r.accountConflict&&(!r.tailHash||!tail||tail.size<=1)&&(!r.funding||['储蓄卡','银行卡'].includes(r.funding)))unresolved.push(r)
    }
    if(!unresolved.length)return
    // 必须有精确时间和商户，且只有一个对方渠道的凭据。相同金额本身没有证明力。
    const byTime=new Map()
    for(const x of [...book.rows,...rows]){
      if(!active(x.funding)||x.status==='unknown'||x.accountConflict||!x.merchant||x.timePrecision!=='second'||x.needsDate||x.confident===false)continue
      const k=[x.date,x.kind,x.cents,x.merchant].join('|')
      if(!byTime.has(k))byTime.set(k,[])
      byTime.get(k).push(x)
    }
    for(const r of unresolved){
      if(r.needsDate||r.timePrecision!=='second'||!r.confident)continue
      const options=byTime.get([r.date,r.kind,r.cents,r.merchant].join('|'))||[]
      if(options.length===1&&options[0].source!==r.source&&Ledger.bankOf(options[0].funding)&&
         (!options[0].tailHash||!r.tailHash||options[0].tailHash===r.tailHash)){
        r.funding=options[0].funding;r.fundingEvidence='跨平台凭据'
        continue
      }
      // 短时段内要有前后两个可信余额和唯一一笔待定流水，不能把长期资产差额当消费。
      const matches=[]
      const snapshots=[...(book.snapshots||book.balances||[]),...extra].filter(x=>x.timePrecision==='second'&&!x.needsReview&&x.trustedTime!==false)
      for(const f of new Set(snapshots.map(x=>x.funding))){
        if(!Accounts.cashKey(f)||r.funding&&!Ledger.bankOf(f))continue
        const a=snapshots.filter(x=>x.funding===f).sort((x,y)=>x.date.localeCompare(y.date))
        const i=a.findIndex(x=>x.date>r.date)
        if(i<1)continue
        const before=a[i-1],after=a[i]
        if(before.date>=r.date||Date.parse(after.date.replace(' ','T'))-Date.parse(before.date.replace(' ','T'))>120000)continue
        if([...book.rows,...rows].some(x=>x!==r&&x.date>=before.date&&x.date<=after.date))continue
        if(after.cents-before.cents===(r.kind==='expense'?-r.cents:r.cents))matches.push(f)
      }
      if(matches.length===1){r.funding=matches[0];r.fundingEvidence='相邻余额交叉验证'}
    }
  }
  function fee(row,cents){
    return record({id:'fee:'+digest(row.id),feeOf:row.id,source:row.source,kind:'expense',cents,
      funding:row.fromAccount,date:row.date,merchant:'转账手续费',note:'内部流转手续费',category:'其他',
      timePrecision:row.timePrecision,dataSource:row.dataSource,batch:row.batch,status:row.status,confidence:row.confidence})
  }
  function remove(book,ids,batch){
    const removed=new Set(ids)
    for(const r of book.rows)if(removed.has(r.feeOf))removed.add(r.id)
    const rows=book.rows.filter(r=>!removed.has(r.id)).map(r=>{
      if(!removed.has(r.refundOf))return r
      const copy={...r};delete copy.refundOf;return copy
    })
    const history=batch?book.history.filter(h=>h.id!==batch):book.history
    return {...Accounts.detach(book,removed),rows,history}
  }
  globalThis.Finance=Object.freeze({defaults,keys,configure,validAccounts,validRow,secureDraft,scrub,migrate,record,fields,orderHash,evidence,missing,resolve,refundLink,fee,remove,isMove,custom})
})()
