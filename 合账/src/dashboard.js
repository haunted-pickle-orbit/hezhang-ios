const albumIcon='<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="3" width="16" height="15" rx="3"/><path d="M2.5 7v10a4 4 0 004 4h11M6 15l4-4 3 3 4-5 4 5"/><circle cx="11" cy="7.5" r="1.25"/></svg>'
function head(title){
  return '<header><span class="brandmark" aria-hidden="true"><i></i><i></i></span><h1>'+title+'</h1><span class="grow"></span>'+
    (screen==='import'?(demo?btn('exit','退出演示','tag'):''):monthControls()+(screen==='list'?ibtn('search','Search','搜索') : ''))+'</header>'
}
function render(){
  const item=(k,ic,text)=>btn(k,icon(ic)+text,screen===k?'active':'')
  nav.innerHTML='<div class="tabs">'+item('list','ReceiptText','明细')+item('stats','ChartPie','统计')+item('import','FileDown','导入')+item('more','CircleEllipsis','设置')+'</div>'+
    '<button data-act="manual" class="add" aria-label="记一笔">'+icon('Plus')+'</button>'
  const animate=main.dataset.view!==screen
  main.dataset.view=screen
  main.innerHTML=screen==='import'?importView():home()
  const summary=main.querySelector('.summary')
  if(summary){
    // 只在金额区横滑翻月，日支出图仍可左右拖动。交给系统处理纵向滚动和边缘手势。
    let start,chart
    summary.addEventListener('touchstart',ev=>{
      const t=ev.touches[0]
      chart=!!ev.target.closest('.pulse')
      start=ev.touches.length===1&&(chart||ev.target.closest('.total,.twocol'))&&t.clientX>25&&t.clientX<innerWidth-25?t:null
    },{passive:true})
    // 拦住横向拖动的惯性手势，避免浏览器吞掉松手后的第一次点按。
    summary.addEventListener('touchmove',ev=>{
      if(!start||!ev.cancelable||ev.touches.length!==1)return
      const t=ev.touches[0]
      if(Math.abs(t.clientX-start.clientX)>Math.abs(t.clientY-start.clientY))ev.preventDefault()
    },{passive:false})
    summary.addEventListener('touchcancel',()=>{start=null},{passive:true})
    summary.addEventListener('touchend',ev=>{
      if(!start)return
      const t=ev.changedTouches[0],x=t.clientX-start.clientX,y=t.clientY-start.clientY
      start=null
      if(!chart&&!ev.touches.length&&Math.abs(x)>Math.max(55,Math.abs(y)*2)&&!panel.open)
        switchMonth(shiftMonth(x<0?1:-1))
    },{passive:true})
  }
  const pulse=main.querySelector('.pulse')
  if(pulse){
    const buttons=Array.from(pulse.querySelectorAll('button'))
    const output=by('dayValue')
    const show=i=>{
      const b=buttons[i]
      if(!b)return
      pulse.querySelector('.cursor')?.classList.remove('cursor')
      b.classList.add('cursor')
      output.textContent=b.getAttribute('aria-label')
    }
    const track=ev=>{
      const box=pulse.getBoundingClientRect()
      show(Math.max(0,Math.min(buttons.length-1,Math.floor((ev.clientX-box.left)/box.width*buttons.length))))
    }
    pulse.onpointerdown=ev=>{pulse.setPointerCapture(ev.pointerId);track(ev)}
    pulse.onpointermove=ev=>{if(pulse.hasPointerCapture(ev.pointerId))track(ev)}
    buttons.forEach((b,i)=>b.onclick=()=>show(i))
  }
  if(animate&&window.matchMedia('(prefers-reduced-motion:no-preference)').matches&&main.animate)
    main.animate([{opacity:.75,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:200,easing:'ease-out'})
}
function accountLines(report,rows,period){
  const current=new Map(report.list.map(r=>[r.funding,r]))
  const spent=new Map(Accounts.summary(rows).filter(g=>g.expense||g.refund).map(g=>[g.funding,g.expense-g.refund]))
  const keys=[...new Set([...Accounts.common,...current.keys(),...spent.keys()])].filter(f=>current.has(f)||spent.has(f))
  if(!keys.length)return ''
  const lines=keys.map(f=>{
    const item=current.get(f),i=Accounts.common.indexOf(f)
    const title='<i class="accountDot color'+(i<0?4:i)+'"></i>'+e(Accounts.label(f))
    const available=item?cash(item.value):'—'
    const net=spent.get(f)||0
    const value=masked?'••••':net<0?'+'+cash(-net):cash(net)
    return btn(spent.has(f)?'accountNet':'accountDetail','<span>'+title+'</span><b>'+available+'</b><b class="'+(net<0?'pos':'')+'">'+value+'</b>',
      'assetLine',f||unknown)
  }).join('')
  return '<div class="assetRows"><div class="assetLine assetHead"><span>账户</span><span>当前余额</span><span>'+period+'净支出</span></div>'+lines+'</div>'
}
function hero(rows,filtered=false){
  const t=totals(rows),period=month===nowMonth()?'本月':Number(month.slice(5))+'月'
  const overview=screen==='list'&&!filtered&&!source
  const report=overview?Accounts.report(book):null
  const has=!!report?.list.length
  const title=has?'总收入 · 当前余额估算':filtered?'筛选后'+(names[kind]||'净支出'):period+'净支出'
  const value=cash(has?report.sum:filtered&&kind&&kind!=='net'?sum(rows,kind):t.net)
  const display=value.replace(/(-?¥)/,'<span>$1</span>').replace(/(\.\d\d)$/,'<em>$1</em>')
  const zone=(text,n)=>'<div><span>'+text+'</span><b>'+cash(n)+'</b></div>'
  const size=value.length>13?' tiny':value.length>9?' long':''
  const extra=!overview?zone('收入',t.income)+zone('结余',t.balance):has?zone(period+'净支出',t.net):
    '<div><span>总收入</span>'+btn('photos','识别余额','link syncLink','balances')+'</div>'
  return '<section class="summary"><div class="cap">'+title+ibtn('mask',masked?'EyeOff':'Eye',masked?'显示金额':'隐藏金额')+
    '<span class="grow"></span>'+(demo?btn('exit','退出演示','tag'):'')+
    (month!==nowMonth()?btn('thismonth','回到本月','todayLink'):'')+'</div>'+
    '<div class="total'+size+'">'+display+'</div><div class="twocol">'+extra+btn('accounts',icon('Wallet')+'账户','openWallet')+'</div>'+
    (overview?accountLines(report,rows,period):'')+trend(rows)+'</section>'
}
function trend(rows){
  const n=new Date(+month.slice(0,4),+month.slice(5),0).getDate(),days=Array(n).fill(0)
  rows.forEach(r=>{if(r.kind==='expense'&&!masked)days[+r.date.slice(8,10)-1]+=r.cents})
  const peak=Math.max(...days),current=peak?days.lastIndexOf(peak):-1
  const bars=days.map((v,i)=>{
    const h=v?Math.max(1,Math.round(10*v/peak)):0
    return '<button aria-label="'+(i+1)+'日支出 '+cash(v)+'" class="'+(current===i?'cursor':'')+'"><i style="height:'+h*10+'%"></i></button>'
  }).join('')
  const dates=[1,5,10,15,20,25,n].map(d=>'<span style="grid-column:'+d+'">'+d+'</span>').join('')
  return '<div class="trend"><div class="row"><h2 class="grow">每日支出</h2><output id="dayValue">'+(masked?'金额已隐藏':peak?(current+1)+'日最高 '+cash(peak):'暂无支出')+'</output></div>'+
    '<div class="pulse" style="--days:'+n+'">'+bars+'</div><div class="axis" style="--days:'+n+'">'+dates+'</div></div>'
}
function inboxCard(){
  const count=pending.reduce((n,d)=>n+(d.rows?.length||1),0)
  const first=pending[0],r=first.rows?.[0]||first
  const sub=masked?'核对后计入收支':[(r.merchant||'待补充商户'),r.cents?cash(r.cents):'',count>1?'等':''].filter(Boolean).join('  ')
  return btn('inbox','<span class="scan">'+icon('ScanText')+'</span><span class="grow"><b>有 '+count+' 笔待核对</b><small>'+e(sub)+'</small></span><strong>去核对'+icon('ChevronRight')+'</strong>','inboxcard')
}
function welcome(){
  return '<section class="welcome">'+btn('photos',albumIcon+'<b>从相册导入</b>'+icon('ChevronRight'),'start')+
    btn('import',icon('FileDown')+'<b>导入第一份账单</b>'+icon('ChevronRight'),'start')+
    btn('demo','查看演示账本'+icon('ChevronRight'),'link demo')+'</section>'
}
