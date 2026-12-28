import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {start} from './dev.mjs';
import {restaurants,dishes,profile,allowed,modelHint,providerList,supabaseDB} from '../dist/server/index.js';
const app=await start();
const request=async(path,token,body)=>{const r=await fetch(app.url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,...await r.json()}};
const newUser=async p=>(await request('/api/eval/token',null,p)).token;
const mcp=async(token,name,args={})=>{let r=await request('/mcp',token,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});return r.result??r};
let p={diet:'veg',allergens:['peanut'],city:'Bengaluru',budget:500},u=await newUser(p),v=await newUser(p);
let safe=dishes.find(d=>allowed(d,profile(p))&&d.price>100),unsafe=dishes.find(d=>restaurants.find(r=>r.id===d.restaurant_id).city===p.city&&d.allergens.includes('peanut')),closed=dishes.find(d=>{let r=restaurants.find(r=>r.id===d.restaurant_id);return r.city===p.city&&!r.is_open});
test('Unavailable meals quote the full alternative price and wait for consent',async()=>{
 const token=await newUser({city:'Delhi',diet:'nonveg',allergens:[]});
 const r=await request('/api/chat',token,{message:'chicken biryani for two'});
 assert.equal(r.action,'alternative');
 assert.equal(r.cart.items.length,0);
 assert.ok(r.message.includes('₹'+2*r.suggestions[0].price+' total'));
 const accepted=await request('/api/chat',token,{message:'yes'});
 assert.equal(accepted.action,'preview');
 assert.equal(accepted.cart.total,2*r.suggestions[0].price);
});
test('Veg only protects an existing chicken cart across chat, HTTP and MCP',async()=>{
 const token=await newUser({city:'Delhi',diet:'nonveg',allergens:[]});
 const chicken=dishes.find(d=>d.name==='Chicken Kathi Roll'&&allowed(d,profile({city:'Delhi'})));
 const args={dish_id:chicken.id};
 await mcp(token,'add_to_cart',args);
 const previous=(await mcp(token,'preview_order')).structuredContent.confirmation_id;
 const saved=await request('/api/order-diet',token,{diet:'veg'});
 assert.deepEqual(saved.cart.conflicts,[chicken.name]);
 assert.equal(saved.profile.diet,'nonveg');
 await request('/api/chat/reset',token,{});
 const answer=await request('/api/chat',token,{message:'order my stuffs in cart'});
 assert.equal(answer.action,'clarify');assert.ok(answer.message.includes(chicken.name));
 assert.equal((await mcp(token,'preview_order')).isError,true);
 assert.equal((await request('/api/cart/add',token,args)).status,400);
 assert.equal((await mcp(token,'place_order',{confirmation_id:previous})).isError,true);
 const menu=(await mcp(token,'search_restaurants',{limit:3000})).structuredContent.dishes;
 assert.ok(menu.length&&menu.every(d=>d.veg_type==='veg'));
 await request('/api/order-diet',token,{diet:null});
 assert.equal((await mcp(token,'place_order',{confirmation_id:previous})).isError,true);
 await request('/api/profile',token,{diet:'veg'});
 assert.equal((await request('/api/me',token)).cart.items.length,0);
 await request('/api/order-diet',token,{diet:null});
 assert.equal((await mcp(token,'add_to_cart',args)).isError,true);
});
test('No sweets survives a dessert search and preview uses the complete cart',async()=>{
 const token=await newUser({city:'Delhi',diet:'nonveg',allergens:[]});
 await request('/api/chat',token,{message:'show me desserts'});
 const result=await request('/api/chat',token,{message:'not sweet it can be anything under 700 under 30 mins'});
 assert.equal(result.action,'preview',result.message);
 assert.ok(result.cart.items.every(d=>d.cuisine!=='Desserts'&&d.eta_minutes<=30));
 assert.ok(result.cart.total<=700);
 assert.doesNotMatch(result.message,/matches your dietary restrictions/i);
 const sweet=dishes.find(d=>d.name==='Peanut Chikki'&&allowed(d,profile({city:'Delhi'})));
 await mcp(token,'add_to_cart',{dish_id:sweet.id});
 assert.notEqual((await request('/api/chat',token,{message:'yes'})).action,'placed');
 assert.equal((await request('/api/chat',token,{message:'order my stuffs in cart'})).action,'clarify');
});
test('Jain mode persists across city changes and only returns Jain vegetarian dishes',async()=>{
 const token=await newUser({city:'Delhi',diet:'nonveg',allergens:[]});
 await request('/api/order-diet',token,{diet:'jain'});
 await request('/api/profile',token,{city:'Mumbai'});
 const result=await request('/api/search?veg=true',token);
 assert.ok(result.dishes.length&&result.dishes.every(d=>d.jain_friendly&&d.veg_type==='veg'));
});
test('Hinglish preferences, quantity edits and live order events',async()=>{
 const token=await newUser({city:'Delhi',diet:'nonveg',allergens:[],budget:1500});
 const chat=message=>request('/api/chat',token,{message});
 const initial=await chat('sirf veg teekha 900 ke andar moongfali nahi');
 assert.equal(initial.action,'preview',initial.message);
 assert.ok(initial.cart.items.every(d=>d.veg_type==='veg'&&d.spice_level>=4&&!d.allergens.includes('peanut')));
 const doubled=await chat('do kar do');
 assert.equal(doubled.cart.items[0].quantity,2);
 const placed=await chat('haan');
 assert.equal(placed.action,'placed');
 const response=await fetch(app.url+'/api/orders/events',{headers:{Authorization:'Bearer '+token}});
 assert.match(response.headers.get('content-type'),/event-stream/);
 const reader=response.body.getReader();
 const frame=new TextDecoder().decode((await reader.read()).value);
 assert.ok(frame.includes(placed.order.id)&&frame.includes('PLACED'));
 await reader.cancel();
});
test('Asking to place my order repeats a preview until explicit approval',async()=>{
 const token=await newUser({city:'Delhi',diet:'veg',allergens:[],budget:1000});
 const chat=message=>request('/api/chat',token,{message});
 const first=await chat('veg meal under 500');
 assert.equal(first.action,'preview');
 const second=await chat('place my order');
 assert.equal(second.action,'preview');
 assert.notEqual(first.preview.confirmation_id,second.preview.confirmation_id);
 assert.equal((await request('/api/orders',token)).orders.length,0);
 assert.equal((await chat('yes')).action,'placed');
});
test('Simulator, expiry and catalogue isolation use the same commerce rules',async()=>{
 const {execute,fresh}=await import('../dist/server/index.js');
 const state=fresh(),user=profile(p);
 const menu=execute('get_menu',{restaurant_id:safe.restaurant_id},user,state);
 assert.equal('description' in menu.restaurant,false);
 execute('add_to_cart',{dish_id:safe.id},user,state);
 const expired=execute('preview_order',{},user,state);
 state.confirmation.expires=Date.now()-1;
 assert.throws(()=>execute('place_order',expired,user,state),/unexpired/);
 const current=execute('preview_order',{},user,state);
 const order=execute('place_order',{confirmation_id:current.confirmation_id,confirm_over_budget:true},user,state);
 for(const [i,status] of ['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'].entries()){
  order.created_at=Date.now()-i*30000;
  assert.equal(execute('track_order',{order_id:order.id},user,state).status,status);
 }
 assert.throws(()=>execute('cancel_order',{order_id:order.id},user,state),/preparation/);
});
test('Dashboard boots with real selector semantics and renders only eligible dishes',async()=>{
 const nodes=new Map();
 const element=()=>({hidden:true,classList:{toggle(){},add(){},remove(){}},setAttribute(k,v){this[k]=v},addEventListener(){}});
 const filters=['all','veg','jain'].map(filter=>({...element(),dataset:{filter}}));
 const document={
  addEventListener(){},body:{style:{}},
  querySelectorAll:s=>s==='.filter'?filters:[],
  querySelector(s){
   if(s==='.filter')return filters[0];
   if(!nodes.has(s))nodes.set(s,element());
   return nodes.get(s)
  }
 };
 const signup=await fetch(app.url+'/api/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({name:'Dashboard Test',email:'dashboard@example.com',password:crypto.randomUUID(),diet:'nonveg',city:'Delhi'})});
 const headers={cookie:signup.headers.get('set-cookie').split(';')[0],'Content-Type':'application/json'};
 await fetch(app.url+'/api/order-diet',{method:'POST',headers,body:JSON.stringify({diet:'veg'})});
 const source=readFileSync(new URL('../client/app.js',import.meta.url),'utf8');
 const context={document,window:{addEventListener(){},scrollTo(){}},location:{pathname:'/dashboard',hash:''},
  localStorage:{getItem(){},setItem(){},removeItem(){}},setTimeout(){},clearTimeout,clearInterval,
  fetch:path=>fetch(app.url+path,{headers})};
 await vm.runInNewContext(source.replace('}boot();','}return boot();'),context);
 assert.equal(document.querySelector('#dashboardApp').hidden,false,document.querySelector('#toast').textContent);
 assert.equal(filters[1]['aria-pressed'],'true');
 assert.equal(filters[0]['aria-pressed'],'false');
 const html=document.querySelector('#dishes').innerHTML;
 assert.match(html,/dish-card/);
 assert.doesNotMatch(html,/Non-veg|Chicken|Egg Fried Rice/);
});
test('Mild rice, flexible follow-ups and a cart already over budget',async()=>{
 const user={city:'Bengaluru',diet:'jain',allergens:['peanut','gluten'],budget:500};
 const token=await newUser(user);
 const chat=message=>request('/api/chat',token,{message});
 await mcp(token,'add_to_cart',{dish_id:'D2106',quantity:2});
 const blocked=await chat('okay not spicy but contains rice');
 assert.equal(blocked.action,'clarify');
 assert.match(blocked.message,/₹182 over/);
 assert.equal(blocked.cart.total,682);
 await mcp(token,'add_to_cart',{dish_id:'D2106',quantity:0});
 const choices=await chat('no nothing it can be anything');
 assert.equal(choices.action,'alternative');
 assert.ok(choices.suggestions.length&&choices.suggestions.every(d=>allowed(d,profile(user))&&d.spice_level<=2));
 const rice=await chat('i want to eat something which contains rice');
 assert.equal(rice.action,'preview',rice.message);
 assert.match(rice.cart.items[0].name,/rice|biryani/i);
 assert.ok(rice.cart.items[0].spice_level<=2);
 assert.equal((await chat('rice')).action,'clarify');
});
test('Profile edits require an address and persist only valid changes',async()=>{
 const token=await newUser({city:'Delhi',allergens:[],diet:'veg'});
 const update=body=>request('/api/profile',token,body);
 assert.equal((await update({name:'First',address:'  Flat 2, Test Road  '})).profile.address,'Flat 2, Test Road');
 assert.equal((await update({name:'Rejected',address:'  '})).status,400);
 assert.equal((await request('/api/me',token)).profile.name,'First');
 assert.equal((await update({name:'Second',address:'Flat 3'})).profile.name,'Second');
 assert.equal((await request('/api/me',token)).profile.address,'Flat 3');
});
test('Voice fills the draft for review and reads the latest reply on demand',()=>{
 const source=readFileSync(new URL('../client/app.js',import.meta.url),'utf8');
 const input={value:'',focus(){}},button={};
 let recognition,spoken;
 class SpeechRecognition{start(){recognition=this}}
 const voice=vm.runInNewContext(source.slice(source.indexOf('let voiceInput='),source.indexOf('function renderGenie()'))+';({dictate,readReply})',{
  window:{SpeechRecognition,speechSynthesis:{speak:u=>spoken=u.text,cancel:()=>{spoken=null}}},
  SpeechSynthesisUtterance:class{constructor(text){this.text=text}},
  messages:[{role:'bot',text:'Your cart is ready'}],$:id=>id==='#chatInput'?input:button
 });
 voice.dictate();
 recognition.onresult({results:[[{transcript:'rice please'}]]});
 recognition.onend();
 assert.equal(input.value,'rice please');assert.equal(button.textContent,'Speak');
 voice.readReply();assert.equal(spoken,'Your cart is ready');
 voice.dictate();assert.equal(spoken,null);
});
test('Budget follow-ups change language and accept a one-order total without changing the profile',async()=>{
 const token=await newUser({city:'Bengaluru',diet:'jain',allergens:['peanut','gluten'],budget:500});
 await mcp(token,'add_to_cart',{dish_id:'D2106',quantity:2});
 const chat=message=>request('/api/chat',token,{message});
 const initial=await chat('not spicy but contains rice');
 assert.match(initial.message,/₹182 over/);
 const again=await chat('I have a higher budget, add anyway');
 assert.match(again.message,/Please increase your budget/);
 const follow=await chat('han main Apna budget reduce Nahin karungi Mera higher budget hai tum uska tension Bina liye add karo');
 assert.match(follow.message,/Naya total budget/);assert.equal(follow.cart.total,682);
 const increased=await chat('1200');
 assert.equal(increased.action,'preview',increased.message);
 assert.ok(increased.cart.total<=1200);
 assert.equal((await request('/api/me',token)).profile.budget,500);
 assert.equal((await chat('haan')).action,'extra_confirmation');
 const placed=await chat('haan');assert.match(placed.message,/place ho gaya/);
 assert.equal((await request('/api/orders',token)).orders[0].id,placed.order.id);
});
test('Time suggestions in English and Hinglish stay within profile and leave cart unchanged',async()=>{
 const token=await newUser({city:'Delhi',diet:'jain',allergens:['peanut','gluten']});
 for(const [message,pattern] of [['suggest me something based on time',/For (breakfast|lunch|evening snacks|dinner)/],['abhi kya khau',/ke liye/]]){
  const answer=await request('/api/chat',token,{message});
  assert.match(answer.message,pattern);
  assert.equal(answer.cart.total,0);
  assert.ok(answer.suggestions.every(d=>d.jain_friendly&&!d.allergens.some(a=>['peanut','gluten'].includes(a))));
 }
});
test('Usual ranks repeated orders, respects restaurant and excludes cancellations',async()=>{
 const {agentTurn,fresh}=await import('../dist/server/index.js');
 const user=profile({city:'Delhi',budget:5000}),state=fresh();
 const options=dishes.filter(d=>allowed(d,user));
 const a=options[0],b=options.find(d=>d.restaurant_id!==a.restaurant_id);
 const past=d=>({status:'DELIVERED',items:[{...d,quantity:1,restaurant_name:restaurants.find(r=>r.id===d.restaurant_id).name}]});
 state.orders=[past(b),past(a),past(a)];
 assert.equal(agentTurn('my usual',user,state).cart.items[0].id,a.id);
 state.cart={};state.chat={};
 const restaurant=state.orders[0].items[0].restaurant_name;
 assert.equal(agentTurn('my usual from '+restaurant,user,state).cart.items[0].id,b.id);
 state.orders[0].status='CANCELLED';state.cart={};state.chat={};
 assert.equal(agentTurn('my usual from '+restaurant,user,state).action,'clarify');
});
test('Pune follow-ups explain remaining money and propose swaps without mutating the cart',async()=>{
 const token=await newUser({city:'Pune',diet:'veg',allergens:['peanut']});
 const chat=message=>request('/api/chat',token,{message});
 await mcp(token,'add_to_cart',{dish_id:'D2675'});
 await chat('spicy veg meal under ₹300, no peanuts');
 for(const message of ['something buttery it should contain butter','you could have suggested me paneer butter masala']){
  const butter=await chat(message);
  assert.equal(butter.action,'alternative',butter.message);
  assert.match(butter.message,/Replace.*Paneer Butter Masala/);
  assert.ok(butter.milder);
  assert.equal(butter.cart.total,286);
 }
 const rice=await chat('okays find kar sakte ho jismein rice Ho');
 assert.match(rice.message,/ki jagah.*Rice/);
 const read=await chat('remaining 14 means?');
 assert.match(read.message,/₹300 − ₹286 = ₹14/);
 assert.deepEqual(read.trace.map(t=>t.name),['view_cart']);
 assert.equal(read.cart.total,286);
 const changed=await chat('yes');
 assert.equal(changed.action,'preview');
 assert.equal(changed.cart.items.length,1);
 assert.match(changed.cart.items[0].name,/Rice/);
 const price=changed.cart.total;
 await chat('I have increased my budget');
 assert.match((await chat('my budget is more than 300')).message,/maximum/);
 const budget=await chat('my budget is 700');
 assert.equal(budget.cart.total,price);
 assert.equal(budget.action,'preview');
});
test('A stale yes refreshes checkout and vague budget increases never authorize placement',async()=>{
 const token=await newUser({city:'Pune',diet:'veg',allergens:[]});
 const chat=message=>request('/api/chat',token,{message});
 await mcp(token,'add_to_cart',{dish_id:'D2675'});
 await chat('checkout my cart under 300');
 await mcp(token,'add_to_cart',{dish_id:'D2675'});
 const blocked=await chat('yes');
 assert.equal(blocked.action,'clarify');
 const checkout=await chat('Yash Mera card mein jo chij hai usko order karo');
 assert.equal(checkout.action,'clarify');
 for(const msg of ['I have increased my budget','my budget is more than 300']){
  const answer=await chat(msg);assert.equal(answer.action,'clarify');assert.equal(answer.cart.total,572);
 }
 const review=await chat('700');
 assert.equal(review.action,'preview',review.message);
 assert.equal(review.cart.total,572);
 assert.equal((await chat('yes')).action,'extra_confirmation');
 assert.equal((await request('/api/orders',token)).orders.length,0);
 await mcp(token,'add_to_cart',{dish_id:'D2675',replace:true,quantity:1});
 assert.equal((await chat('yes')).action,'preview');
 assert.equal((await request('/api/orders',token)).orders.length,0);
});
test('Short checkout requests review the live Pune cart after a budget warning',async()=>{
 const token=await newUser({city:'Pune',diet:'nonveg',allergens:[],budget:1500});
 const chat=message=>request('/api/chat',token,{message});
 const set=quantity=>mcp(token,'add_to_cart',{dish_id:'D1472',quantity,replace:true});
 assert.equal((await chat('okaty order')).action,'clarify');
 await set(2);
 assert.equal((await chat('checkout my cart under 300')).action,'clarify');
 await set(1);
 for(const text of ['okaty order','okay order','order','ok order it','order karo','please order now']){
  const r=await chat(text);
  assert.equal(r.action,'preview',r.message);
  assert.deepEqual(r.trace.map(step=>step.name),['view_cart','preview_order']);
  assert.equal(r.cart.total,231);assert.equal(r.cart.budget,1500);assert.equal(r.cart.chat_limit,300);
 }
 assert.equal((await request('/api/orders',token)).orders.length,0);
 assert.equal((await chat('yes')).action,'placed');
});
test('The served HTML versions the dashboard script and stylesheet',async()=>{
 const html=await (await fetch(app.url+'/')).text();
 for(const file of ['app.js','style.css']){
  const asset=html.match(new RegExp('/'+file+'\\?v=[a-f0-9]{16}'))?.[0];
  assert.ok(asset,file);
  const response=await fetch(app.url+asset);
  assert.equal(response.headers.get('cache-control'),'no-cache');
  assert.equal(await response.text(),readFileSync(new URL('../client/'+file,import.meta.url),'utf8'));
 }
});
test('Group guests can add eligible dishes but cannot see the host profile or reuse closed links',async()=>{
 const host=await newUser({...p,address:'Private host address',budget:5000});
 const manage=action=>request('/api/group',host,{action});
 const visit=(invite,dish_id)=>request('/api/group/visit',null,{invite,dish_id});
 const {invite}=await manage('start');
 const menu=await visit(invite);
 assert.equal(menu.status,200);
 assert.ok(menu.menu.length&&menu.menu.every(d=>d.veg_type==='veg'&&!d.allergens.includes('peanut')));
 assert.ok(!JSON.stringify(menu).includes('Private host address'));
 assert.equal((await visit(invite,unsafe.id)).status,400);
 assert.equal((await visit(invite,safe.id)).items[0].quantity,1);
 const previous=await request('/api/order/preview',host,{});
 await visit(invite,safe.id);
 assert.equal((await request('/api/order/place',host,{confirmation_id:previous.confirmation_id})).status,400);
 assert.equal((await request('/api/cart',host)).items[0].quantity,2);
 await manage('stop');
 assert.equal((await visit(invite)).status,410);
 const expiring=await manage('start');
 const now=Date.now;
 try{Date.now=()=>now()+7201000;assert.equal((await visit(expiring.invite)).status,410)}finally{Date.now=now}
 const next=await manage('start');
 const preview=await request('/api/order/preview',host,{});
 const placed=await request('/api/order/place',host,{confirmation_id:preview.confirmation_id});
 assert.equal(placed.order_id,placed.id);assert.ok(placed.id);
 assert.equal((await visit(next.invite,safe.id)).status,410);
});
test('Weather suggestions and open-ended requests return choices without adding dishes',async()=>{
 const {agentTurn,fresh}=await import('../dist/server/index.js');
 const user=profile({city:'Pune',diet:'veg',allergens:['peanut']});
 const state=fresh();
 const ask='suggest me something based on weather';
 const rainy=agentTurn(ask,user,state,{weather:{rain:true,temp:22}});
 assert.match(rainy.message,/Rain in Pune/);
 assert.ok(rainy.suggestions.every(d=>allowed(d,user)));
 assert.match(agentTurn(ask,user,state).message,/weather unavailable/);
 const other=agentTurn('no nothing in mind u suggest',user,state);
 assert.equal(other.action,'alternative');assert.ok(other.suggestions.length);
 assert.equal(other.cart.total,0);
});
test('Genie shows the order success popup only after placement',async()=>{
 const source=readFileSync(new URL('../client/app.js',import.meta.url),'utf8');
 const send=source.split('\n').find(line=>line.startsWith('async function sendChat'));
 const shown=[];
 let action='preview';
 const sendChat=vm.runInNewContext(send+';sendChat',{
  busy:false,changingDiet:false,token:'',messages:[],renderLog(){},updateCart(){},TextDecoder,
  drawerType:'genie',location:{hash:''},showOrderSuccess:o=>shown.push(o),
  fetch:async()=>new Response('event: result\ndata: '+JSON.stringify({action,message:'ok',order:{id:'demo'}})+'\n\n')
 });
 await sendChat('order');assert.equal(shown.length,0);
 action='placed';await sendChat('yes');assert.equal(shown[0].id,'demo');
});
test('MCP handshake and required tools',async()=>{let r=await request('/mcp',u,{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26'}});assert.equal(r.result.protocolVersion,'2025-03-26');r=await request('/mcp',u,{jsonrpc:'2.0',id:2,method:'tools/list'});assert.equal(r.result.tools.length,8)});
test('MCP denies missing bearer',async()=>assert.equal((await request('/mcp',null,{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'view_cart'}})).status,401));
test('Allergens and diet blocked',async()=>{assert.equal((await mcp(u,'add_to_cart',{dish_id:unsafe.id})).isError,true);const d=dishes.find(d=>restaurants.find(r=>r.id===d.restaurant_id).city===p.city&&d.veg_type==='nonveg');assert.equal((await mcp(u,'add_to_cart',{dish_id:d.id})).isError,true)});
test('Closed restaurant blocked',async()=>{assert.ok(closed);assert.equal((await mcp(u,'add_to_cart',{dish_id:closed.id})).isError,true)});
test('User isolation, confirmation and replay',async()=>{await mcp(u,'add_to_cart',{dish_id:safe.id});assert.equal((await mcp(v,'view_cart')).structuredContent.total,0);assert.equal((await mcp(u,'place_order',{confirmation_id:'fake'})).isError,true);const preview=(await mcp(u,'preview_order')).structuredContent;assert.ok(preview.confirmation_id);assert.equal((await mcp(v,'place_order',{confirmation_id:preview.confirmation_id})).isError,true);const placed=await mcp(u,'place_order',{confirmation_id:preview.confirmation_id});assert.equal(placed.structuredContent.status,'PLACED');assert.equal((await mcp(u,'place_order',{confirmation_id:preview.confirmation_id})).isError,true);assert.equal((await mcp(v,'track_order',{order_id:placed.structuredContent.id})).isError,true)});
test('Preview invalidates on cart change and high value requires second approval',async()=>{await mcp(v,'add_to_cart',{dish_id:safe.id,quantity:20});const first=(await mcp(v,'preview_order')).structuredContent;assert.ok(first.total>2000);await mcp(v,'add_to_cart',{dish_id:safe.id,quantity:1});assert.equal((await mcp(v,'place_order',{confirmation_id:first.confirmation_id})).isError,true);const second=(await mcp(v,'preview_order')).structuredContent;assert.equal((await mcp(v,'place_order',{confirmation_id:second.confirmation_id})).isError,true);assert.equal((await mcp(v,'place_order',{confirmation_id:second.confirmation_id,confirm_high_value:true,confirm_over_budget:true})).structuredContent.status,'PLACED')});
test('City change clears mismatched cart',async()=>{await mcp(u,'add_to_cart',{dish_id:safe.id});let x=await request('/api/profile',u,{city:'Mumbai'});assert.equal(x.cart.items.length,0);let c=await request('/api/catalog?city=Mumbai',u);assert.equal(c.restaurants.length,20)});
test.after(async()=>app.close());
test('Genie never previews conflicting existing cart, and new chat invalidates a pending confirmation',async()=>{const x=await newUser({diet:'nonveg',city:'Bengaluru',allergens:[],budget:1000});let d=dishes.find(d=>d.allergens.includes('peanut')&&allowed(d,profile({diet:'nonveg',city:'Bengaluru'})));await mcp(x,'add_to_cart',{dish_id:d.id});let chat=await request('/api/chat',x,{message:'a vegetarian meal under 500, no peanuts'});assert.equal(chat.action,'clarify');assert.equal((await request('/api/chat',x,{message:'yes'})).action,'reply');await mcp(x,'add_to_cart',{dish_id:d.id,quantity:0,replace:true});chat=await request('/api/chat',x,{message:'a vegetarian meal under 500, no peanuts'});assert.equal(chat.action,'preview');await request('/api/chat/reset',x,{});assert.equal((await request('/api/chat',x,{message:'yes'})).action,'reply')});
test('Email account signup, hashed-session cookie, profile and order persistence, password check, logout',async()=>{
 const email='qa-'+crypto.randomUUID()+'@example.test',password='demo-testing-only-26!';
 const post=async(path,body,cookie='')=>{const r=await fetch(app.url+path,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],header:r.headers.get('set-cookie')}};
 const signup=await post('/api/auth/signup',{email,password,name:'Demo User',phone:'9876543210',city:'Bengaluru'});
 assert.equal(signup.status,200,JSON.stringify(signup.body));assert.equal(signup.body.signed_in,true);assert.equal(signup.body.email,email);assert.ok(signup.header.includes('HttpOnly'));assert.ok(!JSON.stringify(signup.body).includes(password));assert.ok(signup.cookie);
 const cookie=signup.cookie;
 const blank=await post('/api/profile',{address:'   ',name:'Unsaved'},cookie);
 assert.equal(blank.status,400);
 const prof=await post('/api/profile',{diet:'veg',allergens:['peanut'],budget:550,address:'Test demo address',phone:'9000000000'},cookie);assert.equal(prof.body.profile.address,'Test demo address');assert.equal(prof.body.profile.budget,550);assert.equal(prof.body.profile.phone,'9000000000');
 const dish=dishes.find(d=>allowed(d,profile({diet:'veg',city:'Bengaluru',allergens:['peanut'],budget:550}))&&d.price<=550);
 assert.equal((await post('/api/cart/add',{dish_id:dish.id,quantity:1},cookie)).status,200);
 const pre=await post('/api/order/preview',{},cookie);assert.ok(pre.body.confirmation_id);
 const ordered=await post('/api/order/place',{confirmation_id:pre.body.confirmation_id,payment_method:'demo_card'},cookie);
 assert.equal(ordered.body.payment.status,'DEMO_PAID');assert.equal(ordered.body.payment.method,'demo_card');assert.equal(ordered.body.delivery_partner.simulated,true);
 assert.equal((await post('/api/auth/logout',{},cookie)).status,200);
 assert.equal((await fetch(app.url+'/api/me',{headers:{Cookie:cookie}})).status,401);
 assert.equal((await post('/api/auth/login',{email,password:'totally incorrect!'})).status,401);
 const login=await post('/api/auth/login',{email:email.toUpperCase(),password});assert.equal(login.status,200,JSON.stringify(login.body));assert.equal(login.body.profile.address,'Test demo address');assert.equal(login.body.profile.diet,'veg');assert.notEqual(login.cookie,cookie);
 const orders=await fetch(app.url+'/api/orders',{headers:{Cookie:login.cookie}}).then(r=>r.json());assert.equal(orders.orders[0].id,ordered.body.id);assert.equal(orders.orders[0].payment.method,'demo_card');
 assert.equal((await post('/api/auth/signup',{email,password,name:'Another User',city:'Bengaluru'})).status,409);
});
test('Mumbai category coverage faithfully reflects dataset, missing North Indian and desserts',async()=>{
 const t=await newUser({diet:'nonveg',allergens:[],city:'Mumbai',budget:500});
 const cat=await request('/api/catalog?city=Mumbai',t);assert.equal(cat.restaurants.length,20);
 assert.ok(cat.dishes.some(d=>d.cuisine==='Biryani'));assert.equal(cat.dishes.some(d=>d.cuisine==='North Indian'||d.cuisine==='Desserts'),false);
 const m=await mcp(t,'search_restaurants',{cuisine:'Desserts'});assert.equal(m.structuredContent.total_matches,0)
});

test('Public landing and account routes, protected dashboard, profile, search, cart-aware Genie, logout',async()=>{
 const html=async(path,cookie='')=>{const response=await fetch(app.url+path,{redirect:'manual',headers:cookie?{Cookie:cookie}:{}});return {status:response.status,location:response.headers.get('location'),body:await response.text()}};
 const landing=await html('/');assert.equal(landing.status,200);assert.match(landing.body,/id="landingView"/);assert.match(landing.body,/href="\/signup"/);
 assert.equal((await html('/dashboard')).location,'/login');assert.equal((await html('/login')).status,200);assert.equal((await html('/signup')).status,200);
 const email='workflow-'+crypto.randomUUID()+'@example.test',password='unique-demo-testing-26!';
 const post=async(path,body,cookie='')=>{const x=await fetch(app.url+path,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:x.status,body:await x.json(),cookie:x.headers.get('set-cookie')?.split(';')[0]}};
 const signed=await post('/api/auth/signup',{email,password,name:'Test Foodie',city:'Mumbai',diet:'veg'});assert.equal(signed.body.profile.diet,'veg');assert.equal(signed.status,200);let cookie=signed.cookie;
 assert.equal((await html('/',cookie)).location,'/dashboard');
 assert.match((await html('/dashboard',cookie)).body,/href="\/dashboard#home" class="brand"/);
 assert.equal((await html('/dashboard',cookie)).status,200);assert.equal((await html('/login',cookie)).location,'/dashboard');
 const updated=await post('/api/profile',{city:'Bengaluru',address:'Fictional test address',diet:'veg',allergens:['peanut'],budget:600},cookie);assert.equal(updated.body.profile.city,'Bengaluru');assert.equal(updated.body.profile.address,'Fictional test address');
 const menu=await post('/api/search',{query:'dosa',limit:3000},cookie);assert.ok(menu.body.dishes.length);assert.ok(menu.body.dishes[0].name.toLowerCase().includes('dosa'));assert.ok(menu.body.dishes.every(d=>d.veg_type==='veg'&&!d.allergens.includes('peanut')));
 const dish=menu.body.dishes.find(d=>d.name.toLowerCase().includes('dosa')&&d.price<=600);assert.ok(dish);assert.equal((await post('/api/cart/add',{dish_id:dish.id,quantity:1},cookie)).status,200);
 const pending=await post('/api/chat',{message:'order things in my cart'},cookie);assert.equal(pending.body.action,'preview',pending.body.message);assert.equal(pending.body.cart.items[0].id,dish.id);assert.equal(pending.body.preview.total,dish.price);assert.deepEqual(pending.body.trace.map(t=>t.name),['view_cart','preview_order']);
 const before=await fetch(app.url+'/api/orders',{headers:{Cookie:cookie}}).then(r=>r.json());assert.equal(before.orders.length,0);
 const placed=await post('/api/chat',{message:'yes'},cookie);assert.equal(placed.body.action,'placed');assert.equal(placed.body.order.items[0].id,dish.id);assert.equal(placed.body.cart.items.length,0);
 assert.equal((await html('/logout',cookie)).status,200);await post('/api/auth/logout',{},cookie);assert.equal((await html('/dashboard',cookie)).location,'/login');
 const relogin=await post('/api/auth/login',{email,password});assert.equal(relogin.status,200);assert.equal(relogin.body.profile.address,'Fictional test address');assert.deepEqual(relogin.body.profile.allergens,['peanut']);assert.equal(relogin.body.profile.budget,600);const orders=await fetch(app.url+'/api/orders',{headers:{Cookie:relogin.cookie}}).then(r=>r.json());assert.equal(orders.orders[0].id,placed.body.order.id)
});
test('Genie recognizes empty checkout, manual cart quantity updates and high-value approval',async()=>{
 const token=await newUser({city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:1000});
 assert.equal((await request('/api/chat',token,{message:'order everything in my cart'})).action,'clarify');
 await mcp(token,'add_to_cart',{dish_id:safe.id,quantity:1});
 const read=await request('/api/chat',token,{message:'show me my cart'});assert.equal(read.trace[0].name,'view_cart');
 const more=await request('/api/chat',token,{message:'make it two'});assert.equal(more.action,'preview');assert.equal(more.cart.items[0].quantity,2);
 await mcp(token,'add_to_cart',{dish_id:safe.id,quantity:20,replace:true});
 const preview=await request('/api/chat',token,{message:'checkout my cart'});assert.equal(preview.action,'preview');assert.ok(preview.preview.requires_extra_confirmation);
 assert.equal((await request('/api/chat',token,{message:'yes'})).action,'extra_confirmation');
 assert.equal((await request('/api/chat',token,{message:'yes'})).action,'placed')
});
test('Gemini HTTP failure falls back to Groq, malformed providers fall back to local engine',async()=>{
 const env={GEMINI_API_KEY:'test-gemini',GEMINI_MODEL:'test',GROQ_API_KEY:'test-groq',GROQ_MODEL:'test'};
 const seen=[];const mock=async url=>{seen.push(url);if(url.includes('googleapis'))return new Response('{}',{status:429});return new Response(JSON.stringify({choices:[{message:{tool_calls:[{function:{name:'interpret_intent',arguments:JSON.stringify({action:'order',query:'dosa'})}}]}}]}),{status:200})};
 const ok=await modelHint('I want a dosa',env,mock);assert.equal(ok.provider,'groq');assert.equal(ok.hint.query,'dosa');assert.equal(seen.length,2);assert.equal(ok.attempts[0].status,'http_429');
 const fallback=await modelHint('order something spicy',env,async()=>new Response(JSON.stringify({choices:[]}),{status:200}));assert.equal(fallback.provider,'local');assert.equal(fallback.attempts.length,2);const no=await modelHint('yes',env,async()=>{throw new Error('Provider called during confirmation')});assert.equal(no.provider,'local');assert.equal(no.attempts.length,0)
});
test('Supabase adapter: parameterized allowlisted operations, service-only request, no partial batch writes',async()=>{
 const env={SUPABASE_URL:'https://demo.supabase.co',SUPABASE_ANON_KEY:'public-test-key',SUPABASE_SERVICE_ROLE_KEY:'server-test-key'};
 const requests=[];const mock=async(url,init)=>{requests.push({url,init});const ops=JSON.parse(init.body).p_ops;return new Response(JSON.stringify(ops.map(o=>({row:o.op==='user_by_id'?{id:o.args[0]}:null,meta:{changes:1}}))),{status:200})};
 const db=supabaseDB(env,mock);const user=await db.prepare('SELECT users.*, accounts.email AS account_email FROM users LEFT JOIN accounts ON accounts.user_id=users.id WHERE users.id=?').bind('u').first();assert.equal(user.id,'u');
 await db.batch([db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind('token-hash'),db.prepare('DELETE FROM auth_attempts WHERE bucket=?').bind('bucket')]);
 assert.equal(requests.length,2);assert.equal(JSON.parse(requests[1].init.body).p_ops.length,2);assert.equal(requests[0].init.headers.apikey,'server-test-key');assert.throws(()=>db.prepare('DROP TABLE accounts'),/Unknown storage operation/);assert.throws(()=>supabaseDB({SUPABASE_URL:'https://demo.supabase.co'},mock),/not fully configured/)
});

test('Accepting a displayed food suggestion previews, never places immediately',async()=>{
 const token=await newUser({city:'Mumbai',diet:'veg',allergens:['peanut'],budget:500});
 const options=await request('/api/chat',token,{message:'show me biryani under 300'});assert.equal(options.action,'alternative',options.message);assert.ok(options.suggestions.length);
 const choice=await request('/api/chat',token,{message:'choose option 1'});assert.equal(choice.action,'preview');assert.equal(choice.cart.items[0].id,options.suggestions[0].id);const orders=await request('/api/orders',token);assert.equal(orders.orders.length,0);
 assert.equal((await request('/api/chat',token,{message:'yes'})).action,'placed')
});

test('Client search predicates: dish relevance wins over misleading restaurant names, multiword and veg match',()=>{
 const source=readFileSync(new URL('../client/app.js',import.meta.url),'utf8');
 const lines=source.split('\n').filter(l=>l.startsWith('const searchWords=')||l.startsWith('function searchRelevance(')||l.startsWith('function matchesSearch('));
 const logic=vm.runInNewContext(lines.join('\n')+'\n({matchesSearch,searchRelevance})');
 const dessert={name:'Fruit Custard',restaurant_name:'Biryani Kitchen',cuisine:'Desserts',veg_type:'veg',spice_level:1};
 const biryani={name:'Veg Dum Biryani',restaurant_name:'Urban Kitchen',cuisine:'Biryani',veg_type:'veg',spice_level:3};
 assert.ok(logic.searchRelevance(biryani,'biryani')>logic.searchRelevance(dessert,'biryani'));
 assert.equal(logic.matchesSearch(biryani,'veg dum'),true);assert.equal(logic.matchesSearch(biryani,'biriyani'),true);assert.equal(logic.matchesSearch({...biryani,veg_type:'nonveg'},'veg'),false)
});

test('MCP search, menu, checkout, simulated payments, tracking and cancellation',async()=>{
 const token=await newUser(p);
 async function call(name,args){
  const r=await mcp(token,name,args);
  assert.equal(r.isError,false,r.content[0].text);
  return r.structuredContent;
 }
 const mild=await call('search_restaurants',{max_spice:0});
 assert.ok(mild.dishes.every(d=>d.spice_level===0));
 const [dish]=(await call('search_restaurants',{max_price:p.budget})).dishes;
 const menu=await call('get_menu',{restaurant_id:dish.restaurant_id});
 assert.ok(menu.dishes.some(d=>d.id===dish.id&&d.eligible));
 for(const payment_method of ['demo_card','demo_upi','cash_on_delivery']){
  await call('add_to_cart',{dish_id:dish.id});
  const {confirmation_id,total}=await call('preview_order');
  assert.equal((await mcp(token,'place_order',{confirmation_id,payment_method:'unknown'})).isError,true);
  const {payment,order_id}=await call('place_order',{confirmation_id,payment_method});
  assert.ok(order_id);
  assert.equal(payment.method,payment_method);
  assert.equal(payment.simulated,true);
  assert.equal(payment.amount,total);
  assert.equal(payment.status,payment_method==='cash_on_delivery'?'PAY_ON_DELIVERY':'DEMO_PAID');
  assert.equal((await call('view_cart')).total,0);
  assert.equal((await call('track_order',{order_id})).order_id,order_id);
  await call('cancel_order',{order_id});
  assert.equal((await call('track_order',{order_id})).status,'CANCELLED');
 }
});

test('Invalid Gemini fields trigger Groq, valid Gemini skips Groq',async()=>{
 const env={GEMINI_API_KEY:'test',GROQ_API_KEY:'test'};
 const reply=quantity=>Response.json({choices:[{message:{tool_calls:[{function:{
  name:'interpret_intent',arguments:JSON.stringify({action:'order',quantity})
 }}]}}]});
 const primary=await modelHint('two dosas',env,async()=>reply(2));
 assert.equal(primary.provider,'gemini');
 assert.equal(primary.attempts.length,1);
 const backup=await modelHint('two dosas',env,async url=>reply(url.includes('googleapis')?'two':2));
 assert.equal(backup.provider,'groq');
 assert.equal(backup.hint.quantity,2);
});

test('SQLite profile and cart survive a server restart',async()=>{
 const {mkdtempSync,unlinkSync,rmdirSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'twiggy-'));
 const file=join(dir,'test.sqlite');
 const account={email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),name:'Restart Test',city:p.city};
 let instance=await start(0,file);
 async function api(path,body,cookie=''){
  const r=await fetch(instance.url+'/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(body)});
  assert.equal(r.status,200,path);
  return {cookie:r.headers.get('set-cookie')?.split(';')[0],data:await r.json()};
 }
 try{
  const first=await api('auth/signup',account);
  await api('profile',{address:'Test street',diet:'veg'},first.cookie);
  await api('cart/add',{dish_id:safe.id},first.cookie);
  await api('auth/logout',{},first.cookie);
  await instance.close();
  instance=await start(0,file);
  const login=await api('auth/login',account);
  assert.equal(login.data.profile.address,'Test street');
  assert.equal((await api('cart',undefined,login.cookie)).data.items[0].id,safe.id);
 }finally{
  await instance.close();
  unlinkSync(file);
  rmdirSync(dir);
 }
});

test('Weather chat uses a city forecast on provider failure and caches it',async t=>{
 const real=globalThis.fetch;
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(String(url).startsWith(app.url))return real(url,options);
  calls.push(String(url));
  if(String(url).includes('open-meteo'))return new Response('',{status:429});
  const data={instant:{details:{air_temperature:19.8}},next_1_hours:{details:{precipitation_amount:1}}};
  return Response.json({properties:{timeseries:[{time:new Date().toISOString(),data}]}})
 });
 const token=await newUser({...p,city:'Mumbai'});
 for(const message of ['Suggest something based on weather','mausam']){
  const r=await request('/api/chat',token,{message});
  assert.match(r.message,/Rain forecast in Mumbai.*20.*MET Norway/);
  assert.ok(r.suggestions.length);
  assert.equal(r.cart.total,0);
 }
 assert.equal(calls.length,2);
 assert.match(calls[1],/lat=19.076&lon=72.8777/);
});
test('Weather chat handles current readings and unavailable providers',async t=>{
 const real=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(String(url).startsWith(app.url))return real(url,options);
  if(String(url).includes('latitude=28.6139'))return Response.json({current:{temperature_2m:33,precipitation:0}});
  throw Error('offline')
 });
 for(const [city,expected] of [['Delhi',/Delhi.*33.*Open-Meteo/],['Chennai',/weather unavailable/]]){
  const token=await newUser({...p,city});
  const r=await request('/api/chat',token,{message:'weather'});
  assert.match(r.message,expected);
  assert.ok(r.suggestions.length);
  assert.equal(r.cart.total,0)
 }
});
