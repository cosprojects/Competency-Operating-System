import { useRef } from "react";
import type { PublicLearningTask } from "../../../../../../src/methodology/v1/learning-components/types.ts";
import type { PublicVariantDto } from "../../../../../../src/methodology/v1/learning-functional/route.ts";
import s from "./Practice.module.css";

export type Answer = { selectedOptionIds?: string[]; selectedOptionId?: string; orderedIds?: string[];
  errorItemIds?: string[]; fixId?: string; text?: string };
type Option = { id: string; label: string; summary?: string; detail?: string };

export function initialAnswer(variant: PublicVariantDto): Answer {
  const task = variant as unknown as PublicLearningTask;
  if (task.format === "sequence") return { orderedIds: task.params.items.map(item => item.id) };
  return {};
}

export function Exercise({ variant, answer, change, syntheticCredit }: {
  syntheticCredit: boolean;
  variant: PublicVariantDto; answer: Answer; change: (value: Answer) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const task = variant as unknown as PublicLearningTask;
  function choices(legend: string, items: Option[], multiple: boolean, ids: string[], set: (next: string[]) => void) {
    return <fieldset className={s.choices}><legend>{legend}</legend>
      {items.map(o => <label className={s.choice} key={o.id}>
        <input type={multiple ? "checkbox" : "radio"} name={legend} checked={ids.includes(o.id)}
          onChange={() => set(!multiple ? [o.id] : ids.includes(o.id) ? ids.filter(id => id !== o.id) : [...ids,o.id])} />
        <span>{o.label}{(o.summary || o.detail) && <small>{o.summary || o.detail}</small>}</span>
      </label>)}
    </fieldset>;
  }
  switch (task.format) {
    case "quiz":
      return choices(task.params.question,task.params.options,task.params.selectionMode !== "single",
        answer.selectedOptionIds ?? [], selectedOptionIds => change({ selectedOptionIds }));
    case "comparison": {
      const { options, criteria, prompt } = task.params;
      return <><div className={s.table} tabIndex={0} role="region" aria-label="Сравнение вариантов">
        <table><thead><tr><th scope="col">Критерий</th>{options.map(o => <th key={o.id} scope="col">{o.label}</th>)}</tr></thead>
        <tbody>{criteria.map(c => <tr key={c.id}><th scope="row">{c.label}</th>
          {options.map(o => <td key={o.id}>{c.optionValues[o.id]}</td>)}</tr>)}</tbody></table></div>
        {choices(prompt,options,false,[answer.selectedOptionId ?? ""], ids => change({ selectedOptionId: ids[0] }))}</>;
    }
    case "error_finding":
      return <><p>{task.params.prompt}</p>
        {choices(task.params.artifactTitle,task.params.items,task.params.allowMultipleErrors,answer.errorItemIds ?? [],
          errorItemIds => change({ ...answer,errorItemIds }))}
        {choices("Как исправить ошибку?",task.params.fixes,false,[answer.fixId ?? ""], ids => change({ ...answer,fixId: ids[0] }))}</>;
    case "sequence": {
      const { items, prompt } = task.params;
      const order = answer.orderedIds ?? items.map(o => o.id);
      function move(i: number, offset: number) {
        const next = [...order];
        next.splice(i + offset,0,...next.splice(i,1));
        change({ orderedIds: next });
        requestAnimationFrame(() => list.current?.children[i + offset]?.querySelector<HTMLButtonElement>("button:enabled")?.focus());
      }
      return <><h3>{prompt}</h3><ol className={s.sequence} ref={list}>{order.map((id,i) => {
        const item = items.find(o => o.id === id);
        return <li key={id}><b>{i+1}</b><span>{item?.label}<small>{item?.detail}</small></span>
          <button type="button" disabled={!i} aria-label={item?.label + ", выше"} onClick={() => move(i,-1)}>↑</button>
          <button type="button" disabled={i===order.length-1} aria-label={item?.label + ", ниже"} onClick={() => move(i,1)}>↓</button></li>;
      })}</ol></>;
    }
    case "open_solution":
      return <><label className={s.prompt}>{task.params.prompt}
        <textarea rows={7} value={answer.text ?? ""} maxLength={task.params.maxLength}
          onChange={e => change({ text: e.target.value })} /></label>
        <small>{answer.text?.length ?? 0} из {task.params.maxLength} знаков · минимум {task.params.minLength}</small>
        <details><summary>Что проверяем</summary>{task.params.rubric.map(r => <p key={r.code}>{r.statement}</p>)}</details>
        <p>{syntheticCredit ? "Учебный стенд. Зачёт действует только в тестовом профиле." : "Проверка в тестовом режиме. Ответ получит разбор без зачёта."}</p></>;
    default: return <p role="alert">Этот тип задания пока недоступен.</p>;
  }
}
