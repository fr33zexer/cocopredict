import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Labelled input. The error text is wired with aria-describedby and aria-invalid. */
export function TextField({
  label,
  name,
  error,
  hint,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; error?: string; hint?: string }) {
  const hintId = `${name}-hint`;
  const errorId = `${name}-error`;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={name} className="block text-sm font-semibold text-forest">
        {label}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={cn(hint && hintId, error && errorId) || undefined}
        className={cn(
          "mt-1.5 block min-h-11 w-full border bg-paper px-3 py-2 text-base text-charcoal",
          error ? "border-clay" : "border-forest/30",
        )}
        {...props}
      />
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-sm font-medium text-clay">
          {error}
        </p>
      )}
    </div>
  );
}
