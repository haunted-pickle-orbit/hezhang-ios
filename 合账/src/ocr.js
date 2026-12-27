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
      found.push({x:x1,y:y1,w:x2-x1,h:y2-y1,cy:(y2+y1)/2,detectionConfidence:sum/b})
    }
    return found.sort((a,b)=>a.cy-b.cy).slice(0,128)
  }
  async function readLine(src,box,enhanced){
    const {x,y,w,h}=box,width=Math.min(1024,Math.max(12,Math.ceil(48*w/h)))
    const ctx=canvas(width,48)
    let out
    try{
      ctx.drawImage(src,x,y,w,h,0,0,width,48)
      out=await run(runtime.rec,tensor(ctx,Math.max(320,width),false))
      const f=out.data,n=out.dims.at(-1)
      let last=-1,total=0,count=0,text='',numberConfidence=null
      for(let start=0;start<f.length;start+=n){
        let top=0
        for(let j=1;j<n;j++)if(f[top+start]<f[j+start])top=j
        if(top&&top!==last){
          const char=runtime.keys[top]||'',score=f[top+start]
          if(/[0-9０-９.,，．]/.test(char))numberConfidence=Math.min(numberConfidence??1,score)
          text+=char;total+=score;count++
        }
        last=top
      }
      // 保留同框的账户名、交易状态等字样，但不补猜低置信的数字或小数点。
      const confidence=count?total/count:0
      if(enhanced&&/[0-9０-９]/.test(text)&&(numberConfidence<.55||confidence<.75))
        text=text.replace(/[0-9０-９.,，．]+/g,'□')
      else if(confidence<.58)return null
      return text.trim()?{text:text.trim(),confidence,numberConfidence}:null
    }finally{out?.dispose?.();ctx.canvas.width=0}
  }
  // 同屏常有浅底黑字与深色卡片白字。每个小区取最常见的底色，按文字与底色
  // 的通道差提亮背景。不做二值化，保留小数点和抗锯齿边缘。
  function contrast(ctx){
    const {width:w,height:h}=ctx.canvas,image=ctx.getImageData(0,0,w,h),data=image.data
    const hist=new Uint16Array(32)
    for(let y=0;y<h;y+=32)for(let x=0;x<w;x+=32){
      hist.fill(0)
      let peak=0,bg=0
      for(let j=y;j<y+32;j++)for(let i=(j*w+x)*4,end=i+128;i<end;i+=4){
        const bin=(data[i]+2*data[i+1]+data[i+2])>>5
        if(++hist[bin]>peak){peak=hist[bin];bg=i}
      }
      const r=data[bg],g=data[bg+1],b=data[bg+2]
      for(let j=y;j<y+32;j++)for(let i=(j*w+x)*4,end=i+128;i<end;i+=4){
        const diff=Math.max(Math.abs(data[i]-r),Math.abs(data[i+1]-g),Math.abs(data[i+2]-b))
        data[i]=data[i+1]=data[i+2]=255-Math.max(0,diff-4)*1.7
      }
    }
    ctx.putImageData(image,0,0)
  }
  async function detect(ctx,src){
    const mask=await run(runtime.det,tensor(ctx,ctx.canvas.width,true))
    try{return rectangles(mask,src)}finally{mask.dispose?.()}
  }
  // 保留原图像素坐标。同行按中心距分组，纵向仅关联有水平投影重叠的文字框，
  // 避免把左侧的“收付款”错当成右侧钱包金额的标签。
  function layout(input,width,height){
    const groups=[]
    const ordered=input.map(b=>({...b,cx:b.x+b.w/2,cy:b.y+b.h/2})).sort((a,b)=>a.cy-b.cy||a.x-b.x)
    for(const b of ordered){
      let row=groups.at(-1)
      if(!row||b.cy-row[0].cy>Math.min(b.h,row[0].h)*.45){
        row=[]
        groups.push(row)
      }
      row.push(b)
    }
    const boxes=[]
    const rows=groups.map((group,row)=>{
      group.sort((a,b)=>a.x-b.x)
      const ids=group.map((b,column)=>{
        const id=boxes.length
        Object.assign(b,{id,row,column,left:column?id-1:null,right:column+1<group.length?id+1:null,
          above:null,below:null})
        boxes.push(b)
        return id
      })
      return {ids,text:group.map(b=>b.text).join(' ')}
    })
    // 相邻行有多列时，优先对齐垂直距离较近且列中心接近的框。
    for(const b of boxes){
      let above=Infinity,below=Infinity
      for(const a of boxes){
        if(a.row===b.row)continue
        const overlap=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)
        if(overlap<.3*Math.min(a.w,b.w))continue
        const score=Math.abs(a.cy-b.cy)+.25*Math.abs(a.cx-b.cx)
        if(a.row<b.row&&score<above){above=score;b.above=a.id}
        if(a.row>b.row&&score<below){below=score;b.below=a.id}
      }
    }
    return {width,height,boxes,rows,text:rows.map(r=>r.text).join('\n')}
  }
  async function readBoxes(src,boxes,stopped,blocks,enhanced=false,offset=0){
    for(const box of boxes){
      if(stopped())return
      const result=await readLine(src,box,enhanced)
      if(!result)continue
      blocks.push({...box,...result,y:box.y+offset})
      if(blocks.length%4===0)await new Promise(r=>setTimeout(r,0))
    }
  }
  // 备用识别按屏宽而非长边缩放，从原图直接分段取样。单个检测区的两边
  // 均为 32 的倍数；重叠区按文字中心归属，避免重读或在边缘截断金额。
  async function readTiles(img,stopped,blocks){
    const scale=Math.min(1.75,864/img.width,6208/img.height)
    const round=n=>Math.max(32,Math.round(n*scale/32)*32)
    const w=round(img.width),height=round(img.height),h=Math.min(height,1024)
    const count=height<=h?1:1+Math.ceil((height-h)/(h-160))
    // 分段起点对齐检测网格，让重叠区内的同一行采用相同的背景取样。
    const start=i=>count===1?0:Math.round(i*(height-h)/(count-1)/32)*32
    const ctx=canvas(w,h)
    try{
      let remaining=128
      for(let i=0;i<count&&remaining>0;i++){
        if(stopped())return
        const offset=start(i),top=i===0?0:(h+start(i-1)-offset)/2
        const bottom=i===count-1?h:(h+start(i+1)-offset)/2
        ctx.clearRect(0,0,w,h)
        ctx.drawImage(img,0,offset*img.height/height,img.width,h*img.height/height,0,0,w,h)
        contrast(ctx)
        const boxes=(await detect(ctx,ctx.canvas)).filter(b=>b.cy>=top&&b.cy<bottom).slice(0,remaining)
        remaining-=boxes.length
        await readBoxes(ctx.canvas,boxes,stopped,blocks,true,offset)
        await new Promise(r=>setTimeout(r,0))
      }
      return {width:w,height}
    }finally{ctx.canvas.width=0}
  }
  async function read(file,stopped=()=>false,enhanced=false,onLayout){
    if(!runtime)throw Error('请先载入离线识别包。')
    const url=URL.createObjectURL(file),img=new Image()
    let src
    try{
      img.src=url
      await img.decode()
      if(stopped())return ''
      if(!img.width||!img.height||img.width*img.height>40000000)throw Error('图片无法读取或尺寸过大。')
      const blocks=[]
      let size
      if(enhanced===true)size=await readTiles(img,stopped,blocks)
      else{
        const k=Math.min(1,3000/Math.max(img.width,img.height))
        const ctx=canvas(Math.round(img.width*k),Math.round(img.height*k))
        src=ctx.canvas
        ctx.drawImage(img,0,0,src.width,src.height)
        const scale=Math.min(1,1312/Math.max(src.width,src.height))
        const round=x=>Math.max(32,Math.round(x*scale/32)*32)
        const w=round(src.width),h=round(src.height),small=canvas(w,h)
        let boxes
        try{
          small.drawImage(src,0,0,w,h)
          boxes=await detect(small,src)
        }finally{small.canvas.width=0}
        await readBoxes(src,boxes,stopped,blocks)
        size=src
      }
      if(stopped())return ''
      const sx=img.width/size.width,sy=img.height/size.height
      const page=layout(blocks.map(b=>({...b,x:b.x*sx,y:b.y*sy,w:b.w*sx,h:b.h*sy})),img.width,img.height)
      // 回调随单张图结束释放，缓存仍然只保存模型。旧调用方继续收到字符串。
      onLayout?.(page)
      return page.text
    }finally{if(src)src.width=0;img.src='';URL.revokeObjectURL(url)}
  }
  window.LocalOCR={verify,open,read,layout,ready:()=>!!runtime,size}
})()
