"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export type PasswordInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  wrapperClassName?: string;
};

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className = "", wrapperClassName = "", ...props }, ref) => {
    const [visible, setVisible] = useState(false);

    return (
      <div className={`relative w-full ${wrapperClassName}`}>
        <input
          {...props}
          ref={ref}
          type={visible ? "text" : "password"}
          className={`pr-10 ${className}`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex items-center justify-center px-2.5 text-light-on-surface-variant hover:text-light-on-surface rounded-r focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-1"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    );
  }
);
PasswordInput.displayName = "PasswordInput";
