// 分类先于填表。单张图只走余额或交易其中一条路径，重读不产生第二份记录。
;(()=>{
  'use strict'
  const compact=s=>s.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'').replace(/[−–—﹣]/g,'-').replace(/帐/g,'账')
  // 账户页与动账通知共用“余额”一词，先看账户面板及交易详情的完整结构。
  function pageType(text){
    const s=compact(text)
    if(Balances.isAccountScreen(text)){
      if(/收付款[|·>›»〉》→/]*钱包/.test(s))return 'wechat-service'
      if(/掌银助手|农业银行|农行|金穗借记卡/.test(s))return 'abc-account'
      if(/工商银行|工行|工银灵通卡|牡丹灵通卡/.test(s))return 'icbc-account'
      if(/微信零钱|微信钱包|我的零钱|零钱|钱包/.test(s))return 'wechat-wallet'
      if(/支付宝|余额宝|余额青春版|小荷包/.test(s))return 'alipay-balance'
      return 'account'
    }
    if(/使用.{1,30}支付.{1,30}账单详情/.test(s))return 'wechat-notifications'
    if(/付款成功.{1,32}查看详情[>›»→〉》]*付款方式/.test(s))return 'alipay-notifications'
    const wx=/微信支付|财付通|商户全称.{0,90}收单机构|^微信/.test(s)
    const ali=/支付宝|花呗|余额宝/.test(s)
    if(/动账通知|消费提醒|账户变动通知|借方发生额|贷方发生额/.test(s)||
      /银行|农行|工行/.test(s)&&/交易明细|消费详情|收支明细/.test(s)&&!/支付方式|付款方式|收单机构/.test(s))
      return 'bank-transactions'
    if(/账单详情|交易详情|支付详情|支付时间|交易号|交易单号|付款时间|当前状态/.test(s))
      return wx?'wechat-detail':ali?'alipay-detail':'transaction-detail'
    if(/全部账单|账单列表|收支明细|全部交易|账单|交易明细/.test(s))
      return wx?'wechat-list':ali?'alipay-list':'transaction-list'
    if(/支付成功|交易成功|付款成功|收款成功|已支付/.test(s))return 'payment-success'
    return 'unknown'
  }
  const ad=/本次奖励|支付奖励|广告|推广|限时福利|奖励金|支付有礼|立即领取|去领取|领券|新客专享|最高可得|领.{0,10}红包|待领取|优惠券|新人专享/
  const protect=/失败|撤销|退款|取消|支付成功|付款成功|已支付|收款方|商户|付款方式|支付方式|实付|已领取|领取了|发出|收到|验证码|校验码|密码|口令|安全码|身份证|手机号|卡号|电话|OTP|CVV|CVC|@|\d{7,}/i
  const accountTypes=new Set(['wechat-service','wechat-wallet','alipay-balance','abc-account','icbc-account','account'])
  function labelRole(s){
    if(/实付|实际(?:支付|扣款|付款)|交易金额|消费金额|扣款金额|支付金额|付款金额|收款金额|到账金额|借方发生额|贷方发生额|支付成功|付款成功|收款成功/.test(s))return 'transaction'
    if(/(?:历史|昨日|上次|变动后|交易后|交易前|当时|上月末)余额/.test(s))return 'history'
    if(/信用额度|可用额度|剩余额度|授信额度|消费额度|临时额度|可用信用|应还款/.test(s))return 'credit'
    if(ad.test(s)&&!protect.test(s))return 'promotion'
    if(/(?:原价|优惠|折扣|立减|抵扣|减免|手续费|应付|订单)(?:金额)?[:¥]?$/.test(s))return 'discount'
    if(/(?:余额宝?|零钱通?|钱包|可用金额|人民币活期|持有金额|总金额)(?:\((?:元|人民币|人民币元)\))?[:¥]?$/.test(s)&&!/支付方式|付款方式/.test(s))return 'balance'
    return ''
  }
  // 金额只关联同框文字、同行左侧标签、同一列紧邻的上方标题，不能跨卡借用标签。
  function inspect(page){
    const {boxes,rows,text}=page,type=pageType(text),account=accountTypes.has(type)
    const history=rows.findIndex(r=>/余额变动明细|历史交易|最近交易|最近收支|历史明细/.test(compact(r.text)))
    const fields=[]
    for(const b of boxes){
      const value=compact(b.text.replace(/(\d)\s+(?=\d)/g,'$1;'))
      if(/(?:[*•●xX]{2,}|尾号|末四位|后四位|卡\()\d{4}/.test(value))
        fields.push({box:b.id,role:'card-tail',confidence:b.confidence})
      const amounts=/(?:[+-]?¥?|¥[+-])(?:\d{1,3}(?:,\d{3}){1,3}|\d{1,12})(?:\.\d{1,2})?元?/g
      for(const m of value.matchAll(amounts)){
        const raw=m[0],before=value.slice(0,m.index),after=value.slice(m.index+raw.length)
        if(/[\d.*•●xX]$|\d:$|(?:尾号|末四位|后四位|卡\()$/.test(before)||
          /^(?:[\d.:年月日时分%]|[-/]\d|,\d)/.test(after))continue
        let role=labelRole(before.split(/[,;。]|[\d.]+元?/).at(-1)),label=b
        if(!role&&!before.replace(/人民币|[¥+-]/g,'')){
          // 货币符号有时会单独成框，沿同行回看一个位置才是字段名。
          let left=b.left
          if(left!=null&&/^(?:人民币|¥|元|:|[+-])$/.test(compact(boxes[left].text)))left=boxes[left].left
          for(const id of [left,b.above]){
            const a=boxes[id]
            if(!a||a.row!==b.row&&b.y-a.y-a.h>1.6*Math.max(a.h,b.h))continue
            const s=compact(a.text)
            if(/\d[.,]\d/.test(s))continue
            role=labelRole(s)
            if(role){label=a;break}
          }
        }
        if(!role&&!/[¥元.]|^[+-]/.test(raw))continue
        if(!role)role=account?'unknown':'transaction'
        if((role==='balance'&&!account)||(account&&history>=0&&b.row>=history))role='history'
        const n=Number(raw.replace(/[¥元,+-]/g,''))
        const confidence=Math.min(b.confidence??1,b.numberConfidence??1,label.confidence??1)
        fields.push({box:b.id,label:label.id,role,cents:Math.round(n*100),confidence})
      }
    }
    return {pageType:type,fields}
  }
  // 只移走明确的营销标签及其金额框，保留同一行其他列的订单状态和交易字段。
  function withoutAds(page,fields){
    const drop=new Set()
    for(const f of fields)if(f.role==='promotion'){
      const b=page.boxes[f.box],label=page.boxes[f.label]
      if(protect.test(compact(b.text+label.text)))continue
      if(b===label||/^[¥\d.,]+元?$/.test(compact(b.text))){
        drop.add(b.id);drop.add(label.id)
      }
    }
    if(!drop.size)return page.text
    return page.rows.map(r=>r.ids.filter(i=>!drop.has(i)).map(i=>page.boxes[i].text).join(' ')).filter(Boolean).join('\n')
  }
  function applyEvidence(result,page){
    const {fields,pageType}=page
    if(!result.snap&&!result.bills)return {...result,pageType}
    const balance=!!result.snap,role=balance?'balance':'transaction'
    const rows=balance?result.snap.items:result.bills.rows
    let skipped=0
    const kept=[],meta=[],used=new Set()
    for(const [i,r] of rows.entries()){
      const matches=fields.filter(f=>f.cents===r.cents)
      const amount=matches.find(f=>f.role===role&&!used.has(f))||matches.find(f=>f.role==='unknown')
      // 强标签已证明这个数字只是广告、折扣、额度或历史余额。没有文字框证据时仍沿用原解析器。
      if(!amount&&matches.length&&!matches.some(f=>f.role===role)){skipped++;continue}
      if(amount)used.add(amount)
      const weak=amount&&(amount.confidence<.65||amount.role==='unknown')
      if(balance){
        kept.push(weak?{...r,needsReview:true}:r)
      }else{
        kept.push(r)
        const info={...result.meta[i]}
        if(amount)info.ocrConfidence=amount.confidence
        if(weak){info.confident=false;info.reason='请核对截图中的金额'}
        if(weak||info.afterBalance&&fields.some(f=>f.role==='history'&&f.cents===info.afterBalance.cents&&f.confidence<.65))
          delete info.afterBalance
        meta.push(info)
      }
    }
    if(!kept.length)return {pageType,account:balance,issue:balance?'未读到明确的账户余额':'未找到明确的交易金额'}
    if(balance)return {pageType,snap:{...result.snap,items:kept,skipped:(result.snap.skipped||0)+skipped}}
    return {pageType,bills:{...result.bills,rows:kept,skipped:(result.bills.skipped||0)+skipped},meta}
  }
  function classify(text,base,balanceOnly){
    if(!text?.trim())return {issue:'未读到文字'}
    let snap
    try{snap=Balances.parse(text,base,true)}
    catch{return {issue:'含敏感信息，已跳过',blocked:true}}
    if(snap?.items.length)return {snap}
    if(snap||Balances.isAccountScreen(text))return {account:true,issue:'未读到明确的账户余额'}
    if(balanceOnly)return Balances.isTransactionScreen(text)
      ?{issue:'交易页未用于更新余额',blocked:true}:{issue:'未找到余额标签和金额'}
    const meta=[]
    try{
      const bills=PhotoBatch.parse(text,base,meta)
      return {bills,meta}
    }catch(err){
      // 诊断不显示原文、卡号或底层错误。
      return {blocked:/敏感|密码|验证|人民币/.test(err.message),
        issue:/敏感|密码|验证/.test(err.message)?'含敏感信息，已跳过':
        /人民币/.test(err.message)?'未确认人民币金额':'未找到明确的余额或交易'}
    }
  }
  function resolve(a,b){
    // 不能把两次识别结果中的不同数字或账户名称拼成一条自动入账记录。
    if(a.snap&&b.snap){
      const first=a.snap.items,second=b.snap.items
      if(first.length!==1||second.length!==1)return a
      const x=first[0],y=second[0]
      const best=(!x.funding||x.needsReview&&y.funding&&!y.needsReview)?b:a
      if(x.cents!==y.cents||x.funding&&y.funding&&Accounts.cashKey(x.funding)!==Accounts.cashKey(y.funding)){
        return {...best,snap:{...best.snap,items:[{...best.snap.items[0],needsReview:true,conflict:true}]}}
      }
      return best
    }
    if(b.blocked)return b
    if(a.snap)return a
    if(b.snap)return b
    // 一次检测出了账户页，另一次即使只读到「收付款」也不能生成支出。
    if(a.account||b.account)return a.account?a:b
    if(a.bills)return a
    if(b.bills){
      // 第一遍未辨认出完整的交易，重读得到的候选只供核对。
      return {...b,meta:b.meta.map(r=>({...r,confident:false}))}
    }
    return a.issue==='未读到文字'?b:a
  }
  async function read(file,base,{balanceOnly=false,stopped=()=>false,retrying=()=>{},onLayout}={}){
    let text,a
    async function pass(enhanced){
      let page
      const raw=await LocalOCR.read(file,stopped,enhanced,layout=>{page=layout})
      if(stopped())return null
      if(!enhanced)text=raw
      const original=classify(raw,base,balanceOnly)
      if(!page||original.blocked)return original
      const evidence=inspect(page)
      const clean=withoutAds(page,evidence.fields)
      let result=original
      if(clean!==raw&&!original.snap){
        // 先验原图，不能借过滤营销内容绕开敏感信息或失败状态。
        const better=classify(clean,base,balanceOnly)
        if(better.bills&&!original.account||better.snap&&original.account)result=better
      }
      const decision=applyEvidence(result,evidence)
      onLayout?.({...page,...evidence,enhanced})
      return decision
    }
    try{a=await pass(false)}
    catch{return stopped()?null:{issue:'图片无法读取'}}
    if(!a||stopped())return null
    const scanAgain=a.snap?a.snap.items.length===1&&(!a.snap.items[0].funding||a.snap.items[0].needsReview):
      a.bills?a.bills.rows.length===1&&!a.bills.rows[0].source&&!a.bills.rows[0].funding:
      !a.blocked
    if(!scanAgain)return a
    retrying()
    try{
      const b=await pass(true)
      if(!b||stopped())return null
      // 失败、撤销、退款及信用额度等关键词不能因增强识别漏字而消失。
      if(b.snap&&Balances.isTransactionScreen(text))return a
      if(!a.snap&&!a.bills&&/支付失败|付款失败|交易失败|已撤销|退款中|交易关闭|密码|验证码|信用额度|可用额度|外币/.test(text.replace(/\s/g,'')))return a
      return resolve(a,b)
    }catch{return stopped()?null:a}
  }
  globalThis.PhotoScan=Object.freeze({read,inspect})
})()
