import type { ComponentProps } from "react";

const focus = "outline-offset-2";

export function PrimaryButton({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={`${focus} cut-corners bg-linear-to-b from-hot to-amber px-5 py-2.5 font-medium text-ink transition-[filter] [--cut:9px] hover:brightness-110 disabled:opacity-50 ${className}`}
    />
  );
}

export function QuietButton({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={`${focus} border border-gold/35 px-3 py-2 text-sm transition-colors hover:border-gold hover:text-amber disabled:pointer-events-none disabled:opacity-35 ${className}`}
    />
  );
}

export const fieldStyle =
  "w-full border border-ivory/20 bg-board px-3 py-2.5 text-base text-ivory transition-colors hover:border-gold/50 focus:border-gold focus-visible:outline-none aria-invalid:border-red-400";

export function Field({ label, hint, error, ...props }: ComponentProps<"input"> & { label: string; hint?: string; error?: string }) {
  const note = error ?? hint;
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-ivory/85">{label}</span>
      <input {...props} aria-invalid={error ? true : undefined} className={fieldStyle} />
      {note && <span className={`mt-1.5 block text-sm ${error ? "text-red-300" : "text-ash"}`}>{note}</span>}
    </label>
  );
}
