const fs=require('node:fs'),path=require('node:path'),L=require('lucide')
const to=path.join(__dirname,'vendor')
fs.mkdirSync(to,{recursive:true})
const ids='ChevronDown Eye EyeOff Search CircleEllipsis List Download ChartPie SlidersHorizontal CircleHelp Coffee Utensils ShoppingCart TrainFront Wallet Store Gamepad2 BookOpen Phone House ArrowLeftRight RotateCcw ReceiptText Gift Cross ChevronRight Banknote FileDown ShieldCheck Check X Plus ScanText FileUp Table2 LogOut'.split(' ')
const icons={}
for(const name of ids)icons[name]='<svg viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">'+L[name].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([k])=>k!=='key').map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>'
fs.writeFileSync(path.join(to,'icons.json'),JSON.stringify(icons))
for(const [k,n] of [['jszip/dist/jszip.min.js','jszip.min.js'],['jszip/LICENSE.markdown','JSZip-LICENSE.md'],['lucide/LICENSE','Lucide-LICENSE.txt']])fs.copyFileSync(require.resolve(k),path.join(to,n))
