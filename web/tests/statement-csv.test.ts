import { describe, expect, it } from "vitest";
import { parseStatementCsv } from "../lib/statement-csv";

describe("statement CSV", () => {
  it("preserves quoted commas, escaped quotes, multiline descriptions and exact decimals", () => {
    const rows = parseStatementCsv('Date,Description,Reference,Amount\r\n2026-12-18,"A, ""B""\nC",REF,"-1,000.01"');
    expect(rows[0]).toMatchObject({ description: 'A, "B"\nC', amount: "1000.01", direction: "debit" });
  });
  it.each(["100abc", "1.001", "0", "1,00.00"])("rejects invalid amount %s", amount => {
    expect(() => parseStatementCsv(`2026-12-18,Test,R,"${amount}"`)).toThrow("Record 1");
  });
  it("rejects invalid dates and incomplete quoting", () => {
    expect(() => parseStatementCsv("2026-02-30,Test,R,10")).toThrow("date");
    expect(() => parseStatementCsv('2026-12-18,"Test,R,10')).toThrow("Unclosed");
  });
});
