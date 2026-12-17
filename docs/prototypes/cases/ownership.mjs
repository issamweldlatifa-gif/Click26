// Pure simulation after authorization; not a permissions check.
export function route(c,event){
 if(!c.owner) throw Error('missing follow-up owner');
 switch(event.type){
 case 'task': return {...c,tasks:[...c.tasks,event.team]};
 case 'handover': return event.accepted===true && event.next ? {...c,owner:event.next}:c;
 case 'approve': return {...c,status:'pending_execution'};
 default: throw Error('unsupported event');
 }
}
