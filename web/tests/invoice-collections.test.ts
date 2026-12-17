import { afterEach, describe, expect, it, vi } from "vitest";
import { invoiceCollectionSchema, optionalCreditLimitSchema } from "../lib/validation/schemas";
import { recordWorkspaceInvoicePayment, listInvoiceCollections } from "../lib/api/workspace";

afterEach(() => vi.unstubAllGlobals());

describe("customer credit limits", () => {
  it("keeps blank unlimited and explicit zero distinct", () => {
    expect(optionalCreditLimitSchema.parse("  ")).toBe("");
    expect(optionalCreditLimitSchema.parse("0")).toBe("0");
    expect(optionalCreditLimitSchema.parse("9999999999999.99")).toBe("9999999999999.99");
    for (const value of ["-1", "1.001", "1e2", "10000000000000"]) expect(optionalCreditLimitSchema.safeParse(value).success).toBe(false);
  });
});

describe("invoice collections", () => {
  const valid = { amount: "40.01", payment_date: "2026-01-01", payment_method: "bank_transfer", reference: "BANK-REF", notes: "Part payment", request_id: "6b88fdc1-3c9a-44f8-a495-93a0ecf9086b" } as const;
  it("validates exact positive cents, methods and actual dates", () => {
    expect(invoiceCollectionSchema.safeParse(valid).success).toBe(true);
    for (const amount of ["", "0", "-1", "1.001", "1e2"]) expect(invoiceCollectionSchema.safeParse({ ...valid, amount }).success).toBe(false);
    for (const payment_date of ["2026-02-30", "9999-01-01"]) expect(invoiceCollectionSchema.safeParse({ ...valid, payment_date }).success).toBe(false);
    expect(invoiceCollectionSchema.safeParse({ ...valid, payment_method: "credit" }).success).toBe(false);
  });
  it("sends payment method, date and reference without converting money to floats", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ journal_state: "pending_approval" }), { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await recordWorkspaceInvoicePayment("token", "invoice-id", valid);
    expect(result.journal_state).toBe("pending_approval");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/invoices/invoice-id/payments");
    expect(JSON.parse(init.body)).toEqual(valid);
    expect(init.headers).toMatchObject({ "X-Auth-Scope": "workspace", Authorization: "Bearer token" });
  });
  it("paginates invoice-linked receipt history", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ payments: [], meta: { total: 0 } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await listInvoiceCollections("token", "invoice-id", { limit: 10, offset: 10, status: "pending" });
    expect(fetchMock.mock.calls[0][0]).toContain("/invoices/invoice-id/payments?limit=10&offset=10&status=pending");
  });
});
