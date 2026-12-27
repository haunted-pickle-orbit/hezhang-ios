// 快捷指令、导入和手工核对共用。只传递结构化候选，不留截图或 OCR 原文。
;(() => {
  'use strict'
  const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
  function index(rows){
    const idx=Matching.index(rows)
    return {add:idx.add,match:idx.match,find:r=>idx.match(r).hit||undefined}
  }
  function one(book,d){
    const {source,kind,merchant,cents,date,order}=d
    const id=order&&kind!=='refund'&&source?(source==='银行'?'bank':source==='微信'?'wx':'ali')+':t:'+encodeURIComponent(order):'single:'+uid()
    return {source,kind,merchant,cents,date,id,note:'快捷指令 · 付款页',via:'quick',...(d.funding?{funding:d.funding}:{}),
      category:BookSchema.category(book,merchant)}
  }
  function fromApp(text){
    let s=String(text||'').trim()
    if(!s||s.length>40000)throw Error('请提供一屏付款详情或账单列表文字。')
    // 快捷指令可以把“获取当前 App”的名称附在首行，避免付款页本身没有平台标识。
    const app=s.match(/^合账来源[:：]\s*([^\r\n]*)[\r\n]+/i)
    if(app){
      const wx=/^(微信|WeChat|com\.tencent\.xin)$/i.test(app[1].trim())
      const ali=/^(支付宝|Alipay|com\.alipay\.iphoneclient)$/i.test(app[1].trim())
      const bank=Ledger.bankOf(Ledger.fundingOf(app[1].trim().replace(/掌上银行|手机银行$/,'')))||(/^(中国农业银行|农行掌银|农业银行)$/.test(app[1].trim())?'农业银行':/^(中国工商银行|工行手机银行|工商银行)$/.test(app[1].trim())?'工商银行':'')
      if(!wx&&!ali&&!bank)throw Error('请打开微信或支付宝的账单页面，也可以使用支持的手机银行。')
      s=(wx?'微信支付':ali?'支付宝':bank)+'\n'+s.slice(app[0].length)
    }
    return s
  }
  function recognize(text,now=new Date()){
    let s=fromApp(text)
    const compact=s.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'')
    if(/验证码|支付密码|动态口令|银行卡号|身份证号|安全码|一次性密码|短信校验码|(?:^|\D)OTP(?:\D|$)|CVV|CVC|(?:银行卡|储蓄卡|借记卡|信用卡|卡号)[:(]*[\d-]{12,}/i.test(compact))
      throw Error('请移除敏感内容，仅截取付款页。')
    s=Ledger.cleanPromos(s)
    // 先按页面结构分流。单笔的交易单号与底部条码不经过列表的长号码检查。
    const movement=Movements.parse(s,now)
    if(movement)return {draft:movement,eligible:movement.confident,reason:movement.reason}
    const debit=BankSpend.parse(s,now)
    if(debit)return {draft:debit,eligible:false,reason:'请核对银行支出。'}
    const received=IncomeCapture.parse(s,now)
    if(received)return {draft:received,eligible:false,reason:'请核对到账账户。'}
    const ali=AliCards.parse(s,now)
    if(ali)return {draft:ali,eligible:false,reason:ali.reason}
    const detail=WxDetail.capture(s,now)
    if(detail)return detail
    const cards=WxCards.parse(s,now)
    if(cards)return {draft:cards,eligible:false,reason:cards.reason}
    let list
    try{if(!BillList.isDetail?.(s))list=BillList.parse(s,now)}catch(err){
      if(/全部交易|账单列表|全部账单|本月收入|本月支出|收支统计/.test(s))throw err
    }
    if(list)return {draft:{...list,type:'list'},eligible:false,reason:'账单列表需要核对。'}
    const result=Quick.capture(s,now)
    const funding=Ledger.fundingFromText(s,result.draft.kind)
    if(funding)result.draft.funding=funding
    return result
  }
  function decide(book,text,now=new Date()){
    const {draft,eligible,reason}=recognize(text,now)
    const hold=why=>({status:'pending',draft:{...draft,reason:why,uid:'draft-'+uid()}})
    if(draft.type==='list')return hold(reason)
    Object.assign(draft,Finance.evidence(text,draft))
    Finance.resolve(book,[draft])
    const row=one(book,draft)
    row.timePrecision=/\d{1,2}[月/-]\d{1,2}日?\s+\d{1,2}:\d\d/.test(text)?'second':'estimated'
    const info=Matching.index(book.rows).match(row)
    if(info.state==='duplicate'){
      const better=Matching.enrich(info.hit,row)
      return {status:'duplicate',book:better?{...book,rows:book.rows.map(x=>x===info.hit?better:x)}:book}
    }
    if(info.state==='conflict')return hold(info.reason)
    const match=info.hit
    if(match&&match.id===row.id){
      if(match.cents===row.cents&&match.kind===row.kind)return {status:'duplicate'}
      return hold('订单号已存在，但金额或收支方向不同，请对照原单。')
    }
    if(match)return hold('发现一笔金额和时间相近的记录，请检查是否重复。')
    if(Finance.missing(draft))return hold(Finance.missing(draft))
    if(!eligible)return hold(reason)
    if(book.smartCapture===false)return hold('直接入账未开启。')
    const saved=Finance.record(row,{...draft,confident:true},'快捷指令')
    return {status:'saved',row:saved,book:BookSchema.validate({...book,rows:book.rows.concat(saved)})}
  }
  globalThis.Capture=Object.freeze({index,recognize,decide,fromApp})
})()
