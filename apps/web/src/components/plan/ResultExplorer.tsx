"use client";
import Link from "next/link";
import {useState} from "react";
import {orderRows,type Row,type Demand,type Mode} from "@/lib/result-order";
import {PlanStudyButton} from "./PlanStudyButton";
export type ResultExplorerProps={rows:Row[];levels:Record<string,number>;market:Record<string,Demand>|null;demo:boolean;slug:string;anonymous:boolean;study:Record<string,{saved:boolean}>};
export function ResultExplorer({rows,levels,market,demo,slug,anonymous,study}:ResultExplorerProps){

  const [mode,setMode]=useState<Mode>("gap");

  const [filter,setFilter]=useState<"all"|"gap"|"strong">("all");
  const ordered=orderRows(rows,levels,market,mode);
  const marketValid=ordered.some(row=>row.demand);
  const rec=ordered.find(r=>r.gap>0);

  const gaps=ordered.filter(r=>r.gap>0);
  const strong=ordered.filter(r=>r.gap===0);
  const shown=filter==="all"?ordered:filter==="gap"?gaps:strong;
  const freq=(d:Demand|null)=>d?`${d.mentions} из ${d.sample}`:"Нет данных";
  const path = (id:string) => `/professions/${slug}/${id}${slug==="uxui" ? `?layer=matrix&priority=${mode}` : ""}`;
  const byDemand=mode==="market" && rec?.demand;
  return <section className="mx">
    {marketValid && <div className="mx-options">
      <div className="mx-mode" role="group" aria-label="Приоритет">
        <span>Приоритет</span>
        <button type="button" aria-pressed={mode==="gap"} onClick={()=>setMode("gap")}>По разрыву</button>
        <button type="button" aria-pressed={mode==="market"} onClick={()=>setMode("market")}>По вакансиям</button>
      </div>
      {demo && <span className="mx-demo">Демо · вакансии вымышлены</span>}
    </div>}
    <div className="mx-next" aria-live="polite">
      {rec ? <>
        <div>
          <strong>{byDemand ? "Чаще всего среди незакрытых требований" : "Самый большой разрыв"}</strong>
          <h2>{rec.title}</h2>
          <p className="mx-values">Сейчас {rec.current} → цель {rec.targetLevel}
            {rec.demand && <span>В вакансиях · {freq(rec.demand)}</span>}
          </p>
          </div>
        <Link href={path(rec.id)} className="button">Открыть на схеме</Link>
        <div className="mx-target">
          <span>Что требуется на уровне {rec.targetLevel}</span>
          <p>{rec.descriptors[String(rec.targetLevel) as "1"|"2"|"3"|"4"]}</p>
        </div>
      </> : <><h2>Все требования грейда закрыты</h2>
        <Link className="button" href={`/plan/grade?profession=${slug}`}>Сравнить грейды</Link></>}
    </div>
    <div className="mx-filters" role="group" aria-label="Показать компетенции">
      <button type="button" aria-pressed={filter==="all"} onClick={()=>setFilter("all")}>Все <span>{ordered.length}</span></button>
      <button type="button" aria-pressed={filter==="gap"} onClick={()=>setFilter("gap")}>Что подтянуть <span>{gaps.length}</span></button>
      <button type="button" aria-pressed={filter==="strong"} onClick={()=>setFilter("strong")}>Сильные стороны <span>{strong.length}</span></button>
    </div>
    <p className="mx-note">Уровни от 0 до 4. {marketValid && "Упоминания считаем по всей профессии. В выборке только вакансии, где удалось определить хотя бы одну компетенцию."}</p>
    {shown.length===0 ? <p className="plan-empty">{filter==="gap" ? "Все требования закрыты. Посмотри сильные стороны." : "Пока нет компетенций на целевом уровне. Открой «Что подтянуть»."}</p>
    : <table aria-label="Сравнение с требованиями грейда">
      <thead><tr><th scope="col">Компетенция</th><th scope="col">Сейчас</th><th scope="col">Цель</th>{marketValid&&<th scope="col">В вакансиях</th>}<th scope="col">Действие</th></tr></thead>
      <tbody>{shown.map(r=><tr key={r.id}>
        <th scope="row">{r.title}</th>
        <td data-label="Сейчас">{r.current}</td><td data-label="Цель">{r.targetLevel}</td>
        {marketValid&&<td data-label="В вакансиях">{freq(r.demand)}</td>}
        <td>{r.gap>0?(anonymous?<Link aria-label={`На схему · ${r.title}`} href={path(r.id)}>На схему →</Link>:<PlanStudyButton competencyId={r.id} professionSlug={slug} saved={study[r.id]?.saved??false}/>):<span>Закрыто</span>}</td>
      </tr>)}</tbody>
    </table>}
  </section>;
}
