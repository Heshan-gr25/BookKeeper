import {describe,expect,it} from "vitest";
import {receiveChequeSchema} from "../lib/validation/schemas";
import {chequeActions,canReceiveCheques} from "../features/workspace/cheque-actions";
import {colomboBusinessDate} from "../lib/cash-opening";
import {buildPageQuery} from "../lib/api/http";
const valid={invoice_id:"00000000-0000-4000-8000-000000000001",cheque_number:"123",bank_name:"Customer bank",amount:"20.50",received_date:colomboBusinessDate(),cheque_date:"2099-01-01",notes:""};
describe("customer cheque contract",()=>{
 it("allows post-dated instruments but rejects future receipt and invalid dates",()=>{
  expect(receiveChequeSchema.safeParse(valid).success).toBe(true);
  expect(receiveChequeSchema.safeParse({...valid,received_date:"2099-01-01"}).success).toBe(false);
  expect(receiveChequeSchema.safeParse({...valid,cheque_date:"2026-02-30"}).success).toBe(false);
 });
 it.each(["0","-1","1.001","100000000000000","NaN"])("rejects invalid money %s",amount=>expect(receiveChequeSchema.safeParse({...valid,amount}).success).toBe(false));
 it("requires cheque identity and issued invoice linkage",()=>{
  expect(receiveChequeSchema.safeParse({...valid,invoice_id:""}).success).toBe(false);
  expect(receiveChequeSchema.safeParse({...valid,cheque_number:" "}).success).toBe(false);
 });
 it("keeps cashier receipt separate from bank verification",()=>{
  expect(canReceiveCheques(["cashbook:write"])).toBe(true);
  expect(chequeActions("received",["cashbook:write"])).toEqual(["cancel"]);
  expect(chequeActions("deposited",["cashbook:write"])).toEqual([]);
  expect(chequeActions("deposited",["bank:reconcile"])).toContain("clear");
  expect(chequeActions("clearing",["journal:write"])).toEqual([]);
  expect(chequeActions("reversal_pending",["journal:write"])).toEqual([]);
  expect(chequeActions("dishonoured",["bank:reconcile"])).toEqual(["represent"]);
  expect(chequeActions("received",[])).toEqual([]);
 });
 it("retains invoice-scoped filters in API requests",()=>expect(buildPageQuery({invoice_id:valid.invoice_id,limit:25})).toContain(`invoice_id=${valid.invoice_id}`));
});
