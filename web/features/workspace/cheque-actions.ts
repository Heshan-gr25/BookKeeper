import type {ChequeStatus,ChequeAction} from "../../lib/api/cheques";
export function canReceiveCheques(permissions:readonly string[]){return permissions.some(p=>["journal:write","cashbook:write","sales:write","invoices:payment"].includes(p))}
export function canManageCheques(permissions:readonly string[]){return permissions.some(p=>["journal:write","bank:reconcile"].includes(p))}
export function chequeActions(status:ChequeStatus,permissions:readonly string[]):ChequeAction[]{
 const actions:ChequeAction[]=[];
 if(canManageCheques(permissions)){
  if(status==="received")actions.push("deposit");
  if(status==="deposited")actions.push("clear");
  if(status==="dishonoured")actions.push("represent");
  if(status==="cancelled")actions.push("reopen");
  if(["received","deposited","cleared"].includes(status))actions.push("dishonour");
 }
 if(status==="received"&&canReceiveCheques(permissions))actions.push("cancel");
 return actions;
}
export const chequeStatusLabel:Record<ChequeStatus,string>={received:"Received",deposited:"Awaiting clearance",clearing:"Clearance awaiting posting",cleared:"Cleared",reversal_pending:"Reversal awaiting posting",dishonoured:"Dishonoured",cancelled:"Cancelled"};

export function chequeNextStep(cheque:{status:ChequeStatus;cheque_date:string;journal_state?:string;approval_state?:string},today:string):string{
 if(cheque.status==="received")return cheque.cheque_date>today?`Deposit from ${cheque.cheque_date}`:"Ready to deposit";
 if(cheque.status==="deposited")return "Confirm clearance only after the bank confirms funds";
 if(cheque.status==="clearing"||cheque.status==="reversal_pending"){
  if(cheque.approval_state==="rejected")return "Journal rejected: review the reason, then resubmit or cancel the journal";
  if(cheque.journal_state==="approved")return "Awaiting posting by a user with journal posting permission";
  if(cheque.journal_state==="draft")return "Review and resubmit or cancel the draft journal";
  return "Awaiting journal approval by another authorized user";
 }
 if(cheque.status==="dishonoured")return "Re-present if collecting this cheque again, or collect another payment";
 if(cheque.status==="cancelled")return "Cancelled: a bank/journal manager can reopen after checking availability";
 return "Cleared and posted";
}
