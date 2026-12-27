// 分类先于填表。单张图只走余额或交易其中一条路径，重读不产生第二份记录。
;(()=>{
  'use strict'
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
        return {snap:{...best.snap,items:[{...best.snap.items[0],needsReview:true,conflict:true}]}}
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
  async function read(file,base,{balanceOnly=false,stopped=()=>false,retrying=()=>{}}={}){
    let text
    try{text=await LocalOCR.read(file,stopped)}
    catch{return stopped()?null:{issue:'图片无法读取'}}
    if(stopped())return null
    const a=classify(text,base,balanceOnly)
    const scanAgain=a.snap?a.snap.items.length===1&&(!a.snap.items[0].funding||a.snap.items[0].needsReview):
      a.bills?a.bills.rows.length===1&&!a.bills.rows[0].source&&!a.bills.rows[0].funding:
      !a.blocked
    if(!scanAgain)return a
    retrying()
    try{
      const second=await LocalOCR.read(file,stopped,true)
      if(stopped())return null
      const b=classify(second,base,balanceOnly)
      // 失败、撤销、退款及信用额度等关键词不能因增强识别漏字而消失。
      if(b.snap&&Balances.isTransactionScreen(text))return a
      if(!a.snap&&!a.bills&&/支付失败|付款失败|交易失败|已撤销|退款中|交易关闭|密码|验证码|信用额度|可用额度|外币/.test(text.replace(/\s/g,'')))return a
      return resolve(a,b)
    }catch{return stopped()?null:a}
  }
  globalThis.PhotoScan=Object.freeze({read})
})()
