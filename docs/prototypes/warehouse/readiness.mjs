// Snapshot for new assignments only. Required stages come from trusted service policy.
export function readiness(site, stages) {
 if(!['ACTIVE','PARTIALLY_ACTIVE'].includes(site?.status)||!Array.isArray(stages)||!stages.length)return 'BLOCKED';
 let busy=false;
 for(const stage of stages){
  const eligible=(site.stations??[]).filter(s=>s.stage===stage&&s.approved===true&&s.state==='ONLINE');
  if(!eligible.length)return 'BLOCKED';
  if(!eligible.some(s=>Number.isInteger(s.free)&&s.free>0))busy=true;
 }
 return busy?'WAIT':'READY';
}
