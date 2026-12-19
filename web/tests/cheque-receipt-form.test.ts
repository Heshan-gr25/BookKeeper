import { describe, expect, it } from "vitest";
import { receiveChequeSchema, correctChequeSchema } from "../lib/validation/schemas";

const receipt = { invoice_id: "10000000-0000-4000-8000-000000000001", cheque_number: "000123", bank_name: "Bank", amount: "100.00", received_date: "2026-01-01", cheque_date: "2026-01-02", notes: "" };
describe("cheque receipt identity", () => {
  it("preserves the printed serial and leading zeros in separate routing fields", () => {
    const parsed = receiveChequeSchema.parse({ ...receipt, bank_code: "0001", branch_code: "001" });
    expect(parsed.cheque_number).toBe("000123");
    expect(parsed.bank_code).toBe("0001");
    expect(parsed.branch_code).toBe("001");
  });
  it("allows legacy and unknown routing codes without inventing them", () => {
    expect(receiveChequeSchema.safeParse(receipt).success).toBe(true);
    expect(receiveChequeSchema.safeParse({ ...receipt, bank_code: "", branch_code: "" }).success).toBe(true);
  });
  it.each([{ bank_code: "123" }, { bank_code: "12345" }, { bank_code: "1A34" }, { branch_code: "01" }, { branch_code: "1234" }])("rejects malformed routing code %j", (codes) => {
    expect(receiveChequeSchema.safeParse({ ...receipt, ...codes }).success).toBe(false);
    expect(correctChequeSchema.safeParse({ ...receipt, ...codes, reason: "Transcription error" }).success).toBe(false);
  });
});
