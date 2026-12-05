import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-light-primary text-light-on-primary",
        secondary:
          "border-light-outline-variant bg-light-secondary-container text-light-on-secondary-container",
        destructive: "border-light-error/30 bg-light-error-container text-light-on-error-container",
        warning:
          "border-light-warning/30 bg-light-warning-container text-light-on-warning-container",
        success:
          "border-light-success/30 bg-light-success-container text-light-on-success-container",
        outline: "border-light-outline-variant bg-light-surface text-light-on-surface-variant",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
