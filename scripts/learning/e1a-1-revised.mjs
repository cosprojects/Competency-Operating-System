import fs from "node:fs";
import {lesson} from "./e1a-lesson.mjs";
import {inspectPair,recoveryComparison,recoveryMessage} from "../../src/methodology/v1/learning-functional/recovery-quality.ts";
import {EXPERT_VERSION} from "../../src/methodology/v1/learning-automation/learning-expert.ts";
export async function revised({request,write}){
  const plan=JSON.parse(JSON.parse(fs.readFileSync("local-axiona/DS-10/e1a/plan.json","utf8")).result.content);
  const sixth=plan.stages.flatMap(a=>a.lessons).find(l=>l.order===6);
  sixth.steps[0].action="Распознать эпизод, где исход операции не установлен, по наблюдаемым данным.";
  const reuse={plan};
  for(const role of ["primary","reserve"]){
    reuse["generate-6.1-"+role]=recoveryComparison(role==="reserve");
    reuse["generate-6.2-"+role]=recoveryMessage(role==="reserve");
  }
  const limits=process.argv[3]==="limits";
  const scoped=limits||process.argv[3]==="scope";
  const bounded=scoped||process.argv[3]==="bounded";
  const final=bounded||process.argv[3]==="clarified";
  const prefix=limits?"limits-":scoped?"scope-":bounded?"bounded-":final?"clarified-":"fix-";
  if(final){
    const saved=id=>JSON.parse(JSON.parse(fs.readFileSync("local-axiona/DS-10/e1a-1/fix-"+id+".json","utf8")).result.content);
    reuse.theory={...saved("theory"),example:"Представь, что связь прервалась при бронировании. Если сервис показывает бронь по номеру заказа, проверь её перед новой попыткой.",boundaries:"Этот способ работает, когда сервис позволяет узнать статус по заказу."};
    for(const role of ["primary","reserve"]){
      const id="generate-6.3-"+role;
      const reserve=role==="reserve";
      reuse[id]={...saved(id),prompt:(reserve?"Телефон разрядился при отправке заявки на возврат одного товара из трёх. Подготовь для разработчика описание поведения приложения после перезапуска.":"На сайте оборвалась связь при отправке заявки на возврат одного товара из трёх. Опиши экраны, которые увидит человек после восстановления связи.")+" Сервис может сохранить выбор и поля формы, а также проверить статус по заказу. Заявка найдена, её отсутствие подтверждено или результат пока неизвестен. Что увидит человек и что сможет сделать в каждом случае? Учти выбор товара и данные формы.",
        rubric:["Выбор товара","Заявка найдена","Отсутствие подтверждено","Результат пока неизвестен"].map((statement,i)=>({code:"R"+(i+1),statement,guidance:["Что произойдёт с выбором?","Что будет доступно человеку?","Что произойдёт с формой и дальнейшими действиями?","Как будет вести себя сервис до получения результата?"][i]})),
        referenceSolution:(reserve?"После включения телефона в приложении":"После восстановления связи на сайте")+" остаётся отмеченным выбранный товар. По заказу проверяем статус. Открываем найденную заявку. При подтверждённом отсутствии можно отправить заполненную форму. Пока исход неизвестен, подача заблокирована и сервис повторно проверяет статус.",
        confidenceBoundaries:"Признавай эквивалентные действия. Если объект повтора не указан, уточни его.",
        expertInstructions:"Нужны сохранённый выбор, показ существующей заявки или статуса, при отсутствии продолжение с заполненными полями, при неизвестности остановка создания и повторная проверка статуса. Допустима фоновая проверка. Дублирование недопустимо. Пробел требует уточнения."};
      if(scoped)reuse[id].prompt+=" При открытии сервис один раз запрашивает статус по заказу. Дальше ты выбираешь, когда и как использовать доступные проверки. Можно запрашивать статус вручную или в фоне. Покажи, как человек узнаёт результат. Данные доступны в течение всего сценария. Редактирование, место хранения, интервалы, оформление экрана и видимость формы при найденной заявке вне оценки. Опиши переходы до следующего действия для каждого исхода.";
      if(limits && !reserve)reuse[id].prompt+=" Отмена и изменение заявки недоступны. Используй только перечисленные возможности. Доступность действий на экране определяешь ты. Не добавляй новые функции, интервалы и детали оформления.";
      if(!scoped && bounded)reuse[id].prompt+=" При открытии сервис сам запрашивает статус по заказу. Последующие проверки доступны и автоматически, и по запросу. Способ взаимодействия выбери сам. Рассматривай только исходный товар и исходные данные, редактирование и отмена вне задачи.";
    }
  }
  let pairs,checks;
  await lesson((id,...args)=>request((limits && id.endsWith("6.3-reserve")?"scope-":bounded && /^((blind|audit)-6[.][12]-)/.test(id)?"clarified-":prefix)+id,...args),(file,data)=>{
    checks=data;write(prefix+file,data);
  },{
    reuse,reviewLimit:3600,
    instructions(id){
      if(scoped && (id.includes("6.3")||id==="lesson-review"))return " Раздели пробелы условия, меняющие оценку по цели, и свободу проектирования. В ambiguities перечисли все пробелы, влияющие на решение или проверку. Допустимые варианты и детали вне оценки опиши отдельно в reason или reasons. Учитывай только заданные факты. Не дополняй условие скрытыми ограничениями. Кратко, только JSON.";
      if(id.startsWith("generate-"))return " Вопрос и публичные критерии называют только проверяемые аспекты, без готового решения. Укажи все три возможных результата проверки, доступность проверки по заказу и сохранения данных. Для отсутствия проверяй продолжение и сохранность полей, для неопределённости запрет создания и повторное чтение статуса. Для основной версии попроси описать экраны сайта после обрыва сети, для резервной — записку разработчику о поведении приложения после разрядки батареи. Пиши кратко.";
      if(id==="lesson-review")return " Сравни пары и все переходы. Не более 6 коротких строк на массив. Не переписывай задания.";
      return " Пиши кратко, каждое пояснение до двух предложений. Только JSON.";
    },
    inspect(pack){
      pairs=[0,2,4].map(i=>inspectPair(pack[i].data,pack[i+1].data));
      write(prefix+"candidate.json",{version:EXPERT_VERSION,theory:reuse.theory,sixth,pack,pairs});
    }
  });
  const ready=checks.planOk && checks.checks.length===6 && checks.checks.every(c=>c.formal && c.reviewed)
    && pairs.every(p=>p.length===0) && checks.review.verdict==="accept" && checks.review.blocking?.length===0;
  write(prefix+"decision.json",{readyForMethodReview:ready,pairs,publish:false});
}
