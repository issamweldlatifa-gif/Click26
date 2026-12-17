import { randomUUID } from 'node:crypto';
const node=name=>{
 if(typeof name!=='string'||!name.trim()) throw Error('Invalid name');
 return {id:randomUUID(),name};
};
export function draft(name,mode,src){
 if(!['empty','template','clone'].includes(mode)|| (mode!=='empty'&&!src)) throw Error('Missing source or invalid mode');
 const s=mode==='empty'?{}:src;
 return {...node(name),status:'DRAFT',stores:(s.stores??[]).map(x=>node(x.name)),departments:(s.departments??[]).map(d=>({...node(d.name),stations:(d.stations??[]).map(t=>({...node(t.name),requiredTypes:(t.requiredTypes??[]).map(v=>{if(typeof v!=='string')throw Error('Type only');return v})}))}))};
}
