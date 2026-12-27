const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const vm=require('node:vm')

const script=readFileSync(join(__dirname,'../src/engine.js'),'utf8')
// 合成的小包只需一次传输。这里模拟校验器和手机桥接，不读真实缓存，也不联网。
const data=Uint8Array.of(80,75,3,4,0,127,128,255)
const corrupt=Uint8Array.of(80,75,3,4,0,127,128,254)
const file={size:data.length,arrayBuffer:async()=>data.slice().buffer}

function device(){
  const state={temporary:0,verified:0,commits:0,stopped:false}
  const window={
    onPhone:true,
    LocalOCR:{
      size:data.length,
      verify(bytes){
        if(!Buffer.from(bytes).equals(Buffer.from(data))){
          if(state.returnFalse)return false
          throw Error('校验失败')
        }
        state.verified++
      }
    },
    BookStore:{
      async post(op,value){
        if(op==='ocrFinish'&&value===false)return ''
        if(op===state.cancelAt)state.stopped=true
        if(op===state.failAt)throw Error('模拟手机存储失败')
        if(op==='ocrOpen')return value==='cache'&&state.empty?'':'1'
        if(op==='ocrPart')return Buffer.from(state.remote||data).toString('base64')
        if(op==='ocrFinish'&&value===true)state.commits++
        return ''
      }
    }
  }
  vm.runInNewContext(script,{window,atob,btoa})
  state.load=(mode,source=file)=>window.ModelPack.load(mode,mode==='file'?source:null,
    ()=>state.stopped,()=>{},()=>{state.temporary++})
  return state
}

function correct(bytes){
  assert.ok(ArrayBuffer.isView(bytes))
  assert.deepEqual(Buffer.from(bytes),Buffer.from(data))
}

for(const [mode,op] of [['file','ocrStart'],['file','ocrAppend'],['file','ocrFinish'],['download','ocrFinish']]){
  test(mode+' 校验通过后 '+op+' 写入失败，仅本次使用完整包，随后可正常重试',async()=>{
    const d=device()
    d.failAt=op
    correct(await d.load(mode))
    assert.equal(d.verified,1)
    assert.equal(d.temporary,1)
    assert.equal(d.commits,0)
    d.failAt=null
    correct(await d.load(mode))
    assert.equal(d.temporary,1)
    assert.equal(d.commits,1)
  })
}

test('正常选择、下载、读取缓存和空缓存均不提示临时使用',async()=>{
  const d=device()
  for(const mode of ['file','download','cache'])correct(await d.load(mode))
  d.empty=true
  assert.equal(await d.load('cache'),null)
  assert.equal(d.temporary,0)
})

test('等长损坏包不允许继续，即使写缓存也会失败。校验器抛错、返回 false 都拒绝',async()=>{
  const d=device()
  d.failAt='ocrFinish'
  d.remote=corrupt
  for(const returnFalse of [false,true]){
    d.returnFalse=returnFalse
    for(const mode of ['file','download','cache']){
      await assert.rejects(d.load(mode,{size:corrupt.length,arrayBuffer:async()=>corrupt.slice().buffer}))
    }
  }
  assert.deepEqual([d.temporary,d.verified,d.commits],[0,0,0])
  d.failAt=d.remote=null
  correct(await d.load('download'))
  assert.equal(d.temporary,0)
})

test('本机文件、下载和缓存读取失败均不能冒充可用包，后续仍可重试',async()=>{
  const d=device()
  await assert.rejects(d.load('file',{...file,size:file.size-1}))
  await assert.rejects(d.load('file',{...file,arrayBuffer:async()=>{throw Error('文件不可读')}}))
  for(const mode of ['cache','download']){
    for(const op of ['ocrOpen','ocrPart']){
      d.failAt=op
      await assert.rejects(d.load(mode))
    }
    d.failAt=null
    d.remote=data.slice(1)
    await assert.rejects(d.load(mode))
  }
  assert.deepEqual([d.temporary,d.verified,d.commits],[0,0,0])
  correct(await d.load('file'))
  assert.equal(d.temporary,0)
})

test('取消优先于缓存失败，不返回包也不提示临时使用，取消后可重新加载',async()=>{
  const d=device()
  d.stopped=true
  assert.equal(await d.load('file'),null)
  for(const [mode,op] of [['file','ocrAppend'],['download','ocrPart'],['download','ocrFinish']]){
    d.stopped=false
    d.cancelAt=d.failAt=op
    assert.equal(await d.load(mode),null)
  }
  assert.equal(d.temporary,0)
  d.stopped=false
  d.cancelAt=d.failAt=null
  correct(await d.load('file'))
  assert.equal(d.temporary,0)
})

// 直接运行手机脚本里的桥接层，检查两个目录之间的切换及下载后临时读取。
function nativeBridge(){
  const source=readFileSync(join(__dirname,'../src/phone.txt'),'utf8')
  const bridge=source.slice(source.indexOf('function ocrBridge('),source.indexOf('/*NATIVE*/'))
  const files=new Map(),fail=new Set(),state={files,fail,temporary:0,downloads:0,body:data}
  const fm={
    libraryDirectory:()=>'library',cacheDirectory:()=>'cache',joinPath:(d,n)=>d+'/'+n,
    fileExists:key=>files.has(key),readString:key=>files.get(key),createDirectory(){},
    writeString(key,value){
      if(fail.has(key.split('/')[0]))throw Error('模拟无法缓存')
      files.set(key,value)
    },
    move(key,dest){files.set(dest,files.get(key));files.delete(key)},
    remove:key=>files.delete(key)
  }
  class Request{
    async load(){
      state.downloads++
      this.response={statusCode:200}
      return {toBase64String:()=>Buffer.from(state.body).toString('base64')}
    }
  }
  const window={onPhone:true,LocalOCR:{size:data.length,verify:bytes=>Buffer.from(bytes).equals(Buffer.from(data))}}
  state.reopen=()=>{
    const api=vm.runInNewContext(bridge+'\nocrBridge(new Promise(()=>{}))',{fm,Request})
    window.BookStore={post:api.handle}
    vm.runInNewContext(script,{window,atob,btoa})
    state.load=mode=>window.ModelPack.load(mode,file,undefined,undefined,()=>{state.temporary++})
  }
  state.reopen()
  return state
}

test('主目录写入失败时用备用目录，重开从缓存读取，无须联网',async()=>{
  const d=nativeBridge()
  d.fail.add('library')
  correct(await d.load('file'))
  assert.equal(d.temporary,0)
  assert.equal(d.files.size,2)
  for(const key of d.files.keys())assert.ok(key.startsWith('cache/Hezhang-OCR-v1/'))
  d.reopen()
  correct(await d.load('cache'))
  assert.equal(d.downloads,0)
})

test('下载完成后两个目录都不可写，仍校验临时包，损坏包不能使用',async()=>{
  const d=nativeBridge()
  d.fail.add('library')
  d.fail.add('cache')
  correct(await d.load('download'))
  assert.equal(d.temporary,1)
  assert.equal(await d.load('cache'),null)
  d.body=corrupt
  await assert.rejects(d.load('download'),/识别包不完整/)
  assert.equal(d.temporary,1)
  assert.equal(d.downloads,2)
  assert.equal(d.files.size,0)
})
