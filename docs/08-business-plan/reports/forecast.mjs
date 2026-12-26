import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
// MODEL
const scenarios=[
 {name:'Осторожный',roles:[2,4,4,5,5],traffic:[60,120,180,240,300],share:.12,ret:.63,conv:.008,churn:.13,team:[0,0.5,1,1,1],win:.1,loss:.06,start:13,mobile:0},
 {name:'Рабочий',roles:[4,8,10,12,12],traffic:[110,230,380,550,750],share:.25,ret:.74,conv:.02,churn:.08,team:[0,2,3,4,5],win:.15,loss:.035,start:7,mobile:25},
 {name:'Ускоренный',roles:[6,10,14,16,18],traffic:[150,330,540,750,950],share:.35,ret:.78,conv:.028,churn:.07,team:[0,3,4,5,6],win:.18,loss:.03,start:5,mobile:19}]
const defaults={price:9,biz:129,reach:1,rate:1,fee:.03,api:1,delay:0,cap:1000}
function run(s,p=defaults){
 let rows=[],roles=13,free=0,pro=0,teams=0,balance=0,low=0,lowMonth=0,reg=0,full=0,buffer=0,hit=null
 for(let m=1;m<=60;m++){
 const y=Math.floor((m-1)/12),t=(m-1)%12, span=y===0?9:12,j=y===0?Math.max(0,t-2):t+1
 const added=Math.floor(j*s.roles[y]/span)-Math.floor(Math.max(0,j-1)*s.roles[y]/span)
 roles+=added
 const newUsers=m<=3?0:Math.round((s.traffic[y]+(roles-13)*s.share*30)*p.reach)
 reg+=newUsers
 const selling=m>=s.start+p.delay,sub=selling?newUsers*s.conv*p.rate:0
 free=free*s.ret+newUsers-sub
 pro=pro*(1-s.churn)+sub
 const leads=m>=13+p.delay&&selling?s.team[y]:0
 teams=teams*(1-s.loss)+leads*s.win
 const cycles=selling&&m<=12&&m%3===0?1:0
 const b2c=pro*p.price,b2b=teams*p.biz,pilot=cycles*750,mrr=b2c+b2b,revenue=mrr+pilot
 const mau=free+pro,cloud=80+mau*.015+teams*1.5
 const ai=p.api*(100+added*20.8+roles*1.04)
 const mobile=s.mobile&&m>=s.mobile?(m<s.mobile+3?120:40):0
 const other=60,fees=p.fee*mrr+pilot*.20
 const outside=cloud+ai+mobile+other+fees
 const cost=2500+outside,net=revenue-cost
 balance+=net;full+=revenue-2500-p.cap
 if(balance<low){low=balance;lowMonth=m}
 buffer=Math.min(buffer,full)
 if(outside>p.cap&&hit===null)hit=m
 rows.push({m,roles,added,newUsers,reg,free,pro,mau,leads,teams,cycles,b2c,b2b,pilot,mrr,revenue,cloud,ai,mobile,other,fees,outside,room:p.cap-outside,cost,net,balance,full})
 }
 const first=fn=>rows.findIndex(fn)+1||null
 const stable=first((r,i)=>i<=57&&rows.slice(i,i+3).every(a=>a.mrr>=a.cost-a.pilot*.2))
 const covered=first((r,i)=>i<=57&&rows.slice(i,i+3).every(a=>a.mrr>=2500+p.cap))
 const returned=first((r,i)=>r.balance>=0&&rows.slice(i).every(a=>a.balance>=0))
 return {rows,stable,covered,returned,low,lowMonth,buffer,hit}
}
function annual(r){
 return [0,1,2,3,4].map(y=>{
 const a=r.rows.slice(y*12,y*12+12),end=a.at(-1),sum=k=>a.reduce((b,c)=>b+c[k],0)
 return {year:y+1,roles:end.roles,reg:end.reg,mau:end.mau,pro:end.pro,teams:end.teams,mrr:end.mrr,b2c:sum('b2c'),b2b:sum('b2b'),pilot:sum('pilot'),revenue:sum('revenue'),ai:sum('ai'),cost:sum('cost'),net:sum('net'),balance:end.balance}
 })
}
// END
const outputs=scenarios.map(s=>run(s))
for(const [i,r] of outputs.entries()){
 console.log(i,JSON.stringify({...r,rows:undefined}),Math.max(...r.rows.map(a=>a.outside)))
 for(const yr of annual(r))console.log(Object.values(yr).map(Math.round).join(' '))
}
const sensitivity=[
 ['Рабочий',{},{}],['Без платежей',{}, {delay:60}],['Старт позже на 6 месяцев',{},{delay:6}],['Половина регистраций',{},{reach:.5}],['Конверсия 1%',{conv:.01},{}],['Отток B2C 12%',{churn:.12},{}],['Без подписок команд',{win:0},{}],['Только команды и пилоты',{conv:0},{}],['Без новых профессий',{roles:[0,0,0,0,0]},{}],['Без мобильного приложения',{mobile:0},{}],['ИИ и поиск вдвое дороже',{},{api:2}],['Комиссии 15%',{},{fee:.15}],['Цена B2C $12 при прежней конверсии',{},{price:12}]]
const tests=sensitivity.map(([test,changes,vars])=>{
 const r=run({...scenarios[1],...changes},{...defaults,...vars})
 return {test,stable:r.stable,covered:r.covered,returned:r.returned,peak:-r.low,cap_exceeded:r.hit,mrr60:r.rows[59].mrr,balance60:r.rows[59].balance}
})
function csv(file,rows){
 const fmt=v=>typeof v==='number'?Number(v.toFixed(2)):v??''
 fs.writeFileSync(file+'.csv',[Object.keys(rows[0]),...rows.map(r=>Object.values(r).map(fmt))].map(a=>a.join(',')).join('\n')+'\n')
}
csv('forecast-60',outputs.flatMap((r,i)=>r.rows.map(row=>({scenario:scenarios[i].name,...row}))))
csv('annual-5',outputs.flatMap((r,i)=>annual(r).map(row=>({scenario:scenarios[i].name,...row}))))
csv('sensitivity',tests)
for(const r of outputs){
 if(r.hit||r.rows.length!==60)throw Error('budget')
 for(const [i,a] of r.rows.entries()){
 if(Math.abs(a.balance-(r.rows[i-1]?.balance||0)-a.revenue+a.cost)>.00001||a.mau>a.reg+.01||a.outside<0)throw Error('identity')
 }
}
const model=fs.readFileSync('forecast.mjs','utf8').split('// MODEL')[1].split('// END')[0]
if(fs.existsSync('forecast-template.html'))fs.writeFileSync('../AXIONA-60.html',fs.readFileSync('forecast-template.html','utf8').replace('/*MODEL*/',()=>model))
