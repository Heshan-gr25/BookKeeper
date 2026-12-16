type Period = { as_of: string } | { from: string; to: string };

export function reportPeriod(result?: Period) {
  if (!result) return "Period unavailable";
  if ("as_of" in result) return result.as_of ? "As of " + result.as_of : "Period unavailable";
  return result.from && result.to ? result.from + " to " + result.to : "Period unavailable";
}

export function csvLabel(name: string) {
  return '"' + name.replaceAll('"', '""') + '"';
}
