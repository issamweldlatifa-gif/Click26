// Compare canonical parcel references only, not custody or authorization.
export function compare(expected,listed){
 const count=ids=>{const m=new Map();for(const id of ids){if(typeof id!=='string'||!id.trim()||id!==id.trim())throw Error('Invalid reference');m.set(id,(m.get(id)||0)+1)}return m};
 const a=count(expected),b=count(listed),r={matched:[],absent:[],unexpected:[],duplicate:[]};
 for(const id of new Set([...a.keys(),...b.keys()])){
 if(a.get(id)>1||b.get(id)>1)r.duplicate.push(id);
 else if(!a.has(id))r.unexpected.push(id);
 else if(!b.has(id))r.absent.push(id);
 else r.matched.push(id);
 }
 return r;
}
