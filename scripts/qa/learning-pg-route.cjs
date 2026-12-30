// Local Playwright test. Run only with an isolated preview-pg.mjs cluster.
// The recovery scenario restarts this cluster. Run it separately from the route scenario.
const fs=require('node:fs');
const cluster=process.env.AXIONA_PRACTICE_PG;
if(!cluster || !/^\/private\/tmp\/axiona-preview-[a-zA-Z0-9]{6}$/.test(cluster) ||
   fs.realpathSync(cluster)!==cluster || fs.readFileSync(cluster+'/.axiona-preview','utf8')!==cluster)
  throw Error('A private AXIONA preview cluster is required');
const assert=require('node:assert/strict');
const {PrismaClient}=require('@prisma/client');
const synthetic=process.argv.includes('--synthetic');
const db=new PrismaClient({datasourceUrl:'postgresql://axiona_preview@localhost:5432/postgres?host='+encodeURIComponent(process.env.AXIONA_PRACTICE_PG)});
const {chromium}=require('playwright');
(async()=>{
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
try{
const p=await b.newPage({viewport:{width:1440,height:900}});
await p.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:3100/')?route.continue():route.abort());
p.on('pageerror',e=>console.log(e.message.slice(0,150)));
p.setDefaultTimeout(14000);
const btn=name=>p.getByRole('button',{name,exact:true});
const shot=async name=>{await p.waitForTimeout(300);console.log(name,await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]));await p.screenshot({path:name+'.png',fullPage:false})};
try{
await p.goto('http://127.0.0.1:3100/dev/learning-route',{timeout:35000});
await btn('Начать занятие →').waitFor();
await btn("Только необходимое").click({timeout:2000}).catch(()=>{});

const dir='../../src/methodology/v1/learning-functional/';
const {buildControlProgramFromRepo}=await import(dir+'program.ts');
const {buildBlindPackage}=await import(dir+'review.ts');
const {solveBlindPackageConcrete}=await import(dir+'synthetic-solver.ts');
const program=await buildControlProgramFromRepo(require('node:path').resolve(__dirname,'../..'));
await btn('Начать занятие →').click();
const seen=new Set();
for(const [i,pos] of program.positions.entries()){
 const v=pos.variants[0], q=v.task.params, f=v.format;
 const a=solveBlindPackageConcrete(buildBlindPackage({variant:v})).solution;
 const width=[1440,390,1024,320][i%4];
 await p.setViewportSize({width,height:820});
 await btn('Проверить ответ →').waitFor();
 const radio=p.locator('fieldset input');
 if(f==='quiz'||f==='comparison'){
   for(const [k,o] of q.options.entries())if((a.selectedOptionIds??[a.selectedOptionId]).includes(o.id))await radio.nth(k).check();
 }else if(f==='sequence'){
  const order=q.items.map(o=>o.id);
  for(const [k,id] of a.orderedIds.entries()){
    while(order.indexOf(id)>k){
     const at=order.indexOf(id);
     await p.locator('fieldset li').nth(at).locator('button').first().click();
     order.splice(at-1,0,...order.splice(at,1));
    }
  }
 }else if(f==='error_finding'){
  for(const [k,o] of [...q.items,...q.fixes].entries())if([...a.errorItemIds,a.fixId].includes(o.id))await radio.nth(k).check();
 }else await p.locator('fieldset textarea').fill(a.text);
 if(!seen.has(f)){await shot('exercise-'+f);seen.add(f)}
 if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('overflow '+pos.id);
 await btn('Проверить ответ →').click();
 await p.locator('#practice-result').waitFor();
 console.log(pos.id,f,await p.locator('#practice-result h3').first().innerText());
 if(i<program.positions.length-1)await btn('Дальше →').click();
}
const expected=synthetic?20:15;
await p.getByText(synthetic?'Компетенция освоена.':/На проверке — 5/).first().waitFor();
await shot(synthetic?'last-synthetic':'last-observe');
await btn('К маршруту').click();
await p.getByText(new RegExp(expected+' из 20 упражнений')).waitFor();
await p.reload();
await btn(synthetic?'Открыть историю':'К ответу').waitFor();
const cookie=(await p.context().cookies()).find(c=>c.name==='axiona_practice_preview');
const ref=(synthetic?'synthetic-':'observe-')+cookie.value;
const [row]=await db.$queryRaw`SELECT payload FROM ds10_state WHERE payload->'record'->>'learnerRef'=${ref}`;
const states=Object.values(row.payload.record.positions);
assert.equal(states.length,20);
assert.equal(states.filter(s=>s.credited).length,expected);
assert.equal(states.flatMap(s=>Object.values(s.attempts)).length,20);
assert.equal(row.payload.record.gradeId,null);
console.log('PASS PostgreSQL after reload',expected,'credited,',20-expected,'pending, no grade');
await shot(synthetic?'mastery':'pending');
}catch(e){console.log(String(e).slice(0,400), (await p.locator('body').innerText()).slice(0,500));await shot('failed');process.exitCode=1}
}finally{await db.$disconnect();await b.close()}
})()
