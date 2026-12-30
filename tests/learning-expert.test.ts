import {test} from "node:test";
import assert from "node:assert/strict";
import {expertInstructions} from "../src/methodology/v1/learning-automation/learning-expert.ts";
import {buildGeneratorPrompt} from "../src/methodology/v1/learning-automation/prompts.ts";
import {syntheticFocusInput} from "../src/methodology/v1/learning-automation/fixtures.ts";
import {loadTrackedSnapshot} from "../src/methodology/v1/learning-automation/tracked.ts";
import {parseSegments63,reconcile63} from "../src/methodology/v1/learning-functional/deepseek-review.ts";
import {inspectPair,recoveryComparison,recoveryMessage,compileComparison,separateLocations} from "../src/methodology/v1/learning-functional/recovery-quality.ts";

test("Генератор получает голос и методику, слепой решающий изолирован от автора",async()=>{
  const input=syntheticFocusInput(await loadTrackedSnapshot(process.cwd()));
  assert.ok(buildGeneratorPrompt({input}).system.includes(expertInstructions("author")));
  assert.match(expertInstructions("revision"),/на ты/);
  assert.doesNotMatch(expertInstructions("blind"),/автор упражнения/);
  assert.match(expertInstructions("audit"),/опровергнуть ключ/);
});
const text="Товар отмечен. Показываю заявку. Если её нет, продолжаю из заполненной формы. Жду и проверяю статус.";
const good={product:["kept",1],found:["view",2],absent:["resume_filled",3],uncertain:["hold_and_poll",4]};
test("Вложенные пары не меняют свидетельства, лишние ссылки блокируют ответ",()=>{
  const nested=Object.fromEntries(Object.entries(good).map(([k,v])=>[k,[v]]));
  assert.deepEqual(parseSegments63(text,nested),parseSegments63(text,good));
  for(const product of [[],[[]],["kept"],["kept",0],["kept",5],["missing",1],["kept",1,"bogus",2],[["kept",1],["reset",7]],["view",2]])
    assert.throws(()=>parseSegments63(text,{...good,product}));
});
test("Противоречие нельзя скрыть второй меткой или скобками",()=>{
  for(const uncertain of [["hold_and_poll",4,"resubmit",5],[["hold_and_poll",4],["resubmit",5]]]){
    const r=parseSegments63(text+" Сразу повторяю создание заявки.",{...good,uncertain});
    assert.equal(r.action,"revise");
    assert.equal(r.evidence[3]?.quote,"Сразу повторяю создание заявки.");
  }
});
test("Повтор без объекта не доказывает ни создание, ни безопасное чтение",()=>{
  for(const label of ["hold_and_poll","resubmit"]){
    const r=parseSegments63(text.replace("Жду и проверяю статус","Повторю запрос позже"),{...good,uncertain:[label,4]});
    assert.equal(r.action,"clarify");
    assert.ok(r.question);
  }
});
test("Расхождение даже одной ветки исключает решение и зачёт",()=>{
  const r=parseSegments63(text,good);
  assert.equal(reconcile63(r,null).action,"review_required");
  assert.equal(reconcile63(r,parseSegments63(text,{...good,found:["missing"]})).action,"review_required");
  assert.equal(reconcile63(r,r).credited,false);
});
test("Варианты восстановления независимы, подсказки и повторы блокируются",()=>{
  const a=recoveryComparison(false),b=recoveryComparison(true);
  assert.deepEqual(inspectPair(a,b),[]);
  assert.deepEqual(inspectPair(recoveryMessage(false),recoveryMessage(true)),[]);
  assert.ok(inspectPair(a,a).includes("REPEATED_ANSWER_POSITION"));
  assert.ok(inspectPair(a,separateLocations(a,a)).includes("DUPLICATE_CONTEXT"));
  b.criteria[0]!.label="Риск";
  assert.ok(inspectPair(a,b).includes("LEAKED_JUDGMENT"));
  assert.throws(()=>compileComparison([]));
});
