import { type ButtonHTMLAttributes, forwardRef } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 font-medium select-none whitespace-nowrap outline-none disabled:pointer-events-none disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg active:not-disabled:scale-[0.96] transition-[scale,background-color,color,opacity,box-shadow] duration-(--motion-quick) ease-[var(--ease-out)]",
  {
    variants: {
      variant: {
        primary:
          "bg-accent text-accent-fg shadow-[var(--shadow-border)] hover:bg-accent-hover",
        ghost:
          "bg-transparent text-fg hover:bg-surface-hover",
        outline:
          "bg-transparent text-fg shadow-[var(--shadow-border)] hover:bg-surface-hover hover:shadow-[var(--shadow-border-hover)]",
        subtle:
          "bg-surface text-fg shadow-[var(--shadow-border)] hover:bg-surface-hover",
      },
      size: {
        md: "h-11 px-4 text-sm rounded-lg",
        sm: "h-9 px-3 text-sm rounded-md",
        icon: "size-11 rounded-lg",
        "icon-sm": "size-9 rounded-md",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button({ className, variant, size, type = "button", ...props }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);

export { buttonVariants };
