import type { Book } from "./branch-books";
export type PaymentMethod = "cash" | "transfer" | "card" | "cheque";
export type Direction = "in" | "out";
export function bookForPaymentMethod(method: PaymentMethod, direction: Direction): {book: Book; direction: Direction} | null {
  if (method === "cheque" && direction === "in") return null;
  return {book: method === "cash" ? "cash" : "bank", direction};
}
export function isBankAsset(account: {type?: string; book_purpose?: string; name?: string}) {
  return account.type?.toLowerCase() === "asset" && account.book_purpose === "bank";
}
