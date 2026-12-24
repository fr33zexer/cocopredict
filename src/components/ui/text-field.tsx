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
    <div className={className}>
      <label htmlFor={name} className="block text-sm font-semibold text-forest">
        {label}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={cn(hint && hintId, error && errorId) || undefined}
        className={cn(
          "mt-1 block w-full rounded-md border bg-white px-3 py-2 text-sm text-charcoal",
          error ? "border-clay" : "border-sage",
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
