// One authorized synthetic experiment. No user records, application credentials or source files in prompts.
import fs from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {PrismaClient} from "@prisma/client";
import {review63V11,review63V12} from "../../src/methodology/v1/learning-functional/deepseek-review.ts";
import {decideOpenStates,OPEN_CRITERIA} from "../../src/methodology/v1/learning-functional/open-review.ts";
const folder="local-axiona/DS-10/e1a/";
const digest=x=>createHash("sha256").update(x).digest("hex");
const goldText=fs.readFileSync(folder+"gold.json","utf8");
assert.equal(digest(goldText),"da9261ea82b1a5e3c8239387ef5ce902ddd15180aa755b8d419828c96afd3f5b");
const gold=JSON.parse(goldText);
const labels={C:"confirmed",V:"violation",U:"unknown"};
const expected=code=>decideOpenStates(Object.fromEntries(OPEN_CRITERIA.map((c,i)=>[c,labels[code[i]]])));
const folder11="local-axiona/DS-10/e1a-1/";
const newText=fs.readFileSync(folder11+"gold.json","utf8");
assert.equal(digest(newText),"0830137a128cc29e56eda7177428f4c63827cd5cae5e8f5e58209f67e6058cf0");
const fresh=JSON.parse(newText);
const pg=process.env.AXIONA_PRACTICE_PG;
const live=process.argv[2]==="--live-e1a-1-remainder";
let db;
import {createExperiment} from "./e1-budget.mjs";
async function evaluate({models,request,write},data,set,review=review63V11){
  const rows=[];
  for(const [n,[code,text]] of data.entries())for(let i=0;i<2;i++){
    const id=set+"-"+String(n+1).padStart(2,"0")+"-"+i;
    const row={id,model:models[i],expected:expected(code),code};
    try{
      const r=await review({kind:"live",chat:req=>request(id,i,req)},text);
      row.action=r.action;
      row.predicted=r.evidence.map(e=>e.state[0].toUpperCase()).join("");
      row.question=r.question;
    }catch(e){
      if(!fs.existsSync(folder11+id+".json"))throw e;
      row.action="technical";row.issue=e.message;
    }
    rows.push(row);write(set+"-observations.json",rows);
  }
}
async function main(){
  if(!live){console.log("Offline. Frozen synthetic set:",gold.length);return}
  assert.match(pg??"",/^\/private\/tmp\/axiona-preview-[a-zA-Z0-9]{6}$/);
  assert.equal(fs.readFileSync(pg+"/.axiona-preview","utf8"),pg);
  db=new PrismaClient({datasourceUrl:"postgresql://axiona_preview@localhost:5432/postgres?host="+encodeURIComponent(pg)});
  const [cluster]=await db.$queryRaw`SELECT current_setting('data_directory') AS dir`;
  assert.equal(cluster.dir,pg+"/data");
  const api=createExperiment({db,folder:folder11,live,prefix:"v11:"});
  if(["revised","clarified","bounded","scope","limits"].includes(process.argv[3])){const {revised}=await import("./e1a-1-revised.mjs");return revised(api)}
  if(process.argv[3]==="lesson"){
    const {retryLesson}=await import("./e1a-1-lesson.mjs");
    return retryLesson(api);
  }
  if(process.argv[3]==="v12"){
    const text=fs.readFileSync(folder11+"holdout.json","utf8");
    assert.equal(digest(text),"54c4697fc98bed7ae7d506d3436764052b4b5c1480f00323953109ec202516a3");
    await evaluate(api,JSON.parse(text),"holdout",review63V12);
    await evaluate(api,fresh,"repeat",review63V12);
    await evaluate(api,gold,"baseline",review63V12);
    return;
  }
  await evaluate(api,fresh,"fresh");
  await evaluate(api,gold,"regression");
}
try{await main()}catch(e){console.error(e.message.slice(0,130));process.exitCode=1}finally{await db?.$disconnect()}
