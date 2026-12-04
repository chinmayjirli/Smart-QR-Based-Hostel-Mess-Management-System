import * as React from "react";
import { cn } from "@/lib/utils";

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "destructive" | "warning" | "success";
}

export function Alert({ className, variant = "default", ...props }: AlertProps) {
  const variantClasses = {
    default: "border-border bg-card text-foreground",
    destructive: "border-destructive/50 bg-destructive/10 text-destructive",
    warning: "border-amber-300 bg-amber-50 text-amber-900",
    success: "border-emerald-300 bg-emerald-50 text-emerald-900",
  }[variant];

  return (
    <div
      role="alert"
      className={cn("relative w-full rounded-lg border p-4 text-sm", variantClasses, className)}
      {...props}
    />
  );
}
