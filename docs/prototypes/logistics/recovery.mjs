// Pure decision prototype only. No inventory, money or carrier side effects.
export function decide(x){
 if(x.custody==='CENTER'){
  if(x.inspection!=='RESALE_OK'||!x.ownerVerified||!x.rightToResell||!x.oldAllocationClosed)return 'HOLD';
  return x.storageConsent&&x.termsActive?'RESTOCK_SAME_OWNER':'AWAIT_SELLER_INSTRUCTIONS';
 }
 if(x.custody!=='CARRIER'||!x.neverDelivered||!x.sealVerified)return 'HOLD';
 if(!x.oldAllocationClosed)return 'KEEP_OLD_ORDER';
 if(!x.newConfirmed||!x.singleUnit||!x.exactOwnerVariantUnit||!x.newReservationSwappable||!x.noPersonalInserts||!x.authorizedHub||!x.routeAllowed||!x.savesTimeOrCost)return 'RETURN_TO_CENTER';
 if(!x.oldTrackingRevoked||!x.oldCODVoided||!x.oldLabelRemoved||!x.newLabelVerified||!x.newCODVerified||!x.atomicReassignment)return 'BLOCK_DISPATCH';
 return 'ELIGIBLE_FOR_REVIEW';
}
