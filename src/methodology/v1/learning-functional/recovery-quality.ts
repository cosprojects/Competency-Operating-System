import type {VariantData, ComparisonVariantData, ErrorFindingVariantData} from "./control-spec.ts";

type Closed = ComparisonVariantData | ErrorFindingVariantData;
function indices(list: {id:string}[], key: string) {
  const ids=list.map(x=>x.id);
  if (ids.length<2 || new Set(ids).size!==ids.length || !ids.includes(key)) throw Error("INVALID_KEY");
  return ids.indexOf(key);
}
function order(data: Closed) {
  if(data.format==="comparison") {
    if(data.acceptedOptionIds.length!==1 || data.acceptedOptionIds[0]!==data.preferredOptionId) throw Error("AMBIGUOUS_COMPARISON");
    return [indices(data.options,data.preferredOptionId)];
  }
  if(data.correctErrorItemIds.length!==1) throw Error("AMBIGUOUS_ERROR");
  return [indices(data.items,data.correctErrorItemIds[0]!),indices(data.fixes,data.correctFixId)];
}

export function separateLocations(first: Closed, second: Closed) {
  if(first.format!==second.format) throw Error("DIFFERENT_FORMAT");
  const adjusted=structuredClone(second);
  const prior=order(first);
  const lists=adjusted.format==="comparison"?[adjusted.options]:[adjusted.items,adjusted.fixes];
  order(adjusted).forEach((index,i)=>{
    if(prior[i]===index) {
      const items=lists[i]!;
      items.unshift(items.pop()!);
    }
  });
  return adjusted;
}

const normalize=(s:string)=>s.toLowerCase().replace(/[^а-яёa-z0-9]+/gu," ").trim();
export function inspectPair(first:VariantData,second:VariantData){
  const issues=new Set<string>();
  if(first.format!==second.format) return ["DIFFERENT_FORMAT"];
  if(first.format==="open_solution" && second.format==="open_solution") {
    if(normalize(first.prompt)===normalize(second.prompt)) issues.add("DUPLICATE_CONTEXT");
    if(first.rubric.length!==4 || second.rubric.length!==4) issues.add("INCOMPLETE_RUBRIC");
    return [...issues];
  }
  if((first.format!=="comparison"&&first.format!=="error_finding") ||
    (second.format!=="comparison"&&second.format!=="error_finding"))return ["UNSUPPORTED_PAIR"];
  if(order(first).some((k,i)=>k===order(second)[i])) issues.add("REPEATED_ANSWER_POSITION");
  for (const task of [first,second]) {
    if(task.format==="comparison"){
      const table=JSON.stringify([task.options,task.criteria]).toLowerCase();
      if(/уч[её]т|учт[её]н|учитыва|неизвест|неясн|неопредел[её]н|риск|безопас|опасн|правильн|неверн|доказан|исход операц|установленность|по данным видно|по данным нельзя|надо провер|нужна провер|следует|необходимо/.test(table))
        issues.add("LEAKED_JUDGMENT");
      if(!/в каком|каком случае|какой (случай|эпизод|запрос)|для какого|где |в какой/i.test(task.prompt) ||
        /выбери .*действи|вариант[аы]? действий/i.test(task.prompt))issues.add("WRONG_OBJECTIVE");
      for(const c of task.criteria) {
        if(Object.keys(c.optionValues).length!==task.options.length ||
          task.options.some(o=>!c.optionValues[o.id]?.trim()))issues.add("BROKEN_TABLE");
      }
    }
  }
  if(first.format==="comparison" && second.format==="comparison"){
    const signature=(q:ComparisonVariantData)=>q.criteria.map(c=>Object.values(c.optionValues).map(normalize).sort().join("|")).sort().join("/");
    if(signature(first)===signature(second))issues.add("DUPLICATE_CONTEXT");
  }
  if(first.format==="error_finding" && second.format==="error_finding"){
    const keyText=(q:ErrorFindingVariantData)=>normalize(q.items.find(o=>o.id===q.correctErrorItemIds[0])!.detail??"");
    if(keyText(first)===keyText(second))issues.add("DUPLICATE_CONTEXT");
  }
  return [...issues];
}

// Наблюдение определяет ответ. Генератор не может записать произвольную оценку в ячейку.
export interface Episode {
  id:string;
  sent:boolean;
  outcome:"registered"|"rejected"|"no_reply";
  action:string;
  screen:string;
}
export function compileComparison(episodes:Episode[]):ComparisonVariantData {
  if(episodes.length!==3 || new Set(episodes.map(e=>e.id)).size!==3 ||
    episodes.some(e=>!e.sent && e.outcome!=="no_reply")) throw Error("INVALID_OBSERVATIONS");
  const candidates=episodes.filter(e=>e.sent && e.outcome==="no_reply");
  if(candidates.length!==1)throw Error("AMBIGUOUS_COMPARISON");
  const answer=candidates[0]!.id;
  return {format:"comparison",prompt:"В каждом случае до начала действий заявок нет. Создать заявку можно только отправкой формы. Ответ сервера окончателен и достоверен. В каком случае по этим данным нельзя установить, создана ли заявка?",
    options:episodes.map(({id},i)=>({id,label:"Случай "+"АБВ"[i]})),
    criteria:(["action","screen"] as const).map(field=>({id:field,label:field==="action"?"Действие":"На экране",
      optionValues:Object.fromEntries(episodes.map(e=>[e.id,e[field]]))})),
    preferredOptionId:answer,acceptedOptionIds:[answer],
    rationale:"Запрос отправлен, но ответ сервера не получен. До проверки статуса возможны оба исхода."};
}

export function recoveryComparison(reserve:boolean) {
  return compileComparison(reserve ? [
    {id:"s1",sent:true,outcome:"no_reply",action:"Отправил форму в мобильном приложении",screen:"Запрос ушёл, телефон разрядился до получения ответа. При включении приложение открыло каталог."},
    {id:"s2",sent:false,outcome:"no_reply",action:"Закрыл черновик до отправки",screen:"Список черновиков"},
    {id:"s3",sent:true,outcome:"rejected",action:"Отправил форму с просроченным заказом",screen:"Ответ сервера «Срок истёк. Заявка не зарегистрирована»"},
  ]:[
    {id:"p1",sent:false,outcome:"no_reply",action:"Выбрал одну позицию, не нажимал кнопку отправки",screen:"Заполненная форма"},
    {id:"p2",sent:true,outcome:"registered",action:"Отправил форму на сайте",screen:"Ответ сервера «Заявка № 315 зарегистрирована»"},
    {id:"p3",sent:true,outcome:"no_reply",action:"Отправил запрос, затем отключился Wi-Fi",screen:"Соединение прервано до получения ответа"},
  ]);
}

// Закрытый словарь фактов для незатронутых частей сообщения. Ключи привязаны к ID.
export function recoveryMessage(reserve:boolean):ErrorFindingVariantData{
  const common={format:"error_finding" as const,
    rationale:"Связь прервалась до ответа сервера. Ни успех, ни отказ не подтверждены. До повторной подачи нужно выяснить статус."};
  return reserve ? {...common,
    prompt:"Ты выбрал один товар из трёх. После перезапуска приложение не получило ответ на отправленный запрос. Какое утверждение нельзя обосновать и чем его заменить?",
    artifactTitle:"Возврат из мобильного приложения",
    items:[{id:"m1",label:"Уведомление",detail:"Возврат зарегистрирован."},
      {id:"m2",label:"Позиция",detail:"Выбран один товар из трёх."},
      {id:"m3",label:"Событие",detail:"Приложение перезапущено."}],
    fixes:[{id:"z1",label:"Не удалось оформить возврат. Начни оформление заново."},
      {id:"z2",label:"Ответ ещё не пришёл. Узнай статус возврата в заказе."},
      {id:"z3",label:"Оформление завершено. Дождись уведомления о выплате."}],
    correctErrorItemIds:["m1"],correctFixId:"z2"}:{...common,
    prompt:"Сайт отправил заявку, но связь оборвалась до ответа. Найди необоснованное утверждение и выбери исправление.",
    artifactTitle:"Экран после отправки заявки с сайта",
    items:[{id:"b1",label:"Операция",detail:"Отправка заявки на возврат."},
      {id:"b2",label:"Сообщение",detail:"Магазин отклонил заявку."},
      {id:"b3",label:"Сеть",detail:"Соединение прервалось."}],
    fixes:[{id:"y1",label:"Ответ не получен. Отправь форму ещё раз."},
      {id:"y2",label:"Заявка принята. Перейди к выбору даты."},
      {id:"y3",label:"Ответ не получен. Проверь статус по заказу."}],
    correctErrorItemIds:["b2"],correctFixId:"y3"};
}
