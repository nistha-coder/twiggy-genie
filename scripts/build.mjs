import {readFile,writeFile,mkdir,cp,rm,readdir} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
const data=JSON.parse(await readFile('twiggy_genie_v1/restaurants.json','utf8'));
const dishes=JSON.parse(await readFile('twiggy_genie_v1/dishes.json','utf8'));
let src='const restaurants='+JSON.stringify(data)+';\nconst dishes='+JSON.stringify(dishes)+';\n';
for (const [name,path] of Object.entries({HTML:'client/index.html',CSS:'client/style.css',JS:'client/app.js'})) src+='const '+name+'='+JSON.stringify(await readFile(path,'utf8'))+';\n';
let assets={};for(const f of (await readdir('client')).sort()){if(f.endsWith('.webp'))assets[f]=(await readFile('client/'+f)).toString('base64')}
src+='const assets='+JSON.stringify(assets)+';\n'+await readFile('worker/commerce.js','utf8')+'\n'+await readFile('worker/auth.js','utf8')+'\n'+await readFile('worker/supabase.js','utf8')+'\n'+await readFile('worker/index.js','utf8');
await writeFile('dist/server/index.js',src);
await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/drizzle',{recursive:true});
console.log('Built worker',src.length);
