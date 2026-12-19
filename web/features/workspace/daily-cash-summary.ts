import type { DailyCashCloseItem } from "@/lib/api/workspace";
import { cashOpeningDifference } from "../../lib/cash-opening";

export function cashDayState(current?: Pick<DailyCashCloseItem, "status">) {
  if (current?.status === "closed") return { label: "Day closed", action: null, tone: "closed" } as const;
  if (current?.status === "pending_approval") return { label: "Needs review", action: null, tone: "review" } as const;
  if (current?.status === "rejected") return { label: "Recount needed", action: "Recount drawer", tone: "review" } as const;
  return { label: "Day open", action: "Count drawer", tone: "open" } as const;
}

export function needsDailyCloseReminder(status: string | undefined, clock: string, reminderTime: string) {
  return clock >= reminderTime && status !== "closed" && status !== "pending_approval";
}

export function countDifference(counted: string, expected: string, tolerance: string) {
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(counted.trim())) return null;
  const difference = cashOpeningDifference(counted, expected);
  if (difference === null) return null;
  const absolute = difference.replace(/^-/, "");
  const beyond = cashOpeningDifference(absolute, tolerance);
  if (beyond === null) return null;
  return { difference, needsReview: !beyond.startsWith("-") && beyond !== "0.00" };
}

export const cashNoteValues = [5000, 2000, 1000, 500, 100, 50, 20, 10] as const;

export function accountingCashBalance(opening: string, receipts: string, payments: string): string | null {
  const parse = (value: string) => {
    if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return null;
    const negative = value.startsWith("-");
    const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
    const cents = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
    return negative ? -cents : cents;
  };
  const start = parse(opening), incoming = parse(receipts), outgoing = parse(payments);
  if (start === null || incoming === null || outgoing === null) return null;
  const total = start + incoming - outgoing;
  const absolute = total < BigInt(0) ? -total : total;
  return `${total < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, "0")}`;
}

export function denominationTotal(quantities: Record<number, string>, coins: string): string | null {
  let cents = BigInt(0);
  for (const face of cashNoteValues) {
    const quantity = quantities[face]?.trim() || "0";
    if (!/^\d{1,10}$/.test(quantity)) return null;
    cents += BigInt(quantity) * BigInt(face) * BigInt(100);
  }
  const coinValue = coins.trim() || "0";
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(coinValue)) return null;
  const [whole, fraction = ""] = coinValue.split(".");
  cents += BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (cents > BigInt("999999999999999")) return null;
  return `${cents / BigInt(100)}.${String(cents % BigInt(100)).padStart(2, "0")}`;
}
