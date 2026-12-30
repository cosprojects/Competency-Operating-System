// Offline only. Preserve the original first-pass observations.
import fs from "node:fs";
import assert from "node:assert/strict";
import {parseSegments63,reconcile63} from "../../src/methodology/v1/learning-functional/deepseek-review.ts";
const dir="local-axiona/DS-10/e1a-1/";
const read=id=>JSON.parse(fs.readFileSync(dir+id+".json","utf8"));
const report={};
function stats(rows){
  const count=f=>rows.filter(f).length;
  return {total:rows.length,correct:count(r=>r.action===r.expected),exact:count(r=>r.predicted===r.code),
    technical:count(r=>r.action==="technical"),held:count(r=>r.action==="review_required"),
    falseMatch:count(r=>r.action==="full_match_before_independence"&&r.action!==r.expected),
    exceptions:rows.filter(r=>r.action!==r.expected||r.predicted!==r.code).map(r=>r.id)};
}
for(const name of ["fresh","regression","holdout","repeat","baseline"]){
  const raw=read(name+"-observations");
  assert.equal(raw.length,48);
  const separate=rows=>[0,1].map(m=>stats(rows.filter((_,i)=>i%2===m)));
  report[name]={original:separate(raw)};
  if(["fresh","regression"].includes(name))continue;
  const gold=read({holdout:"holdout",repeat:"gold",baseline:"../e1a/gold"}[name]);
  const joint=[],replay=[];
  for(const [n,[code,text]] of gold.entries()){
    const pair=raw.slice(n*2,n*2+2).map((r,i)=>{
      assert.equal(r.code,code);
      assert.equal(r.id,name+"-"+String(n+1).padStart(2,"0")+"-"+i);
      const receipt=read(r.id);
      const row={id:r.id,code,expected:r.expected};
      try{
        const result=parseSegments63(text,JSON.parse(receipt.result.content));
        replay.push({...row,...result,predicted:result.evidence.map(e=>e.state[0].toUpperCase()).join("")});
        return result;
      }catch(e){replay.push({...row,action:"technical",issue:e.message});return null}
    });
    const decision=reconcile63(...pair);
    joint.push({id:n+1,code,expected:raw[n*2].expected,...decision,
      predicted:decision.action==="review_required"?null:replay[n*2].predicted});
  }
  Object.assign(report[name],{offline:separate(replay),joint:stats(joint)});
  fs.writeFileSync(dir+name+"-offline.json",JSON.stringify({replay,joint},null,2));
}
fs.writeFileSync(dir+"summary.json",JSON.stringify(report,null,2));
for(const [name,data] of Object.entries(report))
  console.log(name,...[...data.original,...(data.offline??[]),data.joint].filter(Boolean).map(r=>[r.correct,r.exact,r.technical,r.held,r.falseMatch].join("/")),data.joint?.exceptions);
