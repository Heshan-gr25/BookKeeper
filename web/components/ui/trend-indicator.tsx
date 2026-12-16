import { ArrowDownRight, ArrowUpRight } from "lucide-react";

export type TrendChange =
  | { direction: "up" | "down"; percentage: number }
  | { direction: "neutral"; reason: "no-prior-data" | "no-change" };

export function calculateTrendChange(
  currentValue: number | null | undefined,
  previousValue: number | null | undefined,
): TrendChange {
  if (
    currentValue == null ||
    previousValue == null ||
    !Number.isFinite(currentValue) ||
    !Number.isFinite(previousValue) ||
    currentValue === 0 ||
    previousValue === 0
  ) {
    return { direction: "neutral", reason: "no-prior-data" };
  }

  const percentage = ((currentValue - previousValue) / Math.abs(previousValue)) * 100;
  if (!Number.isFinite(percentage)) {
    return { direction: "neutral", reason: "no-prior-data" };
  }
  if (percentage === 0) {
    return { direction: "neutral", reason: "no-change" };
  }

  return {
    direction: percentage > 0 ? "up" : "down",
    percentage: Math.abs(percentage),
  };
}

export function TrendIndicator({
  currentValue,
  previousValue,
  presentation = "pill",
  comparisonLabel,
}: {
  currentValue: number | null | undefined;
  previousValue?: number | null;
  presentation?: "pill" | "inline";
  comparisonLabel?: string;
}) {
  const change = calculateTrendChange(currentValue, previousValue);

  if (change.direction === "neutral") {
    const message = change.reason === "no-change" ? "No change" : "No prior data";
    return presentation === "inline"
      ? <span className="neutral-change"><span>{message}</span></span>
      : <span>{message}</span>;
  }

  const isPositive = change.direction === "up";
  const Arrow = isPositive ? ArrowUpRight : ArrowDownRight;
  const percentage = `${change.percentage.toFixed(1)}%`;
  const accessibleLabel = `${isPositive ? "Increased" : "Decreased"} ${percentage}${comparisonLabel ? ` ${comparisonLabel}` : ""}`;

  if (presentation === "inline") {
    return (
      <span className={isPositive ? "positive-change" : "negative-change"} aria-label={accessibleLabel}>
        <Arrow size={13} /> {percentage}
        {comparisonLabel && <span>{comparisonLabel}</span>}
      </span>
    );
  }

  return (
    <span className={`trend-pill${isPositive ? "" : " trend-pill-down"}`} aria-label={accessibleLabel}>
      <Arrow size={13} /> {percentage}
    </span>
  );
}
