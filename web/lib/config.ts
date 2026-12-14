export const appConfig = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080",
  currency: "LKR",
} as const;

export const vatRateSettings = [
  {
    effectiveFrom: "2026-01-01",
    ratePercent: 18,
  },
] as const;

export function getVatRatePercent(date = new Date()) {
  const effectiveSettings = vatRateSettings
    .filter((setting) => new Date(setting.effectiveFrom) <= date)
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom));

  return effectiveSettings[0]?.ratePercent;
}
