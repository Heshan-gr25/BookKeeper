// Grouping is a presentation choice; numeric identifiers retain their leading zeros.
export function canonicalChequeNumber(value: string): string {
  return /^[\d\s]*$/.test(value) ? value.replace(/\s/g, "") : value;
}

export function formatChequeNumber(value: string): string {
  const raw = canonicalChequeNumber(value);
  return /^\d+$/.test(raw) ? raw.match(/.{1,4}/g)!.join(" ") : raw;
}

export function chequeNumberCaret(rawLength: number): number {
  return rawLength + Math.floor(Math.max(0, rawLength - 1) / 4);
}

export function deleteChequeSeparator(value: string, start: number, end: number, key: string) {
  if (start !== end || !/^[\d ]+$/.test(value)) return undefined;
  const back = key === "Backspace" && value[start - 1] === " ";
  const forward = key === "Delete" && value[start] === " ";
  if (!back && !forward) return undefined;
  const raw = canonicalChequeNumber(value);
  const index = canonicalChequeNumber(value.slice(0, start)).length - (back ? 1 : 0);
  return { value: raw.slice(0, index) + raw.slice(index + 1), caret: chequeNumberCaret(index) };
}
