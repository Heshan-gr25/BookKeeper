import type {ChequeStatus,ChequeAction} from "../../lib/api/cheques";
export function canReceiveCheques(permissions:readonly string[]){return permissions.some(p=>["journal:write","cashbook:write","sales:write","invoices:payment"].includes(p))}
export function canManageCheques(permissions:readonly string[]){return permissions.some(p=>["journal:write","bank:reconcile"].includes(p))}
export function chequeActions(status:ChequeStatus,permissions:readonly string[]):ChequeAction[]{
 const actions:ChequeAction[]=[];
 if(canManageCheques(permissions)){
  if(status==="received")actions.push("deposit");
  if(status==="deposited")actions.push("clear");
  if(status==="dishonoured")actions.push("represent");
  if(["received","deposited","cleared"].includes(status))actions.push("dishonour");
 }
 if(status==="received"&&canReceiveCheques(permissions))actions.push("cancel");
 return actions;
}
export const chequeStatusLabel:Record<ChequeStatus,string>={received:"Received",deposited:"Awaiting clearance",clearing:"Clearance awaiting posting",cleared:"Cleared",reversal_pending:"Reversal awaiting posting",dishonoured:"Dishonoured",cancelled:"Cancelled"};
