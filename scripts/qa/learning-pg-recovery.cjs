// Local Playwright test. Run only with an isolated preview-pg.mjs cluster.
// The recovery scenario restarts this cluster. Run it separately from the route scenario.
const fs=require('node:fs');
const cluster=process.env.AXIONA_PRACTICE_PG;
if(!cluster || !/^\/private\/tmp\/axiona-preview-[a-zA-Z0-9]{6}$/.test(cluster) ||
   fs.realpathSync(cluster)!==cluster || fs.readFileSync(cluster+'/.axiona-preview','utf8')!==cluster)
  throw Error('A private AXIONA preview cluster is required');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {PrismaClient}=require('@prisma/client');
const dir=process.env.AXIONA_PRACTICE_PG;
const db=new PrismaClient({datasourceUrl:'postgresql://axiona_preview@localhost:5432/postgres?host='+encodeURIComponent(dir)});
const url='http://127.0.0.1:3100/dev/learning-route';
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
async function test(){
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const c=await b.newContext({viewport:{width:1280,height:850}});
 await c.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:3100/')?r.continue():r.abort());
 const p=await c.newPage();
 c.setDefaultTimeout(9000);
 const open=async page=>{await page.goto(url,{timeout:30000});await btn(page,'Начать занятие →').click();await page.getByRole('radio').first().waitFor()};
 try{
 await p.goto(url,{timeout:35000});await btn(p,'Начать занятие →').waitFor();
 await btn(p,'Только необходимое').click({timeout:1500}).catch(()=>{});
 await btn(p,'Начать занятие →').click();
 const q=await c.newPage();await open(q);
 const ref=(await c.cookies(url)).find(v=>v.name==='axiona_practice_preview').value;
 const check=async()=>{
 const [row]=await db.$queryRaw`SELECT payload FROM ds10_state WHERE payload->'record'->>'learnerRef'=${'observe-'+ref}`;
 return row.payload.record.positions['1.1'];
 };
 await p.getByRole('radio').nth(1).check();await btn(p,'Сохранить').click();await p.getByText('Черновик сохранён').waitFor();
 await q.getByRole('radio').nth(2).check();await btn(q,'Сохранить').click();await q.getByText(/В другой вкладке/).waitFor();
 assert.equal((await check()).draft.revision,1);
 console.log('PASS draft conflict, first revision intact');
 await q.waitForFunction(()=>document.activeElement?.id==='practice-alert' && document.activeElement.getBoundingClientRect().top>=0);
 await q.screenshot({path:'conflict.png'});
 if(await btn(q,'Загрузить сохранённый вариант').count()){
 await btn(q,'Загрузить сохранённый вариант').click();
 await q.waitForFunction(()=>document.querySelectorAll('input[type=radio]')[1]?.checked);
 assert.ok(await q.getByRole('radio').nth(1).isChecked());
 console.log('PASS conflict resolved');
 }else throw Error('no conflict recovery');
 await q.close();
 await btn(p,'Показать подсказку').click();await p.getByText(/Для зачёта понадобится/).waitFor();
 assert.equal((await check()).help.level,1);
 await db.$disconnect();
 execFileSync(process.execPath,[require('node:path').join(__dirname,'../learning/preview-pg.mjs'),'restart',process.env.PG_BIN,dir]);
 await p.reload();await btn(p,'Продолжить →').click();
 await p.getByRole('radio').nth(1).waitFor();assert.ok(await p.getByRole('radio').nth(1).isChecked());
 console.log('PASS PG restart, restored draft');
 if(!(await p.getByText(/Для зачёта понадобится/).count()))throw Error('lost help notice');
 await btn(p,'Проверить ответ →').click();await p.getByText('Верно с подсказкой').waitFor();
 await btn(p,'Попробовать ещё').click();await p.locator('#practice-result').waitFor({state:'hidden'});
 const {buildControlProgramFromRepo}=await import('../../src/methodology/v1/learning-functional/program.ts');
 const {buildBlindPackage}=await import('../../src/methodology/v1/learning-functional/review.ts');
 const {solveBlindPackageConcrete}=await import('../../src/methodology/v1/learning-functional/synthetic-solver.ts');
 const program=await buildControlProgramFromRepo(require('path').resolve(__dirname,'../..'));
 const variant=program.positions[0].variants[1];
 const answer=solveBlindPackageConcrete(buildBlindPackage({variant})).solution;
 const index=variant.task.params.options.findIndex(o=>answer.selectedOptionIds.includes(o.id));
 await p.getByRole('radio').nth(index).check();
 await btn(p,'Проверить ответ →').click();await btn(p,'Дальше →').waitFor();
 const state=await check();assert.equal(state.credited,true);
 assert.equal(Object.keys(state.attempts).length,2);
 console.log('PASS help, reserve, independent credit, 2 attempts');
 await p.reload();await btn(p,'Продолжить →').waitFor();
 await btn(p,'История').click();await p.getByRole('button',{name:/Признак успеха сценария/}).waitFor();
 console.log('PASS history after restart');
 }catch(e){await p.screenshot({path:'recovery-error.png'});console.log((await p.locator('body').innerText()).slice(0,350));throw e}
 finally{await db.$disconnect();await b.close()}
}
test().catch(e=>{console.log(String(e).slice(0,400));process.exitCode=1});
