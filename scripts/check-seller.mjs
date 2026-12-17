import {readFileSync,readdirSync} from 'node:fs';
const seen=new Map();
for(const f of readdirSync('docs/journeys',{recursive:true}).filter(f=>f.endsWith('.md'))){
 for(const [,id] of readFileSync('docs/journeys/'+f,'utf8').matchAll(/^\|\s*S(\d+)\s*\|/gm)){
 const n=Number(id); if(seen.has(n)||n<1)throw Error(`Invalid S${id}: ${f} / ${seen.get(n)}`);seen.set(n,f);
 }}
for(let n=1;n<=Math.max(158,...seen.keys());n++)if(!seen.has(n))throw Error(`Missing S${n}`);
console.log(`${seen.size} distinct consecutive seller criteria; documentation only`);
