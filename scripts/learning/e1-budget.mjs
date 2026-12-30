import fs from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServerTransport} from "../../src/methodology/v1/learning-automation/transport.ts";
import {withBudget} from "../../src/methodology/v1/learning-functional/postgres.ts";
const digest=x=>createHash("sha256").update(x).digest("hex");
export function createExperiment({db,folder,live,prefix}){
const models=["deepseek-flash","deepseek-v4-pro"];
const price=[[.003,.15,.60],[.022,.66,1.98]];
const usd=(i,hit,miss,out)=>price[i].reduce((sum,p,k)=>sum+p*[hit,miss,out][k],0)/1e6;
const limits={USD:{limitRunAmount:1,limitDayAmount:1,limitMonthAmount:1}};
const runKey="AXIONA-E1a-ux-user-flows-01";


const read=file=>JSON.parse(fs.readFileSync(folder+file,"utf8"));
const write=(file,obj)=>fs.writeFileSync(folder+file,JSON.stringify(obj,null,2)+"\n",{mode:0o600});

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
  const key=runKey+":"+prefix+id;
  await withBudget(db,limits,async ledger=>{
    if(prefix && ledger.state.records.filter(r=>r.runKey===runKey&&r.status==="committed"&&!r.id.includes(":v11:")).length!==69)throw Error("MISSING_PRIOR_LEDGER");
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
return {models,request,write};
}
