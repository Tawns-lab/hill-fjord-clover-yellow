import * as SliderPrimitive from "@radix-ui/react-slider";
import { cn } from "@/lib/utils";

type SliderProps = {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onValueChange: (value: number) => void;
  className?: string;
  "aria-label": string;
  disabled?: boolean;
};

export function Slider({
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onValueChange,
  className,
  disabled,
  ...rest
}: SliderProps) {
  return (
    <SliderPrimitive.Root
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(v) => {
        const next = v[0];
        if (typeof next === "number") onValueChange(next);
      }}
      className={cn(
        "relative flex h-11 w-28 touch-none items-center select-none",
        className,
      )}
      {...rest}
    >
      <SliderPrimitive.Track className="relative h-1 w-full grow rounded-full bg-fg/15">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-accent" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="relative block size-4 rounded-full bg-accent shadow-[var(--shadow-border)] outline-none after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2 focus-visible:ring-2 focus-visible:ring-accent/70" />
    </SliderPrimitive.Root>
  );
}
