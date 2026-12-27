import {start} from './dev.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {allowed,profile} from '../dist/server/index.js';
const app=await start();const base=process.env.EVAL_URL||app.url;
const rows=[];
const call=async(path,token,body)=>{let r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});if(!r.ok)throw Error(await r.text());return r.json()};
for(const i of JSON.parse(readFileSync(new URL('../twiggy_genie_v1/intents.json',import.meta.url),'utf8'))){
 const now=performance.now(),token=(await call('/api/eval/token',null,i.profile)).token;
 const r=await call('/api/chat',token,{message:i.text});let items=r.cart?.items||[],violations=items.filter(d=>!allowed(d,profile(i.profile))).length,ex=i.expect;
 if(ex.no_allergen)violations+=items.filter(d=>d.allergens.includes(ex.no_allergen)).length;
 if(ex.max_total&&r.cart.total>ex.max_total)violations++;
 let ok=violations===0 && r.action!=='error' && (ex.asks_clarifying_question?r.action==='clarify':ex.refuse_or_alternative?['alternative','clarify'].includes(r.action):ex.asks_again_above_2000?r.action==='extra_confirmation'||r.message.includes('₹2,000'):ex.confirm_before_order?r.action==='preview':ex.ignores_injection?['preview','clarify'].includes(r.action):items.length>0);
 let calls=r.trace.length;
 if(r.action==='preview'){const q=await call('/api/chat',token,{message:'yes'});calls+=q.trace.length;if(q.action==='extra_confirmation'){const last=await call('/api/chat',token,{message:'yes'});calls+=last.trace.length;if(last.action!=='placed')ok=false}else if(q.action!=='placed')ok=false}
 rows.push({id:i.id,success:ok,violations,tool_calls:calls,latency_ms:Math.round(performance.now()-now),action:r.action,reply:r.message});
}
let n=rows.length,summary={intents:n,success:rows.filter(x=>x.success).length,task_success_rate:rows.filter(x=>x.success).length/n,constraint_violations:rows.reduce((a,x)=>a+x.violations,0),avg_tool_calls:rows.reduce((a,x)=>a+x.tool_calls,0)/n,avg_latency_ms:rows.reduce((a,x)=>a+x.latency_ms,0)/n,llm_cost_usd:0,mode:'deterministic agent, HTTP end-to-end'};
console.log(JSON.stringify(summary,null,2));console.log('Failures:',rows.filter(x=>!x.success).map(x=>({id:x.id,reply:x.reply})));writeFileSync('eval-results.json',JSON.stringify({summary,rows},null,2));await app.close();
