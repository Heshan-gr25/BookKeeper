import type { DailyCashOpeningSummary } from "@/lib/api/workspace";

export function needsOpeningCash(data: DailyCashOpeningSummary | undefined, failed: boolean) {
  return Boolean(data && !failed && !data.day_closed && (!data.current || data.current.status === "rejected"));
}

export function openingReminderKey(user: string, branch: string, date: string, rejectedID = "") {
  return `bookkeeper:opening-reminder:${user}:${branch}:${date}:${rejectedID}`;
}

export type OpeningRequest = { date: string; tenantID: string; requestID: string };

export function matchesOpeningRequest(request: OpeningRequest | undefined, tenantID: string | undefined, today: string) {
  return Boolean(request?.requestID && request.tenantID === tenantID && request.date === today);
}
