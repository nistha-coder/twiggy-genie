import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import worker from '../dist/server/index.js';
export function makeDB(path=':memory:'){
 const db=new DatabaseSync(path);
 for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8').replace(/CREATE TABLE /g,'CREATE TABLE IF NOT EXISTS '));
 const adapter={prepare(sql){let args=[];return{bind(...v){args=v;return this},async first(){return db.prepare(sql).get(...args)||null},async run(){return {meta:db.prepare(sql).run(...args)}}}},async batch(stmts){db.exec('BEGIN');try{let r=[];for(const s of stmts)r.push(await s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}},close:()=>db.close()};
 return adapter
}
export async function start(port=0,filename=':memory:',settings={}){
 const DB=makeDB(filename);
 const server=createServer(async(req,res)=>{try{
 let chunks=[];for await(const chunk of req)chunks.push(chunk);let body=chunks.length?Buffer.concat(chunks):undefined;
 let headers=new Headers(req.headers);for(const k of [...headers.keys()])if(k.startsWith('oai-authenticated-'))headers.delete(k);
 const r=await worker.fetch(new Request('http://localhost:'+server.address().port+req.url,{method:req.method,headers,...(body&&req.method!=='GET'&&req.method!=='HEAD'?{body}:{})}),{DB,...settings});
 res.writeHead(r.status,Object.fromEntries(r.headers));if(r.body){
  const reader=r.body.getReader();
  res.once('close',()=>reader.cancel().catch(()=>{}));
  while(!res.destroyed){const {done,value}=await reader.read();if(done)break;res.write(value)}
 }res.end()
 }catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message}))}});
 await new Promise(resolve=>server.listen(port,'0.0.0.0',resolve));return{server,url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(r=>server.close(()=>{DB.close();r()}))}
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){const app=await start(Number(process.env.PORT||3000),process.env.DB_PATH||'twiggy-local.sqlite',Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(GENIE_|GEMINI_|GROQ_|SUPABASE_)/.test(k))));console.log('Twiggy running at '+app.url)}
