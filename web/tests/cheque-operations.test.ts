import {describe,it,expect,vi,afterEach} from "vitest";
import {chequeNextStep,chequeActions} from "../features/workspace/cheque-actions";
import {correctChequeSchema} from "../lib/validation/schemas";
import {buildPageQuery} from "../lib/api/http";
import {getChequePDF,correctCheque,listChequeEvidence} from "../lib/api/cheques";
afterEach(()=>vi.unstubAllGlobals());
describe("customer cheque operations",()=>{
 it("explains rejected approvals and posting responsibilities",()=>{
  expect(chequeNextStep({status:"clearing",cheque_date:"2026-01-01",approval_state:"rejected"},"2026-12-19")).toContain("rejected");
  expect(chequeNextStep({status:"clearing",cheque_date:"2026-01-01",journal_state:"approved"},"2026-12-19")).toContain("posting permission");
  expect(chequeNextStep({status:"received",cheque_date:"2099-01-01"},"2026-12-19")).toBe("Deposit from 2099-01-01");
 });
 it("limits reopening to bank/journal managers",()=>{
  expect(chequeActions("cancelled",["cashbook:write"])).toEqual([]);
  expect(chequeActions("cancelled",["bank:reconcile"])).toContain("reopen");
 });
 it("requires a reason for correcting immutable financial allocations",()=>{
  const input={cheque_number:"123",bank_name:"Bank",received_date:"2026-01-01",cheque_date:"2026-01-02",notes:"",reason:""};
  expect(correctChequeSchema.safeParse(input).success).toBe(false);
  const valid=correctChequeSchema.parse({...input,reason:"Transcription error",amount:"9999",invoice_id:"other"});
  expect(valid).not.toHaveProperty("amount");expect(valid).not.toHaveProperty("invoice_id");
 });
 it("sends workflow/date filters and server-side selector criteria",()=>{
  const params=new URLSearchParams(buildPageQuery({view:"ready",from_date:"2026-01-01",to_date:"2026-12-19",collectible:true,purpose:"bank"}));
  expect(params.get("view")).toBe("ready");expect(params.get("collectible")).toBe("true");expect(params.get("purpose")).toBe("bank");expect(params.get("from_date")).toBe("2026-01-01");
 });
 it("downloads documents through workspace authentication",async()=>{
  const fetch=vi.fn().mockResolvedValue(new Response("%PDF-test",{headers:{"Content-Type":"application/pdf"}}));vi.stubGlobal("fetch",fetch);
  expect(await (await getChequePDF("token","id/unsafe","deposit")).text()).toBe("%PDF-test");
  expect(fetch.mock.calls[0][0]).toContain("/cheques/id%2Funsafe/documents/deposit.pdf");expect(fetch.mock.calls[0][1].headers["X-Auth-Scope"]).toBe("workspace");
 });
});
