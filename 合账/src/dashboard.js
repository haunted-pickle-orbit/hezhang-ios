const albumIcon='<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="3" width="16" height="15" rx="3"/><path d="M2.5 7v10a4 4 0 004 4h11M6 15l4-4 3 3 4-5 4 5"/><circle cx="11" cy="7.5" r="1.25"/></svg>'
const settingsIcon='<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-linejoin="round" fill="none"><path d="m10 2 4 0 .8 2.5 2 1.2 2.6-.6 2 3.5-1.8 2V13l1.8 2.2-2 3.5-2.6-.5-2 1.2L14 22h-4l-.8-2.6-2-1.2-2.6.5-2-3.5L4.4 13v-2.4l-1.8-2 2-3.5 2.6.6 2-1.2z"/><circle cx="12" cy="12" r="3.3"/></svg>'
// 装饰只在汇总区右侧，金额与日期始终用原生文本。
const folds=`<svg class="folds" aria-hidden="true" viewBox="0 0 240 160" preserveAspectRatio="none">
  <defs>
    <linearGradient id="aqua" x1=".25" y1="1" x2=".9" y2="0"><stop stop-color="#fff"/><stop offset=".55" stop-color="#97e5ff"/><stop offset="1" stop-color="#6d9dff"/></linearGradient>
    <linearGradient id="blue" x1=".2" y1=".6" x2=".95" y2="0"><stop stop-color="#eff9ff"/><stop offset=".46" stop-color="#96ceff"/><stop offset=".78" stop-color="#4d85ff"/><stop offset="1" stop-color="#6089ff"/></linearGradient>
    <linearGradient id="glass" x1=".25" y1="1" x2=".96" y2=".14"><stop stop-color="#fff"/><stop offset=".72" stop-color="#daf4ff"/><stop offset="1" stop-color="#a0cfff"/></linearGradient>
  </defs>
  <path fill="url(#aqua)" d="M5 128C146 99 114 -30 254 -14V168H5Z"/>
  <path fill="url(#blue)" d="M0 120C134 125 113 -4 245 8V170H0Z"/>
  <path fill="url(#glass)" d="M0 95C154 168 138 3 260 45V170H0Z"/>
  <path fill="url(#aqua)" d="M61 136C147 82 165 135 249 21V164H61Z"/>
  <path fill="url(#glass)" d="M0 143C153 93 154 161 258 54V165H0Z"/>
</svg>`
function accountMark(f){
  const i=Accounts.common.indexOf(f)
  const symbol=i===0?'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.9 14.1C3 13 2 11.4 2 9.4 2 5.9 5.5 3 10 3c3.7 0 6.9 2.1 7.7 5-5.2-.7-9.5 2.6-9.5 6.8l.1 1.1-1.4-.4L4 17z"/><path d="M19.8 19c1.4-.9 2.4-2.4 2.4-4.1 0-3.1-2.9-5.6-6.4-5.6-3.6 0-6.4 2.5-6.4 5.6s2.8 5.5 6.4 5.5c.9 0 1.6-.1 2.2-.4l2.6 1.3z"/><g fill="#fff"><circle cx="7" cy="8" r="1"/><circle cx="12" cy="8" r="1"/><circle cx="13.5" cy="14" r=".9"/><circle cx="18" cy="14" r=".9"/></g></svg>':
    i===1?'支':i===2||i===3?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"><path d="M2.5 9 12 3l9.5 6H2.5ZM6 12v5m6-5v5m6-5v5M3 20h18"/></svg>':icon('Wallet')
  return '<i aria-hidden="true" class="accountMark color'+i+'">'+symbol+'</i>'
}
function head(title){
  return '<header><span class="brandmark" aria-hidden="true"><i></i><i></i></span><h1>'+title+'</h1><span class="grow"></span>'+
    (screen==='import'?(demo?btn('exit','退出演示','tag'):''):monthControls()+(screen==='list'?ibtn('search','Search','搜索') : ''))+'</header>'
}
function render(){
  const item=(k,ic,text)=>btn(k,(k==='more'?settingsIcon:icon(ic))+text,screen===k?'active':'')
  nav.innerHTML='<div class="tabs">'+item('list','ReceiptText','明细')+item('stats','ChartPie','统计')+
    '<button data-act="manual" class="add" aria-label="记一笔">'+icon('Plus')+'</button>'+
    item('import','FileDown','导入')+item('more',null,'设置')+'</div>'
  nav.querySelector('.active')?.setAttribute('aria-current','page')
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
function periodReport(){
  if(month===nowMonth()||demo&&month==='2026-12')return Accounts.report(book,demo?new Date(2026,11,31,23,59,59):new Date())
  if(month>nowMonth())return {list:[],missing:[],sum:0,unknown:0,uncertain:0}
  return Accounts.report(book,new Date(+month.slice(0,4),Number(month.slice(5)),0,23,59,59),true)
}
function accountLines(report,rows,period){
  const current=new Map(report.list.map(r=>[r.funding,r]))
  const spent=new Map(Accounts.summary(rows).filter(g=>g.expense||g.refund).map(g=>[g.funding,g.expense-g.refund]))
  const keys=[...new Set([...Accounts.common,...current.keys(),...spent.keys(),...report.missing])].filter(f=>current.has(f)||spent.has(f)||report.missing.includes(f))
  if(!keys.length)return ''
  const row=f=>{
    const item=current.get(f)
    const title=accountMark(f)+e(Accounts.label(f,book))
    const available=item?(item.uncertain||item.estimated?'≈':'')+cash(item.value):'—'
    const net=spent.get(f)||0
    const value=masked?'••••':net<0?'+'+cash(-net):cash(net)
    return btn(spent.has(f)?'accountNet':'accountDetail','<span>'+title+'</span><b>'+available+'</b><b class="'+(net<0?'pos':'')+'">'+value+'</b>',
      'assetLine',f||unknown)
  }
  const visible=keys.filter(f=>current.has(f)),other=keys.filter(f=>!current.has(f))
  const extra=visible.length>=4&&other.length?'<details class="extraAccounts"><summary>其他扣款方式 · '+other.length+icon('ChevronRight')+'</summary>'+other.map(row).join('')+'</details>':other.map(row).join('')
  return '<div class="assetRows"><div class="assetLine assetHead"><span>账户</span><span>'+(month===nowMonth()?'当前余额':'月末余额')+'</span><span>'+period+'净支出</span></div>'+visible.map(row).join('')+extra+'</div>'
}
function hero(rows,filtered=false){
  const t=totals(rows),period=month===nowMonth()?'本月':Number(month.slice(5))+'月'
  const overview=screen==='list'&&!filtered&&!source
  const report=overview?periodReport():null
  const has=!!report?.list.length
  const partial=has&&(report.missing.length||report.unknown||report.uncertain||report.list.some(x=>x.estimated))
  const title=overview?(month===nowMonth()?'总资产':'月末总资产')+(partial?' · 部分估算':has?' · 估算':''):
    filtered?'筛选后'+(names[kind]||'净支出'):period+'净支出'
  const value=overview&&!has?'—':cash(has?report.sum:filtered&&kind&&kind!=='net'?sum(rows,kind):t.net)
  const display=value.replace(/(-?¥)/,'<span>$1</span>').replace(/(\.\d\d)$/,'<em>$1</em>')
  const zone=(text,n)=>'<div><span>'+text+'</span><b>'+cash(n)+'</b></div>'
  const size=value.length>13?' tiny':value.length>9?' long':''
  const extra=!overview?zone('收入',t.income)+zone('结余',t.balance):
    zone(period+'收入',t.income)+zone(period+(t.refund?'净支出':'支出'),t.net)+zone(period+'结余',t.balance)
  const wallet=btn('accounts',icon('Wallet')+'账户','openWallet')
  const info=overview&&!has?(month===nowMonth()?btn('photos',albumIcon+'识别余额','link syncLink','balances'):'没有可用的月末余额快照'):
    partial?(report.missing.length?'缺少 '+report.missing.length+' 个账户的余额，仅合计已知账户':'部分账户或时间未确认'):''

  return '<section class="summary"><div class="snapshot">'+folds+'<div class="cap">'+title+ibtn('mask',masked?'EyeOff':'Eye',masked?'显示金额':'隐藏金额')+
    '<span class="grow"></span>'+(demo?btn('exit','退出演示','tag'):'')+
    (month!==nowMonth()?btn('thismonth','回到本月','todayLink'):'')+(overview?wallet:'')+'</div>'+
    '<div class="total'+size+'">'+display+'</div><div class="twocol'+(overview?' periods':'')+'">'+extra+(overview?'':wallet)+'</div>'+
    (info?'<div class="assetNote">'+info+'</div>':'')+'</div>'+
    (overview?accountLines(report,rows,period):'')+(screen==='stats'?trend(rows):'')+'</section>'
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
  if(book.balances?.length)return '<section class="welcome">'+btn('photos',albumIcon+'<b>从相册导入账单</b>'+icon('ChevronRight'),'start')+'</section>'
  return '<section class="welcome">'+btn('photos',albumIcon+'<b>从相册导入</b>'+icon('ChevronRight'),'start')+
    btn('import',icon('FileDown')+'<b>导入第一份账单</b>'+icon('ChevronRight'),'start')+
    btn('demo','查看演示账本'+icon('ChevronRight'),'link demo')+'</section>'
}
