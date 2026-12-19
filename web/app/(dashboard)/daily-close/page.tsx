import { connection } from "next/server";
import { DailySummary } from "@/components/branch/daily-summary";

export default async function DailyClosePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Render the current business day on request, rather than cache a static shell.
  await connection();
  const params = await searchParams;
  const openingRequest =
    params.opening === "1" &&
    typeof params.opening_date === "string" &&
    typeof params.opening_branch === "string" &&
    typeof params.opening_request === "string"
      ? {
          date: params.opening_date,
          tenantID: params.opening_branch,
          requestID: params.opening_request,
        }
      : undefined;
  return <DailySummary openingRequest={openingRequest} />;
}
