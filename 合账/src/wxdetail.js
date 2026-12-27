// 微信商户账单的两栏详情页。只读取明确字段，不把二维码、商户单号或条形码当金额。
;(() => {
  'use strict'
  const pad=n=>String(n).padStart(2,'0')
  const day=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
  const priceError='这页没有唯一清晰的支出金额。请让金额和「当前状态」同时显示后再按一次。'
  const label='当前状态|交易状态|支付时间|付款时间|商品(?:说明)?|商户全称|商家全称|收单机构|支付方式|付款方式|交易单号|商户单号|账单服务|备注|对订单有疑惑|本服务由|实付|实际支付|实际付款|优惠|订单金额|原价'
  const field=(s,key)=>s.match(new RegExp('(?:'+key+'):?(.*?)(?='+label+'|$)'))?.[1]||''
  function safeName(name){
    return name&&/[\u3400-\u9fffA-Za-z]/.test(name)&&name.length<=64&&
      !/[:¥<>@]|\d{5}|单号|银行|付款|支付|收款|退款|服务由|信用卡|储蓄卡|交易|财付通|凭证|状态|当前|账单|备注|手机|扫码|验证|密码|优惠|订单|^\d+年/.test(name)
  }
  function capture(text,now){
    const raw=Ledger.cleanPromos(text).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
      .replace(/[−–—﹣]/g,'-').replace(/(\d)。( ?\d)/g,'$1.$2')
    const s=raw.replace(/\s/g,'')
    if(!/(?:当前|交易)状态/.test(s)||!/(?:支付|付款)时间/.test(s)||
      !/商户全称|收单机构|商户单号/.test(s)||!/微信支付|财付通|商户单号|本服务由财付|发起群收款/.test(s))return null
    if(/支付宝|花呗|蚂蚁金服/.test(s))return null
    if(!/支付成功|付款成功|交易成功/.test(s))return null
    if(/验证码|支付密码|银行卡号|动态口令|手机号码|安全码|身份证|(?:银行卡|储蓄卡|信用卡|借记卡)[:(]*[\d-]{12,}/.test(s))
      throw Error('请移除敏感信息，仅保留账单详情。')
    // 退款条形码的说明不代表这笔交易已退款。其余退款文字仍必须核对。
    const clean=s.replace(/可在支持的商户扫码退款/g,'')
    if(/失败|未支付|未成功|已关闭|已取消|撤销|交易关闭|支付中|待付款|待支付|处理中|已退款|退款成功|退款中|退款金额|已退|退回|部分退款|退款时间|收款成功|已到账/.test(clean))
      throw Error('这页包含其他交易状态，请核对是否退款或支付失败。')
    if((s.match(/支付成功|付款成功|交易成功/g)||[]).length!==1||
      (s.match(/交易单号/g)||[]).length>1||(s.match(/当前状态|交易状态/g)||[]).length!==1||
      /本月收入|本月支出|收支统计|共\d+笔|月账单|账单列表|交易列表/.test(s))
      throw Error('这页有多笔交易或汇总，请只打开一笔的详情。')
    const header=s.split(/当前状态|交易状态|支付时间|付款时间|收单机构|支付方式|商户全称|交易单号/)[0]
    const scrubbed=s.replace(/20\d\d[年./-]\d{1,2}[月./-]\d{1,2}日?/g,date=>' '.repeat(date.length))
    // 只排除紧跟在优惠或原价字段后的数字。明确实付可覆盖顶部标价，这类草稿仍需人工核对。
    const tokens=[...scrubbed.matchAll(/[+-]?¥?[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d+/g)]
    const active=tokens.filter(m=>!/(?:已优惠|优惠金额|优惠|立减|抵扣|原价|应付金额|订单金额|商品金额):?$/.test(scrubbed.slice(Math.max(0,m.index-12),m.index)))
    const paid=active.filter(m=>/(?:实付|实际支付|实际付款|实际扣款)(?:金额)?:?$/.test(scrubbed.slice(Math.max(0,m.index-12),m.index)))
    const amount=(paid[0]||active[0])?.[0]
    if(!amount||paid.length>1||active.length>1+paid.length||
       active.some(m=>m!==paid[0]&&m.index>=header.length)||
       !/^[+-]?¥?[+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,9})\.\d{2}$/.test(amount)||
       /[+]|-.*-/.test(amount))throw Error(priceError)
    const cents=Math.round(Number(amount.replace(/[-¥,]/g,''))*100)
    if(!Number.isSafeInteger(cents)||cents<=0)throw Error(priceError)
    const dt=s.match(/(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})日?(\d{1,2}):(\d\d)(?::(\d\d))?(?!\d)/)
    const date=dt?dt[1]+'-'+pad(dt[2])+'-'+pad(dt[3])+' '+pad(dt[4])+':'+dt[5]+':'+(dt[6]||'00'):day(now)+' 00:00:00'
    if(!BookSchema.validDate(date))throw Error('微信支付时间无法识别，请核对日期。')
    // iOS 偶尔先输出左栏所有标签，再输出右栏所有值。只在列顺序可验证时配对。
    const columns=/商品(?:说明)?商户全称收单机构(?:支付|付款)方式/.test(s)
    const right=columns&&dt?s.slice(dt.index+dt[0].length):''
    const rightLines=columns?raw.split(/[\r\n]/).map(x=>x.trim()).filter(Boolean):[]
    const timeLine=rightLines.findIndex(x=>/\d{1,2}:\d{2}:\d{2}/.test(x))
    const product=columns&&timeLine>=0?rightLines[timeLine+1]:field(s,'商品(?:说明)?')
    const name=columns&&timeLine>=0?rightLines[timeLine+2]:field(s,'商户全称|商家全称')
    const repeat=product&&header.includes(product.replace(/\s/g,''))
    const shop=safeName(product)&&(/餐厅|食堂|面馆|小吃|咖啡|奶茶|饭店|餐饮|便利店|超市|书店|快餐|商行|药店/.test(product)||repeat)
    const merchant=shop?product:safeName(name)?name:safeName(product)?product:''
    // 分栏时，时间之后依次为商品、商户、收单机构、付款方式、交易单号。
    // 严格用最后的交易单号校验位置，字段缺失时不能拿收单机构当作付款银行。
    let funding=''
    if(columns){
      if(timeLine>=0&&/^42\d{26}$/.test((rightLines[timeLine+5]||'').replace(/\s/g,'')))
        funding=Ledger.fundingOf(rightLines[timeLine+4])
    }else if((s.match(/支付方式|付款方式/g)||[]).length===1){
      funding=Ledger.fundingOf(field(s,'支付方式|付款方式'))||Ledger.fundingFromText(raw)
    }
    // 仅使用明确标为交易单号的值。右栏失配时只认微信订单特征，不读取下方商户条码。
    const directOrder=s.match(/交易单号:?(42\d{26})(?!\d)/)?.[1]
    const order=directOrder||right.match(/(?:^|\D)(42\d{26})(?!\d)/)?.[1]||''
    const draft={source:'微信',kind:'expense',date,cents,merchant,order,wxDetail:true,
      ...(funding?{funding}:{}),...(!dt?{needsDate:true}:{})}
    const hold=reason=>({draft,eligible:false,reason})
    if(!merchant||(!shop&&!safeName(name)))return hold('请确认交易商户。')
    if(tokens.length!==1||paid.length||/交易成功/.test(s))return hold('请核对这笔交易的实付金额和收支方向。')
    if(!dt||date.slice(0,10)!==day(now)||!dt[6]||(s.match(/20\d\d[-年./]\d{1,2}[-月./]/g)||[]).length!==1)
      return hold('请核对实际付款日期和时间。')
    if(!/财付通|微信支付/.test(s)||!funding||!order||!amount.includes('-')||
      (!columns&&!/(?:当前|交易)状态:?(?:支付|付款)成功(?:支付时间|付款时间|商品)/.test(s))||
      (columns&&(!repeat||!right||!/(?:支付|付款)成功20\d\d/.test(s))))
      return hold('请确认这笔微信支出的商户、金额和时间。')
    if(!amount.includes('¥')&&!/收单机构/.test(s))return hold('请核对人民币金额。')
    // 仅为已验证的微信商户详情接受无货币符号的负数。通用付款页保留原规则。
    if(Ledger.giftTransaction(raw)||Ledger.giftTransaction(merchant)||
       /[€$£₩]|外币|美元|日元|港币|港元|外汇|汇率|境外|跨境|[A-Z]{3}\d|USD|HKD|JPY|EUR|退款|转账|转帐|充值|提现|还款|代付|分期|冲正|优惠|折扣|立减|抵扣|应付|原价|手续费|组合支付|账户余额|待确认|未完成|异常|(?:¥|元).*(?:¥|元)/i.test(clean))
      return hold('请核对金额和交易类型。')
    return {draft,eligible:true,reason:''}
  }
  globalThis.WxDetail=Object.freeze({capture})
})()
