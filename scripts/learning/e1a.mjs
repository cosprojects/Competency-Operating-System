// One authorized synthetic experiment. No user records, application credentials or source files in prompts.
import fs from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {PrismaClient} from "@prisma/client";
import {withBudget} from "../../src/methodology/v1/learning-functional/postgres.ts";
import {createServerTransport} from "../../src/methodology/v1/learning-automation/transport.ts";
import {review63} from "../../src/methodology/v1/learning-functional/deepseek-review.ts";
import {decideOpenStates,OPEN_CRITERIA} from "../../src/methodology/v1/learning-functional/open-review.ts";
import {lesson} from "./e1a-lesson.mjs";
const folder="local-axiona/DS-10/e1a/";
const digest=x=>createHash("sha256").update(x).digest("hex");
const goldText=fs.readFileSync(folder+"gold.json","utf8");
assert.equal(digest(goldText),"da9261ea82b1a5e3c8239387ef5ce902ddd15180aa755b8d419828c96afd3f5b");
const gold=JSON.parse(goldText);
const labels={C:"confirmed",V:"violation",U:"unknown"};
const expected=code=>decideOpenStates(Object.fromEntries(OPEN_CRITERIA.map((c,i)=>[c,labels[code[i]]])));
const models=["deepseek-flash","deepseek-v4-pro"];
const price=[[.003,.15,.60],[.022,.66,1.98]];
const usd=(i,hit,miss,out)=>price[i].reduce((sum,p,k)=>sum+p*[hit,miss,out][k],0)/1e6;
const limits={USD:{limitRunAmount:1,limitDayAmount:1,limitMonthAmount:1}};
const runKey="AXIONA-E1a-ux-user-flows-01";
const pg=process.env.AXIONA_PRACTICE_PG;
const live=process.argv[2]==="--live-e1a-1usd";
const read=file=>JSON.parse(fs.readFileSync(folder+file,"utf8"));
const write=(file,obj)=>fs.writeFileSync(folder+file,JSON.stringify(obj,null,2)+"\n",{mode:0o600});
let db;
async function request(id,i,req){
  const file=id+".json";
  const model=models[i];
  const hash=digest(JSON.stringify([model,req]));
  if(fs.existsSync(folder+file)){
    const saved=read(file);assert.equal(saved.hash,hash,"input changed: "+id);
    return saved.result;
  }
  if(!live||!db||!process.env.DEEPSEEK_API_KEY||fs.existsSync(folder+"STOP"))throw Error("STOPPED");
  const start=new Date();
  const dayKey=start.toISOString().slice(0,10);
  const ceiling=Buffer.byteLength(req.system+req.user)+1024;
  if(ceiling>64000||req.maxTokens>4096)throw Error("LIMIT");
  const upperBound=usd(i,0,ceiling,req.maxTokens)*2;
  const key=runKey+":"+id;
  await withBudget(db,limits,async ledger=>{
    if(ledger.state.records.some(r=>r.id===key||r.status==="reserved"||r.status==="unknown"))throw Error("RECONCILE");
    await ledger.reserveAsync({id:key,runKey,currency:"USD",upperBound,dayKey,monthKey:dayKey.slice(0,7),tariffVersion:"v4-20261230"});
  });
  const transport=createServerTransport({mode:"live",config:{
    apiKey:process.env.DEEPSEEK_API_KEY,baseUrl:"https://api.deepseek.com",model,timeoutMs:90000,
    maxOutputTokens:req.maxTokens,temperature:0,allowNetwork:true,
    fetchImpl:(url,init)=>fetch(url,{...init,redirect:"error",body:JSON.stringify({...JSON.parse(init.body),
      thinking:{type:"disabled"},response_format:{type:"json_object"}})})
  }});
  let result,amount=null,offPeak=null;
  try{
    result=await transport.chat(req);
    const u=result.usage;
    if(!u||result.model!==model||!Object.values(u).every(n=>Number.isSafeInteger(n)&&n>=0)||
        u.cacheHitTokens+u.cacheMissTokens<1||u.cacheHitTokens+u.cacheMissTokens>ceiling||u.outputTokens>req.maxTokens)
      throw Error("USAGE_OR_MODEL");
    offPeak=usd(i,u.cacheHitTokens,u.cacheMissTokens,u.outputTokens);
    amount=offPeak*2;
    if(result.confirmedChargeAmount!=null){
      if(result.currency!=="USD"||!(result.confirmedChargeAmount>=0&&result.confirmedChargeAmount<=upperBound))throw Error("CHARGE");
      amount=result.confirmedChargeAmount;
    }
  }catch(e){
    await withBudget(db,limits,l=>l.commitAsync({id:key,amount:null,basis:"unknown"}));
    write("halt.json",{id,code:e.code??e.message,model:result?.model,usage:result?.usage});
    throw Error("UNKNOWN_COST_STOP");
  }
  const total=await withBudget(db,limits,async ledger=>{
    await ledger.commitAsync({id:key,amount,basis:result.confirmedChargeAmount!=null?"confirmed_charge":"usage_calculated"});
    return ledger.totalsFor({currency:"USD",runKey,dayKey,monthKey:dayKey.slice(0,7)}).run;
  });
  write(file,{id,hash,model,start:start.toISOString(),ms:Date.now()-start,upperBound,amount,offPeak,result});
  console.log(id,total.toFixed(6),total>=.8?"WARN80":"");
  return result;
}
async function evaluate(){
  const rows=[];
  for(const [n,[code,text]] of gold.entries())for(let i=0;i<2;i++){
    const id="grade-"+String(n+1).padStart(2,"0")+"-"+i;
    const row={id,model:models[i],expected:expected(code),code};
    try{
      const r=await review63({kind:"live",chat:req=>request(id,i,req)},text);
      row.action=r.action;
      row.predicted=r.evidence.map(e=>e.state[0].toUpperCase()).join("");
    }catch(e){
      if(!fs.existsSync(folder+id+".json"))throw e;
      row.action="technical";row.issue=e.message;
    }
    rows.push(row);write("observations.json",rows);
  }
}
async function main(){
  if(!live){console.log("Offline. Frozen synthetic set:",gold.length);return}
  assert.match(pg??"",/^\/private\/tmp\/axiona-preview-[a-zA-Z0-9]{6}$/);
  assert.equal(fs.readFileSync(pg+"/.axiona-preview","utf8"),pg);
  db=new PrismaClient({datasourceUrl:"postgresql://axiona_preview@localhost:5432/postgres?host="+encodeURIComponent(pg)});
  const [cluster]=await db.$queryRaw`SELECT current_setting('data_directory') AS dir`;
  assert.equal(cluster.dir,pg+"/data");
  await evaluate();
  await lesson(request,write,{legacy:true});
}
try{await main()}catch(e){console.error(e.message.slice(0,130));process.exitCode=1}finally{await db?.$disconnect()}
