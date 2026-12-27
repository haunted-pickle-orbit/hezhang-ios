// PP-OCRv4, offline, one image and one recognition line in memory at a time.
;(()=>{
  'use strict'
  const hash='a423ae52c6c545eb043d40d8cd681f9f0a1134e4737766ab52376325543e873a'
  const size=17281240
  let runtime
  function verify(bytes){
    if(bytes.byteLength!==size||sha256(new Uint8Array(bytes))!==hash)throw Error('识别包不完整，请重新选择 hezhang-ocr-v1.zip。')
  }
  async function open(bytes){
    if(runtime)return
    verify(bytes)
    const zip=await JSZip.loadAsync(bytes)
    const wasm=URL.createObjectURL(new Blob([await zip.file('ort-wasm-simd.wasm').async('uint8array')],{type:'application/wasm'}))
    const options={executionProviders:['wasm'],graphOptimizationLevel:'all',enableMemPattern:false,enableCpuMemArena:false}
    let det
    try{
      ort.env.wasm.numThreads=1
      ort.env.wasm.proxy=false
      ort.env.wasm.simd=true
      ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':wasm}
      ort.env.logLevel='error'
      det=await ort.InferenceSession.create(await zip.file('det.onnx').async('uint8array'),options)
      const rec=await ort.InferenceSession.create(await zip.file('rec.onnx').async('uint8array'),options)
      const keys=['',...(await zip.file('keys.txt').async('string')).split('\n'),' ']
      runtime={det,rec,keys}
    }catch(err){
      if(det)await det.release()
      throw err
    }finally{URL.revokeObjectURL(wasm)}
  }
  function canvas(w,h){
    const el=document.createElement('canvas')
    el.width=w;el.height=h
    return el.getContext('2d',{willReadFrequently:true})
  }
  function tensor(ctx,width,detect){
    const {width:w,height:h}=ctx.canvas,data=ctx.getImageData(0,0,w,h).data
    const n=width*h,f=new Float32Array(n*3)
    const means=detect?[.485,.456,.406]:[.5,.5,.5],std=detect?[.229,.224,.225]:[.5,.5,.5]
    for(let i=0;i<3;i++){
      const m=means[i],s=std[i]
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)f[i*n+y*width+x]=(data[(y*w+x)*4+2-i]/255-m)/s
    }
    return new ort.Tensor('float32',f,[1,3,h,width])
  }
  async function run(session,input){
    try{return (await session.run({[session.inputNames[0]]:input}))[session.outputNames[0]]}
    finally{input.dispose?.()}
  }
  // Upright app screenshots. Find components in the shrunken detection mask, then
  // expand to the original line extent. The decoder never interprets a barcode.
  function rectangles(out,src){
    const [,,h,w]=out.dims,mask=out.data,queue=new Int32Array(w*h),found=[]
    for(let i=0;i<mask.length;i++){
      if(!(mask[i]>.31))continue
      let a=0,b=1,l=w,t=h,r=0,d=0,sum=mask[i]
      queue[0]=i;mask[i]=0
      while(a<b){
        const k=queue[a++],x=k%w,y=k/w|0
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);d=Math.max(d,y)
        for(let yy=Math.max(y-1,0);yy<=Math.min(y+1,h-1);yy++){
          for(let p=yy*w+Math.max(x-1,0),stop=yy*w+Math.min(x+1,w-1);p<=stop;p++){
            if(mask[p]>.31){sum+=mask[p];queue[b++]=p;mask[p]=0}
          }
        }
      }
      if(b<9||sum/b<.50||r-l<3||d-t<2||d-t>h*.21)continue
      const dy=d-t+1,dx=r-l+1,pad=Math.max(2,dy*dx/(dx+dy)*.8)
      const x1=Math.max(0,l-pad*1.14)*src.width/w,x2=Math.min(w,r+1+pad*1.14)*src.width/w
      const y1=Math.max(0,t-pad)*src.height/h,y2=Math.min(h,d+1+pad)*src.height/h
      found.push({x:x1,y:y1,w:x2-x1,h:y2-y1,cy:(y2+y1)/2})
    }
    return found.sort((a,b)=>a.cy-b.cy).slice(0,128)
  }
  async function readLine(src,box){
    const {x,y,w,h}=box,width=Math.min(1024,Math.max(12,Math.ceil(48*w/h)))
    const ctx=canvas(width,48)
    ctx.drawImage(src,x,y,w,h,0,0,width,48)
    const out=await run(runtime.rec,tensor(ctx,Math.max(320,width),false))
    const f=out.data,n=out.dims.at(-1)
    let last=-1,total=0,count=0,text=''
    for(let start=0;start<f.length;start+=n){
      let top=0
      for(let j=1;j<n;j++)if(f[top+start]<f[j+start])top=j
      if(top&&top!==last){text+=runtime.keys[top]||'';total+=f[top+start];count++}
      last=top
    }
    out.dispose?.()
    ctx.canvas.width=0
    return count&&total/count>=.58?text.trim():''
  }
  async function read(file,stopped=()=>false){
    if(!runtime)throw Error('请先载入离线识别包。')
    const url=URL.createObjectURL(file),img=new Image()
    let src
    try{
      img.src=url
      await img.decode()
      if(stopped())return ''
      if(!img.width||!img.height||img.width*img.height>40000000)throw Error('图片无法读取或尺寸过大。')
      const k=Math.min(1,3000/Math.max(img.width,img.height))
      const ctx=canvas(Math.round(img.width*k),Math.round(img.height*k))
      src=ctx.canvas
      ctx.drawImage(img,0,0,src.width,src.height)
      const scale=Math.min(1,1312/Math.max(src.width,src.height))
      const round=x=>Math.max(32,Math.round(x*scale/32)*32)
      const w=round(src.width),h=round(src.height),small=canvas(w,h)
      small.drawImage(src,0,0,w,h)
      const mask=await run(runtime.det,tensor(small,w,true)),boxes=rectangles(mask,src)
      mask.dispose?.();small.canvas.width=0
      const lines=[]
      for(const box of boxes){
        if(stopped())return ''
        const text=await readLine(src,box)
        if(!text)continue
        let line=lines.at(-1)
        if(!line||Math.abs(box.cy-line[0].cy)>Math.min(box.h,line[0].h)*.42){
          line=[];lines.push(line)
        }
        line.push({...box,text})
        if(lines.length%4===0)await new Promise(r=>setTimeout(r,0))
      }
      return lines.map(a=>a.sort((x,y)=>x.x-y.x).map(b=>b.text).join(' ')).join('\n')
    }finally{if(src)src.width=0;img.src='';URL.revokeObjectURL(url)}
  }
  window.LocalOCR={verify,open,read,ready:()=>!!runtime,size}
})()
