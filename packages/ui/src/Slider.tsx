import type { CSSProperties } from "react";
import { cn } from "./cn";

interface Props {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  id?: string;
  className?: string;
}

// The native range drawn by us, so the arrow keys keep working. `--fill` colours the track up to the knob.
export function Slider({ value, onChange, min, max, step = 1, id, className }: Props) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <input
      id={id}
      type="range"
      className={cn("slider", className)}
      min={min}
      max={max}
      step={step}
      value={value}
      style={{ "--fill": `${fill}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
