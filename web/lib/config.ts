export const appConfig = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080",
  currency: "LKR",
  defaultVatPercent: 15,
} as const;
