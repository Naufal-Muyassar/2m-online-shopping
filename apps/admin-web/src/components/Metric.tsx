import type { ReactNode } from "react";
import { cn } from "../lib/utils";

interface Props {
  tone: 1 | 2 | 3 | 4 | 5;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint: string;
  /** Phones: only the label and the figure, so a row of three fits side by side. */
  compact?: boolean;
}

/** One figure on a pastel tile, for the row that opens an admin page. */
export function Metric({ tone, icon, label, value, hint, compact }: Props) {
  return (
    <div className={cn("metric", compact && "max-sm:p-3.5")} data-tone={tone}>
      <span className={cn("t-label", compact && "max-sm:pr-0")}>{label}</span>
      <span className="metric-figure">{value}</span>
      <span className={cn("metric-hint text-sm text-muted-foreground", compact && "max-sm:hidden")}>{hint}</span>
      <span className={cn("ichip", compact && "max-sm:hidden")} aria-hidden="true">
        {icon}
      </span>
    </div>
  );
}
