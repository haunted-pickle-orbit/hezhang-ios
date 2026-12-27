const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const vm=require('node:vm')

const source=readFileSync(join(__dirname,'../src/ocr.js'),'utf8')
// 不依赖浏览器或模型文件。模拟同一行出现在两个检测区、第二段另有一笔金额。
async function device(){
  const state={tiles:0,lines:0,live:0,urls:0,canvases:[],enhanced:0}
  const window={}
  class Image{width=256;height=1024;async decode(){}}
  class Tensor{
    constructor(type,data,dims){state.live++;this.data=data;this.dims=dims}
    dispose(){state.live--}
  }
  function createElement(){
    const canvas={getContext:()=>ctx}
    state.canvases.push(canvas)
    const ctx={canvas,drawImage(){},clearRect(){},
      getImageData(x,y,w,h){
        const data=new Uint8ClampedArray(w*h*4)
        // 深色卡片上的白字。
        data.fill(255,4,8)
        return {data}
      },
      putImageData({data}){
        state.enhanced++
        assert.equal(data[0],255)
        assert.equal(data[4],0)
      }
    }
    return canvas
  }
  const ort={Tensor,env:{wasm:{}},InferenceSession:{create:async name=>({
    inputNames:['x'],outputNames:['y'],
    async run({x}){
      if(name==='det.onnx'){
        const [,,h,w]=x.dims,mask=new Float32Array(h*w)
        function mark(y){for(let k=y;k<y+10;k++)mask.fill(.9,k*w+40,k*w+90)}
        if(++state.tiles===1)mark(864)
        else{mark(96);mark(320)}
        return {y:new Tensor('float32',mask,[1,1,h,w])}
      }
      if(state.fail)throw Error('模拟识别失败')
      const digits=++state.lines===1?[1,2,3]:[3,2,1]
      const data=new Float32Array(3*5)
      digits.forEach((d,i)=>{data[i*5+d]=state.weak&&i===1 ? .45 : .98})
      return {y:new Tensor('float32',data,[1,3,5])}
    }
  })}}
  const JSZip={loadAsync:async()=>({file:name=>({async:async()=>name==='keys.txt'?'1\n.\n2':name})})}
  const URL={createObjectURL(){state.urls++;return 'blob:test'},revokeObjectURL(){state.urls--}}
  const sha256=()=>source.match(/const hash='(\w+)'/)[1]
  vm.runInNewContext(source,{window,document:{createElement},Image,ort,JSZip,URL,Blob,sha256,setTimeout})
  await window.LocalOCR.open({byteLength:window.LocalOCR.size})
  state.read=(...args)=>window.LocalOCR.read({},...args)
  state.released=()=>{
    assert.equal(state.urls,0)
    assert.equal(state.live,0)
    assert.ok(state.canvases.every(el=>el.width===0))
  }
  return state
}

test('默认仍单次识别，明确开启增强才逐段提取、同一行只保留一次',async()=>{
  const a=await device()
  assert.equal(await a.read(()=>false),'1.2')
  assert.deepEqual([a.tiles,a.enhanced,a.lines],[1,0,1])
  a.released()
  const b=await device()
  assert.equal(await b.read(()=>false,true),'1.2\n2.1')
  assert.deepEqual([b.tiles,b.enhanced,b.lines],[2,2,2])
  b.released()
})

test('增强识别不拼接低置信小数点两边的数字',async()=>{
  const d=await device()
  d.weak=true
  assert.equal(await d.read(()=>false,true),'□\n□')
  d.released()
})

test('中止不返回半截结果，异常同样释放画布、模型张量和临时网址',async()=>{
  const d=await device()
  assert.equal(await d.read(()=>d.lines>0,true),'')
  assert.equal(d.tiles,1)
  d.released()
  d.fail=true
  await assert.rejects(d.read(()=>false,true),/模拟识别失败/)
  d.released()
})
