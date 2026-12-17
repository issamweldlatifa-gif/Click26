// Pure decision prototype only. No inventory, money or carrier side effects.
export function decide(x){
 if(x.custody==='CENTER'){
  if(x.inspection!=='RESALE_OK'||!x.ownerVerified||!x.rightToResell||!x.oldAllocationClosed)return 'HOLD';
  return x.storageConsent&&x.termsActive?'RESTOCK_SAME_OWNER':'AWAIT_SELLER_INSTRUCTIONS';
 }
 if(x.custody!=='CARRIER'||!x.neverDelivered||!x.sealVerified)return 'HOLD';
 return x.oldAllocationClosed?'RETURN_TO_CENTER':'KEEP_OLD_ORDER';
}
