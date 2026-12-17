export function colomboBusinessDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"].map((name) => parts.find((part) => part.type === name)?.value).join("-");
}

// Decimal strings stay exact even near NUMERIC(15,2)'s upper limit.
export function cashOpeningDifference(counted: string, expected: string): string | null {
  const cents = (value: string): bigint | null => {
    if (!/^-?\d+(\.\d{1,2})?$/.test(value.trim())) return null;
    const [whole, fraction = ""] = value.trim().replace(/^-/, "").split(".");
    const magnitude = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
    return value.trim().startsWith("-") ? -magnitude : magnitude;
  };
  const actual = cents(counted), recorded = cents(expected);
  if (actual === null || recorded === null) return null;
  const difference = actual - recorded;
  const absolute = difference < BigInt(0) ? -difference : difference;
  return `${difference < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, "0")}`;
}
