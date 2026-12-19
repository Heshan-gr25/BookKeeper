export function dashboardLedgerPeriods(period: string, date: string) {
  const current = new Date(`${date}T00:00:00Z`);
  const year = current.getUTCFullYear(), month = current.getUTCMonth();
  const iso = (value: Date) => value.toISOString().slice(0, 10);
  if (period === "Last 7 days" || period === "Last 14 days") {
    const days = period === "Last 14 days" ? 14 : 7;
    return Array.from({ length: days }, (_, index) => {
      const day = new Date(current);
      day.setUTCDate(current.getUTCDate() - (days - 1 - index));
      const dayISO = iso(day);
      return {
        from: dayISO,
        to: dayISO,
        label: day.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
      };
    });
  }
  if (period === "This month") return [1, 8, 15, 22].filter((day) => day <= current.getUTCDate()).map((day, index) => ({
    from: iso(new Date(Date.UTC(year, month, day))),
    to: [iso(new Date(Date.UTC(year, month, index === 3 ? new Date(Date.UTC(year, month + 1, 0)).getUTCDate() : day + 6))), date].sort()[0],
    label: `Week ${index + 1}`,
  }));
  const firstMonth = period === "This year" ? 0 : month - 5;
  return Array.from({ length: month - firstMonth + 1 }, (_, index) => {
    const start = new Date(Date.UTC(year, firstMonth + index, 1));
    const end = new Date(Date.UTC(year, firstMonth + index + 1, 0));
    return { from: iso(start), to: [iso(end), date].sort()[0], label: start.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) };
  });
}
