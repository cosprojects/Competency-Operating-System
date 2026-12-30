// Offline only. Aggregate the receipts, never use a model to score itself.
import fs from "node:fs";
import assert from "node:assert/strict";
const folder="local-axiona/DS-10/e1a/";
const load=name=>JSON.parse(fs.readFileSync(folder+name+".json","utf8"));
const entries=fs.readdirSync(folder).filter(x=>/^(grade-|plan\.|theory\.|generate-|blind-|audit-|lesson-review\.)/.test(x)&&x.endsWith(".json"))
  .map(x=>load(x.slice(0,-5))).sort((a,b)=>a.start.localeCompare(b.start));
const scores=load("observations");
assert.equal(scores.length,48);
const sum=(a,fn)=>a.reduce((n,r)=>n+fn(r),0);
const metrics=a=>{
  const sorted=a.map(r=>r.ms).sort((a,b)=>a-b);
  return {calls:a.length,peakUSD:+sum(a,r=>r.amount).toFixed(9),offPeakUSD:+sum(a,r=>r.offPeak).toFixed(9),
    hit:sum(a,r=>r.result.usage.cacheHitTokens),miss:sum(a,r=>r.result.usage.cacheMissTokens),output:sum(a,r=>r.result.usage.outputTokens),
    medianMs:(sorted[Math.floor((a.length-1)/2)]+sorted[Math.floor(a.length/2)])/2,p95Ms:sorted[Math.ceil(.95*a.length)-1]};
};
const types=["full_match_before_independence","revise","clarify"];
const models=[...new Set(scores.map(r=>r.model))].map(model=>{
  const rows=scores.filter(r=>r.model===model);
  const matrix=types.map(expected=>[...types,"technical"].map(action=>rows.filter(r=>r.expected===expected&&r.action===action).length));
  const errors=rows.filter(r=>r.action!==r.expected);
  const usage=metrics(entries.filter(r=>r.model===model&&r.id.startsWith("grade-")));
  return {model,matrix,correct:rows.length-errors.length,errors:errors.map(r=>r.id),criticalFalsePositive:matrix[1][0],
    unnecessaryPass:matrix[2][0],usage,avgUSD:usage.peakUSD/usage.calls};
});
const report={start:entries[0].start,latest:entries.at(-1).start,total:metrics(entries),
  grading:metrics(entries.filter(r=>r.id.startsWith("grade-"))),models,
  mismatches:scores.filter((r,i)=>i%2===0&&r.action!==scores[i+1].action).map(r=>r.id.slice(6,8)),
  technical:scores.filter(r=>r.action==="technical").length,
  credits:0,eligibleForAutomaticCredit:false,approvedForE1b:false};
fs.writeFileSync(folder+"summary.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report));
