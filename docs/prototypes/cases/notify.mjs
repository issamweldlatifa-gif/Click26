// Decision only; input deadlineRisk computed upstream.
export function plan(x){
 if(x.returnUpdateAfterDeposit)return ['email','sms'];
 if(x.required || x.action || x.deadlineRisk)return ['now'];
 return [{batch:'batch',digest:'digest',actions:'inbox'}[x.mode]??'now'];
}
export function recover(x){
 if(x.unknownPayment)return 'reconcile';
 if(x.sent)return 'no-retry';
 return x.safe && x.remaining>0?'retry-channel-only':'escalate';
}
