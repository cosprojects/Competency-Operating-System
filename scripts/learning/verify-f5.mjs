// Standalone integration test. No existing DATABASE_URL or cluster is used.
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { initializeFunctionalStore, registerEdition, withLearner, withBudget } from "../../src/methodology/v1/learning-functional/postgres.ts";
import { buildControlProgramFromRepo } from "../../src/methodology/v1/learning-functional/program.ts";
import { PublicLearningRouteService } from "../../src/methodology/v1/learning-functional/route.ts";
import { buildBlindPackage } from "../../src/methodology/v1/learning-functional/review.ts";
import { solveBlindPackageConcrete } from "../../src/methodology/v1/learning-functional/synthetic-solver.ts";

const context = {authenticatedLearnerRef:"SYN-F5", professionId:"it.uxui",gradeId:null,programEdition:"1.0.0"};
const limits = { USD: {limitRunAmount:1,limitDayAmount:1,limitMonthAmount:1} };
const period = { currency:"USD",runKey:"run",dayKey:"2026-12-29",monthKey:"2026-12" };
async function worker(db, mode, id) {
  const learn = fn => withLearner(db, context, fn);
  if (mode === "seed") {
    await initializeFunctionalStore(db);
    const program = await buildControlProgramFromRepo(process.cwd());
    await registerEdition(db,program);
    await assert.rejects(registerEdition(db,{...program,language:"other"}), /EDITION_CONFLICT/);
    await registerEdition(db,{...program,spec:{...program.spec,professionId:"synthetic-second"}});
    await learn(async service => {
      const opened = await service.openLesson(context,{positionId:"1.1"});
      assert.ok(opened.ok);
      const saved = await service.saveDraft(context,{positionId:"1.1",draftText:"synthetic",expectedRevision:null,
        variantVersion:opened.variant.variantVersion,variantId:opened.variant.variantId});
      assert.ok(saved.ok);
      assert.ok((await service.openHelp(context,{positionId:"1.1",level:1})).ok);
      await service.setGoalPaused(context,{paused:true,reason:"break"});
      await service.setAnalyticsConsent(context,false);
    });
    return "seed";
  }
  if (mode === "restore") {
    await learn(async (service,program) => {
      const opened = await service.openLesson(context,{positionId:"1.1"});
      assert.equal(opened.variant.variantId,program.positions[0].variants[0].id);
      assert.equal(opened.draft.text,"synthetic");
      assert.equal(opened.help.level,1);
      assert.equal(opened.paused,true);
      const route = new PublicLearningRouteService({service,program});
      assert.equal((await route.resume(context)).route.progress.currentPositionId,"1.1");
      await service.setGoalPaused(context,{paused:false,reason:"continue"});
      assert.deepEqual(await service.getAnalyticsEvents(context),[]);
    });
    for (const delta of [{gradeId:"junior"},{gradeId:"middle"},{authenticatedLearnerRef:"SYN-B"},{professionId:"synthetic-second"}]) {
      const other={...context,...delta};
      await withLearner(db,other,async s=>{
        assert.equal(await s.getScopedState(other),null);
        await s.setGoalPaused(other,{paused:true,reason:"isolated"});
      });
    }
    await assert.rejects(learn(async s=>{
      await s.setGoalPaused(context,{paused:true,reason:"rollback"});
      throw new Error("ROLLBACK_TEST");
    }), /ROLLBACK_TEST/);
    await learn(async s=>assert.equal((await s.getScopedState(context)).goalPaused,false));
    return "restored";
  }
  if (mode === "draft") return learn(async (service,program)=>{
    const result=await new PublicLearningRouteService({service,program}).saveDraft(context,
      {positionId:"1.1",draftText:id,expectedRevision:1});
    return result.ok ? "saved" : result.error;
  });
  if (mode === "budget") {
    try {
      await withBudget(db,limits,ledger=>ledger.reserveAsync({...period,id,upperBound:0.6}));
      return "reserved";
    } catch(e) { if(e.name!=="BudgetBlockedError")throw e; return e.code; }
  }
  if (mode === "submit") return learn(async (service,program)=>{
    const variant=program.positions[0].variants[0];
    const response=solveBlindPackageConcrete(buildBlindPackage({variant})).solution;
    const result=await service.submit(context,{positionId:"1.1",submissionKey:"one",payload:{response}});
    assert.ok(result.ok);
    assert.equal(result.state,"correct_with_help");
    return result.replayed ? "replay" : "submitted";
  });
  if (mode === "path") {
    for (const isolatedSyntheticTestMode of [false,true]) {
      const learner = {...context,authenticatedLearnerRef:"SYN-path-"+isolatedSyntheticTestMode};
      for(let i=0;i<20;i++){
        await withLearner(db,learner,async(service,program)=>{
          const route = new PublicLearningRouteService({service,program,isolatedSyntheticTestMode});
          const position = program.positions[i];
          const before = await route.getRoute(learner);
          assert.equal(before.route.progress.currentPositionId,position.id);
          const opened = await route.openPosition(learner,position.id);
          assert.ok(opened.ok);
          const response = solveBlindPackageConcrete(buildBlindPackage({variant:position.variants[0]})).solution;
          const result = await route.submitPosition(learner,{positionId:position.id,submissionKey:"path-"+i,response});
          assert.ok(result.ok);
        });
      }
    }
    return "path";
  }
  if (mode === "check-path") {
    for(const isolatedSyntheticTestMode of [false,true]){
      const learner = {...context,authenticatedLearnerRef:"SYN-path-"+isolatedSyntheticTestMode};
      await withLearner(db,learner,async(service,program)=>{
        const route = new PublicLearningRouteService({service,program,isolatedSyntheticTestMode});
        const {route:view}=await route.getRoute(learner);
        assert.equal(view.progress.positionsCredited,isolatedSyntheticTestMode ? 20 : 15);
        assert.equal(view.progress.positionsAwaitingReview,isolatedSyntheticTestMode ? 0 : 5);
        assert.equal(view.mastered,isolatedSyntheticTestMode);
        assert.equal(view.gradeAwarded,false);
        if(isolatedSyntheticTestMode){
          assert.equal(view.progress.lessonsCompleted,8);
          assert.equal(view.progress.stagesCompleted,5);
        }
      });
    }
    return "path-restored";
  }
  if (mode === "final") {
    await learn(async (service,program)=>{
      const state=await service.getScopedState(context);
      const pos=state.positions["1.1"];
      assert.equal(pos.draft.revision,2);
      assert.equal(Object.keys(pos.attempts).length,1);
      const conflict=await service.submit(context,{positionId:"1.1",submissionKey:"one",payload:{response:{selectedOptionIds:[]}}});
      assert.equal(conflict.error,"IDEMPOTENCY_CONFLICT");
      const reopened=await service.openLesson(context,{positionId:"1.1"});
      const variant=program.positions[0].variants[1];
      assert.equal(reopened.variant.variantId,variant.id);
      const response=solveBlindPackageConcrete(buildBlindPackage({variant})).solution;
      const route=new PublicLearningRouteService({service,program});
      const result=await route.submitPosition(context,{positionId:"1.1",submissionKey:"two",response});
      assert.equal(result.credit.credited,true);
      assert.equal(result.route.progress.currentPositionId,"1.2");
    });
    await withBudget(db,limits,async ledger=>assert.equal(ledger.totalsFor(period).run,0.6));
    return "verified";
  }
  throw new Error("Unknown test");
}

if (process.argv[2] === "--worker") {
  const [, , , dir, mode, id]=process.argv;
  assert.match(dir,/^\/private\/tmp\/axiona-f5-[A-Za-z0-9]+$/);
  const db=new PrismaClient({datasourceUrl:"postgresql://axiona_f5@localhost:5432/postgres?host="+encodeURIComponent(dir)});
  try {
    const [cluster]=await db.$queryRaw`SELECT current_setting('data_directory') AS dir`;
    assert.equal(cluster.dir,join(dir,"data"));
    console.log(await worker(db,mode,id));
  } finally { await db.$disconnect(); }
} else {
  assert.ok(process.argv[2],"Pass the path to the PostgreSQL bin directory");
  const bin=resolve(process.argv[2]);
  const dir=mkdtempSync("/private/tmp/axiona-f5-");
  const data=join(dir,"data");
  const env={PATH:process.env.PATH, HOME:dir,LC_ALL:"C",TMPDIR:dir};
  const pg=(name,...args)=>execFileSync(join(bin,name),args,{env,stdio:["ignore","pipe","inherit"]});
  const ctl=(...args)=>pg("pg_ctl","-D",data,"-w","-t","30",...args);
  const start=()=>ctl("-l",join(dir,"pg.log"),"-o","-k "+dir+" -c listen_addresses=''","start");
  const child=async (mode,id="")=>{
    const {stdout}=await promisify(execFile)(process.execPath,["--experimental-strip-types",fileURLToPath(import.meta.url),"--worker",dir,mode,id],{env,timeout:30000});
    return stdout.trim();
  };
  let running=false;
  try {
    console.log(pg("postgres","--version").toString().trim());
    pg("initdb","-D",data,"-U","axiona_f5","--auth-local=trust","--auth-host=reject","-E","UTF8","--no-locale");
    start(); running=true;
    assert.equal(await child("seed"),"seed");
    ctl("-m","fast","stop"); running=false;
    start(); running=true;
    assert.equal(await child("restore"),"restored");
    console.log("PASS restart, edition, draft, help, pause, 2 professions, grades, accounts, rollback");
    for(const [mode,expected] of [["draft",["saved","DRAFT_CONFLICT"]],["budget",["reserved","BUDGET_LIMIT"]],["submit",["submitted","replay"]]]) {
      const results=await Promise.all([child(mode,"A"),child(mode,"B")]);
      assert.deepEqual(results.sort(),expected.sort());
      console.log("PASS",mode,results.join(" + "));
    }
    assert.equal(await child("final"),"verified");
    console.log("PASS independent replacement, one credit, next position, budget 0.60/1.00");
    assert.equal(await child("path"),"path");
    ctl("-m","fast","stop"); running=false;
    start(); running=true;
    assert.equal(await child("check-path"),"path-restored");
    console.log("PASS second restart: observe 15 credited + 5 pending, isolated 20/20, 8 lessons, 5 stages, no grade");
  } finally {
    if(running)ctl("-m","fast","stop");
    rmSync(dir,{recursive:true,force:true});
  }
}
