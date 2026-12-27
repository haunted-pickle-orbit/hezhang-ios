(() => {
'use strict'
const fresh = () => ({v:1, rows:[], history:[]})
const valid = x => typeof x==='string'
function validate(a){
  if (!a || a.v!==1 || !Array.isArray(a.rows) || !Array.isArray(a.history) ||
    (a.balanceHints!==undefined&&(!Array.isArray(a.balanceHints)||!a.balanceHints.every(Accounts.validHint))) ||
    (a.accounts!==undefined&&!Finance.validAccounts(a.accounts)) ||
    (a.snapshots!==undefined&&!Accounts.validSnapshots(a.snapshots,a)) ||
    (a.balances!==undefined&&!Accounts.validSet(a.balances,a)) ||
    (a.reviewQueue!==undefined&&(!Array.isArray(a.reviewQueue)||!a.reviewQueue.every(x=>x&&valid(x.uid)&&Array.isArray(x.rows)&&x.rows.every(r=>r&&valid(r.date)&&Number.isSafeInteger(r.cents)&&valid(r.merchant))))) ||
    (a.smartCapture!==undefined && typeof a.smartCapture!=='boolean') ||
    (a.quickLimit!==undefined && (!Number.isSafeInteger(a.quickLimit)||a.quickLimit<0||a.quickLimit>1000000)) ||
    (a.scheduleEnabled!==undefined && typeof a.scheduleEnabled!=='boolean') ||
    (a.merchants!==undefined && (!Array.isArray(a.merchants) || !a.merchants.every(m=>m&&valid(m.name)&&m.name.trim()&&Ledger.categories.includes(m.category)))) ||
    ['seen','consumed'].some(k=>a[k]!==undefined&&(!Array.isArray(a[k])||!a[k].every(valid))) ||
    !a.rows.every(t=> t && valid(t.id) && t.id.length && valid(t.merchant) && valid(t.note) &&
    ['微信','支付宝','银行'].includes(t.source) && Ledger.categories.includes(t.category) &&
    (t.funding===undefined || t.funding==='' || Ledger.fundings.includes(t.funding)||a.accounts?.some(x=>x.id===t.funding)) &&
    (!globalThis.Finance||Finance.validRow(t,a)) &&
    ['expense','income','neutral','refund'].includes(t.kind) && Number.isSafeInteger(t.cents) && t.cents>0 &&
    valid(t.date) && /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01]) [0-2]\d:[0-5]\d:[0-5]\d$/.test(t.date) &&
    validDate(t.date) && (!t.batch || valid(t.batch))) ||
    !a.history.every(h=>h && valid(h.source) && valid(h.date) && valid(h.id) && Number.isSafeInteger(h.n)) ||
    new Set(a.rows.map(t=>t.id)).size!==a.rows.length)
    throw Error('无法识别合账备份，请核对文件。')
  return a
}

function validDate(t){
  const n=Date.parse(t.replace(' ','T')+'Z')
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,19)===t.replace(' ','T')
}
function category(book,name,fallback) {
  return (book.merchants||[]).find(m=>m.name===name.trim())?.category||fallback||Ledger.classify(name)
}
function customize(book,name,cat){
  const rest=(book.merchants||[]).filter(m=>m.name!==name.trim())
  if(cat)rest.push({name:name.trim(),category:cat})
  return {...book,merchants:rest}
}
globalThis.BookSchema={fresh,validate,validDate,category,customize}
})()
