// The Worker runtime limits individual WebCrypto PBKDF2 calls. Six domain-separated
// 100k rounds use a random per-account salt and a versioned stored scheme.
const AUTH_SCHEME='pbkdf2-sha256-100k-chain-v1';
const SESSION_TTL=7*24*60*60*1000;
const encoder=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const randomHex=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const validEmail=e=>typeof e==='string'&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
function normalizeEmail(e){return typeof e==='string'?e.trim().toLowerCase():''}
function equalHash(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
async function passwordHash(password,salt){let material=encoder.encode(password);for(let i=0;i<6;i++){const key=await crypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveBits']);material=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode('twiggy-auth-v1:'+salt+':'+i),iterations:100000},key,256)}return hex(material)}
const authCookie=req=>req.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('twiggy_session='))?.slice(15)||'';
function sessionCookie(req,token,maxAge=SESSION_TTL/1000){return 'twiggy_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(new URL(req.url).protocol==='https:'?'; Secure':'')}
function authResponse(req,token,data){return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':sessionCookie(req,token)}})}
async function newSession(env,req,userId){const old=authCookie(req);if(old)await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await sha(old)).run();const token=randomHex(32),n=Date.now();await env.DB.prepare('INSERT INTO auth_sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(await sha(token),userId,n+SESSION_TTL,n).run();return token}
async function rateGate(env,req,email,kind){const now=Date.now(),window=15*60*1000,ip=req.headers.get('CF-Connecting-IP'),buckets=[kind+':email:'+await sha(email)];if(ip)buckets.push(kind+':ip:'+await sha(ip));for(let k of buckets){await env.DB.prepare('INSERT INTO auth_attempts (bucket,attempts,reset_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN reset_at<? THEN 1 ELSE attempts+1 END,reset_at=CASE WHEN reset_at<? THEN excluded.reset_at ELSE reset_at END').bind(k,now+window,now,now).run();const v=await env.DB.prepare('SELECT attempts FROM auth_attempts WHERE bucket=?').bind(k).first();if(v.attempts>(k.includes(':email:')?8:35))return false}return true}
async function userById(env,id){return env.DB.prepare('SELECT users.*, accounts.email AS account_email FROM users LEFT JOIN accounts ON accounts.user_id=users.id WHERE users.id=?').bind(id).first()}
function unpackRow(row){return row?{...row,profile:JSON.parse(row.profile),state:JSON.parse(row.state)}:null}
function userInfo(u){return {profile:u.profile,cart:cart(u.profile,u.state),signed_in:!!u.account_email||u.id.startsWith('site:'),email:u.account_email||null,auth_type:u.account_email?'email':u.id.startsWith('site:')?'platform':'guest'}}
async function accountAuth(req,env,path){
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(!req.headers.get('Content-Type')?.includes('application/json'))return json({error:'JSON required'},415);
 if(path==='/api/auth/logout'){const session=authCookie(req);if(session)await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await sha(session)).run();return new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','Set-Cookie':sessionCookie(req,'',0)}})}
 const b=await req.json(),email=normalizeEmail(b.email),password=b.password;
 if(!validEmail(email)||typeof password!=='string'||password.length>128||password.length<1)return json({error:'Enter a valid email and password.'},400);
 if(!await rateGate(env,req,email,path.endsWith('signup')?'signup':'login'))return json({error:'Too many attempts. Please wait 15 minutes and try again.'},429);
 if(supabaseConfigured(env))return await supabaseAccountAuth(req,env,path,b,email,password);
 const existing=await env.DB.prepare('SELECT * FROM accounts WHERE email=?').bind(email).first();
 if(path==='/api/auth/signup'){
  const name=String(b.name||'').trim();if(name.length<2||name.length>60)return json({error:'Enter your full name (2–60 characters).'},400);if(password.length<10)return json({error:'Password must be at least 10 characters.'},400);
  if(existing)return json({error:'This email already has an account. Please log in.'},409);
  const guest=await auth(req,env),guestProfile=guest&&!guest.account_email&&!guest.id.startsWith('site:')?guest.profile:{};
  const pr=profile({...guestProfile,name,phone:b.phone||guestProfile.phone||'',city:b.city||guestProfile.city||'Bengaluru',diet:b.diet||guestProfile.diet||'nonveg',address:b.address??guestProfile.address});
  const state=fresh();if(guest&&guestProfile.city===pr.city){for(let [dish,quantity] of Object.entries(guest.state.cart))if(dmap.has(dish)&&allowed(dmap.get(dish),pr))state.cart[dish]=quantity}
  const id=crypto.randomUUID(),salt=randomHex(24),hash=await passwordHash(password,salt),now=Date.now();
  try{await env.DB.batch([env.DB.prepare('INSERT INTO users (id,token_hash,profile,state,created_at) VALUES (?,NULL,?,?,?)').bind(id,JSON.stringify(pr),JSON.stringify(state),now),env.DB.prepare('INSERT INTO accounts (email,user_id,password_salt,password_hash,password_scheme,created_at) VALUES (?,?,?,?,?,?)').bind(email,id,salt,hash,AUTH_SCHEME,now)])}catch(e){if(String(e).includes('UNIQUE'))return json({error:'This email already has an account. Please log in.'},409);throw e}
  const token=await newSession(env,req,id),u=unpackRow(await userById(env,id));return authResponse(req,token,userInfo(u))
 }
 if(path==='/api/auth/login'){
  const derived=await passwordHash(password,existing?.password_salt||'000000000000000000000000000000000000000000000000');
  if(!existing||existing.password_scheme!==AUTH_SCHEME||!equalHash(derived,existing.password_hash))return json({error:'Incorrect email or password.'},401);
  await env.DB.prepare('DELETE FROM auth_attempts WHERE bucket=?').bind('login:email:'+await sha(email)).run();
  const u=unpackRow(await userById(env,existing.user_id));if(!u)return json({error:'Account unavailable.'},401);
  const token=await newSession(env,req,u.id);return authResponse(req,token,userInfo(u))
 }
 return json({error:'Unknown auth route.'},404)
}
