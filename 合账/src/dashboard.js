// 首页的玻璃装饰与统计图分开绘制。金额、图形和动画都不依赖外部资源。
function head(title){
  const branding=screen==='list'?'<span class="brandmark" aria-hidden="true"><i></i><i></i></span>':''
  return '<header>'+branding+'<h1>'+title+'</h1>'+(demo?btn('exit','退出演示','tag'):'')+'<span class="grow"></span>'+
    (screen==='import'?ibtn('help','CircleHelp','导入说明','glass') :
    btn('month',label(month)+icon('ChevronDown'),'period glass')+(screen==='list'?ibtn('search','Search','搜索','glass') : ''))+'</header>'
}
function render(){
  const item=(k,ic,text)=>btn(k,icon(ic)+text,screen===k?'active':'')
  nav.innerHTML='<div class="tabs glass">'+item('list','ReceiptText','明细')+item('stats','ChartPie','统计')+item('import','FileDown','导入')+item('more','CircleEllipsis','更多')+'</div>'+
    '<button data-act="manual" class="add" aria-label="记一笔">'+icon('Plus')+'</button>'
  const animate=main.dataset.view!==screen
  main.dataset.view=screen
  main.innerHTML=screen==='import'?importView():home()
  if(animate&&window.matchMedia('(prefers-reduced-motion:no-preference)').matches&&main.animate)
    main.animate([{opacity:.75,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:230,easing:'ease-out'})
}
function hero(rows,filtered=false){
  const t=totals(rows),title=filtered?'筛选后'+(names[kind]||'净支出'):'本月净支出'
  const value=cash(filtered&&kind?sum(rows,kind):t.net)
  const display=value.replace(/(-?¥)/,'<span>$1</span>').replace(/(\.\d\d)$/,'<em>$1</em>')
  const zone=(text,n)=>'<div><span>'+text+'</span><b>'+cash(n)+'</b></div>'
  const fig='<span class="orbit" aria-hidden="true"></span>'
  const art=screen==='list'?'<button type="button" class="model" data-act="stats" aria-label="查看收支统计">'+fig+'</button>':'<div class="model">'+fig+'</div>'
  return '<section class="wallet"><div class="hero"><span class="matrix" aria-hidden="true"></span>'+art+'<div class="label">'+title+ibtn('mask',masked?'EyeOff':'Eye',masked?'显示金额':'隐藏金额')+'</div>'+
    '<div class="total'+(value.length>9?' long':'')+'">'+display+'</div>'+
    '<div class="twocol">'+zone('收入',t.income)+zone('结余',t.balance)+'</div></div></section>'
}
function trend(rows){
  const n=new Date(+month.slice(0,4),+month.slice(5),0).getDate(),days=Array(n).fill(0)
  rows.forEach(r=>{if(r.kind==='expense')days[+r.date.slice(8,10)-1]+=r.cents})
  const peak=Math.max(...days)
  const bars=days.map((v,i)=>'<i class="'+(v&&!masked?(v===peak?'max':'spent'):'')+'" style="height:'+(v&&!masked?Math.max(6,v/peak*100):3)+'%" title="'+(i+1)+'日 '+cash(v)+'"></i>').join('')
  return '<section class="section trend"><div class="row"><h2 class="grow">每日支出</h2><small>'+(masked?'金额已隐藏':peak?'单日最高 '+cash(peak):'本月暂无支出')+'</small></div>'+
    '<div role="img" aria-label="每日支出" class="chart" style="grid-template-columns:repeat('+n+',1fr)">'+bars+
    [1,5,10,15,20,25,n].map(d=>'<span style="grid-column:'+d+';grid-row:2">'+d+'</span>').join('')+'</div></section>'
}
function inboxCard(){
  const count=pending.reduce((n,d)=>n+(d.rows?.length||1),0)
  const first=pending[0],r=first.rows?.[0]||first
  const sub=masked?'核对后计入收支':[(r.merchant||'待补充商户'),r.cents?cash(r.cents):'',count>1?'等':''].filter(Boolean).join('  ')
  return btn('inbox','<span class="scan">'+icon('ScanText')+'</span><span class="grow"><b>有 '+count+' 笔待核对</b><small>'+e(sub)+'</small></span><strong>去核对'+icon('ChevronRight')+'</strong>','inboxcard')
}
function welcome(){
  const start=window.onPhone?btn('quick',icon('Phone')+'<span class="grow"><b>操作按钮记账</b><small>'+(book.quickLimit?'已开启小额直接入账':'在付款成功页长按一次')+'</small></span>'+icon('ChevronRight'),'start'):''
  const load=btn('import',icon('FileDown')+'<span class="grow"><b>导入第一份账单</b><small>微信与支付宝 · 支持自动去重</small></span>'+icon('ChevronRight'),'start')
  return '<section class="welcome"><h2>'+(pending.length?'更多记账方式':'开始记账')+'</h2><div class="group">'+start+load+'</div>'+
    btn('demo','查看演示账本'+icon('ChevronRight'),'link demo')+'</section>'
}
