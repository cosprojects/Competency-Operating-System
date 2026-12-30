"use client";
import { useEffect, useRef, useState } from "react";
import type { PublicLearningRouteService, PublicRouteView, PublicAttemptResultDto } from "../../../../../../src/methodology/v1/learning-functional/route.ts";
import { practice, type Command } from "./actions";
import { Exercise, initialAnswer, type Answer } from "./Exercise";
import s from "./Practice.module.css";

type Lesson = Extract<Awaited<ReturnType<PublicLearningRouteService["openPosition"]>>, {ok:true}>["lessonView"];
type Model = {route:PublicRouteView; topic:string; profession:string; kinds:Record<string,string>};
type Result = Pick<PublicAttemptResultDto,"state"|"checks"|"explanation"|"credit">;
const tabs = ["Сейчас","Дальше","Сохранённое","История"];
const states = { credited:"Пройдено", awaiting_review:"На проверке", needs_revision:"Нужно исправить",
  in_progress:"Начато", not_started:"", needs_clarification:"Уточни ответ" };

function Reading({view}:{view:Lesson}) {
  const theory = view.theory as {status:string; principle:string; conditionFacts:string[]; sections:{title:string;text?:string}[]} | null;
  const materials = view.materials as {allowed:{title:string;url:string}[]} | null;
  const links = materials?.allowed.filter(a => /^https?:\/\//.test(a.url)) ?? [];
  return <details className={s.read}><summary>Теория и материалы</summary>
    {theory?.status === "needs_fragment" ? <p>Теория готовится. Пока можно изучить условия задачи.</p> : <p>{theory?.principle}</p>}
    {theory?.sections.filter(a=>a.text).map(a=><p key={a.title}><b>{a.title}</b> {a.text}</p>)}
    {theory?.conditionFacts.map(f=><p key={f}>{f}</p>)}
    {links.length ? links.map(a=><p key={a.url}><a href={a.url} target="_blank" rel="noreferrer">{a.title} ↗</a></p>) : <small>Ссылки появятся после проверки материалов.</small>}
  </details>;
}

export default function Practice(){
  const [model,setModel]=useState<Model>();
  const [view,setView]=useState<Lesson>();
  const [tab,setTab]=useState(0);
  const [answer,setAnswer]=useState<Answer>({});
  const [result,setResult]=useState<Result>();
  const [note,setNote]=useState("");
  const [comment,setComment]=useState("");
  const [error,setError]=useState("");
  const [conflictId,setConflictId]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [collapsed,setCollapsed]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const pending=useRef<Command|null>(null);
  const lock=useRef(false);
  const dirty=useRef(false);
  const started=useRef(false);
  useEffect(()=>{
    if(error) document.getElementById("practice-alert")?.focus();
  },[error]);
  const focus=()=>requestAnimationFrame(()=>heading.current?.focus());

  async function run(cmd:Command){
    if(lock.current)return;
    lock.current=true; setConflictId(undefined); setBusy(true); setError(""); pending.current=cmd;
    try{
      const r=await practice(cmd);
      if(!r.ok){
        const conflict=r.error==="DRAFT_CONFLICT";
        if(conflict && "id" in cmd)setConflictId(cmd.id);
        setError(r.error==="NO_AVAILABLE_TASK"?"Пока нет нового варианта для самостоятельной попытки. Вернись к маршруту.":conflict?"В другой вкладке уже есть изменения. Загрузка сохранённого варианта заменит ответ на экране.":
          r.error==="POSITION_LOCKED"?"Сначала закончи предыдущий шаг.":"Действие недоступно. Проверь ответ или вернись к маршруту.");
        return false;
      }
      pending.current=null;
      if("topic" in r){setModel(r);requestAnimationFrame(()=>window.scrollTo(0,0));return true;}
      setModel(m=>m && {...m,route:r.route});
      if("lessonView" in r){
        const v:Lesson=r.lessonView;
        let value=initialAnswer(v.variant);
        if(v.draft)try{value=JSON.parse(v.draft.text)}catch{value={text:v.draft.text}}
        setView(v);setTab(0);setResult(undefined);setNote(v.help?.level?"Ты использовал подсказку. Для зачёта понадобится другой вариант без подсказки.":"");setAnswer(value);setComment("");dirty.current=false;focus();
      }else if("draft" in r){
        setView(v=>v && {...v,draft:r.draft});dirty.current=false;setNote("Черновик сохранён");
      }else if("help" in r){
        setView(v=>v && {...v,help:r.help});setNote((r.help.hint || "Посмотри на критерии задания.")+" Для зачёта понадобится другой вариант без подсказки.");
      }else if("revealedAfterEvent" in r){
        setResult(old=>old && {...old,explanation:r.explanation,checks:r.checks});
      }else{
        setResult(r);setNote("");setComment("");dirty.current=false;
        requestAnimationFrame(()=>document.getElementById("practice-result")?.focus());
      }
      return true;
    }catch{setError("Не удалось связаться с сервером. Ответ остался на экране.");return false;}
    finally{lock.current=false;setBusy(false);}
  }
  useEffect(()=>{if(!started.current){started.current=true;void run({action:"route"});}
    const warn=(event:BeforeUnloadEvent)=>{if(dirty.current)event.preventDefault()};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[]);
  const alert=error && <div id="practice-alert" tabIndex={-1} role="alert" className={s.bad}>{error} {conflictId ?
    <button disabled={busy} onClick={()=>run({action:"open",id:conflictId})}>Загрузить сохранённый вариант</button> :
    <button disabled={busy} onClick={()=>pending.current&&run(pending.current)}>Повторить</button>}</div>;
  if(!model)return <div className={s.root}>{alert || <p role="status">Загружаем маршрут…</p>}</div>;
  const {route,topic,profession,kinds}=model;
  const {positions,lessons,stages,progress}=route;
  const current=progress.currentPositionId;
  const step=positions.find(p=>p.positionId===(view?.positionId??current)) ?? (route.mastered?positions.at(-1):positions[0]);
  if(!step)return <div className={s.root}><h1>{topic}</h1>Занятия ещё готовятся.</div>;
  const lesson=lessons.find(l=>l.lessonId===step.lessonId)!;
  const stage=stages.find(a=>a.stageId===lesson.stageId)!;
  const index=lesson.positionIds.indexOf(step.positionId);
  const next=positions.find(p=>p.accessible&&!p.credited&&!p.awaitingReview);
  const save=()=>run({action:"save",id:step.positionId,text:JSON.stringify(answer),revision:view?.draft?.revision??null});
  async function go(target:number,id?:string){
    if(lock.current)return;
    dialog.current?.close();
    if(dirty.current && !(await save()))return;
    if(id)return run({action:"open",id});
    setTab(target);setView(undefined);setResult(undefined);setNote("");setError("");focus();
  }
  const sidebar=<>
    <div className={s.row}><h2>Маршрут</h2><button aria-label="Скрыть маршрут" onClick={()=>dialog.current?.open?dialog.current.close():setCollapsed(true)}>×</button></div>
    <div className={s.row}><small>Текущее занятие</small><small>{lesson.creditedCount} из {lesson.total} пройдено</small></div>
    <div className={s.track}>{lesson.positionIds.map(id=><i key={id} data-state={positions.find(p=>p.positionId===id)?.status} data-active={id===step.positionId}/>)}</div>
    {lesson.positionIds.map((id,i)=>{
      const item=positions.find(p=>p.positionId===id)!;
      return <button className={s.step} key={id} disabled={!item.accessible} aria-current={step.positionId===id?"step":undefined} onClick={()=>go(0,id)}>
        <b>{item.credited?"✓":i+1}</b><span>{item.title}<small>{states[item.status] || (!item.accessible?"Пока закрыто":"")}</small></span></button>;
    })}
    <hr/><small>{topic}</small><h3>{stage.title}</h3><p>{stage.result}</p>
    {lessons[lesson.order] && <><hr/><small>После занятия</small><h3>→ {lessons[lesson.order]?.title}</h3></>}
    <hr/><button onClick={()=>go(1)}>Открыть весь маршрут →</button>
  </>;
  const success=step.credited || step.awaitingReview;
  const lessonDone=lesson.creditedCount+lesson.awaitingCount===lesson.total;
  const finished=progress.positionsCredited+progress.positionsAwaitingReview===progress.positionsTotal;
  const path=tab===1;
  const filtered=positions.filter(p=>tab===2?p.draftRevision && !p.credited:p.status!=="not_started"&&p.status!=="in_progress");
  return <div className={s.root} aria-busy={busy}>
    <header className={s.header}><strong>Практика</strong><nav aria-label="Практика">{tabs.map((t,i)=><button key={t} aria-current={tab===i?"page":undefined} onClick={()=>go(i)}>{t}</button>)}</nav><span>{profession}</span></header>
    {alert}
    {progress.openCreditAllowed && <small>Тестовый профиль · синтетический зачёт без изменения грейда</small>}
    <div className={s.grid} data-wide={collapsed||tab!==0}>
      <section>
      {tab===0 && <div className={s.row}>{view?<button onClick={()=>go(0)}>← К занятию</button>:<span className={s.label}>{topic}</span>}
        <button className={s.mobile} onClick={()=>dialog.current?.showModal()}>Маршрут</button>
        {collapsed&&<button className={s.desktop} onClick={()=>setCollapsed(false)}>Показать маршрут</button>}</div>}
      {tab===0 && !view && <>
        <h1 tabIndex={-1} ref={heading}>{route.mastered?"Компетенция освоена":lesson.title}</h1>
        {route.mastered?<p>Пройдено занятий — {progress.lessonsCompleted} из {progress.lessonsTotal}. Зачтено упражнений — {progress.positionsCredited} из {progress.positionsTotal}.</p>:<p><b>Цель этапа</b><br/>{stage.result}</p>}
        <div className={s.panel}><div className={s.row}><span className={s.label}>{route.mastered?topic:stage.title}</span>{!route.mastered&&<small>Шаг {index+1} из {lesson.total}</small>}</div>
        <h2>{route.mastered?"Все занятия пройдены":step.title}</h2>
        <p>{route.mastered?"Результат сохранён в программе. Грейд не меняется.":step.awaitingReview?"Ответ ожидает проверки. Зачёт пока не получен.":states[step.status]}</p>
        <button className={s.primary} onClick={()=>route.mastered?go(3):go(0,step.positionId)}>{route.mastered?"Открыть историю":step.awaitingReview?"К ответу":step.status==="not_started"&&index===0?"Начать занятие →":"Продолжить →"}</button></div>
        <button className={s.line} onClick={()=>go(1)}>Маршрут · {progress.lessonsCompleted} из {progress.lessonsTotal} занятий пройдено →</button>
      </>}
      {tab===0 && view && <>
        <Reading view={view}/>
        <div className={s.panel}><span className={s.label}>Шаг {index+1} из {lesson.total} / {lesson.title}</span>
        <h1 tabIndex={-1} ref={heading}>{step.title}</h1>
        <fieldset disabled={busy || Boolean(result)} className={s.form}>
          <Exercise syntheticCredit={progress.openCreditAllowed} variant={view.variant} answer={answer} change={a=>{dirty.current=true;setAnswer(a);if(!view.help?.hint)setNote("");setError("");pending.current=null;}}/>
        </fieldset></div>
        <div className={s.context}><small>Условие задачи</small><p>{view.variant.conditionPublic}</p></div>
        <div role="status">{note}</div>
        {result?<div tabIndex={-1} id="practice-result" className={step.credited?s.good:step.awaitingReview?s.panel:s.bad}>
          <h3>{step.awaitingReview?"Ответ на проверке":result.state==="correct_with_help"?"Верно с подсказкой":result.state==="invalid_form"?"Заполни ответ":result.explanation.title}</h3>
          <p>{result.explanation.text.replace(/Не пройдено: .*$/, "").trim()}</p>
          {result.checks.map(c=><p key={c.code}>{c.verdict==="pass"?"✓ ":""}{c.statement} {c.reason}</p>)}
          {success&&lessonDone&&<><hr/><h3>{lesson.awaitingCount ? "Задания отправлены" : "Занятие пройдено"}</h3>
          <p>Зачтено {lesson.creditedCount} из {lesson.total}. {lesson.awaitingCount>0&&("На проверке — "+lesson.awaitingCount+".")}</p>
          {finished?<p>{route.mastered?"Компетенция освоена.":("Все упражнения выполнены. Для освоения нужен зачёт оставшихся ответов. На проверке — "+progress.positionsAwaitingReview+".")}</p>:<p>Дальше — {lessons.find(l=>l.lessonId===next?.lessonId)?.title}</p>}</>}
          <button onClick={()=>run({action:"explain",id:step.positionId})}>Разбор ответа</button>
          {view.variant.format==="open_solution"&&<details><summary>Уточнить или оспорить</summary>
            <textarea aria-label="Комментарий к ответу" value={comment} onChange={e=>setComment(e.target.value)}/>
            {(["clarify","dispute"] as const).map(action=><button key={action} disabled={!comment.trim()||busy} onClick={()=>run({action,id:step.positionId,text:comment})}>{action==="clarify"?"Дополнить":"Оспорить"}</button>)}
          </details>}
        </div>:null}
        <div className={s.actions}>{result?
          <button className={s.primary} disabled={busy} onClick={()=>success?go(next?0:1,next?.positionId):result.state==="correct_with_help"?go(0,step.positionId):setResult(undefined)}>{success?(next?"Дальше →":"К маршруту"):"Попробовать ещё"}</button>:
          <><button className={s.primary} disabled={busy} onClick={()=>run({action:"submit",id:step.positionId,key:crypto.randomUUID(),revision:view.draft?.revision??null,response:answer})}>Проверить ответ →</button>
          <button disabled={busy} onClick={()=>run({action:"help",id:step.positionId})}>Показать подсказку</button>
          <button disabled={busy} onClick={save}>Сохранить</button></>}</div>
      </>}
      {tab!==0 && <><span className={s.label}>{topic}</span><h1 ref={heading} tabIndex={-1}>{path?"Маршрут практики":tabs[tab]}</h1>
        {path?<><p>Пройдено {progress.lessonsCompleted} из {progress.lessonsTotal} занятий · {progress.positionsCredited} из {progress.positionsTotal} упражнений</p>
          <ol className={s.path}>{stages.map(a=><li key={a.stageId}><b>{a.status==="completed"?"✓":a.order}</b>
            <div><h2>{a.title}</h2><p>{a.result}</p>
            {lessons.filter(l=>l.stageId===a.stageId).map(l=><details key={l.lessonId} open={l.lessonId===lesson.lessonId}><summary>{kinds[l.lessonId]==="knowledge"?"Знание":"Навык"} · {l.title} ({l.creditedCount}/{l.total})</summary>
              {positions.filter(p=>p.lessonId===l.lessonId).map(p=><button className={s.line} key={p.positionId} aria-current={current===p.positionId?"step":undefined} disabled={!p.accessible} onClick={()=>go(0,p.positionId)}>{p.title}<small>{states[p.status]||(!p.accessible?"Закрыто":current===p.positionId?"Ты здесь →":"Начать →")}</small></button>)}
            </details>)}</div></li>)}</ol></>:filtered.length?filtered.map(p=><button key={p.positionId} className={s.line} disabled={!p.accessible} onClick={()=>go(0,p.positionId)}>{p.title}<small>{states[p.status]}</small></button>):<p>{tab===2?"Здесь появятся сохранённые черновики.":"Здесь появятся результаты упражнений."}</p>}
      </>}
      </section>
      {!collapsed&&tab===0&&<aside className={s.sidebar}>{sidebar}</aside>}
    </div>
    <dialog ref={dialog} aria-label="Маршрут" className={s.sheet}>{sidebar}</dialog>
  </div>
}
