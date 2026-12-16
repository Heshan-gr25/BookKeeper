import { describe, expect, it } from "vitest";
import { approvalPage, rankLedgerRows } from "../features/workspace/ledger-view";

const items = Array.from({ length: 22 }, (_, i) => ({
  id: String(i), entity_id: "JRN-" + i, entity_type: "journal_entry",
  summary: i === 21 ? "Office rent" : "Sales",
  amount_lkr: "20.00", submitted_at: "2026-01-01",
  state: i === 21 ? "approved" : "pending_approval",
}));

describe("Approval requests in the loaded branch", () => {
  it("filters all loaded requests before paging", () => {
    const result = approvalPage(items, "approved", " RENT ", 0);
    expect(result.rows).toEqual([items[21]]);
    expect(result.page.total).toBe(1);
    expect(approvalPage(items, "pending_approval", "rent", 0).rows).toEqual([]);
  });

  it("matches a journal ID independently of its summary", () => {
    expect(approvalPage(items, "all", "jrn-20", 0).rows).toEqual([items[20]]);
  });

  it("returns the last available page after a queue refresh", () => {
    expect(approvalPage(items, "all", "", 20).rows).toEqual(items.slice(20));
    expect(approvalPage(items.slice(0,20), "all", "", 20).page.offset).toBe(0);
    expect(approvalPage([], "all", "", 20).page).toEqual({total:0,offset:0,limit:20,has_more:false});
  });
});

it("sorts signed amounts by decimal value without changing source records", () => {
  const rows = ["1.9", "-200.00", "1.12", "-12", "9999999999999.99", "9999999999999.98"].map(amount => ({amount}));
  const ranked = rankLedgerRows(rows, row => row.amount);
  expect(ranked.map(row => row.amountRank)).toEqual([3,0,2,1,5,4]);
  expect(rows[0]).toEqual({amount:"1.9"});
});
