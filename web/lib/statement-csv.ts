export type ParsedStatementRow = {
  statement_date: string;
  description: string;
  reference?: string;
  amount: string;
  direction: "credit" | "debit";
};

// CSV records may contain commas, escaped quotes, and newlines inside quoted fields.
export function parseStatementCsv(text: string): ParsedStatementRow[] {
  const records: string[][] = [];
  let record: string[] = [], field = "", quoted = false, closed = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i <= input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === undefined) throw new Error("Unclosed quoted CSV field.");
      if (c === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else field += c;
    } else if (c === '"') {
      if (field || closed) throw new Error("Unexpected quote in CSV field.");
      quoted = true;
    } else if (c === "," || c === "\n" || c === "\r" || c === undefined) {
      record.push(field); field = ""; closed = false;
      if (c !== ",") {
        if (record.some(value => value.trim())) records.push(record);
        record = [];
        if (c === "\r" && input[i + 1] === "\n") i++;
      }
    } else {
      if (closed) throw new Error("Unexpected text after a quoted CSV field.");
      field += c;
    }
  }
  if (records[0]?.[0].trim().toLowerCase() === "date") records.shift();
  const errors: string[] = [];
  const rows: ParsedStatementRow[] = [];
  records.forEach((cols, index) => {
    const fail = (message: string) => errors.push(`Record ${index + 1}: ${message}`);
    if (cols.length !== 4) { fail("expected Date, Description, Reference, Amount."); return; }
    const [date, description, reference, raw] = cols.map(value => value.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
      fail("date must be a valid YYYY-MM-DD date."); return;
    }
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) {
      fail("amount must be a decimal with at most two fractional digits."); return;
    }
    const normalized = raw.replace(/,/g, "").replace(/^[+-]/, "");
    const [whole, fraction = ""] = normalized.split(".");
    const amount = `${whole.replace(/^0+(?=\d)/, "")}.${fraction.padEnd(2, "0")}`;
    if (/^0\.00$/.test(amount) || whole.replace(/^0+/, "").length > 13) { fail("amount must be nonzero and within the supported range."); return; }
    rows.push({ statement_date: date, description: description || "Bank statement item", reference, amount, direction: raw.startsWith("-") ? "debit" : "credit" });
  });
  if (errors.length) throw new Error(errors.join("\n"));
  return rows;
}
