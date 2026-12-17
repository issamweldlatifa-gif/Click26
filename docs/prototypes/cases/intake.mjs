// In-memory simulation only. Inputs are verified unit IDs for this manifest.
export function intake(open,x){
 const key=JSON.stringify([x.seller,x.cycle,x.bag,'SHORTAGE']);
 if(open.has(key))return {action:'reuse',key};
 const missing=x.expected-new Set(x.matched).size;
 if(!x.final || missing<=0)return {action:'none'};
 open.add(key);
 return {action:'open',key,missing,team:'warehouse',notify:x.seller};
}
