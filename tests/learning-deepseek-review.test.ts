import {test} from "node:test";
import assert from "node:assert/strict";
import {parseReview63,review63} from "../src/methodology/v1/learning-functional/deepseek-review.ts";
import {OPEN_STATES} from "../src/methodology/v1/learning-functional/open-review.ts";
import {createServerTransport} from "../src/methodology/v1/learning-automation/transport.ts";

const text="Товар выбран. Открываю существующую заявку. При отсутствии продолжаю из заполненной формы. Если результат неизвестен, запрашиваю только статус.";
const checks=text.slice(0,-1).split(". ").map(quote=>({state:"confirmed",quote,reason:"Есть прямое указание"}));
test("6.3: все сочетания обрабатывает сервер без присвоения зачёта",()=>{
  const totals={revise:0,clarify:0,full_match_before_independence:0};
  for(let n=0;n<81;n++){
    const result=parseReview63(text,{checks:checks.map((c,i)=>({...c,state:OPEN_STATES[Math.floor(n/3**i)%3]}))});
    assert.equal(result.credited,false);
    totals[result.action]++;
  }
  assert.deepEqual(totals,{revise:65,clarify:15,full_match_before_independence:1});
});
test("6.3: выдуманная цитата, неполные данные и произвольная метка блокируют оценку",()=>{
  for(const bad of [{quote:"повторить создание"},{state:"pass"},{state:"violation",quote:null},{reason:""}]){
    assert.throws(()=>parseReview63(text,{checks:[{...checks[0],...bad},...checks.slice(1)]}));
  }
  assert.throws(()=>parseReview63(text,{checks:checks.slice(1)}));
});
test("6.3: DeepSeek вызывается через сервер, вход содержит только текст и не передаёт метки",async()=>{
  let calls=0;
  const transport=createServerTransport({mode:"live",config:{allowNetwork:true,baseUrl:"https://api.deepseek.com",apiKey:"test",model:"deepseek-flash",timeoutMs:5000,maxOutputTokens:800,temperature:0,
    fetchImpl:async(url,init)=>{
      calls++;
      assert.equal(url,"https://api.deepseek.com/chat/completions");
      const body=JSON.parse(init!.body!);
      assert.deepEqual(JSON.parse(body.messages[1].content),{answer:text});
      return {ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({checks,credited:true})}}]})};
    }}});
  await assert.rejects(review63(transport,"коротко"));
  const result=await review63(transport,text);
  assert.equal(calls,1);
  assert.equal(result.credited,false);
});
