// Isolated D03 predicate. Trusted current record and clock supplied by caller.
export function matchesMandate(m,request,now){
 if(!m||!request||m.active!==true||m.revokedAt!==null)return false;
 if(![now,m.start,m.end].every(Number.isSafeInteger)||now<m.start||now>=m.end)return false;
 return ['person','site','action'].every(k=>typeof m[k]==='string'&&m[k].trim().length>0&&m[k]===request[k]);
}
