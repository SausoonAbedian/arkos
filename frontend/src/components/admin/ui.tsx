import type { LucideIcon } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";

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

/** A button that shows an icon. What it does is read out, and shown when the mouse rests on it. */
export function IconButton({ icon: Icon, label, ...props }: { icon: LucideIcon; label: string } & Omit<ComponentProps<"button">, "children" | "aria-label" | "title">) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      title={label}
      className={`${focus} grid size-11 place-items-center text-ivory/75 transition-colors hover:bg-gold/15 hover:text-amber disabled:pointer-events-none disabled:opacity-25`}
    >
      <Icon aria-hidden size={24} strokeWidth={1.75} />
    </button>
  );
}

export const fieldStyle =
  "w-full border border-ivory/20 bg-board px-3 py-2.5 text-base text-ivory transition-colors hover:border-gold/50 focus:border-gold focus-visible:outline-none aria-invalid:border-red-400";

type Labelled = { label: string; hint?: string; error?: string };

/** The hint and the error are read out after the field's name, not as part of it. */
function Labels({ id, label, hint, error, children }: Labelled & { id: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm text-ivory/85">
        {label}
      </label>
      {children}
      {(error ?? hint) && (
        <p id={`${id}-note`} className={`mt-1.5 text-sm ${error ? "text-red-300" : "text-ash"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Field({ label, hint, error, ...props }: ComponentProps<"input"> & Labelled) {
  const id = useId();
  return (
    <Labels {...{ id, label, hint, error }}>
      <input {...props} id={id} aria-invalid={error ? true : undefined} aria-describedby={`${id}-note`} className={fieldStyle} />
    </Labels>
  );
}

/** `className` sets its smallest height, for a field that holds a sentence rather than a text. */
export function TextArea({ label, hint, error, className = "min-h-32", ...props }: ComponentProps<"textarea"> & Labelled) {
  const id = useId();
  return (
    <Labels {...{ id, label, hint, error }}>
      <textarea
        rows={8}
        {...props}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-note`}
        className={`${fieldStyle} field-sizing-content leading-relaxed ${className}`}
      />
    </Labels>
  );
}
