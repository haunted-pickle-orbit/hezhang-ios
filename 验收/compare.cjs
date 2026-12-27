const {chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs')
const base=__dirname
;(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const p=await browser.newPage({viewport:{width:1262,height:1248},deviceScaleFactor:1})
  const html=fs.readFileSync(path.join(base,'..','合账.html'),'utf8')
  await p.route('http://localhost:32100/**',r=>r.fulfill({contentType:'text/html',body:r.request().url().endsWith('/show')?'<body style="margin:0;overflow:hidden"><div style="display:flex;width:860px;transform:scale(1.46744);transform-origin:top left"><iframe src="/first" style="width:430px;height:851px;border:0;border-right:1px solid #ddd"></iframe><iframe src="/second" style="width:430px;height:851px;border:0"></iframe></div>':html}))
  await p.goto('http://localhost:32100/show')
  for(const f of p.frames().slice(1)){await f.locator('[data-act=demo]').click();if(f.url().endsWith('second'))await f.locator('nav [data-act=import]').click()}
  await p.screenshot({animations:'disabled',path:path.join(base,'双屏实测.png')})
}finally{await browser.close()}
})()
