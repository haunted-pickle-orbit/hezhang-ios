(() => {
'use strict'
const mode = window.onPhone
const {fresh,validate}=BookSchema
let db, seq=0, revision=0, send, waiting=new Map(), queue=[]
window.nextMessage = cb => {if (queue.length) cb(queue.shift()); else send=cb}
window.replyMessage = (id,ok,msg) => {
  const pair=waiting.get(id)
  if(pair){waiting.delete(id); if(ok)pair.resolve(msg);else pair.reject(Error(msg))}
}
function post(op,data){
  return new Promise((resolve,reject)=>{
    const id=++seq
    waiting.set(id,{resolve,reject})
    const cmd={id,op,data,revision}
    if(send){const out=send;send=null;out(cmd)}else queue.push(cmd)
  })
}
async function read(){
  if(mode) return fresh()
  db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('hezhang-local-v1',1)
    r.onupgradeneeded=()=>r.result.createObjectStore('main')
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('浏览器没有允许本机存储。请使用普通窗口打开。'))
  })
  const val=await new Promise((resolve,reject)=>{
    const r=db.transaction('main').objectStore('main').get('book')
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('账本读取失败，请关闭其他窗口后重试。'))
  })
  return val ? Finance.migrate(val):fresh()
}
async function write(a){
  a=Finance.migrate(a)
  if(mode) return post('save',JSON.stringify(a))
  if(!db)throw Error('当前无法保存账本，请换用普通浏览器窗口。')
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('main','readwrite')
    const store=tx.objectStore('main')
    const prior=store.get('book')
    prior.onsuccess=()=>{
      if(prior.result&&!prior.result.modelVersion)store.put(prior.result,'before-v2')
      store.put(a,'book')
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(Error('本机存储失败，请检查剩余空间。'))
  })
}
async function download(name,body){
  if(mode)return post('export',{name,body})
  const url=URL.createObjectURL(new Blob([body],{type:name.endsWith('json')?'application/json':'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
window.BookStore={validate, read,write,download,fresh,post,adopt:n=>{revision=n}}
})()
