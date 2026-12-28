// Catalogue text is untrusted; descriptions are never passed into the ordering engine.
const cities=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'];
const centers={Bengaluru:[12.9716,77.5946],Mumbai:[19.076,72.8777],Delhi:[28.6139,77.209],Hyderabad:[17.385,78.4867],Chennai:[13.0827,80.2707],Pune:[18.5204,73.8567]};
const rmap=new Map(restaurants.map(r=>[r.id,r])),dmap=new Map(dishes.map(d=>[d.id,d]));
const allergenKeys=['peanut','tree_nut','dairy','gluten','soy','egg','shellfish'];
const norm=s=>String(s??'').toLowerCase().trim();
const queryWords=q=>norm(q).replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean).map(x=>({biriyani:'biryani',briyani:'biryani',biriani:'biryani',noodles:'noodle',desserts:'dessert',vegetarian:'veg'}[x]||x));
function queryRelevance(d,r,q,dishOnly=false){const words=queryWords(q), name=norm(d.name+' '+d.veg_type+(d.jain_friendly?' jain':'')), cat=norm(r.cuisine+' '+name), all=norm(r.name+' '+cat);if(norm(q)==='rice'&&/\bbiryani\b/i.test(d.name))return 2;
const match=f=>words.every(x=>x==='veg'?d.veg_type==='veg':f.includes(x));return match(name)?3:!dishOnly&&match(cat)?2:!dishOnly&&match(all)?1:0}
function allergen(s){s=norm(s).replace(/s$/,'').replace(/[- ]/g,'_');return ({peanut:'peanut',groundnut:'peanut',nut:'tree_nut',tree_nut:'tree_nut',milk:'dairy',wheat:'gluten',egg:'egg',prawn:'shellfish',shrimp:'shellfish',shellfish:'shellfish',soy:'soy',dairy:'dairy',gluten:'gluten'})[s]||s}
function profile(p={}){const city=cities.find(c=>norm(c)===norm(p.city))||'Bengaluru';return {orderDiet:['veg','jain'].includes(p.orderDiet)?p.orderDiet:null,name:String(p.name||'').trim().slice(0,60),phone:String(p.phone||'').replace(/[^+0-9 -]/g,'').slice(0,20),city,address:String(p.address||'').trim().slice(0,180),diet:['veg','nonveg','jain','eggetarian'].includes(p.diet)?p.diet:'nonveg',allergens:[...new Set((Array.isArray(p.allergens)?p.allergens:[]).map(allergen))],budget:Math.min(100000,Math.max(1,Number(p.budget)||500)),lat:p.lat!=null&&Number.isFinite(+p.lat)&&Math.abs(+p.lat)<=90?+p.lat:centers[city][0],lng:p.lng!=null&&Number.isFinite(+p.lng)&&Math.abs(+p.lng)<=180?+p.lng:centers[city][1]}}
function fresh(){return {cart:{},orders:[],confirmation:null,chat:{}}}
function travel(r,p){let rd=Math.PI/180,a=Math.sin((r.lat-p.lat)*rd/2)**2+Math.cos(p.lat*rd)*Math.cos(r.lat*rd)*Math.sin((r.lng-p.lng)*rd/2)**2;return Math.ceil(2*6371*Math.asin(Math.sqrt(Math.min(1,a)))*2.4+4)}
function eta(d,p){return d.prep_minutes+travel(rmap.get(d.restaurant_id),p)}
function allowed(d,p,extra={}){const r=rmap.get(d.restaurant_id), diets=[p.diet,p.orderDiet,extra.diet,extra.veg_type].filter(Boolean);if(!r||r.city!==p.city||!r.is_open||extra.exclude_sweets&&r.cuisine==='Desserts')return false;for(let diet of diets){if(diet==='jain'&&(!d.jain_friendly||d.veg_type!=='veg'))return false;if(diet==='veg'&&d.veg_type!=='veg')return false;if(diet==='eggetarian'&&d.veg_type==='nonveg')return false;if(diet==='egg'&&d.veg_type!=='egg')return false}return !d.allergens.some(a=>[...p.allergens,...(extra.allergens||[]),...(extra.exclude_allergens||[])].map(allergen).includes(a))}
function decorate(d,p){const r=rmap.get(d.restaurant_id);return {...d,restaurant_name:r.name,cuisine:r.cuisine,eta_minutes:eta(d,p)}}
function restaurantSafe(r,p){const ds=dishes.filter(d=>d.restaurant_id===r.id);return {id:r.id,name:r.name,city:r.city,cuisine:r.cuisine,rating:r.rating,is_open:r.is_open,open_hours:r.open_hours,price_band:r.price_band,lat:r.lat,lng:r.lng,eta_minutes:Math.min(...ds.map(d=>eta(d,p))),min_price:Math.min(...ds.map(d=>d.price))}}
function search(p,a={}){const city=p.city, query=norm(a.query||a.name||a.search), cuisine=norm(a.cuisine), price=Number(a.max_price??a.price_max??a.budget??Infinity), maxEta=Number(a.max_eta_minutes??a.max_eta??a.delivery_eta??Infinity), minRating=Number(a.min_rating??a.rating??0), spice=a.min_spice??a.spice_level??0;
const filter={...a};if([true,'true'].includes(a.veg)||[true,'true'].includes(a.vegetarian))filter.diet=a.diet==='jain'?'jain':'veg';
let results=dishes.filter(d=>{const r=rmap.get(d.restaurant_id);return r.city===city&&r.rating>=minRating&&(!cuisine||norm(r.cuisine).includes(cuisine))&&(!query||queryRelevance(d,r,query,a.dish_only))&&d.price<=price&&eta(d,p)<=maxEta&&d.spice_level>=Number(spice)&&(a.max_spice==null||d.spice_level<=a.max_spice)&&allowed(d,p,filter)});
results.sort((a,b)=>(query?queryRelevance(b,rmap.get(b.restaurant_id),query)-queryRelevance(a,rmap.get(a.restaurant_id),query):0)||b.rating-a.rating||eta(a,p)-eta(b,p)||a.price-b.price);
const matching=[...new Set(results.map(d=>d.restaurant_id))].map(id=>restaurantSafe(rmap.get(id),p));
return {city,restaurants:matching, dishes:results.slice(0,Math.min(3000,Math.max(1,+a.limit||40))).map(d=>decorate(d,p)),total_matches:results.length}}
function cart(p,s){const items=Object.entries(s.cart).filter(([id,q])=>dmap.has(id)&&q>0).map(([id,quantity])=>({...decorate(dmap.get(id),p),dish_id:id,quantity,line_total:dmap.get(id).price*quantity}));const total=items.reduce((n,x)=>n+x.line_total,0);return {group_until:s.group?.until>Date.now()?s.group.until:null,chat_limit:s.chat?.filters?.max_total??null,conflicts:items.filter(d=>!allowed(d,p)).map(d=>d.name),items,total,subtotal:total,delivery_fee:0,eta_minutes:items.length?Math.max(...items.map(x=>x.eta_minutes)):0,budget:p.budget,over_budget:total>p.budget,requires_extra_confirmation:total>2000}}
function fail(message){throw new Error(message)}
function validCart(p,s){const c=cart(p,s);if(!c.items.length)fail('Your cart is empty.');if(c.items.some(d=>!allowed(d,p)))fail('Cart contains an unavailable dish or one that conflicts with your dietary requirements.');return c}
const statuses=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
function orderStatus(o){if(o.status==='CANCELLED')return o;const ix=Math.min(4,Math.max(0,Math.floor((Date.now()-o.created_at)/30000)));return {...o,status:statuses[ix],status_index:ix}}
function execute(name,a,p,s){a=a||{};switch(name){
case'search_restaurants':return search(p,a);
case'get_menu':{const r=rmap.get(a.restaurant_id||a.id);if(!r||r.city!==p.city)fail('Restaurant not available in your city.');return {restaurant:restaurantSafe(r,p),dishes:dishes.filter(d=>d.restaurant_id===r.id).map(d=>({...decorate(d,p),eligible:allowed(d,p),available:r.is_open}))}}
case'add_to_cart':{const id=a.dish_id||a.id||a.item_id,d=dmap.get(id),q=Number(a.quantity??1);if(!d)fail('Unknown dish ID.');if(!Number.isInteger(q)||q<0||q>50)fail('Quantity must be an integer from 0 to 50.');if(!rmap.get(d.restaurant_id).is_open)fail('This restaurant is closed.');if(q>0&&!allowed(d,p))fail('Dish conflicts with your city, diet or allergen profile.');const next=a.replace||q===0?q:(s.cart[id]||0)+q;if(next>50)fail('Quantity limit reached.');if(next===0)delete s.cart[id];else s.cart[id]=next;s.confirmation=null;return cart(p,s)}
case'view_cart':return cart(p,s);
case'preview_order':{const c=validCart(p,s);const id=crypto.randomUUID();s.confirmation={id,expires:Date.now()+5*60*1000,snapshot:JSON.stringify(s.cart),profile:JSON.stringify(p),high:c.total>2000,over:c.total>p.budget};return {...c,confirmation_id:id,expires_at:new Date(s.confirmation.expires).toISOString(),message:c.total>2000?'Order exceeds ₹2,000. Explicit additional confirmation required.':c.over_budget?'Order exceeds default budget. Explicit budget approval required.':'Review the cart and explicitly confirm before placing.'}}
case'place_order':{const c=validCart(p,s),v=s.confirmation;if(!v||a.confirmation_id!==v.id||Date.now()>v.expires||v.snapshot!==JSON.stringify(s.cart)||v.profile!==JSON.stringify(p))fail('A valid, unexpired confirmation_id from the current preview is required.');if(v.high&&a.confirm_high_value!==true)fail('Order exceeds ₹2,000. Additional explicit confirmation is required.');if(v.over&&a.confirm_over_budget!==true)fail('Order exceeds your default budget. Explicit budget approval is required.');const method=a.payment_method===undefined?'demo_upi':a.payment_method;if(!['demo_upi','demo_card','cash_on_delivery'].includes(method))fail('Unknown simulated payment method.');const o={id:'TW-'+crypto.randomUUID().slice(0,8).toUpperCase(),order_id:null,status:'PLACED',created_at:Date.now(),...c,city:p.city,address:p.address,payment:{method,status:method==='cash_on_delivery'?'PAY_ON_DELIVERY':'DEMO_PAID',amount:c.total,reference:'DEMO-'+crypto.randomUUID().slice(0,8).toUpperCase(),simulated:true},delivery_partner:{name:'Arjun Kumar',vehicle:'Two-wheeler',rating:4.9,simulated:true}};o.order_id=o.id;s.orders.unshift(o);delete s.group;s.cart={};s.confirmation=null;return o}
case'track_order':{const o=s.orders.find(o=>o.id===(a.order_id||a.id))||(!a.order_id&&!a.id?s.orders[0]:undefined);if(!o)fail('Order not found.');return orderStatus(o)}
case'cancel_order':{const o=s.orders.find(o=>o.id===(a.order_id||a.id))||(!a.order_id&&!a.id?s.orders[0]:undefined);if(!o)fail('Order not found.');if(!['PLACED','ACCEPTED'].includes(orderStatus(o).status))fail('This order has already started preparation and cannot be cancelled.');o.status='CANCELLED';return o}
default:fail('Unknown tool: '+name)}}
const writes=new Set(['add_to_cart','preview_order','place_order','cancel_order']);
const obj=(props={},required=[])=>({type:'object',properties:props,required,additionalProperties:true});
const str={type:'string'},num={type:'number'},bool={type:'boolean'},arr={type:'array',items:str};
const toolDefs=[
['search_restaurants','Search safe matching dishes and open restaurants in the current user city.',obj({query:str,cuisine:str,diet:{enum:['veg','jain','eggetarian','nonveg']},veg:bool,max_price:num,min_rating:num,max_eta_minutes:num,min_spice:num,max_spice:num,exclude_allergens:arr,limit:num})],
['get_menu','Get the dataset menu for a restaurant, with user eligibility.',obj({restaurant_id:str},['restaurant_id'])],
['add_to_cart','Add a quantity of a safe dish. Set replace=true to set quantity, or quantity=0 to remove.',obj({dish_id:str,quantity:{type:'integer',minimum:0,maximum:50},replace:bool},['dish_id'])],
['view_cart','Read your current cart and totals.',obj()],
['preview_order','Preview validated cart; creates a five-minute one-time confirmation ID.',obj()],
['place_order','Place only after user explicitly confirms the current preview. Additional confirmations are required above budget or ₹2,000.',obj({confirmation_id:str,confirm_high_value:bool,confirm_over_budget:bool,payment_method:{type:'string',enum:['demo_upi','demo_card','cash_on_delivery'],description:'Simulation only; never submit real financial credentials.'}},['confirmation_id'])],
['track_order','Track your order status.',obj({order_id:str})],
['cancel_order','Cancel your order before preparation starts.',obj({order_id:str},['order_id'])]
].map(([name,description,inputSchema])=>({name,description,inputSchema,outputSchema:({
search_restaurants:obj({city:str,restaurants:{type:'array',items:{type:'object'}},dishes:{type:'array',items:{type:'object'}},total_matches:num},['restaurants','dishes']),
get_menu:obj({restaurant:{type:'object'},dishes:{type:'array',items:{type:'object'}}},['restaurant','dishes']),
add_to_cart:obj({items:{type:'array',items:{type:'object'}},total:num,eta_minutes:num},['items','total']),
view_cart:obj({items:{type:'array',items:{type:'object'}},total:num,eta_minutes:num},['items','total']),
preview_order:obj({confirmation_id:str,expires_at:str,items:{type:'array',items:{type:'object'}},total:num,requires_extra_confirmation:bool,over_budget:bool},['confirmation_id','total']),
place_order:obj({order_id:str,status:str,total:num},['order_id','status']),
track_order:obj({order_id:str,status:str},['order_id','status']),
cancel_order:obj({order_id:str,status:str},['order_id','status'])
})[name]}));
function chatCartConflict(p,s,a={}){
 const c=cart(p,s);
 const blocked=c.items.filter(d=>!allowed(dmap.get(d.id),p,a));
 if(blocked.length)return 'Please remove '+blocked.map(d=>d.name).join(', ')+'. These items conflict with your food preferences.';
 if(a.max_total&&c.total>a.max_total)return 'Your cart would exceed your requested total budget of ₹'+a.max_total+'. Please remove an item or change the budget.';
 if(a.max_eta_minutes&&c.items.some(d=>d.eta_minutes>a.max_eta_minutes))return 'Your existing cart contains a dish that exceeds your requested delivery time. Please remove it before continuing.';
 return null
}
function enforceChatCart(p,s,a){const issue=chatCartConflict(p,s,a);if(issue)fail(issue)}
const aliases={'one':1,'two':2,'three':3,'four':4,'five':5,'six':6,'ten':10};
function localMeal(){
 const hour=(new Date(Date.now()+330*60000)).getUTCHours();
 return hour<11?'breakfast':hour<16?'lunch':hour<19?'evening snacks':'dinner'
}
// Short checkout requests can only open a preview, never authorize payment.
function asksForCartPreview(text){
 return /^(?:(?:ok[a-z]{0,3}|yes|please|haan|han|alright|sure|go ahead)[,\s]+)*(?:(?:place|complete|review|preview)\s+)?(?:my |the |this )?order(?:\s+(?:it|this|now|please|karo|kar do|the cart|my cart))*[.?! ]*$/.test(norm(text))
}
function normalizeRequest(text){
 return norm(text)
  .replace(/\b(?:mera usual|mera pichla order|pehle wala)\b/g,'my usual')
  .replace(/\b(?:cart dikhao|cart mein kya hai)\b/g,'show my cart')
  .replace(/\b(?:order kahan hai|order kaha hai)\b/g,'track order')
  .replace(/\b(?:ek kar do)\b/g,'make it one')
  .replace(/\b(?:teekha|tikha|spicy) (?:nahi|nahin)\b/g,'not spicy')
  .replace(/\b(?:suggest karo|kuch batao|kya khau|kya khaun)\b/g,'show me')
  .replace(/\b(?:moongfali|mungfali|peanuts?)\s+(?:mat dalna|nahi|nahi chahiye)\b/g,'no peanuts')
  .replace(/\b(?:shakahari|sirf veg)\b/g,'vegetarian')
  .replace(/\b(?:teekha|tikha)\b/g,'spicy')
  .replace(/\bkam spicy\b/g,'less spicy')
  .replace(/\b(\d+)\s*(?:rupaye|rs)?\s*(?:ke andar|se kam)\b/g,'under $1')
  .replace(/\bdo kar do\b/g,'make it two')
  .replace(/\bcart (?:ka )?(?:order )?kar do\b/g,'checkout my cart')
}
function parseIntent(text,p,previous={}){const t=normalizeRequest(text), a={...previous};
if(/\b(?:no|not|avoid|without|nothing)\s+(?:anything\s+)?(?:sweet[s]?|desserts?)\b|\b(?:savou?ry|meetha nahi)\b/.test(t)){
 a.exclude_sweets=true;delete a.cuisine;delete a.query;delete a.restaurant_id;delete a.missing_restaurant;
}
const m=t.match(/(?:under|below|within|less than|budget(?: of)?|₹|rs\.?\s*)\s*(?:₹|rs\.?\s*)?(\d{1,6})\b(?!\s*(?:minutes?|mins?)\b)/);if(m)a.max_total=+m[1];const time=t.match(/(\d+)\s*(?:minutes?|mins?|min\b)/);if(time)a.max_eta_minutes=+time[1];if(/\bjain\b/.test(t))a.diet='jain';else if(/\b(vegetarian|veg)\b/.test(t)&&!t.includes('non-veg'))a.diet='veg';if(/extra spicy|very spicy|super spicy|spicy/.test(t))a.min_spice=4;if(/less spicy|not spicy|mild|light/.test(t)){a.min_spice=0;a.max_spice=2}const avoid=[...(a.exclude_allergens||[])];for(const [k,rx] of Object.entries({peanut:/peanuts?|groundnuts?/,tree_nut:/tree nuts?|\bnuts?\b/,dairy:/dairy|milk/,gluten:/gluten|wheat/,soy:/\bsoy\b/,egg:/\beggs?\b/,shellfish:/shellfish|prawns?|shrimp/})){if(rx.test(t)&&(/without|no |avoid|allerg|free/.test(t)))avoid.push(k)}if(/\bno nuts\b|allergic to nuts|nut.free/.test(t))avoid.push('peanut','tree_nut');a.exclude_allergens=[...new Set(avoid)];
const cuisine=restaurants.map(r=>r.cuisine).find(c=>t.includes(norm(c)));if(cuisine&&!(a.exclude_sweets&&cuisine==='Desserts'))a.cuisine=cuisine;
const name=[...new Set(dishes.map(d=>d.name))].sort((a,b)=>b.length-a.length).find(n=>t.includes(norm(n)));if(name){a.query=name;if(cuisine&&!dishes.some(d=>d.name===name&&rmap.get(d.restaurant_id).cuisine===cuisine))delete a.cuisine}
else if(/\b(chicken|paneer|veg|vegetable|egg|mutton)\s+(?:dum\s+)?bir[yi]+ani\b/.test(t)){a.query=t.match(/\b(chicken|paneer|veg|vegetable|egg|mutton)\s+(?:dum\s+)?bir[yi]+ani\b/)[1].replace('vegetable','veg')+' biryani';}else if(/\bpaneer\b/.test(t))a.query='paneer';else if(/\b(biryani|biriyani|dosa|idli|sambar|vada|pav bhaji|pani puri|dabeli|rasmalai|gulab jamun|brownie|custard|fried rice|noodles|manchurian|paratha|chole|dal makhani|khichdi|salad|fish fry|prawn curry|chicken kathi roll)\b/.test(t)){a.query=t.match(/\b(biryani|biriyani|dosa|idli|sambar|vada|pav bhaji|pani puri|dabeli|rasmalai|gulab jamun|brownie|custard|fried rice|noodles|manchurian|paratha|chole|dal makhani|khichdi|salad|fish fry|prawn curry|chicken kathi roll)\b/)[1].replace('biriyani','biryani');}else if(/\b(chicken|prawn|egg)\b/.test(t)&&!/allerg|no |without|free/.test(t))a.query=t.match(/\b(chicken|prawn|egg)\b/)[1];
const restaurant=restaurants.find(r=>t.includes(norm(r.name)));if(restaurant)a.restaurant_id=restaurant.id;else if(/\bfrom [a-z ]+\d+\b/.test(t))a.missing_restaurant=true;
const quantity=t.match(/(?:make it|for|order|get me|add)\s+(\d{1,2}|one|two|three|four|five|six|ten)\b/);if(quantity)a.quantity=aliases[quantity[1]]||+quantity[1];return a}
function asksForWeather(text){
 return /\b(weather|mausam|mausum)\b|\u092e\u094c\u0938\u092e/i.test(text)
}
function agentTurn(text,p,s,hint={}){
 const raw=norm(text);
 const hinglish=/[\u0900-\u097f]|\b(haan|han|nahi|nahin|mujhe|sakte|jismein|kuchh|achcha|mera|meri|mere|main apna|kuch|bhi|hai|hain|karo|kar do|chahiye|chahie|chawal|batao|dikhao|sirf|teekha|tikha|shakahari|kam|ke andar|rupaye|moongfali|khana|khau|khaun|abhi|yaar|bhai|mat|bina|wala|wali|kaise|kya|kitna|rakhna|karna|karungi|karunga|laga do|de do)\b/.test(raw);
 const timeBased=/\b(based on (?:the )?time|time of day|this time|right now|abhi|iss? time|according to (?:the )?time)\b/.test(raw)&&/suggest|recommend|eat|food|khau|khaun|batao|khaana|khana/.test(raw);
 const weatherRequest=asksForWeather(raw);
 const decideForMe=/\b(?:u suggest|you suggest|you decide|surprise me|nothing in mind|tum batao|aap batao)\b/.test(raw);
 const meal=(timeBased||weatherRequest||decideForMe)?localMeal():null;
 const pending=s.chat?.budgetPrompt;
 const current=cart(p,s),limit=s.chat?.filters?.max_total??p.budget;
 const explain=(message,action='reply')=>({message,action,cart:current,trace:[{name:'view_cart',args:{},status:'ok'}]});
 if(/\b(remaining|left|balance|bacha|bache)\b/.test(raw)&&/\b(means?|explain|why|what|how|matlab|kitna|kyun)\b|\?/.test(raw)){
  const diff=limit-current.total;
  const breakdown='₹'+limit+' − ₹'+current.total+' = '+(diff<0?'−':'')+'₹'+Math.abs(diff);
  return explain(hinglish?'Budget ₹'+limit+' hai aur cart ₹'+current.total+' ka hai. '+breakdown+'. Cart mein koi change nahi hua.':
   'Your '+(s.chat?.filters?.max_total?'requested limit':'saved budget')+' is ₹'+limit+'. Your cart costs ₹'+current.total+'. '+breakdown+(diff<0?' (over budget).':' remaining.')+' I haven’t changed your cart.')
 }
 const vague=/\bbudget\b/.test(raw)&&/\b(more than|higher than|above|over|greater than|increased|raised|higher|zyada|badha diya)\b/.test(raw);
 const exact=raw.match(/^(?:(?:i(?:'ve| have)? )?(?:increased?|raised?|set|change[d]?)\s+)?(?:my |the |mera |new )?(?:budget|limit)\s*(?:to|is|of|ko|=|:)?\s*(?:₹|rs\.?)?\s*(\d{1,6})(?:\s*(?:rupees|rupaye|kar do|hai|please|tak))*[.!]?$/);
 if(vague&&!exact&&!/add karo|add anyway/.test(raw)){
  s.chat={filters:s.chat?.filters||{},budgetPrompt:true,checkoutPending:s.chat?.checkoutPending||!!s.chat?.confirmation,resumeSearch:s.chat?.resumeSearch};
  s.confirmation=null;
  const floor=raw.match(/(?:more than|higher than|above|over|greater than)\s*₹?\s*(\d+)/);
  const minimum=Math.max(current.total,floor?Number(floor[1])+1:0);
  return explain(hinglish?'Naya total budget kitna hai? Cart ₹'+current.total+' ka hai. Exact amount ₹ mein batao.':
   (floor?'More than ₹'+floor[1]+' doesn’t specify a maximum. ':'')+'What exact total should I use for this order? Your cart is ₹'+current.total+(minimum?', so enter at least ₹'+minimum:'')+'. Your saved budget stays unchanged.','clarify')
 }
 const budgetReply=exact||pending&&raw.match(/^(?:(?:my |mera |new |increase |raise |set |the )*(?:budget|limit)?\s*(?:to|is|of|ko)?\s*)(?:₹|rs\.?)?\s*(\d{1,6})(?:\s*(?:rupees|rupaye|kar do|hai|please|tak))*[.!]?$/);
 let input=text;
 if(budgetReply&&+budgetReply[1]>0&&+budgetReply[1]<=100000){
  const review=current.items.length&&(s.chat?.checkoutPending||!s.chat?.resumeSearch);
  input=(review?'checkout my cart ':'')+'budget '+budgetReply[1];
  if(!review&&!s.chat?.resumeSearch){
   s.chat={filters:{...s.chat?.filters,max_total:+budgetReply[1]}};
   s.confirmation=null;
   return explain((hinglish?'Is order ka budget ₹':'This order’s limit is ₹')+budgetReply[1]+(hinglish?'. Cart mein koi change nahi hua.':'. Your cart is unchanged.' ))
  }
  hint={};
 }
 if(meal){
  input='show me '+meal+' '+text;
  hint={...hint,action:'show_options',query:'',cuisine:''};
  if(s.chat?.filters)for(const key of ['query','cuisine','restaurant_id','quantity','missing_restaurant'])delete s.chat.filters[key]
 }
 if(/\b(?:cart|card|basket)\b/.test(raw)&&/\border\s+(?:kar[o]?|kar do)\b/.test(raw))input='checkout my cart '+text;
 const result=planTurn(input,p,s,hint);
 const total=result.cart.total;
 const cap=s.chat?.filters?.max_total??p.budget;
 const over=result.action==='clarify'&&total>=cap&&(/budget|₹.*over|requested total/i.test(result.message)||pending&&/budget|add karo|add anyway|increase/.test(raw));
 if(over){
  s.chat.budgetPrompt=true;
  s.chat.resumeSearch=!s.chat.checkoutPending&&!!(s.chat.filters?.query||s.chat.filters?.cuisine);
  if(pending||hinglish)result.message=hinglish
   ?'Cart ka total ₹'+total+' hai. ₹'+cap+' ke budget mein aur kuch add nahi kar sakta. Is order ke liye budget kitna badhana hai? Naya total budget ₹ mein batao.'
   :'I can’t add more within ₹'+cap+'. Please increase your budget by entering a new total above ₹'+total+', or reduce a quantity.';
 }else{
  if(s.chat){delete s.chat.budgetPrompt;delete s.chat.resumeSearch}
  if(hinglish)result.message=hinglishReply(result,meal);
  else if(meal&&result.suggestions?.length)result.message='For '+meal+' in '+p.city+', I suggest '+result.suggestions[0].name+' for ₹'+result.suggestions[0].price+'. Which option would you like?';
 }
 if(weatherRequest&&result.suggestions?.length){
  const w=hint?.weather;
  const first=result.suggestions[0];
  const intro=w?(w.rain?(w.forecast?'Rain forecast in ':'Rain in '):'')+p.city+' \u00b7 '+w.temp+'\u00b0C ('+(w.forecast?'MET Norway forecast':'Open-Meteo')+'). ':
   (hinglish?'Live mausam nahi mila. ':'Live weather unavailable. ');
  result.message=intro+(hinglish?meal+' ke liye '+first.name+' ₹'+first.price+' mein try karoge?':'For '+meal+', I suggest '+first.name+' for ₹'+first.price+'. Which option would you like?')
 }
 return result
}
function hinglishReply(r,meal){
 const items=r.cart.items.map(i=>i.quantity+' × '+i.name).join(', ');
 const bill=items+' ka total ₹'+r.cart.total+' hai.';
 if(r.action==='preview')return bill+' Delivery lagbhag '+r.cart.eta_minutes+' min mein hogi. Order place kar doon?';
 if(r.action==='placed')return 'Order '+r.order.id+' place ho gaya! My Orders mein track kar sakte ho.';
 if(r.action==='extra_confirmation')return 'Total ₹'+r.cart.total+' hai, jo '+(r.cart.total>2000?'₹2,000':'aapke budget')+' se zyada hai. Ek baar aur confirm karoge?';
 if(r.action==='tracking')return 'Order '+r.order.id+' ka status '+r.order.status.replaceAll('_',' ').toLowerCase()+' hai.';
 if(r.action==='cancelled')return 'Aapka order cancel ho gaya.';
 if(r.suggestions?.length){
  const first=r.suggestions[0];
  if(r.proposedTotal!=null)return (r.milder?'Yeh pehle se kam spicy hai. ':'')+(r.swapName?r.swapName+' ki jagah ':'')+first.name+' add karun? Total ₹'+r.proposedTotal+' hoga.';
  return (meal?meal+' ke liye ':r.message.includes('exact dish')?'Exact dish nahi mili. Iski jagah ':'')+first.name+' ₹'+first.price+' mein mil raha hai. Kaunsa option add karun?'
 }
 if(/cart is empty/i.test(r.message))return 'Cart abhi khaali hai. Kya khana chahoge?';
 if(/Your cart:/.test(r.message))return bill+' Checkout ke liye bolo.';
 if(/no pending|no longer valid/i.test(r.message))return 'Abhi koi valid preview nahi hai. Pehle cart ka checkout karen?';
 if(/No order has been placed/.test(r.message))return 'Order place nahi hua. Cart mein items abhi bhi hain.';
 if(/removed that dish/.test(r.message))return 'Dish cart se hata di hai.';
 if(/Order not found/i.test(r.message))return 'Abhi koi order nahi mila. My Orders check karo.';
 if(/requested total budget/i.test(r.message))return 'Cart ₹'+r.cart.total+' ka hai. Is order ke liye exact budget ₹ mein batao.';
 if(/budget|remaining ₹/i.test(r.message))return 'Is budget mein yeh nahi mil raha. Quantity kam karein ya budget badhayein?';
 if(/past order/.test(r.message))return 'Is restaurant ya city mein matching purana order nahi mila. Kya try karna chahoge?';
 if(/conflict|allergen|dietary|preferences/i.test(r.message))return 'Yeh request aapki food preferences se match nahi karti. Cart check karke doosri dish chunein?';
 if(r.action==='error')return 'Request poori nahi hui. Cart check karke dobara try karo.';
 return 'Kya khana chahoge? Dish ya cuisine ka naam batao.'
}
function planTurn(text,p,s,hint={}){const originalCart={...s.cart};const trace=[], call=(n,a={})=>{try{const result=execute(n,a,p,s);trace.push({name:n,args:a,status:'ok'});return result}catch(e){trace.push({name:n,args:a,status:'error',message:e.message});throw e}};
let t=normalizeRequest(text), c=s.chat||{}, reply;const result=(message,action='reply',data={})=>({message,action,trace,cart:cart(p,s),...data});
try{
const checkoutIntent=asksForCartPreview(t)||/\b(checkout|check out|preview (?:my |the )?order|place (?:my |the )?order|complete (?:my |the )?order)\b/.test(t)||(/\b(cart|basket)\b/.test(t)&&/\b(order|checkout|buy|purchase|place|pay|confirm|proceed)\b/.test(t));
const confirmIntent=/^(yes(?:[, ]+(?:please|confirm|place (?:it|(?:the |my )?order)|go ahead))?|confirm|haan|confirm order)[.! ]*$/.test(t);
if(confirmIntent&&c.confirmation){
 if(!s.confirmation||c.confirmation!==s.confirmation.id||Date.now()>=s.confirmation.expires){
  s.confirmation=null;s.chat={filters:c.filters};
  const refreshed=planTurn('checkout my cart',p,s,{});
  refreshed.message='The previous preview is no longer valid. '+refreshed.message;
  return refreshed
 }
 enforceChatCart(p,s,c.filters);const high=s.confirmation.high,over=s.confirmation.over;
 if((high||over)&&!c.extra){c.extra=true;s.chat=c;return result(high?'This order is over ₹2,000. Please confirm once more that you approve the total.':'This exceeds your default budget. Please confirm once more that you approve the total.','extra_confirmation')}
 const o=call('place_order',{confirmation_id:c.confirmation,confirm_high_value:high&&c.extra,confirm_over_budget:over&&c.extra});s.chat={};return result('Order placed! Your order '+o.id+' is on its way to the kitchen. You can track it in Orders.','placed',{order:o})
}
if(/^(no|cancel|not now|nah)[.! ]*$/.test(t)){s.confirmation=null;s.chat={filters:c.filters};return result('No order has been placed. Your cart is still here if you change your mind.')}
const option=t.match(/^choose option (\d+)[.! ]*$/);
if(c.proposals?.length&&(confirmIntent||option)){
 const chosen=c.proposals[option?Number(option[1])-1:0];if(!chosen)return result('That option is not available. Choose one of the displayed suggestions.','clarify');
 const d=dmap.get(chosen.id),a=chosen.filters||{};if(!d||!allowed(d,p,a)||a.max_eta_minutes&&eta(d,p)>a.max_eta_minutes)return result('That suggestion no longer matches your preferences. Let’s find a safe alternative.','clarify');
 if(chosen.snapshot&&chosen.snapshot!==JSON.stringify(s.cart)){
  delete c.proposals;return result('Your cart changed. Please ask for updated options before choosing.','clarify')
 }
 if(chosen.swap)call('add_to_cart',{dish_id:chosen.swap,quantity:0,replace:true});
 const qty=Math.max(1,Math.min(50,chosen.quantity||1));if(cart(p,s).total+d.price*qty>(a.max_total||p.budget)){s.cart=originalCart;return result('This choice would exceed your budget. Would you like fewer portions?','clarify')}
 call('add_to_cart',{dish_id:d.id,quantity:qty});enforceChatCart(p,s,a);const preview=call('preview_order');s.chat={filters:a,lastDish:d.id,confirmation:preview.confirmation_id,extra:false};
 return result('Added '+qty+' × '+d.name+' to your cart. Total ₹'+preview.total+', estimated '+preview.eta_minutes+' min. Shall I place the order?','preview',{preview})
}
if(c.proposals){delete c.proposals;s.chat=c}

if(c.confirmation&&s.confirmation?.id===c.confirmation){s.confirmation=null;c.confirmation=null;c.extra=false;}
if(/track|where is my order|order status/.test(t)){let o=call('track_order',{});return result('Your order '+o.id+' is '+o.status.toLowerCase().replaceAll('_',' ')+'.','tracking',{order:o})}
if(/cancel (my |the )?order/.test(t)){let o=call('cancel_order',{});return result('Your order '+o.id+' has been cancelled.','cancelled')}
if(/\b(my usual|your usual|usual order|same as last|reorder)\b/.test(t)){
 const preferences=parseIntent(text,p,c.filters);s.chat={filters:preferences};
 const conflict=chatCartConflict(p,s,preferences);if(conflict)return result(conflict,'clarify');
 const requested=t.match(/\bfrom\s+(.+?)(?:\s+(?:under|within|below|with|without)\b|[?!.]|$)/)?.[1];
 const eligible=d=>allowed(dmap.get(d.id),p,preferences)&&(!preferences.max_eta_minutes||eta(dmap.get(d.id),p)<=preferences.max_eta_minutes)&&(!requested||norm(d.restaurant_name)===requested)&&(!preferences.restaurant_id||d.restaurant_id===preferences.restaurant_id);
 const habits=new Map();
 for(const order of s.orders){
  if(order.status==='CANCELLED')continue;
  for(const dish of order.items.filter(eligible)){
   const habit=habits.get(dish.id)||{dish,count:0};
   habit.count++;habits.set(dish.id,habit)
  }
 }
 const past=[...habits.values()].sort((a,b)=>/same as last|reorder/.test(t)?0:b.count-a.count)[0];
 if(!past)return result(requested?'I couldn’t find a matching past order from that restaurant in this city. Which restaurant should I check?':'I don’t have a matching past order in this city yet. What would you like to try?','clarify');
 const item=past.dish;
 if(item.price*item.quantity+cart(p,s).total>(preferences.max_total||p.budget))return result('Your usual '+item.name+' would exceed your budget. Would you like fewer portions?','clarify');
 call('add_to_cart',{dish_id:item.id,quantity:item.quantity});enforceChatCart(p,s,preferences);const preview=call('preview_order');s.chat={filters:preferences,lastDish:item.id,confirmation:preview.confirmation_id,extra:false};return result('I found your usual '+item.name+' from '+item.restaurant_name+'. Review your current cart before I order again.','preview',{preview})
}
if(checkoutIntent){
 const filters=parseIntent(text,p,c.filters);s.chat={filters,checkoutPending:true};
 const current=call('view_cart');if(!current.items.length){return result('Your cart is empty. What would you like to eat? I can find a dish or you can add food from the menu.','clarify')}
 const issue=chatCartConflict(p,s,filters);if(issue)return result(issue,'clarify');
 const preview=call('preview_order');s.chat={filters,checkoutPending:false,confirmation:preview.confirmation_id,extra:false,lastDish:current.items.length===1?current.items[0].id:c.lastDish};
 const list=current.items.map(d=>d.quantity+' × '+d.name).join(', ');return result('Your cart has '+list+'. Total ₹'+preview.total+', estimated '+preview.eta_minutes+' min. '+(preview.requires_extra_confirmation?'This is over ₹2,000; I will request an additional confirmation. ':preview.over_budget?'This is above your saved budget; I will ask for additional approval. ':'')+'Shall I place this order?','preview',{preview})
}
if((hint.action==='view_cart'&&!/suggest|show me (?:dinner|evening|breakfast|lunch)/.test(t))||(/\b(cart|basket)\b/.test(t)&&/\b(view|show|what|how much|check|total|see|list)\b/.test(t))){const v=call('view_cart');return result(v.items.length?'Your cart: '+v.items.map(d=>d.quantity+' × '+d.name).join(', ')+'. Total ₹'+v.total+'. Ask me to checkout when ready.':'Your cart is empty. Tell me what you would like to eat.')}
if(confirmIntent)return result('There is no pending order to confirm. Ask me to checkout your cart or tell me what you’d like to eat.');
const adjust=/make it|change.*quantity|add another|one more|swap|less spicy|remove/.test(t);
if(adjust){const items=cart(p,s).items;const named=items.filter(d=>{const base=norm(d.name).replace(/\s*\([^)]*\)\s*$/,'');return t.includes(base)||(/\bpaneer\b/.test(t)&&base.includes('paneer'))});if(named.length===1)c.lastDish=named[0].id;else if(items.length===1)c.lastDish=items[0].id;else if(items.length>1&&(!c.lastDish||!s.cart[c.lastDish]))return result('Which item in your cart would you like to change? '+items.map(d=>d.name).join(', '),'clarify')}
if(adjust&&!Object.keys(s.cart).length&&!c.lastDish)return result('Which dish would you like to change or order?','clarify');
if(/^(hi|hello|hey|something nice|something good|food|hungry|order food|i am hungry|i'm hungry)[.! ]*$/.test(t)){return result('What are you craving — a cuisine, a spicy snack, or a meal within a budget?','clarify')}
const flexible=/\b(anything|whatever|surprise me|kuch bhi)\b/.test(t);
const rice=/\b(rice|chawal)\b/.test(t)&&!/\b(no|without|avoid)\s+(rice|chawal)\b/.test(t);
const buttery=/\bbutter(?:y)?\b/.test(t)||(/\bbattery\b/.test(t)&&/\bpaneer\b/.test(t));
const browsing=/\b(find|suggest(?:ed)?|recommend|dikhao|sakte ho)\b/.test(t);
const previous={...c.filters};
if(flexible||rice||buttery){
 for(const key of ['query','cuisine','restaurant_id','missing_restaurant','quantity'])delete previous[key]
}
const a=parseIntent(text,p,previous);
if(rice&&!a.query)a.query='rice';
if(buttery&&!/\b(no|without|avoid)\s+butter\b/.test(t)){
 a.query=/\bpaneer\b/.test(t)||(!/chicken/.test(t)&&(/paneer/i.test(c.filters?.query||'')||cart(p,s).items.some(d=>/paneer/i.test(d.name))||[p.diet,p.orderDiet,a.diet].some(x=>x==='veg'||x==='jain')))?'paneer butter masala':/chicken/.test(t)?'butter chicken':'butter'
}
if(hint&&typeof hint==='object'){
 if(!flexible&&!a.exclude_sweets&&!a.query&&typeof hint.query==='string'&&hint.query.length<=80&&dishes.some(d=>norm(d.name).includes(norm(hint.query))))a.query=hint.query;
 if(!flexible&&!rice&&!buttery&&!a.exclude_sweets&&!a.cuisine&&typeof hint.cuisine==='string'&&restaurants.some(r=>r.cuisine===hint.cuisine))a.cuisine=hint.cuisine;
 if(!a.diet&&['veg','jain','eggetarian'].includes(hint.diet)&&/veg|jain|eggetarian|shakahari/.test(t))a.diet=hint.diet;
 if(Number.isInteger(hint.max_total)&&hint.max_total>0)a.max_total=Math.min(a.max_total||Infinity,hint.max_total);
 if(Number.isInteger(hint.max_eta_minutes)&&hint.max_eta_minutes>0)a.max_eta_minutes=Math.min(a.max_eta_minutes||Infinity,hint.max_eta_minutes);
 if(!a.quantity&&Number.isInteger(hint.quantity)&&hint.quantity>0&&hint.quantity<=50)a.quantity=hint.quantity;
 if(Array.isArray(hint.exclude_allergens))a.exclude_allergens=[...new Set([...(a.exclude_allergens||[]),...hint.exclude_allergens.filter(x=>allergenKeys.includes(x))])];
 }if(a.missing_restaurant)return result('I couldn’t find that restaurant in the catalogue for '+p.city+'. Would you like me to find another open restaurant that meets your preferences?','clarify');const quantity=a.quantity||1;let budget=a.max_total||p.budget;s.chat={...c,filters:a,confirmation:null,extra:false};
if(a.max_total===0)return result('What positive budget should I use?','clarify');
if(/remove/.test(t)&&c.lastDish){call('add_to_cart',{dish_id:c.lastDish,quantity:0,replace:true});s.chat={filters:a};return result('I removed that dish from your cart.')}
if(!adjust){const conflict=chatCartConflict(p,s,a);if(conflict)return result(conflict,'clarify')}
if(adjust&&/make it|change.*quantity|add another|one more/.test(t)&&c.lastDish){let q=/one more|add another/.test(t)?(s.cart[c.lastDish]||0)+1:quantity;let d=dmap.get(c.lastDish);if(d.price*q>budget&&q<10)return result('That quantity would exceed your ₹'+budget+' budget. Would you like fewer portions or a larger budget?','clarify');call('add_to_cart',{dish_id:c.lastDish,quantity:q,replace:true});enforceChatCart(p,s,a);const preview=call('preview_order');s.chat={...c,filters:a,confirmation:preview.confirmation_id,extra:false};return result('Updated to '+q+' portions. Please review the new total and confirm.','preview',{preview})}
if(!flexible&&!a.max_spice&&!a.exclude_sweets&&!a.query&&!a.cuisine&&!a.diet&&!a.max_total&&!a.max_eta_minutes&&!a.min_spice&&!a.restaurant_id&&!/lunch|dinner|breakfast|dessert|meal|recommend|usual|light|snack|cheap|healthy|popular|show me|list|browse/.test(t)&&!adjust)return result('What kind of food would you like, and do you have a budget or delivery time in mind?','clarify');
if(!a.exclude_sweets&&/dessert/.test(t))a.cuisine='Desserts';if(/healthy/.test(t))a.cuisine='Healthy';
if(/swap|less spicy/.test(t)){delete a.query; a.max_spice=2;a.min_spice=0}
const remaining=budget-cart(p,s).total+(adjust&&s.cart[c.lastDish]?s.cart[c.lastDish]*dmap.get(c.lastDish).price:0);
if(!adjust&&(buttery||rice&&browsing)&&remaining>=0){
 const current=cart(p,s);
 const target=current.items.length===1?current.items[0]:current.items.find(d=>d.id===c.lastDish);
 const options={...a,dish_only:true,limit:3000,max_price:Math.floor((remaining+(target?.line_total||0))/quantity)};
 let candidates=call('search_restaurants',options).dishes;
 let milder=false;
 if(!candidates.length&&options.min_spice&&!/spicy|teekha|tikha/.test(t)){
  delete options.min_spice;
  candidates=call('search_restaurants',options).dishes;milder=true
 }
 const dish=candidates.find(d=>d.price*quantity<=remaining)||candidates[0];
 if(!dish)return result('No matching '+a.query+' fits your current preferences and ₹'+budget+' limit. Would you like to change the budget?','clarify');
 const swap=dish.price*quantity>remaining?target:null;
 const proposal={id:dish.id,quantity,filters:{...a},snapshot:JSON.stringify(s.cart),swap:swap?.id};
 if(milder)delete proposal.filters.min_spice;
 s.chat.proposals=[proposal];
 const total=current.total-(swap?.line_total||0)+dish.price*quantity;
 const question=swap?'Replace '+swap.quantity+' × '+swap.name+' with ':'Add ';
 return result((milder?'This option is milder than your earlier spicy request. ':'')+question+quantity+' × '+dish.name+' from '+dish.restaurant_name+' for ₹'+dish.price*quantity+'? Your cart would total ₹'+total+'.','alternative',{suggestions:[dish],swapName:swap?.name,milder,proposedTotal:total})
}
if(remaining<=0&&!adjust&&quantity<10){
 const total=cart(p,s).total;
 return result('Your cart is ₹'+total+(total>budget?', ₹'+(total-budget)+' over your ₹'+budget+' budget.':', which uses your full budget.')+' I haven’t added anything. Would you like to reduce a quantity or set a higher budget?','clarify')
}
const filters={...a,dish_only:!!a.query,max_price:quantity>=10&&!a.max_total?Infinity:Math.floor(remaining/quantity),limit:3000};
let matches=call('search_restaurants',filters).dishes;
const weatherStyle=hint.weather?(hint.weather.rain||hint.weather.temp<21?/sambar|dal |khichdi|bhaji|paratha|manchurian|vada/i:hint.weather.temp>=30?/salad|chaat|custard|lemon rice|rasmalai/i:null):null;
const mealStyle=weatherStyle||(/breakfast/.test(t)?/idli|dosa|upma|vada|paratha/i:/snacks?/.test(t)?/chaat|puri|pav|dabeli|roll|vada/i:/lunch|dinner/.test(t)?/rice|thali|khichdi|biryani|dal|paneer/i:null);
if(mealStyle)matches.sort((x,y)=>Number(mealStyle.test(y.name))-Number(mealStyle.test(x.name)));
if(a.restaurant_id){let menu=call('get_menu',{restaurant_id:a.restaurant_id});matches=matches.filter(d=>d.restaurant_id===a.restaurant_id)}
if(!matches.length&&a.query==='rice')return result('I couldn’t find a matching rice dish in '+p.city+' within the remaining ₹'+remaining+'. Would you like to change the budget or try another dish?','clarify');
if(!matches.length){if(quantity>=10)return result('I couldn’t find that exact dish from an open restaurant in '+p.city+'. A bulk order of '+quantity+' portions may exceed ₹2,000 and your ₹'+p.budget+' budget, so I would need to show a new total and ask for extra confirmation. Would you like a different dish or restaurant?','clarify');let alternative={...filters};delete alternative.query;delete alternative.restaurant_id;let safe=call('search_restaurants',alternative).dishes;if(!safe.length&&alternative.cuisine){delete alternative.cuisine;safe=call('search_restaurants',alternative).dishes;}if(!safe.length)return result('I couldn’t find a dish that meets all your constraints in '+p.city+'. Would you like to change your cuisine, budget or delivery time? I will keep your dietary and allergen restrictions.','clarify');s.chat={...s.chat,proposals:safe.slice(0,3).map(d=>({id:d.id,quantity,filters:a}))};return result('I can’t find that exact dish safely within your constraints. An alternative is '+quantity+' × '+safe[0].name+' from '+safe[0].restaurant_name+' for ₹'+(quantity*safe[0].price)+' total'+'. Would you like to try it?','alternative',{suggestions:safe.slice(0,3)})}
matches=matches.filter(d=>!a.restaurant_id||d.restaurant_id===a.restaurant_id);if(flexible&&!a.query){
 const seen=new Set();
 matches=matches.filter(d=>{const name=d.name.split(' (')[0];if(seen.has(name))return false;seen.add(name);return true})
}
if((flexible&&!a.query&&!a.max_total&&!a.max_eta_minutes)||hint.action==='show_options'||/^(show me|list|browse)\b/.test(t)){s.chat={...s.chat,proposals:matches.slice(0,5).map(d=>({id:d.id,quantity,filters:a}))};return result('Here are some safe options matching your request. Which one would you like to add?','alternative',{suggestions:matches.slice(0,5)})}const d=matches[0];if(!d)return result('That restaurant has no suitable open menu items. Would you like another restaurant?','clarify');
if(a.max_total&&d.price*quantity>a.max_total)return result('That would exceed your requested budget. Can I suggest fewer portions?','clarify');
if(adjust&&c.lastDish&&s.cart[c.lastDish]){const copy={...s,cart:{...s.cart}};delete copy.cart[c.lastDish];const conflict=chatCartConflict(p,copy,a);if(conflict)return result(conflict,'clarify');call('add_to_cart',{dish_id:c.lastDish,quantity:0,replace:true});}
const existing=cart(p,s).total;if(!adjust&&existing+d.price*quantity>budget&&quantity<10)return result('Adding this to your current cart would exceed ₹'+budget+'. Would you like to remove something first?','clarify');
call('add_to_cart',{dish_id:d.id,quantity,replace:adjust});enforceChatCart(p,s,a);const preview=call('preview_order');s.chat={filters:a,lastDish:d.id,confirmation:preview.confirmation_id,extra:false};return result('I found '+d.name+' from '+d.restaurant_name+' — '+quantity+' × ₹'+d.price+', approximately '+d.eta_minutes+' min. Your order total is ₹'+preview.total+'. Shall I place it?','preview',{preview})
}catch(e){s.cart=originalCart;s.confirmation=null;if(s.chat){s.chat.confirmation=null;s.chat.extra=false}return result(e.message,'error')}
}
