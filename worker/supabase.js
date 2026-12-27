// Supabase storage is opt-in; no silent downgrade after any Supabase credential is set.
function supabaseConfigured(env){return !!(env.SUPABASE_URL||env.SUPABASE_ANON_KEY||env.SUPABASE_SERVICE_ROLE_KEY)}
function supabaseConfig(env){const url=String(env.SUPABASE_URL||'').replace(/\/$/,'');if(!url||!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Supabase is not fully configured. Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.');if(new URL(url).protocol!=='https:')throw new Error('SUPABASE_URL must be HTTPS.');return {url,anon:env.SUPABASE_ANON_KEY,service:env.SUPABASE_SERVICE_ROLE_KEY}}
function sbHeaders(key){return {'Content-Type':'application/json',apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})}}
// Exact allowlist of storage operations. The SQL function has static statements only.
const sbQueries=new Map([
 ['INSERT OR IGNORE INTO users (id,token_hash,profile,state,created_at) VALUES (?,?,?,?,?)','create_user'],
 ['SELECT users.*, accounts.email AS account_email FROM users LEFT JOIN accounts ON accounts.user_id=users.id WHERE users.id=?','user_by_id'],
 ['SELECT users.*, accounts.email AS account_email FROM users LEFT JOIN accounts ON accounts.user_id=users.id WHERE users.token_hash=?','user_by_token'],
 ['SELECT user_id FROM auth_sessions WHERE token_hash=? AND expires_at>?','session_by_token'],
 ['UPDATE users SET profile=?,state=?,revision=revision+1 WHERE id=? AND revision=?','update_user'],
 ['DELETE FROM auth_sessions WHERE token_hash=?','delete_session'],
 ['INSERT INTO auth_sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)','create_session'],
 ['INSERT INTO auth_attempts (bucket,attempts,reset_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN reset_at<? THEN 1 ELSE attempts+1 END,reset_at=CASE WHEN reset_at<? THEN excluded.reset_at ELSE reset_at END','rate_increment'],
 ['SELECT attempts FROM auth_attempts WHERE bucket=?','rate_read'],
 ['DELETE FROM auth_attempts WHERE bucket=?','rate_delete'],
 ['SELECT * FROM accounts WHERE email=?','account_by_email'],
 ['INSERT INTO users (id,token_hash,profile,state,created_at) VALUES (?,NULL,?,?,?)','create_account_user'],
 ['INSERT INTO accounts (email,user_id,password_salt,password_hash,password_scheme,created_at) VALUES (?,?,?,?,?,?)','create_account'],
]);
function supabaseDB(env,fetcher=fetch){const config=supabaseConfig(env);async function rpc(ops){const r=await fetcher(config.url+'/rest/v1/rpc/twiggy_store',{method:'POST',headers:sbHeaders(config.service),body:JSON.stringify({p_ops:ops}),signal:AbortSignal.timeout(10000)});if(!r.ok){let code='';try{code=(await r.json()).code||''}catch{};throw new Error(code==='23505'?'UNIQUE constraint failed':'Supabase database request failed ('+r.status+'). Check schema installation and server configuration.')}const data=await r.json();if(!Array.isArray(data)||data.length!==ops.length)throw new Error('Supabase database response was invalid.');return data}
return {prepare(sql){const op=sbQueries.get(sql);if(!op)throw new Error('Unknown storage operation.');const stmt={op,args:[],bind(...args){this.args=args;return this},async first(){return (await rpc([{op,args:this.args}]))[0].row??null},async run(){return (await rpc([{op,args:this.args}]))[0]}};return stmt},batch(stmts){return rpc(stmts.map(s=>({op:s.op,args:s.args})))},ensureAccount(id,email,pr){return rpc([{op:'ensure_managed_account',args:[id,email,JSON.stringify(pr),JSON.stringify(fresh()),Date.now()]}])}}}
async function supabaseAccountAuth(req,env,path,b,email,password){
 const cfg=supabaseConfig(env),signup=path==='/api/auth/signup';
 if(!signup&&path!=='/api/auth/login')return json({error:'Unknown auth route.'},404);
 const name=String(b.name||'').trim();if(signup&&(name.length<2||name.length>60))return json({error:'Enter your full name (2–60 characters).'},400);if(signup&&password.length<10)return json({error:'Password must be at least 10 characters.'},400);
 const metadata={name,city:b.city||'Bengaluru',phone:b.phone||'',diet:b.diet||'nonveg'};
 const res=await fetch(cfg.url+'/auth/v1/'+(signup?'signup':'token?grant_type=password'),{method:'POST',headers:sbHeaders(cfg.anon),body:JSON.stringify({email,password,...(signup?{data:metadata}:{} )}),signal:AbortSignal.timeout(10000)});
 const data=await res.json();
 if(!res.ok){if(res.status===429)return json({error:'Too many login attempts. Please wait and retry.'},429);if(data.code==='email_not_confirmed'||data.error_code==='email_not_confirmed')return json({error:'Confirm your email using the link from Supabase, then log in.'},401);return json({error:signup?'Unable to create account. Check the email, password and your Supabase Auth settings.':'Incorrect email or password, or email not yet verified.'},400)}
 if(signup&&!data.access_token)return json({verification_required:true});
 const u=data.user;if(!u?.id||!u.email||!data.access_token)return json({error:'Sign-in did not complete with Supabase.'},401);
 // Only identity from the trusted Auth response, never from the client. Store no provider password/token.
 const id='supabase:'+u.id, actualEmail=normalizeEmail(u.email);
 let row=await userById(env,id);
 if(!row){await env.DB.ensureAccount(id,actualEmail,profile({...u.user_metadata,name:u.user_metadata?.name||name,city:u.user_metadata?.city||'Bengaluru'}));row=await userById(env,id)}
 if(!row||row.account_email!==actualEmail)return json({error:'The account profile could not be initialized. Please contact support.'},409);
 if(!signup)await env.DB.prepare('DELETE FROM auth_attempts WHERE bucket=?').bind('login:email:'+await sha(email)).run();
 const token=await newSession(env,req,id);return authResponse(req,token,userInfo(unpackRow(row)))
}
