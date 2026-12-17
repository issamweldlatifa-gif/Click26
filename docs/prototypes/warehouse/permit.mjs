import {compare} from './manifest.mjs';
// Pure policy simulation with trusted input snapshots, not device authentication.
const fields=['site','trip','revision','station'];
export function plan(x){
 const r=compare(x.expected,x.listed);
 const partial=r.absent.length+r.unexpected.length+r.duplicate.length>0;
 if(x.approved!==true||x.cleared!==true||!r.matched.length||fields.some(k=>typeof x[k]!=='string'||!x[k].trim())||
 (partial&&(x.separable!==true||x.partialProof!==true)))return null;
 return {...Object.fromEntries(fields.map(k=>[k,x[k]])),allowed:r.matched};
}
export function mayScan(p,c,id){return !!p&&c.assigned===true&&c.deviceAuthorized===true&&fields.every(k=>p[k]===c[k])&&p.allowed.includes(id)}
