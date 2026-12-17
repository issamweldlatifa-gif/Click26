// Decision simulation only: server-verified scopes and grants, never client input.
export function access(actor,file,action,g,now){
 if(actor?.active!==true || !actor.id || !file?.scope || !file.id || actor.role!=='success' || !actor.scopes?.has(file.scope)) return false;
 if(action==='summary')return true;
 return action==='publicThread' && g?.actor===actor.id && g.scope===file.scope && g.file===file.id && g.action===action && g.purpose==='caseFollowup' && !!g.approver && g.approver!==actor.id && g.active===true && Number.isFinite(now) && Number.isFinite(g.start) && Number.isFinite(g.end) && g.start<=now && now<g.end;
}
